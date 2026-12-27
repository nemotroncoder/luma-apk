import { cleanOfficialQueue, DEFAULT_SETTINGS, isValidOriginalTrack } from './constants';
import { EMPTY_TASTE_PROFILE, normalizeTasteProfile, recordTasteSignal } from './tasteEngine';
import type {
  AppSettings,
  ArtistSummary,
  DaylistData,
  PlayEvent,
  Playlist,
  SearchHistoryItem,
  TasteProfile,
  Track,
  UserSession,
} from '../types/music';

const KEYS = {
  settings: 'luma_settings',
  liked: 'luma_liked_tracks',
  playlists: 'luma_playlists',
  favoriteArtists: 'luma_favorite_artists',
  taste: 'luma_taste_profile',
  history: 'luma_play_history',
  searchHistory: 'luma_search_history',
  ytCache: 'luma_yt_cache',
  streamCache: 'luma_stream_resolve_cache',
  customLyrics: 'luma_custom_lyrics',
  clientId: 'luma_client_id',
  daylist: 'luma_daylist_cache_v2',
  lastQueue: 'luma_last_queue',
  lastTrack: 'luma_last_track',
  lastPlaybackPos: 'luma_last_playback_pos',
  session: 'luma_session',
  seededRecs: 'luma_artist_seeded_recs_v2',
} as const;

let activeStorageUserId: string | null = null;

/**
 * Sets the active user scope for all user-specific localStorage keys.
 * Ensures Wrapped stats, play history, liked tracks, playlists, and recommendations
 * never bleed across accounts on a shared device.
 */
export function setActiveStorageUserId(userId: string | null): void {
  activeStorageUserId = userId ? userId.trim() : null;
}

function keySuffix(baseKey: string): string {
  return baseKey.replace(/^luma_/, '');
}

function scopedKey(baseKey: string): string {
  const uid = activeStorageUserId || 'guest';
  return `luma_${uid}_${keySuffix(baseKey)}`;
}

function legacyScopedKey(baseKey: string): string {
  return activeStorageUserId ? `${baseKey}:${activeStorageUserId}` : `${baseKey}:guest`;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function readUserJson<T>(baseKey: string, fallback: T): T {
  try {
    const primary = localStorage.getItem(scopedKey(baseKey));
    if (primary !== null) return JSON.parse(primary) as T;
    const legacy = localStorage.getItem(legacyScopedKey(baseKey));
    if (legacy !== null) return JSON.parse(legacy) as T;
    return fallback;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // quota full — ignore gracefully
  }
}

export function getClientId(): string {
  try {
    let id = localStorage.getItem(KEYS.clientId);
    if (!id) {
      id = `usr_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
      localStorage.setItem(KEYS.clientId, id);
    }
    return id;
  } catch {
    return `usr_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
  }
}

export function loadSettings(): AppSettings {
  return { ...DEFAULT_SETTINGS, ...readUserJson<Partial<AppSettings>>(KEYS.settings, {}) };
}
export function saveSettings(settings: AppSettings): void {
  writeJson(scopedKey(KEYS.settings), settings);
}

export function loadLikedTracks(): Track[] {
  return readUserJson<Track[]>(KEYS.liked, []);
}
export function saveLikedTracks(tracks: Track[]): void {
  writeJson(scopedKey(KEYS.liked), tracks);
}

export function loadPlaylists(): Playlist[] {
  return readUserJson<Playlist[]>(KEYS.playlists, []);
}
export function savePlaylists(playlists: Playlist[]): void {
  writeJson(scopedKey(KEYS.playlists), playlists);
}

export function loadFavoriteArtists(): ArtistSummary[] {
  return readUserJson<ArtistSummary[]>(KEYS.favoriteArtists, []);
}
export function saveFavoriteArtists(artists: ArtistSummary[]): void {
  writeJson(scopedKey(KEYS.favoriteArtists), artists);
}

export function loadTasteProfile(): TasteProfile {
  return normalizeTasteProfile(readUserJson<Partial<TasteProfile>>(KEYS.taste, EMPTY_TASTE_PROFILE()));
}
export function saveTasteProfile(profile: TasteProfile): void {
  writeJson(scopedKey(KEYS.taste), { ...profile, updatedAt: Date.now() });
}

export function applyTasteDelta(
  profile: TasteProfile,
  artist: string,
  genre: string | undefined,
  delta: number,
  trackId?: string,
  title?: string
): TasteProfile {
  return recordTasteSignal(profile, { id: trackId, title, artist, genre }, delta);
}

export function loadPlayHistory(): PlayEvent[] {
  return readUserJson<PlayEvent[]>(KEYS.history, []);
}
export function savePlayHistory(events: PlayEvent[]): void {
  writeJson(scopedKey(KEYS.history), events.slice(0, 600));
}

export function loadSearchHistory(): SearchHistoryItem[] {
  return readUserJson<SearchHistoryItem[]>(KEYS.searchHistory, []).slice(0, 20);
}
export function saveSearchHistory(items: SearchHistoryItem[]): void {
  writeJson(scopedKey(KEYS.searchHistory), items.slice(0, 20));
}

export function loadCachedDaylist(): DaylistData | null {
  const cached = readUserJson<DaylistData | null>(KEYS.daylist, null);
  if (!cached) return null;
  const cleanTracks = (cached.tracks || []).filter((t) => isValidOriginalTrack(t));
  if (cleanTracks.length === 0) return null;
  return { ...cached, tracks: cleanTracks };
}
export function saveCachedDaylist(data: DaylistData): void {
  writeJson(scopedKey(KEYS.daylist), {
    ...data,
    tracks: (data.tracks || []).filter((t) => isValidOriginalTrack(t)),
  });
}

export interface StoredArtistSeededFeed {
  artistKey: string;
  tracks: Track[];
  dailyMixes: Array<{ id: string; title: string; subtitle: string; tracks: Track[] }>;
  updatedAt: number;
}

export function loadArtistSeededRecs(): StoredArtistSeededFeed | null {
  const cached = readUserJson<StoredArtistSeededFeed | null>(KEYS.seededRecs, null);
  if (!cached) return null;
  const cleanTracks = (cached.tracks || []).filter((t) => isValidOriginalTrack(t));
  const cleanMixes = (cached.dailyMixes || [])
    .map((m) => ({ ...m, tracks: (m.tracks || []).filter((t) => isValidOriginalTrack(t)) }))
    .filter((m) => m.tracks.length > 0);
  if (cleanTracks.length === 0 && cleanMixes.length === 0) return null;
  return { ...cached, tracks: cleanTracks, dailyMixes: cleanMixes };
}
export function saveArtistSeededRecs(feed: StoredArtistSeededFeed): void {
  writeJson(scopedKey(KEYS.seededRecs), {
    ...feed,
    tracks: (feed.tracks || []).filter((t) => isValidOriginalTrack(t)),
    dailyMixes: (feed.dailyMixes || [])
      .map((m) => ({ ...m, tracks: (m.tracks || []).filter((t) => isValidOriginalTrack(t)) }))
      .filter((m) => m.tracks.length > 0),
  });
}
export function clearStaleRecommendationCaches(): void {
  try {
    for (const k of [KEYS.daylist, KEYS.seededRecs, 'luma_daylist_cache', 'luma_artist_seeded_recs']) {
      localStorage.removeItem(scopedKey(k));
      localStorage.removeItem(legacyScopedKey(k));
    }
    sessionStorage.removeItem('luma_session_daylist');
  } catch {
    // ignore
  }
}

interface YtCacheEntry {
  results: Track[];
  timestamp: number;
}
const YT_CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 7;

export function getLocalYtCache(queryKey: string): Track[] | null {
  const all = readJson<Record<string, YtCacheEntry>>(KEYS.ytCache, {});
  const hit = all[queryKey];
  if (!hit || Date.now() - hit.timestamp > YT_CACHE_TTL_MS) return null;
  return hit.results;
}

export function setLocalYtCache(queryKey: string, results: Track[]): void {
  const all = readJson<Record<string, YtCacheEntry>>(KEYS.ytCache, {});
  all[queryKey] = { results, timestamp: Date.now() };
  const keys = Object.keys(all);
  if (keys.length > 60) {
    keys.sort((a, b) => all[a].timestamp - all[b].timestamp);
    for (let i = 0; i < keys.length - 60; i++) delete all[keys[i]];
  }
  writeJson(KEYS.ytCache, all);
}

// Single-video YouTube fallback cache mirroring Supabase `yt_search_cache`
export interface LocalYtVideoCacheEntry {
  query_key: string;
  video_id: string;
  title: string;
  channel: string;
  duration_sec: number;
  timestamp: number;
}
const YT_VIDEO_CACHE_KEY = 'luma_yt_video_cache';
const YT_VIDEO_CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days

export function getLocalYtVideoCache(queryKey: string): LocalYtVideoCacheEntry | null {
  if (!queryKey) return null;
  const all = readJson<Record<string, LocalYtVideoCacheEntry>>(YT_VIDEO_CACHE_KEY, {});
  const hit = all[queryKey];
  if (!hit?.video_id || Date.now() - hit.timestamp > YT_VIDEO_CACHE_TTL_MS) return null;
  return hit;
}

export function setLocalYtVideoCache(entry: Omit<LocalYtVideoCacheEntry, 'timestamp'>): void {
  if (!entry.query_key || !entry.video_id) return;
  const all = readJson<Record<string, LocalYtVideoCacheEntry>>(YT_VIDEO_CACHE_KEY, {});
  all[entry.query_key] = { ...entry, timestamp: Date.now() };
  const keys = Object.keys(all);
  if (keys.length > 300) {
    keys.sort((a, b) => all[a].timestamp - all[b].timestamp);
    for (let i = 0; i < keys.length - 300; i++) delete all[keys[i]];
  }
  writeJson(YT_VIDEO_CACHE_KEY, all);
}

// Daily YouTube Data API search.list quota guard (resets at local midnight)
const YT_QUOTA_KEY = 'luma_yt_quota_guard';
export const YT_DAILY_SEARCH_LIMIT = 40; // 40 * 100 units = 4,000 units hard daily cap (resets at midnight)

interface YtQuotaState {
  date: string;
  searchCalls: number;
}

function getLocalDateKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getYtDailySearchUsage(): YtQuotaState {
  const today = getLocalDateKey();
  const stored = readJson<Partial<YtQuotaState>>(YT_QUOTA_KEY, {});
  if (stored.date !== today || typeof stored.searchCalls !== 'number') {
    return { date: today, searchCalls: 0 };
  }
  return { date: today, searchCalls: Math.max(0, Math.floor(stored.searchCalls)) };
}

export function canUseYtDataApiSearch(limit = YT_DAILY_SEARCH_LIMIT): boolean {
  return getYtDailySearchUsage().searchCalls < limit;
}

export function recordYtDataApiSearchCall(): number {
  const current = getYtDailySearchUsage();
  const next: YtQuotaState = { date: current.date, searchCalls: current.searchCalls + 1 };
  writeJson(YT_QUOTA_KEY, next);
  return next.searchCalls;
}

// 2-hour persistent stream URL resolution cache for <300ms replays & Prev skips
interface ResolvedStreamEntry {
  track: Track;
  expiresAt: number;
}
const STREAM_CACHE_TTL_MS = 1000 * 60 * 60 * 2;
const memoryStreamCache = new Map<string, ResolvedStreamEntry>();

export function getCachedResolvedTrack(key: string): Track | null {
  const mem = memoryStreamCache.get(key);
  if (mem && Date.now() < mem.expiresAt) return mem.track;
  const all = readJson<Record<string, ResolvedStreamEntry>>(KEYS.streamCache, {});
  const disk = all[key];
  if (disk && Date.now() < disk.expiresAt) {
    memoryStreamCache.set(key, disk);
    return disk.track;
  }
  return null;
}

export function setCachedResolvedTrack(key: string, track: Track): void {
  const entry: ResolvedStreamEntry = {
    track,
    expiresAt: Date.now() + STREAM_CACHE_TTL_MS,
  };
  memoryStreamCache.set(key, entry);
  const all = readJson<Record<string, ResolvedStreamEntry>>(KEYS.streamCache, {});
  all[key] = entry;
  const keys = Object.keys(all);
  if (keys.length > 80) {
    keys.sort((a, b) => all[a].expiresAt - all[b].expiresAt);
    for (let i = 0; i < keys.length - 80; i++) delete all[keys[i]];
  }
  writeJson(KEYS.streamCache, all);
}

export function invalidateCachedResolvedTrack(key: string): void {
  memoryStreamCache.delete(key);
  try {
    const all = readJson<Record<string, ResolvedStreamEntry>>(KEYS.streamCache, {});
    if (key in all) {
      delete all[key];
      writeJson(KEYS.streamCache, all);
    }
  } catch {
    // ignore storage errors
  }
}

// User-pasted custom lyrics saved locally (scoped per user)
export function getCustomLyrics(trackKey: string): string | null {
  const all = readUserJson<Record<string, string>>(KEYS.customLyrics, {});
  return all[trackKey] || null;
}

export function saveCustomLyrics(trackKey: string, text: string): void {
  const all = readUserJson<Record<string, string>>(KEYS.customLyrics, {});
  if (!text.trim()) {
    delete all[trackKey];
  } else {
    all[trackKey] = text;
  }
  writeJson(scopedKey(KEYS.customLyrics), all);
}

export function loadLastTrack(): Track | null {
  return readUserJson<Track | null>(KEYS.lastTrack, null);
}
export function saveLastTrack(track: Track | null): void {
  writeJson(scopedKey(KEYS.lastTrack), track);
}

export function loadLastQueue(): Track[] {
  const raw = readUserJson<Track[]>(KEYS.lastQueue, []);
  return Array.isArray(raw) ? cleanOfficialQueue(raw) : [];
}
export function saveLastQueue(queue: Track[]): void {
  writeJson(scopedKey(KEYS.lastQueue), queue.slice(0, 60));
}

export interface SavedPlaybackPosition {
  trackId: string;
  currentTime: number;
  position: number;
  streamUrl?: string;
  expiresAt?: number;
  savedAt: number;
}

function lastPlaybackKey(userId?: string | null): string {
  const uid = userId !== undefined ? (userId ? userId.trim() : null) : activeStorageUserId;
  return `${uid || 'guest'}_last_playback`;
}

export function loadLastPlaybackPosition(): SavedPlaybackPosition | null {
  const primary = readJson<Partial<SavedPlaybackPosition> | null>(lastPlaybackKey(), null);
  const legacy = primary ? null : readJson<Partial<SavedPlaybackPosition> | null>(scopedKey(KEYS.lastPlaybackPos), null);
  const data = primary || legacy;
  const pos =
    typeof data?.currentTime === 'number' && Number.isFinite(data.currentTime)
      ? data.currentTime
      : typeof data?.position === 'number' && Number.isFinite(data.position)
        ? data.position
        : -1;
  if (!data || !data.trackId || pos < 0) return null;
  return {
    trackId: data.trackId,
    currentTime: pos,
    position: pos,
    streamUrl: typeof data.streamUrl === 'string' && data.streamUrl ? data.streamUrl : undefined,
    expiresAt: typeof data.expiresAt === 'number' && Number.isFinite(data.expiresAt) ? data.expiresAt : undefined,
    savedAt: typeof data.savedAt === 'number' ? data.savedAt : Date.now(),
  };
}

export function saveLastPlaybackPosition(
  trackId: string,
  position: number,
  streamUrl?: string,
  expiresAt?: number
): void {
  if (!trackId || !Number.isFinite(position)) return;
  const safePos = Math.max(0, position);
  const payload: SavedPlaybackPosition = {
    trackId,
    currentTime: safePos,
    position: safePos,
    savedAt: Date.now(),
  };
  if (streamUrl && !streamUrl.startsWith('blob:')) {
    payload.streamUrl = streamUrl;
    payload.expiresAt = expiresAt || Date.now() + 1000 * 60 * 60 * 2;
  }
  writeJson(lastPlaybackKey(), payload);
}

// Logged-in user session persisted under `luma_session` for 0ms startup load
export function loadSession(): UserSession | null {
  const s = readJson<UserSession | null>(KEYS.session, null);
  if (!s || !s.userId || !s.username) return null;
  return s;
}

export function saveSession(session: UserSession | null): void {
  try {
    if (!session) {
      localStorage.removeItem(KEYS.session);
    } else {
      localStorage.setItem(KEYS.session, JSON.stringify(session));
    }
  } catch {
    // ignore quota errors
  }
}

export function clearUserScopedCache(userId?: string | null): void {
  const prev = activeStorageUserId;
  if (userId !== undefined) activeStorageUserId = userId ? userId.trim() : null;
  try {
    const userKeys = [
      KEYS.settings,
      KEYS.liked,
      KEYS.playlists,
      KEYS.favoriteArtists,
      KEYS.taste,
      KEYS.history,
      KEYS.searchHistory,
      KEYS.daylist,
      KEYS.seededRecs,
      KEYS.lastQueue,
      KEYS.lastTrack,
      KEYS.lastPlaybackPos,
      KEYS.customLyrics,
    ];
    for (const k of userKeys) {
      localStorage.removeItem(scopedKey(k));
      localStorage.removeItem(legacyScopedKey(k));
      localStorage.removeItem(k); // also purge any legacy unscoped key
    }
    localStorage.removeItem(lastPlaybackKey(userId));
    const uidScope = userId ? userId.trim() : prev;
    if (uidScope) {
      localStorage.removeItem(`${uidScope}_user_track_signals_v1`);
      localStorage.removeItem(`luma_lyrics_offsets_ms_v1:${uidScope}`);
      localStorage.removeItem(`luma_lyrics_offsets_v1:${uidScope}`);
      localStorage.removeItem(`luma_mood_playlists_${uidScope}`);
      localStorage.removeItem(`luma_recently_shown_tracks_${uidScope}`);
      sessionStorage.removeItem(`luma_session_daylist:${uidScope}`);
    }
    localStorage.removeItem('guest_user_track_signals_v1');
    localStorage.removeItem('luma_lyrics_offsets_ms_v1');
    localStorage.removeItem('luma_lyrics_offsets_v1');
    localStorage.removeItem('luma_local_users'); // purge any legacy mock user store
    sessionStorage.removeItem('luma_session_daylist');
  } catch {
    // ignore
  } finally {
    activeStorageUserId = prev;
  }
}

export function clearSupabaseAuthStorageTokens(): void {
  const purge = (store: Storage | undefined) => {
    if (!store) return;
    try {
      const toRemove: string[] = [];
      for (let i = 0; i < store.length; i++) {
        const key = store.key(i);
        if (key && /^sb-.*-auth-token/i.test(key)) {
          toRemove.push(key);
        }
      }
      for (const k of toRemove) store.removeItem(k);
    } catch {
      // ignore storage errors
    }
  };
  purge(typeof localStorage !== 'undefined' ? localStorage : undefined);
  purge(typeof sessionStorage !== 'undefined' ? sessionStorage : undefined);
}
