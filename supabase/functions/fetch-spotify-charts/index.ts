// Supabase Edge Function: fetch-spotify-charts
// Deploy with: supabase functions deploy fetch-spotify-charts
// Parses real daily Spotify Top 50 Global & India HTML tables from Kworb
// (no Spotify API key required; avoids Spotify's 403/404 editorial playlist restrictions)
// with 6-hour in-memory caching and strict Global/India separation.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const FETCH_TIMEOUT_MS = 8000;

const KWORB_GLOBAL_URL = 'https://kworb.net/spotify/country/global_daily.html';
const KWORB_INDIA_URL = 'https://kworb.net/spotify/country/in_daily.html';

interface SpotifyChartRow {
  rank: number;
  title: string;
  artist: string;
  streams: string;
}

interface CachedSpotifyCharts {
  fetchedAt: number;
  global: SpotifyChartRow[];
  india: SpotifyChartRow[];
  globalError: string | null;
  indiaError: string | null;
}

let cachedCharts: CachedSpotifyCharts | null = null;

function decodeHtmlEntities(input: string): string {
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

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function parseKworbDailyTable(html: string, limit = 50): SpotifyChartRow[] {
  const tbodyMatch = html.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i);
  const section = tbodyMatch ? tbodyMatch[1] : html;
  const rowMatches = section.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];
  const out: SpotifyChartRow[] = [];

  for (const rowHtml of rowMatches) {
    if (out.length >= limit) break;
    const tds = rowHtml.match(/<td[^>]*>[\s\S]*?<\/td>/gi) || [];
    if (tds.length < 4) continue;

    // Column 0: rank (e.g. "1")
    const rawRank = stripTags(tds[0]).replace(/[^\d]/g, '');
    const rank = Number(rawRank) || out.length + 1;

    // Text cell contains `<div class="mp text"><a href="../artist/...">Artist(s)</a> - <a href="../track/...">Title</a></div>`
    const mpCell =
      tds.find((td) => /class=["'][^"']*mp\b/i.test(td)) || tds[2] || tds[1];

    const artistLinks = Array.from(
      mpCell.matchAll(/<a[^>]*href=["'][^"']*\/artist\/[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi)
    )
      .map((m) => stripTags(m[1]))
      .filter(Boolean);
    const trackLinkMatch = mpCell.match(
      /<a[^>]*href=["'][^"']*\/track\/[^"']*["'][^>]*>([\s\S]*?)<\/a>/i
    );

    let artist = '';
    let title = '';
    if (artistLinks.length > 0 && trackLinkMatch) {
      artist = artistLinks.join(', ');
      title = stripTags(trackLinkMatch[1]);
    } else {
      const fullText = stripTags(mpCell);
      const splitIdx = fullText.indexOf(' - ');
      if (splitIdx > 0) {
        artist = fullText.slice(0, splitIdx).trim();
        title = fullText.slice(splitIdx + 3).trim();
      } else {
        const links = Array.from(mpCell.matchAll(/<a[^>]*>([\s\S]*?)<\/a>/gi)).map((m) =>
          stripTags(m[1])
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

    // Find first stream count cell matching comma-formatted integer (e.g. "9,123,456")
    let streams = '';
    for (let i = 3; i < tds.length; i++) {
      const cellText = stripTags(tds[i]);
      if (/^\d{1,3}(?:,\d{3})+$/.test(cellText) || /^\d{5,}$/.test(cellText)) {
        streams = cellText;
        break;
      }
    }

    out.push({ rank, title, artist, streams });
  }

  return out.map((row, idx) => ({
    ...row,
    rank: idx + 1,
  }));
}

async function fetchKworbHtml(url: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (compatible; LumaMusic/1.0; +https://luma.app)',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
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
    cachedCharts &&
    Date.now() - cachedCharts.fetchedAt < CACHE_TTL_MS &&
    (cachedCharts.global.length > 0 || cachedCharts.india.length > 0)
  ) {
    return jsonResponse({ ...cachedCharts, cached: true }, 200);
  }

  const [globalSettled, indiaSettled] = await Promise.allSettled([
    fetchKworbHtml(KWORB_GLOBAL_URL),
    fetchKworbHtml(KWORB_INDIA_URL),
  ]);

  let global: SpotifyChartRow[] = [];
  let globalError: string | null = null;
  if (globalSettled.status === 'fulfilled') {
    global = parseKworbDailyTable(globalSettled.value, 50);
    if (global.length === 0) globalError = 'Parsed 0 rows from Kworb Global daily chart.';
  } else {
    globalError =
      globalSettled.reason instanceof Error
        ? globalSettled.reason.message
        : 'Failed to fetch Kworb Global daily chart.';
  }

  let india: SpotifyChartRow[] = [];
  let indiaError: string | null = null;
  if (indiaSettled.status === 'fulfilled') {
    india = parseKworbDailyTable(indiaSettled.value, 50);
    if (india.length === 0) indiaError = 'Parsed 0 rows from Kworb India daily chart.';
  } else {
    indiaError =
      indiaSettled.reason instanceof Error
        ? indiaSettled.reason.message
        : 'Failed to fetch Kworb India daily chart.';
  }

  const payload: CachedSpotifyCharts = {
    fetchedAt: Date.now(),
    global,
    india,
    globalError,
    indiaError,
  };

  if (global.length > 0 || india.length > 0) {
    cachedCharts = payload;
  }

  const status = global.length === 0 && india.length === 0 ? 502 : 200;
  return jsonResponse({ ...payload, cached: false }, status);
});
