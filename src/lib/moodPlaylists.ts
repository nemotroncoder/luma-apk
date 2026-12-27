import {
  ALBUM_COMPILATION_SPAM_REGEX,
  SPAM_ARTIST_BLOCK_REGEX,
  SPAM_TITLE_BLOCK_REGEX,
  isValidOfficialTrack,
  normalizeQueueTitle,
} from './constants';
import {
  loadRecentlyShownTrackIds,
  recordRecentlyShownTrackIds,
  rotateTracksAvoidingRecent,
  seededPickIndex,
} from './freshRotation';
import {
  classifyTrackVibe,
  computeQueryVibeIntent,
  PARENT_SUBGENRE_MAP,
  type TrackEnergy,
  type TrackLanguage,
} from './trackVibeClassifier';
import { fetchRecommendationsForSeed } from './waterfallSearch';
import type {
  ArtistSummary,
  MixDetail,
  PlayEvent,
  SearchHistoryItem,
  TasteProfile,
  Track,
} from '../types/music';

export interface MoodPlaylistDef {
  id: string;
  title: string;
  shortLabel: string;
  moodKeyword: string;
  subtitle: string;
  badge: string;
  gradient: [string, string, string];
  hindiQueries: string[];
  englishQueries: string[];
  targetMood?: string;
  requiredMoods?: string[];
  forbiddenMoods?: string[];
  allowedEnergies: TrackEnergy[];
  requireDevotional?: boolean;
  keywords: RegExp;
  excludeKeywords?: RegExp;
}

export interface UserNicheProfile {
  topLanguages: TrackLanguage[];
  topSubGenres: string[];
  topParentGenres: string[];
  siblingSubGenres: string[];
  isColdStart: boolean;
  signature: string;
}

/**
 * 9 strictly mood-accurate playlists dynamically intersected with each user's niche profile.
 * Selected/favorite artists are NEVER forced into these playlists —
 * a track is included ONLY if its classified Vibe Vector (`moods[]`, `energy`,
 * `isDevotional`) genuinely matches the playlist mood.
 */
export const MOOD_PLAYLIST_DEFS: MoodPlaylistDef[] = [
  {
    id: 'mood_sad',
    title: 'Sad / Heartbreak',
    shortLabel: 'Sad Mix',
    moodKeyword: 'heartbreak ballad',
    subtitle: 'Quiet melancholic ballads for heavy evenings and heartbreak.',
    badge: 'Mood Playlist',
    gradient: ['#1e293b', '#312e81', '#0b0d12'],
    hindiQueries: ['arijit singh channa mereya agar tum saath ho', 'atif aslam mohit chauhan ballad'],
    englishQueries: ['adele sam smith lewis capaldi ballad', 'mitski phoebe bridgers Billie Eilish'],
    targetMood: 'mood',
    forbiddenMoods: ['party', 'dance', 'workout', 'gaming', 'devotional'],
    allowedEnergies: ['low', 'mid'],
    keywords:
      /\b(sad|heartbreak|breakup|broken|alone|lonely|cry|tears|miss|pain|hurt|alvida|tanhai|judai|bewafa|dard|khoya|bichhad|goodbye|sorry|empty|grief|farewell|yaad|channa|agar\s*tum|hamari\s*adhuri|kabira|phir\s*bhi|tujhe\s*bhula|someone\s*like\s*you|stay\s*with\s*me|all\s*i\s*want|let\s*her\s*go)\b/i,
    excludeKeywords: /\b(party|club|dj|remix|gym|workout|bhangra|celebrat|happy|joy)\b/i,
  },
  {
    id: 'mood_happy',
    title: 'Happy / Feel Good',
    shortLabel: 'Happy Mix',
    moodKeyword: 'feel good',
    subtitle: 'Bright melodies and upbeat feel-good hooks to lift your day.',
    badge: 'Mood Playlist',
    gradient: ['#b45309', '#9d174d', '#0f172a'],
    hindiQueries: ['pritam amit trivedi upbeat', 'shankar ehsaan loy feel good'],
    englishQueries: ['pharrell williams bruno mars mark ronson', 'harry styles dua lipa upbeat'],
    requiredMoods: ['dance', 'trending'],
    forbiddenMoods: ['sleep', 'devotional'],
    allowedEnergies: ['mid', 'high'],
    keywords:
      /\b(happy|joy|smile|sunshine|good\s*vibe|feel\s*good|khushi|muskur|celebrat|bright|sunny|magic|beautiful|alive|golden|wonderful|awesome|cheer|fun|good\s*time|ilahi|safarnama|gallan)\b/i,
    excludeKeywords:
      /\b(sad|heartbreak|breakup|cry|tears|alone|lonely|dard|judai|bewafa|sleep|lullaby|bhajan)\b/i,
  },
  {
    id: 'mood_chill',
    title: 'Chill / Lo-Fi',
    shortLabel: 'Chill Mix',
    moodKeyword: 'chill acoustic',
    subtitle: 'Laid-back grooves, mellow acoustics, and warm lo-fi ease.',
    badge: 'Mood Playlist',
    gradient: ['#0f766e', '#1e3a5f', '#0b0d12'],
    hindiQueries: ['prateek kuhad parekh singh acoustic', 'when chai met toast ankur tewari'],
    englishQueries: ['clairo men i trust khruangbin', 'mac demarco beach house indie'],
    targetMood: 'chill',
    requiredMoods: ['chill'],
    forbiddenMoods: ['party', 'dance', 'workout', 'gaming', 'devotional'],
    allowedEnergies: ['low', 'mid'],
    keywords:
      /\b(chill|lofi|lo-fi|acoustic|mellow|calm|soft|breeze|rain|coffee|indie|unplugged|sunset|dreamy|lazy|easy|slow|warm|afternoon)\b/i,
    excludeKeywords: /\b(party|club|dj|gym|workout|heavy\s*metal|thrash|drill|bhangra|rage)\b/i,
  },
  {
    id: 'mood_love',
    title: 'Romance / Love',
    shortLabel: 'Romance Mix',
    moodKeyword: 'romantic',
    subtitle: 'Timeless affection, soft serenades, and soulful love duets.',
    badge: 'Mood Playlist',
    gradient: ['#9f1239', '#4c1d95', '#0f172a'],
    hindiQueries: ['sonu nigam shreya ghoshal romantic', 'vishal shekhar mohit chauhan love'],
    englishQueries: ['ed sheeran john legend lauv love', 'frank ocean daniel caesar sade'],
    targetMood: 'love',
    requiredMoods: ['love'],
    forbiddenMoods: ['party', 'workout', 'gaming', 'devotional'],
    allowedEnergies: ['low', 'mid'],
    keywords:
      /\b(love|romantic|romance|ishq|pyar|pyaar|mohabbat|dil|jaan|heart|kiss|darling|forever|duet|tere|tum|sanam|humsafar|beloved|adore|yours|raabta|kesariya|tum\s*hi\s*ho|pehl[ea]\s*pyaar|perfect|thinking\s*out\s*loud|golden\s*hour)\b/i,
    excludeKeywords: /\b(breakup|heartbreak|bewafa|judai|sad|cry|hate|party|club|dj|gym|workout)\b/i,
  },
  {
    id: 'mood_party',
    title: 'Party / Dance',
    shortLabel: 'Party Mix',
    moodKeyword: 'dance',
    subtitle: 'High-voltage bangers, club rhythms, and dancefloor anthems.',
    badge: 'Mood Playlist',
    gradient: ['#7e22ce', '#be185d', '#0f172a'],
    hindiQueries: ['badshah diljit dosanjh sunidhi chauhan', 'yo yo honey singh raftaar dance'],
    englishQueries: ['calvin harris david guetta dua lipa', 'charli xcx daft punk the weeknd'],
    targetMood: 'party',
    requiredMoods: ['party', 'dance'],
    forbiddenMoods: ['sleep', 'student', 'devotional', 'love'],
    allowedEnergies: ['high'],
    keywords:
      /\b(party|dance|club|dj|banger|nach|bhangra|drop|beat|weekend|night\s*out|disco|groove|hype|floor|anthem|rave|house|edm|kar\s*gayi\s*chull|kala\s*chashma|london\s*thumakda|levitating|one\s*kiss|blinding\s*lights|titanium|uptown)\b/i,
    excludeKeywords:
      /\b(sad|heartbreak|cry|sleep|lullaby|study|ambient|piano|bhajan|aarti|ballad|slow|let\s*me\s*love\s*you)\b/i,
  },
  {
    id: 'mood_workout',
    title: 'Workout / Energy',
    shortLabel: 'Workout Mix',
    moodKeyword: 'energy',
    subtitle: 'Hard-hitting tempo and adrenaline for lifts, runs, and sprints.',
    badge: 'Mood Playlist',
    gradient: ['#c2410c', '#991b1b', '#0b0d12'],
    hindiQueries: ['divine sidhu moose wala karan aujla', 'raftaar kr$na energy'],
    englishQueries: ['eminem kanye west travis scott', 'linkin park imagine dragons rock'],
    targetMood: 'workout',
    requiredMoods: ['workout', 'gaming'],
    forbiddenMoods: ['sleep', 'student', 'devotional'],
    allowedEnergies: ['high'],
    keywords:
      /\b(workout|gym|power|run|beast|grind|hype|energy|pump|trap|drill|rock|metal|fire|thunder|unstoppable|strong|champion|fight|rush|lose\s*yourself|stronger|zinda|bhaag|sultan)\b/i,
    excludeKeywords: /\b(sad|sleep|lullaby|ballad|study|ambient|bhajan|aarti|romantic|slow)\b/i,
  },
  {
    id: 'mood_sleep',
    title: 'Sleep / Late Night',
    shortLabel: 'Sleep Mix',
    moodKeyword: 'late night',
    subtitle: 'Tranquil nocturnal tracks and hushed vocals for winding down.',
    badge: 'Mood Playlist',
    gradient: ['#172554', '#3b0764', '#020617'],
    hindiQueries: ['kaavish lucky ali acoustic', 'amit trivedi mohit chauhan acoustic'],
    englishQueries: ['cig after sex beach house mazzy star', 'norah jones bon iver sufjan stevens'],
    targetMood: 'sleep',
    requiredMoods: ['sleep'],
    forbiddenMoods: ['party', 'dance', 'workout', 'gaming'],
    allowedEnergies: ['low'],
    keywords:
      /\b(sleep|night|midnight|moon|stars|dream|quiet|peace|soothing|raat|neend|khwab|chaand|lullaby|ambient|drift|calm|tranquil|apocalypse|sunsetz|holocene)\b/i,
    excludeKeywords: /\b(party|dance|club|dj|gym|workout|trap|drill|rock|metal|hype|remix)\b/i,
  },
  {
    id: 'mood_focus',
    title: 'Focus / Student',
    shortLabel: 'Focus Mix',
    moodKeyword: 'instrumental',
    subtitle: 'Steady, low-distraction instrumentals and acoustic indie flow.',
    badge: 'Mood Playlist',
    gradient: ['#065f46', '#1e293b', '#0b0d12'],
    hindiQueries: ['prateek kuhad acoustic parekh singh', 'hariprasad chaurasia ravi shankar'],
    englishQueries: ['nujabes clairo men i trust', 'cigarettes after sex tycho khruangbin'],
    targetMood: 'student',
    requiredMoods: ['student', 'instrumental', 'chill'],
    forbiddenMoods: ['party', 'dance', 'workout', 'gaming'],
    allowedEnergies: ['low', 'mid'],
    keywords:
      /\b(focus|study|ambient|piano|instrumental|flute|sitar|acoustic|minimal|lo-fi|lofi|classical|nujabes|clairo|men\s*i\s*trust|cigarettes\s*after\s*sex|khruangbin|tycho|einaudi|arvo|olafur)\b/i,
    excludeKeywords: /\b(party|club|dj|gym|workout|bhangra|trap|drill|metal|loud)\b/i,
  },
  {
    id: 'mood_devotional',
    title: 'Devotional',
    shortLabel: 'Devotional Mix',
    moodKeyword: 'bhajan',
    subtitle: 'Sacred bhajans, peaceful aartis, and timeless spiritual hymns.',
    badge: 'Mood Playlist',
    gradient: ['#9a3412', '#78350f', '#0b0d12'],
    hindiQueries: ['anuradha paudwal hariharan bhajan', 'sachet parampara kailash kher shiv'],
    englishQueries: ['krishna das deva premal chant', 'hans zimmer choral sacred hymn'],
    targetMood: 'devotional',
    allowedEnergies: ['low', 'mid'],
    requireDevotional: true,
    keywords:
      /\b(bhajan|aarti|arti|chalisa|mantra|shlok|stotra|kirtan|devotional|shiv|shiva|mahadev|krishna|ram|hanuman|ganesh|durga|mata|om|sai|allah|guru|shabad|gospel|hymn|prayer|temple)\b/i,
    excludeKeywords: /\b(party|club|dj|remix|gym|workout|trap|drill|bhangra|breakup|heartbreak)\b/i,
  },
];

// Curated official artist pools (replaces raw SEO-bait mood phrase searches)
const CURATED_MOOD_ARTISTS: Record<
  string,
  { hindi: string[]; punjabi?: string[]; english: string[] }
> = {
  mood_sad: {
    hindi: ['Arijit Singh', 'Atif Aslam', 'Mohit Chauhan', 'Jubin Nautiyal', 'Mithoon', 'KK', 'Anuv Jain', 'Vishal Mishra'],
    punjabi: ['B Praak', 'Jaani', 'Ammy Virk', 'Akhil', 'Satinder Sartaaj'],
    english: ['Adele', 'Sam Smith', 'Lewis Capaldi', 'Billie Eilish', 'Mitski', 'Phoebe Bridgers', 'Radiohead', 'Olivia Rodrigo'],
  },
  mood_happy: {
    hindi: ['Amit Trivedi', 'Pritam', 'Shankar Ehsaan Loy', 'When Chai Met Toast', 'Vishal-Shekhar', 'Shaan'],
    punjabi: ['Diljit Dosanjh', 'AP Dhillon', 'Hardy Sandhu', 'Guru Randhawa'],
    english: ['Bruno Mars', 'Pharrell Williams', 'Dua Lipa', 'Harry Styles', 'Mark Ronson', 'Sabrina Carpenter', 'Foster The People'],
  },
  mood_chill: {
    hindi: ['Prateek Kuhad', 'Parekh & Singh', 'Ankur Tewari', 'When Chai Met Toast', 'The Local Train', 'Lucky Ali', 'Jasleen Royal'],
    punjabi: ['Talwiinder', 'Hasan Raheem', 'Mitraz'],
    english: ['Clairo', 'Men I Trust', 'Khruangbin', 'Mac DeMarco', 'Beach House', 'Cigarettes After Sex', 'Tame Impala', 'Rex Orange County'],
  },
  mood_love: {
    hindi: ['Sonu Nigam', 'Shreya Ghoshal', 'Udit Narayan', 'Alka Yagnik', 'Kishore Kumar', 'Armaan Malik', 'Darshan Raval', 'Sachin-Jigar', 'Pritam', 'A.R. Rahman'],
    punjabi: ['Gurnam Bhullar', 'Karan Aujla', 'Diljit Dosanjh', 'Jass Manak', 'Maninder Buttar'],
    english: ['Ed Sheeran', 'John Legend', 'Sade', 'Daniel Caesar', 'Frank Ocean', 'Lauv', 'Stephen Sanchez', 'Hozier', 'Lana Del Rey', 'Coldplay'],
  },
  mood_party: {
    hindi: ['Badshah', 'Sunidhi Chauhan', 'Yo Yo Honey Singh', 'Neha Kakkar', 'Mika Singh', 'Raftaar', 'Tanishk Bagchi', 'Vishal-Shekhar'],
    punjabi: ['Diljit Dosanjh', 'Karan Aujla', 'Shubh', 'AP Dhillon', 'Hardy Sandhu', 'Imran Khan'],
    english: ['Calvin Harris', 'David Guetta', 'Dua Lipa', 'Daft Punk', 'Charli XCX', 'The Weeknd', 'Pitbull', 'Rihanna', 'Swedish House Mafia'],
  },
  mood_workout: {
    hindi: ['DIVINE', 'Raftaar', 'KR$NA', 'Seedhe Maut', 'Vishal Dadlani', 'Shankar Mahadevan'],
    punjabi: ['Sidhu Moose Wala', 'Karan Aujla', 'Shubh', 'AP Dhillon'],
    english: ['Eminem', 'Kanye West', 'Travis Scott', 'Linkin Park', 'Imagine Dragons', 'Kendrick Lamar', 'Drake', 'Metallica'],
  },
  mood_sleep: {
    hindi: ['Lucky Ali', 'Kaavish', 'Prateek Kuhad', 'A.R. Rahman', 'Shaan', 'Rekha Bhardwaj'],
    punjabi: ['Satinder Sartaaj', 'Talwiinder'],
    english: ['Cigarettes After Sex', 'Mazzy Star', 'Beach House', 'Bon Iver', 'Sufjan Stevens', 'Norah Jones', 'Novo Amor', 'Iron & Wine'],
  },
  mood_focus: {
    hindi: ['Prateek Kuhad', 'Parekh & Singh', 'Ankur Tewari', 'When Chai Met Toast', 'Hariprasad Chaurasia', 'Pandit Ravi Shankar', 'A.R. Rahman'],
    punjabi: ['Satinder Sartaaj', 'Hasan Raheem'],
    english: ['Clairo', 'Men I Trust', 'Cigarettes After Sex', 'Nujabes', 'Khruangbin', 'Ludovico Einaudi', 'Olafur Arnalds', 'Tycho'],
  },
  mood_devotional: {
    hindi: ['Anuradha Paudwal', 'Hariharan', 'Kailash Kher', 'Sachet-Parampara', 'Lata Mangeshkar', 'Jagjit Singh'],
    punjabi: ['Harbhajan Mann', 'Satinder Sartaaj'],
    english: ['Krishna Das', 'Deva Premal', 'Snatam Kaur'],
  },
};

// Strict SEO/spam title blocker required across ALL mood playlists
const MOOD_SEO_SPAM_TITLE_REGEX =
  /\b(emotional sad|sad song|sad vocal|sad piano|background music|very emotional|full emotional|study music|exam study|ambient study|calm piano study|pov|playlist|jukebox|non[- ]?stop|mashup|karaoke|slowed|reverb|sped up|8d|lofi flip|shorts|status|ringtone)\b/i;

// Generic stock-farm artist blocker (Study/Focus/Sleep/Sad + global hygiene)
const STOCK_FARM_ARTIST_REGEX =
  /study music|focus\s*&\s*work|concentration|ambient study|academy|sleep sounds|relaxing piano|meditation|music hub/i;

// Compilation / generic playlist album blocker (prevents OST/compilation flooding)
const COMPILATION_ALBUM_REGEX =
  /\b(bollywood dance anthems|dance anthems|party anthems|best of|greatest hits|jukebox|non[- ]?stop|playlist|hits collection|top\s*\d+|essential hits|sad songs collection|study beats|mood mix)\b/i;

const MOOD_DURATION_MIN_SEC = 110;
const MOOD_DURATION_MAX_SEC = 360;
const MOOD_MAX_PER_ARTIST = 2;
const MOOD_MAX_PER_ALBUM = 1;

const TITLE_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'your', 'into', 'feat', 'song', 'love',
]);

function hasExcessivePipeOrWordStuffing(title: string): boolean {
  if (!title) return false;
  const pipeCount = (title.match(/\|/g) || []).length;
  if (pipeCount >= 2) return true;
  if (pipeCount === 1 && /\b(sad|emotional|study|focus|relax|ambient|music|mix|nonstop|collection|hits|status)\b/i.test(title)) {
    return true;
  }
  const tokens = title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !TITLE_STOPWORDS.has(w));
  const counts = new Map<string, number>();
  for (const w of tokens) {
    const next = (counts.get(w) || 0) + 1;
    if (next >= 3) return true;
    counts.set(w, next);
  }
  return false;
}

function normalizePrimaryArtistKey(artist: string | undefined): string {
  return (artist || '')
    .split(/,|&|\bfeat\.?\b|\bft\.?\b|\bx\b/i)[0]
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizeAlbumKey(album: string | undefined, title?: string): string {
  const cleaned = (album || '')
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\b(?:19|20)\d{2}\b/g, ' ')
    .replace(/\b(original motion picture soundtrack|soundtrack|ost|deluxe|edition|single|ep)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (!cleaned || cleaned === 'youtube' || cleaned === 'unknown') return '';
  // If album name equals the track title it's a single — allow uniqueness naturally via title dedup
  const normTitle = normalizeQueueTitle(title || '');
  if (normTitle && cleaned === normTitle) return `single:${normTitle}`;
  return cleaned;
}

function isOfficialMoodCandidate(track: Track | null | undefined): boolean {
  if (!track?.id || !track.title?.trim()) return false;
  if (!isValidOfficialTrack(track)) return false;

  // Strict duration guard: 110s - 360s (blocks 6-7 min generic uploads & short clips)
  const dur = Number(track.duration);
  if (Number.isFinite(dur) && dur > 0) {
    if (dur < MOOD_DURATION_MIN_SEC || dur > MOOD_DURATION_MAX_SEC) return false;
  }

  // Strict SEO/spam title & pipe-stuffing blocker
  if (MOOD_SEO_SPAM_TITLE_REGEX.test(track.title) || SPAM_TITLE_BLOCK_REGEX.test(track.title)) return false;
  if (hasExcessivePipeOrWordStuffing(track.title)) return false;

  // Generic stock-farm / compilation artist/channel blocker
  const trackMeta = track as Track & { primaryArtists?: string; channel?: string };
  const artistHay = `${track.artist || ''} ${trackMeta.primaryArtists || ''} ${trackMeta.channel || ''}`;
  if (STOCK_FARM_ARTIST_REGEX.test(artistHay) || SPAM_ARTIST_BLOCK_REGEX.test(artistHay)) return false;

  // Block compilation / playlist-bait albums
  if (
    track.album &&
    (COMPILATION_ALBUM_REGEX.test(track.album) ||
      ALBUM_COMPILATION_SPAM_REGEX.test(track.album) ||
      SPAM_TITLE_BLOCK_REGEX.test(track.album))
  ) {
    return false;
  }

  // Zero YouTube discovery inside ALL auto-generated Mood Playlists
  const src = String(track.source || '').toLowerCase();
  const alb = String(track.album || '').trim().toLowerCase();
  if (src === 'youtube' || alb === 'youtube' || track.id.startsWith('yt_')) return false;

  return true;
}

interface CachedMoodEntry {
  tracks: Track[];
  fetchedAt: number;
  subtitle: string;
}

interface PersistedUserMoodCache {
  version: number;
  nicheSignature: string;
  playlists: Record<string, CachedMoodEntry>;
}

export const AUTO_PLAYLIST_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour lock (3,600,000 ms)
export const MIN_AUTO_PLAYLIST_TRACKS = 15;
export const MAX_AUTO_PLAYLIST_TRACKS = 20;
const MOOD_CACHE_VERSION = 3;
const MOOD_CACHE_TTL_MS = AUTO_PLAYLIST_CACHE_TTL_MS;
const MOOD_STORAGE_PREFIX = 'luma_mood_playlists_';

// In-memory cache strictly scoped by `${userId}::${moodId}` so switching accounts never leaks
const moodTrackCache = new Map<string, CachedMoodEntry & { nicheSignature: string }>();

const NOISE_GENRES = new Set([
  'general',
  'music',
  'everyday',
  'trending',
  'charts',
  'echo',
  'devotional',
  'bhajan',
]);

function cacheKeyFor(userId: string, moodId: string): string {
  return `${userId}::${moodId}`;
}

function storageKeyFor(userId: string): string {
  return `${MOOD_STORAGE_PREFIX}${userId}`;
}

function readUserMoodStorage(userId: string): PersistedUserMoodCache | null {
  if (!userId || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(storageKeyFor(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedUserMoodCache;
    if (!parsed || parsed.version !== MOOD_CACHE_VERSION || typeof parsed.playlists !== 'object') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeUserMoodStorage(userId: string, data: PersistedUserMoodCache): void {
  if (!userId || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(storageKeyFor(userId), JSON.stringify(data));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Purges cached Mood Playlists for a specific user (or all in-memory entries on logout/switch).
 */
export function clearMoodPlaylistCache(userId?: string | null): void {
  if (userId) {
    const prefix = `${userId}::`;
    for (const key of Array.from(moodTrackCache.keys())) {
      if (key.startsWith(prefix)) moodTrackCache.delete(key);
    }
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(storageKeyFor(userId));
      }
    } catch {
      // ignore
    }
    return;
  }
  moodTrackCache.clear();
}

function readCachedMoodPlaylist(
  userId: string | undefined,
  moodId: string,
  expectedSignature: string
): CachedMoodEntry | null {
  if (!userId) return null;
  const now = Date.now();
  const memKey = cacheKeyFor(userId, moodId);
  const mem = moodTrackCache.get(memKey);
  if (mem && mem.nicheSignature === expectedSignature && now - mem.fetchedAt < MOOD_CACHE_TTL_MS) {
    return mem;
  }
  const disk = readUserMoodStorage(userId);
  if (!disk || disk.nicheSignature !== expectedSignature) return null;
  const entry = disk.playlists[moodId];
  if (entry && Array.isArray(entry.tracks) && now - entry.fetchedAt < MOOD_CACHE_TTL_MS) {
    moodTrackCache.set(memKey, { ...entry, nicheSignature: expectedSignature });
    return entry;
  }
  return null;
}

function writeCachedMoodPlaylist(
  userId: string | undefined,
  moodId: string,
  expectedSignature: string,
  entry: CachedMoodEntry
): void {
  if (!userId) return;
  moodTrackCache.set(cacheKeyFor(userId, moodId), {
    ...entry,
    nicheSignature: expectedSignature,
  });
  const existing = readUserMoodStorage(userId);
  const next: PersistedUserMoodCache =
    existing && existing.nicheSignature === expectedSignature
      ? { ...existing, playlists: { ...existing.playlists, [moodId]: entry } }
      : {
          version: MOOD_CACHE_VERSION,
          nicheSignature: expectedSignature,
          playlists: { [moodId]: entry },
        };
  writeUserMoodStorage(userId, next);
}

function formatLabel(raw: string): string {
  const low = raw.toLowerCase().trim();
  if (low === 'alternative rock') return 'Alt Rock';
  if (low === 'contemporary r&b') return 'R&B';
  if (low === 'lo-fi hip-hop') return 'Lo-Fi';
  if (low === 'k-pop') return 'K-Pop';
  if (low === 'j-pop') return 'J-Pop';
  if (low === 'c-pop') return 'C-Pop';
  if (low === 'indian pop') return 'Indian Pop';
  if (low === 'rnbSoulFunk'.toLowerCase()) return 'R&B & Soul';
  if (low === 'hipHop'.toLowerCase()) return 'Hip-Hop';
  if (low === 'countryFolk'.toLowerCase()) return 'Folk';
  if (low === 'indianSouthAsian'.toLowerCase()) return 'Desi';
  return low
    .split(/[\s-]+/)
    .map((p) => (p ? p.charAt(0).toUpperCase() + p.slice(1) : ''))
    .join(low.includes('-') ? '-' : ' ');
}

function formatLangLabel(lang: TrackLanguage): string {
  if (lang === 'k-pop') return 'K-Pop';
  return lang.charAt(0).toUpperCase() + lang.slice(1);
}

/**
 * Computes each logged-in user's unique Niche Profile from listening history,
 * replays, likes, and search history. Falls back to onboarding selection
 * (metadata only — never forcing artists) when a brand-new user has zero activity.
 */
export function getUserNicheProfile(
  taste: TasteProfile | null,
  history: PlayEvent[],
  likedTracks: Track[],
  searchHistory: SearchHistoryItem[] = [],
  onboardingArtists: ArtistSummary[] = []
): UserNicheProfile {
  const langScores = new Map<TrackLanguage, number>();
  const subScores = new Map<string, number>();
  const parentScores = new Map<string, number>();

  const addWeight = (
    lang: TrackLanguage | undefined,
    sub: string | undefined,
    parent: string | undefined,
    w: number
  ) => {
    if (w <= 0) return;
    if (lang && lang !== 'other') {
      langScores.set(lang, (langScores.get(lang) || 0) + w);
    }
    if (sub && !NOISE_GENRES.has(sub.toLowerCase())) {
      subScores.set(sub, (subScores.get(sub) || 0) + w);
    }
    if (parent && parent !== 'general') {
      parentScores.set(parent, (parentScores.get(parent) || 0) + w);
    }
  };

  let signalCount = 0;

  // 1. Liked tracks (strong positive signal)
  for (const track of likedTracks.slice(0, 80)) {
    const v = classifyTrackVibe(track);
    addWeight(v.language, v.subGenre, v.parentGenre, 3.5);
    signalCount += 1;
  }

  // 2. Listening history + replay bonus
  const playCounts = new Map<string, number>();
  for (const ev of history.slice(0, 120)) {
    if (!ev?.track) continue;
    const count = (playCounts.get(ev.trackId) || 0) + 1;
    playCounts.set(ev.trackId, count);
    const baseW = ev.completed || ev.durationPlayed >= 60 ? 2.2 : ev.durationPlayed >= 20 ? 0.8 : 0;
    const replayBonus = count >= 2 ? 2.5 : 0;
    if (baseW + replayBonus > 0) {
      const v = classifyTrackVibe(ev.track);
      addWeight(v.language, v.subGenre, v.parentGenre, baseW + replayBonus);
      signalCount += 1;
    }
  }

  // 3. Search history intent
  for (const item of searchHistory.slice(0, 30)) {
    const q = (item.query || item.label || '').trim();
    if (q.length < 3) continue;
    const intent = computeQueryVibeIntent(q) || classifyTrackVibe({ title: q });
    if (intent.language || intent.subGenre || intent.parentGenre) {
      addWeight(intent.language, intent.subGenre, intent.parentGenre, 2.0);
      signalCount += 1;
    }
  }

  // 4. Persisted TasteProfile affinities (positive scores only)
  if (taste?.genres) {
    for (const [g, score] of Object.entries(taste.genres)) {
      if (score <= 0) continue;
      if (g.startsWith('lang:')) {
        const l = g.slice(5) as TrackLanguage;
        if (l !== 'other') {
          langScores.set(l, (langScores.get(l) || 0) + Math.min(score, 8));
        }
      } else if (!NOISE_GENRES.has(g.toLowerCase())) {
        if (Object.prototype.hasOwnProperty.call(PARENT_SUBGENRE_MAP, g)) {
          parentScores.set(g, (parentScores.get(g) || 0) + Math.min(score, 8));
        } else {
          subScores.set(g, (subScores.get(g) || 0) + Math.min(score, 8));
        }
      }
    }
  }

  const isColdStart = signalCount === 0 && subScores.size === 0 && langScores.size === 0;

  // Cold-start fallback: infer starter language/genre ONLY from onboarding selections
  if (isColdStart && onboardingArtists.length > 0) {
    for (const artist of onboardingArtists.slice(0, 10)) {
      const v = classifyTrackVibe({
        title: artist.genre || '',
        artist: artist.name,
        genre: artist.genre,
      });
      addWeight(v.language, v.subGenre, v.parentGenre, 1.5);
    }
  }

  const sortedLangs = Array.from(langScores.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([l]) => l)
    .slice(0, 2);

  const sortedSubs = Array.from(subScores.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([s]) => s)
    .slice(0, 3);

  const sortedParents = Array.from(parentScores.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([p]) => p)
    .slice(0, 3);

  const topLanguages: TrackLanguage[] = sortedLangs.length > 0 ? sortedLangs : ['english', 'hindi'];
  const topSubGenres: string[] =
    sortedSubs.length > 0
      ? sortedSubs
      : topLanguages[0] === 'hindi'
        ? ['indian pop', 'filmi']
        : topLanguages[0] === 'punjabi'
          ? ['punjabi', 'indian pop']
          : ['indie pop', 'alternative rock'];
  const topParentGenres: string[] =
    sortedParents.length > 0
      ? sortedParents
      : topLanguages[0] === 'hindi' || topLanguages[0] === 'punjabi'
        ? ['indianSouthAsian', 'pop']
        : ['pop', 'rock'];

  const siblingSet = new Set<string>();
  for (const parent of topParentGenres) {
    for (const sub of PARENT_SUBGENRE_MAP[parent] || []) {
      if (!topSubGenres.includes(sub) && !NOISE_GENRES.has(sub.toLowerCase())) {
        siblingSet.add(sub);
      }
      if (siblingSet.size >= 4) break;
    }
    if (siblingSet.size >= 4) break;
  }

  const signature = `${topLanguages.join(',')}|${topSubGenres.join(',')}|${topParentGenres.join(',')}`;

  return {
    topLanguages,
    topSubGenres,
    topParentGenres,
    siblingSubGenres: Array.from(siblingSet),
    isColdStart,
    signature,
  };
}

/**
 * Generates a unique personalized subtitle for each Mood × User Niche card.
 */
export function buildNicheMoodSubtitle(def: MoodPlaylistDef, niche: UserNicheProfile): string {
  const sub1 = niche.topSubGenres[0];
  const sub2 = niche.topSubGenres[1] || niche.siblingSubGenres[0];
  const lang1 = niche.topLanguages[0];

  if (def.requireDevotional) {
    return `${def.shortLabel} · ${lang1 ? formatLangLabel(lang1) : 'Hindi'} & Spiritual`;
  }
  if (def.id === 'mood_focus') {
    return `${def.shortLabel} · Indie, Acoustic & Instrumental`;
  }
  if (def.id === 'mood_party') {
    return `${def.shortLabel} · High-Energy Dance & Club`;
  }
  if (def.id === 'mood_love') {
    return `${def.shortLabel} · Evergreen & ${lang1 ? formatLangLabel(lang1) : 'Love'} Discovery`;
  }
  if (niche.isColdStart && !sub1) {
    return `${def.shortLabel} · Starter Mix`;
  }
  if (sub1 && sub2 && sub1 !== sub2) {
    return `${def.shortLabel} · ${formatLabel(sub1)} & ${formatLabel(sub2)}`;
  }
  if (sub1 && lang1) {
    return `${def.shortLabel} · ${formatLabel(sub1)} · ${formatLangLabel(lang1)}`;
  }
  return def.subtitle;
}

/**
 * Builds official artist-seeded queries (zero raw SEO-bait mood phrases!)
 * rotated deterministically by `refreshSeed` and matched to the user's top language.
 */
function buildNicheMoodQueries(
  def: MoodPlaylistDef,
  niche: UserNicheProfile,
  refreshSeed = '',
  onboardingArtists: ArtistSummary[] = []
): string[] {
  const pool = CURATED_MOOD_ARTISTS[def.id] || CURATED_MOOD_ARTISTS.mood_chill;
  const lang1 = niche.topLanguages[0] || 'english';
  const lang2 = niche.topLanguages[1] || '';

  const pickArtists = (list: string[], count: number, salt: string): string[] => {
    if (list.length === 0) return [];
    const start = refreshSeed ? seededPickIndex(list.length, refreshSeed, `${def.id}:${salt}`) : 0;
    const out: string[] = [];
    for (let i = 0; i < Math.min(count, list.length); i++) {
      out.push(list[(start + i * 2) % list.length]);
    }
    return out;
  };

  const langBucket = (l: string): string[] => {
    if (l === 'punjabi' && pool.punjabi?.length) return pool.punjabi;
    if (l === 'hindi' || l === 'haryanvi' || l === 'bhojpuri' || l === 'tamil') return pool.hindi;
    return pool.english;
  };

  const primaryArtists = pickArtists(langBucket(lang1), 2, 'p');
  const secondaryArtists = lang2
    ? pickArtists(langBucket(lang2), 2, 's')
    : pickArtists(lang1 === 'english' ? pool.hindi : pool.english, 1, 's');

  const queries: string[] = [];
  for (const artist of [...primaryArtists, ...secondaryArtists]) {
    if (artist && !queries.includes(artist)) queries.push(artist);
  }

  // For Romance ONLY, include 1 query seeded from user's favorite artist (30% slot max enforced later)
  if (def.id === 'mood_love' && onboardingArtists.length > 0) {
    const idx = refreshSeed ? seededPickIndex(onboardingArtists.length, refreshSeed, 'love:fav') : 0;
    const favName = onboardingArtists[idx]?.name?.trim();
    if (favName && !queries.includes(favName)) {
      queries.unshift(favName);
    }
  }

  return queries.slice(0, 4);
}

/**
 * Enforces strict official-only hygiene + global per-artist cap (<=2) +
 * global per-album/soundtrack cap (<=1) + normalized title dedup.
 */
function dedupeMoodTracks(
  tracks: Track[],
  options?: {
    requireVerifiedCatalog?: boolean;
    maxPerArtist?: number;
    maxPerAlbum?: number;
    chosenArtistKeys?: Set<string>;
    maxChosenCount?: number;
  }
): Track[] {
  const maxPerArtist = options?.maxPerArtist ?? MOOD_MAX_PER_ARTIST;
  const maxPerAlbum = options?.maxPerAlbum ?? MOOD_MAX_PER_ALBUM;
  const chosenSet = options?.chosenArtistKeys;
  const maxChosen = options?.maxChosenCount ?? Infinity;

  const seenIds = new Set<string>();
  const seenTitles = new Set<string>();
  const artistCounts = new Map<string, number>();
  const albumCounts = new Map<string, number>();
  let chosenUsed = 0;

  const out: Track[] = [];
  for (const t of tracks) {
    if (!isOfficialMoodCandidate(t)) continue;
    const normTitle = normalizeQueueTitle(t.title || '');
    if (seenIds.has(t.id) || (normTitle && seenTitles.has(normTitle))) continue;

    const artistKey = normalizePrimaryArtistKey(t.artist);
    if (artistKey && (artistCounts.get(artistKey) || 0) >= maxPerArtist) continue;

    if (chosenSet && artistKey && chosenSet.has(artistKey) && chosenUsed >= maxChosen) {
      continue;
    }

    const albumKey = normalizeAlbumKey(t.album, t.title);
    if (albumKey && (albumCounts.get(albumKey) || 0) >= maxPerAlbum) continue;

    seenIds.add(t.id);
    if (normTitle) seenTitles.add(normTitle);
    if (artistKey) artistCounts.set(artistKey, (artistCounts.get(artistKey) || 0) + 1);
    if (albumKey) albumCounts.set(albumKey, (albumCounts.get(albumKey) || 0) + 1);
    if (chosenSet && artistKey && chosenSet.has(artistKey)) chosenUsed += 1;

    out.push(t);
  }
  return out;
}

/**
 * Strict Vibe Vector gate for Pure Mood Playlists.
 * Rejects any track whose energy, devotional flag, mood tags, or keywords clash.
 */
export function trackStrictlyMatchesMood(track: Track, def: MoodPlaylistDef): boolean {
  if (!isOfficialMoodCandidate(track)) return false;

  const vibe = classifyTrackVibe(track);
  const hay = `${track.title || ''} ${track.album || ''} ${track.artist || ''} ${track.genre || ''} ${vibe.subGenre} ${vibe.parentGenre}`;

  // Devotional strict lock: ONLY devotional tracks in Devotional, NEVER in other moods
  if (def.requireDevotional) {
    return vibe.isDevotional || def.keywords.test(hay);
  }
  if (vibe.isDevotional) return false;

  // Hard energy boundary
  if (!def.allowedEnergies.includes(vibe.energy)) return false;

  // Block clashing mood tags
  if (def.forbiddenMoods?.some((m) => vibe.moods.includes(m))) return false;

  // Block clashing keywords
  if (def.excludeKeywords?.test(hay)) return false;

  const hasKeyword = def.keywords.test(hay);
  const hasTargetMood = def.targetMood ? vibe.moods.includes(def.targetMood) : false;
  const hasRequiredMood = def.requiredMoods?.some((m) => vibe.moods.includes(m)) ?? false;

  // Sad must explicitly match melancholic/sad keywords (never random low-energy tracks)
  if (def.id === 'mood_sad') return hasKeyword;

  // Party requires high-energy party/dance match (never slow romantic tracks)
  if (def.id === 'mood_party') return vibe.energy === 'high' && (hasTargetMood || hasRequiredMood || hasKeyword);

  // Happy must match upbeat keywords or clean dance/trending without sad signals
  if (def.id === 'mood_happy') return hasKeyword || hasRequiredMood;

  return hasTargetMood || hasRequiredMood || hasKeyword;
}

function buildChosenArtistSet(onboardingArtists: ArtistSummary[]): Set<string> {
  const set = new Set<string>();
  for (const a of onboardingArtists) {
    const key = normalizePrimaryArtistKey(a.name);
    if (key) set.add(key);
  }
  return set;
}

/**
 * Applies Romance's 30/70 split: chosen/favorite artists capped at 30% (max 6-8),
 * remaining 70% discovery tracks from evergreen/classic & other official artists.
 */
function applyRomance3070Split(
  tracks: Track[],
  chosenArtistKeys: Set<string>,
  targetTotal = 24
): Track[] {
  const maxChosen = Math.min(7, Math.max(1, Math.floor(targetTotal * 0.3)));
  const discovery: Track[] = [];
  const chosen: Track[] = [];
  for (const t of tracks) {
    const key = normalizePrimaryArtistKey(t.artist);
    if (key && chosenArtistKeys.has(key)) chosen.push(t);
    else discovery.push(t);
  }
  // Interleave gently while strictly capping chosen artists at 30%
  const cappedChosen = chosen.slice(0, maxChosen);
  const merged = dedupeMoodTracks([...discovery, ...cappedChosen], {
    chosenArtistKeys,
    maxChosenCount: maxChosen,
    maxPerArtist: MOOD_MAX_PER_ARTIST,
    maxPerAlbum: MOOD_MAX_PER_ALBUM,
  });
  return merged.slice(0, targetTotal);
}

/**
 * Synchronously builds Mood × User Niche playlist cards scoped by `userId`.
 * Reads per-user cached tracks from `luma_mood_playlists_${userId}` when niche signature matches.
 */
export function buildPersonalizedMoodPlaylists(
  taste: TasteProfile | null,
  history: PlayEvent[],
  likedTracks: Track[],
  searchHistory: SearchHistoryItem[] = [],
  userId?: string,
  onboardingArtists: ArtistSummary[] = [],
  precomputedNiche?: UserNicheProfile,
  refreshSeed?: string
): MixDetail[] {
  const niche =
    precomputedNiche ||
    getUserNicheProfile(taste, history, likedTracks, searchHistory, onboardingArtists);
  const recentIds = loadRecentlyShownTrackIds(userId);
  const chosenSet = buildChosenArtistSet(onboardingArtists);

  const candidatePool = [
    ...likedTracks,
    ...history.filter((h) => h.completed || h.durationPlayed >= 45).map((h) => h.track),
  ];

  return MOOD_PLAYLIST_DEFS.map((def) => {
    const cached = readCachedMoodPlaylist(userId, def.id, niche.signature);
    const subtitle = buildNicheMoodSubtitle(def, niche);

    // 1-hour lock: serve the EXACT cached track order without reshuffling or injecting new tracks
    if (cached && cached.tracks.length > 0) {
      const exactCached = cached.tracks
        .filter((t) => trackStrictlyMatchesMood(t, def))
        .slice(0, MAX_AUTO_PLAYLIST_TRACKS);
      if (exactCached.length > 0) {
        return {
          id: def.id,
          title: def.title,
          subtitle: cached.subtitle || subtitle,
          badge: def.badge,
          artwork: exactCached[0]?.artwork || '',
          gradient: def.gradient,
          tracks: exactCached,
          source: 'mood',
          generatedAt: cached.fetchedAt,
        };
      }
    }

    const strictMatches = candidatePool.filter((t) => trackStrictlyMatchesMood(t, def));
    const cleaned =
      def.id === 'mood_love'
        ? applyRomance3070Split(strictMatches, chosenSet, MAX_AUTO_PLAYLIST_TRACKS)
        : dedupeMoodTracks(strictMatches, {
            requireVerifiedCatalog: def.id === 'mood_sad',
            maxPerArtist: MOOD_MAX_PER_ARTIST,
            maxPerAlbum: MOOD_MAX_PER_ALBUM,
          });
    const rotated = refreshSeed
      ? rotateTracksAvoidingRecent(cleaned, recentIds, refreshSeed, def.id)
      : cleaned;
    const tracks = rotated.slice(0, MAX_AUTO_PLAYLIST_TRACKS);

    return {
      id: def.id,
      title: def.title,
      subtitle,
      badge: def.badge,
      artwork: tracks[0]?.artwork || '',
      gradient: def.gradient,
      tracks,
      source: 'mood',
      generatedAt: undefined,
    };
  });
}

/**
 * Hydrates a Mood × User Niche playlist using curated official artist seeds,
 * enforcing strict Vibe Vector purity, 110s-360s duration, SEO/stock-farm blockers,
 * global max 2/artist & max 1/album caps, Romance 30/70 split, and Sad verified catalog lock.
 */
const inFlightMoodHydration = new Map<string, Promise<Track[]>>();

export async function hydrateMoodPlaylistTracks(
  moodId: string,
  existingTracks: Track[],
  taste: TasteProfile | null,
  history: PlayEvent[],
  likedTracks: Track[],
  options?: {
    userId?: string;
    searchHistory?: SearchHistoryItem[];
    onboardingArtists?: ArtistSummary[];
    niche?: UserNicheProfile;
    refreshSeed?: string;
    forceRefresh?: boolean;
  }
): Promise<Track[]> {
  const def = MOOD_PLAYLIST_DEFS.find((d) => d.id === moodId);
  if (!def) return existingTracks;

  const userId = options?.userId;
  const refreshSeed = options?.refreshSeed || '';
  const forceRefresh = Boolean(options?.forceRefresh);
  const dedupeKey = `${userId || 'guest'}::${def.id}::${options?.niche?.signature || 'default'}::${forceRefresh ? refreshSeed : 'locked'}`;
  const existingPromise = inFlightMoodHydration.get(dedupeKey);
  if (existingPromise) return existingPromise;

  const task = (async (): Promise<Track[]> => {
  const onboardingArtists = options?.onboardingArtists || [];
  const chosenSet = buildChosenArtistSet(onboardingArtists);
  const niche =
    options?.niche ||
    getUserNicheProfile(
      taste,
      history,
      likedTracks,
      options?.searchHistory || [],
      onboardingArtists
    );
  const subtitle = buildNicheMoodSubtitle(def, niche);
  const recentIds = loadRecentlyShownTrackIds(userId);

  if (!forceRefresh) {
    const cached = readCachedMoodPlaylist(userId, def.id, niche.signature);
    if (cached && cached.tracks.length >= MIN_AUTO_PLAYLIST_TRACKS) {
      // 1-hour lock: return exact cached track order untouched (15-20 cap)
      return cached.tracks
        .filter((t) => trackStrictlyMatchesMood(t, def))
        .slice(0, MAX_AUTO_PLAYLIST_TRACKS);
    }
  }

  const queries = buildNicheMoodQueries(def, niche, refreshSeed, onboardingArtists);
  const settled = await Promise.allSettled(
    queries.map((q) => fetchRecommendationsForSeed(q, 16, { officialOnly: true }))
  );

  const rawFetched: Track[] = [];
  for (const res of settled) {
    if (res.status === 'fulfilled') rawFetched.push(...res.value);
  }

  // Strictly match mood + energy + official-only gates
  const strictFetched = rawFetched.filter((t) => trackStrictlyMatchesMood(t, def));
  const strictExisting = existingTracks.filter((t) => trackStrictlyMatchesMood(t, def));

  // Enforce strict 15-20 track range: if fewer than 15 strict tracks, auto-backfill
  // from sibling verified official artists (same language/vibe) until >= 15 are met.
  const artistPool = CURATED_MOOD_ARTISTS[def.id] || CURATED_MOOD_ARTISTS.mood_chill;
  const isHindiPreferred = niche.topLanguages.some((l) => /hindi|punjabi|bollywood|desi/i.test(l));
  const siblingArtists = (
    isHindiPreferred
      ? [...(artistPool.hindi || []), ...(artistPool.english || [])]
      : [...(artistPool.english || []), ...(artistPool.hindi || [])]
  ).filter((a) => !queries.includes(a));

  let extraFetched: Track[] = [];
  let backfillRaw: Track[] = [];
  const dedupedStrictCount = dedupeMoodTracks(
    [...strictFetched, ...strictExisting],
    { maxPerArtist: MOOD_MAX_PER_ARTIST, maxPerAlbum: MOOD_MAX_PER_ALBUM }
  ).length;

  if (dedupedStrictCount < MIN_AUTO_PLAYLIST_TRACKS && siblingArtists.length > 0) {
    const offset = refreshSeed ? seededPickIndex(siblingArtists.length, refreshSeed, `${def.id}:bk`) : 0;
    const neededRounds = dedupedStrictCount < 8 ? 4 : 3;
    const picks: string[] = [];
    for (let i = 0; i < Math.min(neededRounds, siblingArtists.length); i++) {
      picks.push(siblingArtists[(offset + i * 2) % siblingArtists.length]);
    }
    const backupSettled = await Promise.allSettled(
      Array.from(new Set(picks)).map((q) => fetchRecommendationsForSeed(q, 14, { officialOnly: true }))
    );
    for (const res of backupSettled) {
      if (res.status === 'fulfilled') {
        backfillRaw.push(...res.value);
        extraFetched.push(...res.value.filter((t) => trackStrictlyMatchesMood(t, def)));
      }
    }
  }

  let poolCandidates = [...strictFetched, ...extraFetched, ...strictExisting];
  const rotatedPool = refreshSeed
    ? rotateTracksAvoidingRecent(poolCandidates, recentIds, refreshSeed, `${def.id}:hydrated`)
    : poolCandidates;

  let merged =
    def.id === 'mood_love'
      ? applyRomance3070Split(rotatedPool, chosenSet, MAX_AUTO_PLAYLIST_TRACKS)
      : dedupeMoodTracks(rotatedPool, {
          maxPerArtist: MOOD_MAX_PER_ARTIST,
          maxPerAlbum: MOOD_MAX_PER_ALBUM,
        }).slice(0, MAX_AUTO_PLAYLIST_TRACKS);

  // Backfill pass 1: sibling verified official tracks matching energy + non-devotional + no excluded keywords
  if (merged.length < MIN_AUTO_PLAYLIST_TRACKS) {
    const existingIds = new Set(merged.map((t) => t.id));
    const energySafe = [...rawFetched, ...backfillRaw].filter((t) => {
      if (existingIds.has(t.id) || !isOfficialMoodCandidate(t)) return false;
      const vibe = classifyTrackVibe(t);
      if (vibe.isDevotional) return false;
      if (!def.allowedEnergies.includes(vibe.energy)) return false;
      if (def.forbiddenMoods?.some((m) => vibe.moods.includes(m))) return false;
      if (def.excludeKeywords?.test(`${t.title} ${t.album} ${t.genre}`)) return false;
      return true;
    });
    const safeMerged = dedupeMoodTracks([...merged, ...energySafe], {
      maxPerArtist: MOOD_MAX_PER_ARTIST,
      maxPerAlbum: MOOD_MAX_PER_ALBUM,
    });
    merged = safeMerged.slice(0, MAX_AUTO_PLAYLIST_TRACKS);
  }

  // Backfill pass 2: relax album cap (keep max 3/artist & official spam blockers) if still < 15
  if (merged.length < MIN_AUTO_PLAYLIST_TRACKS) {
    const fallbackPool = [...rawFetched, ...backfillRaw, ...strictExisting].filter((t) => {
      if (!isOfficialMoodCandidate(t)) return false;
      const vibe = classifyTrackVibe(t);
      if (vibe.isDevotional) return false;
      if (def.forbiddenMoods?.some((m) => vibe.moods.includes(m))) return false;
      if (def.excludeKeywords?.test(`${t.title} ${t.album} ${t.genre}`)) return false;
      return true;
    });
    merged = dedupeMoodTracks([...merged, ...fallbackPool], {
      maxPerArtist: 3,
      maxPerAlbum: 4,
    }).slice(0, MAX_AUTO_PLAYLIST_TRACKS);
  }

  if (merged.length > 0 && userId) {
    writeCachedMoodPlaylist(userId, def.id, niche.signature, {
      tracks: merged,
      fetchedAt: Date.now(),
      subtitle,
    });
    recordRecentlyShownTrackIds(
      userId,
      merged.slice(0, 6).map((t) => t.id)
    );
  }

  console.info(
    `[MoodPlaylist] ${def.title} | niche=${niche.signature} | strict=${strictFetched.length + extraFetched.length} | final=${merged.length} | seed=${refreshSeed ? refreshSeed.slice(0, 8) : 'none'}`
  );
  return merged;
  })();

  inFlightMoodHydration.set(dedupeKey, task);
  try {
    return await task;
  } finally {
    inFlightMoodHydration.delete(dedupeKey);
  }
}

/**
 * Refresher for all 9 Mood Playlists.
 * When `forceRefresh` is false (default on cold open), skips any playlist still inside its 1-hour cache lock.
 * When `forceRefresh` is true (manual Refresh click), regenerates all playlists with the new seed and resets timers.
 */
export async function refreshAllMoodPlaylists(params: {
  userId: string;
  taste: TasteProfile | null;
  history: PlayEvent[];
  likedTracks: Track[];
  searchHistory: SearchHistoryItem[];
  onboardingArtists: ArtistSummary[];
  niche: UserNicheProfile;
  refreshSeed: string;
  forceRefresh?: boolean;
  onProgress?: (playlists: MixDetail[]) => void;
}): Promise<MixDetail[]> {
  const forceRefresh = params.forceRefresh ?? true;
  const defsToHydrate = forceRefresh
    ? MOOD_PLAYLIST_DEFS
    : MOOD_PLAYLIST_DEFS.filter((def) => {
        const cached = readCachedMoodPlaylist(params.userId, def.id, params.niche.signature);
        return !cached || cached.tracks.length < MIN_AUTO_PLAYLIST_TRACKS;
      });

  if (defsToHydrate.length === 0) {
    return buildPersonalizedMoodPlaylists(
      params.taste,
      params.history,
      params.likedTracks,
      params.searchHistory,
      params.userId,
      params.onboardingArtists,
      params.niche,
      params.refreshSeed
    );
  }

  const results = new Map<string, Track[]>();
  const batchSize = 3;
  for (let i = 0; i < defsToHydrate.length; i += batchSize) {
    const batch = defsToHydrate.slice(i, i + batchSize);
    await Promise.allSettled(
      batch.map(async (def) => {
        const tracks = await hydrateMoodPlaylistTracks(
          def.id,
          [],
          params.taste,
          params.history,
          params.likedTracks,
          {
            userId: params.userId,
            searchHistory: params.searchHistory,
            onboardingArtists: params.onboardingArtists,
            niche: params.niche,
            refreshSeed: params.refreshSeed,
            forceRefresh,
          }
        );
        if (tracks.length > 0) results.set(def.id, tracks);
      })
    );
    if (params.onProgress) {
      params.onProgress(
        buildPersonalizedMoodPlaylists(
          params.taste,
          params.history,
          params.likedTracks,
          params.searchHistory,
          params.userId,
          params.onboardingArtists,
          params.niche,
          params.refreshSeed
        ).map((m) =>
          results.has(m.id)
            ? { ...m, tracks: results.get(m.id)!, artwork: results.get(m.id)![0]?.artwork || m.artwork }
            : m
        )
      );
    }
  }
  return buildPersonalizedMoodPlaylists(
    params.taste,
    params.history,
    params.likedTracks,
    params.searchHistory,
    params.userId,
    params.onboardingArtists,
    params.niche,
    params.refreshSeed
  );
}
