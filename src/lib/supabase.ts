import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Track } from '../types/music';

function sanitizeSupabaseUrl(raw: string): string {
  const cleaned = raw.trim().replace(/^['"]+|['"]+$/g, '');
  if (!cleaned) return '';
  try {
    const withProtocol = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
    return new URL(withProtocol).origin;
  } catch (err) {
    console.error('[Luma Supabase] Invalid VITE_SUPABASE_URL:', cleaned, err);
    return cleaned.replace(/\/rest\/v1\/?.*$/i, '').replace(/\/+$/, '');
  }
}

const rawSupabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined) || '';
export const supabaseUrl = sanitizeSupabaseUrl(rawSupabaseUrl);
const supabaseAnonKey =
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim().replace(/^['"]+|['"]+$/g, '') || '';

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

const DEFAULT_JIOSAAVN_PROXY_BASE = 'https://qlpwfopgcfcajqhquwwn.supabase.co';

/**
 * Builds the Supabase Edge Function proxy URL for JioSaavn API requests:
 * https://qlpwfopgcfcajqhquwwn.supabase.co/functions/v1/jiosaavn-proxy?path=<ENDPOINT>&<QUERY_PARAMS>
 */
export function buildJioSaavnProxyUrl(
  pathWithQuery: string,
  params?: Record<string, string | number | undefined | null>
): string {
  const baseOrigin = supabaseUrl || DEFAULT_JIOSAAVN_PROXY_BASE;
  const raw = (pathWithQuery || '').trim();
  const qIdx = raw.indexOf('?');
  const rawPath = qIdx >= 0 ? raw.slice(0, qIdx) : raw;
  const rawQuery = qIdx >= 0 ? raw.slice(qIdx + 1) : '';
  const normalizedPath = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
  const sp = new URLSearchParams();
  sp.set('path', normalizedPath);
  if (rawQuery) {
    const parsed = new URLSearchParams(rawQuery);
    parsed.forEach((v, k) => sp.set(k, v));
  }
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null) sp.set(k, String(v));
    }
  }
  return `${baseOrigin}/functions/v1/jiosaavn-proxy?${sp.toString()}`;
}

let loggedSupabaseInit = false;
function logSupabaseProjectOnce(): void {
  if (loggedSupabaseInit || typeof console === 'undefined') return;
  loggedSupabaseInit = true;
  let projectRef = '(none)';
  try {
    if (supabaseUrl) {
      projectRef = new URL(supabaseUrl).hostname.split('.')[0] || supabaseUrl;
    }
  } catch {
    projectRef = supabaseUrl || '(invalid)';
  }
  console.info('[Luma Supabase] Connected project:', {
    url: supabaseUrl || '(not configured)',
    projectRef,
    configured: isSupabaseConfigured,
  });
}
logSupabaseProjectOnce();

let clientInstance: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  if (!clientInstance) {
    clientInstance = createClient(supabaseUrl, supabaseAnonKey, {
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    });
  }
  return clientInstance;
}

export interface RemoteYtSearchCacheRow {
  query_key: string;
  video_id: string;
  title: string;
  channel: string;
  duration_sec: number;
  created_at?: string;
}

let ytSearchCacheTableUnavailable = false;

export async function getRemoteYtSearchCache(queryKey: string): Promise<RemoteYtSearchCacheRow | null> {
  if (!queryKey || ytSearchCacheTableUnavailable) return null;
  const sb = getSupabase();
  if (!sb) return null;
  try {
    const { data, error, status } = await sb
      .from('yt_search_cache')
      .select('query_key, video_id, title, channel, duration_sec, created_at')
      .eq('query_key', queryKey)
      .maybeSingle();
    if (error) {
      if (isMissingOrDeniedTableError({ code: error.code, message: error.message, status })) {
        ytSearchCacheTableUnavailable = true;
      }
      return null;
    }
    if (!data?.video_id) return null;
    return data as RemoteYtSearchCacheRow;
  } catch {
    return null;
  }
}

export async function setRemoteYtSearchCache(
  row: Omit<RemoteYtSearchCacheRow, 'created_at'>
): Promise<void> {
  if (!row.query_key || !row.video_id || ytSearchCacheTableUnavailable) return;
  const sb = getSupabase();
  if (!sb) return;
  try {
    const { error, status } = await sb.from('yt_search_cache').upsert(
      {
        query_key: row.query_key,
        video_id: row.video_id,
        title: row.title || '',
        channel: row.channel || '',
        duration_sec: Math.max(0, Math.round(row.duration_sec || 0)),
        created_at: new Date().toISOString(),
      },
      { onConflict: 'query_key' }
    );
    if (error && isMissingOrDeniedTableError({ code: error.code, message: error.message, status })) {
      ytSearchCacheTableUnavailable = true;
    }
  } catch {
    // non-fatal
  }
}

export const GLOBAL_SEARCH_CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days

export interface GlobalSearchCacheRow<T = unknown> {
  cache_key: string;
  query_text: string;
  source: string;
  results: T;
  updated_at: string;
}

let globalSearchCacheUnavailable = false;

/**
 * Normalize a search or playback query into a deterministic cache_key:
 * trim -> lowercase -> strip punctuation -> collapse whitespace.
 */
export function normalizeGlobalCacheKey(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 260);
}

export async function getGlobalSearchCache<T = unknown>(
  rawKey: string,
  maxAgeMs = GLOBAL_SEARCH_CACHE_TTL_MS
): Promise<GlobalSearchCacheRow<T> | null> {
  const cacheKey = normalizeGlobalCacheKey(rawKey);
  if (!cacheKey || globalSearchCacheUnavailable) return null;
  const sb = getSupabase();
  if (!sb) return null;
  try {
    const { data, error, status } = await sb
      .from('global_search_cache')
      .select('cache_key, query_text, source, results, updated_at')
      .eq('cache_key', cacheKey)
      .maybeSingle();
    if (error) {
      if (isMissingOrDeniedTableError({ code: error.code, message: error.message, status })) {
        globalSearchCacheUnavailable = true;
      }
      return null;
    }
    if (!data || !data.updated_at) return null;
    const ageMs = Date.now() - new Date(String(data.updated_at)).getTime();
    if (!Number.isFinite(ageMs) || ageMs > maxAgeMs) return null;
    return data as GlobalSearchCacheRow<T>;
  } catch {
    return null;
  }
}

export async function setGlobalSearchCache(entry: {
  cache_key: string;
  query_text: string;
  source: string;
  results: unknown;
}): Promise<void> {
  const cacheKey = normalizeGlobalCacheKey(entry.cache_key);
  if (!cacheKey || globalSearchCacheUnavailable) return;
  const sb = getSupabase();
  if (!sb) return;
  try {
    const { error, status } = await sb.from('global_search_cache').upsert(
      {
        cache_key: cacheKey,
        query_text: String(entry.query_text || cacheKey).slice(0, 280),
        source: String(entry.source || 'jiosaavn').slice(0, 40),
        results: entry.results,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'cache_key' }
    );
    if (error && isMissingOrDeniedTableError({ code: error.code, message: error.message, status })) {
      globalSearchCacheUnavailable = true;
    }
  } catch {
    // non-fatal
  }
}

export interface RemoteTrackCacheEntry {
  query_key: string;
  track_id: string;
  title: string;
  artist: string;
  cover_url: string;
  source: Track['source'];
  video_id?: string | null;
  duration?: number | null;
  lyric_offset_ms?: number | null;
  updated_at?: string;
}

let trackCacheTableUnavailable = false;
let lyricOffsetColUnavailable = false;
let lyricsOffsetsTableUnavailable = false;
let userTrackSignalsTableUnavailable = false;

function isMissingOrDeniedTableError(err: { code?: string; message?: string; status?: number } | null): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    code === '42501' ||
    err.status === 404 ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table') ||
    msg.includes('permission denied')
  );
}

function isMissingColumnError(err: { code?: string; message?: string; status?: number } | null): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return code === '42703' || code === 'PGRST204' || msg.includes('lyric_offset_ms');
}

export async function getRemoteTrackCache(queryKey: string): Promise<RemoteTrackCacheEntry | null> {
  if (!queryKey || trackCacheTableUnavailable) return null;
  const sb = getSupabase();
  if (!sb) return null;
  try {
    const { data, error, status } = await sb
      .from('luma_track_cache')
      .select('query_key, track_id, title, artist, cover_url, source, video_id, duration, updated_at')
      .eq('query_key', queryKey)
      .maybeSingle();
    if (error) {
      if (isMissingOrDeniedTableError({ code: error.code, message: error.message, status })) {
        trackCacheTableUnavailable = true;
      }
      return null;
    }
    return (data as RemoteTrackCacheEntry | null) || null;
  } catch {
    return null;
  }
}

export async function setRemoteTrackCache(entry: RemoteTrackCacheEntry): Promise<void> {
  if (!entry.query_key || trackCacheTableUnavailable) return;
  const sb = getSupabase();
  if (!sb) return;
  try {
    const { error, status } = await sb.from('luma_track_cache').upsert(
      {
        query_key: entry.query_key,
        track_id: entry.track_id,
        title: entry.title,
        artist: entry.artist,
        cover_url: entry.cover_url,
        source: entry.source,
        video_id: entry.video_id || null,
        duration: entry.duration ?? 0,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'query_key' }
    );
    if (error && isMissingOrDeniedTableError({ code: error.code, message: error.message, status })) {
      trackCacheTableUnavailable = true;
    }
  } catch {
    // non-fatal
  }
}

export async function getRemoteLyricOffset(params: {
  youtubeId?: string;
  trackId: string;
  queryKey: string;
}): Promise<number | null> {
  if (trackCacheTableUnavailable || lyricOffsetColUnavailable) return null;
  const sb = getSupabase();
  if (!sb) return null;

  const filters: Array<{ col: 'video_id' | 'track_id' | 'query_key'; val: string }> = [];
  if (params.youtubeId) filters.push({ col: 'video_id', val: params.youtubeId });
  if (params.trackId) filters.push({ col: 'track_id', val: params.trackId });
  if (params.queryKey) filters.push({ col: 'query_key', val: params.queryKey });

  for (const f of filters) {
    try {
      const { data, error, status } = await sb
        .from('luma_track_cache')
        .select('lyric_offset_ms')
        .eq(f.col, f.val)
        .not('lyric_offset_ms', 'is', null)
        .limit(1)
        .maybeSingle();
      if (error) {
        if (isMissingColumnError({ code: error.code, message: error.message, status })) {
          lyricOffsetColUnavailable = true;
          return null;
        }
        if (isMissingOrDeniedTableError({ code: error.code, message: error.message, status })) {
          trackCacheTableUnavailable = true;
          return null;
        }
        continue;
      }
      const val = (data as { lyric_offset_ms?: number | null } | null)?.lyric_offset_ms;
      if (typeof val === 'number' && Number.isFinite(val)) {
        return val;
      }
    } catch {
      return null;
    }
  }
  return null;
}

export async function saveRemoteLyricOffset(params: {
  track: Pick<Track, 'id' | 'title' | 'artist' | 'artwork' | 'source' | 'youtubeId' | 'duration'>;
  queryKey: string;
  offsetMs: number;
}): Promise<void> {
  if (trackCacheTableUnavailable || lyricOffsetColUnavailable) return;
  const sb = getSupabase();
  if (!sb) return;
  const nowIso = new Date().toISOString();
  const safeOffset = Math.round(params.offsetMs);

  try {
    // Prefer updating existing row by youtubeId (video_id) or track_id so shared entries update cleanly
    if (params.track.youtubeId) {
      const { data, error, status } = await sb
        .from('luma_track_cache')
        .update({ lyric_offset_ms: safeOffset, updated_at: nowIso })
        .eq('video_id', params.track.youtubeId)
        .select('query_key');
      if (error) {
        if (isMissingColumnError({ code: error.code, message: error.message, status })) {
          lyricOffsetColUnavailable = true;
          return;
        }
        if (isMissingOrDeniedTableError({ code: error.code, message: error.message, status })) {
          trackCacheTableUnavailable = true;
          return;
        }
      } else if (Array.isArray(data) && data.length > 0) {
        return;
      }
    }

    const { data: byTrack, error: trackErr, status: trackStatus } = await sb
      .from('luma_track_cache')
      .update({ lyric_offset_ms: safeOffset, updated_at: nowIso })
      .eq('track_id', params.track.id)
      .select('query_key');
    if (trackErr) {
      if (isMissingColumnError({ code: trackErr.code, message: trackErr.message, status: trackStatus })) {
        lyricOffsetColUnavailable = true;
        return;
      }
      if (isMissingOrDeniedTableError({ code: trackErr.code, message: trackErr.message, status: trackStatus })) {
        trackCacheTableUnavailable = true;
        return;
      }
    } else if (Array.isArray(byTrack) && byTrack.length > 0) {
      return;
    }

    const { error: upsertErr, status: upsertStatus } = await sb.from('luma_track_cache').upsert(
      {
        query_key: params.queryKey,
        track_id: params.track.id,
        title: params.track.title,
        artist: params.track.artist,
        cover_url: params.track.artwork || '',
        source: params.track.source,
        video_id: params.track.youtubeId || null,
        duration: params.track.duration || 0,
        lyric_offset_ms: safeOffset,
        updated_at: nowIso,
      },
      { onConflict: 'query_key' }
    );
    if (upsertErr) {
      if (isMissingColumnError({ code: upsertErr.code, message: upsertErr.message, status: upsertStatus })) {
        lyricOffsetColUnavailable = true;
      } else if (isMissingOrDeniedTableError({ code: upsertErr.code, message: upsertErr.message, status: upsertStatus })) {
        trackCacheTableUnavailable = true;
      }
    }
  } catch {
    // non-fatal
  }
}

export async function getLyricsTableOffset(trackId: string, userId?: string | null): Promise<number | null> {
  if (!trackId || !userId || lyricsOffsetsTableUnavailable) return null;
  const sb = getSupabase();
  if (!sb) return null;
  try {
    const { data, error, status } = await sb
      .from('lyrics_offsets')
      .select('offset_ms')
      .eq('user_id', userId)
      .eq('track_id', trackId)
      .maybeSingle();
    if (error) {
      if (isMissingOrDeniedTableError({ code: error.code, message: error.message, status })) {
        lyricsOffsetsTableUnavailable = true;
      }
      return null;
    }
    const val = (data as { offset_ms?: number | null } | null)?.offset_ms;
    return typeof val === 'number' && Number.isFinite(val) ? val : null;
  } catch {
    return null;
  }
}

export async function saveLyricsTableOffset(
  trackId: string,
  offsetMs: number,
  userId?: string | null
): Promise<void> {
  if (!trackId || !userId || lyricsOffsetsTableUnavailable) return;
  const sb = getSupabase();
  if (!sb) return;
  try {
    const { error, status } = await sb.from('lyrics_offsets').upsert(
      {
        user_id: userId,
        track_id: trackId,
        offset_ms: Math.round(offsetMs),
      },
      { onConflict: 'user_id,track_id' }
    );
    if (error && isMissingOrDeniedTableError({ code: error.code, message: error.message, status })) {
      lyricsOffsetsTableUnavailable = true;
    }
  } catch {
    // non-fatal
  }
}

export async function saveUserTrackSignal(params: {
  userId?: string;
  trackId: string;
  artist: string;
  mood: string;
  signal: 'skip' | 'complete' | 'like';
  scoreDelta: number;
  playedSeconds?: number;
}): Promise<void> {
  if (!params.userId || !params.trackId || userTrackSignalsTableUnavailable) return;
  const sb = getSupabase();
  if (!sb) return;
  try {
    const { error, status } = await sb.from('user_track_signals').insert({
      user_id: params.userId,
      track_id: params.trackId,
      artist: params.artist,
      mood: params.mood,
      signal: params.signal,
      score_delta: params.scoreDelta,
      played_seconds: Math.round(params.playedSeconds || 0),
      created_at: new Date().toISOString(),
    });
    if (error && isMissingOrDeniedTableError({ code: error.code, message: error.message, status })) {
      userTrackSignalsTableUnavailable = true;
    }
  } catch {
    // non-fatal
  }
}

let userOfflineTracksTableUnavailable = false;

/**
 * Syncs offline download metadata ONLY to Supabase `user_offline_tracks`.
 * Zero audio files/blobs are ever uploaded to Supabase.
 */
export async function upsertUserOfflineTrackMeta(
  userId: string | null | undefined,
  track: Track,
  quality: string
): Promise<void> {
  if (!userId || !track.id || userOfflineTracksTableUnavailable) return;
  const sb = getSupabase();
  if (!sb) return;
  try {
    const { error, status } = await sb.from('user_offline_tracks').upsert(
      {
        user_id: userId,
        track_id: track.id,
        title: track.title,
        artist: track.artist,
        album: track.album || '',
        cover_url: track.artwork || '',
        duration_sec: Math.max(0, Math.round(track.duration || 0)),
        quality,
        saved_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,track_id' }
    );
    if (error && isMissingOrDeniedTableError({ code: error.code, message: error.message, status })) {
      userOfflineTracksTableUnavailable = true;
    }
  } catch {
    // non-fatal
  }
}

export async function deleteUserOfflineTrackMeta(
  userId: string | null | undefined,
  trackId: string
): Promise<void> {
  if (!userId || !trackId || userOfflineTracksTableUnavailable) return;
  const sb = getSupabase();
  if (!sb) return;
  try {
    const { error, status } = await sb
      .from('user_offline_tracks')
      .delete()
      .eq('user_id', userId)
      .eq('track_id', trackId);
    if (error && isMissingOrDeniedTableError({ code: error.code, message: error.message, status })) {
      userOfflineTracksTableUnavailable = true;
    }
  } catch {
    // non-fatal
  }
}
