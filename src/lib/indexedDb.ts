import type { Track } from '../types/music';
import { fetchAudioBlob } from './platform';

const DB_PREFIX = 'luma_offline_db';
const DB_VERSION = 2;
const STORE_NAME = 'tracks'; // Explicit Offline Downloads only
const TEMP_CACHE_STORE = 'playback_cache'; // Temporary LRU playback cache
export const MAX_OFFLINE_BYTES = 500 * 1024 * 1024; // 500 MB cap for explicit offline downloads
export const MAX_TEMP_CACHE_TRACKS = 10; // Last 10 played tracks
export const MAX_TEMP_CACHE_BYTES = 100 * 1024 * 1024; // ~100 MB cap for temporary playback cache

let activeOfflineUserId: string | null = null;

export function setActiveOfflineUserId(userId: string | null): void {
  activeOfflineUserId = userId ? userId.trim().replace(/[^a-zA-Z0-9_-]/g, '_') : null;
}

function getDbName(): string {
  return activeOfflineUserId ? `${DB_PREFIX}_${activeOfflineUserId}` : `${DB_PREFIX}_guest`;
}

export interface StoredOfflineTrack {
  id: string;
  track: Track;
  blob: Blob;
  size: number;
  savedAt: number;
  lastUsedAt?: number;
  lyrics?: string;
  pinned?: boolean;
  quality?: string;
}

export interface StorageQuotaInfo {
  usageBytes: number;
  quotaBytes: number;
  offlineBytes: number;
  maxOfflineBytes: number;
  offlineCount: number;
  pinnedCount: number;
  offlinePercentUsed: number;
  tempCacheBytes: number;
  tempCacheCount: number;
  maxTempCacheBytes: number;
  maxTempCacheTracks: number;
  percentUsed: number;
  isSupported: boolean;
}

export function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = String((err as { name?: string }).name || '');
  const message = String((err as { message?: string }).message || '').toLowerCase();
  const code = (err as { code?: number }).code;
  return (
    name === 'QuotaExceededError' ||
    name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    code === 22 ||
    code === 1014 ||
    message.includes('quota')
  );
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(getDbName(), DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(TEMP_CACHE_STORE)) {
        db.createObjectStore(TEMP_CACHE_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function evictIfNeeded(db: IDBDatabase): Promise<void> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const allEntries = (req.result || []) as StoredOfflineTrack[];
        let totalBytes = allEntries.reduce((sum, e) => sum + (e.size || 0), 0);
        if (totalBytes <= MAX_OFFLINE_BYTES) return;

        // Evict oldest unpinned cached tracks first; pinned user downloads stay protected
        const unpinnedOldest = allEntries
          .filter((e) => !e.pinned)
          .sort((a, b) => (a.lastUsedAt || a.savedAt) - (b.lastUsedAt || b.savedAt));

        for (const entry of unpinnedOldest) {
          if (totalBytes <= MAX_OFFLINE_BYTES) break;
          store.delete(entry.id);
          totalBytes -= entry.size || 0;
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function saveOfflineTrack(
  track: Track,
  blob: Blob,
  lyrics?: string,
  options: { pinned?: boolean; quality?: string } = {}
): Promise<void> {
  const db = await openDB();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const now = Date.now();
      const entry: StoredOfflineTrack = {
        id: track.id,
        track: { ...track, isOffline: true, addedAt: now },
        blob,
        size: blob.size,
        savedAt: now,
        lastUsedAt: now,
        lyrics,
        pinned: Boolean(options.pinned),
        quality: options.quality,
      };
      store.put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Storage write aborted'));
    });
  } catch (err) {
    if (isQuotaExceededError(err)) {
      const quotaErr = new Error('Storage is full. Clear offline cache in Settings to save more.');
      quotaErr.name = 'QuotaExceededError';
      throw quotaErr;
    }
    throw err;
  }
  await evictIfNeeded(db);
}

export async function downloadAndCacheTrack(
  track: Track,
  preferredUrl?: string,
  lyrics?: string,
  options: { pinned?: boolean; quality?: string } = {}
): Promise<number> {
  const url = preferredUrl || track.streamUrl;
  if (!url) throw new Error('Only direct audio streams (JioSaavn / local MP3) can be cached offline.');
  const blob = await fetchAudioBlob(url);
  if (blob.size < 10_000) throw new Error('Audio stream was incomplete or blocked by CORS.');
  await saveOfflineTrack(track, blob, lyrics, options);
  return blob.size;
}

async function evictTempCacheIfNeeded(db: IDBDatabase): Promise<void> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(TEMP_CACHE_STORE, 'readwrite');
      const store = tx.objectStore(TEMP_CACHE_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        const entries = ((req.result || []) as StoredOfflineTrack[]).sort(
          (a, b) => (a.lastUsedAt || a.savedAt) - (b.lastUsedAt || b.savedAt)
        );
        let totalBytes = entries.reduce((sum, e) => sum + (e.size || 0), 0);
        let count = entries.length;
        for (const entry of entries) {
          if (count <= MAX_TEMP_CACHE_TRACKS && totalBytes <= MAX_TEMP_CACHE_BYTES) break;
          store.delete(entry.id);
          totalBytes -= entry.size || 0;
          count -= 1;
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Stores a track temporarily in the dedicated LRU playback cache (max 10 tracks / 100 MB).
 * NEVER marks it as downloaded offline and NEVER touches Supabase `user_offline_tracks`.
 */
export async function downloadTempPlaybackTrack(
  track: Track,
  preferredUrl?: string,
  quality?: string
): Promise<number> {
  const url = preferredUrl || track.streamUrl;
  if (!url) return 0;
  const blob = await fetchAudioBlob(url);
  if (blob.size < 10_000) return 0;

  const db = await openDB();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(TEMP_CACHE_STORE, 'readwrite');
      const now = Date.now();
      const entry: StoredOfflineTrack = {
        id: track.id,
        track: { ...track, isOffline: false },
        blob,
        size: blob.size,
        savedAt: now,
        lastUsedAt: now,
        pinned: false,
        quality,
      };
      tx.objectStore(TEMP_CACHE_STORE).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Temp cache write aborted'));
    });
  } catch (err) {
    if (isQuotaExceededError(err)) {
      await clearTempPlaybackCache().catch(() => {});
    }
    return 0;
  }
  await evictTempCacheIfNeeded(db);
  return blob.size;
}

export async function clearTempPlaybackCache(): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(TEMP_CACHE_STORE, 'readwrite');
      tx.objectStore(TEMP_CACHE_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // safe noop
  }
}

async function getBlobUrlFromStore(storeName: string, trackId: string): Promise<string | null> {
  try {
    const db = await openDB();
    return new Promise((resolve) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const req = store.get(trackId);
      req.onsuccess = () => {
        const entry = req.result as StoredOfflineTrack | undefined;
        if (entry?.blob) {
          entry.lastUsedAt = Date.now();
          try {
            store.put(entry);
          } catch {
            // ignore update error
          }
          resolve(URL.createObjectURL(entry.blob));
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function getOfflineAudioUrl(trackId: string): Promise<string | null> {
  return getBlobUrlFromStore(STORE_NAME, trackId);
}

/**
 * Checks Explicit Offline Downloads first, then the Temporary Playback Cache.
 */
export async function getPlayableCachedAudioUrl(trackId: string): Promise<string | null> {
  const offlineHit = await getBlobUrlFromStore(STORE_NAME, trackId);
  if (offlineHit) return offlineHit;
  return getBlobUrlFromStore(TEMP_CACHE_STORE, trackId);
}

export async function getOfflineLyrics(trackId: string): Promise<string | null> {
  try {
    const db = await openDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(trackId);
      req.onsuccess = () => {
        const entry = req.result as StoredOfflineTrack | undefined;
        resolve(entry?.lyrics || null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function getAllOfflineTracks(): Promise<
  Array<{ track: Track; size: number; savedAt: number; pinned?: boolean; quality?: string }>
> {
  try {
    const db = await openDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const entries = (req.result || []) as StoredOfflineTrack[];
        resolve(
          entries
            .map((e) => ({
              track: { ...e.track, isOffline: true },
              size: e.size,
              savedAt: e.lastUsedAt || e.savedAt,
              pinned: Boolean(e.pinned),
              quality: e.quality,
            }))
            .sort((a, b) => b.savedAt - a.savedAt)
        );
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function deleteOfflineTrack(trackId: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(trackId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearAllOfflineTracks(): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function getTempCacheStats(): Promise<{ count: number; bytes: number }> {
  try {
    const db = await openDB();
    return new Promise((resolve) => {
      const tx = db.transaction(TEMP_CACHE_STORE, 'readonly');
      const req = tx.objectStore(TEMP_CACHE_STORE).getAll();
      req.onsuccess = () => {
        const entries = (req.result || []) as StoredOfflineTrack[];
        resolve({
          count: entries.length,
          bytes: entries.reduce((sum, e) => sum + (e.size || 0), 0),
        });
      };
      req.onerror = () => resolve({ count: 0, bytes: 0 });
    });
  } catch {
    return { count: 0, bytes: 0 };
  }
}

export async function getStorageQuotaInfo(): Promise<StorageQuotaInfo> {
  const [offlineTracks, tempStats] = await Promise.all([
    getAllOfflineTracks(),
    getTempCacheStats(),
  ]);
  const offlineBytes = offlineTracks.reduce((sum, it) => sum + (it.size || 0), 0);
  const offlineCount = offlineTracks.length;
  const pinnedCount = offlineTracks.filter((it) => it.pinned).length;

  let usageBytes = offlineBytes + tempStats.bytes;
  let quotaBytes = 0;
  let isSupported = false;

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.storage?.estimate === 'function') {
      const est = await navigator.storage.estimate();
      isSupported = true;
      if (typeof est.usage === 'number' && Number.isFinite(est.usage)) {
        usageBytes = Math.max(offlineBytes + tempStats.bytes, est.usage);
      }
      if (typeof est.quota === 'number' && Number.isFinite(est.quota) && est.quota > 0) {
        quotaBytes = est.quota;
      }
    }
  } catch {
    // Fallback to local byte totals only
  }

  const offlinePercentUsed = Math.min(100, Math.round((offlineBytes / MAX_OFFLINE_BYTES) * 100));
  const effectiveQuota = quotaBytes > 0 ? quotaBytes : MAX_OFFLINE_BYTES;
  const percentUsed = effectiveQuota > 0 ? Math.min(100, Math.round((usageBytes / effectiveQuota) * 100)) : 0;

  return {
    usageBytes,
    quotaBytes,
    offlineBytes,
    maxOfflineBytes: MAX_OFFLINE_BYTES,
    offlineCount,
    pinnedCount,
    offlinePercentUsed,
    tempCacheBytes: tempStats.bytes,
    tempCacheCount: tempStats.count,
    maxTempCacheBytes: MAX_TEMP_CACHE_BYTES,
    maxTempCacheTracks: MAX_TEMP_CACHE_TRACKS,
    percentUsed,
    isSupported,
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

// Separate lightweight IndexedDB store for resolved stream URLs (2h TTL) so existing offline blob DB stays untouched
const STREAM_URL_DB_NAME = 'luma_stream_urls_db';
const STREAM_URL_STORE = 'urls';

export interface CachedStreamUrlRecord {
  trackId: string;
  url: string;
  engine: 'html5' | 'youtube';
  track: Track;
  expiresAt: number;
}

function openStreamUrlDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(STREAM_URL_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STREAM_URL_STORE)) {
        db.createObjectStore(STREAM_URL_STORE, { keyPath: 'trackId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getIdbStreamUrl(trackId: string): Promise<CachedStreamUrlRecord | null> {
  try {
    const db = await openStreamUrlDB();
    return await new Promise((resolve) => {
      const tx = db.transaction(STREAM_URL_STORE, 'readonly');
      const req = tx.objectStore(STREAM_URL_STORE).get(trackId);
      req.onsuccess = () => {
        const hit = req.result as CachedStreamUrlRecord | undefined;
        if (hit && Date.now() < hit.expiresAt && hit.url) {
          resolve(hit);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function setIdbStreamUrl(record: CachedStreamUrlRecord): Promise<void> {
  try {
    const db = await openStreamUrlDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STREAM_URL_STORE, 'readwrite');
      tx.objectStore(STREAM_URL_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // non-fatal
  }
}

export async function deleteIdbStreamUrl(trackId: string): Promise<void> {
  try {
    const db = await openStreamUrlDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STREAM_URL_STORE, 'readwrite');
      tx.objectStore(STREAM_URL_STORE).delete(trackId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // non-fatal
  }
}

// Separate lightweight IndexedDB store for per-track lyrics sync offsets (in ms)
const LYRIC_OFFSET_DB_NAME = 'luma_lyric_offsets_db';
const LYRIC_OFFSET_STORE = 'offsets';

function openLyricOffsetDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(LYRIC_OFFSET_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(LYRIC_OFFSET_STORE)) {
        db.createObjectStore(LYRIC_OFFSET_STORE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getIdbLyricOffset(key: string): Promise<number | null> {
  if (!key) return null;
  try {
    const db = await openLyricOffsetDB();
    return await new Promise((resolve) => {
      const tx = db.transaction(LYRIC_OFFSET_STORE, 'readonly');
      const req = tx.objectStore(LYRIC_OFFSET_STORE).get(key);
      req.onsuccess = () => {
        const hit = req.result as { key: string; offsetMs: number } | undefined;
        if (hit && typeof hit.offsetMs === 'number' && Number.isFinite(hit.offsetMs)) {
          resolve(hit.offsetMs);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function setIdbLyricOffset(key: string, offsetMs: number): Promise<void> {
  if (!key) return;
  try {
    const db = await openLyricOffsetDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(LYRIC_OFFSET_STORE, 'readwrite');
      tx.objectStore(LYRIC_OFFSET_STORE).put({ key, offsetMs, updatedAt: Date.now() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // non-fatal
  }
}

