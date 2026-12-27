import { cleanTrackTitleForLyrics } from './constants';
import { getIdbLyricOffset, setIdbLyricOffset } from './indexedDb';
import { getCustomLyrics, saveCustomLyrics } from './storage';
import {
  getLyricsTableOffset,
  getRemoteLyricOffset,
  saveLyricsTableOffset,
  saveRemoteLyricOffset,
} from './supabase';
import { upsertUserLyricOffset } from './syncService';
import type { LyricLine, LyricsResult, Track } from '../types/music';

export function parseLrc(lrc: string): LyricLine[] {
  const lines = lrc.split(/\r?\n/);
  const parsed: LyricLine[] = [];
  const timeRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;

  for (const raw of lines) {
    const text = raw.replace(timeRegex, '').trim();
    if (!text) continue;
    let match: RegExpExecArray | null;
    timeRegex.lastIndex = 0;
    while ((match = timeRegex.exec(raw)) !== null) {
      const mins = parseInt(match[1], 10);
      const secs = parseInt(match[2], 10);
      const msRaw = match[3] || '0';
      const frac = parseInt(msRaw.padEnd(3, '0').slice(0, 3), 10) / 1000;
      parsed.push({ time: mins * 60 + secs + frac, text });
    }
  }

  return parsed.sort((a, b) => a.time - b.time);
}

export function getLyricsTrackKey(track: Pick<Track, 'title' | 'artist'>): string {
  return `${cleanTrackTitleForLyrics(track.title).toLowerCase()}::${track.artist.split(',')[0].trim().toLowerCase()}`;
}

const lyricsMemoryCache = new Map<string, LyricsResult | null>();
const LYRICS_OFFSET_KEY = 'luma_lyrics_offsets_v1';
const LYRICS_OFFSET_MS_KEY = 'luma_lyrics_offsets_ms_v1';
const MAX_OFFSET_MS = 60_000;

let activeLyricsUserId: string | null = null;

export function setActiveLyricsUserId(userId: string | null): void {
  activeLyricsUserId = userId ? userId.trim() : null;
}

function scopedOffsetMsKey(): string {
  return activeLyricsUserId ? `${LYRICS_OFFSET_MS_KEY}:${activeLyricsUserId}` : LYRICS_OFFSET_MS_KEY;
}

function scopedLegacyOffsetKey(): string {
  return activeLyricsUserId ? `${LYRICS_OFFSET_KEY}:${activeLyricsUserId}` : LYRICS_OFFSET_KEY;
}

export function clampLyricOffsetMs(offsetMs: number): number {
  const rounded = Math.round(offsetMs / 500) * 500;
  return Math.max(-MAX_OFFSET_MS, Math.min(MAX_OFFSET_MS, rounded));
}

export function getLyricsOffsetKey(track: Pick<Track, 'id' | 'youtubeId'>): string {
  if (track.youtubeId) return `yt:${track.youtubeId}`;
  return `id:${track.id}`;
}

/** Hydrates local cache with the user's Supabase lyrics offsets (cloud wins). */
export function hydrateLocalLyricsOffsetsFromCloud(offsets: Record<string, number>): void {
  try {
    const clean: Record<string, number> = {};
    for (const [k, v] of Object.entries(offsets)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        clean[k] = clampLyricOffsetMs(v);
      }
    }
    localStorage.setItem(scopedOffsetMsKey(), JSON.stringify(clean));
  } catch {
    // ignore storage errors
  }
}

/** Applies a single remote Realtime offset update and notifies open lyrics overlays. */
export function applyRemoteLyricOffset(trackKey: string, offsetMs: number): void {
  const clamped = clampLyricOffsetMs(offsetMs);
  writeLocalOffsetMs(trackKey, clamped);
  void setIdbLyricOffset(trackKey, clamped);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('luma:lyric-offset-updated', { detail: { trackKey, offsetMs: clamped } })
    );
  }
}

/** Synchronous localStorage lookup; returns null if no explicit offset has been saved yet. */
export function loadLyricsOffsetMs(
  track: Pick<Track, 'id' | 'youtubeId' | 'title' | 'artist'>
): number | null {
  try {
    const rawMs = localStorage.getItem(scopedOffsetMsKey()) || localStorage.getItem(LYRICS_OFFSET_MS_KEY);
    if (rawMs) {
      const map = JSON.parse(rawMs) as Record<string, number>;
      const primaryKey = getLyricsOffsetKey(track);
      if (typeof map[primaryKey] === 'number' && Number.isFinite(map[primaryKey])) {
        return map[primaryKey];
      }
      if (typeof map[track.id] === 'number' && Number.isFinite(map[track.id])) {
        return map[track.id];
      }
      const idKey = `id:${track.id}`;
      if (typeof map[idKey] === 'number' && Number.isFinite(map[idKey])) {
        return map[idKey];
      }
    }
    // Migrate legacy seconds offset if present
    const legacy = localStorage.getItem(scopedLegacyOffsetKey()) || localStorage.getItem(LYRICS_OFFSET_KEY);
    if (legacy) {
      const map = JSON.parse(legacy) as Record<string, number>;
      const val = map[getLyricsTrackKey(track)];
      if (typeof val === 'number' && Number.isFinite(val) && val !== 0) {
        return clampLyricOffsetMs(Math.round(val * 1000));
      }
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

/** Async cascade: localStorage cache -> IndexedDB -> Supabase user_lyrics_offsets / global fallbacks. */
export async function loadLyricsOffsetMsAsync(
  track: Pick<Track, 'id' | 'youtubeId' | 'title' | 'artist'>
): Promise<number | null> {
  const localHit = loadLyricsOffsetMs(track);
  if (localHit !== null) return localHit;

  const key = getLyricsOffsetKey(track);
  const idbHit = await getIdbLyricOffset(key);
  if (idbHit !== null) {
    writeLocalOffsetMs(key, idbHit);
    return idbHit;
  }

  const tableHit = await getLyricsTableOffset(
    track.youtubeId ? `yt:${track.youtubeId}` : track.id,
    activeLyricsUserId
  );
  if (tableHit !== null) {
    const clamped = clampLyricOffsetMs(tableHit);
    writeLocalOffsetMs(key, clamped);
    void setIdbLyricOffset(key, clamped);
    return clamped;
  }

  const remoteHit = await getRemoteLyricOffset({
    youtubeId: track.youtubeId,
    trackId: track.id,
    queryKey: getLyricsTrackKey(track),
  });
  if (remoteHit !== null) {
    const clamped = clampLyricOffsetMs(remoteHit);
    writeLocalOffsetMs(key, clamped);
    void setIdbLyricOffset(key, clamped);
    return clamped;
  }
  return null;
}

function writeLocalOffsetMs(key: string, offsetMs: number): void {
  try {
    const storageKey = scopedOffsetMsKey();
    const raw = localStorage.getItem(storageKey);
    const map = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    map[key] = clampLyricOffsetMs(offsetMs);
    const keys = Object.keys(map);
    if (keys.length > 250) {
      for (let i = 0; i < keys.length - 250; i++) delete map[keys[i]];
    }
    localStorage.setItem(storageKey, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function saveLyricsOffsetMs(
  track: Pick<Track, 'id' | 'title' | 'artist' | 'artwork' | 'source' | 'youtubeId' | 'duration'>,
  offsetMs: number
): void {
  const clamped = clampLyricOffsetMs(offsetMs);
  const key = getLyricsOffsetKey(track);
  writeLocalOffsetMs(key, clamped);
  void setIdbLyricOffset(key, clamped);
  if (activeLyricsUserId) {
    void upsertUserLyricOffset(activeLyricsUserId, {
      trackKey: key,
      trackId: track.id,
      youtubeId: track.youtubeId,
      offsetMs: clamped,
    });
  } else {
    void saveLyricsTableOffset(track.youtubeId ? `yt:${track.youtubeId}` : track.id, clamped, activeLyricsUserId);
  }
  void saveRemoteLyricOffset({
    track,
    queryKey: getLyricsTrackKey(track),
    offsetMs: clamped,
  });
}

export function loadLyricsOffset(trackKey: string): number {
  try {
    const raw = localStorage.getItem(scopedLegacyOffsetKey()) || localStorage.getItem(LYRICS_OFFSET_KEY);
    if (!raw) return 0;
    const map = JSON.parse(raw) as Record<string, number>;
    const val = map[trackKey];
    return typeof val === 'number' && Number.isFinite(val) ? val : 0;
  } catch {
    return 0;
  }
}

export function saveLyricsOffset(trackKey: string, offsetSec: number): void {
  try {
    const storageKey = scopedLegacyOffsetKey();
    const raw = localStorage.getItem(storageKey);
    const map = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    const rounded = Math.round(offsetSec * 2) / 2;
    if (rounded === 0) {
      delete map[trackKey];
    } else {
      map[trackKey] = Math.max(-60, Math.min(60, rounded));
    }
    localStorage.setItem(storageKey, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 4000): Promise<Response> {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(id);
  }
}

export function saveLocalTrackLyrics(track: Pick<Track, 'title' | 'artist'>, rawText: string): LyricsResult | null {
  const key = getLyricsTrackKey(track);
  saveCustomLyrics(key, rawText);
  if (!rawText.trim()) {
    lyricsMemoryCache.delete(key);
    return null;
  }
  const hasTimestamps = /\[\d{1,2}:\d{2}/.test(rawText);
  const result: LyricsResult = {
    synced: hasTimestamps ? parseLrc(rawText) : [],
    plain: hasTimestamps ? rawText.replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g, '').trim() : rawText.trim(),
    source: 'Saved Locally',
  };
  lyricsMemoryCache.set(key, result);
  return result;
}

/**
 * Multi-Source Lyrics Engine:
 *  0. User's locally saved custom lyrics (if present)
 *  1. LRCLIB exact match (/api/get) for time-synced lyrics
 *  2. LRCLIB fuzzy search (/api/search) stripping (Official Video), (Lyrics), feat., etc.
 *  3. Plain lyrics fallback from LRCLIB or https://api.lyrics.ovh/v1/{artist}/{title}
 */
export async function fetchLyrics(
  track: Pick<Track, 'title' | 'artist' | 'album' | 'duration'> & Partial<Pick<Track, 'source' | 'youtubeId'>>,
  options: { skipCache?: boolean; overrideTitle?: string; overrideArtist?: string } = {}
): Promise<LyricsResult | null> {
  const baseKey = getLyricsTrackKey(track);
  const isStrictDurationMatch = (lyricDurRaw: unknown, trackDur: number): boolean => {
    const lyricDur = Number(lyricDurRaw) || 0;
    if (!trackDur || !lyricDur) return true;
    return Math.abs(trackDur - lyricDur) <= 3;
  };
  const isOffsetEligibleDuration = (lyricDurRaw: unknown, trackDur: number): boolean => {
    const lyricDur = Number(lyricDurRaw) || 0;
    if (!trackDur || !lyricDur) return true;
    return Math.abs(trackDur - lyricDur) <= 45;
  };

  // 0. Check local custom lyrics first (unless manually searching a different query)
  if (!options.overrideTitle && !options.overrideArtist) {
    const custom = getCustomLyrics(baseKey);
    if (custom) {
      const hasTimestamps = /\[\d{1,2}:\d{2}/.test(custom);
      return {
        synced: hasTimestamps ? parseLrc(custom) : [],
        plain: hasTimestamps ? custom.replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g, '').trim() : custom,
        source: 'Saved Locally',
      };
    }
    if (!options.skipCache && lyricsMemoryCache.has(baseKey)) {
      return lyricsMemoryCache.get(baseKey) || null;
    }
  }

  const rawTitle = options.overrideTitle || track.title;
  const rawArtist = options.overrideArtist || track.artist;
  const cleanTitle = cleanTrackTitleForLyrics(rawTitle);
  const primaryArtist = rawArtist
    .split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0]
    .replace(/\s*-\s*Topic$/i, '')
    .trim();

  // 1. LRCLIB exact /api/get
  try {
    const params = new URLSearchParams({
      track_name: cleanTitle,
      artist_name: primaryArtist,
    });
    if (track.album && track.album !== 'YouTube' && !options.overrideTitle) {
      params.set('album_name', cleanTrackTitleForLyrics(track.album));
    }
    if (track.duration > 0 && !options.overrideTitle) {
      params.set('duration', String(Math.round(track.duration)));
    }
    const res = await fetchJsonWithTimeout(`https://lrclib.net/api/get?${params.toString()}`, 3200);
    if (res.ok) {
      const data = await res.json();
      const durOk = isStrictDurationMatch(data?.duration, track.duration);
      if (durOk && (data?.syncedLyrics || data?.plainLyrics || data?.instrumental)) {
        const result: LyricsResult = {
          synced: data.syncedLyrics ? parseLrc(data.syncedLyrics) : [],
          plain: data.plainLyrics || '',
          instrumental: Boolean(data.instrumental),
          source: 'LRCLIB',
          duration: Number(data?.duration) > 0 ? Number(data.duration) : undefined,
        };
        lyricsMemoryCache.set(baseKey, result);
        return result;
      }
    }
  } catch {
    // continue to step 2
  }

  // 2. LRCLIB fuzzy /api/search: strict <= 3s match first, else closest <= 45s synced candidate for auto-offset
  try {
    const searchQueries = [`${cleanTitle} ${primaryArtist}`, cleanTitle];
    for (const q of searchQueries) {
      const searchRes = await fetchJsonWithTimeout(
        `https://lrclib.net/api/search?q=${encodeURIComponent(q.trim())}`,
        3200
      );
      if (!searchRes.ok) continue;
      const rows = (await searchRes.json()) as Array<{
        trackName?: string;
        artistName?: string;
        duration?: number;
        syncedLyrics?: string;
        plainLyrics?: string;
        instrumental?: boolean;
      }>;
      if (!Array.isArray(rows) || rows.length === 0) continue;

      const pickClosest = (list: typeof rows) => {
        if (!track.duration || list.length === 1) return list[0];
        return [...list].sort(
          (a, b) =>
            Math.abs((a.duration || track.duration) - track.duration) -
            Math.abs((b.duration || track.duration) - track.duration)
        )[0];
      };

      const strictMatches =
        track.duration > 0
          ? rows.filter((r) => isStrictDurationMatch(r.duration, track.duration))
          : rows;
      const strictSynced = strictMatches.filter((r) => r.syncedLyrics);

      const offsetMatches =
        track.duration > 0
          ? rows.filter((r) => r.syncedLyrics && isOffsetEligibleDuration(r.duration, track.duration))
          : [];

      const best =
        strictSynced.length > 0
          ? pickClosest(strictSynced)
          : offsetMatches.length > 0
            ? pickClosest(offsetMatches)
            : strictMatches.find((r) => r.plainLyrics) || rows.find((r) => r.plainLyrics) || null;

      if (best && (best.syncedLyrics || best.plainLyrics || best.instrumental)) {
        const allowSynced = isOffsetEligibleDuration(best.duration, track.duration);
        const result: LyricsResult = {
          synced: allowSynced && best.syncedLyrics ? parseLrc(best.syncedLyrics) : [],
          plain: best.plainLyrics || '',
          instrumental: Boolean(best.instrumental),
          source: 'LRCLIB',
          duration: Number(best?.duration) > 0 ? Number(best.duration) : undefined,
        };
        lyricsMemoryCache.set(baseKey, result);
        return result;
      }
    }
  } catch {
    // continue to step 3
  }

  // 3. Plain lyrics fallback via lyrics.ovh
  try {
    const ovhRes = await fetchJsonWithTimeout(
      `https://api.lyrics.ovh/v1/${encodeURIComponent(primaryArtist)}/${encodeURIComponent(cleanTitle)}`,
      3400
    );
    if (ovhRes.ok) {
      const data = await ovhRes.json();
      if (data?.lyrics && typeof data.lyrics === 'string' && data.lyrics.trim().length > 10) {
        const result: LyricsResult = {
          synced: [],
          plain: data.lyrics.trim(),
          source: 'LRCLIB Plain',
        };
        lyricsMemoryCache.set(baseKey, result);
        return result;
      }
    }
  } catch {
    // fall through to auto-generated fallback
  }

  // 4. Clean auto-generated fallback note (marked with subtle "Auto-generated" badge)
  const fallbackNote = [
    `${cleanTitle || rawTitle}`,
    `by ${primaryArtist || rawArtist}`,
    '',
    'No database lyrics matched this track yet.',
    'Sit back and enjoy the music — synced lyrics will appear automatically once indexed.',
  ].join('\n');

  const fallbackResult: LyricsResult = {
    synced: [],
    plain: fallbackNote,
    source: 'Auto-generated',
    autoGenerated: true,
  };
  if (!options.overrideTitle && !options.overrideArtist) {
    lyricsMemoryCache.set(baseKey, fallbackResult);
  }
  return fallbackResult;
}

