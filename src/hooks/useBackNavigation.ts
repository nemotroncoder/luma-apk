import { useCallback, useEffect, useRef } from 'react';
import { getCapacitorAppPlugin, isAndroidNative, isDesktopNative, isWeb } from '../lib/platform';
import type { ViewId } from '../types/music';

export interface BackNavOverlayItem {
  isOpen: boolean;
  close: () => void;
}

interface UseBackNavigationOptions {
  activeView: ViewId;
  setActiveView: (view: ViewId) => void;
  /** Ordered topmost-first (first open overlay is closed on Back). */
  overlays: BackNavOverlayItem[];
  /** Called on first Back press at root Home (e.g. show "Press back again to exit" toast). */
  onExitPrompt?: () => void;
  /** When true, web browser history for views is owned by react-router-dom. */
  disableWebViewHistory?: boolean;
}

const ROOT_TAB_VIEWS = new Set<ViewId>([
  'home',
  'discover',
  'search',
  'library',
  'friends',
  'stats',
  'playlists',
  'settings',
]);
const DOUBLE_BACK_EXIT_MS = 2000;

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"]'));
}

/**
 * Unified cross-platform Back navigation hook:
 * - Web Browser: History API (`pushState` + `popstate`)
 * - Android APK (Capacitor): `window.Capacitor.Plugins.App.addListener('backButton', ...)`
 * - Desktop (Tauri / WebView2): `Alt+ArrowLeft`, non-input `Backspace`, mouse button 3
 *
 * All platforms share the same `handleInAppBack()` priority:
 * 1) Close topmost open overlay/modal/sheet/player
 * 2) Pop detail view back to previous view (e.g. artist/album/mix -> search/home)
 * 3) Return from any active tab to Home
 * 4) Require double-back within 2s at root Home before exiting/minimizing Android app
 */
export function useBackNavigation({
  activeView,
  setActiveView,
  overlays,
  onExitPrompt,
  disableWebViewHistory = false,
}: UseBackNavigationOptions): { handleInAppBack: () => boolean } {
  const viewHistoryRef = useRef<ViewId[]>(['home']);
  const activeViewRef = useRef<ViewId>(activeView);
  activeViewRef.current = activeView;

  const overlaysRef = useRef<BackNavOverlayItem[]>(overlays);
  overlaysRef.current = overlays;

  const setActiveViewRef = useRef(setActiveView);
  setActiveViewRef.current = setActiveView;

  const onExitPromptRef = useRef(onExitPrompt);
  onExitPromptRef.current = onExitPrompt;

  const isPoppingHistoryRef = useRef(false);
  const prevOverlayCountRef = useRef(0);
  const lastBackPressRef = useRef(0);

  const openOverlayCount = overlays.reduce((sum, item) => sum + (item.isOpen ? 1 : 0), 0);

  const handleInAppBack = useCallback((): boolean => {
    // 1. Close topmost open overlay/modal first
    for (const item of overlaysRef.current) {
      if (item.isOpen) {
        isPoppingHistoryRef.current = true;
        item.close();
        return true;
      }
    }

    // 2. Step back through in-app view history stack (detail views -> source tab -> home)
    const stack = viewHistoryRef.current;
    if (stack.length > 1) {
      stack.pop();
      const prev = stack[stack.length - 1] || 'home';
      isPoppingHistoryRef.current = true;
      setActiveViewRef.current(prev);
      return true;
    }

    // 3. Fallback to root Home if currently on another view
    if (activeViewRef.current !== 'home') {
      viewHistoryRef.current = ['home'];
      isPoppingHistoryRef.current = true;
      setActiveViewRef.current('home');
      return true;
    }

    // At root Home with no overlays open
    return false;
  }, []);

  // Track view history stack across all platforms; push browser history entry on Web only
  useEffect(() => {
    const stack = viewHistoryRef.current;
    if (isPoppingHistoryRef.current) {
      isPoppingHistoryRef.current = false;
      return;
    }
    if (stack[stack.length - 1] !== activeView) {
      if (activeView === 'home') {
        viewHistoryRef.current = ['home'];
      } else if (ROOT_TAB_VIEWS.has(activeView)) {
        // Switching between primary tabs keeps Home directly underneath so Back returns to Home
        viewHistoryRef.current = ['home', activeView];
      } else {
        stack.push(activeView);
        if (stack.length > 25) stack.shift();
      }
      if (isWeb && !disableWebViewHistory && typeof window !== 'undefined') {
        try {
          window.history.pushState({ luma: true, view: activeView }, '');
        } catch {
          // ignore sandbox history errors
        }
      }
    }
  }, [activeView, disableWebViewHistory]);

  // Track overlay openings for Web History API
  useEffect(() => {
    if (isPoppingHistoryRef.current) {
      isPoppingHistoryRef.current = false;
      prevOverlayCountRef.current = openOverlayCount;
      return;
    }
    if (
      isWeb &&
      !disableWebViewHistory &&
      typeof window !== 'undefined' &&
      openOverlayCount > prevOverlayCountRef.current
    ) {
      try {
        window.history.pushState({ luma: true, overlay: openOverlayCount }, '');
      } catch {
        // ignore sandbox history errors
      }
    }
    prevOverlayCountRef.current = openOverlayCount;
  }, [disableWebViewHistory, openOverlayCount]);

  // Web Browser (`isWeb`): `popstate`
  useEffect(() => {
    if (!isWeb || disableWebViewHistory || typeof window === 'undefined') return;
    const onPopState = () => {
      handleInAppBack();
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [disableWebViewHistory, handleInAppBack]);

  // Android APK (`isAndroidNative`): Capacitor App hardware back button (no static import needed)
  useEffect(() => {
    if (!isAndroidNative) return;
    const appPlugin = getCapacitorAppPlugin();
    if (!appPlugin?.addListener) return;

    let disposed = false;
    let removeFn: (() => void | Promise<void>) | null = null;

    const maybeHandle = appPlugin.addListener('backButton', () => {
      const handled = handleInAppBack();
      if (!handled) {
        const now = Date.now();
        if (now - lastBackPressRef.current < DOUBLE_BACK_EXIT_MS) {
          lastBackPressRef.current = 0;
          if (typeof appPlugin.minimizeApp === 'function') {
            void appPlugin.minimizeApp();
          } else if (typeof appPlugin.exitApp === 'function') {
            void appPlugin.exitApp();
          }
        } else {
          lastBackPressRef.current = now;
          onExitPromptRef.current?.();
        }
      } else {
        lastBackPressRef.current = 0;
      }
    });

    if (maybeHandle && typeof (maybeHandle as Promise<{ remove?: () => void }>).then === 'function') {
      void (maybeHandle as Promise<{ remove?: () => void | Promise<void> }>).then((handle) => {
        if (disposed) {
          void handle?.remove?.();
        } else if (handle?.remove) {
          removeFn = () => handle.remove?.();
        }
      });
    } else if (maybeHandle && typeof (maybeHandle as { remove?: () => void }).remove === 'function') {
      removeFn = () => (maybeHandle as { remove: () => void | Promise<void> }).remove();
    }

    return () => {
      disposed = true;
      void removeFn?.();
    };
  }, [handleInAppBack]);

  // Desktop (`isDesktopNative`): Alt+ArrowLeft, non-editable Backspace, mouse back button (3)
  useEffect(() => {
    if (!isDesktopNative || typeof window === 'undefined') return;

    const onKeyDown = (e: KeyboardEvent) => {
      const isAltLeft = e.altKey && !e.ctrlKey && !e.metaKey && e.key === 'ArrowLeft';
      const isPlainBackspace =
        e.key === 'Backspace' &&
        !e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.shiftKey &&
        !isEditableElement(e.target);

      if (isAltLeft || isPlainBackspace) {
        const handled = handleInAppBack();
        if (handled) {
          e.preventDefault();
        }
      }
    };

    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 3) {
        const handled = handleInAppBack();
        if (handled) {
          e.preventDefault();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [handleInAppBack]);

  return { handleInAppBack };
}
