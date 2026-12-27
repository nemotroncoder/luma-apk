/**
 * Deterministic session refresh seed & anti-repeat track rotation helper.
 * Powers fresh shuffling and rolling recently-shown deprioritization across
 * all auto-generated For You and Mood playlists without extra dependencies.
 */

const RECENTLY_SHOWN_PREFIX = 'luma_recently_shown_tracks_';
const MAX_RECENTLY_SHOWN = 100;

const memRecentlyShown = new Map<string, string[]>();

/** Generates a fresh unique seed string for each cold app open or manual Refresh. */
export function generateRefreshSeed(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Deterministic 32-bit FNV-1a hash of a seed string. */
export function hashSeedString(seed: string): number {
  let h = 0x811c9dc5;
  const s = seed || 'luma-default-seed';
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Deterministic Mulberry32 PRNG derived from a string seed + optional salt. */
export function createSeededRng(seed: string, salt = ''): () => number {
  let s = hashSeedString(salt ? `${seed}::${salt}` : seed);
  return () => {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministically shuffles an array using `refreshSeed` and an optional salt. */
export function seededShuffle<T>(items: T[], seed: string, salt = ''): T[] {
  if (items.length <= 1) return [...items];
  const rng = createSeededRng(seed, salt);
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Picks a deterministic index `[0, length)` from a string seed + salt. */
export function seededPickIndex(length: number, seed: string, salt = ''): number {
  if (length <= 1) return 0;
  return Math.floor(createSeededRng(seed, salt)() * length);
}

function storageKeyFor(userId: string): string {
  return `${RECENTLY_SHOWN_PREFIX}${userId}`;
}

/** Loads the user's rolling list of recently shown track IDs (capped at ~100). */
export function loadRecentlyShownTrackIds(userId?: string | null): string[] {
  const uid = (userId || '').trim();
  if (!uid) return [];
  const mem = memRecentlyShown.get(uid);
  if (mem) return mem;
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(storageKeyFor(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const list = parsed.filter((x): x is string => typeof x === 'string' && x.length > 0).slice(0, MAX_RECENTLY_SHOWN);
    memRecentlyShown.set(uid, list);
    return list;
  } catch {
    return [];
  }
}

/** Records newly shown track IDs at the front of the user's rolling 100-item history. */
export function recordRecentlyShownTrackIds(
  userId: string | null | undefined,
  trackIds: string[]
): void {
  const uid = (userId || '').trim();
  if (!uid || trackIds.length === 0) return;
  const existing = loadRecentlyShownTrackIds(uid);
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const id of [...trackIds, ...existing]) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    merged.push(id);
    if (merged.length >= MAX_RECENTLY_SHOWN) break;
  }
  memRecentlyShown.set(uid, merged);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(storageKeyFor(uid), JSON.stringify(merged));
    }
  } catch {
    // ignore quota errors
  }
}

/** Clears recently-shown rotation history for a user on logout/switch. */
export function clearRecentlyShownTrackIds(userId?: string | null): void {
  const uid = (userId || '').trim();
  if (uid) {
    memRecentlyShown.delete(uid);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(storageKeyFor(uid));
      }
    } catch {
      // ignore
    }
    return;
  }
  memRecentlyShown.clear();
}

/**
 * Reorders a candidate pool using `refreshSeed` while deprioritizing tracks
 * that were recently shown in the previous refresh/session.
 * Older tracks are only appended after fresh candidates run low.
 */
export function rotateTracksAvoidingRecent<T extends { id: string }>(
  tracks: T[],
  recentlyShownIds: Iterable<string>,
  seed: string,
  salt = ''
): T[] {
  if (tracks.length <= 1) return [...tracks];
  const recentSet =
    recentlyShownIds instanceof Set ? recentlyShownIds : new Set(recentlyShownIds);
  const fresh: T[] = [];
  const seen: T[] = [];
  for (const t of tracks) {
    if (recentSet.has(t.id)) seen.push(t);
    else fresh.push(t);
  }
  return [
    ...seededShuffle(fresh, seed, `${salt}:fresh`),
    ...seededShuffle(seen, seed, `${salt}:seen`),
  ];
}
