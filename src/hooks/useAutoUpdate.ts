import { useCallback, useEffect, useRef } from 'react';

const UPDATE_INTERVAL_MS = 15 * 60 * 1000;

function isInsideIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

/**
 * Silently checks for Service Worker updates in production outside preview iframes.
 * Calls `updateSW(true)` immediately when nothing is playing; otherwise defers
 * reload until playback pauses or the current track ends so audio isn't cut off.
 */
export function useAutoUpdate(isPlaying: boolean) {
  const isPlayingRef = useRef(isPlaying);
  const pendingUpdateRef = useRef(false);
  const updateSWRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);

  isPlayingRef.current = isPlaying;

  const applyUpdate = useCallback(() => {
    if (!pendingUpdateRef.current) return false;
    pendingUpdateRef.current = false;
    if (updateSWRef.current) {
      void updateSWRef.current(true);
    } else {
      try {
        window.location.reload();
      } catch {
        // Ignore reload errors in restricted frames
      }
    }
    return true;
  }, []);

  useEffect(() => {
    // Never register SW inside dev mode or preview iframes (prevents blank/stale screens)
    if (
      !import.meta.env.PROD ||
      typeof window === 'undefined' ||
      !('serviceWorker' in navigator) ||
      isInsideIframe()
    ) {
      return;
    }

    let intervalId: number | undefined;
    let active = true;

    const init = async () => {
      try {
        const { registerSW } = await import('virtual:pwa-register');
        if (!active) return;

        const updateSW = registerSW({
          immediate: true,
          onNeedRefresh() {
            if (!active) return;
            pendingUpdateRef.current = true;
            if (!isPlayingRef.current) {
              applyUpdate();
            }
          },
          onRegisteredSW(_swUrl, registration) {
            if (!registration || !active) return;
            void registration.update().catch(() => {});
            intervalId = window.setInterval(() => {
              void registration.update().catch(() => {});
            }, UPDATE_INTERVAL_MS);
          },
          onRegisterError(err) {
            console.warn('[Luma SW] Registration skipped:', err);
          },
        });

        updateSWRef.current = updateSW;
      } catch (err) {
        console.warn('[Luma SW] Auto-update unavailable:', err);
      }
    };

    void init();

    return () => {
      active = false;
      if (intervalId !== undefined) clearInterval(intervalId);
    };
  }, [applyUpdate]);

  // Apply deferred update as soon as playback pauses
  useEffect(() => {
    if (!isPlaying && pendingUpdateRef.current) {
      applyUpdate();
    }
  }, [isPlaying, applyUpdate]);

  return { applyPendingUpdate: applyUpdate };
}
