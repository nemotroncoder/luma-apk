import { fetchAudioBlob } from './platform';
import { saveOfflineTrack } from './indexedDb';
import { isValidOriginalTrack } from './constants';
import {
  cleanQueryForSaavnMatch,
  getPublicAudioStreamEndpoints,
  pickSaavnUrlForQuality,
  resolvePublicAudioEndpointUrl,
  searchSaavnAllMirrorsForDownload,
} from './waterfallSearch';
import type { Track } from '../types/music';

export type DownloadQuality = '96kbps' | '160kbps' | '320kbps';

export interface PendingDownloadItem {
  track: Track;
  quality: DownloadQuality;
  attempts: number;
  status: 'retrying';
  nextRetryAt: number;
  lastError?: string;
}

const PENDING_DOWNLOADS_KEY = 'luma_pending_downloads';
const MAX_PENDING_RETRIES = 4;

// Rotating CORS-enabled Cobalt-compatible public extractor endpoints
const COBALT_ENDPOINTS = [
  'https://api.cobalt.tools/',
  'https://cobalt-api.kwiatekmiki.com/',
  'https://co.eepy.today/',
];

function classifyFetchError(err: unknown): string {
  if (err instanceof Error) {
    if (err.name === 'AbortError' || err.name === 'TimeoutError') return 'timeout';
    if (err instanceof TypeError || /failed to fetch|networkerror|load failed/i.test(err.message)) {
      return 'CORS';
    }
    return err.message;
  }
  return String(err);
}

function stripParensBracketsHyphens(raw: string): string {
  return (raw || '')
    .replace(/\s*[\(\[][^\)\]]*[\)\]]/g, ' ')
    .replace(/[-–—|/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function readPendingDownloads(): PendingDownloadItem[] {
  try {
    const raw = localStorage.getItem(PENDING_DOWNLOADS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PendingDownloadItem[]) : [];
  } catch {
    return [];
  }
}

function writePendingDownloads(items: PendingDownloadItem[]): void {
  try {
    localStorage.setItem(PENDING_DOWNLOADS_KEY, JSON.stringify(items.slice(0, 25)));
  } catch {
    // quota full — safe noop
  }
}

export function enqueuePendingDownload(
  track: Track,
  quality: DownloadQuality,
  lastError?: string
): void {
  const existing = readPendingDownloads().filter((p) => p.track.id !== track.id);
  const prev = readPendingDownloads().find((p) => p.track.id === track.id);
  const attempts = (prev?.attempts || 0) + 1;
  if (attempts > MAX_PENDING_RETRIES) {
    writePendingDownloads(existing);
    return;
  }
  const backoffMs = Math.min(60_000 * 5, 10_000 * Math.pow(2, attempts - 1));
  existing.push({
    track,
    quality,
    attempts,
    status: 'retrying',
    nextRetryAt: Date.now() + backoffMs,
    lastError,
  });
  writePendingDownloads(existing);
}

export function removePendingDownload(trackId: string): void {
  const next = readPendingDownloads().filter((p) => p.track.id !== trackId);
  writePendingDownloads(next);
}

export function getPendingDownloads(): PendingDownloadItem[] {
  return readPendingDownloads();
}

async function fetchValidAudioBlob(url: string, timeoutMs = 25_000): Promise<Blob> {
  const blob = await fetchAudioBlob(url, { timeoutMs });
  if (blob.size < 10_000) {
    throw new Error('Downloaded audio stream was incomplete or blocked.');
  }
  return blob;
}

/**
 * Stage 3: POST YouTube watch URL to rotating Cobalt-compatible public extractors
 * requesting audioOnly: true (mp3/m4a), logging exact endpoint status/CORS outcome.
 */
async function tryCobaltAudioExtractWithLogs(
  videoId: string,
  track: Track,
  quality: DownloadQuality
): Promise<OfflineCascadeResult | null> {
  const ytUrl = `https://www.youtube.com/watch?v=${videoId}`;
  for (const endpoint of COBALT_ENDPOINTS) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          url: ytUrl,
          downloadMode: 'audio',
          audioFormat: 'mp3',
          audioBitrate: '128',
        }),
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));

      if (!res.ok) {
        console.warn(`[Offline] Stage 3 (Cobalt): endpoint="${endpoint}" -> HTTP ${res.status}`);
        continue;
      }
      const data = (await res.json()) as { status?: string; url?: string };
      if (!data?.url || !/^https?:\/\//i.test(data.url)) {
        console.warn(
          `[Offline] Stage 3 (Cobalt): endpoint="${endpoint}" -> no URL (status=${data?.status || 'empty'})`
        );
        continue;
      }
      const blob = await fetchValidAudioBlob(data.url);
      await saveOfflineTrack(track, blob, undefined, { pinned: true, quality });
      removePendingDownload(track.id);
      console.info(`[Offline] Stage 3 (Cobalt): endpoint="${endpoint}" -> ok (${blob.size} bytes)`);
      return { bytes: blob.size, stage: 'cobalt' };
    } catch (err) {
      console.warn(`[Offline] Stage 3 (Cobalt): endpoint="${endpoint}" -> ${classifyFetchError(err)}`);
    }
  }
  return null;
}

export interface OfflineCascadeResult {
  bytes: number;
  stage: 'direct-jiosaavn' | 'rematch-jiosaavn' | 'tauri-native' | 'cobalt' | 'piped-invidious';
  queuedForRetry?: false;
}

interface TauriInternalsLike {
  invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

/**
 * Stage 2.5 (Tauri v2 Desktop only): Invokes native Rust `download_youtube_audio` command,
 * bypassing WebView CORS & `googlevideo.com` 403/header restrictions without any external server.
 */
async function tryTauriNativeYouTubeDownload(
  videoId: string,
  track: Track,
  quality: DownloadQuality
): Promise<OfflineCascadeResult | null> {
  if (typeof window === 'undefined') return null;
  const tauri = (window as Window & { __TAURI_INTERNALS__?: TauriInternalsLike }).__TAURI_INTERNALS__;
  if (typeof tauri?.invoke !== 'function') return null;
  try {
    const res = await tauri.invoke<{
      ok?: boolean;
      mime_type?: string;
      bytes?: number[];
      method?: string;
      error?: string | null;
    }>('download_youtube_audio', { videoId });
    if (res?.ok && Array.isArray(res.bytes) && res.bytes.length >= 10_000) {
      const blob = new Blob([new Uint8Array(res.bytes)], { type: res.mime_type || 'audio/mp4' });
      await saveOfflineTrack(track, blob, undefined, { pinned: true, quality });
      removePendingDownload(track.id);
      console.info(
        `[Offline] Stage 2.5 (Tauri native / ${res.method || 'rust'}): ok (${blob.size} bytes)`
      );
      return { bytes: blob.size, stage: 'tauri-native' };
    }
    if (res?.error) {
      console.warn(`[Offline] Stage 2.5 (Tauri native): ${res.error}`);
    }
  } catch (err) {
    console.warn(`[Offline] Stage 2.5 (Tauri native): ${classifyFetchError(err)}`);
  }
  return null;
}

export interface OfflineCascadeQueued {
  queuedForRetry: true;
  reason: string;
}

/**
 * 4-Stage Offline Download Cascade (works for JioSaavn, YouTube, and unresolved tracks):
 *  1. Direct JioSaavn stream URL (at requested downloadQuality)
 *  2. Clean JioSaavn Re-Match with 3 progressive queries across all backup mirrors (duration delta <= 5s)
 *  3. Cobalt-compatible public audio extractor (audioOnly: true)
 *  4. Piped / Invidious adaptive audio stream rotation (audio/mp4 or audio/webm)
 * If all stages temporarily fail, enqueues into `pending_downloads` for silent retry.
 */
export async function downloadTrackWithCascade(
  track: Track,
  quality: DownloadQuality = '160kbps'
): Promise<OfflineCascadeResult | OfflineCascadeQueued> {
  const errors: string[] = [];

  // Stage 1: Direct JioSaavn stream URL
  if (track.source === 'jiosaavn' || track.streamUrl || track.streamUrls?.length) {
    const directUrl = pickSaavnUrlForQuality(track.streamUrls, quality) || track.streamUrl;
    if (directUrl && /^https?:\/\//i.test(directUrl)) {
      try {
        const blob = await fetchValidAudioBlob(directUrl);
        await saveOfflineTrack(track, blob, undefined, { pinned: true, quality });
        removePendingDownload(track.id);
        console.info(`[Offline] Stage 1 (Direct JioSaavn): ok (${blob.size} bytes, ${quality})`);
        return { bytes: blob.size, stage: 'direct-jiosaavn' };
      } catch (err) {
        const reason = classifyFetchError(err);
        errors.push(`Stage1: ${reason}`);
        console.warn(`[Offline] Stage 1 (Direct JioSaavn): error (${reason})`);
      }
    } else {
      console.info('[Offline] Stage 1 (Direct JioSaavn): skipped (no direct stream URL)');
    }
  } else {
    console.info('[Offline] Stage 1 (Direct JioSaavn): skipped (non-JioSaavn track)');
  }

  // Stage 2: Clean JioSaavn Re-Match across ALL backup mirrors (3 progressive queries, ±5s duration, no karaoke/tribute)
  try {
    const { titleClean, artistClean } = cleanQueryForSaavnMatch(track.title, track.artist);
    const primaryArtist = (artistClean || track.artist.split(',')[0] || '').trim();
    const strippedTitle = stripParensBracketsHyphens(track.title);

    // Query A: <cleanTitle> <primaryArtist>
    // Query B: <cleanTitle> (matching duration within ±5s and primary artist)
    // Query C: <title without parentheses/brackets/hyphens>
    const progressiveQueries = [
      [titleClean, primaryArtist].filter(Boolean).join(' ').trim(),
      titleClean.trim(),
      strippedTitle,
    ].filter((q, idx, arr) => q.length > 0 && arr.indexOf(q) === idx);

    for (const q of progressiveQueries) {
      const matched = await searchSaavnAllMirrorsForDownload(
        q,
        titleClean || strippedTitle,
        primaryArtist,
        track.duration || 0,
        quality
      );
      if (matched?.url && isValidOriginalTrack(matched.track)) {
        try {
          const blob = await fetchValidAudioBlob(matched.url);
          await saveOfflineTrack(
            {
              ...track,
              artwork: track.artwork || matched.track.artwork,
              duration: track.duration || matched.track.duration,
            },
            blob,
            undefined,
            { pinned: true, quality }
          );
          removePendingDownload(track.id);
          console.info(
            `[Offline] Stage 2 (Clean JioSaavn Re-Match): query="${q}" -> matched ("${matched.track.title} - ${matched.track.artist}", ${blob.size} bytes)`
          );
          return { bytes: blob.size, stage: 'rematch-jiosaavn' };
        } catch (err) {
          const reason = classifyFetchError(err);
          errors.push(`Stage2 fetch: ${reason}`);
          console.warn(`[Offline] Stage 2 (Clean JioSaavn Re-Match): query="${q}" -> matched but fetch failed (${reason})`);
        }
      } else {
        console.info(`[Offline] Stage 2 (Clean JioSaavn Re-Match): query="${q}" -> no match`);
      }
    }
  } catch (err) {
    const reason = classifyFetchError(err);
    errors.push(`Stage2: ${reason}`);
    console.warn(`[Offline] Stage 2 (Clean JioSaavn Re-Match): error (${reason})`);
  }

  const videoId =
    track.youtubeId || (track.id.startsWith('yt_') ? track.id.slice(3) : undefined);

  // Stage 2.5 (Tauri v2 Desktop): Native Rust download_youtube_audio (bypasses WebView CORS & 403)
  if (videoId) {
    const tauriRes = await tryTauriNativeYouTubeDownload(videoId, track, quality);
    if (tauriRes) return tauriRes;
  }

  // Stage 3: Cobalt-compatible public extractor (audioOnly: true)
  if (videoId) {
    const cobaltRes = await tryCobaltAudioExtractWithLogs(videoId, track, quality);
    if (cobaltRes) return cobaltRes;

    // Stage 4: Piped / Invidious adaptive audio stream rotation
    const endpoints = getPublicAudioStreamEndpoints();
    for (const ep of endpoints) {
      const probe = await resolvePublicAudioEndpointUrl(ep, videoId, track.duration || 0, 6000);
      if (!probe.url) {
        console.warn(`[Offline] Stage 4 (Piped/Invidious): endpoint="${ep.base}" -> ${probe.status}`);
        continue;
      }
      try {
        const blob = await fetchValidAudioBlob(probe.url);
        await saveOfflineTrack(track, blob, undefined, { pinned: true, quality });
        removePendingDownload(track.id);
        console.info(`[Offline] Stage 4 (Piped/Invidious): endpoint="${ep.base}" -> ok (${blob.size} bytes)`);
        return { bytes: blob.size, stage: 'piped-invidious' };
      } catch (err) {
        const reason = classifyFetchError(err);
        errors.push(`Stage4: ${reason}`);
        console.warn(`[Offline] Stage 4 (Piped/Invidious): endpoint="${ep.base}" -> ${reason}`);
      }
    }
  } else {
    console.info('[Offline] Stage 3 (Cobalt): skipped (no YouTube videoId)');
    console.info('[Offline] Stage 4 (Piped/Invidious): skipped (no YouTube videoId)');
  }

  const reason = errors[0] || 'All offline mirrors temporarily unavailable';
  enqueuePendingDownload(track, quality, reason);
  console.warn(`[Offline] Queued for silent retry ("${track.title}"): ${reason}`);
  return { queuedForRetry: true, reason };
}
