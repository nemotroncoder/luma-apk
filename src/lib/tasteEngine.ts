import {
  cleanTrackTitleForLyrics,
  isValidOfficialTrack,
  normalizeQueueTitle,
} from './constants';
import {
  classifyTrackVibe,
  computeRollingSeedVibe,
  computeVibeSimilarity,
  computeWeightedAutoplayScore,
  matchesAutoplayVibe,
  PARENT_SUBGENRE_MAP,
} from './trackVibeClassifier';
import type { PlayEvent, TasteProfile, TimeSlot, Track } from '../types/music';

export const EMPTY_TASTE_PROFILE = (): TasteProfile => ({
  artists: {},
  tracks: {},
  genres: {},
  moods: {},
  timeSlots: {
    Morning: { artists: {}, genres: {} },
    Afternoon: { artists: {}, genres: {} },
    Evening: { artists: {}, genres: {} },
    'Late Night': { artists: {}, genres: {} },
  },
  updatedAt: Date.now(),
});

/**
 * 1. Circadian Vibe Shift (Time-Aware):
 *  - Morning (6-11 AM): acoustic, soft indie, chill
 *  - Afternoon (12-5 PM): upbeat pop, focus lo-fi, hits
 *  - Evening (6-10 PM): high-energy Punjabi, Desi Hip-Hop, trending
 *  - Late Night (11 PM-5 AM): soft rock, calm / late-night vibes
 */
export function getTimeSlot(date = new Date()): TimeSlot {
  const hour = date.getHours();
  if (hour >= 6 && hour < 12) return 'Morning';
  if (hour >= 12 && hour < 18) return 'Afternoon';
  if (hour >= 18 && hour < 23) return 'Evening';
  return 'Late Night';
}

export function getCircadianQueryHint(slot: TimeSlot = getTimeSlot()): string {
  switch (slot) {
    case 'Morning':
      return 'devotional chill workout morning';
    case 'Afternoon':
      return 'student focus trending charts hits';
    case 'Evening':
      return 'indie pop love gaming evening';
    case 'Late Night':
      return 'sleep ghazals echo lofi mood';
  }
}

export type EnergyBucket = 'chill' | 'medium' | 'high';

/**
 * 3. Harmonic / Energy Flow classifier: tags tracks into lightweight energy buckets.
 */
export function inferEnergyLevel(track: Partial<Track>): EnergyBucket {
  const vibe = classifyTrackVibe(track);
  if (vibe.energy === 'low') return 'chill';
  if (vibe.energy === 'high') return 'high';
  return 'medium';
}

function energyDistance(a: EnergyBucket, b: EnergyBucket): number {
  const map: Record<EnergyBucket, number> = { chill: 0, medium: 1, high: 2 };
  return Math.abs(map[a] - map[b]);
}

/**
 * Orders Smart Autoplay transitions gradually so energy never jumps sharply (e.g. chill -> high).
 */
export function orderByEnergyFlow(tracks: Track[], seedEnergy: EnergyBucket = 'medium'): Track[] {
  if (tracks.length <= 2) return tracks;
  const remaining = [...tracks];
  const ordered: Track[] = [];
  let currentEnergy = seedEnergy;

  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < Math.min(remaining.length, 6); i++) {
      const dist = energyDistance(currentEnergy, inferEnergyLevel(remaining[i]));
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
        if (dist === 0) break;
      }
    }
    const [picked] = remaining.splice(bestIdx, 1);
    ordered.push(picked);
    currentEnergy = inferEnergyLevel(picked);
  }
  return ordered;
}

export function inferMoodFromTrack(track: Partial<Track>): string {
  const vibe = classifyTrackVibe(track);
  if (vibe.isDevotional) return 'Devotional';
  const primaryMood = vibe.moods[0] || '';
  if (primaryMood) {
    return primaryMood
      .split('-')
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ');
  }
  return 'Everyday';
}

export function normalizeTasteProfile(raw: Partial<TasteProfile> | null | undefined): TasteProfile {
  const base = EMPTY_TASTE_PROFILE();
  if (!raw) return base;
  return {
    artists: raw.artists || {},
    tracks: raw.tracks || {},
    genres: raw.genres || {},
    moods: raw.moods || {},
    timeSlots: {
      Morning: raw.timeSlots?.Morning || { artists: {}, genres: {} },
      Afternoon: raw.timeSlots?.Afternoon || { artists: {}, genres: {} },
      Evening: raw.timeSlots?.Evening || { artists: {}, genres: {} },
      'Late Night': raw.timeSlots?.['Late Night'] || { artists: {}, genres: {} },
    },
    updatedAt: raw.updatedAt || Date.now(),
  };
}

function clampAffinity(val: number): number {
  return Math.max(-5, Math.min(5, val));
}

/**
 * 2. Skip-Penalty & Completion Affinity Scoring (clamped [-5, +5]):
 *  - Skip <10s: -2
 *  - Skip 10-30s: -1
 *  - Complete 80%+: +2
 *  - Repeat play: +3
 *  - Like / Playlist add: +4
 */
export function recordTasteSignal(
  profile: TasteProfile,
  track: Partial<Track>,
  delta: number,
  slot: TimeSlot = getTimeSlot()
): TasteProfile {
  const primaryArtist = (track.artist || '').split(',')[0].trim();
  const vibe = classifyTrackVibe(track);
  const genre = (track.genre || '').trim();
  const mood = inferMoodFromTrack(track);
  const trackKey = track.id || '';

  const next = normalizeTasteProfile(profile);
  const artists = { ...next.artists };
  const tracks = { ...next.tracks };
  const genres = { ...next.genres };
  const moods = { ...next.moods };
  const slotData = {
    artists: { ...next.timeSlots[slot].artists },
    genres: { ...next.timeSlots[slot].genres },
  };

  if (primaryArtist) {
    artists[primaryArtist] = clampAffinity((artists[primaryArtist] || 0) + delta);
    slotData.artists[primaryArtist] = clampAffinity((slotData.artists[primaryArtist] || 0) + delta);
  }
  if (trackKey) {
    tracks[trackKey] = clampAffinity((tracks[trackKey] || 0) + delta);
  }
  if (genre && genre !== 'Music') {
    genres[genre] = clampAffinity((genres[genre] || 0) + delta);
    slotData.genres[genre] = clampAffinity((slotData.genres[genre] || 0) + delta);
  }
  if (vibe.subGenre && vibe.subGenre !== 'general') {
    genres[vibe.subGenre] = clampAffinity((genres[vibe.subGenre] || 0) + delta);
    slotData.genres[vibe.subGenre] = clampAffinity((slotData.genres[vibe.subGenre] || 0) + delta);
  }
  if (vibe.language !== 'other') {
    const langKey = `lang:${vibe.language}`;
    genres[langKey] = clampAffinity((genres[langKey] || 0) + delta * 0.5);
  }
  moods[mood] = clampAffinity((moods[mood] || 0) + delta);
  for (const tag of vibe.moods.slice(0, 3)) {
    moods[tag] = clampAffinity((moods[tag] || 0) + delta * 0.6);
  }

  return {
    artists,
    tracks,
    genres,
    moods,
    timeSlots: {
      ...next.timeSlots,
      [slot]: slotData,
    },
    updatedAt: Date.now(),
  };
}

export function getTopArtistsForSlot(
  profile: TasteProfile,
  slot: TimeSlot = getTimeSlot(),
  fallbackArtists: string[] = [],
  limit = 4
): string[] {
  const slotArtists = profile.timeSlots?.[slot]?.artists || {};
  const combined = new Map<string, number>();

  for (const [name, score] of Object.entries(profile.artists || {})) {
    combined.set(name, (combined.get(name) || 0) + score);
  }
  for (const [name, score] of Object.entries(slotArtists)) {
    combined.set(name, (combined.get(name) || 0) + score * 1.8);
  }
  for (const name of fallbackArtists) {
    if (!combined.has(name)) combined.set(name, 1);
  }

  return Array.from(combined.entries())
    .sort((a, b) => b[1] - a[1])
    .filter(([, score]) => score > 0)
    .map(([name]) => name)
    .slice(0, limit);
}

/**
 * Ranks candidate tracks using Circadian Vibe Shift, Affinity [-5..+5],
 * Anti-Fatigue 3-day cooldown, and avoided-genre pivot after rapid skips.
 */
export function rankSmartRecommendations(
  candidates: Track[],
  profile: TasteProfile,
  options: {
    seedTrack?: Track | null;
    skippedIds: Set<string>;
    playedIds: Set<string>;
    slot?: TimeSlot;
    avoidedGenres?: Set<string>;
    recentThreeDayIds?: Set<string>;
  }
): Track[] {
  const slot = options.slot || getTimeSlot();
  const seedArtist = (options.seedTrack?.artist || '').split(',')[0].trim().toLowerCase();
  const seedGenre = (options.seedTrack?.genre || '').toLowerCase();
  const slotArtists = profile.timeSlots?.[slot]?.artists || {};
  const circadianHint = getCircadianQueryHint(slot).split(' ');

  const seedVibe = options.seedTrack ? classifyTrackVibe(options.seedTrack) : null;

  const scored = candidates
    .filter((t) => {
      if (options.seedTrack && t.id === options.seedTrack.id) return false;
      if (options.skippedIds.has(t.id)) return false;
      if (!isValidOfficialTrack(t)) return false;
      return true;
    })
    .map((track) => {
      const a = (track.artist || '').split(',')[0].trim();
      const g = (track.genre || '').trim();
      const gLow = g.toLowerCase();
      const candVibe = classifyTrackVibe(track);
      const m = inferMoodFromTrack(track);
      const hay = `${track.title || ''} ${gLow} ${track.language || ''} ${candVibe.parentGenre} ${candVibe.subGenre} ${candVibe.moods.join(' ')}`.toLowerCase();

      let score = 0;
      score += (profile.artists[a] || 0) * 1.3;
      score += (slotArtists[a] || 0) * 1.6;
      score += (profile.genres[g] || 0) * 0.9;
      score += (profile.genres[candVibe.parentGenre] || 0) * 0.7;
      score += (profile.moods[m] || 0) * 0.4;
      score += (profile.tracks[track.id] || 0) * 0.6;

      // Circadian bias
      for (const kw of circadianHint) {
        if (hay.includes(kw)) score += 0.9;
      }

      // Unified Vibe Vector similarity vs seed track
      if (seedVibe) {
        const sim = computeVibeSimilarity(seedVibe, candVibe);
        if (sim < 0) score -= 45;
        else score += sim * 0.14;
      }

      // Direct stream reliability boost
      if (track.source === 'jiosaavn') score += 2.5;
      if (seedArtist && a.toLowerCase().includes(seedArtist)) score += 2.8;
      if (seedGenre && gLow === seedGenre) score += 1.4;

      // Rapid 2-skip genre pivot penalty
      if (
        options.avoidedGenres?.has(gLow) ||
        options.avoidedGenres?.has(candVibe.parentGenre) ||
        options.avoidedGenres?.has(m.toLowerCase())
      ) {
        score -= 18;
      }

      // Anti-fatigue soft cooldown for songs played in last 3 days
      if (options.recentThreeDayIds?.has(track.id)) score -= 8;

      // Heavily penalize already played tracks in the current session
      if (options.playedIds.has(track.id)) score -= 50;

      score += Math.random() * 1.4;
      return { track, score };
    });

  return scored.sort((a, b) => b.score - a.score).map((s) => s.track);
}

const ADJACENT_GENRE_HINTS: Array<{ match: RegExp; adjacent: string }> = [
  { match: /(hindi|bollywood|filmi|urdu|desi)/i, adjacent: 'indian indie acoustic' },
  { match: /(punjabi|bhangra)/i, adjacent: 'desi hip hop punjabi' },
  { match: /(pop|dance|synth)/i, adjacent: 'indie pop synth-pop' },
  { match: /(hip-hop|hip hop|rap|trap)/i, adjacent: 'contemporary r&b neo-soul' },
  { match: /(r&b|soul)/i, adjacent: 'indie pop neo-soul' },
  { match: /(rock|alternative|metal)/i, adjacent: 'indie rock alternative rock' },
  { match: /(electronic|edm|house|techno)/i, adjacent: 'synthwave deep house' },
  { match: /(acoustic|folk|singer|calm|piano|classical)/i, adjacent: 'indie folk acoustic' },
  { match: /(tamil|telugu|malayalam|kannada|south)/i, adjacent: 'tamil indie acoustic' },
];

function normalizeAlphaNum(input: string): string {
  return (input || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function getPrimaryArtist(track: Partial<Track>): string {
  return normalizeAlphaNum((track.artist || '').split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0] || '');
}

const SHOW_SERIES_PATTERNS: RegExp[] = [
  /coke studio/i,
  /mtv unplugged/i,
  /tiny desk/i,
  /nuscape/i,
  /t-series acoustics/i,
  /colors show/i,
  /bbc radio/i,
];

function extractGroupKey(track: Partial<Track>): string {
  const combined = `${track.artist || ''} ${track.title || ''} ${track.album || ''}`;
  for (const rx of SHOW_SERIES_PATTERNS) {
    if (rx.test(combined)) {
      const m = combined.match(rx);
      if (m) return `show:${normalizeAlphaNum(m[0])}`;
    }
  }
  return `artist:${getPrimaryArtist(track) || 'unknown'}`;
}

function extractAlbumKey(track: Partial<Track>): string {
  const raw = normalizeAlphaNum(cleanTrackTitleForLyrics(track.album || ''));
  if (!raw || raw === 'youtube' || raw === 'single' || raw === 'music' || raw === 'unknown') {
    return '';
  }
  return raw;
}

const VARIANT_TAG_REGEX = /\b(live|remix|karaoke|slowed|reverb|sped up|cover|unplugged|instrumental|mashup|version|lofi|lo-fi|edit|mix|8d|bass boosted)\b/i;

function getBaseSongTitle(title: string): string {
  return normalizeAlphaNum(
    cleanTrackTitleForLyrics(title || '')
      .replace(VARIANT_TAG_REGEX, '')
      .replace(/\s+/g, ' ')
  );
}

function isVariantDuplicateOfSeed(candidate: Track, seed: Track): boolean {
  const seedBase = getBaseSongTitle(seed.title);
  const candBase = getBaseSongTitle(candidate.title);
  if (!seedBase || !candBase) return false;
  if (candBase === seedBase) return true;
  // Also catch e.g. "Kesariya (Slowed + Reverb)" or "Kesariya Live at ..."
  if (
    seedBase.length >= 4 &&
    candBase.includes(seedBase) &&
    VARIANT_TAG_REGEX.test(candidate.title || '')
  ) {
    return true;
  }
  return false;
}

export function trackSignature(track: Track): string {
  const title = getBaseSongTitle(track.title);
  const artist = getPrimaryArtist(track);
  return `${title}|${artist}`;
}

function enforceDiversityOrder(tracks: Track[], seed?: Track): Track[] {
  if (tracks.length <= 1) return tracks;
  const remaining = [...tracks];
  const result: Track[] = [];
  const WINDOW_SIZE = 10;
  const MAX_ARTIST_IN_WINDOW = 2;
  let prevGroup = seed ? extractGroupKey(seed) : '';
  let prevAlbum = seed ? extractAlbumKey(seed) : '';
  const artistWindow: string[] = seed ? [getPrimaryArtist(seed)].filter(Boolean) : [];

  const fitsWindowCap = (t: Track): boolean => {
    const artist = getPrimaryArtist(t);
    if (!artist) return true;
    const recent = artistWindow.slice(-(WINDOW_SIZE - 1));
    return recent.filter((a) => a === artist).length < MAX_ARTIST_IN_WINDOW;
  };

  while (remaining.length > 0) {
    let pickIdx = remaining.findIndex((t) => {
      const g = extractGroupKey(t);
      const a = extractAlbumKey(t);
      const groupOk = !prevGroup || g === 'artist:unknown' || g !== prevGroup;
      const albumOk = !prevAlbum || !a || a !== prevAlbum;
      return groupOk && albumOk && fitsWindowCap(t);
    });
    if (pickIdx === -1) {
      pickIdx = remaining.findIndex((t) => {
        const g = extractGroupKey(t);
        const groupOk = !prevGroup || g === 'artist:unknown' || g !== prevGroup;
        return groupOk && fitsWindowCap(t);
      });
    }
    if (pickIdx === -1) {
      pickIdx = remaining.findIndex((t) => fitsWindowCap(t));
    }
    if (pickIdx === -1) {
      // Drop remaining candidate rather than exceeding the 10-song window artist cap
      break;
    }
    const [picked] = remaining.splice(pickIdx, 1);
    result.push(picked);
    prevGroup = extractGroupKey(picked);
    prevAlbum = extractAlbumKey(picked);
    const artist = getPrimaryArtist(picked);
    if (artist) artistWindow.push(artist);
  }
  return result;
}

const EXCLUDED_SIBLING_SUBGENRES = new Set([
  'echo',
  'trending',
  'charts',
  'devotional',
  'bhajan',
  'general',
  'everyday',
]);

function pickSiblingSubGenres(
  parentGenre: string,
  currentSubGenre: string,
  isDevotional: boolean
): string[] {
  if (isDevotional) return ['bhajan', 'aarti'];
  const list = PARENT_SUBGENRE_MAP[parentGenre] || [];
  const filtered = list.filter(
    (s) => s !== currentSubGenre && !EXCLUDED_SIBLING_SUBGENRES.has(s.toLowerCase())
  );
  if (filtered.length > 0) return filtered;
  return [];
}

function getSafeGenreFallbackForSlot(slot: TimeSlot): string {
  switch (slot) {
    case 'Morning':
      return 'indie folk acoustic';
    case 'Afternoon':
      return 'indian pop hindi';
    case 'Evening':
      return 'indie pop english';
    case 'Late Night':
      return 'ghazals hindi';
  }
}

export function buildSmartAutoplayQueries(
  seed: Track,
  profile: TasteProfile,
  recentTracks: Track[] = [],
  avoidedGenres?: Set<string>
): {
  priorityQuery: string;
  discoveryQuery: string;
  adjacentQuery: string;
  siblingQuery: string;
  dominantGenre: string;
  seedArtist: string;
} {
  const slot = getTimeSlot();
  const slotGenreFallback = getSafeGenreFallbackForSlot(slot);
  const seedArtist = (seed.artist || '').split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0].trim();
  const seedVibe = classifyTrackVibe(seed);
  const seedLang = seedVibe.language !== 'other' ? seedVibe.language : '';
  const seedEra = seedVibe.era !== 'unknown' ? seedVibe.era : '';
  const subGenreClean =
    seedVibe.subGenre && seedVibe.subGenre !== 'general' ? seedVibe.subGenre : '';
  const parentGenreClean =
    seedVibe.parentGenre &&
    seedVibe.parentGenre !== 'general' &&
    seedVibe.parentGenre !== 'indianSouthAsian'
      ? seedVibe.parentGenre
      : '';

  const seedAvoided =
    Boolean(subGenreClean && avoidedGenres?.has(subGenreClean.toLowerCase())) ||
    Boolean(parentGenreClean && avoidedGenres?.has(parentGenreClean.toLowerCase()));

  if (seedAvoided) {
    return {
      priorityQuery: slotGenreFallback,
      discoveryQuery: 'indie rock english',
      adjacentQuery: 'indian indie acoustic',
      siblingQuery: 'alternative rock english',
      dominantGenre: slotGenreFallback,
      seedArtist: '',
    };
  }

  const siblings = pickSiblingSubGenres(
    seedVibe.parentGenre,
    seedVibe.subGenre,
    seedVibe.isDevotional
  );
  const sibling1 = siblings[Math.floor(Math.random() * Math.min(siblings.length, 4))] || '';
  const sibling2 =
    siblings.find((s) => s !== sibling1) ||
    (seedLang ? `${seedLang} indie` : 'indie pop');

  const genreWeights = new Map<string, number>();
  for (const [g, s] of Object.entries(profile.genres || {})) {
    if (
      g &&
      g !== 'Music' &&
      !g.startsWith('lang:') &&
      !EXCLUDED_SIBLING_SUBGENRES.has(g.toLowerCase()) &&
      !avoidedGenres?.has(g.toLowerCase())
    ) {
      genreWeights.set(g, (genreWeights.get(g) || 0) + s);
    }
  }
  for (const rt of recentTracks.slice(0, 6)) {
    const rv = classifyTrackVibe(rt);
    if (rv.subGenre && rv.subGenre !== 'general' && !avoidedGenres?.has(rv.subGenre.toLowerCase())) {
      genreWeights.set(rv.subGenre, (genreWeights.get(rv.subGenre) || 0) + 2);
    }
  }
  if (subGenreClean) genreWeights.set(subGenreClean, (genreWeights.get(subGenreClean) || 0) + 5);

  const dominantGenre =
    Array.from(genreWeights.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ||
    subGenreClean ||
    parentGenreClean ||
    slotGenreFallback;

  // NEVER include raw literal mood phrases (like "fall in love", "love", "mood", "sad") in queries.
  // Seed strictly from artist, subGenre + language, and sibling subGenres from PARENT_SUBGENRE_MAP.
  const hay = `${dominantGenre} ${seedLang} ${seedVibe.parentGenre} ${subGenreClean}`;
  const adjacentFallback =
    ADJACENT_GENRE_HINTS.find((entry) => entry.match.test(hay))?.adjacent || slotGenreFallback;

  const priorityQuery = seedVibe.isDevotional
    ? [seedArtist || seedLang || 'hindi', 'bhajan'].filter(Boolean).join(' ').trim()
    : seedArtist || [subGenreClean || parentGenreClean, seedLang].filter(Boolean).join(' ').trim() || slotGenreFallback;

  const discoveryQuery = seedVibe.isDevotional
    ? `${seedLang || 'hindi'} bhajan aarti`
    : [subGenreClean || parentGenreClean || dominantGenre, seedLang, seedEra]
        .filter((part) => part && part !== 'general' && part !== 'Everyday')
        .join(' ')
        .trim() || slotGenreFallback;

  const adjacentQuery = seedVibe.isDevotional
    ? `${seedLang || 'hindi'} devotional kirtan`
    : sibling1
      ? [sibling1, seedLang].filter(Boolean).join(' ').trim()
      : adjacentFallback;

  const siblingQuery = seedVibe.isDevotional
    ? `${seedLang || 'hindi'} mantra stotram`
    : [sibling2, seedLang].filter(Boolean).join(' ').trim() || adjacentFallback;

  return {
    priorityQuery,
    discoveryQuery,
    adjacentQuery,
    siblingQuery,
    dominantGenre,
    seedArtist: seedVibe.isDevotional ? '' : seedArtist,
  };
}

/**
 * Spotify-Style Smart Autoplay / Radio blender (~15-20 tracks):
 * - ~22% same vibe/artist (max 2 per artist/show, preferring different albums)
 * - ~50% related genre / mood / language
 * - ~28% discovery / wildcards (different artists)
 * - Excludes live/remix/karaoke/slowed/reverb duplicates of seed
 * - Deduplicates by normalized cleaned title + primary artist
 * - Never queues the same artist/album/show back-to-back
 * - Excludes last 20 played track IDs
 */
export function blendSmartAutoplayTracks(
  priorityRaw: Track[],
  discoveryRaw: Track[],
  adjacentRaw: Track[],
  seed: Track,
  profile: TasteProfile,
  options: {
    excludeIds: Set<string>;
    excludeSigs: Set<string>;
    excludeTitles?: Set<string>;
    skippedIds: Set<string>;
    playedIds: Set<string>;
    recentPlayedIds?: Set<string>;
    recentWindowTracks?: Track[];
    cooledDownArtists?: Set<string>;
    sessionSkipPenalties?: Map<string, number>;
    limit?: number;
    avoidedGenres?: Set<string>;
    playHistory?: PlayEvent[];
  }
): Track[] {
  const limit = options.limit ?? 15;
  const seedGroup = extractGroupKey(seed);
  const seedAlbum = extractAlbumKey(seed);
  const seedArtist = getPrimaryArtist(seed);
  const recentBlocked = options.recentPlayedIds || new Set<string>();
  const cooledArtists = options.cooledDownArtists || new Set<string>();
  const skipPenalties = options.sessionSkipPenalties || new Map<string, number>();
  const now = Date.now();
  const THREE_DAYS = 1000 * 60 * 60 * 24 * 3;
  const TWO_WEEKS = 1000 * 60 * 60 * 24 * 14;
  const FOUR_WEEKS = 1000 * 60 * 60 * 24 * 28;

  // Rolling 3-track seed window (weighted 50% / 30% / 20%)
  const windowInput = options.recentWindowTracks?.length
    ? [...options.recentWindowTracks.slice(-2), seed]
    : [seed];
  const { vibe: targetVibe } = computeRollingSeedVibe(windowInput);

  const getTrackSkipPenalty = (t: Track): number => {
    const cv = classifyTrackVibe(t);
    const pArtist = getPrimaryArtist(t);
    const subPenalty = skipPenalties.get(`sub:${cv.subGenre}`) || 0;
    const artPenalty = pArtist ? skipPenalties.get(`artist:${pArtist}`) || 0 : 0;
    return Math.min(0.85, subPenalty * 0.2 + artPenalty * 0.25);
  };

  const getNormalizedAffinity = (t: Track): number => {
    const cv = classifyTrackVibe(t);
    const a = (t.artist || '').split(',')[0].trim();
    const raw =
      (profile.artists[a] || 0) * 0.5 +
      (profile.genres[cv.subGenre] || 0) * 0.7 +
      (profile.tracks[t.id] || 0) * 0.4 +
      (cv.language !== 'other' ? (profile.genres[`lang:${cv.language}`] || 0) * 0.3 : 0);
    return Math.max(0, Math.min(1, 0.5 + raw / 12));
  };

  const recentThreeDayIds = new Set<string>();
  const nostalgiaCandidates: Track[] = [];
  if (options.playHistory?.length) {
    for (const ev of options.playHistory) {
      const age = now - ev.timestamp;
      if (age <= THREE_DAYS) {
        recentThreeDayIds.add(ev.trackId);
      } else if (
        age >= TWO_WEEKS &&
        age <= FOUR_WEEKS &&
        ev.completed &&
        ev.track &&
        !recentBlocked.has(ev.trackId) &&
        !options.playedIds.has(ev.trackId) &&
        !options.skippedIds.has(ev.trackId) &&
        !options.excludeIds.has(ev.trackId) &&
        (profile.tracks[ev.trackId] || 0) >= 2
      ) {
        nostalgiaCandidates.push(ev.track);
      }
    }
  }

  const isArtistCooledDown = (t: Track) => {
    if (cooledArtists.size === 0) return false;
    const pArtist = getPrimaryArtist(t);
    const gKey = extractGroupKey(t);
    return (pArtist && cooledArtists.has(pArtist)) || cooledArtists.has(gKey);
  };

  const seedVibe = classifyTrackVibe(seed);

  const baseExcludedTitles = new Set<string>(options.excludeTitles || []);
  const seedNormTitle = normalizeQueueTitle(seed.title || '');
  if (seedNormTitle) baseExcludedTitles.add(seedNormTitle);

  const dedupe = (list: Track[], allowPlayedFallback = false, enforceVibe = true): Track[] => {
    const out: Track[] = [];
    const seenIds = new Set<string>(options.excludeIds);
    const seenSigs = new Set<string>(options.excludeSigs);
    const seenTitles = new Set<string>(baseExcludedTitles);
    for (const t of list) {
      if (t.id === seed.id || options.skippedIds.has(t.id) || recentBlocked.has(t.id)) continue;
      if (!isValidOfficialTrack(t)) continue;
      const candVibe = classifyTrackVibe(t);
      // Strict devotional boundary: never mix bhajan/aarti/mantra with non-devotional queues
      if (candVibe.isDevotional !== seedVibe.isDevotional) continue;
      if (enforceVibe && !allowPlayedFallback && !matchesAutoplayVibe(seed, t)) continue;
      if (!allowPlayedFallback && options.playedIds.has(t.id)) continue;
      if (!allowPlayedFallback && isArtistCooledDown(t)) continue;
      if (isVariantDuplicateOfSeed(t, seed)) continue;
      const normTitle = normalizeQueueTitle(t.title || '');
      if (!normTitle || seenTitles.has(normTitle)) continue;
      const sig = trackSignature(t);
      if (seenIds.has(t.id) || (sig !== '|' && seenSigs.has(sig))) continue;
      seenIds.add(t.id);
      seenTitles.add(normTitle);
      if (sig !== '|') seenSigs.add(sig);
      out.push(t);
    }
    return out;
  };

  const rankOpts = {
    seedTrack: seed,
    skippedIds: options.skippedIds,
    playedIds: options.playedIds,
    avoidedGenres: options.avoidedGenres,
    recentThreeDayIds,
  };

  const dedupeWithVibeFallback = (raw: Track[]): Track[] => {
    const strictMatches = dedupe(raw, false, true);
    if (strictMatches.length > 0) return strictMatches;
    // Keep devotional isolation and avoid language clashes when relaxing genre/mood
    return dedupe(raw, false, false).filter((t) => {
      const cv = classifyTrackVibe(t);
      return !(seedVibe.language !== 'other' && cv.language !== 'other' && seedVibe.language !== cv.language);
    });
  };

  const allPriority = rankSmartRecommendations(dedupeWithVibeFallback(priorityRaw), profile, rankOpts);
  const allRelated = rankSmartRecommendations(dedupeWithVibeFallback(discoveryRaw), profile, rankOpts);
  const allAdjacent = rankSmartRecommendations(dedupeWithVibeFallback(adjacentRaw), profile, rankOpts);

  const isSameVibeOrArtist = (t: Track) => {
    const g = extractGroupKey(t);
    const a = getPrimaryArtist(t);
    return (seedGroup !== 'artist:unknown' && g === seedGroup) || (Boolean(seedArtist) && a === seedArtist);
  };
  const isDifferentArtist = (t: Track) => !isSameVibeOrArtist(t);

  // Split into the 3 weighted buckets (strictly prioritizing matchesAutoplayVibe)
  const sameVibeBucket = [
    ...allPriority.filter((t) => isSameVibeOrArtist(t) && (!seedAlbum || extractAlbumKey(t) !== seedAlbum)),
    ...allPriority.filter((t) => isSameVibeOrArtist(t) && seedAlbum && extractAlbumKey(t) === seedAlbum),
  ];
  const relatedGenreBucket = [
    ...allRelated.filter((t) => isDifferentArtist(t) && matchesAutoplayVibe(seed, t)),
    ...allPriority.filter((t) => isDifferentArtist(t) && matchesAutoplayVibe(seed, t)),
    ...allRelated.filter(isDifferentArtist),
    ...allPriority.filter(isDifferentArtist),
  ];
  const discoveryBucket = [
    ...allAdjacent.filter((t) => isDifferentArtist(t) && matchesAutoplayVibe(seed, t)),
    ...allRelated.filter((t) => isDifferentArtist(t) && matchesAutoplayVibe(seed, t)),
    ...allAdjacent.filter(isDifferentArtist),
    ...allRelated.filter(isDifferentArtist),
  ];

  const targetSame = Math.max(1, Math.min(4, Math.round(limit * 0.25)));
  const targetRelated = Math.max(1, Math.round(limit * 0.5));
  const targetDiscovery = Math.max(1, limit - targetSame - targetRelated);

  const sortByWeightedVibe = (tracks: Track[]): Track[] =>
    [...tracks].sort((a, b) => {
      const va = classifyTrackVibe(a);
      const vb = classifyTrackVibe(b);
      const sa = computeWeightedAutoplayScore(targetVibe, va, {
        userAffinity: getNormalizedAffinity(a),
        sessionSkipPenalty: getTrackSkipPenalty(a),
      });
      const sb = computeWeightedAutoplayScore(targetVibe, vb, {
        userAffinity: getNormalizedAffinity(b),
        sessionSkipPenalty: getTrackSkipPenalty(b),
      });
      return sb - sa;
    });

  // 80/20 Exploration Rule:
  // First 3-4 tracks strongly favor exact vibe cluster (subGenre + moods);
  // Every 4th-5th non-devotional track widens to a sibling subGenre under same parentGenre or fresh artist.
  const exactClusterPool = sortByWeightedVibe(
    [...allPriority, ...allRelated, ...allAdjacent].filter((t) => {
      const cv = classifyTrackVibe(t);
      return (
        cv.subGenre === targetVibe.subGenre ||
        cv.moods.some((m) => targetVibe.moods.includes(m))
      );
    })
  );
  const explorePool = sortByWeightedVibe(
    [...allAdjacent, ...allRelated, ...allPriority].filter((t) => {
      const cv = classifyTrackVibe(t);
      if (targetVibe.isDevotional) return cv.isDevotional;
      return (
        cv.subGenre !== targetVibe.subGenre &&
        (cv.parentGenre === targetVibe.parentGenre ||
          (targetVibe.language !== 'other' && cv.language === targetVibe.language)) &&
        isDifferentArtist(t)
      );
    })
  );

  const merged: Track[] = [];
  const usedIds = new Set<string>(options.excludeIds);
  const usedSigs = new Set<string>(options.excludeSigs);
  const usedTitles = new Set<string>(baseExcludedTitles);
  const groupCounts = new Map<string, number>();

  const tryPush = (t: Track | undefined, maxPerGroup = 2): boolean => {
    if (!t) return false;
    if (!isValidOfficialTrack(t)) return false;
    if (recentBlocked.has(t.id) || isVariantDuplicateOfSeed(t, seed)) return false;
    const cv = classifyTrackVibe(t);
    if (cv.isDevotional !== targetVibe.isDevotional) return false;
    if (
      targetVibe.language !== 'other' &&
      cv.language !== 'other' &&
      targetVibe.language !== cv.language
    ) {
      return false;
    }
    const normTitle = normalizeQueueTitle(t.title || '');
    if (!normTitle || usedTitles.has(normTitle)) return false;
    const sig = trackSignature(t);
    if (usedIds.has(t.id) || (sig !== '|' && usedSigs.has(sig))) return false;
    const groupKey = extractGroupKey(t);
    const curCount = groupCounts.get(groupKey) || 0;
    if (groupKey !== 'artist:unknown' && curCount >= maxPerGroup) return false;
    usedIds.add(t.id);
    usedTitles.add(normTitle);
    if (sig !== '|') usedSigs.add(sig);
    groupCounts.set(groupKey, curCount + 1);
    merged.push(t);
    return true;
  };

  let ei = 0;
  let xi = 0;
  let sameAdded = 0;
  let relatedAdded = 0;
  let discoveryAdded = 0;

  while (merged.length < limit && (ei < exactClusterPool.length || xi < explorePool.length)) {
    const slotNum = merged.length + 1;
    // Every 5th track (slot 5, 10, 15) widens to sibling subGenre / fresh artist (unless devotional!)
    const isExploreSlot = !targetVibe.isDevotional && slotNum >= 4 && slotNum % 5 === 0;
    if (isExploreSlot && xi < explorePool.length) {
      if (tryPush(explorePool[xi++], 2)) discoveryAdded++;
    } else if (ei < exactClusterPool.length) {
      const cand = exactClusterPool[ei++];
      if (tryPush(cand, 2)) {
        if (isSameVibeOrArtist(cand)) sameAdded++;
        else relatedAdded++;
      }
    } else if (xi < explorePool.length) {
      if (tryPush(explorePool[xi++], 2)) discoveryAdded++;
    }
  }

  // Nostalgia injection: occasionally weave 1 loved track from 2-4 weeks ago
  if (nostalgiaCandidates.length > 0 && merged.length < limit) {
    const nostalgic = nostalgiaCandidates[Math.floor(Math.random() * nostalgiaCandidates.length)];
    tryPush(nostalgic, 2);
  }

  // Fill remaining slots up to limit keeping max 2 per artist/show
  for (const t of sortByWeightedVibe([...relatedGenreBucket, ...discoveryBucket, ...sameVibeBucket])) {
    if (merged.length >= limit) break;
    tryPush(t, 2);
  }

  // Safety fallback if strict caps left queue sparse (still enforces isValidOfficialTrack, seenTitles, devotional & language boundaries!)
  if (merged.length < 5) {
    const fallback = dedupe([...priorityRaw, ...discoveryRaw, ...adjacentRaw], true, false);
    for (const t of fallback) {
      if (merged.length >= limit) break;
      tryPush(t, 2);
    }
  }

  const flowOrdered = orderByEnergyFlow(merged.slice(0, limit), inferEnergyLevel(seed));
  const finalQueue = enforceDiversityOrder(flowOrdered, seed);
  if (typeof console !== 'undefined') {
    console.info('[Queue] Built Rolling-Window Vibe Vector mix (80/20):', {
      seed: `${seed.title} - ${seed.artist}`,
      targetVibe: {
        language: targetVibe.language,
        era: targetVibe.era,
        parentGenre: targetVibe.parentGenre,
        subGenre: targetVibe.subGenre,
        moods: targetVibe.moods,
        energy: targetVibe.energy,
        isDevotional: targetVibe.isDevotional,
      },
      queued: finalQueue.length,
      buckets: { exactSameArtist: sameAdded, exactVibe: relatedAdded, exploration: discoveryAdded },
      cooledDownArtists: Array.from(cooledArtists),
      skipPenaltiesCount: skipPenalties.size,
      recentBlockedCount: recentBlocked.size,
    });
  }
  return finalQueue;
}
