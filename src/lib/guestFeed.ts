import {
  fetchJioSaavnIndiaTopCharts,
  fetchOfficialArtistAlbums,
  fetchRecommendationsForSeed,
  fetchTracksByArtistStrict,
} from './waterfallSearch';
import {
  isValidOfficialAlbum,
  isValidOfficialTrack,
  isValidOriginalTrack,
  trackMatchesArtistStrictly,
  upgradeArtwork,
} from './constants';
import { getSupabase } from './supabase';
import { rotateTracksAvoidingRecent, seededShuffle } from './freshRotation';
import { classifyTrackVibe, formatVibeSubtitle } from './trackVibeClassifier';
import type { AlbumSummary, ArtistSummary, MixDetail, Track } from '../types/music';

interface GenreBucket {
  id: string;
  label: string;
  queries: string[];
}

const ITUNES_INDIA_RSS_URL = 'https://itunes.apple.com/in/rss/topsongs/limit=50/json';
const ITUNES_US_RSS_URL = 'https://itunes.apple.com/us/rss/topsongs/limit=50/json';
const DEEZER_GLOBAL_CHART_URL = 'https://api.deezer.com/chart/0/tracks?limit=50';
const KWORB_GLOBAL_URL = 'https://kworb.net/spotify/country/global_daily.html';
const KWORB_INDIA_URL = 'https://kworb.net/spotify/country/in_daily.html';
const TRENDING_CACHE_KEY = 'luma_india_trending_charts_v3';
const TRENDING_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

export interface TrendingChartPayload {
  tracks: Track[];
  fetchedAt: number;
  source: 'apple_rss' | 'jiosaavn_charts';
}

let memTrendingCache: TrendingChartPayload | null = null;

/** Dedicated multi-genre Preview / Discover pool (strictly separate & deduplicated from Trending). */
export const GUEST_GENRE_BUCKETS: GenreBucket[] = [
  {
    id: 'hindi',
    label: 'Hindi',
    queries: ['romantic hindi melodies', 'evergreen bollywood classics', 'soulful hindi indie songs'],
  },
  {
    id: 'english',
    label: 'English',
    queries: ['alternative english songs', 'midnight english chill', 'modern english acoustic'],
  },
  {
    id: 'indie_rock',
    label: 'Indie & Soft Rock',
    queries: ['indian indie acoustic songs', 'soft rock classics hits', 'dreamy indie rock'],
  },
  {
    id: 'pop',
    label: 'Pop',
    queries: ['synth pop essentials', 'dream pop songs', 'indie pop discoveries'],
  },
  {
    id: 'hiphop',
    label: 'Hip-Hop & DHH',
    queries: ['desi hip hop underground', 'lyrical hip hop classics', 'indian rap gems'],
  },
  {
    id: 'rnb',
    label: 'R&B',
    queries: ['smooth rnb soul songs', 'late night rnb vibes', 'contemporary rnb hits'],
  },
  {
    id: 'lofi',
    label: 'Lo-fi & Chill',
    queries: ['lofi chill beats', 'late night chill acoustic', 'ambient chill study songs'],
  },
  {
    id: 'punjabi',
    label: 'Punjabi',
    queries: ['punjabi acoustic chill', 'modern punjabi indie', 'classic punjabi vibe songs'],
  },
];

const GUEST_ARTIST_POOL: Array<{ name: string; genre: string }> = [
  { name: 'Arijit Singh', genre: 'Hindi' },
  { name: 'Pritam', genre: 'Hindi' },
  { name: 'Shreya Ghoshal', genre: 'Hindi' },
  { name: 'A.R. Rahman', genre: 'Hindi' },
  { name: 'Prateek Kuhad', genre: 'Indie / Soft Rock' },
  { name: 'Anuv Jain', genre: 'Indie / Soft Rock' },
  { name: 'The Local Train', genre: 'Indie / Soft Rock' },
  { name: 'Coldplay', genre: 'Indie / Soft Rock' },
  { name: 'The Weeknd', genre: 'Pop' },
  { name: 'Dua Lipa', genre: 'Pop' },
  { name: 'Billie Eilish', genre: 'English' },
  { name: 'Ed Sheeran', genre: 'English' },
  { name: 'Frank Ocean', genre: 'R&B' },
  { name: 'Daniel Caesar', genre: 'R&B' },
  { name: 'KRSNA', genre: 'Hip-Hop / DHH' },
  { name: 'Seedhe Maut', genre: 'Hip-Hop / DHH' },
  { name: 'Divine', genre: 'Hip-Hop / DHH' },
  { name: 'Kendrick Lamar', genre: 'Hip-Hop' },
  { name: 'Diljit Dosanjh', genre: 'Punjabi' },
  { name: 'AP Dhillon', genre: 'Punjabi' },
  { name: 'Karan Aujla', genre: 'Punjabi' },
  { name: 'Shubh', genre: 'Punjabi' },
  { name: 'Joji', genre: 'Lo-fi / Chill' },
  { name: 'Tame Impala', genre: 'Indie / Soft Rock' },
  { name: 'Ritviz', genre: 'Pop' },
  { name: 'Lana Del Rey', genre: 'Lo-fi / Chill' },
];

/** Mulberry32 PRNG seeded per session load so every fresh boot yields a unique shuffle. */
function createSessionRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let sessionSeed = (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;

export function reseedGuestFeed(): void {
  sessionSeed = (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
}

export function fisherYatesShuffle<T>(items: T[], seedOffset = 0): T[] {
  const rng = createSessionRng((sessionSeed + seedOffset) >>> 0);
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function getTrackSignature(track: Track): string {
  const title = (track.title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const artist = (track.artist || '').split(',')[0].toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return `${title}|${artist}`;
}

export function dedupeTracksExcluding(
  tracks: Track[],
  excludeTracks: Track[] = []
): Track[] {
  const usedIds = new Set<string>();
  const usedSigs = new Set<string>();
  for (const ex of excludeTracks) {
    if (ex.id) usedIds.add(ex.id);
    const sig = getTrackSignature(ex);
    if (sig !== '|') usedSigs.add(sig);
  }
  const out: Track[] = [];
  for (const t of tracks) {
    if (!t?.id) continue;
    const sig = getTrackSignature(t);
    if (usedIds.has(t.id) || (sig !== '|' && usedSigs.has(sig))) continue;
    usedIds.add(t.id);
    if (sig !== '|') usedSigs.add(sig);
    out.push(t);
  }
  return out;
}

/**
 * Round-robin interleave across genre/artist buckets so no two back-to-back tracks
 * share the same bucket and zero duplicates appear (also excluding any provided tracks).
 */
function interleaveBalancedBuckets(
  buckets: Array<{ id: string; tracks: Track[] }>,
  limit: number,
  seedOffset = 0,
  excludeTracks: Track[] = [],
  shuffle = true
): Track[] {
  const prepared = buckets.map((b, idx) => ({
    id: b.id,
    tracks: shuffle ? fisherYatesShuffle(b.tracks, seedOffset + (idx + 1) * 97) : b.tracks,
  }));
  const orderedBuckets = shuffle ? fisherYatesShuffle(prepared, seedOffset + 13) : prepared;

  const result: Track[] = [];
  const usedIds = new Set<string>();
  const usedSigs = new Set<string>();
  for (const ex of excludeTracks) {
    if (ex.id) usedIds.add(ex.id);
    const sig = getTrackSignature(ex);
    if (sig !== '|') usedSigs.add(sig);
  }
  const cursors = orderedBuckets.map(() => 0);

  let lastBucketId = '';
  while (result.length < limit) {
    let progressed = false;
    for (let b = 0; b < orderedBuckets.length && result.length < limit; b++) {
      const bucket = orderedBuckets[b];
      if (bucket.id === lastBucketId && orderedBuckets.length > 1) continue;
      while (cursors[b] < bucket.tracks.length) {
        const candidate = bucket.tracks[cursors[b]++];
        const sig = getTrackSignature(candidate);
        if (usedIds.has(candidate.id) || (sig !== '|' && usedSigs.has(sig))) continue;
        usedIds.add(candidate.id);
        if (sig !== '|') usedSigs.add(sig);
        result.push(candidate);
        lastBucketId = bucket.id;
        progressed = true;
        break;
      }
    }
    if (!progressed) break;
  }

  return result;
}

export function getShuffledGuestArtists(limit = 12, seedOffset = 0): ArtistSummary[] {
  const byGenre = new Map<string, Array<{ name: string; genre: string }>>();
  for (const artist of GUEST_ARTIST_POOL) {
    const arr = byGenre.get(artist.genre) || [];
    arr.push(artist);
    byGenre.set(artist.genre, arr);
  }
  const groups = fisherYatesShuffle(Array.from(byGenre.values()), seedOffset + 7).map((g, i) =>
    fisherYatesShuffle(g, seedOffset + 31 * (i + 1))
  );

  const out: ArtistSummary[] = [];
  let round = 0;
  while (out.length < limit && round < 8) {
    let added = false;
    for (const group of groups) {
      if (round < group.length && out.length < limit) {
        const a = group[round];
        out.push({
          id: `popular_${a.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
          name: a.name,
          artwork: '',
          genre: a.genre,
        });
        added = true;
      }
    }
    if (!added) break;
    round += 1;
  }
  return out;
}

interface LegacyItunesEntry {
  id?: { attributes?: { 'im:id'?: string } };
  'im:name'?: { label?: string };
  'im:artist'?: { label?: string };
  'im:image'?: Array<{ label?: string; attributes?: { height?: string } }>;
  'im:collection'?: { 'im:name'?: { label?: string } };
  'im:releaseDate'?: { label?: string };
  category?: { attributes?: { label?: string } };
}

interface DeezerChartTrack {
  id?: number | string;
  title?: string;
  title_short?: string;
  duration?: number;
  artist?: { name?: string };
  album?: { title?: string; cover_big?: string; cover_xl?: string; cover_medium?: string };
}

function readTrendingCache(): TrendingChartPayload | null {
  if (memTrendingCache && memTrendingCache.tracks.length > 0) return memTrendingCache;
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(TRENDING_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TrendingChartPayload;
    if (
      parsed &&
      Array.isArray(parsed.tracks) &&
      parsed.tracks.length > 0 &&
      typeof parsed.fetchedAt === 'number'
    ) {
      memTrendingCache = parsed;
      return parsed;
    }
  } catch {
    // ignore corrupt storage
  }
  return null;
}

function writeTrendingCache(payload: TrendingChartPayload): void {
  memTrendingCache = payload;
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(TRENDING_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // ignore quota errors
  }
}

export function getCachedTrendingCharts(): TrendingChartPayload | null {
  return readTrendingCache();
}

function pickLargestItunesImage(images?: LegacyItunesEntry['im:image']): string {
  if (!Array.isArray(images) || images.length === 0) return '';
  let bestUrl = '';
  let bestHeight = -1;
  for (const img of images) {
    const url = (img?.label || '').trim();
    if (!url) continue;
    const h = Number(img?.attributes?.height) || 0;
    if (h >= bestHeight) {
      bestHeight = h;
      bestUrl = url;
    }
  }
  return upgradeArtwork(bestUrl, 500);
}

function normalizeLegacyItunesEntries(
  json: Record<string, unknown>,
  limit: number,
  region: 'in' | 'gl' = 'in'
): Track[] {
  const feed = json?.feed as { entry?: LegacyItunesEntry | LegacyItunesEntry[] } | undefined;
  const rows = Array.isArray(feed?.entry)
    ? feed.entry
    : feed?.entry
      ? [feed.entry]
      : [];
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const entry of rows) {
    const title = (entry?.['im:name']?.label || '').trim();
    const artist = (entry?.['im:artist']?.label || '').trim();
    if (!title || !artist) continue;
    const defaultAlbum = region === 'gl' ? 'Global Top 50' : 'India Top 50';
    const album = (entry?.['im:collection']?.['im:name']?.label || defaultAlbum).trim();
    if (!isValidOriginalTrack({ title, artist, album })) continue;
    const sig = `${title.toLowerCase()}|${artist.toLowerCase()}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    const rank = out.length + 1;
    const rawId = String(entry?.id?.attributes?.['im:id'] || `${rank}_${title}`).replace(
      /[^a-zA-Z0-9_-]/g,
      ''
    );
    out.push({
      id: `itunes_${region}_${rawId}`,
      title,
      artist,
      album,
      artwork: pickLargestItunesImage(entry?.['im:image']),
      duration: 0,
      year: entry?.['im:releaseDate']?.label
        ? String(entry['im:releaseDate'].label).slice(0, 4)
        : undefined,
      genre: (entry?.category?.attributes?.label || '').trim() || (region === 'gl' ? 'Global Hits' : 'India Hits'),
      language: region === 'gl' ? undefined : 'Hindi',
      source: 'unresolved', // Lazy audio resolution on click (JioSaavn -> YouTube fallback)
      rank,
    });
    if (out.length >= limit) break;
  }
  return out;
}

function normalizeDeezerChartEntries(json: Record<string, unknown>, limit: number): Track[] {
  const rows = Array.isArray(json?.data) ? (json.data as DeezerChartTrack[]) : [];
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const item of rows) {
    const title = (item?.title || item?.title_short || '').trim();
    const artist = (item?.artist?.name || '').trim();
    if (!title || !artist) continue;
    const album = (item?.album?.title || 'Global Top 50').trim();
    if (!isValidOriginalTrack({ title, artist, album })) continue;
    const sig = `${title.toLowerCase()}|${artist.toLowerCase()}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    const rank = out.length + 1;
    const rawId = String(item?.id || `${rank}_${title}`).replace(/[^a-zA-Z0-9_-]/g, '');
    const artwork =
      item?.album?.cover_big ||
      item?.album?.cover_xl ||
      item?.album?.cover_medium ||
      '';
    out.push({
      id: `deezer_gl_${rawId}`,
      title,
      artist,
      album,
      artwork,
      duration: typeof item?.duration === 'number' && item.duration > 0 ? item.duration : 0,
      genre: 'Global Hits',
      source: 'unresolved', // Lazy audio resolution on click (JioSaavn -> YouTube fallback)
      rank,
    });
    if (out.length >= limit) break;
  }
  return out;
}

const CHART_DEVOTIONAL_BLOCK_REGEX =
  /\b(bhajan|aarti|arti|chalisa|mantra|stotram|kirtan|bhakti|devotional|shabad|gurbani|hanuman\s*chalisa)\b/i;

function isDevotionalChartTrack(track: Partial<Track>): boolean {
  const hay = `${track.title || ''} ${track.artist || ''} ${track.album || ''}`;
  return CHART_DEVOTIONAL_BLOCK_REGEX.test(hay) || classifyTrackVibe(track).isDevotional;
}

function logChartsTop3(
  source: 'kworb_edge_fn' | 'kworb_proxy' | 'fallback',
  region: 'in' | 'global',
  tracks: Track[]
): void {
  const top3 = tracks
    .slice(0, 3)
    .map((t) => t.title)
    .join(', ');
  console.info(`[ChartsDebug] source=${source} | region=${region} | top3=${top3 || 'none'}`);
}

function decodeHtmlText(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCharCode(n) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const n = parseInt(hex, 16);
      return Number.isFinite(n) ? String.fromCharCode(n) : '';
    });
}

function stripHtmlTags(html: string): string {
  return decodeHtmlText(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function parseKworbDailyHtmlClient(html: string, limit = 50): SpotifyKworbRow[] {
  const tbodyMatch = html.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i);
  const section = tbodyMatch ? tbodyMatch[1] : html;
  const rowMatches = section.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];
  const out: SpotifyKworbRow[] = [];

  for (const rowHtml of rowMatches) {
    if (out.length >= limit) break;
    const tds = rowHtml.match(/<td[^>]*>[\s\S]*?<\/td>/gi) || [];
    if (tds.length < 4) continue;

    const rawRank = stripHtmlTags(tds[0] || '').replace(/[^\d]/g, '');
    const rank = Number(rawRank) || out.length + 1;
    const mpCell = tds.find((td) => /class=["'][^"']*mp\b/i.test(td)) || tds[2] || tds[1];

    const artistLinks = Array.from(
      mpCell.matchAll(/<a[^>]*href=["'][^"']*\/artist\/[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi)
    )
      .map((m) => stripHtmlTags(m[1]))
      .filter(Boolean);
    const trackLinkMatch = mpCell.match(
      /<a[^>]*href=["'][^"']*\/track\/[^"']*["'][^>]*>([\s\S]*?)<\/a>/i
    );

    let artist = '';
    let title = '';
    if (artistLinks.length > 0 && trackLinkMatch) {
      artist = artistLinks.join(', ');
      title = stripHtmlTags(trackLinkMatch[1]);
    } else {
      const fullText = stripHtmlTags(mpCell);
      const splitIdx = fullText.indexOf(' - ');
      if (splitIdx > 0) {
        artist = fullText.slice(0, splitIdx).trim();
        title = fullText.slice(splitIdx + 3).trim();
      } else {
        const links = Array.from(mpCell.matchAll(/<a[^>]*>([\s\S]*?)<\/a>/gi)).map((m) =>
          stripHtmlTags(m[1])
        );
        if (links.length >= 2) {
          artist = links.slice(0, -1).join(', ');
          title = links[links.length - 1];
        } else {
          continue;
        }
      }
    }

    if (!title || !artist) continue;
    let streams = '';
    for (let i = 3; i < tds.length; i++) {
      const cellText = stripHtmlTags(tds[i]);
      if (/^\d{1,3}(?:,\d{3})+$/.test(cellText) || /^\d{5,}$/.test(cellText)) {
        streams = cellText;
        break;
      }
    }
    out.push({ rank, title, artist, streams });
  }
  return out.map((r, i) => ({ ...r, rank: i + 1 }));
}

async function fetchKworbHtmlViaProxy(
  url: string,
  region: 'in' | 'gl',
  limit = 50
): Promise<Track[]> {
  const debugRegion: 'global' | 'in' = region === 'gl' ? 'global' : 'in';
  const encoded = encodeURIComponent(url);
  const candidates: Array<{ endpoint: string; source: string; unwrapGet?: boolean }> = [
    { endpoint: `https://api.allorigins.win/raw?url=${encoded}`, source: 'proxy_allorigins_kworb' },
    { endpoint: `https://corsproxy.io/?${encoded}`, source: 'proxy_corsproxy_kworb' },
    { endpoint: `https://api.allorigins.win/get?url=${encoded}`, source: 'proxy_allorigins_get_kworb', unwrapGet: true },
  ];

  for (const cand of candidates) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7500);
    try {
      const res = await fetch(cand.endpoint, { signal: controller.signal });
      if (!res.ok) {
        logChartsDebug(debugRegion, cand.source, res.status, `HTTP ${res.status}`);
        continue;
      }
      let html = '';
      if (cand.unwrapGet) {
        const raw = (await res.json()) as { contents?: string };
        html = typeof raw?.contents === 'string' ? raw.contents : '';
      } else {
        html = await res.text();
      }
      if (!html) {
        logChartsDebug(debugRegion, cand.source, res.status, 'Empty HTML response');
        continue;
      }
      const rows = parseKworbDailyHtmlClient(html, limit);
      if (rows.length > 0) {
        const normalized = normalizeKworbSpotifyRows(rows, region, limit);
        logChartsTop3('kworb_proxy', debugRegion === 'global' ? 'global' : 'in', normalized);
        return normalized;
      }
      logChartsDebug(debugRegion, cand.source, res.status, 'Parsed 0 rows from Kworb HTML');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logChartsDebug(debugRegion, cand.source, 0, msg);
    } finally {
      clearTimeout(timer);
    }
  }
  return [];
}

/**
 * Fetches live India Top Songs chart:
 * 1. Primary: Daily Spotify Top 50 India via Kworb (`fetch-spotify-charts` Edge Function -> CORS proxy fallback)
 * 2. Fallback: Legacy iTunes India RSS JSON / JioSaavn India Top Charts (devotional/bhajan tracks strictly filtered out!)
 * Cached for 6 hours with `fetchedAt` timestamp unless `force: true`.
 */
export async function fetchLiveIndiaTrending(options: {
  limit?: number;
  force?: boolean;
} = {}): Promise<TrendingChartPayload> {
  const limit = options.limit ?? 25;
  const cached = readTrendingCache();
  if (!options.force && cached && Date.now() - cached.fetchedAt < TRENDING_CACHE_TTL_MS) {
    return {
      ...cached,
      tracks: cached.tracks.slice(0, limit),
    };
  }

  // 1a. Primary: Supabase Edge Function `fetch-spotify-charts` (Kworb India Daily)
  const sb = getSupabase();
  if (sb) {
    try {
      const { data, error } = await sb.functions.invoke('fetch-spotify-charts', {
        body: { force: Boolean(options.force) },
      });
      if (!error && data && typeof data === 'object') {
        const payload = data as { india?: SpotifyKworbRow[] };
        if (Array.isArray(payload.india) && payload.india.length > 0) {
          let kworbTracks = normalizeKworbSpotifyRows(payload.india, 'in', limit);
          kworbTracks = await enrichTopChartArtworks(kworbTracks, 3);
          const result: TrendingChartPayload = {
            tracks: kworbTracks,
            fetchedAt: Date.now(),
            source: 'apple_rss',
          };
          writeTrendingCache(result);
          logChartsTop3('kworb_edge_fn', 'in', kworbTracks);
          return result;
        }
      }
    } catch {
      // fall through to proxy Kworb fetch
    }
  }

  // 1b. Proxy Kworb India Daily fallback (ensures real Spotify rankings even if edge fn not deployed)
  const kworbProxyTracks = await fetchKworbHtmlViaProxy(KWORB_INDIA_URL, 'in', limit);
  if (kworbProxyTracks.length > 0) {
    const enriched = await enrichTopChartArtworks(kworbProxyTracks, 3);
    const result: TrendingChartPayload = {
      tracks: enriched,
      fetchedAt: Date.now(),
      source: 'apple_rss',
    };
    writeTrendingCache(result);
    return result;
  }

  // 2. Fallback: Legacy iTunes India RSS JSON (STRICTLY strip devotional/bhajan/chalisa/aarti tracks)
  const rssTracks = (await fetchLegacyItunesWithFallback(ITUNES_INDIA_RSS_URL, Math.max(limit + 20, 50), 'in'))
    .filter((t) => !isDevotionalChartTrack(t))
    .slice(0, limit)
    .map((t, idx) => ({ ...t, rank: idx + 1 }));
  if (rssTracks.length > 0) {
    const payload: TrendingChartPayload = {
      tracks: rssTracks,
      fetchedAt: Date.now(),
      source: 'apple_rss',
    };
    writeTrendingCache(payload);
    logChartsTop3('fallback', 'in', rssTracks);
    return payload;
  }

  // 3. Fallback: JioSaavn live India Top Charts playlists (STRICTLY strip devotional tracks)
  try {
    const jioTracks = (await fetchJioSaavnIndiaTopCharts(Math.max(limit + 15, 40)))
      .filter((t) => isValidOriginalTrack(t) && !isDevotionalChartTrack(t))
      .slice(0, limit)
      .map((t, idx) => ({ ...t, rank: idx + 1 }));
    if (jioTracks.length > 0) {
      const payload: TrendingChartPayload = {
        tracks: jioTracks,
        fetchedAt: Date.now(),
        source: 'jiosaavn_charts',
      };
      writeTrendingCache(payload);
      logChartsTop3('fallback', 'in', jioTracks);
      return payload;
    }
  } catch (err) {
    console.warn('[Trending] JioSaavn charts fallback failed:', err instanceof Error ? err.message : err);
  }

  // Return stale cache if all live sources failed temporarily
  if (cached) {
    return { ...cached, tracks: cached.tracks.slice(0, limit) };
  }
  return { tracks: [], fetchedAt: 0, source: 'apple_rss' };
}

export async function fetchPureTrendingCharts(limit = 25, force = false): Promise<Track[]> {
  const payload = await fetchLiveIndiaTrending({ limit, force });
  return payload.tracks;
}

/**
 * Dedicated shuffled, balanced multi-genre Preview / Discover shelves.
 * Strictly excludes every track already displayed in Trending and deduplicates across shelves.
 */
export async function fetchRandomizedGuestDiscover(
  excludeTracks: Track[] = []
): Promise<Array<{ id: string; title: string; subtitle: string; tracks: Track[] }>> {
  const shuffled = fisherYatesShuffle(GUEST_GENRE_BUCKETS, 505);
  const groups = [
    {
      id: 'guest_mix_1',
      title: 'Fresh Multi-Genre Mix',
      buckets: shuffled.slice(0, 3),
    },
    {
      id: 'guest_mix_2',
      title: shuffled.slice(3, 6).map((b) => b.label).join(' · ') || 'Late Night Discoveries',
      buckets: shuffled.slice(3, 6),
    },
    {
      id: 'guest_mix_3',
      title: shuffled.slice(6).map((b) => b.label).join(' · ') || 'Global Rotation',
      buckets: shuffled.slice(6),
    },
  ].filter((g) => g.buckets.length > 0);

  const settled = await Promise.allSettled(
    shuffled.map((b, idx) =>
      fetchRecommendationsForSeed(fisherYatesShuffle(b.queries, 700 + idx * 19)[0], 10, {
        officialOnly: true,
      })
    )
  );

  const bucketTracks = new Map<string, Track[]>();
  settled.forEach((res, idx) => {
    if (res.status === 'fulfilled' && res.value.length > 0) {
      const clean = res.value.filter(
        (t) => isValidOfficialTrack(t) && t.source !== 'youtube' && !t.id.startsWith('yt_')
      );
      if (clean.length > 0) bucketTracks.set(shuffled[idx].id, clean);
    }
  });

  const alreadyUsed: Track[] = [...excludeTracks];
  return groups
    .map((g, gi) => {
      const subBuckets = g.buckets
        .map((b) => ({ id: b.id, tracks: bucketTracks.get(b.id) || [] }))
        .filter((b) => b.tracks.length > 0);
      const tracks = interleaveBalancedBuckets(subBuckets, 10, 900 + gi * 41, alreadyUsed, true);
      alreadyUsed.push(...tracks);
      const vibeHint = formatVibeSubtitle(tracks);
      return {
        id: g.id,
        title: g.title,
        subtitle: vibeHint
          ? `${vibeHint} · ${g.buckets.map((b) => b.label).join(', ')}`
          : `Balanced mix of ${g.buckets.map((b) => b.label).join(', ')}.`,
        tracks,
      };
    })
    .filter((s) => s.tracks.length > 0);
}

export interface DailyMixShelf {
  id: string;
  title: string;
  subtitle: string;
  tracks: Track[];
}

export interface ArtistSeededFeed {
  artistKey: string;
  tracks: Track[];
  dailyMixes: DailyMixShelf[];
  updatedAt: number;
}

export function buildArtistSeedKey(artists: ArtistSummary[]): string {
  return artists
    .map((a) => a.name.trim().toLowerCase())
    .filter(Boolean)
    .sort()
    .join('|');
}

/**
 * Fetches top tracks for EACH selected artist in parallel (via JioSaavn + Piped/Invidious fallback)
 * so new users immediately get an artist-first Home feed (Recommended for You, Daily Mixes, Daylist)
 * with zero random generic fallback tracks.
 */
const inFlightArtistSeeded = new Map<string, Promise<ArtistSeededFeed>>();

export async function fetchArtistSeededTracks(
  artists: ArtistSummary[],
  perArtist = 10,
  options?: {
    refreshSeed?: string;
    recentlyShownIds?: Iterable<string>;
  }
): Promise<ArtistSeededFeed> {
  const uniqueArtists = artists.filter((a) => a?.name?.trim()).slice(0, 8);
  const artistKey = buildArtistSeedKey(uniqueArtists);
  if (uniqueArtists.length === 0) {
    return { artistKey, tracks: [], dailyMixes: [], updatedAt: Date.now() };
  }

  const seed = options?.refreshSeed || '';
  const dedupeKey = `${artistKey}::${perArtist}::${seed}`;
  const existingPromise = inFlightArtistSeeded.get(dedupeKey);
  if (existingPromise) return existingPromise;

  const task = (async (): Promise<ArtistSeededFeed> => {
    const recentIds = options?.recentlyShownIds ? new Set(options.recentlyShownIds) : new Set<string>();
    const orderedArtists = seed ? seededShuffle(uniqueArtists, seed, 'artist_order') : uniqueArtists;

  const settled = await Promise.allSettled(
    orderedArtists.map((a) => fetchTracksByArtistStrict(a.name, Math.max(perArtist, 12), a.id))
  );

  const buckets: Array<{ id: string; artist: ArtistSummary; tracks: Track[] }> = [];
  settled.forEach((res, idx) => {
    if (res.status === 'fulfilled' && res.value.length > 0) {
      const targetName = orderedArtists[idx].name;
      // Strictly keep clean official non-YouTube tracks actually credited to this artist
      const strictTracks = res.value.filter(
        (t) =>
          t.source !== 'youtube' &&
          !t.id.startsWith('yt_') &&
          isValidOfficialTrack(t) &&
          trackMatchesArtistStrictly(t.artist, targetName)
      );
      if (strictTracks.length === 0) return;
      const rotated = seed
        ? rotateTracksAvoidingRecent(strictTracks, recentIds, seed, `artist_${targetName}`)
        : strictTracks;
      buckets.push({
        id: `artist_${idx}`,
        artist: orderedArtists[idx],
        tracks: rotated,
      });
    }
  });

  const interleaved = interleaveBalancedBuckets(
    buckets.map((b) => ({ id: b.id, tracks: b.tracks })),
    Math.max(18, uniqueArtists.length * 4),
    42,
    [],
    false
  );

  const dailyMixes: DailyMixShelf[] = buckets.slice(0, 4).map((b, idx) => {
    const primary = dedupeTracksExcluding(b.tracks);
    const seenIds = new Set(primary.map((t) => t.id));
    const mixTracks = [...primary];
    if (mixTracks.length < 15) {
      for (const candidate of interleaved) {
        if (mixTracks.length >= 20) break;
        if (!seenIds.has(candidate.id)) {
          seenIds.add(candidate.id);
          mixTracks.push(candidate);
        }
      }
    }
    const finalMix = mixTracks.slice(0, 20);
    const vibeHint = formatVibeSubtitle(finalMix);
    return {
      id: `daily_mix_${idx + 1}`,
      title: `Daily Mix ${idx + 1}`,
      subtitle: vibeHint ? `${b.artist.name} · ${vibeHint}` : `${b.artist.name} & similar sounds`,
      tracks: finalMix,
    };
  });

  return {
    artistKey,
    tracks: interleaved.slice(0, 20),
    dailyMixes,
    updatedAt: Date.now(),
  };
  })();

  inFlightArtistSeeded.set(dedupeKey, task);
  try {
    return await task;
  } finally {
    inFlightArtistSeeded.delete(dedupeKey);
  }
}

const FEATURED_CHARTS_CACHE_KEY = 'luma_featured_charts_v5';
const POPULAR_ALBUMS_CACHE_KEY = 'luma_popular_albums_v2';

interface SpotifyKworbRow {
  rank?: number;
  title?: string;
  artist?: string;
  streams?: string;
}

interface EdgeChartItem {
  id?: string;
  title?: string;
  artistName?: string;
  artworkUrl100?: string;
  collectionName?: string;
  releaseDate?: string;
  genre?: string;
  duration?: number;
  rank?: number;
}

export interface FeaturedChartsResult {
  charts: MixDetail[];
  globalError: string | null;
  indiaError: string | null;
  source: 'edge' | 'direct' | 'proxy' | 'mixed' | 'none';
  globalSource?: string | null;
  indiaSource?: string | null;
  fetchedAt: number;
}

function formatStreamsLabel(streams?: string): string {
  const digits = Number(String(streams || '').replace(/[^\d]/g, ''));
  if (!Number.isFinite(digits) || digits <= 0) return '';
  if (digits >= 1_000_000) return `${(digits / 1_000_000).toFixed(1)}M daily streams`;
  if (digits >= 1_000) return `${Math.round(digits / 1_000)}K daily streams`;
  return `${digits} daily streams`;
}

function normalizeKworbSpotifyRows(
  rows: SpotifyKworbRow[],
  region: 'in' | 'gl',
  limit = 50
): Track[] {
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const row of rows) {
    const title = (row?.title || '').trim();
    const artist = (row?.artist || '').trim();
    if (!title || !artist) continue;
    if (!isValidOriginalTrack({ title, artist, album: '' })) continue;
    const sig = `${title.toLowerCase()}|${artist.toLowerCase()}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    const rank = typeof row.rank === 'number' && row.rank > 0 ? row.rank : out.length + 1;
    const slug = `${title}_${artist}`.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 48);
    const streamLabel = formatStreamsLabel(row.streams);
    out.push({
      id: `sp_${region}_${rank}_${slug}`,
      title,
      artist,
      album: streamLabel || (region === 'gl' ? 'Spotify Top 50 Global' : 'Spotify Top 50 India'),
      artwork: '',
      duration: 0,
      genre: region === 'gl' ? 'Global Hits' : 'India Hits',
      language: region === 'gl' ? undefined : 'Hindi',
      source: 'unresolved', // Lazy audio resolution on click (JioSaavn -> YouTube fallback)
      rank,
    });
    if (out.length >= limit) break;
  }
  return out.map((t, idx) => ({ ...t, rank: idx + 1 }));
}

async function fetchCoverArtQuick(title: string, artist: string): Promise<string> {
  const q = `${title} ${artist.split(',')[0] || artist}`.trim();
  const { json } = await fetchChartJsonWithStatus(
    `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=song&limit=1`,
    2500
  );
  const results = Array.isArray(json?.results) ? (json.results as Array<{ artworkUrl100?: string }>) : [];
  const raw = results[0]?.artworkUrl100 || '';
  return raw ? upgradeArtwork(raw, 500) : '';
}

async function enrichTopChartArtworks(tracks: Track[], count = 3): Promise<Track[]> {
  const targets = tracks.slice(0, count);
  if (targets.length === 0) return tracks;
  const settled = await Promise.allSettled(
    targets.map((t) => (t.artwork ? Promise.resolve(t.artwork) : fetchCoverArtQuick(t.title, t.artist)))
  );
  const copy = [...tracks];
  settled.forEach((res, idx) => {
    if (res.status === 'fulfilled' && res.value) {
      copy[idx] = { ...copy[idx], artwork: res.value };
    }
  });
  return copy;
}

function normalizeEdgeChartItems(rows: EdgeChartItem[], region: 'in' | 'gl', limit: number): Track[] {
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const item of rows) {
    const title = (item.title || '').trim();
    const artist = (item.artistName || '').trim();
    if (!title || !artist) continue;
    const defaultAlbum = region === 'gl' ? 'Global Top 50' : 'India Top 50';
    const album = (item.collectionName || defaultAlbum).trim();
    if (!isValidOriginalTrack({ title, artist, album })) continue;
    const sig = `${title.toLowerCase()}|${artist.toLowerCase()}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    const rank = typeof item.rank === 'number' && item.rank > 0 ? item.rank : out.length + 1;
    const rawId = String(item.id || `${rank}_${title}`).replace(/[^a-zA-Z0-9_-]/g, '');
    const artwork = item.artworkUrl100 ? upgradeArtwork(item.artworkUrl100, 500) : '';
    out.push({
      id: `chart_${region}_${rawId}`,
      title,
      artist,
      album,
      artwork,
      duration: typeof item.duration === 'number' && item.duration > 0 ? item.duration : 0,
      year: item.releaseDate ? item.releaseDate.slice(0, 4) : undefined,
      genre: item.genre || (region === 'gl' ? 'Global Hits' : 'India Hits'),
      language: region === 'gl' ? undefined : 'Hindi',
      source: 'unresolved', // Resolved lazily on click (JioSaavn -> YouTube fallback)
      rank,
    });
    if (out.length >= limit) break;
  }
  return out.map((t, idx) => ({ ...t, rank: idx + 1 }));
}

function logChartsDebug(
  region: 'global' | 'in',
  source: string,
  status: number | string,
  error: string
): void {
  console.warn(
    `[ChartsDebug] region=${region} | source=${source} | status=${status} | error=${error}`
  );
}

async function fetchChartJsonWithStatus(
  url: string,
  timeoutMs = 6500,
  unwrapAllOriginsGet = false
): Promise<{ json: Record<string, unknown> | null; status: number | string; error: string | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      return { json: null, status: res.status, error: `HTTP ${res.status}` };
    }
    const raw = (await res.json()) as Record<string, unknown>;
    if (unwrapAllOriginsGet) {
      const contents = typeof raw?.contents === 'string' ? raw.contents : '';
      if (!contents) {
        return { json: null, status: res.status, error: 'Empty proxy contents' };
      }
      return { json: JSON.parse(contents) as Record<string, unknown>, status: res.status, error: null };
    }
    return { json: raw, status: res.status, error: null };
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.name === 'AbortError'
          ? `Timeout after ${timeoutMs}ms`
          : err.message
        : String(err);
    return { json: null, status: 0, error: msg };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchLegacyItunesWithFallback(
  url: string,
  limit: number,
  region: 'in' | 'gl'
): Promise<Track[]> {
  const debugRegion: 'global' | 'in' = region === 'gl' ? 'global' : 'in';
  const encoded = encodeURIComponent(url);
  // Legacy iTunes RSS supports direct CORS cleanly, so try direct first!
  const candidates: Array<{
    endpoint: string;
    source: string;
    unwrapGet?: boolean;
  }> = [
    { endpoint: url, source: `direct_itunes_${region}` },
    { endpoint: `https://api.allorigins.win/raw?url=${encoded}`, source: `proxy_allorigins_itunes_${region}` },
    { endpoint: `https://corsproxy.io/?${encoded}`, source: `proxy_corsproxy_itunes_${region}` },
    { endpoint: `https://api.allorigins.win/get?url=${encoded}`, source: `proxy_allorigins_get_itunes_${region}`, unwrapGet: true },
  ];

  for (const cand of candidates) {
    const { json, status, error } = await fetchChartJsonWithStatus(
      cand.endpoint,
      6500,
      Boolean(cand.unwrapGet)
    );
    if (json) {
      const tracks = normalizeLegacyItunesEntries(json, limit, region);
      if (tracks.length > 0) {
        console.info(
          `[ChartsDebug] region=${debugRegion} | source=${cand.source} | status=${status} | tracks=${tracks.length}`
        );
        return tracks;
      }
      logChartsDebug(debugRegion, cand.source, status, 'Parsed 0 songs from iTunes RSS');
    } else {
      logChartsDebug(debugRegion, cand.source, status, error || 'Unknown fetch error');
    }
  }
  return [];
}

async function fetchDeezerGlobalWithFallback(limit: number): Promise<Track[]> {
  const encoded = encodeURIComponent(DEEZER_GLOBAL_CHART_URL);
  const candidates: Array<{
    endpoint: string;
    source: string;
    unwrapGet?: boolean;
  }> = [
    { endpoint: `https://api.allorigins.win/raw?url=${encoded}`, source: 'proxy_allorigins_deezer' },
    { endpoint: `https://corsproxy.io/?${encoded}`, source: 'proxy_corsproxy_deezer' },
    { endpoint: `https://api.allorigins.win/get?url=${encoded}`, source: 'proxy_allorigins_get_deezer', unwrapGet: true },
    { endpoint: DEEZER_GLOBAL_CHART_URL, source: 'direct_deezer' },
  ];

  for (const cand of candidates) {
    const { json, status, error } = await fetchChartJsonWithStatus(
      cand.endpoint,
      6500,
      Boolean(cand.unwrapGet)
    );
    if (json) {
      const tracks = normalizeDeezerChartEntries(json, limit);
      if (tracks.length > 0) {
        console.info(
          `[ChartsDebug] region=global | source=${cand.source} | status=${status} | tracks=${tracks.length}`
        );
        return tracks;
      }
      logChartsDebug('global', cand.source, status, 'Parsed 0 songs from Deezer chart');
    } else {
      logChartsDebug('global', cand.source, status, error || 'Unknown fetch error');
    }
  }
  return [];
}

function buildChartsList(global50: Track[], india50: Track[]): MixDetail[] {
  const charts: MixDetail[] = [];
  if (global50.length > 0) {
    charts.push({
      id: 'chart_top_songs_global',
      title: 'Top Songs Global',
      subtitle: 'Most-played tracks trending worldwide right now.',
      badge: 'Global Chart',
      artwork: global50[0]?.artwork || '',
      gradient: ['#3b1d5e', '#1c2b4a', '#0f172a'],
      tracks: global50.slice(0, 25).map((t, i) => ({ ...t, rank: i + 1 })),
      source: 'trending',
    });
  }
  if (india50.length > 0) {
    charts.push({
      id: 'chart_top_songs_india',
      title: 'Top Songs India',
      subtitle: 'The hottest tracks streaming right now across India.',
      badge: 'India Chart',
      artwork: india50[0]?.artwork || '',
      gradient: ['#064e3b', '#134e4a', '#0f172a'],
      tracks: india50.slice(0, 25).map((t, i) => ({ ...t, rank: i + 1 })),
      source: 'trending',
    });
  }
  if (global50.length > 0) {
    charts.push({
      id: 'chart_top_50_global',
      title: 'Top 50 Global',
      subtitle: 'Complete top 50 global countdown.',
      badge: 'Top 50 Global',
      artwork: global50[Math.min(1, global50.length - 1)]?.artwork || '',
      gradient: ['#1e3a8a', '#312e81', '#0f172a'],
      tracks: global50.slice(0, 50).map((t, i) => ({ ...t, rank: i + 1 })),
      source: 'trending',
    });
  }
  if (india50.length > 0) {
    charts.push({
      id: 'chart_top_50_india',
      title: 'Top 50 India',
      subtitle: 'Complete top 50 India countdown.',
      badge: 'Top 50 India',
      artwork: india50[Math.min(1, india50.length - 1)]?.artwork || '',
      gradient: ['#7c2d12', '#1e293b', '#0b0d12'],
      tracks: india50.slice(0, 50).map((t, i) => ({ ...t, rank: i + 1 })),
      source: 'trending',
    });
  }
  return charts;
}

/**
 * Fetches live Featured Charts strictly separating Global and India:
 * 1. Primary: Supabase Edge Function `fetch-spotify-charts` (daily Kworb Spotify Top 50 Global & India)
 * 2. Fallbacks (strictly separate per region, NO JioSaavn India mix for Global!):
 *    - Global: Deezer Public Chart API -> Legacy iTunes US RSS JSON
 *    - India:  Legacy iTunes India RSS JSON
 * Cached in localStorage for 6 hours. Audio resolves lazily only on click.
 */
export async function fetchFeaturedCharts(force = false): Promise<FeaturedChartsResult> {
  if (!force && typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(FEATURED_CHARTS_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as FeaturedChartsResult;
        if (
          parsed?.charts?.length > 0 &&
          typeof parsed.fetchedAt === 'number' &&
          Date.now() - parsed.fetchedAt < TRENDING_CACHE_TTL_MS &&
          !parsed.globalError &&
          !parsed.indiaError
        ) {
          console.info(
            `[ChartsDebug] Cache hit | globalSource=${parsed.globalSource || 'cached'} | indiaSource=${parsed.indiaSource || 'cached'}`
          );
          return parsed;
        }
      }
    } catch {
      // ignore corrupt cache
    }
  }

  let global50: Track[] = [];
  let india50: Track[] = [];
  let globalError: string | null = null;
  let indiaError: string | null = null;
  let globalSource: string | null = null;
  let indiaSource: string | null = null;
  let source: FeaturedChartsResult['source'] = 'none';

  // 1. Primary: Supabase Edge Function `fetch-spotify-charts` (Kworb daily Spotify Top 50)
  const sb = getSupabase();
  if (sb) {
    try {
      const { data, error } = await sb.functions.invoke('fetch-spotify-charts', {
        body: { force },
      });
      if (error) {
        const errStatus =
          (error as { context?: { status?: number } })?.context?.status ??
          (error as { status?: number })?.status ??
          'edge_error';
        const errMsg = error.message || 'Edge Function invocation failed';
        logChartsDebug('global', 'fetch-spotify-charts', errStatus, errMsg);
        logChartsDebug('in', 'fetch-spotify-charts', errStatus, errMsg);
      } else if (data && typeof data === 'object') {
        const payload = data as {
          global?: SpotifyKworbRow[];
          india?: SpotifyKworbRow[];
          globalError?: string | null;
          indiaError?: string | null;
        };
        if (Array.isArray(payload.global) && payload.global.length > 0) {
          global50 = normalizeKworbSpotifyRows(payload.global, 'gl', 50);
          globalSource = 'spotify_kworb_global';
          source = 'edge';
          logChartsTop3('kworb_edge_fn', 'global', global50);
        } else {
          logChartsDebug(
            'global',
            'fetch-spotify-charts',
            200,
            payload.globalError || 'Empty global rows from Kworb'
          );
        }
        if (Array.isArray(payload.india) && payload.india.length > 0) {
          india50 = normalizeKworbSpotifyRows(payload.india, 'in', 50);
          indiaSource = 'spotify_kworb_india';
          source = 'edge';
          logChartsTop3('kworb_edge_fn', 'in', india50);
        } else {
          logChartsDebug(
            'in',
            'fetch-spotify-charts',
            200,
            payload.indiaError || 'Empty india rows from Kworb'
          );
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logChartsDebug('global', 'fetch-spotify-charts', 0, msg);
      logChartsDebug('in', 'fetch-spotify-charts', 0, msg);
    }
  } else {
    logChartsDebug('global', 'fetch-spotify-charts', 'skipped', 'Supabase client not configured');
    logChartsDebug('in', 'fetch-spotify-charts', 'skipped', 'Supabase client not configured');
  }

  // 2. Kworb CORS proxy fallback (if Edge Function not deployed/reachable) -> then Deezer/iTunes (devotional-filtered!)
  const tasks: Array<Promise<void>> = [];

  if (globalSource === 'spotify_kworb_global' && global50.length > 0) {
    tasks.push(
      enrichTopChartArtworks(global50, 3).then((enriched) => {
        global50 = enriched;
      })
    );
  }
  if (indiaSource === 'spotify_kworb_india' && india50.length > 0) {
    tasks.push(
      enrichTopChartArtworks(india50, 3).then((enriched) => {
        india50 = enriched;
      })
    );
  }

  if (india50.length === 0) {
    tasks.push(
      (async () => {
        // Step 2a: Direct Kworb India HTML via CORS proxy
        const kworbIn = await fetchKworbHtmlViaProxy(KWORB_INDIA_URL, 'in', 50);
        if (kworbIn.length > 0) {
          india50 = await enrichTopChartArtworks(kworbIn, 3);
          indiaSource = 'spotify_kworb_india_proxy';
          indiaError = null;
          source = source === 'edge' ? 'mixed' : 'proxy';
          return;
        }
        // Step 2b: Legacy iTunes India RSS fallback (STRICTLY strip devotional/bhajan/chalisa/aarti!)
        const rows = (await fetchLegacyItunesWithFallback(ITUNES_INDIA_RSS_URL, 50, 'in'))
          .filter((t) => !isDevotionalChartTrack(t))
          .map((t, idx) => ({ ...t, rank: idx + 1 }));
        if (rows.length > 0) {
          india50 = rows;
          indiaSource = 'itunes_in_rss';
          indiaError = null;
          source = source === 'edge' ? 'mixed' : 'direct';
          logChartsTop3('fallback', 'in', rows);
        } else {
          indiaError = 'India charts are temporarily unavailable.';
        }
      })()
    );
  }

  if (global50.length === 0) {
    tasks.push(
      (async () => {
        // Step 2a: Direct Kworb Global HTML via CORS proxy
        const kworbGl = await fetchKworbHtmlViaProxy(KWORB_GLOBAL_URL, 'gl', 50);
        if (kworbGl.length > 0) {
          global50 = await enrichTopChartArtworks(kworbGl, 3);
          globalSource = 'spotify_kworb_global_proxy';
          globalError = null;
          source = source === 'edge' ? 'mixed' : 'proxy';
          return;
        }
        // Step 2b: Deezer Public Chart API (strip devotional tracks)
        const dz = (await fetchDeezerGlobalWithFallback(50))
          .filter((t) => !isDevotionalChartTrack(t))
          .map((t, idx) => ({ ...t, rank: idx + 1 }));
        if (dz.length > 0) {
          global50 = dz;
          globalSource = 'deezer_global';
          globalError = null;
          source = source === 'edge' ? 'mixed' : 'proxy';
          logChartsTop3('fallback', 'global', dz);
          return;
        }
        // Step 2c: Legacy iTunes US RSS JSON (strip devotional tracks)
        const us = (await fetchLegacyItunesWithFallback(ITUNES_US_RSS_URL, 50, 'gl'))
          .filter((t) => !isDevotionalChartTrack(t))
          .map((t, idx) => ({ ...t, rank: idx + 1 }));
        if (us.length > 0) {
          global50 = us;
          globalSource = 'itunes_us_rss';
          globalError = null;
          source = source === 'edge' ? 'mixed' : 'direct';
          logChartsTop3('fallback', 'global', us);
          return;
        }
        globalError = 'Global charts could not be loaded right now.';
      })()
    );
  }

  if (tasks.length > 0) {
    await Promise.allSettled(tasks);
  }

  if (global50.length === 0 && !globalError) {
    globalError = 'Global charts could not be loaded right now.';
  }
  if (india50.length === 0 && !indiaError) {
    indiaError = 'India charts could not be loaded right now.';
  }

  const charts = buildChartsList(global50, india50);
  const result: FeaturedChartsResult = {
    charts,
    globalError,
    indiaError,
    source,
    globalSource,
    indiaSource,
    fetchedAt: Date.now(),
  };

  if (charts.length > 0 && !globalError && !indiaError && typeof window !== 'undefined') {
    try {
      localStorage.setItem(FEATURED_CHARTS_CACHE_KEY, JSON.stringify(result));
    } catch {
      // ignore quota
    }
  }
  console.info(
    `[ChartsDebug] Final | global=${global50.length} (${globalSource || 'FAILED'}) | india=${india50.length} (${indiaSource || 'FAILED'})`
  );
  return result;
}

const RECENT_ALBUMS_STORAGE_PREFIX = 'luma_recently_shown_albums_';
const MAX_RECENT_ALBUMS = 40;

function loadRecentAlbumIds(userId?: string): Set<string> {
  if (typeof localStorage === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem(`${RECENT_ALBUMS_STORAGE_PREFIX}${userId || 'guest'}`);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.filter((id) => typeof id === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function recordRecentAlbumIds(userId: string | undefined, ids: string[]): void {
  if (typeof localStorage === 'undefined' || ids.length === 0) return;
  try {
    const key = `${RECENT_ALBUMS_STORAGE_PREFIX}${userId || 'guest'}`;
    const raw = localStorage.getItem(key);
    const prev: string[] = raw ? JSON.parse(raw) : [];
    const merged = [...ids, ...prev.filter((id) => !ids.includes(id))].slice(0, MAX_RECENT_ALBUMS);
    localStorage.setItem(key, JSON.stringify(merged));
  } catch {
    // ignore quota
  }
}

function seededShuffleArray<T>(items: T[], seed: string): T[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const nextRand = () => {
    h += 0x6d2b79f5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const GUEST_ALBUM_SEED_POOL = [
  'Pritam',
  'Arijit Singh',
  'Diljit Dosanjh',
  'A.R. Rahman',
  'Amit Trivedi',
  'Prateek Kuhad',
  'The Weeknd',
  'Dua Lipa',
  'Tame Impala',
  'Coldplay',
  'Kendrick Lamar',
  'Billie Eilish',
  'Frank Ocean',
  'Arctic Monkeys',
];

const NICHE_ARTIST_SEEDS: Record<string, string[]> = {
  hindi: ['Arijit Singh', 'Pritam', 'A.R. Rahman', 'Amit Trivedi', 'Shreya Ghoshal', 'Mohit Chauhan', 'Vishal-Shekhar', 'Sachin-Jigar'],
  punjabi: ['Diljit Dosanjh', 'Karan Aujla', 'AP Dhillon', 'Shubh', 'Sidhu Moose Wala', 'Satinder Sartaaj'],
  english: ['The Weeknd', 'Billie Eilish', 'Kendrick Lamar', 'Tame Impala', 'Arctic Monkeys', 'Coldplay', 'Dua Lipa', 'Frank Ocean', 'Lana Del Rey', 'Radiohead'],
  indie: ['Prateek Kuhad', 'Parekh & Singh', 'When Chai Met Toast', 'The Local Train', 'Clairo', 'Men I Trust', 'Mac DeMarco', 'Tame Impala'],
  rock: ['Arctic Monkeys', 'Radiohead', 'Tame Impala', 'Coldplay', 'Linkin Park', 'The Strokes', 'The Local Train'],
  pop: ['Dua Lipa', 'The Weeknd', 'Taylor Swift', 'Billie Eilish', 'Harry Styles', 'Sabrina Carpenter'],
  hiphop: ['Kendrick Lamar', 'Drake', 'Travis Scott', 'DIVINE', 'Seedhe Maut', 'Karan Aujla'],
  rnb: ['Frank Ocean', 'SZA', 'Daniel Caesar', 'The Weeknd', 'Sade'],
};

export interface PopularAlbumsOptions {
  force?: boolean;
  userId?: string;
  refreshSeed?: string;
  favoriteArtists?: ArtistSummary[];
  topLanguages?: string[];
  topSubGenres?: string[];
  siblingSubGenres?: string[];
}

function resolveNicheArtistSeeds(opts: PopularAlbumsOptions, seed: string): Array<{ name: string; id?: string }> {
  const chosen: Array<{ name: string; id?: string }> = [];
  const seenNames = new Set<string>();
  const addArtist = (name: string, id?: string) => {
    const clean = name.trim();
    const key = clean.toLowerCase();
    if (!clean || seenNames.has(key)) return;
    seenNames.add(key);
    chosen.push({ name: clean, id });
  };

  // 1. User's chosen favorite artists (official artist discographies first)
  if (opts.favoriteArtists && opts.favoriteArtists.length > 0) {
    const shuffledFavs = seededShuffleArray(opts.favoriteArtists, `${seed}:fav`);
    for (const a of shuffledFavs.slice(0, 3)) {
      if (a.name?.trim()) addArtist(a.name, a.id);
    }
  }

  // 2. Curated real artists matching user's top sub-genres & languages (NEVER raw genre queries!)
  const nicheText = [...(opts.topSubGenres || []), ...(opts.siblingSubGenres || [])].join(' ').toLowerCase();
  const matchedPool: string[] = [];
  if (/indie|acoustic|bedroom|dream/.test(nicheText)) matchedPool.push(...NICHE_ARTIST_SEEDS.indie);
  if (/rock|alt|punk|metal/.test(nicheText)) matchedPool.push(...NICHE_ARTIST_SEEDS.rock);
  if (/hip[- ]?hop|rap|trap|drill/.test(nicheText)) matchedPool.push(...NICHE_ARTIST_SEEDS.hiphop);
  if (/r&b|soul|funk/.test(nicheText)) matchedPool.push(...NICHE_ARTIST_SEEDS.rnb);
  if (/pop/.test(nicheText)) matchedPool.push(...NICHE_ARTIST_SEEDS.pop);
  for (const lang of opts.topLanguages || []) {
    const l = lang.toLowerCase();
    if (l === 'hindi' || l === 'punjabi' || l === 'english') {
      matchedPool.push(...NICHE_ARTIST_SEEDS[l]);
    }
  }

  if (matchedPool.length > 0) {
    const shuffledNiche = seededShuffleArray(Array.from(new Set(matchedPool)), `${seed}:niche`);
    for (const name of shuffledNiche) {
      if (chosen.length >= 6) break;
      addArtist(name);
    }
  }

  // 3. Rotating global/Indian curated real artists so guests & cold-start users see fresh official albums
  const shuffledPool = seededShuffleArray(GUEST_ALBUM_SEED_POOL, `${seed}:pool`);
  for (const name of shuffledPool) {
    if (chosen.length >= 6) break;
    addArtist(name);
  }
  return chosen.slice(0, 6);
}

const inFlightPopularAlbums = new Map<string, Promise<AlbumSummary[]>>();

export function loadCachedPopularAlbums(userId?: string): AlbumSummary[] {
  if (typeof window === 'undefined') return [];
  const cacheKey = userId ? `${POPULAR_ALBUMS_CACHE_KEY}_${userId}` : POPULAR_ALBUMS_CACHE_KEY;
  try {
    const raw = localStorage.getItem(cacheKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { fetchedAt: number; albums: AlbumSummary[] };
    const cleanCached = Array.isArray(parsed?.albums)
      ? parsed.albums.filter((alb) => isValidOfficialAlbum(alb, { requireArtistId: true }))
      : [];
    if (cleanCached.length > 0 && Date.now() - parsed.fetchedAt < TRENDING_CACHE_TTL_MS) {
      return cleanCached;
    }
  } catch {
    // ignore corrupt cache
  }
  return [];
}

export async function fetchPopularAlbumsAndSingles(
  forceOrOptions: boolean | PopularAlbumsOptions = false
): Promise<AlbumSummary[]> {
  const opts: PopularAlbumsOptions =
    typeof forceOrOptions === 'boolean' ? { force: forceOrOptions } : forceOrOptions;
  const force = Boolean(opts.force);
  const userId = opts.userId;
  const seed = opts.refreshSeed || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const cacheKey = userId ? `${POPULAR_ALBUMS_CACHE_KEY}_${userId}` : POPULAR_ALBUMS_CACHE_KEY;

  if (!force) {
    const cached = loadCachedPopularAlbums(userId);
    if (cached.length > 0) return cached;
  }

  const dedupeKey = `${cacheKey}::${force ? seed : 'cached'}`;
  const existingPromise = inFlightPopularAlbums.get(dedupeKey);
  if (existingPromise) return existingPromise;

  const task = (async (): Promise<AlbumSummary[]> => {
    const artistSeeds = resolveNicheArtistSeeds(opts, seed);

  // Pull strictly from official artist discographies (iTunes, JioSaavn, Deezer) — ZERO YouTube discovery
  const settled = await Promise.allSettled(
    artistSeeds.map((a) => fetchOfficialArtistAlbums(a.name, { limit: 6, knownArtistId: a.id }))
  );

  const combined: AlbumSummary[] = [];
  for (const res of settled) {
    if (res.status === 'fulfilled') combined.push(...res.value);
  }

  const recentIds = loadRecentAlbumIds(userId);
  const seenIds = new Set<string>();
  const seenSigs = new Set<string>();
  const deduped: AlbumSummary[] = [];
  for (const alb of combined) {
    if (!alb?.id || !isValidOfficialAlbum(alb, { requireArtistId: true })) continue;
    const key = `${alb.id}`;
    const sig = `${alb.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}|${(alb.artist || '').split(',')[0].toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}`;
    if (seenIds.has(key) || seenSigs.has(sig)) continue;
    seenIds.add(key);
    seenSigs.add(sig);
    deduped.push(alb);
  }

  // Prefer albums not shown recently, then shuffle deterministically with refreshSeed
  const freshBucket = seededShuffleArray(
    deduped.filter((a) => !recentIds.has(a.id)),
    `${seed}:fresh`
  );
  const staleBucket = seededShuffleArray(
    deduped.filter((a) => recentIds.has(a.id)),
    `${seed}:stale`
  );
  const ordered = [...freshBucket, ...staleBucket];

  // Enforce strict max 2 albums/singles per artist for variety
  const artistCounts = new Map<string, number>();
  const capped: AlbumSummary[] = [];
  for (const alb of ordered) {
    const primaryArtist = (alb.artist || '')
      .split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0]
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    if (primaryArtist && (artistCounts.get(primaryArtist) || 0) >= 2) continue;
    if (primaryArtist) artistCounts.set(primaryArtist, (artistCounts.get(primaryArtist) || 0) + 1);
    capped.push(alb);
    if (capped.length >= 12) break;
  }

  if (capped.length > 0 && typeof window !== 'undefined') {
    recordRecentAlbumIds(
      userId,
      capped.slice(0, 8).map((a) => a.id)
    );
    try {
      localStorage.setItem(
        cacheKey,
        JSON.stringify({ fetchedAt: Date.now(), albums: capped })
      );
    } catch {
      // ignore quota
    }
  }
  return capped;
  })();

  inFlightPopularAlbums.set(dedupeKey, task);
  try {
    return await task;
  } finally {
    inFlightPopularAlbums.delete(dedupeKey);
  }
}
