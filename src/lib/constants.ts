import type { AppSettings } from '../types/music';

export const DEFAULT_ALBUM_ART = '/src/assets/images/default_album_cover_1798053173805.jpg';
export const DAYLIST_BACKDROP = '/src/assets/images/daylist_backdrop_1798053174779.jpg';

export const DEFAULT_SETTINGS: AppSettings = {
  dataSaver: false,
  crossfadeSeconds: 3,
  privateSession: false,
  offlineMode: false,
  displayName: 'Listener',
  accessCodeUnlocked: false,
  accessCodeRequired: false,
  downloadQuality: '160kbps',
};

export const SEED_ONBOARDING_ARTISTS = [
  'Arijit Singh',
  'The Weeknd',
  'Taylor Swift',
  'A.R. Rahman',
  'Arctic Monkeys',
  'Pritam',
  'Frank Ocean',
  'Billie Eilish',
  'Shreya Ghoshal',
  'Drake',
  'Tame Impala',
  'Diljit Dosanjh',
  'Coldplay',
  'Lana Del Rey',
  'Anuv Jain',
  'Kendrick Lamar',
];

export const NOISE_FILTER_TERMS = [
  'karaoke',
  'cover',
  'chill house',
  'tribute',
  'lofi',
  'lo-fi',
  '8-bit',
  '8 bit',
  'remix',
  'nightcore',
  'slowed',
  'sped up',
  'instrumental version',
  'originally performed',
  'in the style of',
];

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export const ORIGINAL_TRACK_BLOCK_TERMS = [
  'karaoke',
  'backing',
  'instrumental',
  'tribute',
  'originally performed',
  'originally by',
  '(originally',
  '(by ',
  'made famous',
  'cover version',
  'piano version',
  'acoustic cover',
  '8d audio',
  'ringtone',
  'sped up',
  'slowed',
  'reverb',
] as const;

export const SPAM_ARTIST_BLOCK_REGEX =
  /various\s+artists|karaoke|zzang|tribute|cover\s+band|lullaby|ringtone|sound\s+effects|gaming\s+mode|ultra\s+gaming|study\s+music|meditation|sleep\s+sounds|relaxing|workout\s+music|dj\s+mix|megatunez|audiospark/i;

export const SPAM_TITLE_BLOCK_REGEX =
  /karaoke|vol\.?\s*\d+|volume\s*\d+|best\s+of\s+20\d\d|decades\s+of|non[- ]?stop|jukebox|megamix|tribute\s+to|instrumental\s+version|made\s+famous\s+by|originally\s+performed\s+by|8d\s+audio|slowed|reverb|sped\s+up|ringtone|gaming\s+mode|\bbgm\b/i;

export const ALBUM_COMPILATION_SPAM_REGEX =
  /\b(bollywood dance anthems|dance anthems|party anthems|greatest hits|best of|hits collection|top\s*\d+|essential hits|playlist|mood mix|sad songs collection|study beats|various artists)\b/i;

export const ORIGINAL_TRACK_BLOCK_REGEX =
  /karaoke|backing|instrumental|tribute|originally\s+performed|originally\s+by|\(originally|\(by\s+|made\s+famous|cover\s+version|piano\s+version|acoustic\s+cover|8d\s+audio|ringtone|sped\s+up|slowed|reverb|vol\.?\s*\d+|volume\s*\d+|best\s+of\s+20\d\d|decades\s+of|non[- ]?stop|jukebox|megamix|gaming\s+mode|\bbgm\b/i;

const ARTIST_BLOCK_REGEX = SPAM_ARTIST_BLOCK_REGEX;

export function isValidOriginalTrack(
  track:
    | {
        title?: string;
        album?: string;
        artist?: string;
        primaryArtists?: string;
        channel?: string;
      }
    | null
    | undefined,
  query = ''
): boolean {
  if (!track) return false;
  const combined = `${track.title || ''} ${track.album || ''} ${track.artist || ''} ${track.primaryArtists || ''} ${track.channel || ''}`.toLowerCase();
  const artistCombined = `${track.artist || ''} ${track.primaryArtists || ''} ${track.channel || ''}`.toLowerCase();
  const lowQuery = (query || '').toLowerCase();

  const artistHit = artistCombined.match(ARTIST_BLOCK_REGEX);
  if (artistHit && !(lowQuery && lowQuery.includes(artistHit[0]))) {
    return false;
  }

  const spamTitleHit = `${track.title || ''} ${track.album || ''}`.toLowerCase().match(SPAM_TITLE_BLOCK_REGEX);
  if (spamTitleHit && !(lowQuery && lowQuery.includes(spamTitleHit[0]))) {
    return false;
  }

  const match = combined.match(ORIGINAL_TRACK_BLOCK_REGEX);
  if (!match) return true;

  // Allow ONLY if the user explicitly searched for the matched term
  if (lowQuery && ORIGINAL_TRACK_BLOCK_REGEX.test(lowQuery)) {
    const queryMatch = lowQuery.match(ORIGINAL_TRACK_BLOCK_REGEX);
    if (queryMatch && match[0].trim() === queryMatch[0].trim()) {
      return true;
    }
  }

  // Allow niche/indie artists whose exact artist/channel matches the query (e.g. "The F16s")
  // as long as they didn't hit ARTIST_BLOCK_REGEX above.
  const qClean = normalizeText(query).replace(/^the\s+/, '').trim();
  if (qClean.length >= 3) {
    const aNorm = normalizeText(artistCombined).replace(/^the\s+/, '').trim();
    const tNorm = normalizeText(track.title || '').replace(/^the\s+/, '').trim();
    if (aNorm === qClean || tNorm === qClean || aNorm.startsWith(`${qClean} `)) {
      return true;
    }
  }
  return false;
}

export const OFFICIAL_TRACK_SPAM_REGEX =
  /\b(pov|playlist|jukebox|non[- ]?stop|mashup|compilation|mixtape|karaoke|instrumental(?:\s+version)?|backing track|cover|tribute(?:\s+to)?|slowed|reverb|sped up|8d(?:\s+audio)?|lofi flip|remix|dj mix|shorts|status|ringtone|teaser|trailer|reaction|live at|megamix|decades of|gaming mode|bgm|vol\.?\s*\d+|volume\s*\d+|best of 20\d\d|made famous by|originally performed by)\b/i;

export const OFFICIAL_TRACK_MIN_DURATION_SEC = 110;
export const OFFICIAL_TRACK_MAX_DURATION_SEC = 480;

/**
 * Normalizes a song title for strict queue deduplication:
 * lowercases, strips brackets/parentheses, year tags like (2022), punctuation, and extra spaces.
 */
export function normalizeQueueTitle(title: string): string {
  const stripped = (title || '')
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]|\{[^}]*\}/g, ' ')
    .replace(
      /\s*[|–—-]\s*(?:official|audio|video|lyric|lyrics|single|remaster(?:ed)?|version|from\b|hd|4k|(?:19|20)\d{2}).*$/i,
      ' '
    );
  const noYears = stripped.replace(/\b(?:19|20)\d{2}\b/g, ' ');
  const cleaned = noYears
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length > 0) return cleaned;
  return stripped
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getPrimaryArtistKey(artist: string | undefined): string {
  return (artist || '')
    .split(/,|&|\bfeat\.?\b|\bft\.?\b|\bx\b/i)[0]
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Strict official album/single gate for Popular Albums & Singles and discovery shelves:
 * - Blocks compilation, karaoke, and generic/spam artists
 * - Blocks spam/compilation titles (Vol. N, Decades of, Best of 20XX, Non-Stop, Jukebox, etc.)
 * - Requires a real credited primary artist (`artistId` verified by default)
 */
export function isValidOfficialAlbum(
  album:
    | {
        id?: string;
        title?: string;
        artist?: string;
        artistId?: string;
      }
    | null
    | undefined,
  options?: { requireArtistId?: boolean }
): boolean {
  if (!album || !album.title?.trim() || !album.artist?.trim()) return false;
  const requireArtistId = options?.requireArtistId !== false;
  if (requireArtistId && !album.artistId?.trim()) return false;

  const artistLow = album.artist.toLowerCase();
  const titleLow = album.title.toLowerCase();

  if (SPAM_ARTIST_BLOCK_REGEX.test(artistLow)) return false;
  if (SPAM_TITLE_BLOCK_REGEX.test(titleLow)) return false;
  if (ALBUM_COMPILATION_SPAM_REGEX.test(titleLow)) return false;
  if (/\b(various\s+artists|unknown\s+artist|soundtrack\s+cast)\b/i.test(artistLow)) return false;
  if (album.id && String(album.id).toLowerCase().startsWith('yt_')) return false;

  return true;
}

/**
 * Strict filter for Autoplay / Up Next / Radio / Auto-generated playlists:
 * - Blocks spam/compilation/karaoke artists and titles
 * - Rejects tracks shorter than 110s or longer than 480s (when duration is known)
 * - Enforces original-track checks across album/artist/channel
 */
export function isValidOfficialTrack(
  track:
    | {
        title?: string;
        album?: string;
        artist?: string;
        primaryArtists?: string;
        channel?: string;
        duration?: number;
      }
    | null
    | undefined
): boolean {
  if (!track || !track.title?.trim()) return false;
  if (OFFICIAL_TRACK_SPAM_REGEX.test(track.title)) return false;
  if (SPAM_TITLE_BLOCK_REGEX.test(track.title)) return false;
  if (track.album && (SPAM_TITLE_BLOCK_REGEX.test(track.album) || ALBUM_COMPILATION_SPAM_REGEX.test(track.album))) {
    return false;
  }
  const artistCombined = `${track.artist || ''} ${track.primaryArtists || ''} ${track.channel || ''}`;
  if (SPAM_ARTIST_BLOCK_REGEX.test(artistCombined)) return false;
  const dur = Number(track.duration);
  if (Number.isFinite(dur) && dur > 0) {
    if (dur < OFFICIAL_TRACK_MIN_DURATION_SEC || dur > OFFICIAL_TRACK_MAX_DURATION_SEC) {
      return false;
    }
  }
  return isValidOriginalTrack(track);
}

/**
 * Cleans and deduplicates a queue by:
 * 1. `isValidOfficialTrack(track)`
 * 2. Track ID deduplication
 * 3. Normalized title deduplication (`seenTitles`)
 * 4. Max `maxPerArtistInWindow` (default 2) tracks per primary artist in any `windowSize` (default 10) window
 */
export function cleanOfficialQueue<
  T extends {
    id?: string;
    title?: string;
    artist?: string;
    album?: string;
    primaryArtists?: string;
    channel?: string;
    duration?: number;
  },
>(
  tracks: T[],
  options: {
    excludeIds?: Set<string>;
    excludeTitles?: Set<string>;
    seedArtistsWindow?: string[];
    maxPerArtistInWindow?: number;
    windowSize?: number;
  } = {}
): T[] {
  const windowSize = options.windowSize ?? 10;
  const maxPerArtist = options.maxPerArtistInWindow ?? 2;
  const seenIds = new Set<string>(options.excludeIds || []);
  const seenTitles = new Set<string>(options.excludeTitles || []);
  const artistWindow: string[] = [...(options.seedArtistsWindow || [])].slice(-(windowSize - 1));
  const cleaned: T[] = [];

  for (const track of tracks) {
    if (!track?.id) continue;
    if (seenIds.has(track.id)) continue;
    if (!isValidOfficialTrack(track)) continue;

    const normTitle = normalizeQueueTitle(track.title || '');
    if (!normTitle || seenTitles.has(normTitle)) continue;

    const artistKey = getPrimaryArtistKey(track.artist);
    if (artistKey) {
      const recentSlice = artistWindow.slice(-(windowSize - 1));
      const artistCount = recentSlice.filter((a) => a === artistKey).length;
      if (artistCount >= maxPerArtist) continue;
    }

    seenIds.add(track.id);
    seenTitles.add(normTitle);
    artistWindow.push(artistKey);
    cleaned.push(track);
  }
  return cleaned;
}

const PREVIEW_URL_REGEX =
  /(?:^|[/?&._-])(preview|30s|clip|sample)(?:[/?&._-]|$)|audio-ssl\.itunes\.apple\.com|cdns-preview-|dzcdn\.net.*preview/i;

/**
 * Strictly rejects 30-second previews (iTunes/Deezer m4a/mp3 clips) and short clips (< 60s).
 */
export function isPreviewOrShortStream(url: string | undefined, durationSec = 0): boolean {
  if (durationSec > 0 && durationSec < 60) return true;
  if (!url) return false;
  if (PREVIEW_URL_REGEX.test(url)) return true;
  if (/mzstatic\.com\/.*\.m4a/i.test(url)) return true;
  if (/(itunes|apple|deezer)/i.test(url) && /\.m4a(\?|$)/i.test(url)) return true;
  return false;
}

export function trackMatchesArtistStrictly(
  trackArtistField: string | undefined,
  targetArtistName: string
): boolean {
  const targetNorm = normalizeText(targetArtistName);
  const rawArtist = trackArtistField || '';
  if (!targetNorm || !rawArtist.trim()) return false;

  const fullArtistNorm = normalizeText(rawArtist);
  if (!fullArtistNorm) return false;
  if (fullArtistNorm === targetNorm) return true;

  // Check each credited artist segment (never inspects track title)
  const segments = rawArtist
    .split(/\s*(?:,|\/|;|\bfeat\.?\b|\bft\.?\b|\bwith\b|\bx\b)\s*/i)
    .map((s) => normalizeText(s))
    .filter(Boolean);

  for (const seg of segments) {
    if (seg === targetNorm) return true;
  }

  // Allow "&" only when the full artist name isn't matched as a single unit
  const ampSegments = rawArtist
    .split(/\s*&\s*/)
    .map((s) => normalizeText(s))
    .filter(Boolean);
  for (const seg of ampSegments) {
    if (seg === targetNorm) return true;
  }

  // Word-boundary containment inside the artist field only (e.g. "Frank Ocean" in "Tyler The Creator Frank Ocean")
  const escaped = targetNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const boundaryRx = new RegExp(`(?:^|\\s)${escaped}(?:\\s|$)`);
  return boundaryRx.test(fullArtistNorm);
}

export function normalizeText(str: string): string {
  return (str || '')
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanTrackTitleForLyrics(title: string): string {
  return (title || '')
    .replace(/\s*[\(\[][^\)\]]*(official|video|audio|lyric|visualizer|hd|4k|full song|full video|mv|feat|ft\.|from|remix|version|slowed|reverb|sped up|unplugged|reprise)[^\)\]]*[\)\]]/gi, '')
    .replace(/\s*\|.*$/g, '')
    .replace(/\s*-\s*(official|lyric|audio|video|full song|full video|brahmāstra|brahmastra|from\b).*$/gi, '')
    .replace(/\s+-\s+[^-]+$/g, (m) => {
      // Strip trailing movie/album tags like " - Brahmāstra" or " - Kabhi Khushi"
      return m.length <= 28 ? '' : m;
    })
    .replace(/\s*(feat\.|ft\.).*$/gi, '')
    .replace(/\s*\b(4k|8k|hd|official video|official audio|lyrics? video|full song)\b\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanMediaMetadataText(str: string): string {
  return (str || '')
    .replace(/\s*[\(\[][^\)\]]*(official|video|audio|lyric|visualizer|hd|4k|8k|full song|full video|mv|remaster|from\b|motion poster|status)[^\)\]]*[\)\]]/gi, '')
    .replace(/\s*\|.*$/g, '')
    .replace(/\s*-\s*(official|lyric|audio|video|full song|full video|topic).*$/gi, '')
    .replace(/\s*\b(4k|8k|hd|official video|official audio|lyrics? video|full song)\b\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function upgradeArtwork(url: string | undefined, size = 600): string {
  if (!url) return DEFAULT_ALBUM_ART;
  return url
    .replace(/100x100bb/g, `${size}x${size}bb`)
    .replace(/60x60bb/g, `${size}x${size}bb`)
    .replace(/50x50/g, `${size}x${size}`)
    .replace(/150x150/g, `${size}x${size}`)
    .replace(/500x500/g, size >= 500 ? '500x500' : `${size}x${size}`);
}

type ArtworkLike = {
  cover?: string;
  coverUrl?: string;
  image?: string;
  artwork?: string;
  albumArt?: string;
  thumbnail?: string;
  tracks?: Array<{
    cover?: string;
    coverUrl?: string;
    image?: string;
    artwork?: string;
    albumArt?: string;
    thumbnail?: string;
  }>;
} | null | undefined;

function pickValidArtworkUrl(candidate: unknown): string {
  if (typeof candidate !== 'string') return '';
  const trimmed = candidate.trim();
  if (!trimmed || trimmed === DEFAULT_ALBUM_ART) return '';
  return trimmed;
}

/**
 * Single normalized cover-art lookup across tracks, albums, playlists, and mix objects.
 * Checks fields in priority order and returns '' when no real cover URL exists.
 */
export function getTrackArtwork(item: ArtworkLike): string {
  if (!item) return '';
  const firstTrack = Array.isArray(item.tracks) ? item.tracks[0] : undefined;
  const candidates = [
    item.cover,
    item.coverUrl,
    item.image,
    item.artwork,
    item.albumArt,
    item.thumbnail,
    firstTrack?.cover,
    firstTrack?.image,
    firstTrack?.coverUrl,
    firstTrack?.artwork,
    firstTrack?.albumArt,
    firstTrack?.thumbnail,
  ];
  for (const c of candidates) {
    const valid = pickValidArtworkUrl(c);
    if (valid) return valid;
  }
  return '';
}

/**
 * Only rewrites known CDN size tokens to verified valid square sizes.
 * Leaves all other valid URLs completely untouched so images never 404.
 */
export function getSizedArtworkUrl(url: string | undefined, size: number): string {
  if (!url) return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (trimmed === DEFAULT_ALBUM_ART || trimmed.startsWith('data:') || trimmed.startsWith('/')) {
    return trimmed;
  }

  // iTunes / Apple Music (mzstatic.com): verified valid sizes are 100, 300, 600
  if (/mzstatic\.com/i.test(trimmed)) {
    const valid = size <= 120 ? 100 : size <= 350 ? 300 : 600;
    return trimmed.replace(/\/\d{2,4}x\d{2,4}bb\.(jpg|jpeg|webp|png)/i, `/${valid}x${valid}bb.$1`);
  }

  // JioSaavn (saavncdn.com): verified valid sizes are 50x50, 150x150, 500x500
  if (/saavncdn\.com/i.test(trimmed)) {
    const valid = size <= 150 ? '150x150' : '500x500';
    return trimmed.replace(/(50x50|150x150|500x500)(?=\.(jpg|jpeg|webp|png)|$|\?)/i, valid);
  }

  // Deezer (dzcdn.net): verified valid sizes are 56, 250, 500, 1000
  if (/dzcdn\.net/i.test(trimmed)) {
    const valid = size <= 80 ? 56 : size <= 320 ? 250 : size <= 600 ? 500 : 1000;
    return trimmed.replace(/\/(\d{2,4}x\d{2,4})-(\d{2})\.(jpg|jpeg|webp|png)/i, `/${valid}x${valid}-$2.$3`);
  }

  // Unknown CDN / Spotify / YouTube / Wikipedia — keep exact valid URL untouched
  return trimmed;
}

export function generateRoomCode(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}
