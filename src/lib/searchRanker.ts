import type { ArtistSummary, Track } from '../types/music';
import {
  classifyTrackVibe,
  computeQueryVibeIntent,
  type UserVibeProfile,
} from './trackVibeClassifier';
import type { WaterfallSearchResult } from './waterfallSearch';

const NOISE_PHRASE_REGEX =
  /\((?:official\s*(?:music\s*)?video|official\s*audio|lyric(?:s|al)?(?:\s*video)?|full\s*(?:song|video|audio)|4k|hd|8k|remastered|audio|video)\)|\[(?:official\s*(?:music\s*)?video|official\s*audio|lyric(?:s|al)?(?:\s*video)?|full\s*(?:song|video|audio)|4k|hd|8k|remastered|audio|video)\]|\b(?:official\s*(?:music\s*)?video|official\s*audio|full\s*song|full\s*video|lyric(?:s|al)\s*video|4k\s*(?:video|hd)?|hd\s*video)\b/gi;

const INTENT_PENALTY_TERMS: Array<{ term: string; regex: RegExp; penalty: number }> = [
  { term: 'karaoke', regex: /\bkaraoke\b/i, penalty: 80 },
  { term: 'backing', regex: /\bbacking\s*track\b|\bbacking\b/i, penalty: 80 },
  { term: 'instrumental', regex: /\binstrumental\b/i, penalty: 65 },
  { term: 'tribute', regex: /\btribute\b/i, penalty: 70 },
  { term: 'cover', regex: /\bcover\b/i, penalty: 45 },
  { term: 'lofi', regex: /\blo[\s-]?fi\b/i, penalty: 38 },
  { term: 'slowed', regex: /\bslowed\b/i, penalty: 45 },
  { term: 'reverb', regex: /\breverb\b/i, penalty: 45 },
  { term: 'remix', regex: /\bremix\b/i, penalty: 32 },
  { term: 'mashup', regex: /\bmash[\s-]?up\b/i, penalty: 42 },
  { term: 'female version', regex: /\bfemale\s*version\b/i, penalty: 28 },
  { term: 'male version', regex: /\bmale\s*version\b/i, penalty: 28 },
  { term: '8d', regex: /\b8d\b/i, penalty: 50 },
  { term: 'unplugged', regex: /\bunplugged\b/i, penalty: 22 },
  { term: 'shorts', regex: /\bshorts\b/i, penalty: 55 },
  { term: 'dj', regex: /\bdj\b/i, penalty: 45 },
  { term: 'status', regex: /\bstatus\b|\bwhatsapp\s*status\b/i, penalty: 60 },
  { term: 'ringtone', regex: /\bringtone\b/i, penalty: 70 },
];

export interface SearchPersonalization {
  likedIds?: Set<string>;
  likedArtists?: Set<string>;
  historyArtistCounts?: Map<string, number>;
  vibeProfile?: UserVibeProfile;
}

const UNOFFICIAL_CHANNEL_REGEX =
  /\b(?:re[\s-]?upload(?:ed)?|fan\s*made|lyrics?\s*channel|whatsapp\s*status|dj\s*remix|music\s*hub|melody\s*zone|status\s*video|shorts?\s*channel|bass\s*boosted|slowed\s*n?\s*reverb)\b/i;

const OFFICIAL_RELEASE_REGEX =
  /\b(?:official|topic|vevo|original\s*(?:soundtrack|motion\s*picture|version)?|saregama|t-series|sony\s*music|universal\s*music|zee\s*music|yrf|tips|shemaroo|eros)\b/i;

const HINDI_FILLER_TOKENS = new Set(['hai', 'hain', 'ka', 'ki', 'ke']);

/**
 * Normalize query or track metadata: lowercase, strip noisy video/audio tags and punctuation,
 * and fold common Hindi/English transliteration variants.
 */
export function normalizeSearchText(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(NOISE_PHRASE_REGEX, ' ')
    .replace(/&amp;/g, 'and')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\bme\b/g, 'mein')
    .replace(/\b(pyaar|pyar|piar)\b/g, 'pyar')
    .replace(/\b(saara|sara)\b/g, 'sara')
    .replace(/\b(deewana|diwana)\b/g, 'diwana')
    .replace(/\b(aashiq|ashiq)\b/g, 'ashiq')
    .replace(/\b(jahaan|jahan)\b/g, 'jahan')
    .replace(/\b(mohabbat|muhabbat)\b/g, 'mohabbat')
    .replace(/\b(zindagi|jindagi)\b/g, 'zindagi')
    .replace(/\b(khwaab|khwab|khwaabon)\b/g, 'khwab')
    .replace(/\b(tere|terey)\b/g, 'tere')
    .replace(/\b(tumhare|tumhaare)\b/g, 'tumhare')
    .replace(/\b(dil|dill)\b/g, 'dil')
    .replace(/\b(aalam|alam)\b/g, 'alam')
    .replace(/\b(raat|rat)\b/g, 'rat')
    .replace(/\b(saath|sath)\b/g, 'sath')
    .replace(/\baa/g, 'a')
    .replace(/\bee/g, 'i')
    .replace(/\boo/g, 'u')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Generate global spell-normalized query variants so upstream catalogs (JioSaavn, iTunes, YouTube)
 * don't miss classic/transliterated songs (e.g. "pyaar -> pyar", "me -> mein", "sara -> saara", drop "hai").
 */
export function buildNormalizedQueryVariants(raw: string): string[] {
  const base = (raw || '').trim();
  if (!base) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (val: string) => {
    const clean = val.replace(/\s+/g, ' ').trim();
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  };

  push(base);

  const noPunct = base
    .replace(/['’`]/g, '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  push(noPunct);

  // Catalog-friendly transliteration expansion (common classic Hindi/Urdu spelling)
  const catalogExpanded = noPunct
    .toLowerCase()
    .replace(/\bpyaar\b/g, 'pyar')
    .replace(/\bme\b/g, 'mein')
    .replace(/\bsara\b/g, 'saara')
    .replace(/\baalam\b/g, 'alam')
    .replace(/\bdeewana\b/g, 'diwana')
    .replace(/\baashiq\b/g, 'ashiq')
    .replace(/\bjahaan\b/g, 'jahan')
    .replace(/\bkhwaab\b/g, 'khwab')
    .replace(/\bhai\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  push(catalogExpanded);

  // Alternate folded variant (e.g. "saara -> sara", "mein -> mein", drop filler words)
  const tokens = catalogExpanded.split(' ').filter(Boolean);
  if (tokens.length >= 3) {
    const compact = tokens
      .filter((t) => !HINDI_FILLER_TOKENS.has(t))
      .map((t) => (t === 'saara' ? 'sara' : t === 'pyaar' ? 'pyar' : t))
      .join(' ');
    push(compact);
  }

  return out.slice(0, 4);
}

/** Returns true when a query looks like a song title or lyric line (3+ words). */
export function isSongTitleOrLyricQuery(raw: string): boolean {
  const tokens = getTokens(normalizeSearchText(raw));
  return tokens.length >= 3;
}

export function getPrimaryArtistNormalized(artist: string): string {
  const first = (artist || '').split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0] || '';
  return normalizeSearchText(first);
}

function getTokens(normalized: string): string[] {
  return normalized ? normalized.split(' ').filter((t) => t.length > 0) : [];
}

/**
 * Compact Levenshtein similarity (0..1) suitable for client-side typo tolerance.
 */
export function levenshteinSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  // Fast exit for wildly different lengths
  if (Math.abs(a.length - b.length) / maxLen > 0.65) return 0;

  const s1 = a.length > 64 ? a.slice(0, 64) : a;
  const s2 = b.length > 64 ? b.slice(0, 64) : b;
  const n = s1.length;
  const m = s2.length;

  let prev = new Array<number>(m + 1);
  let curr = new Array<number>(m + 1);
  for (let j = 0; j <= m; j++) prev[j] = j;

  for (let i = 1; i <= n; i++) {
    curr[0] = i;
    const ch1 = s1.charCodeAt(i - 1);
    for (let j = 1; j <= m; j++) {
      const cost = ch1 === s2.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }

  return 1 - prev[m] / Math.max(n, m);
}

function fuzzyTokenMatch(queryToken: string, candidateTokens: string[]): number {
  if (candidateTokens.includes(queryToken)) return 1;
  let best = 0;
  for (const ct of candidateTokens) {
    if (ct.startsWith(queryToken) || queryToken.startsWith(ct)) {
      const ratio = Math.min(ct.length, queryToken.length) / Math.max(ct.length, queryToken.length);
      if (ratio >= 0.6) best = Math.max(best, 0.88);
    }
    if (queryToken.length >= 4 && ct.length >= 4) {
      const sim = levenshteinSimilarity(queryToken, ct);
      if (sim >= 0.72) best = Math.max(best, sim * 0.95);
    }
  }
  return best;
}

/**
 * Multi-signal fuzzy relevance score:
 * Exact title > Starts-with > All tokens > Partial + Levenshtein typo tolerance.
 */
export function computeFuzzyMatchScore(rawQuery: string, rawTitle: string, rawArtist: string): number {
  const qNorm = normalizeSearchText(rawQuery);
  const tNorm = normalizeSearchText(rawTitle);
  const aNorm = normalizeSearchText(rawArtist);
  if (!qNorm) return 0;

  const qTokens = getTokens(qNorm);
  const tTokens = getTokens(tNorm);
  const aTokens = getTokens(aNorm);
  const combinedTokens = [...tTokens, ...aTokens];

  let score = 0;

  // Title phrase hierarchy: Exact > Starts-with > Substring
  if (tNorm === qNorm) {
    score += 120;
  } else if (tNorm.startsWith(qNorm)) {
    score += 85;
  } else if (tNorm.includes(qNorm)) {
    score += 60;
  } else if (aNorm === qNorm) {
    // User searched an exact artist name
    score += 75;
  } else if (aNorm.startsWith(qNorm)) {
    score += 55;
  } else {
    const titleSim = levenshteinSimilarity(qNorm, tNorm);
    if (titleSim >= 0.75) {
      score += titleSim * 95;
    } else if (tNorm.length > 0 && qNorm.length > 0) {
      const artistSim = levenshteinSimilarity(qNorm, aNorm);
      if (artistSim >= 0.75) score += artistSim * 60;
    }
  }

  // Token overlap with fuzzy Levenshtein matching (handles "deewaaron" / "anuradaha")
  if (qTokens.length > 0) {
    let titleSum = 0;
    let combinedSum = 0;
    let matchedAll = true;
    for (const qt of qTokens) {
      const tHit = fuzzyTokenMatch(qt, tTokens);
      const cHit = Math.max(tHit, fuzzyTokenMatch(qt, combinedTokens));
      titleSum += tHit;
      combinedSum += cHit;
      if (cHit < 0.65) matchedAll = false;
    }
    const titleRatio = titleSum / qTokens.length;
    const combinedRatio = combinedSum / qTokens.length;
    score += titleRatio * 42;
    score += combinedRatio * 34;
    if (matchedAll) score += 28;
  }

  // Bonus if query mentions the artist and the artist matches fuzzily
  if (qTokens.length >= 2 && aTokens.length > 0) {
    const hasArtistHit = aTokens.some(
      (at) => at.length >= 3 && qTokens.some((qt) => fuzzyTokenMatch(qt, [at]) >= 0.78)
    );
    if (hasArtistHit) score += 16;
  }

  return score;
}

/**
 * Intent-aware penalty for cover/karaoke/remix/slowed/lofi/unplugged variants
 * unless the user explicitly searched for that term.
 */
export function computeIntentVariantPenalty(track: Track, rawQuery: string): number {
  const qLower = (rawQuery || '').toLowerCase();
  const hay = `${track.title || ''} ${track.album || ''} ${track.artist || ''}`;
  let penalty = 0;
  for (const rule of INTENT_PENALTY_TERMS) {
    const userAsked =
      rule.regex.test(qLower) || (rule.term === 'lofi' && /\blofi\b|\blo-fi\b/.test(qLower));
    if (userAsked) continue;
    if (rule.regex.test(hay)) {
      penalty += rule.penalty;
    }
  }
  return penalty;
}

function getPopularityValue(track: Track): number {
  return Math.max(0, Number(track.playCount || track.views || track.followerCount || 0));
}

function getPopularityBoost(track: Track): number {
  const pop = getPopularityValue(track);
  if (pop <= 0) return 0;
  // Strong universal log10 curve: 1K plays ≈ +24, 100K ≈ +40, 10M ≈ +56, 100M ≈ +64
  return Math.log10(pop + 1) * 8;
}

function getPersonalizationBoost(track: Track, prefs?: SearchPersonalization): number {
  if (!prefs) return 0;
  let boost = 0;
  if (prefs.likedIds?.has(track.id)) {
    boost += 10;
  }
  const primary = getPrimaryArtistNormalized(track.artist);
  if (primary) {
    if (prefs.likedArtists?.has(primary)) {
      boost += 8;
    }
    const plays = prefs.historyArtistCounts?.get(primary) || 0;
    if (plays > 0) {
      boost += Math.min(12, Math.log10(plays + 1) * 8);
    }
  }
  if (prefs.vibeProfile) {
    const v = classifyTrackVibe(track);
    if ((prefs.vibeProfile.topLanguages.get(v.language) || 0) >= 2) boost += 3.5;
    if ((prefs.vibeProfile.topSubGenres.get(v.subGenre) || 0) >= 2) boost += 4;
    else if ((prefs.vibeProfile.topParentGenres.get(v.parentGenre) || 0) >= 2) boost += 2.5;
    if (v.moods.some((m) => (prefs.vibeProfile!.topMoods.get(m) || 0) >= 2)) boost += 2.5;
    if (v.era !== 'unknown' && (prefs.vibeProfile.topEras.get(v.era) || 0) >= 2) boost += 1.5;
  }
  return boost;
}

function getQueryVibeBoost(track: Track, rawQuery: string): number {
  const intent = computeQueryVibeIntent(rawQuery);
  if (!intent) return 0;
  const v = classifyTrackVibe(track);
  let boost = 0;
  if (intent.isDevotional) {
    return v.isDevotional ? 14 : -18;
  }
  if (intent.language && v.language === intent.language) boost += 8;
  if (intent.era && v.era === intent.era) boost += 8;
  if (intent.subGenre && v.subGenre === intent.subGenre) boost += 10;
  else if (intent.parentGenre && v.parentGenre === intent.parentGenre) boost += 6;
  if (intent.moods?.length) {
    const matches = intent.moods.filter((m) => v.moods.includes(m)).length;
    boost += Math.min(8, matches * 3);
  }
  return boost;
}

/**
 * Detects exact or near-exact artist/title matches (ignoring leading "the ", punctuation,
 * and optional plural "s" like "f16" -> "The F16s") so niche/indie bands are never buried.
 */
export function hasExactArtistOrTitleMatch(
  track: Pick<Track, 'title' | 'artist'>,
  rawQuery: string
): boolean {
  const qNorm = normalizeSearchText(rawQuery);
  if (!qNorm) return false;
  const qCore = qNorm.replace(/^the\s+/, '').trim();
  if (qCore.length < 2) return false;
  const qStem = qCore.length >= 4 && qCore.endsWith('s') ? qCore.slice(0, -1) : qCore;

  const tNorm = normalizeSearchText(track.title);
  const aNorm = normalizeSearchText(track.artist);
  const tCore = tNorm.replace(/^the\s+/, '').trim();
  const aCore = aNorm.replace(/^the\s+/, '').trim();
  const primaryCore = getPrimaryArtistNormalized(track.artist).replace(/^the\s+/, '').trim();

  if (
    tNorm === qNorm ||
    tCore === qCore ||
    aNorm === qNorm ||
    aCore === qCore ||
    primaryCore === qCore
  ) {
    return true;
  }

  if (qCore.length >= 3) {
    const escapedCore = qCore.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const escapedStem = qStem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const wordRe = new RegExp(`\\b(?:the\\s+)?(?:${escapedCore}|${escapedStem}s?)\\b`, 'i');
    if (wordRe.test(tNorm) || wordRe.test(aNorm)) {
      return true;
    }
  }
  return false;
}

/**
 * Score a single track with multi-signal deterministic weighting.
 */
export function scoreTrackMultiSignal(
  track: Track,
  rawQuery: string,
  prefs?: SearchPersonalization
): number {
  const isExact = hasExactArtistOrTitleMatch(track, rawQuery);
  let score = computeFuzzyMatchScore(rawQuery, track.title, track.artist);
  const popBoost = getPopularityBoost(track);
  // Niche/indie exact matches bypass the low-popularity disadvantage
  score += isExact ? Math.max(popBoost, 24) + 36 : popBoost;
  score -= computeIntentVariantPenalty(track, rawQuery);
  score += getPersonalizationBoost(track, prefs);
  score += getQueryVibeBoost(track, rawQuery);

  // Boost official / topic / original releases and penalize unofficial re-upload channels
  const extraChannel = (track as Track & { channelTitle?: string }).channelTitle || '';
  const metaHay = `${track.title || ''} ${track.artist || ''} ${track.album || ''} ${extraChannel}`;
  const qLower = (rawQuery || '').toLowerCase();
  if (OFFICIAL_RELEASE_REGEX.test(metaHay)) {
    score += 12;
  }
  if (/\b(?:original|topic)\b/i.test(metaHay) || /\s-\s*topic$/i.test(track.artist || '')) {
    score += 10;
  }
  if (UNOFFICIAL_CHANNEL_REGEX.test(metaHay) && !UNOFFICIAL_CHANNEL_REGEX.test(qLower)) {
    score -= 35;
  }

  // Subtle preference for directly playable original sources over unresolved metadata
  if (track.source === 'jiosaavn') score += 8;
  else if (track.source === 'local') score += 4;
  else if (track.source === 'youtube') score += isExact ? 2 : -4;
  else if (track.source === 'unresolved') score -= 2;

  return Math.round(score * 100) / 100;
}

function cleanArtistCreditName(raw: string): string {
  return (raw || '')
    .replace(/\s*-\s*topic$/i, '')
    .replace(/\s*(vevo|official\s*(channel|music|audio)?)$/i, '')
    .trim();
}

function splitArtistCredits(raw: string): string[] {
  return (raw || '')
    .split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b|\bwith\b|\bx\b)\s*/i)
    .map(cleanArtistCreditName)
    .filter((name) => name.length >= 2);
}

/**
 * Checks whether an artist name genuinely matches the user's query (token/substring match)
 * so unrelated upstream fallback artists are never injected into search results.
 */
export function artistMatchesQuery(artistName: string, rawQuery: string): boolean {
  const qNorm = normalizeSearchText(rawQuery);
  const aNorm = normalizeSearchText(cleanArtistCreditName(artistName));
  if (!qNorm || !aNorm) return false;
  if (aNorm === qNorm || aNorm.includes(qNorm) || (qNorm.includes(aNorm) && aNorm.length >= 4)) {
    return true;
  }
  const qTokens = getTokens(qNorm).filter((t) => t.length >= 3);
  const aTokens = getTokens(aNorm).filter((t) => t.length >= 3);
  if (qTokens.length === 0 || aTokens.length === 0) return false;
  if (isSongTitleOrLyricQuery(rawQuery)) {
    // On lyric/song queries, only treat artist as a direct query match if most artist tokens appear
    const hits = aTokens.filter((at) => fuzzyTokenMatch(at, qTokens) >= 0.85).length;
    return hits / aTokens.length >= 0.75;
  }
  return qTokens.some((qt) => fuzzyTokenMatch(qt, aTokens) >= 0.85);
}

/**
 * Strictly derive Artists from top-ranked matching tracks, enriching IDs/artwork from
 * matching upstream catalog artist entries when available (never injects unrelated singers).
 */
export function deriveArtistsFromTracks(
  rankedTracks: Track[],
  rawQuery: string,
  catalogArtists: ArtistSummary[] = [],
  limit = 10
): ArtistSummary[] {
  const catalogByNorm = new Map<string, ArtistSummary>();
  for (const a of catalogArtists) {
    const key = normalizeSearchText(cleanArtistCreditName(a.name));
    if (key && !catalogByNorm.has(key)) {
      catalogByNorm.set(key, a);
    }
  }

  const out: ArtistSummary[] = [];
  const seen = new Set<string>();
  const pushArtist = (entry: ArtistSummary) => {
    const key = normalizeSearchText(cleanArtistCreditName(entry.name));
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push(entry);
  };

  const songQuery = isSongTitleOrLyricQuery(rawQuery);

  // For short/artist queries, direct matching catalog artists come first
  if (!songQuery) {
    for (const a of catalogArtists) {
      if (artistMatchesQuery(a.name, rawQuery)) {
        pushArtist(a);
      }
      if (out.length >= limit) return out;
    }
  }

  // Extract artists strictly from the top-ranked matching tracks (primary singer first)
  for (const track of rankedTracks.slice(0, 12)) {
    const credits = splitArtistCredits(track.artist);
    for (let i = 0; i < credits.length; i++) {
      const credit = credits[i];
      const norm = normalizeSearchText(credit);
      if (!norm || norm === 'various artists' || norm === 'unknown artist') continue;
      const catalogHit = catalogByNorm.get(norm);
      if (catalogHit) {
        pushArtist({
          ...catalogHit,
          artwork: catalogHit.artwork || track.artwork || '',
        });
      } else {
        const slug = norm.replace(/\s+/g, '_');
        pushArtist({
          id: i === 0 && track.artistId ? track.artistId : `derived_${slug}`,
          name: credit,
          artwork: track.artwork || '',
          genre: track.genre && track.genre !== 'Music' ? track.genre : 'Artist',
        });
      }
      if (out.length >= limit) return out;
    }
  }

  // Only include direct query-matching catalog artists as a final fallback (never random popular artists)
  for (const a of catalogArtists) {
    if (artistMatchesQuery(a.name, rawQuery)) {
      pushArtist(a);
    }
    if (out.length >= limit) break;
  }

  return out;
}

/**
 * Canonical deduplication: group near-identical tracks
 * (same normalized title + primary artist + duration within ±6s)
 * and keep only the highest-scoring / highest-play-count original version.
 */
export function deduplicateCanonicalTracks(tracks: Track[]): Track[] {
  const buckets: Track[] = [];
  const indexBySig = new Map<string, number[]>();

  for (const track of tracks) {
    const tKey = normalizeSearchText(track.title);
    const aKey = getPrimaryArtistNormalized(track.artist);
    const sig = `${tKey}|${aKey}`;
    const existingIdxs = indexBySig.get(sig);

    let matchedBucketIdx = -1;
    if (existingIdxs) {
      for (const idx of existingIdxs) {
        const other = buckets[idx];
        const durA = track.duration || 0;
        const durB = other.duration || 0;
        if (durA <= 0 || durB <= 0 || Math.abs(durA - durB) <= 6) {
          matchedBucketIdx = idx;
          break;
        }
      }
    }

    if (matchedBucketIdx === -1) {
      const nextIdx = buckets.length;
      buckets.push(track);
      if (existingIdxs) {
        existingIdxs.push(nextIdx);
      } else {
        indexBySig.set(sig, [nextIdx]);
      }
    } else {
      const current = buckets[matchedBucketIdx];
      const nextScore = track.confidence ?? -Infinity;
      const curScore = current.confidence ?? -Infinity;
      const nextPop = getPopularityValue(track);
      const curPop = getPopularityValue(current);

      const shouldReplace =
        nextScore > curScore + 0.5 ||
        (Math.abs(nextScore - curScore) <= 0.5 && nextPop > curPop) ||
        (Math.abs(nextScore - curScore) <= 0.5 &&
          nextPop === curPop &&
          track.source === 'jiosaavn' &&
          current.source !== 'jiosaavn');

      if (shouldReplace) {
        buckets[matchedBucketIdx] = track;
      }
    }
  }

  return buckets;
}

const ADMIN_BLOCKLIST_KEY = 'luma_admin_blocklist_v1';

export function getAdminBlocklistTerms(): string[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(ADMIN_BLOCKLIST_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr)
      ? arr.map((s) => String(s || '').trim().toLowerCase()).filter(Boolean)
      : [];
  } catch {
    return [];
  }
}

export function setAdminBlocklistTerms(terms: string[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const clean = Array.from(new Set(terms.map((t) => t.trim().toLowerCase()).filter(Boolean)));
    localStorage.setItem(ADMIN_BLOCKLIST_KEY, JSON.stringify(clean));
  } catch {
    // ignore quota
  }
}

export function isBlockedByAdmin(
  item:
    | {
        id?: string;
        youtubeId?: string;
        artistId?: string;
        title?: string;
        name?: string;
        artist?: string;
        channelTitle?: string;
        album?: string;
      }
    | null
    | undefined,
  terms?: string[]
): boolean {
  if (!item) return false;
  const blocklist = terms ?? getAdminBlocklistTerms();
  if (!blocklist.length) return false;

  const exactIds = [item.id, item.youtubeId, item.artistId]
    .map((v) => String(v || '').trim().toLowerCase())
    .filter(Boolean);
  if (exactIds.some((id) => blocklist.includes(id))) return true;

  const hay = `${item.id || ''} ${item.youtubeId || ''} ${item.artistId || ''} ${item.title || ''} ${item.name || ''} ${item.artist || ''} ${item.channelTitle || ''} ${item.album || ''}`.toLowerCase();
  return blocklist.some((term) => term && hay.includes(term));
}

/**
 * Full deterministic ranking + canonical deduplication pipeline.
 */
export function rankSearchTracks(
  tracks: Track[],
  rawQuery: string,
  prefs?: SearchPersonalization
): Track[] {
  if (!tracks.length) return [];
  const blocklist = getAdminBlocklistTerms();
  const visible =
    blocklist.length > 0
      ? tracks.filter((t) => !isBlockedByAdmin(t as Track & { channelTitle?: string }, blocklist))
      : tracks;
  const scored = visible.map((track) => ({
    ...track,
    confidence: scoreTrackMultiSignal(track, rawQuery, prefs),
  }));
  return deduplicateCanonicalTracks(scored).sort((a, b) => {
    const scoreDiff = (b.confidence || 0) - (a.confidence || 0);
    if (Math.abs(scoreDiff) > 0.01) return scoreDiff;
    return getPopularityValue(b) - getPopularityValue(a);
  });
}

// ---------------------------------------------------------------------------
// In-memory LRU Cache (last 30 normalized queries for instant repeat/backspace)
// ---------------------------------------------------------------------------
const LRU_MAX_ENTRIES = 30;
const rankedSearchLru = new Map<string, WaterfallSearchResult>();

export function getRankedSearchLru(rawQuery: string): WaterfallSearchResult | null {
  const key = normalizeSearchText(rawQuery);
  if (!key) return null;
  const hit = rankedSearchLru.get(key);
  if (!hit) return null;
  // Refresh LRU recency
  rankedSearchLru.delete(key);
  rankedSearchLru.set(key, hit);
  return hit;
}

export function setRankedSearchLru(rawQuery: string, result: WaterfallSearchResult): void {
  const key = normalizeSearchText(rawQuery);
  if (!key) return;
  if (rankedSearchLru.has(key)) {
    rankedSearchLru.delete(key);
  } else if (rankedSearchLru.size >= LRU_MAX_ENTRIES) {
    const oldestKey = rankedSearchLru.keys().next().value;
    if (oldestKey !== undefined) rankedSearchLru.delete(oldestKey);
  }
  rankedSearchLru.set(key, result);
}

export function clearRankedSearchLru(): void {
  rankedSearchLru.clear();
}
