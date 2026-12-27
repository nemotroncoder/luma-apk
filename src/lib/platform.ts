/**
 * Cross-platform runtime adapter for Luma (100% client-side).
 * Works identically on PC Web, Desktop wrappers (Tauri/Electron), and Capacitor Android.
 */

export type LumaPlatform = 'web' | 'desktop' | 'android';

export interface CapacitorPluginListenerHandle {
  remove: () => void | Promise<void>;
}

export interface CapacitorAppPluginLike {
  addListener?: (
    eventName: 'backButton',
    listenerFunc: (data: { canGoBack?: boolean }) => void
  ) => Promise<CapacitorPluginListenerHandle> | CapacitorPluginListenerHandle;
  minimizeApp?: () => void | Promise<void>;
  exitApp?: () => void | Promise<void>;
}

interface CapacitorLike {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: {
    CapacitorHttp?: {
      get?: (opts: { url: string; headers?: Record<string, string>; responseType?: 'blob' | 'arraybuffer' | 'json' | 'text' }) => Promise<{
        status: number;
        data: unknown;
        headers?: Record<string, string>;
      }>;
    };
    App?: CapacitorAppPluginLike;
  };
}

function getCapacitor(): CapacitorLike | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as Window & { Capacitor?: CapacitorLike }).Capacitor;
}

export function getCapacitorAppPlugin(): CapacitorAppPluginLike | undefined {
  if (!isAndroidNative) return undefined;
  return getCapacitor()?.Plugins?.App;
}

function detectAndroidNative(): boolean {
  const cap = getCapacitor();
  return Boolean(cap?.isNativePlatform?.() && cap.getPlatform?.() === 'android');
}

function detectDesktopNative(): boolean {
  if (typeof window === 'undefined') return false;
  if ('__TAURI_INTERNALS__' in window || '__TAURI__' in window) return true;
  if (typeof navigator !== 'undefined' && /electron/i.test(navigator.userAgent)) return true;
  return false;
}

export const isAndroidNative: boolean = detectAndroidNative();
export const isDesktopNative: boolean = !isAndroidNative && detectDesktopNative();
export const isWeb: boolean = !isAndroidNative && !isDesktopNative;

export function detectPlatform(): LumaPlatform {
  if (isAndroidNative) return 'android';
  if (isDesktopNative) return 'desktop';
  return 'web';
}

export function isNativeAndroid(): boolean {
  return isAndroidNative;
}

export interface FetchAudioBlobOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  headers?: Record<string, string>;
}

function hasCapacitorHttp(): boolean {
  const cap = getCapacitor();
  return Boolean(isNativeAndroid() && cap?.Plugins?.CapacitorHttp?.get);
}

/**
 * Native Capacitor Android HTTP branch (bypasses WebView CORS restrictions when packaged as APK).
 */
async function fetchAudioBlobNative(
  url: string,
  options: FetchAudioBlobOptions = {}
): Promise<Blob> {
  const cap = getCapacitor();
  const httpGet = cap?.Plugins?.CapacitorHttp?.get;
  if (!httpGet) {
    throw new Error('CapacitorHttp plugin unavailable on Android runtime');
  }
  console.info(`[Platform] fetchAudioBlob via CapacitorHttp (Android native) -> ${url.slice(0, 80)}`);
  const res = await httpGet({
    url,
    headers: options.headers,
    responseType: 'blob',
  });
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`HTTP ${res.status}`);
  }
  if (res.data instanceof Blob) return res.data;
  if (res.data instanceof ArrayBuffer) {
    const mime = res.headers?.['content-type'] || res.headers?.['Content-Type'] || 'audio/mp4';
    return new Blob([res.data], { type: mime });
  }
  if (typeof res.data === 'string') {
    const binary = atob(res.data.replace(/^data:[^;]+;base64,/, ''));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const mime = res.headers?.['content-type'] || res.headers?.['Content-Type'] || 'audio/mp4';
    return new Blob([bytes], { type: mime });
  }
  throw new Error('Unexpected native CapacitorHttp audio response');
}

/**
 * Standard Web / Desktop fetch() branch with CORS mode and AbortController timeout.
 */
async function fetchAudioBlobWeb(
  url: string,
  options: FetchAudioBlobOptions = {}
): Promise<Blob> {
  const timeoutMs = options.timeoutMs ?? 25_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();

  if (options.signal) {
    if (options.signal.aborted) {
      clearTimeout(timer);
      throw new DOMException('Aborted', 'AbortError');
    }
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const res = await fetch(url, {
      mode: 'cors',
      headers: options.headers,
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.blob();
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onExternalAbort);
  }
}

/**
 * Fetches an audio stream as a Blob, cleanly separating:
 * - Native Capacitor Android (`CapacitorHttp` — zero CORS restrictions inside APK)
 * - Web / Desktop (`fetch()` with `mode: 'cors'` and `AbortController` timeout)
 */
export async function fetchAudioBlob(
  url: string,
  options: FetchAudioBlobOptions = {}
): Promise<Blob> {
  if (hasCapacitorHttp()) {
    return fetchAudioBlobNative(url, options);
  }
  return fetchAudioBlobWeb(url, options);
}

/**
 * Storage adapter interface abstracting IndexedDB/Cache API on Web
 * and ready to swap in `@capacitor/filesystem` on Android APKs.
 */
export interface AudioStorageAdapter {
  readonly driver: 'indexeddb' | 'capacitor-filesystem';
  supportsPersistentFiles: () => boolean;
}

export const storageAdapter: AudioStorageAdapter = {
  get driver() {
    return isNativeAndroid() ? 'capacitor-filesystem' : 'indexeddb';
  },
  supportsPersistentFiles() {
    return typeof indexedDB !== 'undefined' || isNativeAndroid();
  },
};
