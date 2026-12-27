import { upgradeArtwork } from './constants';
import { buildJioSaavnProxyUrl } from './supabase';
import type { Track } from '../types/music';

const LEGACY_CACHE_KEY = 'luma_artist_img_cache_v1';
const ARTIST_CACHE_KEY = 'luma_artist_img_cache_v2';
const HIT_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days for verified working image URLs only
const FETCH_TIMEOUT_MS = 2000; // strict 2s AbortController timeout per request

const SAAVN_ARTIST_MIRRORS = ['jiosaavn-proxy'];

const MUSIC_HINT_REGEX =
  /\b(singer|composer|musician|rapper|songwriter|band|duo|producer|vocalist|playback|music|artist|dj|guitarist|pianist|lyricist|record)\b/i;

interface CachedArtistImage {
  url: string;
  expiresAt: number;
}

const memCache = new Map<string, CachedArtistImage>();
const inflight = new Map<string, Promise<string | null>>();
let storageLoaded = false;

export function normalizeArtistKey(name: string): string {
  return (name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\./g, '')
    .replace(/[\u2010-\u2015–—-]/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getArtistInitials(name: string): string {
  const words = (name || '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

function logFail(artistName: string, source: string, reason: unknown): void {
  const detail = reason instanceof Error ? reason.message : String(reason);
  if (detail === 'This operation was aborted' || detail === 'aborted') return;
  console.warn('[ArtistImg]', artistName, source, detail);
}

function ensureStorageLoaded(): void {
  if (storageLoaded) return;
  storageLoaded = true;
  try {
    // Purge legacy v1 cache that may contain stale null/monogram failure entries
    localStorage.removeItem(LEGACY_CACHE_KEY);
    const raw = localStorage.getItem(ARTIST_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, { url?: string | null; expiresAt?: number }>;
    const now = Date.now();
    let purged = false;
    for (const [key, entry] of Object.entries(parsed)) {
      if (
        entry &&
        typeof entry.url === 'string' &&
        isUsablePortraitUrl(entry.url) &&
        typeof entry.expiresAt === 'number' &&
        entry.expiresAt > now
      ) {
        memCache.set(key, { url: entry.url, expiresAt: entry.expiresAt });
      } else {
        purged = true;
      }
    }
    if (purged) saveToStorage();
  } catch {
    // ignore storage errors
  }
}

function saveToStorage(): void {
  try {
    const now = Date.now();
    const out: Record<string, CachedArtistImage> = {};
    const entries = Array.from(memCache.entries())
      .filter(([, v]) => Boolean(v.url) && v.expiresAt > now)
      .sort((a, b) => b[1].expiresAt - a[1].expiresAt)
      .slice(0, 200);
    for (const [k, v] of entries) {
      out[k] = v;
    }
    localStorage.setItem(ARTIST_CACHE_KEY, JSON.stringify(out));
  } catch {
    // ignore quota errors
  }
}

export function getCachedArtistImage(artistName: string): string | undefined {
  ensureStorageLoaded();
  const key = normalizeArtistKey(artistName);
  if (!key) return undefined;
  const hit = memCache.get(key);
  if (!hit || !hit.url || Date.now() >= hit.expiresAt) return undefined;
  return hit.url;
}

function setCachedArtistImage(artistName: string, url: string): void {
  if (!isUsablePortraitUrl(url)) return; // Never cache empty/invalid/failed lookups
  ensureStorageLoaded();
  const key = normalizeArtistKey(artistName);
  if (!key) return;
  memCache.set(key, {
    url,
    expiresAt: Date.now() + HIT_TTL_MS,
  });
  saveToStorage();
}

export function clearArtistImageCache(): void {
  memCache.clear();
  try {
    localStorage.removeItem(LEGACY_CACHE_KEY);
    localStorage.removeItem(ARTIST_CACHE_KEY);
  } catch {
    // ignore
  }
}

async function fetchWithTimeout(
  url: string,
  timeoutMs = FETCH_TIMEOUT_MS,
  externalSignal?: AbortSignal
): Promise<Response> {
  if (externalSignal?.aborted) throw new Error('aborted');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

async function fetchJsonSafe(
  url: string,
  timeoutMs = FETCH_TIMEOUT_MS,
  signal?: AbortSignal
): Promise<unknown> {
  const res = await fetchWithTimeout(url, timeoutMs, signal);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

function isStrictArtistMatch(candidate: string, targetKey: string): boolean {
  const cKey = normalizeArtistKey(candidate);
  if (!cKey || !targetKey) return false;
  if (cKey === targetKey) return true;
  return cKey.replace(/\s+/g, '') === targetKey.replace(/\s+/g, '');
}

function isUsablePortraitUrl(url: unknown): url is string {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  const low = trimmed.toLowerCase();
  if (
    low.includes('default-artist') ||
    low.includes('artist-default') ||
    low.includes('artist_default') ||
    low.includes('placeholder') ||
    low.includes('no-image') ||
    low.includes('silhouette') ||
    low.includes('/images/artist/0') ||
    low.includes('images.deezer.com/images/artist//')
  ) {
    return false;
  }
  return true;
}

function isSoloOrExactArtistCredit(credit: string, targetKey: string): boolean {
  if (!credit) return false;
  if (isStrictArtistMatch(credit, targetKey)) return true;
  const low = credit.toLowerCase();
  if (low.includes(',') || low.includes('feat') || low.includes('ft.') || low.includes('&') || low.includes(' x ')) {
    return false;
  }
  return isStrictArtistMatch(credit, targetKey);
}

/**
 * Extracts a fast, compact thumbnail URL (~150x150 for circular 80-120px avatars)
 * from any common JioSaavn response shape (`image`, `images`, string URL, or `{ quality, url|link }`).
 */
function extractSaavnImageUrl(item: Record<string, unknown>, preferCompact = true): string | null {
  const raw = item.image ?? item.images;
  if (typeof raw === 'string' && isUsablePortraitUrl(raw)) {
    return preferCompact ? raw.replace(/500x500/g, '150x150') : raw;
  }
  if (!Array.isArray(raw) || raw.length === 0) return null;

  const entries = raw
    .map((entry) => {
      if (typeof entry === 'string') return { quality: '', url: entry };
      if (entry && typeof entry === 'object') {
        const obj = entry as { quality?: unknown; url?: unknown; link?: unknown };
        return {
          quality: String(obj.quality || ''),
          url: String(obj.url || obj.link || ''),
        };
      }
      return { quality: '', url: '' };
    })
    .filter((e) => isUsablePortraitUrl(e.url));

  if (entries.length === 0) return null;

  const pick = preferCompact
    ? entries.find((e) => e.quality.includes('150')) ||
      entries.find((e) => e.quality.includes('500')) ||
      entries[entries.length - 1]
    : entries.find((e) => e.quality.includes('500')) ||
      entries.find((e) => e.quality.includes('150')) ||
      entries[entries.length - 1];

  return preferCompact ? pick.url.replace(/500x500/g, '150x150') : pick.url;
}

function extractSaavnRows(json: unknown): Array<Record<string, unknown>> {
  if (!json || typeof json !== 'object') return [];
  const obj = json as {
    data?: { results?: unknown; artists?: { results?: unknown } } | unknown[];
    results?: unknown;
  };
  if (Array.isArray(obj.data)) return obj.data as Array<Record<string, unknown>>;
  if (obj.data && typeof obj.data === 'object') {
    const dataObj = obj.data as { results?: unknown; artists?: { results?: unknown } };
    if (Array.isArray(dataObj.results)) return dataObj.results as Array<Record<string, unknown>>;
    if (dataObj.artists && Array.isArray(dataObj.artists.results)) {
      return dataObj.artists.results as Array<Record<string, unknown>>;
    }
  }
  if (Array.isArray(obj.results)) return obj.results as Array<Record<string, unknown>>;
  return [];
}

/**
 * Races all JioSaavn artist mirrors in parallel with a strict 2000ms AbortController timeout.
 */
async function raceJioSaavnArtistPortrait(
  artistName: string,
  targetKey: string,
  signal: AbortSignal
): Promise<string> {
  const cleanQuery = artistName.replace(/[\u2010-\u2015–—]/g, ' ').replace(/\s+/g, ' ').trim();

  const tryMirror = async (base: string): Promise<string> => {
    const rawUrl = buildJioSaavnProxyUrl('/search/artists', { query: cleanQuery, limit: 6 });
    if (!rawUrl) throw new Error(`${base} not configured`);
    const json = await fetchJsonSafe(rawUrl, FETCH_TIMEOUT_MS, signal);
    const rows = extractSaavnRows(json);
    if (rows.length === 0) throw new Error('empty results');
    const match = rows.find((row) =>
      isStrictArtistMatch(String(row.name || row.title || ''), targetKey)
    );
    if (!match) {
      throw new Error('no strict artist match');
    }
    const img = extractSaavnImageUrl(match, true);
    if (!img) throw new Error('no usable image field');
    return img;
  };

  return await Promise.any(SAAVN_ARTIST_MIRRORS.map((base) => tryMirror(base)));
}

function buildWikipediaTitleCandidates(artistName: string): string[] {
  const trimmed = artistName.trim();
  const candidates = new Set<string>();
  candidates.add(trimmed);

  // "A.R. Rahman" -> "A. R. Rahman" (standard Wikipedia title format)
  const spacedInitials = trimmed.replace(/([A-Za-z])\.(?=[A-Za-z])/g, '$1. ');
  if (spacedInitials !== trimmed) candidates.add(spacedInitials);

  const baseForSuffix = spacedInitials;
  candidates.add(`${baseForSuffix} (singer)`);
  candidates.add(`${baseForSuffix} (composer)`);
  candidates.add(`${baseForSuffix} (musician)`);
  return Array.from(candidates);
}

interface WikiSummary {
  type?: string;
  title?: string;
  description?: string;
  extract?: string;
  thumbnail?: { source?: string; width?: number; height?: number };
  originalimage?: { source?: string; width?: number; height?: number };
}

function isMusicWikiSummary(summary: WikiSummary): boolean {
  const blob = `${summary.description || ''} ${summary.extract || ''}`;
  return MUSIC_HINT_REGEX.test(blob);
}

/**
 * Prefers fast, compact 240px-300px Wikipedia thumbnails instead of multi-MB originalimage files.
 */
function pickWikiThumbnail(summary: WikiSummary): string | null {
  const thumb = summary.thumbnail?.source;
  if (isUsablePortraitUrl(thumb)) {
    // Keep small & crisp for 80-120px avatars (cap width at 250px if Wikimedia thumbnail path has size)
    return thumb.replace(/\/(\d+)px-/i, (_m, w) => {
      const px = parseInt(String(w), 10);
      return px > 300 ? '/250px-' : `/${px}px-`;
    });
  }
  const orig = summary.originalimage?.source;
  if (isUsablePortraitUrl(orig)) {
    return orig;
  }
  return null;
}

async function fetchWikiSummary(title: string, signal: AbortSignal): Promise<WikiSummary | null> {
  const slug = encodeURIComponent(title.replace(/\s+/g, '_'));
  const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${slug}`;
  const json = (await fetchJsonSafe(url, FETCH_TIMEOUT_MS, signal)) as WikiSummary;
  if (!json || json.type === 'disambiguation' || json.type === 'no-extract') return null;
  return json;
}

/**
 * Races direct Wikipedia REST v1 summary title candidates in parallel (strict 2000ms timeout).
 */
async function raceWikipediaArtistPortrait(artistName: string, signal: AbortSignal): Promise<string> {
  const candidates = buildWikipediaTitleCandidates(artistName);

  const tryTitle = async (title: string): Promise<string> => {
    const summary = await fetchWikiSummary(title, signal);
    if (!summary || !isMusicWikiSummary(summary)) throw new Error('not a music portrait');
    const img = pickWikiThumbnail(summary);
    if (!img) throw new Error('no thumbnail');
    return img;
  };

  try {
    return await Promise.any(candidates.map((t) => tryTitle(t)));
  } catch {
    if (signal.aborted) throw new Error('aborted');
    // Backup: MediaWiki CORS search (origin=*)
    const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
      `${artistName} singer OR musician OR composer`
    )}&srlimit=2&format=json&origin=*`;
    const json = (await fetchJsonSafe(searchUrl, FETCH_TIMEOUT_MS, signal)) as {
      query?: { search?: Array<{ title?: string }> };
    };
    const topTitles = (json?.query?.search || [])
      .map((s) => String(s.title || '').trim())
      .filter(Boolean);
    const targetTokens = normalizeArtistKey(artistName).split(' ').filter((t) => t.length > 1);

    return await Promise.any(
      topTitles.map(async (hitTitle) => {
        const summary = await fetchWikiSummary(hitTitle, signal);
        if (!summary || !isMusicWikiSummary(summary)) throw new Error('non-music');
        const titleKey = normalizeArtistKey(summary.title || hitTitle);
        if (targetTokens.length === 0 || !targetTokens.every((t) => titleKey.includes(t))) {
          throw new Error('title mismatch');
        }
        const img = pickWikiThumbnail(summary);
        if (!img) throw new Error('no thumb');
        return img;
      })
    );
  }
}

async function lookupSaavnSongArtwork(
  artistName: string,
  targetKey: string,
  signal: AbortSignal
): Promise<string> {
  const cleanQuery = artistName.replace(/[\u2010-\u2015–—]/g, ' ').replace(/\s+/g, ' ').trim();
  const tryMirror = async (base: string): Promise<string> => {
    const rawUrl = buildJioSaavnProxyUrl('/search/songs', { query: cleanQuery, limit: 6 });
    if (!rawUrl) throw new Error(`${base} not configured`);
    const json = await fetchJsonSafe(rawUrl, FETCH_TIMEOUT_MS, signal);
    const rows = extractSaavnRows(json);
    const match = rows.find((row) => {
      const artistsObj = row.artists as { primary?: Array<{ name?: string }> } | undefined;
      const primaryNames = (artistsObj?.primary || []).map((a) => String(a.name || '')).filter(Boolean);
      const joined = primaryNames.join(', ') || String(row.primaryArtists || '');
      const title = String(row.name || row.title || '');
      if (/\b(feat|ft)\.?\b/i.test(title)) return false;
      return (
        isSoloOrExactArtistCredit(joined, targetKey) ||
        primaryNames.some((n) => isStrictArtistMatch(n, targetKey)) ||
        (primaryNames.length >= 2 &&
          targetKey
            .split(' ')
            .filter((t) => t.length > 2)
            .every((t) => normalizeArtistKey(joined).includes(t)))
      );
    });
    if (!match) throw new Error('no matching solo/duo saavn track');
    const img = extractSaavnImageUrl(match, true);
    if (!img) throw new Error('no image');
    return img;
  };

  return await Promise.any(SAAVN_ARTIST_MIRRORS.map((base) => tryMirror(base)));
}

async function lookupItunesSoloArtwork(
  artistName: string,
  targetKey: string,
  signal: AbortSignal
): Promise<string> {
  const cleanQuery = artistName.replace(/[\u2010-\u2015–—]/g, ' ').replace(/\s+/g, ' ').trim();
  const songsUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(cleanQuery)}&entity=song&limit=10`;
  const songsData = (await fetchJsonSafe(songsUrl, FETCH_TIMEOUT_MS, signal)) as {
    results?: Array<{
      wrapperType?: string;
      artistName?: string;
      trackName?: string;
      artworkUrl100?: string;
    }>;
  };
  const songs = songsData?.results || [];
  const targetTokens = targetKey.split(' ').filter((t) => t.length > 2);

  const solo = songs.find((s) => {
    if (s.wrapperType !== 'track' || !isUsablePortraitUrl(s.artworkUrl100)) return false;
    if (/\b(feat|ft)\.?\b/i.test(String(s.trackName || ''))) return false;
    const credit = String(s.artistName || '');
    if (isSoloOrExactArtistCredit(credit, targetKey)) return true;
    const creditKey = normalizeArtistKey(credit);
    return (
      targetTokens.length >= 2 &&
      targetTokens.every((t) => creditKey.includes(t)) &&
      !credit.toLowerCase().includes('various artists')
    );
  });
  if (!solo?.artworkUrl100) throw new Error('no solo/exact track artwork match');
  // Compact 200x200 thumbnail for fast circular avatar painting
  return upgradeArtwork(solo.artworkUrl100, 200);
}

function findSoloFallbackTrackArtwork(targetKey: string, fallbackTracks: Track[]): string | null {
  const targetTokens = targetKey.split(' ').filter((t) => t.length > 2);
  for (const t of fallbackTracks) {
    if (!t.artwork || !isUsablePortraitUrl(t.artwork)) continue;
    if (/\b(feat|ft)\.?\b/i.test(t.title || '')) continue;
    if (isSoloOrExactArtistCredit(t.artist, targetKey)) return t.artwork;
    const creditKey = normalizeArtistKey(t.artist);
    if (targetTokens.length >= 2 && targetTokens.every((tok) => creditKey.includes(tok))) {
      return t.artwork;
    }
  }
  return null;
}

/**
 * Parallel Artist Portrait Resolver:
 * 1. Returns synchronously from localStorage/memory cache when available.
 * 2. Races Wikipedia REST API + JioSaavn Artist Search simultaneously via Promise.any()
 *    with strict 2000ms AbortController timeout — first valid compact thumbnail wins and cancels loser.
 * 3. Only if both miss, races solo/duo track cover fallbacks (local -> JioSaavn songs -> iTunes 200x200).
 * 4. Persists successful URLs to localStorage immediately as each resolves; never caches failures.
 */
export async function resolveArtistImage(
  artistName: string,
  fallbackTracks: Track[] = []
): Promise<string | null> {
  const targetKey = normalizeArtistKey(artistName);
  if (!targetKey) return null;

  const cached = getCachedArtistImage(artistName);
  if (cached) return cached;

  const existing = inflight.get(targetKey);
  if (existing) return existing;

  const promise = (async () => {
    // Primary race: Wikipedia REST v1 + JioSaavn Artist Search simultaneously (2000ms timeout)
    const primaryCtrl = new AbortController();
    try {
      const winner = await Promise.any([
        raceWikipediaArtistPortrait(artistName, primaryCtrl.signal),
        raceJioSaavnArtistPortrait(artistName, targetKey, primaryCtrl.signal),
      ]);
      primaryCtrl.abort(); // cancel losing request immediately
      setCachedArtistImage(artistName, winner);
      return winner;
    } catch (err) {
      primaryCtrl.abort();
      logFail(artistName, 'primary-race', err instanceof AggregateError ? 'wikipedia + jiosaavn missed' : err);
    }

    // Immediate local solo/duo track cover check before secondary network race
    const localSolo = findSoloFallbackTrackArtwork(targetKey, fallbackTracks);
    if (localSolo) {
      setCachedArtistImage(artistName, localSolo);
      return localSolo;
    }

    // Secondary race: JioSaavn song cover + iTunes 200x200 solo cover in parallel (2000ms timeout)
    const fallbackCtrl = new AbortController();
    try {
      const fallbackWinner = await Promise.any([
        lookupSaavnSongArtwork(artistName, targetKey, fallbackCtrl.signal),
        lookupItunesSoloArtwork(artistName, targetKey, fallbackCtrl.signal),
      ]);
      fallbackCtrl.abort();
      setCachedArtistImage(artistName, fallbackWinner);
      return fallbackWinner;
    } catch (err) {
      fallbackCtrl.abort();
      logFail(artistName, 'fallback-race', err instanceof AggregateError ? 'saavn-song + itunes missed' : err);
    }

    // Do NOT cache failures so subsequent reloads retry cleanly
    return null;
  })().finally(() => {
    inflight.delete(targetKey);
  });

  inflight.set(targetKey, promise);
  return promise;
}

export async function resolveArtistImagesBatch(
  artistNames: string[],
  fallbackTracks: Track[] = [],
  onResolved?: (key: string, url: string) => void
): Promise<Record<string, string | null>> {
  const unique = Array.from(new Set(artistNames.map((n) => n.trim()).filter(Boolean)));
  const map: Record<string, string | null> = {};
  await Promise.allSettled(
    unique.map(async (name) => {
      const key = normalizeArtistKey(name);
      const url = await resolveArtistImage(name, fallbackTracks);
      map[key] = url;
      if (url && onResolved) onResolved(key, url);
    })
  );
  return map;
}
