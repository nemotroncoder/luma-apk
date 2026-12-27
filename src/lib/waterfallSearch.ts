import {
  DEFAULT_ALBUM_ART,
  isPreviewOrShortStream,
  isValidOfficialAlbum,
  isValidOfficialTrack,
  isValidOriginalTrack,
  NOISE_FILTER_TERMS,
  normalizeText,
  trackMatchesArtistStrictly,
  upgradeArtwork,
} from './constants';
import {
  canUseYtDataApiSearch,
  getCachedResolvedTrack,
  getLocalYtCache,
  getLocalYtVideoCache,
  getYtDailySearchUsage,
  invalidateCachedResolvedTrack,
  recordYtDataApiSearchCall,
  setCachedResolvedTrack,
  setLocalYtCache,
  setLocalYtVideoCache,
  YT_DAILY_SEARCH_LIMIT,
} from './storage';
import { deleteIdbStreamUrl, getIdbStreamUrl, setIdbStreamUrl } from './indexedDb';
import {
  buildJioSaavnProxyUrl,
  getGlobalSearchCache,
  getRemoteTrackCache,
  getRemoteYtSearchCache,
  getSupabase,
  normalizeGlobalCacheKey,
  setGlobalSearchCache,
  setRemoteTrackCache,
  setRemoteYtSearchCache,
  type RemoteYtSearchCacheRow,
} from './supabase';
import type {
  AlbumSummary,
  ArtistDetail,
  ArtistSummary,
  AudioQualityUrl,
  PlaylistSummary,
  Track,
} from '../types/music';
import {
  buildNormalizedQueryVariants,
  deriveArtistsFromTracks,
  getRankedSearchLru,
  hasExactArtistOrTitleMatch,
  isSongTitleOrLyricQuery,
  normalizeSearchText,
  rankSearchTracks,
  setRankedSearchLru,
} from './searchRanker';

const YT_API_KEY = (import.meta.env.VITE_YT_API_KEY as string | undefined)?.trim() || '';
const JAMENDO_CLIENT_ID = (import.meta.env.VITE_JAMENDO_CLIENT_ID as string | undefined)?.trim() || '';

const FAST_RACE_TIMEOUT_MS = 2500; // strict 2.5s timeout per mirror/source in parallel Promise.any race
const SAAVN_RESOLVE_TIMEOUT_MS = 5000; // per-mirror timeout for resilient sequential JioSaavn rotation
const SAAVN_RETRY_BACKOFF_MS = [400, 800]; // backoff delays between sequential mirror retries
const PUBLIC_AUDIO_RACE_TIMEOUT_MS = 4000; // ~4s timeout per Piped/Invidious mirror with rotation
const YT_FALLBACK_TIMEOUT_MS = 12000; // generous 12s timeout for cold starts / slow fallback responses
const YT_FALLBACK_MAX_RETRIES = 2; // initial attempt + 2 automatic retries
const SEARCH_TIMEOUT_MS = 4500;

const PIPED_500_COOLDOWN_MS = 5 * 60 * 1000; // 5-minute circuit breaker when a Piped/Invidious host fails
const publicEndpointCooldownUntil = new Map<string, number>();

const PUBLIC_AUDIO_ENDPOINTS: Array<{ type: 'piped' | 'invidious'; base: string }> = [
  { type: 'piped', base: 'https://api.piped.private.coffee' },
  { type: 'piped', base: 'https://pipedapi.kavin.rocks' },
  { type: 'invidious', base: 'https://invidious.nerdvpn.de' },
  { type: 'invidious', base: 'https://yewtu.be' },
];

function getActivePublicAudioEndpoints(): Array<{ type: 'piped' | 'invidious'; base: string }> {
  const now = Date.now();
  return PUBLIC_AUDIO_ENDPOINTS.filter((ep) => {
    const until = publicEndpointCooldownUntil.get(ep.base) || 0;
    return until <= now;
  });
}

function recordPublicEndpointStatus(base: string, status: number): void {
  if (status >= 500) {
    const prevUntil = publicEndpointCooldownUntil.get(base) || 0;
    const nextUntil = Date.now() + PIPED_500_COOLDOWN_MS;
    publicEndpointCooldownUntil.set(base, nextUntil);
    if (prevUntil <= Date.now()) {
      console.warn(`[Piped] ${base} returned HTTP ${status}; cooling down for ${PIPED_500_COOLDOWN_MS / 60000}m`);
    }
  } else if (status >= 200 && status < 300) {
    publicEndpointCooldownUntil.delete(base);
  }
}

const AUDIUS_DISCOVERY_ENDPOINTS = [
  'https://discoveryprovider.audius.co',
  'https://discoveryprovider2.audius.co',
];

let fastestSaavnMirror: string | null = null;

const SAAVN_PROXY_ID = 'jiosaavn-proxy';

const SAAVN_MIRRORS = [SAAVN_PROXY_ID];

const CORS_PROXIES = [
  (url: string) => `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
];

export function invalidateYtAudioStream(_videoId: string): void {
  // Legacy no-op retained for compatibility; direct stream URLs live in directUrlMemCache/IDB
}

function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: string }).name;
  const message = (err as { message?: string }).message;
  return name === 'AbortError' || message === 'aborted';
}

function createLinkedRaceController(externalSignal?: AbortSignal): {
  controller: AbortController;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  return {
    controller,
    cleanup: () => {
      externalSignal?.removeEventListener('abort', onExternalAbort);
    },
  };
}

async function fetchWithTimeout(
  url: string,
  timeoutMs = SAAVN_RESOLVE_TIMEOUT_MS,
  externalSignal?: AbortSignal
): Promise<Response> {
  if (externalSignal?.aborted) {
    const abortErr = new Error('aborted');
    abortErr.name = 'AbortError';
    throw abortErr;
  }
  const controller = new AbortController();
  let timedOut = false;
  const id = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });
  try {
    return await fetch(url, { signal: controller.signal });
  } catch (err) {
    if (timedOut) {
      const timeoutErr = new Error(`timeout after ${timeoutMs}ms`);
      timeoutErr.name = 'TimeoutError';
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(id);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

const YT_KEYWORD_BLACKLIST = [
  '#shorts',
  'shorts',
  'cover',
  'status',
  'whatsapp',
  'reel',
  'reels',
  'tiktok',
  'karaoke',
  'reaction',
  '8d',
  'slowed',
  'reverb',
  'nightcore',
  'mashup',
];

const MIN_YT_DURATION_SEC = 110;
const HARD_MIN_YT_DURATION_SEC = 61; // Never allow <= 60s (blocks YouTube Shorts)
const MAX_YT_DURATION_SEC = 600; // Reject 1-hour loops/compilations (>10 min)

function stripPunctuationForMatch(str: string): string {
  return (str || '')
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/'/g, '')
    .replace(/\(.*?(official|video|audio|lyric|lyrics|visualizer|hd|4k|8k|mv|remaster|full song|full video|from\b).*?\)/gi, ' ')
    .replace(/\[.*?(official|video|audio|lyric|lyrics|visualizer|hd|4k|8k|mv|remaster|full song|full video|from\b).*?\]/gi, ' ')
    .replace(/\|.*$/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function shouldKeepTrack(title: string, query: string): boolean {
  if (!isValidOriginalTrack({ title }, query)) return false;
  const lowTitle = title.toLowerCase();
  const lowQuery = query.toLowerCase();
  for (const term of NOISE_FILTER_TERMS) {
    if (lowTitle.includes(term) && !lowQuery.includes(term)) {
      return false;
    }
  }
  return true;
}

function hasBlacklistedYtKeyword(title: string, query: string): boolean {
  const lowTitle = (title || '').toLowerCase();
  const lowQuery = (query || '').toLowerCase();
  for (const kw of YT_KEYWORD_BLACKLIST) {
    if (lowQuery.includes(kw)) continue;
    if (kw.startsWith('#')) {
      if (lowTitle.includes(kw)) return true;
    } else {
      const rx = new RegExp(`(?:^|[^a-z0-9])${kw}(?:[^a-z0-9]|$)`, 'i');
      if (rx.test(lowTitle)) return true;
    }
  }
  return false;
}

function isYouTubeDurationValid(durationSec: number | undefined, expectedDurationSec = 0): boolean {
  if (!durationSec || !Number.isFinite(durationSec) || durationSec <= 0) return false;
  if (durationSec <= 60) return false; // Never play <= 60s Shorts/clips
  if (durationSec > MAX_YT_DURATION_SEC) return false;
  // Allow tracks under 110s ONLY if expected track duration is explicitly confirmed under 2 min
  if (expectedDurationSec > 0 && expectedDurationSec < 120) {
    return durationSec >= Math.max(HARD_MIN_YT_DURATION_SEC, expectedDurationSec - 20);
  }
  return durationSec >= MIN_YT_DURATION_SEC;
}

function parseIso8601Duration(iso: string | undefined): number {
  if (!iso) return 0;
  const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/i);
  if (!m) return 0;
  const hours = parseInt(m[1] || '0', 10);
  const mins = parseInt(m[2] || '0', 10);
  const secs = parseInt(m[3] || '0', 10);
  return hours * 3600 + mins * 60 + secs;
}

function isDurationClose(candidateSec: number | undefined, targetSec: number | undefined, toleranceSec = 5): boolean {
  if (!candidateSec || candidateSec <= 0 || !targetSec || targetSec <= 0) return true;
  return Math.abs(candidateSec - targetSec) <= toleranceSec;
}

function tokenOverlapScore(candidate: string, target: string): number {
  const cTokens = new Set(stripPunctuationForMatch(candidate).split(' ').filter(Boolean));
  const tTokens = stripPunctuationForMatch(target).split(' ').filter(Boolean);
  if (tTokens.length === 0) return 0;
  let hits = 0;
  for (const t of tTokens) {
    if (cTokens.has(t)) hits += 1;
  }
  return hits / tTokens.length;
}

function isSlowConnection(): boolean {
  try {
    const conn = (navigator as Navigator & { connection?: { effectiveType?: string; saveData?: boolean } })
      .connection;
    if (!conn) return false;
    const t = conn.effectiveType || '';
    return t === 'slow-2g' || t === '2g';
  } catch {
    return false;
  }
}

export function pickSaavnUrl(urls: AudioQualityUrl[] | undefined, _dataSaver?: boolean): string | undefined {
  if (!urls || urls.length === 0) return undefined;
  const valid = urls.filter((u) => typeof u.url === 'string' && /^https?:\/\//i.test(u.url.trim()));
  if (valid.length === 0) return undefined;
  const sorted = [...valid].sort((a, b) => {
    const qa = parseInt(a.quality, 10) || 0;
    const qb = parseInt(b.quality, 10) || 0;
    return qb - qa;
  });
  // Always-on maximum quality: 320kbps -> 160kbps -> 96kbps (step down ONLY on 2g / slow-2g)
  if (isSlowConnection()) {
    return (
      sorted.find((u) => u.quality.includes('96'))?.url ||
      sorted.find((u) => u.quality.includes('160'))?.url ||
      sorted.find((u) => u.quality.includes('320'))?.url ||
      sorted[sorted.length - 1]?.url
    );
  }
  return (
    sorted.find((u) => u.quality.includes('320'))?.url ||
    sorted.find((u) => u.quality.includes('160'))?.url ||
    sorted.find((u) => u.quality.includes('96'))?.url ||
    sorted[0]?.url
  );
}

/**
 * Selects the JioSaavn stream URL matching a user's preferred offline Download Quality
 * (`96kbps`, `160kbps`, or `320kbps`), falling back cleanly to the closest bitrate.
 */
export function pickSaavnUrlForQuality(
  urls: AudioQualityUrl[] | undefined,
  quality: '96kbps' | '160kbps' | '320kbps' = '160kbps'
): string | undefined {
  if (!urls || urls.length === 0) return undefined;
  const valid = urls.filter((u) => typeof u.url === 'string' && /^https?:\/\//i.test(u.url.trim()));
  if (valid.length === 0) return undefined;
  const findBy = (kbps: string) => valid.find((u) => u.quality.includes(kbps))?.url;
  if (quality === '96kbps') {
    return findBy('96') || findBy('160') || findBy('320') || valid[0]?.url;
  }
  if (quality === '320kbps') {
    return findBy('320') || findBy('160') || findBy('96') || valid[0]?.url;
  }
  return findBy('160') || findBy('96') || findBy('320') || valid[0]?.url;
}

interface ItunesTruth {
  trackName: string;
  artistName: string;
  collectionName: string;
  artworkUrl100?: string;
  primaryGenreName?: string;
  releaseDate?: string;
  trackTimeMillis?: number;
  artistId?: number;
  collectionId?: number;
}

async function fetchItunesGroundTruth(
  query: string,
  signal?: AbortSignal,
  limit = 50
): Promise<ItunesTruth[]> {
  try {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&entity=song&limit=${limit}`;
    const res = await fetchWithTimeout(url, SEARCH_TIMEOUT_MS, signal);
    if (!res.ok) return [];
    const data = await res.json();
    return (data.results || []) as ItunesTruth[];
  } catch {
    return [];
  }
}

interface ItunesAlbumRow {
  collectionId?: number;
  collectionName?: string;
  artistName?: string;
  artworkUrl100?: string;
  releaseDate?: string;
  trackCount?: number;
}

async function fetchItunesAlbums(
  query: string,
  limit = 20,
  signal?: AbortSignal
): Promise<AlbumSummary[]> {
  try {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&entity=album&limit=${limit}`;
    const res = await fetchWithTimeout(url, SEARCH_TIMEOUT_MS, signal);
    if (!res.ok) return [];
    const data = await res.json();
    const rows = (data.results || []) as ItunesAlbumRow[];
    const seen = new Set<string>();
    const out: AlbumSummary[] = [];
    for (const c of rows) {
      if (!c.collectionId || !c.collectionName) continue;
      const id = String(c.collectionId);
      if (seen.has(id)) continue;
      seen.add(id);
      const count = Number(c.trackCount) || 0;
      const lowTitle = c.collectionName.toLowerCase();
      out.push({
        id,
        title: c.collectionName,
        artist: c.artistName || '',
        artwork: upgradeArtwork(c.artworkUrl100, 500),
        year: c.releaseDate ? c.releaseDate.slice(0, 4) : undefined,
        trackCount: count,
        type: count <= 3 || lowTitle.includes(' - single') || lowTitle.includes(' - ep') ? 'single' : 'album',
      });
    }
    return out;
  } catch {
    return [];
  }
}

function isDirectHttpUrl(value: unknown): value is string {
  return typeof value === 'string' && /^https?:\/\//i.test(value.trim());
}

function extractSaavnStreamUrls(item: Record<string, unknown>): {
  streamUrls: AudioQualityUrl[];
  hasEncryptedOnly: boolean;
} {
  const collected: AudioQualityUrl[] = [];
  const seen = new Set<string>();
  const pushUrl = (quality: unknown, rawUrl: unknown) => {
    if (!isDirectHttpUrl(rawUrl)) return;
    const url = rawUrl.trim();
    if (seen.has(url)) return;
    seen.add(url);
    collected.push({ quality: String(quality || ''), url });
  };

  const moreInfo = (item.more_info as Record<string, unknown> | undefined) || undefined;

  // Shape 1: downloadUrl array of { quality, url } or { quality, link } (or string)
  const rawDownloadUrl = item.downloadUrl;
  if (Array.isArray(rawDownloadUrl)) {
    for (const d of rawDownloadUrl) {
      if (typeof d === 'string') {
        pushUrl('unknown', d);
      } else if (d && typeof d === 'object') {
        const obj = d as { quality?: string; url?: string; link?: string };
        pushUrl(obj.quality, obj.url || obj.link);
      }
    }
  } else {
    pushUrl('unknown', rawDownloadUrl);
  }

  // Shape 2: download_url (string or array) on root or more_info
  for (const field of [item.download_url, moreInfo?.download_url]) {
    if (Array.isArray(field)) {
      for (const d of field) {
        if (typeof d === 'string') {
          pushUrl('unknown', d);
        } else if (d && typeof d === 'object') {
          const obj = d as { quality?: string; url?: string; link?: string };
          pushUrl(obj.quality, obj.url || obj.link);
        }
      }
    } else {
      pushUrl('unknown', field);
    }
  }

  // Shape 3: media_url / vlink on root or more_info
  pushUrl('unknown', item.media_url);
  pushUrl('unknown', moreInfo?.media_url);
  pushUrl('unknown', moreInfo?.vlink);

  // Detect encrypted_media_url-only payloads so logs explain why a mirror lacked playable URLs
  const hasEncryptedOnly =
    collected.length === 0 &&
    Boolean(
      (typeof moreInfo?.encrypted_media_url === 'string' && moreInfo.encrypted_media_url.trim()) ||
        (typeof item.encrypted_media_url === 'string' && item.encrypted_media_url.trim())
    );

  return { streamUrls: collected, hasEncryptedOnly };
}

function parseSaavnRowsDetailed(rows: Array<Record<string, unknown>>): {
  tracks: Track[];
  encryptedOnlyCount: number;
} {
  let encryptedOnlyCount = 0;
  const tracks = rows
    .map((item) => {
      const moreInfo = (item.more_info as Record<string, unknown> | undefined) || undefined;
      const { streamUrls, hasEncryptedOnly } = extractSaavnStreamUrls(item);
      if (hasEncryptedOnly) encryptedOnlyCount += 1;

      const bestImg = pickBestSaavnImage(item.image || moreInfo?.image, 600);

      const artistsObj = item.artists as { primary?: Array<{ name?: string; id?: string }> } | undefined;
      const moreArtistMap = moreInfo?.artistMap as
        | { primary_artists?: Array<{ name?: string; id?: string }> }
        | undefined;
      const primaryArtists = artistsObj?.primary || moreArtistMap?.primary_artists || [];
      const artistNames =
        primaryArtists.map((a) => a.name).filter(Boolean).join(', ') ||
        String(
          item.primaryArtists ||
            moreInfo?.singers ||
            moreInfo?.music ||
            item.subtitle ||
            'Unknown Artist'
        );

      const albumObj = item.album as { name?: string; id?: string } | undefined;
      const albumName =
        typeof item.album === 'string'
          ? item.album
          : String(albumObj?.name || moreInfo?.album || '');
      const albumId = albumObj?.id
        ? String(albumObj.id)
        : moreInfo?.album_id
          ? String(moreInfo.album_id)
          : undefined;
      const duration = Number(item.duration ?? moreInfo?.duration) || 0;
      const language = String(item.language || moreInfo?.language || '');
      const yearRaw = item.year ?? moreInfo?.year;
      const playCountRaw = Number(item.playCount ?? item.play_count ?? moreInfo?.play_count) || 0;

      return {
        id: `saavn_${String(item.id)}`,
        title: decodeHtml(String(item.name || item.title || 'Untitled')),
        artist: decodeHtml(artistNames),
        artistId: primaryArtists[0]?.id ? String(primaryArtists[0].id) : undefined,
        album: decodeHtml(albumName),
        albumId,
        artwork: bestImg,
        duration,
        year: yearRaw ? String(yearRaw) : undefined,
        genre: language || 'Music',
        language,
        source: 'jiosaavn' as const,
        streamUrls,
        streamUrl: pickSaavnUrl(streamUrls, false),
        isExplicit: Boolean(item.explicitContent ?? item.explicit_content),
        playCount: playCountRaw > 0 ? playCountRaw : undefined,
      };
    })
    .filter((t) => Boolean(t.streamUrl));

  return { tracks, encryptedOnlyCount };
}

function parseSaavnRows(rows: Array<Record<string, unknown>>): Track[] {
  return parseSaavnRowsDetailed(rows).tracks;
}

function pickBestSaavnImage(imgs: unknown, size = 500): string {
  if (typeof imgs === 'string' && imgs.trim()) return upgradeArtwork(imgs, size);
  if (!Array.isArray(imgs) || imgs.length === 0) return DEFAULT_ALBUM_ART;
  const list = imgs as Array<{ quality?: string; url?: string; link?: string }>;
  const best =
    list.find((i) => String(i.quality).includes('500'))?.url ||
    list.find((i) => String(i.quality).includes('500'))?.link ||
    list[list.length - 1]?.url ||
    list[list.length - 1]?.link ||
    DEFAULT_ALBUM_ART;
  return upgradeArtwork(best, size);
}

function buildQueryVariants(query: string): string[] {
  return buildNormalizedQueryVariants(query);
}

function artistNamesMatch(candidateArtist: string, targetArtist: string): boolean {
  const targetNorm = stripPunctuationForMatch(targetArtist);
  const candNorm = stripPunctuationForMatch(candidateArtist);
  if (!targetNorm || !candNorm) return false;
  if (candNorm.includes(targetNorm)) return true;
  const targetTokens = targetNorm.split(' ').filter((t) => t.length >= 2);
  if (targetTokens.length === 0) return false;
  const candTokens = new Set(candNorm.split(' ').filter(Boolean));
  const hits = targetTokens.filter((t) => candTokens.has(t)).length;
  return hits / targetTokens.length >= 0.75;
}

function extractSaavnRowsFromEnvelope(json: Record<string, unknown> | null | undefined): {
  rows: Array<Record<string, unknown>>;
  total: number;
} {
  if (!json || typeof json !== 'object') return { rows: [], total: 0 };
  const data = (json.data as Record<string, unknown> | undefined) || undefined;
  const songsObj = (data?.songs as Record<string, unknown> | undefined) || undefined;
  const rawRows =
    (Array.isArray(data?.results) && data.results) ||
    (Array.isArray(songsObj?.results) && songsObj.results) ||
    (Array.isArray(json.results) && json.results) ||
    (Array.isArray(json.songs) && json.songs) ||
    [];
  const total = Number(data?.total ?? songsObj?.total ?? json.total) || rawRows.length;
  return { rows: rawRows as Array<Record<string, unknown>>, total };
}

function summarizeError(err: unknown): string {
  if (err instanceof Error) {
    return err.name && err.name !== 'Error' ? `${err.name}: ${err.message}` : err.message;
  }
  return String(err);
}

async function querySaavnMirrorPaged(
  base: string,
  query: string,
  page: number,
  limit: number,
  timeoutMs: number,
  signal?: AbortSignal,
  exactTimeout = false
): Promise<{ tracks: Track[]; total: number; mirror: string }> {
  const effectiveTimeout = exactTimeout ? timeoutMs : Math.max(4200, timeoutMs);
  const url = buildJioSaavnProxyUrl('/search/songs', { query, limit, page });
  if (!url) {
    throw new Error(`${base} -> Supabase URL not configured`);
  }
  console.info(`[JioSaavn] Searching: "${query}" via ${base}`);
  let res: Response;
  try {
    res = await fetchWithTimeout(url, effectiveTimeout, signal);
  } catch (err) {
    if (isAbortError(err) && signal?.aborted) {
      throw err;
    }
    const reason = summarizeError(err);
    console.warn(`[JioSaavn] Mirror error (${base}) for "${query}": ${reason}`);
    throw new Error(`${base} -> ${reason}`);
  }
  if (!res.ok) {
    const msg = `HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''}`;
    console.warn(`[JioSaavn] ${msg} from ${base} for "${query}"`);
    throw new Error(`${base} -> ${msg}`);
  }
  let json: Record<string, unknown>;
  try {
    json = (await res.json()) as Record<string, unknown>;
  } catch (err) {
    const reason = summarizeError(err);
    console.warn(`[JioSaavn] Invalid JSON from ${base} for "${query}": ${reason}`);
    throw new Error(`${base} -> invalid JSON (${reason})`);
  }
  if (json.success === false) {
    console.warn(`[JioSaavn] Proxy returned success=false from ${base} for "${query}"`);
    throw new Error(`${base} -> success=false`);
  }
  const { rows, total } = extractSaavnRowsFromEnvelope(json);
  if (rows.length === 0) {
    console.warn(
      `[JioSaavn] Empty results from ${base} for "${query}" (keys: ${Object.keys(json || {}).join(', ') || 'none'})`
    );
    throw new Error(`${base} -> empty results`);
  }
  const { tracks: parsed, encryptedOnlyCount } = parseSaavnRowsDetailed(rows);
  if (parsed.length === 0) {
    const sampleKeys = Object.keys(rows[0] || {}).join(', ');
    console.warn(
      `[JioSaavn] Results found (${rows.length}) but no playable URL from ${base} for "${query}" — sample keys: [${sampleKeys}]${encryptedOnlyCount > 0 ? ` (${encryptedOnlyCount} had encrypted_media_url only)` : ''}`
    );
    throw new Error(
      `${base} -> ${rows.length} rows but no playable URL${encryptedOnlyCount > 0 ? ' (encrypted_media_url only)' : ''}`
    );
  }
  const resolvedSource = typeof json.source === 'string' && json.source ? json.source : base;
  fastestSaavnMirror = base;
  return { tracks: parsed, total: total || parsed.length, mirror: resolvedSource };
}

async function querySaavnMirror(
  base: string,
  query: string,
  limit: number,
  timeoutMs: number,
  signal?: AbortSignal,
  exactTimeout = false
): Promise<{ tracks: Track[]; mirror: string }> {
  const res = await querySaavnMirrorPaged(base, query, 1, limit, timeoutMs, signal, exactTimeout);
  return { tracks: res.tracks, mirror: res.mirror };
}

async function searchSaavnSongsPaged(
  query: string,
  page = 1,
  limit = 40,
  timeoutMs = SEARCH_TIMEOUT_MS,
  signal?: AbortSignal
): Promise<{ tracks: Track[]; total: number }> {
  if (signal?.aborted) return { tracks: [], total: 0 };
  const { controller, cleanup } = createLinkedRaceController(signal);
  try {
    const winner = await Promise.any(
      SAAVN_MIRRORS.map((base) => querySaavnMirrorPaged(base, query, page, limit, timeoutMs, controller.signal))
    );
    controller.abort();
    return { tracks: winner.tracks, total: winner.total };
  } catch (err) {
    if (!signal?.aborted) {
      const reasons =
        err instanceof AggregateError ? err.errors.map(summarizeError) : [summarizeError(err)];
      console.warn(`[JioSaavn] All mirrors failed for search "${query}":`, reasons);
    }
    return { tracks: [], total: 0 };
  } finally {
    controller.abort();
    cleanup();
  }
}

async function searchJioSaavn(query: string, limit = 12, timeoutMs = SEARCH_TIMEOUT_MS, signal?: AbortSignal): Promise<Track[]> {
  const res = await searchSaavnSongsPaged(query, 1, limit, timeoutMs, signal);
  return res.tracks;
}

async function raceSaavnEndpoints<T>(
  path: string,
  parse: (json: Record<string, unknown>) => T | null,
  timeoutMs = SEARCH_TIMEOUT_MS,
  signal?: AbortSignal
): Promise<T | null> {
  if (signal?.aborted) return null;
  const { controller, cleanup } = createLinkedRaceController(signal);
  try {
    const mirrors = fastestSaavnMirror
      ? [fastestSaavnMirror, ...SAAVN_MIRRORS.filter((m) => m !== fastestSaavnMirror)]
      : SAAVN_MIRRORS;
    const winner = await Promise.any(
      mirrors.map(async (base) => {
        const proxyUrl = buildJioSaavnProxyUrl(path);
        if (!proxyUrl) throw new Error(`${base} -> Supabase URL not configured`);
        const res = await fetchWithTimeout(proxyUrl, Math.max(4200, timeoutMs), controller.signal);
        if (!res.ok) throw new Error(`${base} -> HTTP ${res.status}`);
        const json = (await res.json()) as Record<string, unknown>;
        const parsed = parse(json);
        if (parsed === null) throw new Error(`${base} -> empty payload`);
        fastestSaavnMirror = base;
        return parsed;
      })
    );
    controller.abort();
    return winner;
  } catch (err) {
    if (!signal?.aborted) {
      const reasons =
        err instanceof AggregateError ? err.errors.map(summarizeError) : [summarizeError(err)];
      console.warn(`[JioSaavn] All mirrors failed for endpoint ${path}:`, reasons);
    }
    return null;
  } finally {
    controller.abort();
    cleanup();
  }
}

function parseSaavnAlbumItem(item: Record<string, unknown>): AlbumSummary | null {
  const id = String(item.id || '').trim();
  const title = decodeHtml(String(item.name || item.title || '').trim());
  if (!id || !title) return null;
  const artistsObj = item.artists as { primary?: Array<{ id?: string | number; name?: string }> } | undefined;
  const primaryList = Array.isArray(artistsObj?.primary) ? artistsObj!.primary : [];
  const primaryId = primaryList[0]?.id ? `saavn_${String(primaryList[0].id).trim()}` : undefined;
  const artistName = decodeHtml(
    primaryList.map((a) => a.name).filter(Boolean).join(', ') ||
      String(item.primaryArtists || item.description || '')
  );
  const count = Number(item.songCount || item.count || 0) || undefined;
  const lowTitle = title.toLowerCase();
  return {
    id: `saavn_${id}`,
    title,
    artist: artistName,
    artistId: primaryId,
    artwork: pickBestSaavnImage(item.image, 500),
    year: item.year ? String(item.year) : undefined,
    trackCount: count,
    type:
      (count !== undefined && count <= 3) || lowTitle.includes('single') || lowTitle.includes(' - ep')
        ? 'single'
        : 'album',
  };
}

async function searchSaavnAlbums(query: string, limit = 16, timeoutMs = SEARCH_TIMEOUT_MS, signal?: AbortSignal): Promise<AlbumSummary[]> {
  const out = await raceSaavnEndpoints<AlbumSummary[]>(
    `/search/albums?query=${encodeURIComponent(query)}&limit=${limit}`,
    (json) => {
      const data = json?.data as { results?: Array<Record<string, unknown>> } | undefined;
      const rows = data?.results || [];
      if (!Array.isArray(rows) || rows.length === 0) return null;
      const parsed = rows
        .map(parseSaavnAlbumItem)
        .filter((a): a is AlbumSummary => Boolean(a) && isValidOfficialAlbum(a, { requireArtistId: false }));
      return parsed.length > 0 ? parsed : null;
    },
    timeoutMs,
    signal
  );
  return out || [];
}

async function searchSaavnArtists(query: string, limit = 12, timeoutMs = SEARCH_TIMEOUT_MS, signal?: AbortSignal): Promise<ArtistSummary[]> {
  const out = await raceSaavnEndpoints<ArtistSummary[]>(
    `/search/artists?query=${encodeURIComponent(query)}&limit=${limit}`,
    (json) => {
      const data = json?.data as { results?: Array<Record<string, unknown>> } | undefined;
      const rows = data?.results || [];
      if (!Array.isArray(rows) || rows.length === 0) return null;
      const parsed = rows
        .map((item): ArtistSummary | null => {
          const id = String(item.id || '').trim();
          const name = decodeHtml(String(item.name || item.title || '').trim());
          if (!id || !name) return null;
          return {
            id: `saavn_${id}`,
            name,
            artwork: pickBestSaavnImage(item.image, 400),
            genre: String(item.role || item.type || 'Artist'),
          };
        })
        .filter((a): a is ArtistSummary => a !== null);
      return parsed.length > 0 ? parsed : null;
    },
    timeoutMs,
    signal
  );
  return out || [];
}

async function searchSaavnPlaylists(query: string, limit = 12, timeoutMs = SEARCH_TIMEOUT_MS, signal?: AbortSignal): Promise<PlaylistSummary[]> {
  const out = await raceSaavnEndpoints<PlaylistSummary[]>(
    `/search/playlists?query=${encodeURIComponent(query)}&limit=${limit}`,
    (json) => {
      const data = json?.data as { results?: Array<Record<string, unknown>> } | undefined;
      const rows = data?.results || [];
      if (!Array.isArray(rows) || rows.length === 0) return null;
      const parsed = rows
        .map((item): PlaylistSummary | null => {
          const id = String(item.id || '').trim();
          const title = decodeHtml(String(item.name || item.title || '').trim());
          if (!id || !title) return null;
          const subtitle = decodeHtml(String(item.description || item.subtitle || item.language || '').trim()) || undefined;
          return {
            id: `saavn_${id}`,
            title,
            subtitle,
            artwork: pickBestSaavnImage(item.image, 500),
            trackCount: Number(item.songCount || item.count || 0) || undefined,
            source: 'jiosaavn',
          };
        })
        .filter((p): p is PlaylistSummary => p !== null);
      return parsed.length > 0 ? parsed : null;
    },
    timeoutMs,
    signal
  );
  return out || [];
}

export async function fetchPlaylistTracksSaavn(playlistId: string): Promise<{ playlist?: PlaylistSummary; tracks: Track[] }> {
  const rawId = playlistId.replace(/^saavn_/, '').trim();
  if (!rawId) return { tracks: [] };
  const out = await raceSaavnEndpoints<{ playlist?: PlaylistSummary; tracks: Track[] }>(
    `/playlists?id=${encodeURIComponent(rawId)}&limit=60`,
    (json) => {
      const data = json?.data as Record<string, unknown> | undefined;
      const songs = (data?.songs || []) as Array<Record<string, unknown>>;
      if (!Array.isArray(songs) || songs.length === 0) return null;
      const tracks = parseSaavnRows(songs);
      if (tracks.length === 0) return null;
      const playlist: PlaylistSummary = {
        id: `saavn_${rawId}`,
        title: decodeHtml(String(data?.name || data?.title || 'Playlist')),
        subtitle: decodeHtml(String(data?.description || '')).trim() || undefined,
        artwork: pickBestSaavnImage(data?.image, 500),
        trackCount: tracks.length,
        source: 'jiosaavn',
      };
      return { playlist, tracks };
    },
    5000
  );
  return out || { tracks: [] };
}

/**
 * Fetches live India Top Charts tracks from JioSaavn playlists as a CORS-safe
 * fallback when Apple's public RSS feed is blocked or unavailable.
 */
export async function fetchJioSaavnIndiaTopCharts(limit = 25): Promise<Track[]> {
  const chartQueries = ['India Superhits Top 50', 'Trending Today', 'Top 50 Hindi'];
  for (const q of chartQueries) {
    try {
      const playlists = await searchSaavnPlaylists(q, 4);
      if (playlists.length === 0) continue;
      const best =
        playlists.find((p) => /top\s*50|superhits|trending|viral/i.test(p.title)) || playlists[0];
      if (!best?.id) continue;
      const { tracks } = await fetchPlaylistTracksSaavn(best.id);
      if (tracks.length > 0) {
        return tracks.slice(0, limit).map((t, idx) => ({ ...t, rank: idx + 1 }));
      }
    } catch {
      // try next chart query
    }
  }
  return [];
}

export async function fetchJioSaavnGlobalTopCharts(limit = 50): Promise<Track[]> {
  const chartQueries = ['Top 50 Global', 'Weekly Top Songs English', 'Global Hits'];
  for (const q of chartQueries) {
    try {
      const playlists = await searchSaavnPlaylists(q, 4);
      if (playlists.length === 0) continue;
      const best =
        playlists.find((p) => /global|top\s*50|english|hits/i.test(p.title)) || playlists[0];
      if (!best?.id) continue;
      const { tracks } = await fetchPlaylistTracksSaavn(best.id);
      if (tracks.length > 0) {
        return tracks.slice(0, limit).map((t, idx) => ({ ...t, rank: idx + 1 }));
      }
    } catch {
      // try next query
    }
  }
  return [];
}

export async function fetchPopularAlbumsSaavn(
  query = 'top bollywood albums',
  limit = 12
): Promise<AlbumSummary[]> {
  try {
    return (await searchSaavnAlbums(query, limit)).filter((a) => isValidOfficialAlbum(a));
  } catch {
    return [];
  }
}

async function fetchDeezerJsonWithCorsFallback(url: string, timeoutMs = 4500): Promise<Record<string, unknown> | null> {
  const encoded = encodeURIComponent(url);
  const targets = [
    url,
    `https://api.allorigins.win/raw?url=${encoded}`,
    `https://corsproxy.io/?${encoded}`,
  ];
  for (const endpoint of targets) {
    try {
      const res = await fetchWithTimeout(endpoint, timeoutMs);
      if (!res.ok) continue;
      const json = (await res.json()) as Record<string, unknown>;
      if (json && !json.error) return json;
    } catch {
      // try next mirror
    }
  }
  return null;
}

/**
 * Fetches official albums and singles for a real credited artist ONLY from:
 * 1. iTunes Search/Lookup API (`media=music&entity=album`)
 * 2. JioSaavn official artist discography (`/artists/{id}`)
 * 3. Deezer API (`/search/artist` -> `/artist/{id}/albums`)
 * NEVER uses YouTube / Piped / Invidious. Every item passes `isValidOfficialAlbum()` (requires valid `artistId`).
 */
export async function fetchOfficialArtistAlbums(
  artistName: string,
  options?: { limit?: number; knownArtistId?: string }
): Promise<AlbumSummary[]> {
  const cleanName = (artistName || '').trim();
  if (!cleanName) return [];
  const limit = options?.limit ?? 8;

  const collected: AlbumSummary[] = [];

  const [itunesTask, saavnTask] = await Promise.allSettled([
    (async (): Promise<AlbumSummary[]> => {
      try {
        const res = await fetchWithTimeout(
          `https://itunes.apple.com/search?term=${encodeURIComponent(cleanName)}&media=music&entity=album&limit=16`,
          4200
        );
        if (!res.ok) return [];
        const json = (await res.json()) as { results?: Array<Record<string, unknown>> };
        const rows = Array.isArray(json.results) ? json.results : [];
        return rows
          .filter((r) => r.collectionId && r.artistId)
          .map((r): AlbumSummary => {
            const count = Number(r.trackCount) || undefined;
            const title = String(r.collectionName || '').trim();
            const lowTitle = title.toLowerCase();
            return {
              id: String(r.collectionId),
              title,
              artist: String(r.artistName || '').trim(),
              artistId: `itunes_${String(r.artistId)}`,
              artwork: upgradeArtwork(String(r.artworkUrl100 || ''), 600),
              year: r.releaseDate ? String(r.releaseDate).slice(0, 4) : undefined,
              trackCount: count,
              type:
                (count !== undefined && count <= 3) || lowTitle.includes('- single') || lowTitle.includes('- ep')
                  ? 'single'
                  : 'album',
            };
          })
          .filter(
            (a) =>
              isValidOfficialAlbum(a, { requireArtistId: true }) &&
              trackMatchesArtistStrictly(a.artist, cleanName)
          );
      } catch {
        return [];
      }
    })(),
    (async (): Promise<AlbumSummary[]> => {
      try {
        let saavnArtistId =
          options?.knownArtistId && options.knownArtistId.startsWith('saavn_')
            ? options.knownArtistId
            : '';
        if (!saavnArtistId) {
          const artists = await searchSaavnArtists(cleanName, 6, 4000);
          const match =
            artists.find((a) => normalizeText(a.name) === normalizeText(cleanName)) ||
            artists.find((a) => trackMatchesArtistStrictly(a.name, cleanName)) ||
            artists.find((a) => artistNamesMatch(a.name, cleanName));
          if (match) saavnArtistId = match.id;
        }
        if (!saavnArtistId) return [];
        const details = await fetchSaavnArtistDetails(saavnArtistId);
        const resolvedName = details.name || cleanName;
        return [...details.albums, ...details.singles]
          .map((a) => ({
            ...a,
            artist: a.artist || resolvedName,
            artistId: a.artistId || saavnArtistId,
          }))
          .filter(
            (a) =>
              isValidOfficialAlbum(a, { requireArtistId: true }) &&
              trackMatchesArtistStrictly(a.artist, cleanName)
          );
      } catch {
        return [];
      }
    })(),
  ]);

  if (itunesTask.status === 'fulfilled') collected.push(...itunesTask.value);
  if (saavnTask.status === 'fulfilled') collected.push(...saavnTask.value);

  // Deezer official artist discography fallback when iTunes & JioSaavn return sparse results
  if (collected.length < 3) {
    try {
      const searchJson = await fetchDeezerJsonWithCorsFallback(
        `https://api.deezer.com/search/artist?q=${encodeURIComponent(cleanName)}&limit=5`,
        4000
      );
      const artistRows = Array.isArray(searchJson?.data)
        ? (searchJson!.data as Array<Record<string, unknown>>)
        : [];
      const dzArtist =
        artistRows.find((r) => normalizeText(String(r.name || '')) === normalizeText(cleanName)) ||
        artistRows.find((r) => trackMatchesArtistStrictly(String(r.name || ''), cleanName));
      if (dzArtist?.id) {
        const dzArtistId = String(dzArtist.id);
        const dzArtistName = String(dzArtist.name || cleanName);
        const albJson = await fetchDeezerJsonWithCorsFallback(
          `https://api.deezer.com/artist/${encodeURIComponent(dzArtistId)}/albums?limit=12`,
          4000
        );
        const albRows = Array.isArray(albJson?.data)
          ? (albJson!.data as Array<Record<string, unknown>>)
          : [];
        for (const r of albRows) {
          if (!r.id || !r.title) continue;
          const recType = String(r.record_type || '').toLowerCase();
          if (recType === 'compile' || recType === 'compilation') continue;
          const candidate: AlbumSummary = {
            id: `deezer_${String(r.id)}`,
            title: String(r.title).trim(),
            artist: dzArtistName,
            artistId: `deezer_${dzArtistId}`,
            artwork: String(r.cover_big || r.cover_xl || r.cover_medium || DEFAULT_ALBUM_ART),
            year: r.release_date ? String(r.release_date).slice(0, 4) : undefined,
            type: recType === 'single' || recType === 'ep' ? 'single' : 'album',
          };
          if (isValidOfficialAlbum(candidate, { requireArtistId: true })) {
            collected.push(candidate);
          }
        }
      }
    } catch {
      // non-fatal
    }
  }

  // Deduplicate by normalized album title + primary artist, preferring newest releases
  const seen = new Set<string>();
  const deduped: AlbumSummary[] = [];
  collected.sort((a, b) => Number(b.year || 0) - Number(a.year || 0));
  for (const alb of collected) {
    const key = `${normalizeText(alb.title)}|${normalizeText(alb.artist.split(',')[0] || alb.artist)}`;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    deduped.push(alb);
    if (deduped.length >= limit) break;
  }
  return deduped;
}



interface ScoredYtTrack extends Track {
  _rawChannel?: string;
  _isTopic?: boolean;
}

function scoreYouTubeCandidate(cand: ScoredYtTrack, query: string, expectedDurationSec = 0): number {
  const rawChan = (cand._rawChannel || cand.artist || '').toLowerCase();
  const lowTitle = (cand.title || '').toLowerCase();
  let score = 0;
  // Highest priority: auto-generated official " - Topic" music channels & verified label channels
  if (cand._isTopic || /\s-\s*topic$/i.test(rawChan)) score += 50;
  if (/vevo$/i.test(rawChan) || rawChan.includes('official')) score += 30;
  if (
    /(t-series|sony music|zee music|saregama|universal music|warner music|atlantic records|republic records|columbia records|tips official|yrf|speed records|desi melodies)/.test(
      rawChan
    )
  ) {
    score += 24;
  }
  if (lowTitle.includes('official audio')) score += 28;
  else if (lowTitle.includes('official lyric') || lowTitle.includes('official music video')) score += 18;
  else if (lowTitle.includes('audio')) score += 8;

  score += tokenOverlapScore(cand.title, query) * 30;
  score += tokenOverlapScore(`${cand.title} ${cand.artist}`, query) * 15;

  if (expectedDurationSec > 0 && cand.duration > 0) {
    const diff = Math.abs(cand.duration - expectedDurationSec);
    if (diff <= 5) score += 25;
    else if (diff <= 15) score += 16;
    else if (diff <= 30) score += 8;
    else score -= Math.min(25, diff * 0.2);
  }
  return score;
}

const ytVideoMemCache = new Map<string, RemoteYtSearchCacheRow>();

function getYtVideoCacheKey(title: string, artist: string): string {
  const { titleClean, artistClean, fullClean } = cleanQueryForSaavnMatch(title, artist);
  return normalizeText(fullClean || `${titleClean} ${artistClean}`.trim() || title);
}

async function readYtVideoCache(queryKey: string): Promise<RemoteYtSearchCacheRow | null> {
  if (!queryKey) return null;
  const mem = ytVideoMemCache.get(queryKey);
  if (mem?.video_id) return mem;

  const local = getLocalYtVideoCache(queryKey);
  if (local?.video_id) {
    const row: RemoteYtSearchCacheRow = {
      query_key: queryKey,
      video_id: local.video_id,
      title: local.title,
      channel: local.channel,
      duration_sec: local.duration_sec,
    };
    ytVideoMemCache.set(queryKey, row);
    return row;
  }

  const remote = await getRemoteYtSearchCache(queryKey);
  if (remote?.video_id) {
    ytVideoMemCache.set(queryKey, remote);
    setLocalYtVideoCache({
      query_key: queryKey,
      video_id: remote.video_id,
      title: remote.title,
      channel: remote.channel,
      duration_sec: remote.duration_sec,
    });
    return remote;
  }
  return null;
}

function writeYtVideoCache(row: Omit<RemoteYtSearchCacheRow, 'created_at'>): void {
  if (!row.query_key || !row.video_id) return;
  const normalized: RemoteYtSearchCacheRow = {
    query_key: row.query_key,
    video_id: row.video_id,
    title: row.title || '',
    channel: row.channel || '',
    duration_sec: Math.max(0, Math.round(row.duration_sec || 0)),
  };
  ytVideoMemCache.set(row.query_key, normalized);
  setLocalYtVideoCache(normalized);
  void setRemoteYtSearchCache(normalized);
}

/**
 * Validates a known YouTube videoId via `videos.list` (1 quota unit)
 * instead of `search.list` (100 quota units).
 */
async function validateKnownYtVideoId(
  videoId: string,
  rawUserQuery: string,
  expectedDurationSec: number,
  timeoutMs = 4500,
  signal?: AbortSignal
): Promise<{ valid: boolean; title?: string; channel?: string; durationSec?: number }> {
  if (!videoId || !YT_API_KEY) return { valid: true };
  try {
    const url = `https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails&id=${encodeURIComponent(
      videoId
    )}&key=${encodeURIComponent(YT_API_KEY)}`;
    const res = await fetchWithTimeout(url, timeoutMs, signal);
    if (!res.ok) return { valid: true };
    const data = await res.json();
    const item = data?.items?.[0] as
      | { snippet?: { title?: string; channelTitle?: string }; contentDetails?: { duration?: string } }
      | undefined;
    if (!item) return { valid: false };
    const title = decodeHtml(item.snippet?.title || '');
    const channel = decodeHtml(item.snippet?.channelTitle || '');
    const durationSec = item.contentDetails?.duration
      ? parseIso8601Duration(item.contentDetails.duration)
      : 0;
    if (title && hasBlacklistedYtKeyword(title, rawUserQuery)) return { valid: false };
    if (durationSec > 0 && !isYouTubeDurationValid(durationSec, expectedDurationSec)) {
      return { valid: false };
    }
    return { valid: true, title, channel, durationSec };
  } catch {
    return { valid: true };
  }
}

async function fetchYouTubeVideoDurations(
  videoIds: string[],
  timeoutMs: number,
  signal?: AbortSignal
): Promise<Map<string, number>> {
  const durations = new Map<string, number>();
  if (!YT_API_KEY || videoIds.length === 0) return durations;
  try {
    const url = `https://www.googleapis.com/youtube/v3/videos?part=contentDetails&id=${encodeURIComponent(
      videoIds.join(',')
    )}&key=${encodeURIComponent(YT_API_KEY)}`;
    const res = await fetchWithTimeout(url, timeoutMs, signal);
    if (!res.ok) return durations;
    const data = await res.json();
    const items = (data?.items || []) as Array<{ id?: string; contentDetails?: { duration?: string } }>;
    for (const item of items) {
      if (item.id && item.contentDetails?.duration) {
        const secs = parseIso8601Duration(item.contentDetails.duration);
        if (secs > 0) durations.set(item.id, secs);
      }
    }
  } catch {
    // non-fatal; duration gate will reject unverified candidates when strict
  }
  return durations;
}

function extractYtIdFromPipedUrl(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null;
  const match = rawUrl.match(/[?&]v=([a-zA-Z0-9_-]{11})/) || rawUrl.match(/\/([a-zA-Z0-9_-]{11})$/);
  return match?.[1] || null;
}

interface YtFallbackTraceResult {
  tracks: Track[];
  source: 'cache' | 'piped' | 'invidious' | 'yt_api' | 'none';
  filteredOut: number;
}

/**
 * Zero-quota YouTube search using public Piped / Invidious endpoints (with trace metrics).
 * Called BEFORE official YouTube Data API to protect daily quota.
 */
async function searchPublicYtEndpointsDetailed(
  query: string,
  timeoutMs = PUBLIC_AUDIO_RACE_TIMEOUT_MS,
  signal?: AbortSignal,
  options: { strictFilter?: boolean; expectedDurationSec?: number; rawUserQuery?: string } = {}
): Promise<YtFallbackTraceResult> {
  const strictFilter = Boolean(options.strictFilter);
  const expectedDurationSec = options.expectedDurationSec || 0;
  const userQuery = options.rawUserQuery || query;
  const cacheKey = `pub_${normalizeText(query)}${strictFilter ? '_strict' : ''}`;

  const localHit = getLocalYtCache(cacheKey);
  if (localHit && localHit.length > 0) {
    let filteredOut = 0;
    const filtered = localHit.filter((t) => {
      const exactMatch = hasExactArtistOrTitleMatch(t, userQuery);
      if (!isValidOriginalTrack(t, userQuery)) {
        filteredOut++;
        return false;
      }
      if (strictFilter && !exactMatch) {
        const keep =
          !hasBlacklistedYtKeyword(t.title, userQuery) &&
          isYouTubeDurationValid(t.duration, expectedDurationSec);
        if (!keep) filteredOut++;
        return keep;
      }
      return true;
    });
    if (filtered.length > 0) return { tracks: filtered, source: 'cache', filteredOut };
  }

  const activeEndpoints = getActivePublicAudioEndpoints();
  if (activeEndpoints.length === 0) return { tracks: [], source: 'none', filteredOut: 0 };

  const { controller, cleanup } = createLinkedRaceController(signal);
  try {
    const winner = await Promise.any(
      activeEndpoints.map(async (endpoint) => {
        const searchUrl =
          endpoint.type === 'piped'
            ? `${endpoint.base}/search?q=${encodeURIComponent(query)}&filter=videos`
            : `${endpoint.base}/api/v1/search?q=${encodeURIComponent(query)}&type=video`;
        const res = await fetchWithTimeout(searchUrl, timeoutMs, controller.signal);
        recordPublicEndpointStatus(endpoint.base, res.status);
        if (!res.ok) throw new Error(`${endpoint.base} -> HTTP ${res.status}`);
        const json = await res.json();

        const rawItems: Array<Record<string, unknown>> =
          endpoint.type === 'piped'
            ? Array.isArray(json?.items)
              ? json.items
              : []
            : Array.isArray(json)
              ? json
              : [];

        const candidates: ScoredYtTrack[] = [];
        for (const item of rawItems) {
          const videoId =
            endpoint.type === 'piped'
              ? extractYtIdFromPipedUrl(String(item.url || ''))
              : typeof item.videoId === 'string' && item.videoId.length >= 10
                ? item.videoId
                : null;
          if (!videoId) continue;
          const title = decodeHtml(String(item.title || 'Untitled'));
          const rawChannel = decodeHtml(
            String(endpoint.type === 'piped' ? item.uploaderName || 'YouTube' : item.author || 'YouTube')
          );
          const duration = Number(endpoint.type === 'piped' ? item.duration : item.lengthSeconds) || 0;
          const thumb =
            endpoint.type === 'piped'
              ? String(item.thumbnail || '')
              : String(
                  (Array.isArray(item.videoThumbnails) &&
                    (item.videoThumbnails[0] as { url?: string } | undefined)?.url) ||
                    ''
                );
          const viewsRaw = Number(item.views ?? item.viewCount ?? item.view_count) || 0;
          candidates.push({
            id: `yt_${videoId}`,
            youtubeId: videoId,
            title,
            artist: rawChannel.replace(/\s*-\s*Topic$/i, ''),
            album: 'YouTube',
            artwork: thumb || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
            duration,
            genre: 'Music',
            source: 'youtube',
            views: viewsRaw > 0 ? viewsRaw : undefined,
            _rawChannel: rawChannel,
            _isTopic: /\s-\s*topic$/i.test(rawChannel),
          });
        }

        let filteredOut = 0;
        const valid = candidates.filter((c) => {
          const exactMatch = hasExactArtistOrTitleMatch(
            { title: c.title, artist: `${c.artist} ${c._rawChannel || ''}` },
            userQuery
          );
          if (!isValidOriginalTrack({ title: c.title, album: c.album, artist: c.artist, channel: c._rawChannel }, userQuery)) {
            filteredOut++;
            return false;
          }
          if (!exactMatch && hasBlacklistedYtKeyword(c.title, userQuery)) {
            filteredOut++;
            return false;
          }
          if (strictFilter || (c.duration > 0 && !exactMatch)) {
            const ok = isYouTubeDurationValid(c.duration, expectedDurationSec);
            if (!ok) filteredOut++;
            return ok;
          }
          return true;
        });

        valid.sort(
          (a, b) =>
            scoreYouTubeCandidate(b, userQuery, expectedDurationSec) -
            scoreYouTubeCandidate(a, userQuery, expectedDurationSec)
        );

        const cleaned: Track[] = valid.map(({ _rawChannel: _rc, _isTopic: _it, ...rest }) => rest);
        if (cleaned.length === 0) throw new Error(`${endpoint.base} -> no valid full tracks (filtered=${filteredOut})`);
        return { tracks: cleaned, source: endpoint.type, filteredOut } as YtFallbackTraceResult;
      })
    );
    controller.abort();
    setLocalYtCache(cacheKey, winner.tracks);
    if (winner.tracks.length > 0 && (winner.source === 'piped' || winner.source === 'invidious')) {
      void setGlobalSearchCache({
        cache_key: normalizeGlobalCacheKey(userQuery),
        query_text: userQuery,
        source: winner.source,
        results: winner.tracks.slice(0, 15),
      });
    }
    return winner;
  } catch {
    return { tracks: [], source: 'none', filteredOut: 0 };
  } finally {
    controller.abort();
    cleanup();
  }
}

async function searchPublicYtEndpoints(
  query: string,
  timeoutMs = 4500,
  signal?: AbortSignal,
  options: { strictFilter?: boolean; expectedDurationSec?: number; rawUserQuery?: string } = {}
): Promise<Track[]> {
  const res = await searchPublicYtEndpointsDetailed(query, timeoutMs, signal, options);
  return res.tracks;
}

async function searchYouTubeDataApiDetailed(
  query: string,
  timeoutMs = 2500,
  signal?: AbortSignal,
  options: {
    strictFilter?: boolean;
    expectedDurationSec?: number;
    rawUserQuery?: string;
    cacheKey?: string;
    skipAutoCache?: boolean;
  } = {}
): Promise<YtFallbackTraceResult> {
  if (!YT_API_KEY) return { tracks: [], source: 'none', filteredOut: 0 };
  const strictFilter = Boolean(options.strictFilter);
  const expectedDurationSec = options.expectedDurationSec || 0;
  const userQuery = options.rawUserQuery || query;
  const localCacheKey = `${normalizeText(query)}${strictFilter ? '_strict' : ''}`;
  const remoteRowKey = options.cacheKey || normalizeText(userQuery);

  const globalKey = normalizeGlobalCacheKey(userQuery);

  // 1. Check Supabase global_search_cache FIRST (0 upstream calls, 0 YouTube quota)
  if (globalKey) {
    const globalHit = await getGlobalSearchCache<Track[] | { tracks?: Track[]; youtubeTracks?: Track[] }>(globalKey);
    if (globalHit?.results) {
      const candidateArr: Track[] = Array.isArray(globalHit.results)
        ? globalHit.results
        : [
            ...(Array.isArray(globalHit.results.youtubeTracks) ? globalHit.results.youtubeTracks : []),
            ...(Array.isArray(globalHit.results.tracks) ? globalHit.results.tracks : []),
          ];
      const ytCandidates = candidateArr.filter((t) => t && t.youtubeId && isValidOriginalTrack(t, userQuery));
      if (ytCandidates.length > 0) {
        return { tracks: ytCandidates, source: 'cache', filteredOut: 0 };
      }
    }
  }

  // 2. Check global single-video yt_search_cache (memory -> localStorage -> Supabase) (0 units)
  const cachedRow = await readYtVideoCache(remoteRowKey);
  if (cachedRow?.video_id) {
    const cachedTrack: Track = {
      id: `yt_${cachedRow.video_id}`,
      youtubeId: cachedRow.video_id,
      title: cachedRow.title || query,
      artist: (cachedRow.channel || 'YouTube').replace(/\s*-\s*Topic$/i, ''),
      album: 'YouTube',
      artwork: `https://i.ytimg.com/vi/${cachedRow.video_id}/hqdefault.jpg`,
      duration: cachedRow.duration_sec || 0,
      genre: 'Music',
      source: 'youtube',
    };
    const exactMatch = hasExactArtistOrTitleMatch(
      { title: cachedTrack.title, artist: `${cachedTrack.artist} ${cachedRow.channel || ''}` },
      userQuery
    );
    const isCleanOrig = isValidOriginalTrack(
      { title: cachedTrack.title, artist: cachedTrack.artist, channel: cachedRow.channel || '' },
      userQuery
    );
    if (
      isCleanOrig &&
      (!strictFilter ||
        exactMatch ||
        (!hasBlacklistedYtKeyword(cachedTrack.title, userQuery) &&
          (cachedTrack.duration <= 0 || isYouTubeDurationValid(cachedTrack.duration, expectedDurationSec))))
    ) {
      return { tracks: [cachedTrack], source: 'cache', filteredOut: 0 };
    }
  }

  // 3. Enforce daily search.list quota guard (50 calls/day = 5,000 units max)
  if (!canUseYtDataApiSearch(YT_DAILY_SEARCH_LIMIT)) {
    const usage = getYtDailySearchUsage();
    console.warn(
      `[YT Quota] Daily limit guard active (${usage.searchCalls}/${YT_DAILY_SEARCH_LIMIT} search.list calls used today)`
    );
    return { tracks: [], source: 'none', filteredOut: 0 };
  }

  try {
    const usedCount = recordYtDataApiSearchCall();
    console.info(`[YT Quota] search.list call ${usedCount}/${YT_DAILY_SEARCH_LIMIT} today | query: "${query}"`);
    const sb = getSupabase();
    if (sb) {
      void sb
        .rpc('increment_api_usage', { p_provider: 'youtube' })
        .then(({ error }) => {
          if (error) console.warn('[YT Quota] increment_api_usage failed:', error.message);
        });
    }

    const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoCategoryId=10&maxResults=10&q=${encodeURIComponent(
      query
    )}&key=${encodeURIComponent(YT_API_KEY)}`;
    const res = await fetchWithTimeout(url, timeoutMs, signal);
    if (!res.ok) return { tracks: [], source: 'yt_api', filteredOut: 0 };
    const data = await res.json();
    const items = data?.items || [];
    const candidates: ScoredYtTrack[] = items
      .map((item: Record<string, unknown>) => {
        const idObj = item.id as { videoId?: string };
        const snippet = item.snippet as {
          title?: string;
          channelTitle?: string;
          thumbnails?: { high?: { url?: string }; medium?: { url?: string } };
        };
        if (!idObj?.videoId) return null;
        const rawChannel = decodeHtml(snippet.channelTitle || 'YouTube');
        return {
          id: `yt_${idObj.videoId}`,
          youtubeId: idObj.videoId,
          title: decodeHtml(snippet.title || 'Untitled'),
          artist: rawChannel.replace(/\s*-\s*Topic$/i, ''),
          album: 'YouTube',
          artwork:
            snippet.thumbnails?.high?.url ||
            snippet.thumbnails?.medium?.url ||
            `https://i.ytimg.com/vi/${idObj.videoId}/hqdefault.jpg`,
          duration: 0,
          genre: 'Music',
          source: 'youtube' as const,
          _rawChannel: rawChannel,
          _isTopic: /\s-\s*topic$/i.test(rawChannel),
        };
      })
      .filter((t: ScoredYtTrack | null): t is ScoredYtTrack => Boolean(t));

    // Fetch exact durations via videos.list (1 unit) to block Shorts (<= 60s), short clips (< 110s), and loops (> 600s)
    const videoIds = candidates.map((c) => c.youtubeId!).filter(Boolean);
    const durMap = await fetchYouTubeVideoDurations(videoIds, timeoutMs, signal);
    for (const c of candidates) {
      if (c.youtubeId && durMap.has(c.youtubeId)) {
        c.duration = durMap.get(c.youtubeId) || 0;
      }
    }

    let filteredOut = 0;
    const valid = candidates.filter((c) => {
      const exactMatch = hasExactArtistOrTitleMatch(
        { title: c.title, artist: `${c.artist} ${c._rawChannel || ''}` },
        userQuery
      );
      if (!isValidOriginalTrack({ title: c.title, album: c.album, artist: c.artist, channel: c._rawChannel }, userQuery)) {
        filteredOut++;
        return false;
      }
      if (!exactMatch && hasBlacklistedYtKeyword(c.title, userQuery)) {
        filteredOut++;
        return false;
      }
      if (strictFilter || (c.duration > 0 && !exactMatch)) {
        const ok = isYouTubeDurationValid(c.duration, expectedDurationSec);
        if (!ok) filteredOut++;
        return ok;
      }
      return true;
    });

    valid.sort(
      (a, b) =>
        scoreYouTubeCandidate(b, userQuery, expectedDurationSec) -
        scoreYouTubeCandidate(a, userQuery, expectedDurationSec)
    );

    const cleaned: Track[] = valid.map(({ _rawChannel: _rc, _isTopic: _it, ...rest }) => rest);

    if (cleaned.length > 0) {
      setLocalYtCache(localCacheKey, cleaned);
      if (!options.skipAutoCache && globalKey) {
        void setGlobalSearchCache({
          cache_key: globalKey,
          query_text: userQuery,
          source: 'youtube',
          results: cleaned.slice(0, 15),
        });
      }
      const top = valid[0];
      if (!options.skipAutoCache && top?.youtubeId) {
        writeYtVideoCache({
          query_key: remoteRowKey,
          video_id: top.youtubeId,
          title: top.title,
          channel: top._rawChannel || top.artist,
          duration_sec: top.duration || 0,
        });
      }
    }
    return { tracks: cleaned, source: 'yt_api', filteredOut };
  } catch {
    return { tracks: [], source: 'yt_api', filteredOut: 0 };
  }
}

async function searchYouTubeDataApi(
  query: string,
  timeoutMs = 2500,
  signal?: AbortSignal,
  options: {
    strictFilter?: boolean;
    expectedDurationSec?: number;
    rawUserQuery?: string;
    cacheKey?: string;
    skipAutoCache?: boolean;
  } = {}
): Promise<Track[]> {
  const res = await searchYouTubeDataApiDetailed(query, timeoutMs, signal, options);
  return res.tracks;
}

function decodeHtml(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function deduplicateTracks(tracks: Track[]): Track[] {
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const t of tracks) {
    const cleanT = normalizeText(t.title);
    const cleanA = normalizeText(t.artist.split(',')[0]);
    const key = `${cleanT}::${cleanA}`;
    if (!cleanT || seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

const VERSION_QUALIFIERS = [
  'acoustic',
  'unplugged',
  'reprise',
  'live',
  'instrumental',
  'remix',
  'lofi',
  'lo fi',
  'slowed',
  'reverb',
  'extended',
  'radio edit',
];

function extractVersionQualifier(title: string): string {
  const low = (title || '').toLowerCase();
  const hits: string[] = [];
  for (const q of VERSION_QUALIFIERS) {
    const rx = new RegExp(`(?:^|[^a-z0-9])${q}(?:[^a-z0-9]|$)`, 'i');
    if (rx.test(low)) hits.push(q);
  }
  return hits.sort().join('+');
}

/**
 * Version-aware deduplication key so legitimate alternate versions
 * (e.g., "Main Tera Ho Gaya" vs "Main Tera Ho Gaya (Acoustic)") both survive,
 * while true cross-source duplicates collapse cleanly.
 */
export function searchDedupeKey(track: Track): string {
  const baseTitle = stripPunctuationForMatch(normalizeText(track.title));
  const versionTag = extractVersionQualifier(track.title);
  const primaryArtist = stripPunctuationForMatch(track.artist.split(',')[0] || track.artist);
  return `${baseTitle}|${versionTag}|${primaryArtist}`;
}

function deduplicateSearchTracks(tracks: Track[]): Track[] {
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const t of tracks) {
    const key = searchDedupeKey(t);
    if (!stripPunctuationForMatch(t.title) || seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

function deduplicateAlbums(albums: AlbumSummary[]): AlbumSummary[] {
  const seen = new Set<string>();
  const out: AlbumSummary[] = [];
  for (const a of albums) {
    const key = `${stripPunctuationForMatch(a.title)}::${stripPunctuationForMatch(a.artist.split(',')[0] || '')}`;
    if (!a.title || seen.has(key)) continue;
    seen.add(key);
    out.push(a);
  }
  return out;
}

function deduplicateArtists(artists: ArtistSummary[]): ArtistSummary[] {
  const seen = new Set<string>();
  const out: ArtistSummary[] = [];
  for (const a of artists) {
    const key = stripPunctuationForMatch(a.name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(a);
  }
  return out;
}

export interface WaterfallSearchResult {
  tracks: Track[];
  youtubeTracks?: Track[];
  artists: ArtistSummary[];
  albums: AlbumSummary[];
  playlists: PlaylistSummary[];
  tierUsed: 1 | 2;
  groundTruthMatched: boolean;
  hasMore?: boolean;
  nextPage?: number;
}

const SEARCH_CACHE_KEY = 'luma_search_cache_v4';
const SEARCH_CACHE_TTL_MS = 1000 * 60 * 30;
const memorySearchCache = new Map<string, { result: WaterfallSearchResult; expiresAt: number }>();

function getCachedSearch(queryKey: string): WaterfallSearchResult | null {
  const mem = memorySearchCache.get(queryKey);
  if (mem && Date.now() < mem.expiresAt) return mem.result;
  try {
    const raw = localStorage.getItem(SEARCH_CACHE_KEY);
    if (!raw) return null;
    const all = JSON.parse(raw) as Record<string, { result: WaterfallSearchResult; expiresAt: number }>;
    const hit = all[queryKey];
    if (hit && Date.now() < hit.expiresAt) {
      memorySearchCache.set(queryKey, hit);
      return hit.result;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function setCachedSearch(queryKey: string, result: WaterfallSearchResult): void {
  const entry = { result, expiresAt: Date.now() + SEARCH_CACHE_TTL_MS };
  memorySearchCache.set(queryKey, entry);
  try {
    const raw = localStorage.getItem(SEARCH_CACHE_KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, { result: WaterfallSearchResult; expiresAt: number }>) : {};
    all[queryKey] = entry;
    const keys = Object.keys(all);
    if (keys.length > 30) {
      keys.sort((a, b) => all[a].expiresAt - all[b].expiresAt);
      for (let i = 0; i < keys.length - 30; i++) delete all[keys[i]];
    }
    localStorage.setItem(SEARCH_CACHE_KEY, JSON.stringify(all));
  } catch {
    // ignore quota errors
  }
}

/** Instant synchronous memory/LRU/localStorage cache hit for zero-latency backspacing or repeat queries. */
export function getInstantCachedSearch(query: string): WaterfallSearchResult | null {
  const trimmed = query.trim();
  if (!trimmed) return null;
  const lruHit = getRankedSearchLru(trimmed);
  if (lruHit) return lruHit;
  return getCachedSearch(normalizeText(trimmed));
}

function scoreSearchTrackRank(track: Track, query: string): number {
  const qNorm = stripPunctuationForMatch(query);
  const tNorm = stripPunctuationForMatch(normalizeText(track.title));
  const aNorm = stripPunctuationForMatch(track.artist);
  let score = 0;
  // Exact title or artist matches rank strictly at the top
  if (tNorm === qNorm) score += 1.6;
  else if (tNorm.startsWith(qNorm)) score += 0.7;
  if (aNorm === qNorm) score += 1.1;
  else if (aNorm.includes(qNorm) && qNorm.length >= 4) score += 0.65;
  score += tokenOverlapScore(track.title, query) * 0.85;
  score += tokenOverlapScore(`${track.title} ${track.artist}`, query) * 0.45;
  // Prefer direct playable JioSaavn studio streams
  if (track.source === 'jiosaavn') score += 0.45;
  else if (track.source === 'youtube') score += 0.15;
  return score;
}

/**
 * Comprehensive Multi-Type Search Engine (30+ tracks, albums, artists, playlists, pagination):
 * 1. Fetches JioSaavn Songs (limit 40, paged), Albums, Artists, and Playlists + iTunes Songs (limit 50) & Albums in parallel.
 * 2. Also queries punctuation-normalized variants (e.g., "Garvit - Priyansh" -> "Garvit Priyansh") so duo names never miss tracks.
 * 3. Preserves distinct official versions (Acoustic, Unplugged, Reprise, Live) via version-aware deduplication.
 * 4. Complements sparse results with expanded YouTube queries (`official audio` & `album track`) when configured.
 */
export async function smartWaterfallSearch(
  query: string,
  signal?: AbortSignal,
  onPartial?: (partial: WaterfallSearchResult) => void,
  options: { page?: number; includeFallback?: boolean } = {}
): Promise<WaterfallSearchResult> {
  const trimmed = query.trim();
  const page = Math.max(1, options.page || 1);
  if (!trimmed) {
    return { tracks: [], artists: [], albums: [], playlists: [], tierUsed: 1, groundTruthMatched: false, hasMore: false };
  }

  const cacheKey = normalizeText(trimmed);
  const globalCacheKey = normalizeGlobalCacheKey(trimmed);

  // 1. SUPABASE GLOBAL CACHE FIRST (public.global_search_cache, 30-day TTL, 0 API calls / 0 YT quota)
  if (page === 1 && globalCacheKey) {
    const globalHit = await getGlobalSearchCache<WaterfallSearchResult | Track[]>(globalCacheKey);
    if (globalHit?.results) {
      if (Array.isArray(globalHit.results)) {
        const tracks = globalHit.results.filter((t): t is Track => Boolean(t && t.title));
        if (tracks.length > 0) {
          const hydrated: WaterfallSearchResult = {
            tracks: tracks.filter((t) => t.source !== 'youtube'),
            youtubeTracks: tracks.filter((t) => t.source === 'youtube' || Boolean(t.youtubeId)),
            artists: [],
            albums: [],
            playlists: [],
            tierUsed: globalHit.source === 'jiosaavn' ? 1 : 2,
            groundTruthMatched: true,
            hasMore: false,
          };
          setRankedSearchLru(trimmed, hydrated);
          console.info(`[GlobalCache] HIT "${trimmed}" | source=${globalHit.source} | count=${tracks.length} | 0 API calls`);
          return hydrated;
        }
      } else if (typeof globalHit.results === 'object') {
        const payload = globalHit.results as Partial<WaterfallSearchResult>;
        const tracks = Array.isArray(payload.tracks) ? payload.tracks : [];
        const ytTracks = Array.isArray(payload.youtubeTracks) ? payload.youtubeTracks : [];
        if (tracks.length > 0 || ytTracks.length > 0) {
          const hydrated: WaterfallSearchResult = {
            tracks,
            youtubeTracks: ytTracks,
            artists: Array.isArray(payload.artists) ? payload.artists : [],
            albums: Array.isArray(payload.albums) ? payload.albums : [],
            playlists: Array.isArray(payload.playlists) ? payload.playlists : [],
            tierUsed: payload.tierUsed === 2 ? 2 : 1,
            groundTruthMatched: Boolean(payload.groundTruthMatched),
            hasMore: Boolean(payload.hasMore),
            nextPage: payload.nextPage,
          };
          setRankedSearchLru(trimmed, hydrated);
          console.info(
            `[GlobalCache] HIT "${trimmed}" | source=${globalHit.source} | tracks=${tracks.length} | yt=${ytTracks.length} | 0 API calls`
          );
          return hydrated;
        }
      }
    }
    // Lightweight in-memory LRU only (never primary localStorage)
    const lruHit = getRankedSearchLru(trimmed);
    if (lruHit) return lruHit;
  }

  const variants = buildQueryVariants(trimmed);
  const altQuery = variants.find((v) => v.toLowerCase() !== trimmed.toLowerCase()) || null;
  const thirdQuery =
    variants.find(
      (v) => v.toLowerCase() !== trimmed.toLowerCase() && v.toLowerCase() !== altQuery?.toLowerCase()
    ) || null;
  const normalizedCatalogQuery = thirdQuery || altQuery || trimmed;
  let emittedPartial = false;

  const saavnPromise = searchSaavnSongsPaged(trimmed, page, 20, SEARCH_TIMEOUT_MS, signal).then((res) => {
    if (page === 1 && onPartial && !signal?.aborted && res.tracks.length > 0 && !emittedPartial) {
      const clean = res.tracks.filter(
        (t) => isValidOriginalTrack(t, trimmed) && shouldKeepTrack(t.title, trimmed)
      );
      if (clean.length > 0) {
        emittedPartial = true;
        onPartial({
          tracks: rankSearchTracks(clean, trimmed).slice(0, 35),
          artists: [],
          albums: [],
          playlists: [],
          tierUsed: 1,
          groundTruthMatched: false,
          hasMore: res.tracks.length >= 20 || res.total > page * 20,
          nextPage: page + 1,
        });
      }
    }
    return res;
  });

  const altSaavnPromise = altQuery
    ? searchSaavnSongsPaged(altQuery, page, 20, SEARCH_TIMEOUT_MS, signal)
    : Promise.resolve({ tracks: [] as Track[], total: 0 });

  const thirdSaavnPromise =
    page === 1 && thirdQuery
      ? searchSaavnSongsPaged(thirdQuery, 1, 20, SEARCH_TIMEOUT_MS, signal)
      : Promise.resolve({ tracks: [] as Track[], total: 0 });

  const [
    saavnRes,
    altSaavnRes,
    thirdSaavnRes,
    itunesRes,
    altItunesRes,
    saavnAlbumsRes,
    itunesAlbumsRes,
    saavnArtistsRes,
    saavnPlaylistsRes,
  ] = await Promise.allSettled([
    saavnPromise,
    altSaavnPromise,
    thirdSaavnPromise,
    page === 1 ? fetchItunesGroundTruth(trimmed, signal, 50) : Promise.resolve([] as ItunesTruth[]),
    page === 1 && normalizedCatalogQuery !== trimmed
      ? fetchItunesGroundTruth(normalizedCatalogQuery, signal, 30)
      : Promise.resolve([] as ItunesTruth[]),
    page === 1 ? searchSaavnAlbums(normalizedCatalogQuery, 16, SEARCH_TIMEOUT_MS, signal) : Promise.resolve([] as AlbumSummary[]),
    page === 1 ? fetchItunesAlbums(normalizedCatalogQuery, 20, signal) : Promise.resolve([] as AlbumSummary[]),
    page === 1 ? searchSaavnArtists(normalizedCatalogQuery, 12, SEARCH_TIMEOUT_MS, signal) : Promise.resolve([] as ArtistSummary[]),
    page === 1 ? searchSaavnPlaylists(normalizedCatalogQuery, 12, SEARCH_TIMEOUT_MS, signal) : Promise.resolve([] as PlaylistSummary[]),
  ]);

  const saavnData = saavnRes.status === 'fulfilled' ? saavnRes.value : { tracks: [], total: 0 };
  const altSaavnData = altSaavnRes.status === 'fulfilled' ? altSaavnRes.value : { tracks: [], total: 0 };
  const thirdSaavnData = thirdSaavnRes.status === 'fulfilled' ? thirdSaavnRes.value : { tracks: [], total: 0 };
  const saavn = [...saavnData.tracks, ...altSaavnData.tracks, ...thirdSaavnData.tracks];
  const primaryTruth = itunesRes.status === 'fulfilled' ? itunesRes.value : [];
  const altTruth = altItunesRes.status === 'fulfilled' ? altItunesRes.value : [];
  const truthSeen = new Set<string>();
  const truth: ItunesTruth[] = [];
  for (const item of [...primaryTruth, ...altTruth]) {
    const key = `${normalizeText(item.trackName)}|${normalizeText(item.artistName)}`;
    if (!item.trackName || truthSeen.has(key)) continue;
    truthSeen.add(key);
    truth.push(item);
  }
  const saavnAlbums = saavnAlbumsRes.status === 'fulfilled' ? saavnAlbumsRes.value : [];
  const itunesAlbums = itunesAlbumsRes.status === 'fulfilled' ? itunesAlbumsRes.value : [];
  const saavnArtists = saavnArtistsRes.status === 'fulfilled' ? saavnArtistsRes.value : [];
  const playlists = saavnPlaylistsRes.status === 'fulfilled' ? saavnPlaylistsRes.value : [];

  // Collect catalog artist metadata strictly for enriching matched track artists (never returned unfiltered)
  const itunesArtists: ArtistSummary[] = [];
  for (const item of truth) {
    if (!item.artistId || !item.artistName) continue;
    itunesArtists.push({
      id: String(item.artistId),
      name: item.artistName,
      artwork: upgradeArtwork(item.artworkUrl100, 400),
      genre: item.primaryGenreName,
    });
  }
  const catalogArtists = deduplicateArtists([...itunesArtists, ...saavnArtists]);
  const rawAlbums = deduplicateAlbums([...saavnAlbums, ...itunesAlbums]);

  // Score JioSaavn tracks (never filter out Acoustic / Live / Reprise / Single)
  const cleanSaavn = saavn.filter(
    (t) => isValidOriginalTrack(t, trimmed) && shouldKeepTrack(t.title, trimmed)
  );
  let groundTruthMatched = false;

  const scoredSaavn = cleanSaavn.map((track) => {
    let score = scoreSearchTrackRank(track, trimmed);
    if (truth.length > 0) {
      let bestMatch = 0;
      for (const ref of truth.slice(0, 10)) {
        const refDurSec = Math.round((ref.trackTimeMillis || 0) / 1000);
        const tScore = tokenOverlapScore(track.title, ref.trackName);
        const aScore = tokenOverlapScore(`${track.artist} ${track.title}`, ref.artistName);
        const durBonus = isDurationClose(track.duration, refDurSec, 5) ? 0.15 : -0.15;
        const combined = tScore * 0.65 + aScore * 0.35 + durBonus;
        if (combined > bestMatch) {
          bestMatch = combined;
          if (tScore >= 0.7 && aScore >= 0.5) {
            groundTruthMatched = true;
            if (!track.genre || track.genre === 'Music') {
              track.genre = ref.primaryGenreName || track.genre;
            }
            if (!track.album && ref.collectionName) {
              track.album = ref.collectionName;
            }
          }
        }
      }
      score += bestMatch * 0.6;
    } else if (tokenOverlapScore(track.title, trimmed) >= 0.5) {
      groundTruthMatched = true;
    }
    return { ...track, confidence: score };
  });

  // Clean iTunes songs as metadata-only rows (resolved silently on play)
  const itunesTracks: Track[] = truth
    .filter(
      (ref) =>
        isValidOriginalTrack(
          { title: ref.trackName, album: ref.collectionName, artist: ref.artistName },
          trimmed
        ) && shouldKeepTrack(ref.trackName, trimmed)
    )
    .map((ref, idx) => {
      const track: Track = {
        id: `itunes_${normalizeText(ref.trackName)}_${normalizeText(ref.artistName)}_${idx}`,
        title: ref.trackName,
        artist: ref.artistName,
        artistId: ref.artistId ? String(ref.artistId) : undefined,
        album: ref.collectionName || '',
        albumId: ref.collectionId ? String(ref.collectionId) : undefined,
        artwork: upgradeArtwork(ref.artworkUrl100, 600),
        duration: Math.round((ref.trackTimeMillis || 0) / 1000),
        year: ref.releaseDate ? ref.releaseDate.slice(0, 4) : undefined,
        genre: ref.primaryGenreName || 'Music',
        source: 'unresolved' as const,
      };
      return { ...track, confidence: scoreSearchTrackRank(track, trimmed) };
    });

  if (itunesTracks.length > 0) groundTruthMatched = true;

  let combinedTracks = rankSearchTracks([...scoredSaavn, ...itunesTracks], trimmed);

  // Trigger YouTube/Piped/Invidious fallback whenever JioSaavn has NO exact artist/title match
  // (don't just check results.length === 0 — JioSaavn often returns unrelated songs for indie bands like "The F16s").
  const saavnHasExact = cleanSaavn.some((t) => hasExactArtistOrTitleMatch(t, trimmed));
  const topScore = combinedTracks[0]?.confidence ?? 0;
  let tierUsed: 1 | 2 = 1;
  let triggeredYT = false;
  let ytSource: 'cache' | 'piped' | 'invidious' | 'yt_api' | 'none' = 'none';
  let ytFilteredOut = 0;
  let youtubeTracks: Track[] = [];

  const ytSearchQuery = normalizedCatalogQuery || trimmed;
  const topTitleTokens = normalizeSearchText(trimmed).split(' ').filter((w) => w.length >= 2);
  const hasStrongTitleHit = combinedTracks.slice(0, 5).some((t) => {
    const tNorm = normalizeSearchText(t.title);
    if (!topTitleTokens.length) return false;
    const hits = topTitleTokens.filter((tok) => tNorm.includes(tok)).length;
    return hits / topTitleTokens.length >= 0.7;
  });

  if (
    page === 1 &&
    options.includeFallback !== false &&
    (!saavnHasExact || !hasStrongTitleHit || combinedTracks.length === 0)
  ) {
    triggeredYT = true;
    // 2. Secondary (no quota): Piped / Invidious public instances (~4s timeout, automatic mirror rotation)
    const pubRes = await searchPublicYtEndpointsDetailed(ytSearchQuery, PUBLIC_AUDIO_RACE_TIMEOUT_MS, signal, {
      rawUserQuery: trimmed,
    });
    ytSource = pubRes.source;
    ytFilteredOut += pubRes.filteredOut;
    let rawYtTracks = pubRes.tracks;

    // 3. Last resort only: Official YouTube Data API (increments daily_api_usage via RPC)
    if (rawYtTracks.length === 0) {
      const apiRes = await searchYouTubeDataApiDetailed(ytSearchQuery, SEARCH_TIMEOUT_MS, signal, {
        rawUserQuery: trimmed,
        cacheKey: `search_${cacheKey}`,
        skipAutoCache: true,
      });
      if (apiRes.source !== 'none') ytSource = apiRes.source;
      ytFilteredOut += apiRes.filteredOut;
      rawYtTracks = apiRes.tracks;
    }

    const ytExtras = rawYtTracks.filter((t) => {
      if (!isValidOriginalTrack(t, trimmed)) {
        ytFilteredOut++;
        return false;
      }
      if (hasExactArtistOrTitleMatch(t, trimmed)) return true;
      const keep = shouldKeepTrack(t.title, trimmed);
      if (!keep) ytFilteredOut++;
      return keep;
    });

    if (ytExtras.length > 0) {
      tierUsed = 2;
      youtubeTracks = rankSearchTracks(ytExtras, trimmed).slice(0, 12);
    }
  }

  if (page === 1) {
    console.info(
      `[SearchFallback] query="${trimmed}" | normalized="${normalizedCatalogQuery}" | jiosaavnCount=${cleanSaavn.length} | topScore=${topScore} | triggeredYT=${triggeredYT} | source=${ytSource} | ytCount=${youtubeTracks.length} | filteredOut=${ytFilteredOut}`
    );
  }

  // Zero-result safeguard: keep original-track block filter active even during fallback
  if (combinedTracks.length === 0 && (saavn.length > 0 || truth.length > 0)) {
    const rawFallback = [
      ...saavn,
      ...truth.map((ref, idx) => ({
        id: `itunes_fb_${idx}_${normalizeText(ref.trackName)}`,
        title: ref.trackName,
        artist: ref.artistName,
        artistId: ref.artistId ? String(ref.artistId) : undefined,
        album: ref.collectionName || '',
        albumId: ref.collectionId ? String(ref.collectionId) : undefined,
        artwork: upgradeArtwork(ref.artworkUrl100, 600),
        duration: Math.round((ref.trackTimeMillis || 0) / 1000),
        year: ref.releaseDate ? ref.releaseDate.slice(0, 4) : undefined,
        genre: ref.primaryGenreName || 'Music',
        source: 'unresolved' as const,
      })),
    ].filter((t) => isValidOriginalTrack(t, trimmed));
    combinedTracks = rankSearchTracks(rawFallback, trimmed);
  }

  // Strictly derive Artists & filter Albums from matching candidates (never inject unrelated popular/trending artists)
  const combinedForArtists = isSongTitleOrLyricQuery(trimmed)
    ? rankSearchTracks([...combinedTracks, ...youtubeTracks], trimmed)
    : combinedTracks;
  const artists = deriveArtistsFromTracks(combinedForArtists, trimmed, catalogArtists, 12);

  const topTrackArtistKeys = new Set(
    combinedForArtists
      .slice(0, 10)
      .flatMap((t) => t.artist.split(/,|&|\bfeat\.?\b|\bft\.?\b/i).map((p) => normalizeSearchText(p)))
      .filter((k) => k.length >= 3)
  );
  const topAlbumKeys = new Set(
    combinedForArtists
      .slice(0, 10)
      .map((t) => normalizeSearchText(t.album || ''))
      .filter((k) => k.length >= 3)
  );
  const albums = rawAlbums
    .filter((alb) => {
      const aNorm = normalizeSearchText(alb.title);
      const artNorm = normalizeSearchText(alb.artist || '');
      if (topTitleTokens.some((tok) => tok.length >= 4 && aNorm.includes(tok))) return true;
      if (topAlbumKeys.has(aNorm)) return true;
      if (artNorm && topTrackArtistKeys.has(artNorm)) return true;
      return !isSongTitleOrLyricQuery(trimmed);
    })
    .slice(0, 20);

  const hasMore = saavnData.tracks.length >= 20 || saavnData.total > page * 20;
  const result: WaterfallSearchResult = {
    tracks: combinedTracks.slice(0, 40),
    youtubeTracks,
    artists,
    albums,
    playlists,
    tierUsed,
    groundTruthMatched,
    hasMore,
    nextPage: page + 1,
  };

  if (page === 1 && (result.tracks.length > 0 || youtubeTracks.length > 0)) {
    setRankedSearchLru(trimmed, result);
    setCachedSearch(cacheKey, result);
    const cacheSource = result.tracks.some((t) => t.source === 'jiosaavn')
      ? 'jiosaavn'
      : youtubeTracks.length > 0
        ? ytSource === 'yt_api'
          ? 'youtube'
          : ytSource === 'piped' || ytSource === 'invidious'
            ? ytSource
            : 'youtube'
        : 'jiosaavn';
    if (globalCacheKey) {
      void setGlobalSearchCache({
        cache_key: globalCacheKey,
        query_text: trimmed,
        source: cacheSource,
        results: result,
      });
    }
    const bestPlayable =
      result.tracks.find((t) => t.source === 'jiosaavn' || t.youtubeId) ||
      youtubeTracks[0] ||
      result.tracks[0];
    if (bestPlayable) {
      void setRemoteTrackCache({
        query_key: cacheKey,
        track_id: bestPlayable.id,
        title: bestPlayable.title,
        artist: bestPlayable.artist,
        cover_url: bestPlayable.artwork || '',
        source: bestPlayable.source,
        video_id: bestPlayable.youtubeId || null,
        duration: bestPlayable.duration || 0,
      });
    }
  }
  return result;
}

function getResolveKey(track: Track): string {
  return normalizeText(`${track.title} ${track.artist.split(',')[0]}`);
}

const inflightPrefetches = new Map<string, Promise<Track>>();

// 2-hour persistent direct URL cache backed by memory Map + localStorage
const DIRECT_URL_CACHE_KEY = 'luma_direct_url_cache_v1';
const DIRECT_URL_CACHE_TTL_MS = 1000 * 60 * 60 * 2;
interface CachedDirectEntry {
  url: string;
  engine: 'html5' | 'youtube';
  track: Track;
  expiresAt: number;
}
const directUrlMemCache = new Map<string, CachedDirectEntry>();

function getDirectUrlCache(trackId: string): CachedDirectEntry | null {
  const mem = directUrlMemCache.get(trackId);
  if (mem && Date.now() < mem.expiresAt) return mem;
  try {
    const raw = localStorage.getItem(DIRECT_URL_CACHE_KEY);
    if (!raw) return null;
    const all = JSON.parse(raw) as Record<string, CachedDirectEntry>;
    const hit = all[trackId];
    if (hit && Date.now() < hit.expiresAt) {
      directUrlMemCache.set(trackId, hit);
      return hit;
    }
  } catch {
    // noop
  }
  return null;
}

function setDirectUrlCache(trackId: string, entry: Omit<CachedDirectEntry, 'expiresAt'>): void {
  const full: CachedDirectEntry = { ...entry, expiresAt: Date.now() + DIRECT_URL_CACHE_TTL_MS };
  directUrlMemCache.set(trackId, full);
  void setIdbStreamUrl({ trackId, ...full });
  try {
    const raw = localStorage.getItem(DIRECT_URL_CACHE_KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, CachedDirectEntry>) : {};
    all[trackId] = full;
    const keys = Object.keys(all);
    if (keys.length > 90) {
      keys.sort((a, b) => all[a].expiresAt - all[b].expiresAt);
      for (let i = 0; i < keys.length - 90; i++) delete all[keys[i]];
    }
    localStorage.setItem(DIRECT_URL_CACHE_KEY, JSON.stringify(all));
  } catch {
    // noop
  }
}

function invalidateDirectUrlCache(trackId: string): void {
  directUrlMemCache.delete(trackId);
  void deleteIdbStreamUrl(trackId);
  try {
    const raw = localStorage.getItem(DIRECT_URL_CACHE_KEY);
    if (!raw) return;
    const all = JSON.parse(raw) as Record<string, CachedDirectEntry>;
    if (trackId in all) {
      delete all[trackId];
      localStorage.setItem(DIRECT_URL_CACHE_KEY, JSON.stringify(all));
    }
  } catch {
    // noop
  }
}

function getOrderedSaavnMirrors(attempt = 0): string[] {
  const list = [...SAAVN_MIRRORS];
  if (fastestSaavnMirror && attempt === 0) {
    const idx = list.indexOf(fastestSaavnMirror);
    if (idx > 0) {
      list.splice(idx, 1);
      list.unshift(fastestSaavnMirror);
    }
    return list;
  }
  const shift = attempt % list.length;
  return [...list.slice(shift), ...list.slice(0, shift)];
}

/**
 * Fast JioSaavn-only track metadata/stream resolver.
 */
export async function resolvePlayableTrack(
  track: Track,
  signal?: AbortSignal,
  options: { forceRefresh?: boolean; attempt?: number } = {}
): Promise<Track> {
  const forceRefresh = Boolean(options.forceRefresh);
  const attempt = options.attempt || 0;

  if (!forceRefresh) {
    if (track.source === 'jiosaavn' && track.streamUrl) return track;
    if (track.source === 'local' && track.streamUrl) return track;
    if (track.isOffline) return track;
  }

  const cacheKey = getResolveKey(track);
  if (forceRefresh) {
    invalidateCachedResolvedTrack(cacheKey);
    invalidateDirectUrlCache(track.id);
  } else {
    const cached = getCachedResolvedTrack(cacheKey);
    if (cached && cached.streamUrl) {
      return {
        ...cached,
        artwork: track.artwork && track.artwork !== DEFAULT_ALBUM_ART ? track.artwork : cached.artwork,
        genre: track.genre || cached.genre,
        album: track.album || cached.album,
      };
    }

    const remote = await getRemoteTrackCache(cacheKey);
    if (remote && remote.source === 'jiosaavn' && isDurationClose(remote.duration ?? undefined, track.duration, 5)) {
      const fromRemote: Track = {
        ...track,
        id: track.id.startsWith('itunes_') ? track.id : remote.track_id || track.id,
        title: track.title || remote.title,
        artist: track.artist || remote.artist,
        artwork: track.artwork && track.artwork !== DEFAULT_ALBUM_ART ? track.artwork : remote.cover_url || track.artwork,
        source: 'jiosaavn',
        duration: track.duration || remote.duration || 0,
      };
      setCachedResolvedTrack(cacheKey, fromRemote);
    }
  }

  const { titleClean, artistClean, fullClean } = cleanQueryForSaavnMatch(track.title, track.artist);
  const raceCtrl = new AbortController();
  const onExternalAbort = () => raceCtrl.abort();
  signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const orderedSaavn = getOrderedSaavnMirrors(attempt);
    const winner = await Promise.any(
      orderedSaavn.map((mirror) =>
        querySaavnMirror(mirror, fullClean, 10, SAAVN_RESOLVE_TIMEOUT_MS, raceCtrl.signal).then(({ tracks: rows }) =>
          fuzzyPickBestSaavnMatch(rows, titleClean, artistClean, track.duration || 0)
        )
      )
    );
    raceCtrl.abort();
    const merged: Track = {
      ...winner,
      id: track.id.startsWith('itunes_') ? track.id : winner.id,
      title: track.title || winner.title,
      artist: track.artist || winner.artist,
      artwork: track.artwork && track.artwork !== DEFAULT_ALBUM_ART ? track.artwork : winner.artwork,
      genre: track.genre || winner.genre,
      album: track.album || winner.album,
    };
    console.info(
      `[JioSaavn] Selected match: ${merged.title} - ${merged.artist} | Stream URL found: ${Boolean(merged.streamUrl)}`
    );
    setCachedResolvedTrack(cacheKey, merged);
    void setRemoteTrackCache({
      query_key: cacheKey,
      track_id: merged.id,
      title: merged.title,
      artist: merged.artist,
      cover_url: merged.artwork || '',
      source: merged.source,
      video_id: null,
      duration: merged.duration || 0,
    });
    return merged;
  } catch (err) {
    if (!isAbortError(err)) {
      const reasons =
        err instanceof AggregateError ? err.errors.map(summarizeError) : [summarizeError(err)];
      console.warn(`[JioSaavn] resolvePlayableTrack missed "${track.title} - ${track.artist}":`, reasons);
    }
    return track;
  } finally {
    raceCtrl.abort();
    signal?.removeEventListener('abort', onExternalAbort);
  }
}

export type DirectStreamResolution =
  | { engine: 'html5'; url: string; track: Track }
  | { engine: 'youtube'; youtubeId: string; track: Track };

export function cleanQueryForSaavnMatch(title: string, artist: string): {
  titleClean: string;
  artistClean: string;
  fullClean: string;
} {
  const titleClean = stripPunctuationForMatch(title);
  const artistRaw = (artist || '')
    .split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0]
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/VEVO$/i, '')
    .trim();
  const artistClean =
    artistRaw.toLowerCase() === 'youtube' || artistRaw.toLowerCase() === 'unknown artist'
      ? ''
      : stripPunctuationForMatch(artistRaw);
  const fullClean = [titleClean || stripPunctuationForMatch(title), artistClean].filter(Boolean).join(' ').trim();
  return { titleClean: titleClean || title.trim(), artistClean, fullClean };
}

function fuzzyPickBestSaavnMatch(
  list: Track[],
  titleClean: string,
  artistClean: string,
  expectedDurationSec: number
): Track {
  const queryCtx = `${titleClean} ${artistClean}`.trim();
  const clean = list.filter((t) => isValidOriginalTrack(t, queryCtx) && shouldKeepTrack(t.title, queryCtx));
  if (clean.length === 0) throw new Error('no clean match');

  const scored = clean
    .map((cand) => {
      const titleScore = tokenOverlapScore(cand.title, titleClean);
      const revTitleScore = tokenOverlapScore(titleClean, cand.title);
      const bestTitleScore = Math.max(titleScore, revTitleScore >= 0.9 && titleScore >= 0.5 ? titleScore : 0);
      // Strictly match artist against cand.artist (primaryArtists/artists field), NEVER cand.title
      const artistScore = artistClean ? tokenOverlapScore(cand.artist, artistClean) : 1;
      const durDiff =
        expectedDurationSec > 0 && cand.duration > 0 ? Math.abs(cand.duration - expectedDurationSec) : null;
      const durBonus =
        durDiff === null ? 0 : durDiff <= 5 ? 0.2 : durDiff <= 12 ? 0.1 : durDiff <= 25 ? -0.05 : -0.35;
      const score = titleScore * 0.6 + artistScore * 0.4 + durBonus;
      const isValidDuration = cand.duration <= 0 || cand.duration > 60;
      return { cand, titleScore, bestTitleScore, artistScore, durDiff, score, isValidDuration };
    })
    .filter((entry) => entry.isValidDuration)
    .sort((a, b) => b.score - a.score);

  const top = scored[0];
  if (!top) throw new Error('no valid duration saavn match');

  // Strict match on BOTH title AND artist (never play a random wrong song)
  const effectiveTitleScore = Math.max(top.titleScore, top.bestTitleScore);
  const titleOk = effectiveTitleScore >= 0.6;
  const artistOk = !artistClean || top.artistScore >= 0.5;
  if (!titleOk || !artistOk || top.score < 0.55) {
    const reason = `strict match rejected "${top.cand.title} - ${top.cand.artist}" (titleScore=${effectiveTitleScore.toFixed(2)}, artistScore=${top.artistScore.toFixed(2)}, total=${top.score.toFixed(2)}, durDiff=${top.durDiff ?? 'n/a'})`;
    console.warn(`[JioSaavn] ${reason} for "${titleClean}${artistClean ? ` - ${artistClean}` : ''}"`);
    throw new Error(reason);
  }
  return top.cand;
}

function isStrictYtTitleArtistMatch(
  cand: Track,
  titleClean: string,
  artistClean: string
): boolean {
  const queryCtx = `${titleClean} ${artistClean}`.trim();
  if (!isValidOriginalTrack(cand, queryCtx)) return false;
  const titleScore = tokenOverlapScore(cand.title, titleClean);
  // Check uploader/channel name first, or explicit "Artist - Title" prefix (never arbitrary words in song title)
  const titlePrefix = cand.title.includes(' - ') ? cand.title.split(' - ')[0] : '';
  const artistScore = artistClean
    ? Math.max(
        tokenOverlapScore(cand.artist, artistClean),
        titlePrefix ? tokenOverlapScore(titlePrefix, artistClean) : 0
      )
    : 1;
  return titleScore >= 0.6 && (!artistClean || artistScore >= 0.5);
}

function pickBestAudioUrl(
  streams: Array<{ url?: string; mimeType?: string; type?: string; bitrate?: number; quality?: string }>,
  dataSaver: boolean
): string | undefined {
  const audioOnly = streams.filter((s) => {
    const url = typeof s.url === 'string' ? s.url : '';
    if (!url || !/^https?:\/\//i.test(url)) return false;
    const mime = String(s.mimeType || s.type || '').toLowerCase();
    return !mime || mime.startsWith('audio/');
  });
  if (audioOnly.length === 0) return undefined;
  const preferLow = dataSaver || isSlowConnection();
  audioOnly.sort((a, b) => {
    const am = String(a.mimeType || a.type || '').toLowerCase();
    const bm = String(b.mimeType || b.type || '').toLowerCase();
    // Prefer mp4/m4a for widest iOS Safari + Android Chrome HTML5 <audio> support
    const aMp4 = am.includes('mp4') || am.includes('m4a') ? 1 : 0;
    const bMp4 = bm.includes('mp4') || bm.includes('m4a') ? 1 : 0;
    if (aMp4 !== bMp4) return bMp4 - aMp4;
    const ab = Number(a.bitrate) || 0;
    const bb = Number(b.bitrate) || 0;
    return preferLow ? ab - bb : bb - ab;
  });
  return audioOnly[0]?.url;
}

async function fetchPublicAudioEndpoint(
  endpoint: { type: 'piped' | 'invidious'; base: string },
  videoId: string,
  dataSaver: boolean,
  signal: AbortSignal,
  expectedDurationSec = 0
): Promise<string> {
  const url =
    endpoint.type === 'piped'
      ? `${endpoint.base}/streams/${encodeURIComponent(videoId)}`
      : `${endpoint.base}/api/v1/videos/${encodeURIComponent(videoId)}`;
  const res = await fetchWithTimeout(url, PUBLIC_AUDIO_RACE_TIMEOUT_MS, signal);
  recordPublicEndpointStatus(endpoint.base, res.status);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = (await res.json()) as Record<string, unknown>;
  const reportedDur = Number(endpoint.type === 'piped' ? json.duration : json.lengthSeconds) || 0;
  if (reportedDur > 0 && !isYouTubeDurationValid(reportedDur, expectedDurationSec)) {
    throw new Error(`rejected short/long YouTube stream (${reportedDur}s)`);
  }
  const list =
    endpoint.type === 'piped'
      ? ((json.audioStreams as Array<Record<string, unknown>>) || [])
      : ((json.adaptiveFormats as Array<Record<string, unknown>>) || []);
  const picked = pickBestAudioUrl(
    list as Array<{ url?: string; mimeType?: string; type?: string; bitrate?: number; quality?: string }>,
    dataSaver
  );
  if (!picked) throw new Error('no audio stream');
  return picked;
}

/**
 * Fallback 1 (100% client-side): Race 3 public Piped/Invidious audio endpoints
 * with Promise.any() and a strict 3-second timeout. Aborts losing requests immediately.
 */
async function racePublicAudioEndpoints(
  videoId: string,
  dataSaver: boolean,
  externalSignal?: AbortSignal,
  expectedDurationSec = 0
): Promise<string | null> {
  if (!videoId || externalSignal?.aborted) return null;
  const activeEndpoints = getActivePublicAudioEndpoints();
  if (activeEndpoints.length === 0) return null;
  const { controller, cleanup } = createLinkedRaceController(externalSignal);
  try {
    const winningUrl = await Promise.any(
      activeEndpoints.map((ep) =>
        fetchPublicAudioEndpoint(ep, videoId, dataSaver, controller.signal, expectedDurationSec)
      )
    );
    controller.abort();
    return winningUrl;
  } catch {
    return null;
  } finally {
    controller.abort();
    cleanup();
  }
}

/**
 * 100% Serverless Three-Tier Background Audio Resolver:
 * 1. Check in-memory Map + localStorage + IndexedDB 2h cache (~0ms replay/back-skip).
 * 2. Primary (JioSaavn Audio Hijack): Silently match title/artist on JioSaavn (even for
 *    YouTube search picks). If a confident match exists, play direct CDN audio in HTML5 <audio>.
 * 3. Fallback 1 (Client-side Stream Race): Race 3 public Piped/Invidious endpoints via
 *    Promise.any() (3s timeout) for a direct audio stream URL in native HTML5 <audio>.
 * 4. Fallback 2 (YouTube IFrame + Silent Audio Anchor): Hand videoId to DualAudioEngine's
 *    hidden youtube-nocookie IFrame paired with a looping silent WAV <audio> anchor.
 */
let activeForegroundRequestId = 0;

function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(!signal?.aborted);
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

interface RaceWinner {
  provider: string;
  kind: 'direct' | 'youtube';
  url?: string;
  youtubeId?: string;
  track: Track;
}

async function resolveViaAudiusMirror(
  base: string,
  query: string,
  titleClean: string,
  artistClean: string,
  expectedDurationSec: number,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<RaceWinner> {
  const searchUrl = `${base}/v1/tracks/search?query=${encodeURIComponent(query)}&app_name=luma`;
  const res = await fetchWithTimeout(searchUrl, timeoutMs, signal);
  if (!res.ok) throw new Error(`Audius HTTP ${res.status}`);
  const json = (await res.json()) as {
    data?: Array<{
      id?: string;
      title?: string;
      duration?: number;
      genre?: string;
      user?: { name?: string };
      artwork?: { '480x480'?: string; '150x150'?: string };
      is_stream_gated?: boolean;
      is_available?: boolean;
    }>;
  };
  const rows = Array.isArray(json?.data) ? json.data : [];
  if (rows.length === 0) throw new Error('Audius empty results');

  const queryCtx = `${titleClean} ${artistClean}`.trim();
  let bestRow: (typeof rows)[number] | null = null;
  let bestScore = -1;

  for (const row of rows) {
    if (!row?.id || !row?.title) continue;
    if (row.is_stream_gated || row.is_available === false) continue;
    const duration = Number(row.duration) || 0;
    if (duration < 60 || duration > 900) continue; // Reject < 60s previews & ultra-long mixes
    if (expectedDurationSec > 0 && Math.abs(duration - expectedDurationSec) > 15) continue;

    const artistName = String(row.user?.name || '').trim();
    if (!isValidOriginalTrack({ title: row.title, artist: artistName, album: '' }, queryCtx)) continue;

    const titleScore = tokenOverlapScore(row.title, titleClean);
    const artistScore = artistClean ? tokenOverlapScore(artistName, artistClean) : 1;
    if (titleScore < 0.65 || (artistClean && artistScore < 0.55)) continue;

    const score = titleScore * 0.6 + artistScore * 0.4;
    if (score > bestScore) {
      bestScore = score;
      bestRow = row;
    }
  }

  if (!bestRow?.id) throw new Error('Audius no strict full-track match');

  const streamUrl = `${base}/v1/tracks/${encodeURIComponent(bestRow.id)}/stream?app_name=luma`;
  const duration = Number(bestRow.duration) || 0;
  if (isPreviewOrShortStream(streamUrl, duration)) {
    throw new Error('Audius stream rejected as preview');
  }

  const art = bestRow.artwork?.['480x480'] || bestRow.artwork?.['150x150'] || DEFAULT_ALBUM_ART;
  const matchedTrack: Track = {
    id: `audius_${bestRow.id}`,
    title: decodeHtml(String(bestRow.title || titleClean)),
    artist: decodeHtml(String(bestRow.user?.name || artistClean || 'Audius Artist')),
    album: 'Audius',
    artwork: art,
    duration,
    genre: bestRow.genre || 'Music',
    source: 'jiosaavn',
    streamProvider: 'Audius',
    streamUrl,
  };

  return { provider: 'audius', kind: 'direct', url: streamUrl, track: matchedTrack };
}

async function resolveViaJamendo(
  query: string,
  titleClean: string,
  artistClean: string,
  expectedDurationSec: number,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<RaceWinner> {
  if (!JAMENDO_CLIENT_ID) throw new Error('Jamendo client ID not configured');
  const url = `https://api.jamendo.com/v3.0/tracks/?client_id=${encodeURIComponent(JAMENDO_CLIENT_ID)}&format=json&limit=10&search=${encodeURIComponent(query)}&audioformat=mp32`;
  const res = await fetchWithTimeout(url, timeoutMs, signal);
  if (!res.ok) throw new Error(`Jamendo HTTP ${res.status}`);
  const json = (await res.json()) as {
    results?: Array<{
      id?: string;
      name?: string;
      artist_name?: string;
      album_name?: string;
      duration?: number;
      audio?: string;
      image?: string;
    }>;
  };
  const rows = Array.isArray(json?.results) ? json.results : [];
  const queryCtx = `${titleClean} ${artistClean}`.trim();

  for (const row of rows) {
    const streamUrl = String(row.audio || '').trim();
    const duration = Number(row.duration) || 0;
    if (!streamUrl || isPreviewOrShortStream(streamUrl, duration)) continue;
    if (duration < 60) continue;
    if (expectedDurationSec > 0 && Math.abs(duration - expectedDurationSec) > 15) continue;
    if (
      !isValidOriginalTrack(
        { title: row.name, artist: row.artist_name, album: row.album_name },
        queryCtx
      )
    ) {
      continue;
    }
    const titleScore = tokenOverlapScore(row.name || '', titleClean);
    const artistScore = artistClean ? tokenOverlapScore(row.artist_name || '', artistClean) : 1;
    if (titleScore >= 0.65 && (!artistClean || artistScore >= 0.55)) {
      return {
        provider: 'jamendo',
        kind: 'direct',
        url: streamUrl,
        track: {
          id: `jamendo_${row.id || normalizeText(row.name || '')}`,
          title: decodeHtml(row.name || titleClean),
          artist: decodeHtml(row.artist_name || artistClean || 'Jamendo Artist'),
          album: decodeHtml(row.album_name || 'Jamendo'),
          artwork: row.image || DEFAULT_ALBUM_ART,
          duration,
          genre: 'Music',
          source: 'jiosaavn',
          streamProvider: 'Jamendo',
          streamUrl,
        },
      };
    }
  }
  throw new Error('Jamendo no strict full-track match');
}

async function resolveViaSinglePublicYtEndpoint(
  endpoint: { type: 'piped' | 'invidious'; base: string },
  ytQuery: string,
  titleClean: string,
  artistClean: string,
  rawUserQuery: string,
  expectedDurationSec: number,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<RaceWinner> {
  const searchUrl =
    endpoint.type === 'piped'
      ? `${endpoint.base}/search?q=${encodeURIComponent(ytQuery)}&filter=videos`
      : `${endpoint.base}/api/v1/search?q=${encodeURIComponent(ytQuery)}&type=video`;
  const res = await fetchWithTimeout(searchUrl, timeoutMs, signal);
  recordPublicEndpointStatus(endpoint.base, res.status);
  if (!res.ok) throw new Error(`${endpoint.type} HTTP ${res.status}`);
  const json = await res.json();
  const rawItems: Array<Record<string, unknown>> =
    endpoint.type === 'piped'
      ? Array.isArray(json?.items)
        ? json.items
        : []
      : Array.isArray(json)
        ? json
        : [];

  const candidates: ScoredYtTrack[] = [];
  for (const item of rawItems) {
    const videoId =
      endpoint.type === 'piped'
        ? extractYtIdFromPipedUrl(String(item.url || ''))
        : typeof item.videoId === 'string' && item.videoId.length >= 10
          ? item.videoId
          : null;
    if (!videoId) continue;
    const title = decodeHtml(String(item.title || 'Untitled'));
    const rawChannel = decodeHtml(
      String(endpoint.type === 'piped' ? item.uploaderName || 'YouTube' : item.author || 'YouTube')
    );
    const duration = Number(endpoint.type === 'piped' ? item.duration : item.lengthSeconds) || 0;
    const thumb =
      endpoint.type === 'piped'
        ? String(item.thumbnail || '')
        : String(
            (Array.isArray(item.videoThumbnails) &&
              (item.videoThumbnails[0] as { url?: string } | undefined)?.url) ||
              ''
          );

    // Strictly block Shorts (< 110s unless track is confirmed short), > 600s loops, previews, karaoke/tribute/slowed/reverb
    if (!isYouTubeDurationValid(duration, expectedDurationSec)) continue;
    if (!isValidOriginalTrack({ title, album: 'YouTube', artist: rawChannel, channel: rawChannel }, rawUserQuery)) continue;
    if (hasBlacklistedYtKeyword(title, rawUserQuery)) continue;

    const cand: ScoredYtTrack = {
      id: `yt_${videoId}`,
      youtubeId: videoId,
      title,
      artist: rawChannel.replace(/\s*-\s*Topic$/i, ''),
      album: 'YouTube',
      artwork: thumb || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      duration,
      genre: 'Music',
      source: 'youtube',
      streamProvider: endpoint.type === 'piped' ? 'Piped' : 'Invidious',
      _rawChannel: rawChannel,
      _isTopic: /\s-\s*topic$/i.test(rawChannel),
    };
    if (!isStrictYtTitleArtistMatch(cand, titleClean, artistClean)) continue;
    candidates.push(cand);
  }

  candidates.sort(
    (a, b) =>
      scoreYouTubeCandidate(b, rawUserQuery, expectedDurationSec) -
      scoreYouTubeCandidate(a, rawUserQuery, expectedDurationSec)
  );
  const best = candidates[0];
  if (!best?.youtubeId) throw new Error(`${endpoint.type} no valid full-length match`);
  const { _rawChannel: _rc, _isTopic: _it, ...clean } = best;
  return {
    provider: endpoint.type,
    kind: 'youtube',
    youtubeId: best.youtubeId,
    track: clean,
  };
}

export async function resolveDirectStreamForTrack(
  track: Track,
  dataSaver: boolean,
  options: {
    signal?: AbortSignal;
    forceRefresh?: boolean;
    attempt?: number;
    requestId?: number;
    isBackground?: boolean;
  } = {}
): Promise<DirectStreamResolution | null> {
  const resolveStartMs = Date.now();
  const forceRefresh = Boolean(options.forceRefresh);
  const attempt = options.attempt || 0;
  const isBackground = Boolean(options.isBackground);
  const requestId = options.requestId;

  if (!isBackground && requestId !== undefined) {
    activeForegroundRequestId = requestId;
  }

  const isStaleOrAborted = () =>
    Boolean(options.signal?.aborted) ||
    (!isBackground && requestId !== undefined && requestId !== activeForegroundRequestId);

  const logWon = (source: string, title = track.title) => {
    console.info(`[Resolver] Won by ${source} in ${Date.now() - resolveStartMs}ms | "${title}"`);
  };

  const ytCacheKey = getYtVideoCacheKey(track.title, track.artist);
  const rawUserQuery = `${track.title} ${track.artist}`.trim();
  const isYouTubeOrigin = track.source === 'youtube' || track.id.startsWith('yt_');
  const { titleClean, artistClean, fullClean } = cleanQueryForSaavnMatch(track.title, track.artist);

  let ytTrack: Track | null = null;

  const globalResolveKey = normalizeGlobalCacheKey(`${titleClean || track.title} ${artistClean || track.artist.split(',')[0]}`);

  // =========================================================================
  // STEP 0 — Supabase Global Search Cache First (30-day TTL, 0 API / 0 Quota)
  // =========================================================================
  if (!forceRefresh) {
    if (track.source === 'local' && track.streamUrl) {
      logWon('local');
      return { engine: 'html5', url: track.streamUrl, track };
    }
    if (track.source === 'jiosaavn') {
      const direct = pickSaavnUrl(track.streamUrls, dataSaver) || track.streamUrl;
      if (direct && !isPreviewOrShortStream(direct, track.duration)) {
        const provider = track.streamProvider || 'JioSaavn';
        const merged: Track = { ...track, streamUrl: direct, streamProvider: provider };
        setDirectUrlCache(track.id, { url: direct, engine: 'html5', track: merged });
        logWon(provider.toLowerCase());
        return { engine: 'html5', url: direct, track: merged };
      }
    }

    // 0a. Ephemeral in-memory direct stream cache
    const cachedDirect = getDirectUrlCache(track.id);
    if (cachedDirect) {
      if (
        cachedDirect.engine === 'html5' &&
        cachedDirect.url &&
        !isPreviewOrShortStream(cachedDirect.url, cachedDirect.track.duration || track.duration)
      ) {
        logWon(`cache:${(cachedDirect.track.streamProvider || cachedDirect.track.source).toLowerCase()}`);
        return { engine: 'html5', url: cachedDirect.url, track: cachedDirect.track };
      }
      if (
        cachedDirect.engine === 'youtube' &&
        (cachedDirect.url || cachedDirect.track.youtubeId) &&
        (cachedDirect.track.duration <= 0 || isYouTubeDurationValid(cachedDirect.track.duration, track.duration))
      ) {
        const ytId = cachedDirect.url || cachedDirect.track.youtubeId!;
        logWon('cache:youtube');
        return { engine: 'youtube', youtubeId: ytId, track: { ...cachedDirect.track, youtubeId: ytId } };
      }
    }

    // 0b. Supabase public.global_search_cache FIRST (shared across all users)
    if (globalResolveKey && !track.youtubeId) {
      const globalHit = await getGlobalSearchCache<Track[] | { tracks?: Track[]; youtubeTracks?: Track[] }>(
        globalResolveKey
      );
      if (isStaleOrAborted()) return null;
      if (globalHit?.results) {
        const list: Track[] = Array.isArray(globalHit.results)
          ? globalHit.results
          : [
              ...(Array.isArray(globalHit.results.tracks) ? globalHit.results.tracks : []),
              ...(Array.isArray(globalHit.results.youtubeTracks) ? globalHit.results.youtubeTracks : []),
            ];
        const saavnHit = list.find(
          (t) =>
            t &&
            t.source === 'jiosaavn' &&
            t.streamUrl &&
            !isPreviewOrShortStream(t.streamUrl, t.duration || track.duration) &&
            isValidOriginalTrack(t, rawUserQuery)
        );
        const ageMs = Date.now() - new Date(globalHit.updated_at).getTime();
        if (saavnHit?.streamUrl && ageMs < DIRECT_URL_CACHE_TTL_MS) {
          const merged: Track = {
            ...saavnHit,
            id: track.id.startsWith('itunes_') || isYouTubeOrigin ? track.id : saavnHit.id,
            title: track.title || saavnHit.title,
            artist: track.artist || saavnHit.artist,
            artwork: track.artwork && track.artwork !== DEFAULT_ALBUM_ART ? track.artwork : saavnHit.artwork,
          };
          setDirectUrlCache(track.id, { url: merged.streamUrl!, engine: 'html5', track: merged });
          logWon(`global_cache:${globalHit.source}`);
          return { engine: 'html5', url: merged.streamUrl!, track: merged };
        }
        const ytHit = list.find(
          (t) =>
            t &&
            t.youtubeId &&
            !hasBlacklistedYtKeyword(t.title || '', rawUserQuery) &&
            isValidOriginalTrack(t, rawUserQuery) &&
            ((t.duration || 0) <= 0 || isYouTubeDurationValid(t.duration || 0, track.duration || 0))
        );
        if (ytHit?.youtubeId) {
          ytTrack = {
            ...track,
            youtubeId: ytHit.youtubeId,
            artwork: track.artwork && track.artwork !== DEFAULT_ALBUM_ART ? track.artwork : ytHit.artwork || track.artwork,
            duration: track.duration || ytHit.duration || 0,
            streamProvider: 'YouTube',
          };
          logWon(`global_cache:${globalHit.source}`);
        }
      }
    }

    // 0c. IndexedDB stream URL cache (fast offline/repeat fallback)
    const idbHit = !ytTrack ? await getIdbStreamUrl(track.id) : null;
    if (isStaleOrAborted()) return null;
    if (idbHit) {
      directUrlMemCache.set(track.id, idbHit);
      if (
        idbHit.engine === 'html5' &&
        idbHit.url &&
        !isPreviewOrShortStream(idbHit.url, idbHit.track.duration || track.duration)
      ) {
        logWon(`idb:${(idbHit.track.streamProvider || idbHit.track.source).toLowerCase()}`);
        return { engine: 'html5', url: idbHit.url, track: idbHit.track };
      }
      if (idbHit.engine === 'youtube' && (idbHit.url || idbHit.track.youtubeId)) {
        const ytId = idbHit.url || idbHit.track.youtubeId!;
        logWon('idb:youtube');
        return { engine: 'youtube', youtubeId: ytId, track: { ...idbHit.track, youtubeId: ytId } };
      }
    }

    // 0d. Legacy Supabase yt_search_cache fallback (0 quota)
    if (!ytTrack) {
      if (
        track.youtubeId &&
        !hasBlacklistedYtKeyword(track.title, rawUserQuery) &&
        (track.duration <= 0 || isYouTubeDurationValid(track.duration, track.duration))
      ) {
        ytTrack = { ...track, youtubeId: track.youtubeId };
      } else {
        const cachedYt = await readYtVideoCache(ytCacheKey);
        if (isStaleOrAborted()) return null;
        if (cachedYt?.video_id) {
          const validCachedDur =
            cachedYt.duration_sec <= 0 || isYouTubeDurationValid(cachedYt.duration_sec, track.duration || 0);
          const validCachedTitle =
            !cachedYt.title ||
            (!hasBlacklistedYtKeyword(cachedYt.title, rawUserQuery) &&
              isValidOriginalTrack(
                { title: cachedYt.title, artist: cachedYt.channel || '', channel: cachedYt.channel || '' },
                rawUserQuery
              ));
          if (validCachedDur && validCachedTitle) {
            ytTrack = {
              ...track,
              youtubeId: cachedYt.video_id,
              duration: track.duration || cachedYt.duration_sec || 0,
              streamProvider: 'YouTube',
            };
            logWon('yt_search_cache');
          }
        }
      }
    }

    // 0e. Last-resort localStorage resolved stream cache (2h TTL, only if Supabase missed)
    if (!ytTrack) {
      const resolveKey = getResolveKey(track);
      const localResolved = getCachedResolvedTrack(resolveKey);
      if (
        localResolved?.streamUrl &&
        !isPreviewOrShortStream(localResolved.streamUrl, localResolved.duration || track.duration)
      ) {
        const merged: Track = {
          ...localResolved,
          id: track.id.startsWith('itunes_') || isYouTubeOrigin ? track.id : localResolved.id,
          title: track.title || localResolved.title,
          artist: track.artist || localResolved.artist,
          artwork: track.artwork && track.artwork !== DEFAULT_ALBUM_ART ? track.artwork : localResolved.artwork,
        };
        setDirectUrlCache(track.id, { url: merged.streamUrl!, engine: 'html5', track: merged });
        logWon(`localStorage:${(merged.streamProvider || merged.source).toLowerCase()}`);
        return { engine: 'html5', url: merged.streamUrl!, track: merged };
      }
    }
  } else {
    invalidateDirectUrlCache(track.id);
  }

  if (isStaleOrAborted()) return null;

  // =========================================================================
  // STEP 1 — Fast Parallel Race (Promise.any, 2.5s timeout each, 0 YT quota)
  // Fires JioSaavn mirrors + Audius + Jamendo (if configured) + Piped/Invidious
  // concurrently and cancels all losing in-flight requests on first valid win.
  // =========================================================================
  if (!ytTrack) {
    const orderedSaavn = getOrderedSaavnMirrors(attempt);
    const raceSaavnMirrors = orderedSaavn.slice(0, 3);
    const { controller: raceCtrl, cleanup: raceCleanup } = createLinkedRaceController(options.signal);
    const searchQuery = fullClean || titleClean;
    const ytQuery = `${searchQuery} official audio`;

    const racers: Array<Promise<RaceWinner>> = [];

    // 1a. JioSaavn mirrors (320kbps / 160kbps direct stream)
    for (const mirror of raceSaavnMirrors) {
      racers.push(
        querySaavnMirror(mirror, searchQuery, 10, FAST_RACE_TIMEOUT_MS, raceCtrl.signal, true).then(
          ({ tracks: rows }) => {
            const best = fuzzyPickBestSaavnMatch(rows, titleClean, artistClean, track.duration || 0);
            const url = pickSaavnUrl(best.streamUrls, dataSaver) || best.streamUrl;
            if (!url || isPreviewOrShortStream(url, best.duration)) {
              throw new Error('JioSaavn match rejected (missing or preview/short stream)');
            }
            const merged: Track = {
              ...best,
              id: track.id.startsWith('itunes_') || isYouTubeOrigin ? track.id : best.id,
              title: track.title || best.title,
              artist: track.artist || best.artist,
              artwork: track.artwork && track.artwork !== DEFAULT_ALBUM_ART ? track.artwork : best.artwork,
              source: 'jiosaavn',
              streamProvider: 'JioSaavn',
              streamUrl: url,
            };
            return { provider: 'jiosaavn', kind: 'direct', url, track: merged };
          }
        )
      );
    }

    // 1b. Audius Discovery API (full-length direct stream, no API key)
    for (const audiusBase of AUDIUS_DISCOVERY_ENDPOINTS) {
      racers.push(
        resolveViaAudiusMirror(
          audiusBase,
          searchQuery,
          titleClean,
          artistClean,
          track.duration || 0,
          FAST_RACE_TIMEOUT_MS,
          raceCtrl.signal
        ).then((winner) => ({
          ...winner,
          track: {
            ...winner.track,
            id: track.id.startsWith('itunes_') || isYouTubeOrigin ? track.id : winner.track.id,
            title: track.title || winner.track.title,
            artist: track.artist || winner.track.artist,
            artwork:
              track.artwork && track.artwork !== DEFAULT_ALBUM_ART
                ? track.artwork
                : winner.track.artwork,
          },
        }))
      );
    }

    // 1c. Jamendo public full-track API (only when VITE_JAMENDO_CLIENT_ID is configured)
    if (JAMENDO_CLIENT_ID) {
      racers.push(
        resolveViaJamendo(
          searchQuery,
          titleClean,
          artistClean,
          track.duration || 0,
          FAST_RACE_TIMEOUT_MS,
          raceCtrl.signal
        ).then((winner) => ({
          ...winner,
          track: {
            ...winner.track,
            id: track.id.startsWith('itunes_') || isYouTubeOrigin ? track.id : winner.track.id,
            title: track.title || winner.track.title,
            artist: track.artist || winner.track.artist,
            artwork:
              track.artwork && track.artwork !== DEFAULT_ALBUM_ART
                ? track.artwork
                : winner.track.artwork,
          },
        }))
      );
    }

    // 1d. Active Piped / Invidious search mirrors (0 YT Data API quota, >=110s full-length)
    for (const ep of getActivePublicAudioEndpoints()) {
      racers.push(
        resolveViaSinglePublicYtEndpoint(
          ep,
          ytQuery,
          titleClean,
          artistClean,
          rawUserQuery,
          track.duration || 0,
          PUBLIC_AUDIO_RACE_TIMEOUT_MS,
          raceCtrl.signal
        )
      );
    }

    try {
      const winner = await Promise.any(racers);
      raceCtrl.abort(); // Immediately cancel ALL losing in-flight requests
      if (isStaleOrAborted()) return null;

      if (winner.kind === 'direct' && winner.url) {
        setDirectUrlCache(track.id, { url: winner.url, engine: 'html5', track: winner.track });
        setCachedResolvedTrack(getResolveKey(track), winner.track);
        if (globalResolveKey) {
          void setGlobalSearchCache({
            cache_key: globalResolveKey,
            query_text: rawUserQuery,
            source: (winner.track.streamProvider || winner.provider || 'jiosaavn').toLowerCase().includes('saavn')
              ? 'jiosaavn'
              : winner.provider.toLowerCase(),
            results: [winner.track],
          });
        }
        logWon(winner.provider);
        return { engine: 'html5', url: winner.url, track: winner.track };
      }

      if (winner.kind === 'youtube' && winner.youtubeId) {
        ytTrack = {
          ...track,
          youtubeId: winner.youtubeId,
          artwork:
            track.artwork && track.artwork !== DEFAULT_ALBUM_ART
              ? track.artwork
              : winner.track.artwork || track.artwork,
          duration: track.duration || winner.track.duration || 0,
          streamProvider: winner.track.streamProvider || 'YouTube',
        };
        if (globalResolveKey) {
          const epSource = winner.provider.toLowerCase().includes('invidious')
            ? 'invidious'
            : winner.provider.toLowerCase().includes('piped')
              ? 'piped'
              : 'youtube';
          void setGlobalSearchCache({
            cache_key: globalResolveKey,
            query_text: rawUserQuery,
            source: epSource,
            results: [ytTrack],
          });
        }
        writeYtVideoCache({
          query_key: ytCacheKey,
          video_id: winner.youtubeId,
          title: winner.track.title,
          channel: winner.track.artist,
          duration_sec: ytTrack.duration || 0,
        });
        void setRemoteTrackCache({
          query_key: getResolveKey(track),
          track_id: ytTrack.id,
          title: ytTrack.title,
          artist: ytTrack.artist,
          cover_url: ytTrack.artwork || '',
          source: 'youtube',
          video_id: winner.youtubeId,
          duration: ytTrack.duration || 0,
        });
        logWon(winner.provider);
      }
    } catch {
      if (isStaleOrAborted()) return null;
      console.warn(`[Resolver] Step 1 parallel race missed for "${track.title} - ${track.artist}"`);
    } finally {
      raceCtrl.abort();
      raceCleanup();
    }
  }

  if (isStaleOrAborted()) return null;

  // Quick backup race across remaining JioSaavn mirrors (title-only fallback) before spending YT Data API quota
  if (!ytTrack && !isBackground) {
    const remainingSaavn = getOrderedSaavnMirrors(attempt).slice(3);
    if (remainingSaavn.length > 0) {
      const { controller: backupCtrl, cleanup: backupCleanup } = createLinkedRaceController(options.signal);
      try {
        const queryToUse = titleClean && titleClean !== fullClean ? titleClean : fullClean;
        const saavnBackup = await Promise.any(
          remainingSaavn.map((mirror) =>
            querySaavnMirror(mirror, queryToUse, 10, FAST_RACE_TIMEOUT_MS, backupCtrl.signal, true).then(
              ({ tracks: rows }) => {
                const best = fuzzyPickBestSaavnMatch(rows, titleClean, artistClean, track.duration || 0);
                const url = pickSaavnUrl(best.streamUrls, dataSaver) || best.streamUrl;
                if (!url || isPreviewOrShortStream(url, best.duration)) {
                  throw new Error('backup preview/missing url');
                }
                const merged: Track = {
                  ...best,
                  id: track.id.startsWith('itunes_') || isYouTubeOrigin ? track.id : best.id,
                  title: track.title || best.title,
                  artist: track.artist || best.artist,
                  artwork: track.artwork && track.artwork !== DEFAULT_ALBUM_ART ? track.artwork : best.artwork,
                  source: 'jiosaavn',
                  streamProvider: 'JioSaavn',
                  streamUrl: url,
                };
                return { url, track: merged };
              }
            )
          )
        );
        backupCtrl.abort();
        if (isStaleOrAborted()) return null;
        setDirectUrlCache(track.id, { url: saavnBackup.url, engine: 'html5', track: saavnBackup.track });
        setCachedResolvedTrack(getResolveKey(track), saavnBackup.track);
        if (globalResolveKey) {
          void setGlobalSearchCache({
            cache_key: globalResolveKey,
            query_text: rawUserQuery,
            source: 'jiosaavn',
            results: [saavnBackup.track],
          });
        }
        logWon('jiosaavn-backup');
        return { engine: 'html5', url: saavnBackup.url, track: saavnBackup.track };
      } catch {
        // Proceed to Step 2
      } finally {
        backupCtrl.abort();
        backupCleanup();
      }
    }
  }

  if (isStaleOrAborted()) return null;

  // Background prefetch never touches official YouTube Data API
  if (isBackground && !ytTrack) {
    return null;
  }

  // Validate known videoId lacking duration via videos.list (1 unit, never search.list)
  if (ytTrack?.youtubeId && (ytTrack.duration || 0) <= 0 && !isBackground && YT_API_KEY) {
    const check = await validateKnownYtVideoId(
      ytTrack.youtubeId,
      rawUserQuery,
      track.duration || 0,
      3000,
      options.signal
    );
    if (isStaleOrAborted()) return null;
    if (!check.valid) {
      ytTrack = null;
    } else if (check.durationSec && check.durationSec > 0) {
      ytTrack = { ...ytTrack, duration: check.durationSec };
    }
  }

  // =========================================================================
  // STEP 2 — Last-Resort Official YouTube Data API (Circuit-Breaker Protected)
  // Hard daily cap: 40 search.list calls/day (resets at midnight in localStorage).
  // =========================================================================
  if (!ytTrack && !isBackground) {
    if (!YT_API_KEY) {
      console.warn('[Resolver] YouTube Data API skipped: VITE_YT_API_KEY not configured');
    } else if (!canUseYtDataApiSearch(YT_DAILY_SEARCH_LIMIT)) {
      console.warn(`[YT Quota] Daily limit guard active (${YT_DAILY_SEARCH_LIMIT}/day hard cap)`);
    } else {
      const ytMaxAttempts = YT_FALLBACK_MAX_RETRIES + 1;
      const ytQueries = [
        `${fullClean || titleClean} official audio`,
        `${fullClean || titleClean} topic`,
      ];

      for (let ytAttempt = 0; ytAttempt < ytMaxAttempts && !ytTrack; ytAttempt++) {
        if (isStaleOrAborted()) return null;
        if (!canUseYtDataApiSearch(YT_DAILY_SEARCH_LIMIT)) {
          console.warn(`[YT Quota] Daily limit guard active (${YT_DAILY_SEARCH_LIMIT}/day hard cap)`);
          break;
        }
        const ytLabel = `Fallback ${ytAttempt + 1}/${ytMaxAttempts} (YouTube Data API${ytAttempt > 0 ? ` retry ${ytAttempt}/${YT_FALLBACK_MAX_RETRIES}` : ''})`;
        let lastYtReason = 'no matching video';

        for (const ytQuery of ytQueries) {
          if (isStaleOrAborted()) return null;
          if (!canUseYtDataApiSearch(YT_DAILY_SEARCH_LIMIT)) {
            console.warn(`[YT Quota] Daily limit guard active (${YT_DAILY_SEARCH_LIMIT}/day hard cap)`);
            break;
          }
          try {
            console.info(`[Resolver] ${ytLabel} -> searching "${ytQuery}" (timeout ${YT_FALLBACK_TIMEOUT_MS}ms)`);
            const ytResults = await searchYouTubeDataApi(ytQuery, YT_FALLBACK_TIMEOUT_MS, options.signal, {
              strictFilter: true,
              expectedDurationSec: track.duration || 0,
              rawUserQuery,
              cacheKey: ytCacheKey,
              skipAutoCache: true,
            });
            if (isStaleOrAborted()) return null;
            const strictYtMatches = ytResults.filter((cand) =>
              isStrictYtTitleArtistMatch(cand, titleClean, artistClean)
            );
            const best = strictYtMatches[0];
            if (best?.youtubeId) {
              ytTrack = {
                ...track,
                youtubeId: best.youtubeId,
                artwork:
                  track.artwork && track.artwork !== DEFAULT_ALBUM_ART
                    ? track.artwork
                    : best.artwork || track.artwork,
                duration: track.duration || best.duration || 0,
                streamProvider: 'YouTube',
              };
              if (globalResolveKey) {
                void setGlobalSearchCache({
                  cache_key: globalResolveKey,
                  query_text: rawUserQuery,
                  source: 'youtube',
                  results: [ytTrack],
                });
              }
              writeYtVideoCache({
                query_key: ytCacheKey,
                video_id: best.youtubeId,
                title: best.title,
                channel: best.artist,
                duration_sec: ytTrack.duration || 0,
              });
              void setRemoteTrackCache({
                query_key: getResolveKey(track),
                track_id: ytTrack.id,
                title: ytTrack.title,
                artist: ytTrack.artist,
                cover_url: ytTrack.artwork || '',
                source: 'youtube',
                video_id: best.youtubeId,
                duration: ytTrack.duration || 0,
              });
              logWon('youtube-api');
              break;
            }
            lastYtReason =
              ytResults.length > 0
                ? `${ytResults.length} candidates rejected by strict title+artist filter`
                : 'empty YouTube search results';
          } catch (err) {
            if (isStaleOrAborted()) return null;
            lastYtReason = summarizeError(err);
          }
        }

        if (!ytTrack) {
          console.warn(`[Resolver] ${ytLabel} -> failed: ${lastYtReason}`);
          if (ytAttempt < ytMaxAttempts - 1) {
            const delayMs = SAAVN_RETRY_BACKOFF_MS[ytAttempt] ?? 800;
            console.info(`[Resolver] Retrying in ${delayMs}ms...`);
            const ok = await sleepWithSignal(delayMs, options.signal);
            if (!ok || isStaleOrAborted()) return null;
          }
        }
      }
    }
  }

  if (isStaleOrAborted()) return null;

  if (!ytTrack?.youtubeId) {
    console.warn(`[Resolver] All full-track sources failed for: ${track.title} - ${track.artist}`);
    return null;
  }

  // 2. Fallback 1 (Client-side Audio Stream Race): Race 3 public Piped/Invidious endpoints (3s timeout) with duration gate
  const racedStreamUrl = await racePublicAudioEndpoints(
    ytTrack.youtubeId,
    dataSaver,
    options.signal,
    track.duration || ytTrack.duration || 0
  );
  if (options.signal?.aborted) return null;
  if (racedStreamUrl) {
    const merged: Track = { ...ytTrack, source: 'youtube', streamUrl: racedStreamUrl };
    console.info(
      `[AudioSource] Active source: YouTube | "${merged.title} - ${merged.artist}" | videoId: ${ytTrack.youtubeId} (direct stream)`
    );
    setDirectUrlCache(track.id, { url: racedStreamUrl, engine: 'html5', track: merged });
    return { engine: 'html5', url: racedStreamUrl, track: merged };
  }

  // 3. Fallback 2 (YouTube IFrame + Silent Audio Anchor handled inside DualAudioEngine)
  const ytOnlyTrack: Track = { ...ytTrack, source: 'youtube' };
  console.info(
    `[AudioSource] Active source: YouTube | "${ytOnlyTrack.title} - ${ytOnlyTrack.artist}" | videoId: ${ytTrack.youtubeId} (iframe)`
  );
  setDirectUrlCache(track.id, { url: ytTrack.youtubeId, engine: 'youtube', track: ytOnlyTrack });
  return { engine: 'youtube', youtubeId: ytTrack.youtubeId, track: ytOnlyTrack };
}

/**
 * Lightweight fuzzy / typo-tolerant local matcher over cached play history,
 * liked tracks, and cached search entries (instant results before remote APIs).
 */
function levenshteinBounded(a: string, b: string, maxDist = 2): number {
  if (Math.abs(a.length - b.length) > maxDist) return maxDist + 1;
  const dp = new Array(b.length + 1).fill(0).map((_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    let rowMin = dp[0];
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
      if (dp[j] < rowMin) rowMin = dp[j];
    }
    if (rowMin > maxDist) return maxDist + 1;
  }
  return dp[b.length];
}

export function fuzzyLocalSearch(query: string, pool: Track[], limit = 6): Track[] {
  const q = normalizeText(query);
  if (q.length < 2) return [];
  const qTokens = q.split(' ').filter(Boolean);
  const scored: Array<{ track: Track; score: number }> = [];
  const seen = new Set<string>();

  for (const t of pool) {
    if (!t?.id || seen.has(t.id)) continue;
    seen.add(t.id);
    const titleNorm = normalizeText(t.title);
    const artistNorm = normalizeText(t.artist);
    const hay = `${titleNorm} ${artistNorm}`;
    let score = 0;
    if (titleNorm.startsWith(q)) score += 10;
    else if (hay.includes(q)) score += 6;
    const hTokens = hay.split(' ').filter(Boolean);
    for (const qt of qTokens) {
      if (hTokens.some((ht) => ht.startsWith(qt))) {
        score += 3;
      } else if (qt.length >= 3 && hTokens.some((ht) => levenshteinBounded(qt, ht, qt.length >= 6 ? 2 : 1) <= (qt.length >= 6 ? 2 : 1))) {
        score += 1.8;
      }
    }
    if (score >= 2.5) scored.push({ track: t, score });
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.track);
}

/**
 * Silently pre-resolves an upcoming or hovered track into memory + localStorage cache.
 */
export function prefetchTrackStream(track: Track | null | undefined): void {
  if (!track) return;
  if (track.source !== 'unresolved' && (track.streamUrl || track.youtubeId)) return;
  const key = getResolveKey(track);
  if (getCachedResolvedTrack(key) || inflightPrefetches.has(key)) return;

  const p = resolvePlayableTrack(track).finally(() => {
    inflightPrefetches.delete(key);
  });
  inflightPrefetches.set(key, p);
}

export async function searchItunesArtists(query: string): Promise<ArtistSummary[]> {
  try {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&entity=musicArtist&limit=8`;
    const res = await fetchWithTimeout(url, 3500);
    if (!res.ok) return [];
    const data = await res.json();
    const rawList = (data.results || []) as Array<{
      artistId: number;
      artistName: string;
      primaryGenreName?: string;
    }>;
    const seenIds = new Set<string>();
    const list = rawList.filter((a) => {
      const idStr = String(a.artistId);
      if (!a.artistId || seenIds.has(idStr)) return false;
      seenIds.add(idStr);
      return true;
    });

    return await Promise.all(
      list.slice(0, 6).map(async (a) => {
        let artwork = DEFAULT_ALBUM_ART;
        try {
          const songRes = await fetchWithTimeout(
            `https://itunes.apple.com/lookup?id=${a.artistId}&entity=song&limit=1`,
            2500
          );
          if (songRes.ok) {
            const sData = await songRes.json();
            const song = (sData.results || []).find((r: Record<string, unknown>) => r.wrapperType === 'track');
            if (song?.artworkUrl100) artwork = upgradeArtwork(song.artworkUrl100, 400);
          }
        } catch {
          // keep fallback
        }
        return {
          id: String(a.artistId),
          name: a.artistName,
          artwork,
          genre: a.primaryGenreName || 'Music',
        };
      })
    );
  } catch {
    return [];
  }
}

async function fetchSaavnArtistDetails(saavnArtistId: string): Promise<{
  name?: string;
  artwork?: string;
  topSongs: Track[];
  albums: AlbumSummary[];
  singles: AlbumSummary[];
}> {
  const rawId = saavnArtistId.replace(/^saavn_/, '').trim();
  if (!rawId) return { topSongs: [], albums: [], singles: [] };

  const [detailRes, songsP0Res, songsP1Res] = await Promise.allSettled([
    raceSaavnEndpoints<{
      name?: string;
      artwork?: string;
      topSongs: Track[];
      albums: AlbumSummary[];
      singles: AlbumSummary[];
    }>(`/artists/${encodeURIComponent(rawId)}?songCount=50&albumCount=30`, (json) => {
      const data = json?.data as Record<string, unknown> | undefined;
      if (!data) return null;
      const topSongs = Array.isArray(data.topSongs) ? parseSaavnRows(data.topSongs as Array<Record<string, unknown>>) : [];
      const albums = Array.isArray(data.topAlbums)
        ? (data.topAlbums as Array<Record<string, unknown>>).map(parseSaavnAlbumItem).filter((a): a is AlbumSummary => Boolean(a))
        : [];
      const singles = Array.isArray(data.singles)
        ? (data.singles as Array<Record<string, unknown>>).map(parseSaavnAlbumItem).filter((a): a is AlbumSummary => Boolean(a))
        : [];
      return {
        name: data.name ? decodeHtml(String(data.name)) : undefined,
        artwork: data.image ? pickBestSaavnImage(data.image, 500) : undefined,
        topSongs,
        albums,
        singles,
      };
    }, 4500),
    raceSaavnEndpoints<Track[]>(`/artists/${encodeURIComponent(rawId)}/songs?page=0`, (json) => {
      const data = json?.data as { songs?: Array<Record<string, unknown>> } | undefined;
      if (!Array.isArray(data?.songs) || data.songs.length === 0) return null;
      return parseSaavnRows(data.songs);
    }, 4500),
    raceSaavnEndpoints<Track[]>(`/artists/${encodeURIComponent(rawId)}/songs?page=1`, (json) => {
      const data = json?.data as { songs?: Array<Record<string, unknown>> } | undefined;
      if (!Array.isArray(data?.songs) || data.songs.length === 0) return null;
      return parseSaavnRows(data.songs);
    }, 4500),
  ]);

  const detail = detailRes.status === 'fulfilled' && detailRes.value ? detailRes.value : null;
  const p0 = songsP0Res.status === 'fulfilled' && songsP0Res.value ? songsP0Res.value : [];
  const p1 = songsP1Res.status === 'fulfilled' && songsP1Res.value ? songsP1Res.value : [];

  return {
    name: detail?.name,
    artwork: detail?.artwork,
    topSongs: [...(detail?.topSongs || []), ...p0, ...p1],
    albums: detail?.albums || [],
    singles: detail?.singles || [],
  };
}

const ARTIST_YT_JUNK_REGEX =
  /\b(reaction|reacts|interview|podcast|review|tutorial|lesson|breakdown|drum\s*cover|guitar\s*cover|piano\s*cover|vocal\s*cover|bass\s*cover|cover\s*by|karaoke|tribute|behind\s*the\s*scenes|making\s*of|teaser|trailer|promo|vlog|q&a|unboxing|status|shorts?|whatsapp|reel)\b/i;

function cleanYtArtistDisplay(raw: string): string {
  return (raw || '')
    .replace(/\s*-\s*topic$/i, '')
    .replace(/\s*(vevo|official\s*(channel|music|audio)?)$/i, '')
    .trim();
}

function cleanYtTrackTitleForArtist(rawTitle: string, artistName: string): string {
  let cleaned = (rawTitle || '')
    .replace(/\s*[\[(](?:official\s*(?:music\s*)?video|official\s*audio|lyric(?:s|al)?(?:\s*video)?|audio|video|hd|4k|full\s*(?:song|album))[\])]/gi, '')
    .trim();
  const normArtist = normalizeText(artistName).replace(/^the\s+/, '');
  const dashParts = cleaned.split(/\s+[-–—|]\s+/);
  if (dashParts.length >= 2) {
    const leftNorm = normalizeText(dashParts[0]).replace(/^the\s+/, '');
    if (normArtist && (leftNorm === normArtist || leftNorm.includes(normArtist))) {
      cleaned = dashParts.slice(1).join(' - ').trim();
    }
  }
  return cleaned || rawTitle;
}

function ytTrackMatchesArtist(track: Track, targetArtist: string): boolean {
  const targetNorm = normalizeText(targetArtist).replace(/^the\s+/, '').trim();
  if (!targetNorm || targetNorm.length < 2) return false;
  const targetStem = targetNorm.length >= 4 && targetNorm.endsWith('s') ? targetNorm.slice(0, -1) : targetNorm;
  const artistClean = normalizeText(cleanYtArtistDisplay(track.artist)).replace(/^the\s+/, '');
  const titleNorm = normalizeText(track.title);
  if (artistClean === targetNorm || artistClean === targetStem) return true;
  if (artistClean.includes(targetNorm) || targetNorm.includes(artistClean) && artistClean.length >= 3) return true;
  const escCore = targetNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const escStem = targetStem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const wordRe = new RegExp(`\\b(?:the\\s+)?(?:${escCore}|${escStem}s?)\\b`, 'i');
  return wordRe.test(artistClean) || wordRe.test(titleNorm);
}

function normalizeTitleForArtistDedupe(title: string): string {
  return normalizeText(
    (title || '')
      .replace(/\s*[\[(][^)\]]*(official|audio|video|lyric|hd|4k|full\s*song|remaster)[^)\]]*[\])]/gi, '')
  );
}

export async function fetchArtistPage(artistIdOrName: string, fallbackName?: string): Promise<ArtistDetail | null> {
  try {
    const rawId = artistIdOrName.trim();
    const isSyntheticId =
      rawId.startsWith('yt_') || rawId.startsWith('popular_') || rawId.startsWith('seed_');
    const isSaavnId = rawId.startsWith('saavn_');
    let itunesArtistId = /^\d+$/.test(rawId) ? rawId : '';
    let saavnArtistId = isSaavnId ? rawId : '';
    let name =
      fallbackName ||
      (isSaavnId || /^\d+$/.test(rawId) || isSyntheticId ? '' : rawId);
    let genre = 'Music';
    let artwork = DEFAULT_ALBUM_ART;

    const lookupQuery = (
      name ||
      fallbackName ||
      rawId.replace(/^(saavn_|yt_artist_|yt_|popular_|seed_)/, '')
    ).trim();

    // Resolve both iTunes ID and JioSaavn Artist ID in parallel when missing
    const [itunesLookupRes, saavnArtistSearchRes] = await Promise.allSettled([
      !itunesArtistId && lookupQuery
        ? fetchWithTimeout(
            `https://itunes.apple.com/search?term=${encodeURIComponent(lookupQuery)}&entity=musicArtist&limit=3`,
            4000
          ).then(async (r) => (r.ok ? r.json() : { results: [] }))
        : Promise.resolve(null),
      !saavnArtistId && lookupQuery
        ? searchSaavnArtists(lookupQuery, 5, 4000)
        : Promise.resolve([] as ArtistSummary[]),
    ]);

    if (!itunesArtistId && itunesLookupRes.status === 'fulfilled' && itunesLookupRes.value) {
      const results = (itunesLookupRes.value.results || []) as Array<{
        artistId?: number;
        artistName?: string;
        primaryGenreName?: string;
      }>;
      const best =
        results.find((a) => a.artistName && artistNamesMatch(a.artistName, lookupQuery)) || results[0];
      if (best?.artistId && best.artistName && artistNamesMatch(best.artistName, lookupQuery)) {
        itunesArtistId = String(best.artistId);
        if (!name) name = best.artistName;
        if (best.primaryGenreName) genre = best.primaryGenreName;
      }
    }

    if (!saavnArtistId && saavnArtistSearchRes.status === 'fulfilled') {
      const list = saavnArtistSearchRes.value || [];
      const targetName = name || lookupQuery;
      const best =
        list.find((a) => trackMatchesArtistStrictly(a.name, targetName)) ||
        list.find((a) => artistNamesMatch(a.name, targetName));
      if (best) {
        saavnArtistId = best.id;
        if (!name) name = best.name;
        if (best.artwork && best.artwork !== DEFAULT_ALBUM_ART) artwork = best.artwork;
      }
    }

    const searchName = name || fallbackName || lookupQuery || rawId;
    const queryVariants = buildQueryVariants(searchName);
    const altVariant = queryVariants.length > 1 ? queryVariants[1] : null;

    // Fetch complete catalogs from iTunes + JioSaavn artist API + paged JioSaavn search
    const [
      itunesSongsRes,
      itunesAlbumsRes,
      saavnArtistDetailRes,
      saavnSearchP1Res,
      saavnSearchP2Res,
      saavnAltSearchRes,
      saavnAlbumsRes,
    ] = await Promise.allSettled([
      itunesArtistId
        ? fetchWithTimeout(`https://itunes.apple.com/lookup?id=${itunesArtistId}&entity=song&limit=100`, 5000).then(
            async (r) => (r.ok ? r.json() : { results: [] })
          )
        : Promise.resolve({ results: [] }),
      itunesArtistId
        ? fetchWithTimeout(`https://itunes.apple.com/lookup?id=${itunesArtistId}&entity=album&limit=50`, 5000).then(
            async (r) => (r.ok ? r.json() : { results: [] })
          )
        : Promise.resolve({ results: [] }),
      saavnArtistId ? fetchSaavnArtistDetails(saavnArtistId) : Promise.resolve(null),
      searchSaavnSongsPaged(searchName, 1, 40, 4500),
      searchSaavnSongsPaged(searchName, 2, 40, 4500),
      altVariant ? searchSaavnSongsPaged(altVariant, 1, 40, 4500) : Promise.resolve({ tracks: [] as Track[], total: 0 }),
      searchSaavnAlbums(searchName, 24, 4500),
    ]);

    const songsJson = itunesSongsRes.status === 'fulfilled' ? itunesSongsRes.value : { results: [] };
    const albumsJson = itunesAlbumsRes.status === 'fulfilled' ? itunesAlbumsRes.value : { results: [] };
    const saavnDetail = saavnArtistDetailRes.status === 'fulfilled' ? saavnArtistDetailRes.value : null;

    const artistMeta = (songsJson.results || []).find((r: Record<string, unknown>) => r.wrapperType === 'artist');
    if (artistMeta) {
      name = String(artistMeta.artistName || name);
      genre = String(artistMeta.primaryGenreName || genre);
    } else if (saavnDetail?.name && !name) {
      name = saavnDetail.name;
    }

    const displayName = name || searchName;

    const itunesTracks: Track[] = (songsJson.results || [])
      .filter((r: Record<string, unknown>) => r.wrapperType === 'track' && Boolean(r.trackId))
      .map((r: Record<string, unknown>) => ({
        id: `itunes_${String(r.trackId)}`,
        title: String(r.trackName || ''),
        artist: String(r.artistName || displayName),
        artistId: String(r.artistId || itunesArtistId || ''),
        album: String(r.collectionName || ''),
        albumId: r.collectionId ? String(r.collectionId) : undefined,
        artwork: upgradeArtwork(String(r.artworkUrl100 || ''), 600),
        duration: Math.round((Number(r.trackTimeMillis) || 0) / 1000),
        year: r.releaseDate ? String(r.releaseDate).slice(0, 4) : undefined,
        genre: String(r.primaryGenreName || genre),
        source: 'unresolved' as const,
      }));

    const cleanItunesTracks = itunesTracks.filter(
      (t) =>
        isValidOriginalTrack(t, displayName) &&
        (trackMatchesArtistStrictly(t.artist, displayName) ||
          (altVariant ? trackMatchesArtistStrictly(t.artist, altVariant) : false))
    );

    const saavnArtistSongs = (saavnDetail?.topSongs || []).filter(
      (t) =>
        isValidOriginalTrack(t, displayName) &&
        (trackMatchesArtistStrictly(t.artist, displayName) ||
          (altVariant ? trackMatchesArtistStrictly(t.artist, altVariant) : false))
    );
    const saavnSearchPool = [
      ...(saavnSearchP1Res.status === 'fulfilled' ? saavnSearchP1Res.value.tracks : []),
      ...(saavnSearchP2Res.status === 'fulfilled' ? saavnSearchP2Res.value.tracks : []),
      ...(saavnAltSearchRes.status === 'fulfilled' ? saavnAltSearchRes.value.tracks : []),
    ].filter(
      (t) =>
        isValidOriginalTrack(t, displayName) &&
        (trackMatchesArtistStrictly(t.artist, displayName) ||
          (altVariant ? trackMatchesArtistStrictly(t.artist, altVariant) : false))
    );

    const saavnCount = saavnArtistSongs.length + saavnSearchPool.length;
    const shouldHydrateYt = saavnCount < 5 || cleanItunesTracks.length + saavnCount < 6;

    const ytCleanTracks: Track[] = [];
    const ytAlbumCandidates: Track[] = [];
    let ytTopicAvatar = '';

    if (shouldHydrateYt && displayName) {
      const ytQueries = [
        `${displayName} official audio`,
        `${displayName} - Topic`,
        `${displayName} full album`,
      ];
      const ytSettled = await Promise.allSettled(
        ytQueries.map(async (q) => {
          const pub = await searchPublicYtEndpointsDetailed(q, 4500, undefined, {
            rawUserQuery: displayName,
          });
          if (pub.tracks.length > 0) return pub.tracks;
          const api = await searchYouTubeDataApiDetailed(q, 4500, undefined, {
            rawUserQuery: displayName,
            cacheKey: `artist_${normalizeText(q)}`,
          });
          return api.tracks;
        })
      );

      const seenYtIds = new Set<string>();
      for (let qi = 0; qi < ytSettled.length; qi++) {
        const res = ytSettled[qi];
        if (res.status !== 'fulfilled') continue;
        for (const rawTrack of res.value) {
          if (!rawTrack?.id || seenYtIds.has(rawTrack.id)) continue;
          seenYtIds.add(rawTrack.id);

          const rawCombined = `${rawTrack.title || ''} ${rawTrack.artist || ''}`;
          if (ARTIST_YT_JUNK_REGEX.test(rawCombined)) continue;
          if (!ytTrackMatchesArtist(rawTrack, displayName)) continue;

          const isTopicChannel = /\s-\s*topic$/i.test(rawTrack.artist || '');
          const isFullAlbumItem =
            qi === 2 ||
            /\bfull\s*album|\bfull\s*ep\b/i.test(rawTrack.title || '') ||
            (rawTrack.duration > 0 && rawTrack.duration >= 1080);

          if (isTopicChannel && !ytTopicAvatar && rawTrack.artwork && rawTrack.artwork !== DEFAULT_ALBUM_ART) {
            ytTopicAvatar = rawTrack.artwork;
          } else if (!ytTopicAvatar && rawTrack.artwork && rawTrack.artwork !== DEFAULT_ALBUM_ART) {
            ytTopicAvatar = rawTrack.artwork;
          }

          if (isFullAlbumItem && rawTrack.duration >= 600) {
            ytAlbumCandidates.push({
              ...rawTrack,
              artist: cleanYtArtistDisplay(rawTrack.artist) || displayName,
              source: 'youtube',
            });
            continue;
          }

          // Block Shorts (< 110s) and non-music junk while preserving official tracks
          if (rawTrack.duration > 0 && rawTrack.duration < 110) continue;
          if (!isValidOriginalTrack(rawTrack, displayName)) continue;

          const cleanedTitle = cleanYtTrackTitleForArtist(rawTrack.title, displayName);
          ytCleanTracks.push({
            ...rawTrack,
            title: cleanedTitle,
            artist: displayName,
            album: rawTrack.album && !/^youtube$/i.test(rawTrack.album) ? rawTrack.album : 'Single',
            source: 'youtube',
          });
        }
      }
    }

    // Merge & deduplicate by normalized title: ALWAYS prefer JioSaavn > iTunes > YouTube
    const titleBucket = new Map<string, Track>();
    const pushTrack = (t: Track) => {
      const key = normalizeTitleForArtistDedupe(t.title);
      if (!key) return;
      const existing = titleBucket.get(key);
      if (!existing) {
        titleBucket.set(key, t);
        return;
      }
      const rank = (x: Track) =>
        x.source === 'jiosaavn' ? 3 : x.source === 'unresolved' ? 2 : 1;
      if (rank(t) > rank(existing)) {
        titleBucket.set(key, t);
      }
    };

    saavnArtistSongs.forEach(pushTrack);
    saavnSearchPool.forEach(pushTrack);
    cleanItunesTracks.forEach(pushTrack);
    ytCleanTracks.forEach(pushTrack);

    const mergedTracks = Array.from(titleBucket.values());

    // Rank primary artist releases first, then JioSaavn playable versions before YouTube
    mergedTracks.sort((a, b) => {
      const aPrimary = artistNamesMatch(a.artist.split(',')[0] || a.artist, displayName) ? 1 : 0;
      const bPrimary = artistNamesMatch(b.artist.split(',')[0] || b.artist, displayName) ? 1 : 0;
      if (aPrimary !== bPrimary) return bPrimary - aPrimary;
      const aPlay = a.source === 'jiosaavn' ? 2 : a.source === 'unresolved' ? 1 : 0;
      const bPlay = b.source === 'jiosaavn' ? 2 : b.source === 'unresolved' ? 1 : 0;
      if (aPlay !== bPlay) return bPlay - aPlay;
      return 0;
    });

    const topTracks = mergedTracks.slice(0, 120);

    if (saavnDetail?.artwork && saavnDetail.artwork !== DEFAULT_ALBUM_ART) {
      artwork = saavnDetail.artwork;
    } else if (ytTopicAvatar) {
      artwork = ytTopicAvatar;
    } else if (topTracks[0]?.artwork && topTracks[0].artwork !== DEFAULT_ALBUM_ART) {
      artwork = topTracks[0].artwork;
    }

    // Build complete discography across iTunes + JioSaavn + YouTube releases
    const itunesCollections: AlbumSummary[] = (albumsJson.results || [])
      .filter((r: Record<string, unknown>) => r.wrapperType === 'collection' && Boolean(r.collectionId))
      .map((c: Record<string, unknown>) => {
        const count = Number(c.trackCount) || 0;
        const lowTitle = String(c.collectionName || '').toLowerCase();
        return {
          id: String(c.collectionId),
          title: String(c.collectionName || ''),
          artist: String(c.artistName || displayName),
          artwork: upgradeArtwork(String(c.artworkUrl100 || ''), 500),
          year: c.releaseDate ? String(c.releaseDate).slice(0, 4) : undefined,
          trackCount: count,
          type:
            count <= 3 || lowTitle.includes('single') || lowTitle.includes(' - ep')
              ? 'single'
              : 'album',
        };
      });

    const saavnSearchAlbums = (saavnAlbumsRes.status === 'fulfilled' ? saavnAlbumsRes.value : []).filter(
      (a) =>
        artistNamesMatch(a.artist, displayName) ||
        (altVariant ? artistNamesMatch(a.artist, altVariant) : false)
    );

    const allCollections = deduplicateAlbums([
      ...(saavnDetail?.albums || []),
      ...(saavnDetail?.singles || []),
      ...itunesCollections,
      ...saavnSearchAlbums,
    ]);

    const albums: AlbumSummary[] = [];
    const singles: AlbumSummary[] = [];
    const appearsOn: AlbumSummary[] = [];

    for (const col of allCollections) {
      const colArtistLow = (col.artist || '').toLowerCase();
      const isVarious = colArtistLow.includes('various artists') || colArtistLow.includes('soundtrack');
      const isMainArtist =
        !isVarious &&
        (artistNamesMatch(col.artist.split(',')[0] || col.artist, displayName) ||
          (altVariant ? artistNamesMatch(col.artist.split(',')[0] || col.artist, altVariant) : false));

      if (!isMainArtist) {
        appearsOn.push(col);
      } else if (col.type === 'single' || (col.trackCount !== undefined && col.trackCount > 0 && col.trackCount <= 3)) {
        singles.push(col);
      } else {
        albums.push(col);
      }
    }

    // Add YouTube-derived full albums when discography is sparse
    for (const albTrack of ytAlbumCandidates) {
      const cleanAlbTitle = cleanYtTrackTitleForArtist(albTrack.title, displayName);
      const exists = albums.some(
        (a) => normalizeTitleForArtistDedupe(a.title) === normalizeTitleForArtistDedupe(cleanAlbTitle)
      );
      if (exists) continue;
      albums.push({
        id: `yt_album_${albTrack.id}`,
        title: cleanAlbTitle,
        artist: displayName,
        artwork: albTrack.artwork || artwork,
        year: albTrack.year,
        trackCount: 1,
        type: 'album',
        tracks: [albTrack],
      });
    }

    // Populate Singles & Releases from YouTube tracks when JioSaavn/iTunes singles are sparse
    if (singles.length < 4 && ytCleanTracks.length > 0) {
      for (const ytTrack of ytCleanTracks.slice(0, 12)) {
        const exists = singles.some(
          (s) => normalizeTitleForArtistDedupe(s.title) === normalizeTitleForArtistDedupe(ytTrack.title)
        );
        if (exists) continue;
        singles.push({
          id: `yt_single_${ytTrack.id}`,
          title: ytTrack.title,
          artist: displayName,
          artwork: ytTrack.artwork || artwork,
          year: ytTrack.year,
          trackCount: 1,
          type: 'single',
          tracks: [ytTrack],
        });
      }
    }

    // Sort discography newest-first when year is present
    const sortByYearDesc = (a: AlbumSummary, b: AlbumSummary) =>
      (parseInt(b.year || '0', 10) || 0) - (parseInt(a.year || '0', 10) || 0);
    albums.sort(sortByYearDesc);
    singles.sort(sortByYearDesc);
    appearsOn.sort(sortByYearDesc);

    console.info(
      `[ArtistHybrid] artist="${displayName}" | jiosaavn=${saavnCount} | itunes=${cleanItunesTracks.length} | triggeredYT=${shouldHydrateYt} | ytAdded=${ytCleanTracks.length} | totalTracks=${topTracks.length} | albums=${albums.length} | singles=${singles.length}`
    );

    return {
      id: itunesArtistId || saavnArtistId || `yt_artist_${normalizeText(displayName)}`,
      name: displayName,
      artwork,
      genre,
      topTracks,
      albums: albums.slice(0, 30),
      singles: singles.slice(0, 40),
      appearsOn: appearsOn.slice(0, 24),
      totalTrackCount: topTracks.length,
      saavnArtistId: saavnArtistId || undefined,
    };
  } catch {
    return null;
  }
}

export async function fetchAlbumTracks(albumId: string): Promise<{ album: AlbumSummary; tracks: Track[] } | null> {
  try {
    // Support JioSaavn album IDs (`saavn_<id>`) directly
    if (albumId.startsWith('saavn_')) {
      const rawId = albumId.replace(/^saavn_/, '').trim();
      const out = await raceSaavnEndpoints<{ album: AlbumSummary; tracks: Track[] }>(
        `/albums?id=${encodeURIComponent(rawId)}`,
        (json) => {
          const data = json?.data as Record<string, unknown> | undefined;
          if (!data) return null;
          const album = parseSaavnAlbumItem(data);
          const songs = (data.songs || []) as Array<Record<string, unknown>>;
          const tracks = Array.isArray(songs) ? parseSaavnRows(songs) : [];
          if (!album || tracks.length === 0) return null;
          return { album: { ...album, trackCount: tracks.length }, tracks };
        },
        4500
      );
      if (out) return out;
      return null;
    }

    // Support Deezer album IDs (`deezer_<id>`) directly
    if (albumId.startsWith('deezer_')) {
      const rawId = albumId.replace(/^deezer_/, '').trim();
      const json = await fetchDeezerJsonWithCorsFallback(
        `https://api.deezer.com/album/${encodeURIComponent(rawId)}`,
        4500
      );
      if (!json || !json.id) return null;
      const artistObj = (json.artist as Record<string, unknown> | undefined) || {};
      const artistName = String(artistObj.name || '');
      const artistId = artistObj.id ? `deezer_${String(artistObj.id)}` : undefined;
      const artwork = String(json.cover_xl || json.cover_big || json.cover_medium || DEFAULT_ALBUM_ART);
      const year = json.release_date ? String(json.release_date).slice(0, 4) : undefined;
      const tracksObj = json.tracks as { data?: Array<Record<string, unknown>> } | undefined;
      const rawTracks = Array.isArray(tracksObj?.data) ? tracksObj!.data : [];
      const tracks: Track[] = rawTracks
        .filter((r) => r.id && r.title)
        .map((r) => {
          const tArtistObj = (r.artist as Record<string, unknown> | undefined) || {};
          return {
            id: `deezer_${String(r.id)}`,
            title: String(r.title || ''),
            artist: String(tArtistObj.name || artistName),
            artistId: tArtistObj.id ? `deezer_${String(tArtistObj.id)}` : artistId,
            album: String(json.title || ''),
            albumId,
            artwork,
            duration: Number(r.duration) || 0,
            year,
            source: 'unresolved' as const,
          };
        })
        .filter((t) => isValidOriginalTrack(t));
      const album: AlbumSummary = {
        id: albumId,
        title: String(json.title || ''),
        artist: artistName,
        artistId,
        artwork,
        year,
        trackCount: tracks.length,
      };
      return tracks.length > 0 ? { album, tracks } : null;
    }

    const res = await fetchWithTimeout(`https://itunes.apple.com/lookup?id=${albumId}&entity=song`, 4000);
    if (!res.ok) return null;
    const json = await res.json();
    const results = (json.results || []) as Array<Record<string, unknown>>;
    const col = results.find((r) => r.wrapperType === 'collection');
    if (!col) return null;

    const album: AlbumSummary = {
      id: String(col.collectionId),
      title: String(col.collectionName || ''),
      artist: String(col.artistName || ''),
      artistId: col.artistId ? `itunes_${String(col.artistId)}` : undefined,
      artwork: upgradeArtwork(String(col.artworkUrl100 || ''), 600),
      year: col.releaseDate ? String(col.releaseDate).slice(0, 4) : undefined,
      trackCount: Number(col.trackCount) || 0,
    };

    const seenAlbumTrackIds = new Set<string>();
    const tracks: Track[] = results
      .filter((r) => {
        if (r.wrapperType !== 'track' || !r.trackId) return false;
        const tid = `itunes_${String(r.trackId)}`;
        if (seenAlbumTrackIds.has(tid)) return false;
        seenAlbumTrackIds.add(tid);
        return true;
      })
      .map((r) => ({
        id: `itunes_${String(r.trackId)}`,
        title: String(r.trackName || ''),
        artist: String(r.artistName || album.artist),
        artistId: r.artistId ? String(r.artistId) : undefined,
        album: album.title,
        albumId: album.id,
        artwork: album.artwork,
        duration: Math.round((Number(r.trackTimeMillis) || 0) / 1000),
        year: album.year,
        genre: String(r.primaryGenreName || 'Music'),
        source: 'unresolved' as const,
      }));

    return { album, tracks };
  } catch {
    return null;
  }
}

/**
 * Strictly resolves top original tracks for a selected artist:
 * 1. Uses JioSaavn Artist Search (/search/artists) -> Artist ID endpoint (/artists/{id}/songs) first.
 * 2. Strictly requires the artist's normalized name inside the track's artist field (NEVER song title).
 * 3. Filters out karaoke, instrumental, tribute, cover version, slowed/reverb, etc.
 */
export async function fetchTracksByArtistStrict(
  artistName: string,
  limit = 12,
  knownArtistId?: string
): Promise<Track[]> {
  const cleanName = (artistName || '').trim();
  if (!cleanName) return [];

  try {
    let saavnArtistId =
      knownArtistId && knownArtistId.startsWith('saavn_') ? knownArtistId : '';

    if (!saavnArtistId) {
      const artists = await searchSaavnArtists(cleanName, 8, 4500);
      const match =
        artists.find((a) => normalizeText(a.name) === normalizeText(cleanName)) ||
        artists.find((a) => trackMatchesArtistStrictly(a.name, cleanName)) ||
        artists.find((a) => artistNamesMatch(a.name, cleanName));
      if (match) {
        saavnArtistId = match.id;
      }
    }

    const collected: Track[] = [];
    if (saavnArtistId) {
      const details = await fetchSaavnArtistDetails(saavnArtistId);
      const strictFromEndpoint = details.topSongs.filter(
        (t) => isValidOriginalTrack(t, cleanName) && trackMatchesArtistStrictly(t.artist, cleanName)
      );
      collected.push(...strictFromEndpoint);
    }

    let deduped = deduplicateTracks(collected);
    if (deduped.length < Math.min(limit, 6)) {
      const [saavnSearchRes, itunesRes] = await Promise.allSettled([
        searchJioSaavn(cleanName, Math.max(limit * 2, 20), 4000),
        fetchItunesGroundTruth(cleanName, undefined, 30),
      ]);

      const saavnFallback = (saavnSearchRes.status === 'fulfilled' ? saavnSearchRes.value : []).filter(
        (t) => isValidOriginalTrack(t, cleanName) && trackMatchesArtistStrictly(t.artist, cleanName)
      );

      const itunesFallback: Track[] = (itunesRes.status === 'fulfilled' ? itunesRes.value : [])
        .map((r, i) => ({
          id: `itunes_artist_${normalizeText(r.trackName)}_${i}`,
          title: r.trackName,
          artist: r.artistName,
          artistId: r.artistId ? String(r.artistId) : undefined,
          album: r.collectionName || '',
          albumId: r.collectionId ? String(r.collectionId) : undefined,
          artwork: upgradeArtwork(r.artworkUrl100, 600),
          duration: Math.round((r.trackTimeMillis || 0) / 1000),
          year: r.releaseDate ? r.releaseDate.slice(0, 4) : undefined,
          genre: r.primaryGenreName || 'Music',
          source: 'unresolved' as const,
        }))
        .filter(
          (t) => isValidOriginalTrack(t, cleanName) && trackMatchesArtistStrictly(t.artist, cleanName)
        );

      deduped = deduplicateTracks([...deduped, ...saavnFallback, ...itunesFallback]);
    }

    // Rank primary artist releases before featured tracks
    deduped.sort((a, b) => {
      const aPrimary = trackMatchesArtistStrictly(a.artist.split(',')[0] || a.artist, cleanName) ? 1 : 0;
      const bPrimary = trackMatchesArtistStrictly(b.artist.split(',')[0] || b.artist, cleanName) ? 1 : 0;
      if (aPrimary !== bPrimary) return bPrimary - aPrimary;
      const aPlay = a.source === 'jiosaavn' ? 1 : 0;
      const bPlay = b.source === 'jiosaavn' ? 1 : 0;
      return bPlay - aPlay;
    });

    console.info(
      `[ArtistStrict] "${cleanName}" (id=${saavnArtistId || 'none'}) -> ${deduped.length} clean tracks`
    );
    return deduped.slice(0, limit);
  } catch {
    return [];
  }
}

/**
 * Fetches curated related songs for a JioSaavn track ID using `/songs/{id}/suggestions`.
 * Strictly filters results through `isValidOfficialTrack` for clean Autoplay / Radio seeding.
 */
export async function fetchSaavnSongSuggestions(
  trackId: string,
  limit = 20
): Promise<Track[]> {
  if (!trackId || !trackId.startsWith('saavn_')) return [];
  const rawId = trackId.replace(/^saavn_/, '').trim();
  if (!rawId) return [];
  try {
    const out = await raceSaavnEndpoints<Track[]>(
      `/songs/${encodeURIComponent(rawId)}/suggestions?limit=${limit}`,
      (json) => {
        const data = json?.data as
          | Array<Record<string, unknown>>
          | { results?: Array<Record<string, unknown>> }
          | undefined;
        const rows = Array.isArray(data) ? data : Array.isArray(data?.results) ? data.results : [];
        if (rows.length === 0) return null;
        const parsed = parseSaavnRows(rows).filter((t) => isValidOfficialTrack(t));
        return parsed.length > 0 ? parsed : null;
      },
      4000
    );
    return out ? deduplicateTracks(out).slice(0, limit) : [];
  } catch {
    return [];
  }
}

export async function fetchRecommendationsForSeed(
  seedQuery: string,
  limit = 16,
  options?: { strictArtistName?: string; officialOnly?: boolean }
): Promise<Track[]> {
  if (options?.strictArtistName?.trim()) {
    const artistTracks = await fetchTracksByArtistStrict(options.strictArtistName, limit);
    return options.officialOnly ? artistTracks.filter((t) => isValidOfficialTrack(t)) : artistTracks;
  }
  try {
    const filterTrack = (t: Track) => {
      if (options?.officialOnly && !isValidOfficialTrack(t)) return false;
      return isValidOriginalTrack(t, seedQuery) && shouldKeepTrack(t.title, seedQuery);
    };
    const saavn = (await searchJioSaavn(seedQuery, Math.max(limit + 8, 20), 3500)).filter(
      filterTrack
    );
    if (saavn.length >= 6) return deduplicateTracks(saavn).slice(0, limit);

    const itunes = await fetchItunesGroundTruth(seedQuery);
    const metaTracks: Track[] = itunes
      .map((r, i) => ({
        id: `itunes_rec_${normalizeText(r.trackName)}_${i}`,
        title: r.trackName,
        artist: r.artistName,
        artistId: r.artistId ? String(r.artistId) : undefined,
        album: r.collectionName || '',
        albumId: r.collectionId ? String(r.collectionId) : undefined,
        artwork: upgradeArtwork(r.artworkUrl100, 600),
        duration: Math.round((r.trackTimeMillis || 0) / 1000),
        year: r.releaseDate ? r.releaseDate.slice(0, 4) : undefined,
        genre: r.primaryGenreName || 'Music',
        source: 'unresolved' as const,
      }))
      .filter(filterTrack);

    return deduplicateTracks([...saavn, ...metaTracks]).slice(0, limit);
  } catch {
    return [];
  }
}

export function getCurrentDaylistSlot(): {
  slot: 'Morning' | 'Afternoon' | 'Evening' | 'Late Night';
  dayName: string;
  title: string;
  subtitle: string;
  query: string;
  gradient: [string, string, string];
} {
  const now = new Date();
  const hour = now.getHours();
  const dayName = now.toLocaleDateString('en-US', { weekday: 'long' });

  if (hour >= 5 && hour < 12) {
    return {
      slot: 'Morning',
      dayName,
      title: `${dayName} Morning Glow`,
      subtitle: 'Acoustic openers, soft pop & warm indie melodies for easing into the day.',
      query: 'acoustic morning indie chill hits',
      gradient: ['#3c3158', '#203142', '#1d1c2e'],
    };
  }
  if (hour >= 12 && hour < 17) {
    return {
      slot: 'Afternoon',
      dayName,
      title: `${dayName} Afternoon Drive`,
      subtitle: 'Focused grooves, upbeat pop & modern Bollywood momentum.',
      query: 'top upbeat pop pritam weeknd',
      gradient: ['#1f3a4d', '#242342', '#282538'],
    };
  }
  if (hour >= 17 && hour < 22) {
    return {
      slot: 'Evening',
      dayName,
      title: `${dayName} Twilight Session`,
      subtitle: 'Golden-hour R&B, soulful vocals & atmospheric synth textures.',
      query: 'evening chill arijit frank ocean',
      gradient: ['#44294a', '#232444', '#18323e'],
    };
  }
  return {
    slot: 'Late Night',
    dayName,
    title: `${dayName} Midnight Reverie`,
    subtitle: 'Deep ambient ballads, nocturnal R&B & quiet late-night staples.',
    query: 'late night chill hindi indie midnight',
    gradient: ['#251f47', '#161b30', '#1d323e'],
  };
}

interface ImportedSeedTrack {
  title: string;
  artist: string;
}

const SPOTIFY_PLAYLIST_URL_REGEX = /open\.spotify\.com\/(?:intl-[a-z]+\/)?playlist\/([a-zA-Z0-9]+)/;
const YOUTUBE_PLAYLIST_ID_REGEX = /[?&]list=([a-zA-Z0-9_-]+)/;

const SPOTIFY_EMBED_PROXIES: Array<(url: string) => string> = [
  (url) => url,
  (url) => `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
  (url) => `https://corsproxy.io/?url=${encodeURIComponent(url)}`,
];

function cleanImportedText(raw: string): string {
  return decodeHtml(raw || '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanVideoTitleToSeed(rawTitle: string, channel = ''): ImportedSeedTrack | null {
  const cleanedTitle = cleanImportedText(rawTitle)
    .replace(/\((?:official\s*(?:music\s*)?video|official\s*audio|lyric(?:s|al)?(?:\s*video)?|full\s*(?:song|video|audio)|4k|hd|8k)\)/gi, '')
    .replace(/\[(?:official\s*(?:music\s*)?video|official\s*audio|lyric(?:s|al)?(?:\s*video)?|full\s*(?:song|video|audio)|4k|hd|8k)\]/gi, '')
    .replace(/\s*\|\s*.*$/, '')
    .trim();
  if (!cleanedTitle || /^(private video|deleted video)$/i.test(cleanedTitle)) return null;

  const cleanChannel = cleanImportedText(channel).replace(/\s*-\s*Topic$/i, '').trim();
  const dashSplit = cleanedTitle.split(/\s+[-–—]\s+/);
  if (dashSplit.length >= 2 && !cleanChannel) {
    return { title: dashSplit[1].trim(), artist: dashSplit[0].trim() };
  }
  return {
    title: cleanedTitle,
    artist: cleanChannel && !/^(youtube|vevo)$/i.test(cleanChannel) ? cleanChannel : '',
  };
}

function parseSpotifyEmbedHtml(html: string): { name: string; seeds: ImportedSeedTrack[] } {
  let name = 'Spotify Playlist';
  const seeds: ImportedSeedTrack[] = [];

  const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
  if (titleMatch) {
    const cleaned = cleanImportedText(titleMatch[1].replace(/\s*\|\s*Spotify.*$/i, ''));
    if (cleaned) name = cleaned;
  }

  // Primary: structured __NEXT_DATA__ JSON inside Spotify embed HTML
  const nextMatch = html.match(/<script\s+id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
  if (nextMatch?.[1]) {
    try {
      const parsed = JSON.parse(nextMatch[1]);
      const entity = parsed?.props?.pageProps?.state?.data?.entity;
      if (entity?.name) {
        name = cleanImportedText(String(entity.name)) || name;
      }
      const list = entity?.trackList;
      if (Array.isArray(list)) {
        for (const item of list.slice(0, 30)) {
          const trackTitle = cleanImportedText(String(item?.title || ''));
          const trackArtist = cleanImportedText(String(item?.subtitle || ''));
          if (trackTitle) {
            seeds.push({ title: trackTitle, artist: trackArtist });
          }
        }
      }
    } catch {
      // Fall through to regex extraction below
    }
  }

  // Secondary regex fallback if __NEXT_DATA__ structure changes or fails JSON.parse
  if (seeds.length === 0) {
    const pairRegex = /"title"\s*:\s*"([^"\\]*(?:\\.[^"\\]*)*)"\s*,\s*"subtitle"\s*:\s*"([^"\\]*(?:\\.[^"\\]*)*)"/g;
    let m: RegExpExecArray | null;
    while ((m = pairRegex.exec(html)) !== null && seeds.length < 30) {
      try {
        const t = cleanImportedText(JSON.parse(`"${m[1]}"`));
        const a = cleanImportedText(JSON.parse(`"${m[2]}"`));
        if (t && t.toLowerCase() !== name.toLowerCase()) {
          seeds.push({ title: t, artist: a });
        }
      } catch {
        continue;
      }
    }
  }

  return { name, seeds };
}

export async function importPlaylistFromUrl(input: string): Promise<{
  name: string;
  tracks: Track[];
  sourceUrl?: string;
  totalParsed?: number;
}> {
  const trimmed = input.trim();
  if (!trimmed) return { name: 'Imported Playlist', tracks: [] };

  let playlistTitle = 'Imported Playlist';
  let sourceUrl: string | undefined;
  let seeds: ImportedSeedTrack[] = [];

  // Manual "Song - Artist" line-by-line input
  if (!/^https?:\/\//i.test(trimmed)) {
    const lines = trimmed
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 2)
      .slice(0, 25);
    seeds = lines.map((line) => {
      const parts = line.split(/\s+[-–—]\s+/);
      if (parts.length >= 2) {
        return { title: parts[0].trim(), artist: parts.slice(1).join(' - ').trim() };
      }
      return { title: line, artist: '' };
    });
    playlistTitle = 'Imported Mix';
  } else {
    // Clean URL: strip query params & hash for Spotify matching
    const baseWithoutQuery = trimmed.split('?')[0].split('#')[0];
    const spotifyMatch = baseWithoutQuery.match(SPOTIFY_PLAYLIST_URL_REGEX);
    const ytListMatch = trimmed.match(YOUTUBE_PLAYLIST_ID_REGEX);

    try {
      if (spotifyMatch?.[1]) {
        const playlistId = spotifyMatch[1];
        const embedUrl = `https://open.spotify.com/embed/playlist/${playlistId}`;
        sourceUrl = `https://open.spotify.com/playlist/${playlistId}`;

        // Step 1: Call Supabase Edge Function first (avoids public CORS proxy reliance)
        const sb = getSupabase();
        if (sb) {
          try {
            const { data, error } = await sb.functions.invoke('import-spotify-playlist', {
              body: { url: sourceUrl },
            });
            if (!error && data && typeof data === 'object') {
              const payload = data as {
                name?: string;
                title?: string;
                tracks?: Array<{ title?: string; name?: string; artist?: string; subtitle?: string }>;
              };
              const rawName = payload.name || payload.title;
              if (rawName) {
                playlistTitle = cleanImportedText(String(rawName)) || playlistTitle;
              }
              if (Array.isArray(payload.tracks)) {
                const extracted: ImportedSeedTrack[] = [];
                for (const item of payload.tracks.slice(0, 30)) {
                  const trackTitle = cleanImportedText(String(item?.title || item?.name || ''));
                  const trackArtist = cleanImportedText(
                    String(item?.artist || item?.subtitle || '')
                  );
                  if (trackTitle) {
                    extracted.push({ title: trackTitle, artist: trackArtist });
                  }
                }
                if (extracted.length > 0) {
                  seeds = extracted;
                }
              }
            } else if (error) {
              console.warn('[ImportSpotify] Edge function error:', error.message || error);
            }
          } catch (err) {
            console.warn('[ImportSpotify] Edge function request failed:', err);
          }
        }

        // Step 2: Only try embed endpoint fallback if Edge Function returned no tracks
        if (seeds.length === 0) {
          for (const wrapProxy of SPOTIFY_EMBED_PROXIES) {
            try {
              const targetUrl = wrapProxy(embedUrl);
              const res = await fetchWithTimeout(targetUrl, 6000);
              if (!res.ok) continue;
              const html = await res.text();
              if (!html || (!html.includes('__NEXT_DATA__') && !html.includes('"trackList"'))) continue;
              const parsed = parseSpotifyEmbedHtml(html);
              if (parsed.seeds.length > 0) {
                playlistTitle = parsed.name;
                seeds = parsed.seeds;
                break;
              }
            } catch {
              continue;
            }
          }
        }
      } else if (ytListMatch?.[1] && (trimmed.includes('youtube.com') || trimmed.includes('youtu.be'))) {
        const listId = ytListMatch[1];
        sourceUrl = `https://www.youtube.com/playlist?list=${listId}`;
        playlistTitle = 'YouTube Playlist';

        // Step 1: Zero-quota Piped / Invidious playlist API endpoints
        const endpoints = getActivePublicAudioEndpoints();
        for (const endpoint of endpoints) {
          try {
            const apiUrl =
              endpoint.type === 'piped'
                ? `${endpoint.base}/playlists/${encodeURIComponent(listId)}`
                : `${endpoint.base}/api/v1/playlists/${encodeURIComponent(listId)}`;
            const res = await fetchWithTimeout(apiUrl, 5500);
            recordPublicEndpointStatus(endpoint.base, res.status);
            if (!res.ok) continue;
            const data = await res.json();
            if (data?.name || data?.title) {
              playlistTitle = cleanImportedText(String(data.name || data.title)) || playlistTitle;
            }
            const items = (endpoint.type === 'piped' ? data?.relatedStreams : data?.videos) || [];
            if (Array.isArray(items)) {
              const extracted: ImportedSeedTrack[] = [];
              for (const item of items.slice(0, 30)) {
                const rawT = String(item?.title || '');
                const rawC = String(
                  endpoint.type === 'piped' ? item?.uploaderName || '' : item?.author || ''
                );
                const seed = cleanVideoTitleToSeed(rawT, rawC);
                if (seed) extracted.push(seed);
              }
              if (extracted.length > 0) {
                seeds = extracted;
                break;
              }
            }
          } catch {
            continue;
          }
        }

        // Step 2: Fallback to YouTube Data API playlistItems.list (1 unit) if quota permits
        if (seeds.length === 0 && YT_API_KEY && canUseYtDataApiSearch()) {
          const res = await fetchWithTimeout(
            `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&maxResults=25&playlistId=${encodeURIComponent(listId)}&key=${encodeURIComponent(YT_API_KEY)}`,
            5500
          );
          if (res.ok) {
            const data = await res.json();
            const extracted: ImportedSeedTrack[] = [];
            for (const it of data?.items || []) {
              const rawT = String(it?.snippet?.title || '');
              const rawC = String(it?.snippet?.videoOwnerChannelTitle || '');
              const seed = cleanVideoTitleToSeed(rawT, rawC);
              if (seed) extracted.push(seed);
            }
            seeds = extracted;
          }
        }
      }
    } catch {
      // graceful fallback below
    }
  }

  if (seeds.length === 0) {
    throw new Error(
      'Could not read tracks directly from that URL (it may be private, empty, or temporarily blocked). Try pasting one "Song - Artist" per line.'
    );
  }

  // Resolve each { title, artist } against Luma's JioSaavn-first search ranker in small parallel batches
  const toResolve = seeds.slice(0, 25);
  const resolved: Track[] = [];
  const BATCH_SIZE = 4;

  for (let i = 0; i < toResolve.length; i += BATCH_SIZE) {
    const batch = toResolve.slice(i, i + BATCH_SIZE);
    const batchResults = await Promise.all(
      batch.map(async (seed) => {
        const query = `${seed.title} ${seed.artist}`.trim();
        if (!query) return null;
        try {
          const r = await smartWaterfallSearch(query);
          if (r.tracks.length === 0) return null;
          const ranked = rankSearchTracks(r.tracks, query);
          return ranked.find((t) => t.source === 'jiosaavn') || ranked[0] || null;
        } catch {
          return null;
        }
      })
    );
    for (const track of batchResults) {
      if (track) resolved.push(track);
    }
  }

  return {
    name: playlistTitle,
    tracks: deduplicateTracks(resolved),
    sourceUrl,
    totalParsed: toResolve.length,
  };
}

/**
 * Searches ALL JioSaavn backup mirrors for Stage 2 offline re-matching,
 * enforcing a strict duration delta <= 5s when expectedDurationSec is known.
 */
export async function searchSaavnAllMirrorsForDownload(
  query: string,
  titleClean: string,
  artistClean: string,
  expectedDurationSec: number,
  quality: '96kbps' | '160kbps' | '320kbps' = '160kbps'
): Promise<{ track: Track; url: string } | null> {
  const ordered = getOrderedSaavnMirrors(0);
  for (const mirror of ordered) {
    try {
      const { tracks: rows } = await querySaavnMirror(mirror, query, 10, 5000);
      if (rows.length === 0) continue;
      const cleanRows = rows.filter((r) => isValidOriginalTrack(r, query));
      if (cleanRows.length === 0) continue;
      const best = fuzzyPickBestSaavnMatch(cleanRows, titleClean, artistClean, expectedDurationSec);
      if (!isValidOriginalTrack(best)) continue;
      if (
        expectedDurationSec > 0 &&
        best.duration > 0 &&
        Math.abs(best.duration - expectedDurationSec) > 5
      ) {
        continue;
      }
      const url = pickSaavnUrlForQuality(best.streamUrls, quality) || best.streamUrl;
      if (url && /^https?:\/\//i.test(url) && !isPreviewOrShortStream(url, best.duration)) {
        return { track: best, url };
      }
    } catch {
      continue;
    }
  }
  return null;
}

/**
 * Stage 4 helper: exposes active Piped / Invidious endpoints for diagnostic offline downloads.
 */
export function getPublicAudioStreamEndpoints(): Array<{ type: 'piped' | 'invidious'; base: string }> {
  return getActivePublicAudioEndpoints();
}

export async function resolvePublicAudioEndpointUrl(
  endpoint: { type: 'piped' | 'invidious'; base: string },
  videoId: string,
  expectedDurationSec = 0,
  timeoutMs = 6000
): Promise<{ url: string | null; status: string }> {
  const apiUrl =
    endpoint.type === 'piped'
      ? `${endpoint.base}/streams/${encodeURIComponent(videoId)}`
      : `${endpoint.base}/api/v1/videos/${encodeURIComponent(videoId)}`;
  try {
    const res = await fetchWithTimeout(apiUrl, timeoutMs);
    recordPublicEndpointStatus(endpoint.base, res.status);
    if (!res.ok) return { url: null, status: `HTTP ${res.status}` };
    const json = await res.json();
    const duration = Number(json?.duration ?? json?.lengthSeconds) || 0;
    if (expectedDurationSec > 0 && duration > 0 && Math.abs(duration - expectedDurationSec) > 5) {
      return { url: null, status: `duration mismatch (${duration}s vs ${expectedDurationSec}s)` };
    }
    const rawStreams = (endpoint.type === 'piped' ? json?.audioStreams : json?.adaptiveFormats) || [];
    if (!Array.isArray(rawStreams)) return { url: null, status: 'empty audioStreams' };
    const url = pickBestAudioUrl(rawStreams, false);
    if (!url || isPreviewOrShortStream(url, duration)) return { url: null, status: 'no valid audio URL' };
    return { url, status: 'ok' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isCors = err instanceof TypeError || /failed to fetch|networkerror|load failed/i.test(msg);
    const isTimeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    return { url: null, status: isTimeout ? 'timeout' : isCors ? 'CORS' : msg };
  }
}

/**
 * Stage 4 helper: rotates public Piped / Invidious endpoints for an adaptive audio stream URL.
 */
export async function getPublicAudioStreamUrl(
  videoId: string,
  expectedDurationSec = 0
): Promise<string | null> {
  return racePublicAudioEndpoints(videoId, false, undefined, expectedDurationSec);
}
