// Supabase Edge Function: fetch-charts
// Deploy with: supabase functions deploy fetch-charts
// Proxies reliable public chart APIs (no API key required) with 6-hour caching
// and strict separation between Global & India charts:
// - India: Legacy iTunes RSS JSON (https://itunes.apple.com/in/rss/topsongs/limit=50/json)
// - Global: 1) Deezer Public Chart API (https://api.deezer.com/chart/0/tracks?limit=50)
//           2) Legacy iTunes US RSS JSON fallback (https://itunes.apple.com/us/rss/topsongs/limit=50/json)

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const FETCH_TIMEOUT_MS = 6500;

const ITUNES_INDIA_RSS_URL = 'https://itunes.apple.com/in/rss/topsongs/limit=50/json';
const DEEZER_GLOBAL_CHART_URL = 'https://api.deezer.com/chart/0/tracks?limit=50';
const ITUNES_US_RSS_URL = 'https://itunes.apple.com/us/rss/topsongs/limit=50/json';

interface LegacyItunesEntry {
  id?: { attributes?: { 'im:id'?: string } };
  'im:name'?: { label?: string };
  'im:artist'?: { label?: string };
  'im:image'?: Array<{ label?: string; attributes?: { height?: string } }>;
  'im:collection'?: { 'im:name'?: { label?: string } };
  'im:releaseDate'?: { label?: string };
  category?: { attributes?: { label?: string } };
}

interface DeezerTrack {
  id?: number | string;
  title?: string;
  title_short?: string;
  duration?: number;
  artist?: { name?: string };
  album?: { title?: string; cover_big?: string; cover_xl?: string; cover_medium?: string };
}

interface NormalizedChartItem {
  id: string;
  title: string;
  artistName: string;
  artworkUrl100: string;
  collectionName?: string;
  releaseDate?: string;
  genre?: string;
  duration?: number;
  rank: number;
}

interface CachedChartsPayload {
  fetchedAt: number;
  global: NormalizedChartItem[];
  india: NormalizedChartItem[];
  globalSource: string | null;
  indiaSource: string | null;
  globalError: string | null;
  indiaError: string | null;
}

let cachedPayload: CachedChartsPayload | null = null;

function normKey(title: string, artist: string): string {
  const clean = (s: string) =>
    s
      .toLowerCase()
      .replace(/\s*[\[(](?:feat\.?|ft\.?|with\s+)[^)\]]*[\])]/gi, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  return `${clean(title)}|${clean(artist.split(',')[0] || artist)}`;
}

async function fetchJson(url: string): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as Record<string, unknown>;
  } finally {
    clearTimeout(timer);
  }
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
  return bestUrl
    .replace(/\/\d+x\d+bb\./i, '/500x500bb.')
    .replace(/\/\d+x\d+\./i, '/500x500.');
}

function parseLegacyItunesFeed(json: Record<string, unknown>, limit = 50): NormalizedChartItem[] {
  const feed = json?.feed as { entry?: LegacyItunesEntry | LegacyItunesEntry[] } | undefined;
  const rawEntries = Array.isArray(feed?.entry)
    ? feed.entry
    : feed?.entry
      ? [feed.entry]
      : [];
  const seen = new Set<string>();
  const out: NormalizedChartItem[] = [];
  for (const entry of rawEntries) {
    const title = (entry?.['im:name']?.label || '').trim();
    const artistName = (entry?.['im:artist']?.label || '').trim();
    if (!title || !artistName) continue;
    const key = normKey(title, artistName);
    if (!key || key === '|' || seen.has(key)) continue;
    seen.add(key);
    const rawId = String(entry?.id?.attributes?.['im:id'] || `${out.length + 1}_${key}`).replace(
      /[^a-zA-Z0-9_-]/g,
      ''
    );
    out.push({
      id: rawId,
      title,
      artistName,
      artworkUrl100: pickLargestItunesImage(entry?.['im:image']),
      collectionName: (entry?.['im:collection']?.['im:name']?.label || '').trim() || undefined,
      releaseDate: entry?.['im:releaseDate']?.label
        ? String(entry['im:releaseDate'].label).slice(0, 10)
        : undefined,
      genre: (entry?.category?.attributes?.label || '').trim() || undefined,
      rank: out.length + 1,
    });
    if (out.length >= limit) break;
  }
  return out;
}

function parseDeezerChart(json: Record<string, unknown>, limit = 50): NormalizedChartItem[] {
  const rows = Array.isArray(json?.data) ? (json.data as DeezerTrack[]) : [];
  const seen = new Set<string>();
  const out: NormalizedChartItem[] = [];
  for (const item of rows) {
    const title = (item?.title || item?.title_short || '').trim();
    const artistName = (item?.artist?.name || '').trim();
    if (!title || !artistName) continue;
    const key = normKey(title, artistName);
    if (!key || key === '|' || seen.has(key)) continue;
    seen.add(key);
    const rawId = String(item?.id || `${out.length + 1}_${key}`).replace(/[^a-zA-Z0-9_-]/g, '');
    const artworkUrl100 = (
      item?.album?.cover_big ||
      item?.album?.cover_xl ||
      item?.album?.cover_medium ||
      ''
    ).trim();
    out.push({
      id: `dz_${rawId}`,
      title,
      artistName,
      artworkUrl100,
      collectionName: (item?.album?.title || '').trim() || undefined,
      duration: typeof item?.duration === 'number' && item.duration > 0 ? item.duration : undefined,
      rank: out.length + 1,
    });
    if (out.length >= limit) break;
  }
  return out;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
      'Cache-Control': status === 200 ? 'public, max-age=21600, s-maxage=21600' : 'no-store',
    },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'GET' && req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  let force = false;
  try {
    const url = new URL(req.url);
    force = url.searchParams.get('force') === 'true' || url.searchParams.get('force') === '1';
    if (!force && req.method === 'POST') {
      const body = (await req.json().catch(() => ({}))) as { force?: boolean };
      force = Boolean(body?.force);
    }
  } catch {
    // ignore malformed body
  }

  if (
    !force &&
    cachedPayload &&
    Date.now() - cachedPayload.fetchedAt < CACHE_TTL_MS &&
    (cachedPayload.global.length > 0 || cachedPayload.india.length > 0)
  ) {
    return jsonResponse({ ...cachedPayload, cached: true }, 200);
  }

  // Strictly separate India & Global fetches in parallel
  const [indiaRes, deezerRes] = await Promise.allSettled([
    fetchJson(ITUNES_INDIA_RSS_URL),
    fetchJson(DEEZER_GLOBAL_CHART_URL),
  ]);

  let india: NormalizedChartItem[] = [];
  let indiaSource: string | null = null;
  let indiaError: string | null = null;
  if (indiaRes.status === 'fulfilled') {
    india = parseLegacyItunesFeed(indiaRes.value, 50);
    if (india.length > 0) {
      indiaSource = 'itunes_in_rss';
    } else {
      indiaError = 'iTunes India RSS returned no songs.';
    }
  } else {
    indiaError =
      indiaRes.reason instanceof Error
        ? indiaRes.reason.message
        : 'Failed to load India chart feed.';
  }

  let global: NormalizedChartItem[] = [];
  let globalSource: string | null = null;
  let globalError: string | null = null;
  if (deezerRes.status === 'fulfilled') {
    global = parseDeezerChart(deezerRes.value, 50);
    if (global.length > 0) {
      globalSource = 'deezer_global';
    }
  }

  // Fallback for Global: Legacy iTunes US RSS (NEVER India!)
  if (global.length === 0) {
    try {
      const usJson = await fetchJson(ITUNES_US_RSS_URL);
      global = parseLegacyItunesFeed(usJson, 50);
      if (global.length > 0) {
        globalSource = 'itunes_us_rss';
      } else {
        globalError = 'Global chart sources returned no songs.';
      }
    } catch (err) {
      globalError =
        err instanceof Error ? err.message : 'Global chart sources are temporarily unavailable.';
    }
  }

  const payload: CachedChartsPayload = {
    fetchedAt: Date.now(),
    global,
    india,
    globalSource,
    indiaSource,
    globalError,
    indiaError,
  };

  if (global.length > 0 || india.length > 0) {
    cachedPayload = payload;
  }

  const status = global.length === 0 && india.length === 0 ? 502 : 200;
  return jsonResponse({ ...payload, cached: false }, status);
});
