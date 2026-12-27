import type { RealtimeChannel } from '@supabase/supabase-js';
import { getSupabase, isSupabaseConfigured } from './supabase';
import { EMPTY_TASTE_PROFILE, normalizeTasteProfile } from './tasteEngine';
import type {
  ArtistSummary,
  EqSettings,
  PlayEvent,
  Playlist,
  SearchHistoryItem,
  TasteProfile,
  Track,
} from '../types/music';

export interface CloudTopTrackRow {
  user_id: string;
  track_id: string;
  title: string;
  artist: string;
  album?: string;
  cover_url?: string;
  artwork: string;
  duration_sec?: number;
  genre: string;
  play_count: number;
  skip_count: number;
  skipped_early_count?: number;
  total_seconds: number;
  last_played_at: string;
  track_json?: Track | null;
}

interface RawUserTrackHistoryRow {
  user_id: string;
  track_id: string;
  title?: string;
  artist?: string;
  album?: string;
  cover_url?: string;
  duration_sec?: number;
  genre?: string;
  play_count?: number;
  skipped_early_count?: number;
  last_played_at?: string;
}

export interface CloudListeningEventRow {
  id?: string;
  user_id: string;
  track_id: string;
  title: string;
  artist: string;
  artwork: string;
  genre: string;
  duration_played: number;
  track_duration: number;
  completed: boolean;
  skipped_early: boolean;
  track_json?: Track | null;
  played_at: string;
}

export interface CloudPlaybackState {
  currentTrack: Track | null;
  currentIndex: number;
  progressSeconds: number;
  queue: Track[];
  shuffle: boolean;
  repeatMode: 'off' | 'all' | 'one';
  updatedAt?: string;
}

export interface CloudLibraryState {
  likedTracks: Track[];
  playlists: Playlist[];
  followedArtists: ArtistSummary[];
  updatedAt?: string;
}

export interface CloudPreferencesState {
  displayName: string;
  lyricsSyncMode: 'synced' | 'plain';
  audioQuality: 'auto' | 'high' | 'normal';
  autoplayEnabled: boolean;
  crossfadeSeconds: number;
  privateSession: boolean;
  offlineMode: boolean;
  onboardingCompleted?: boolean;
  selectedArtists?: ArtistSummary[];
  preferredGenres?: string[];
  eqSettings?: EqSettings;
  playlists?: Playlist[];
  searchHistory?: SearchHistoryItem[];
  preferredArtists?: ArtistSummary[];
  updatedAt?: string;
}

export interface CloudTrackSignalRow {
  trackId: string;
  title?: string;
  artist: string;
  mood: string;
  signal: 'skip' | 'complete' | 'like';
  scoreDelta: number;
  playedSeconds: number;
  createdAt: string;
}

export interface FullCloudUserState {
  listeningEvents: PlayEvent[];
  listeningHistory: PlayEvent[];
  topTracks: CloudTopTrackRow[];
  playbackState: CloudPlaybackState | null;
  library: CloudLibraryState | null;
  playlists: Playlist[] | null;
  likedSongs: Track[] | null;
  preferences: CloudPreferencesState | null;
  lyricsOffsets: Record<string, number>;
  searchHistory: SearchHistoryItem[] | null;
  tasteProfile: TasteProfile | null;
  signals: CloudTrackSignalRow[];
}

export interface CloudSyncCallbacks {
  onLibrary?: (library: CloudLibraryState) => void;
  onPlaylistsChanged?: () => void;
  onLikedSongsChanged?: () => void;
  onPreferences?: (prefs: CloudPreferencesState) => void;
  onPlaybackState?: (state: CloudPlaybackState) => void;
  onSearchHistory?: (items: SearchHistoryItem[]) => void;
  onLyricsOffset?: (trackKey: string, offsetMs: number) => void;
  onTasteProfile?: (profile: TasteProfile) => void;
  onListeningEvent?: (event: PlayEvent) => void;
  onTopTracksDirty?: () => void;
  onSignal?: (signal: CloudTrackSignalRow) => void;
}

// Track tables that do not yet exist in the user's Supabase project so we fail softly without spamming
const unavailableTables = new Set<string>();
// Per-table 401/403 RLS backoff timestamps to avoid noisy repeated failures without crashing UI
const tableAuthBlockedUntil = new Map<string, number>();

function isAuthOrRlsError(err: { code?: string; message?: string; status?: number } | null): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    err.status === 401 ||
    err.status === 403 ||
    code === '42501' ||
    msg.includes('permission denied') ||
    msg.includes('row-level security')
  );
}

function isTableBlocked(table: string): boolean {
  if (unavailableTables.has(table)) return true;
  const until = tableAuthBlockedUntil.get(table) || 0;
  return Date.now() < until;
}

function isTableUnavailable(err: { code?: string; message?: string; status?: number } | null): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    err.status === 404 ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table')
  );
}

function logCloudError(
  table: string,
  op: string,
  err: { code?: string; message?: string; status?: number } | unknown
): void {
  const e = (err && typeof err === 'object' ? err : { message: String(err) }) as {
    code?: string;
    message?: string;
    status?: number;
  };
  const statusPart = e.status ? ` HTTP ${e.status}` : '';
  const codePart = e.code ? ` (${e.code})` : '';
  console.warn(`[Luma Sync] Table "${table}" ${op} failed${statusPart}${codePart}: ${e.message || 'Unknown error'}`);
}

function noteIfMissing(
  table: string,
  err: { code?: string; message?: string; status?: number } | null,
  op = 'request'
): boolean {
  if (!err) return false;
  if (isTableUnavailable(err)) {
    if (!unavailableTables.has(table)) {
      logCloudError(table, op, err);
    }
    unavailableTables.add(table);
    return true;
  }
  if (isAuthOrRlsError(err)) {
    tableAuthBlockedUntil.set(table, Date.now() + 60 * 1000);
    logCloudError(table, `${op} [auth/RLS backoff 60s]`, err);
    return true;
  }
  logCloudError(table, op, err);
  return false;
}

let prefsExtraColsAvailable = true;

function isMissingColumnError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return code === '42703' || code === 'PGRST204' || (msg.includes('column') && msg.includes('does not exist'));
}

export function derivePreferredGenres(artists: ArtistSummary[]): string[] {
  const counts = new Map<string, number>();
  for (const a of artists) {
    const raw = (a.genre || '').trim();
    if (!raw || raw.toLowerCase() === 'artist' || raw.toLowerCase() === 'music') continue;
    counts.set(raw, (counts.get(raw) || 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([g]) => g)
    .slice(0, 12);
}

interface RawUserPlaylistRow {
  id: string;
  user_id?: string;
  name?: string;
  description?: string | null;
  artwork?: string | null;
  tracks?: Track[] | null;
  source_url?: string | null;
  is_public?: boolean | null;
  created_at?: string | number | null;
}

interface RawUserLikedSongRow {
  track_id: string;
  title?: string;
  artist?: string;
  album?: string;
  artwork?: string;
  duration_sec?: number;
  genre?: string;
  track_json?: Track | null;
  liked_at?: string | null;
}

interface RawUserListeningHistoryRow {
  id?: string;
  user_id?: string;
  track_id: string;
  title?: string;
  artist?: string;
  album?: string;
  artwork?: string;
  genre?: string;
  duration_played?: number;
  track_duration?: number;
  completed?: boolean;
  skipped_early?: boolean;
  track_json?: Track | null;
  played_at?: string;
}

function mapPlaylistRow(row: RawUserPlaylistRow): Playlist {
  const createdAt =
    typeof row.created_at === 'number'
      ? row.created_at
      : row.created_at
        ? Date.parse(String(row.created_at)) || Date.now()
        : Date.now();
  return {
    id: row.id,
    name: row.name || 'Untitled Playlist',
    description: row.description || undefined,
    artwork: row.artwork || undefined,
    tracks: Array.isArray(row.tracks) ? row.tracks : [],
    sourceUrl: row.source_url || undefined,
    isPublic: row.is_public !== false,
    createdAt,
  };
}

function mapLikedSongRow(row: RawUserLikedSongRow): Track {
  const addedAt = row.liked_at ? Date.parse(row.liked_at) || Date.now() : Date.now();
  if (row.track_json && typeof row.track_json === 'object' && row.track_json.id) {
    return { ...row.track_json, addedAt };
  }
  return {
    id: row.track_id,
    title: row.title || 'Untitled',
    artist: row.artist || 'Unknown Artist',
    album: row.album || '',
    artwork: row.artwork || '',
    duration: Math.max(0, Number(row.duration_sec) || 0),
    genre: row.genre || 'Music',
    source: row.track_id.startsWith('yt_')
      ? 'youtube'
      : row.track_id.startsWith('saavn_')
        ? 'jiosaavn'
        : 'unresolved',
    youtubeId: row.track_id.startsWith('yt_') ? row.track_id.slice(3) : undefined,
    addedAt,
  };
}

function mapListeningHistoryRow(row: RawUserListeningHistoryRow): PlayEvent {
  const durPlayed = Math.max(0, Number(row.duration_played) || 0);
  const trackDur = Math.max(durPlayed, Number(row.track_duration) || row.track_json?.duration || 0);
  const tr: Track =
    row.track_json && typeof row.track_json === 'object' && row.track_json.id
      ? row.track_json
      : {
          id: row.track_id,
          title: row.title || 'Untitled',
          artist: row.artist || 'Unknown Artist',
          album: row.album || '',
          artwork: row.artwork || '',
          duration: trackDur,
          genre: row.genre || 'Music',
          source: row.track_id.startsWith('yt_')
            ? 'youtube'
            : row.track_id.startsWith('saavn_')
              ? 'jiosaavn'
              : 'unresolved',
          youtubeId: row.track_id.startsWith('yt_') ? row.track_id.slice(3) : undefined,
        };
  return {
    trackId: row.track_id,
    title: row.title || tr.title,
    artist: row.artist || tr.artist,
    artwork: row.artwork || tr.artwork,
    genre: row.genre || tr.genre || 'Music',
    durationPlayed: durPlayed,
    trackDuration: trackDur,
    timestamp: row.played_at ? Date.parse(row.played_at) || Date.now() : Date.now(),
    completed: Boolean(row.completed),
    track: tr,
  };
}

function mapPreferencesRow(data: {
  display_name?: string;
  audio_quality?: 'auto' | 'high' | 'normal';
  autoplay?: boolean;
  autoplay_enabled?: boolean;
  onboarding_completed?: boolean;
  selected_artists?: ArtistSummary[];
  preferred_genres?: string[];
  eq_settings?: EqSettings | null;
  playlists?: Playlist[];
  search_history?: SearchHistoryItem[];
  preferred_artists?: ArtistSummary[];
}): CloudPreferencesState {
  const selectedArtists = Array.isArray(data.selected_artists)
    ? data.selected_artists
    : Array.isArray(data.preferred_artists)
      ? data.preferred_artists
      : undefined;
  return {
    displayName: data.display_name || 'Listener',
    lyricsSyncMode: 'synced',
    audioQuality:
      data.audio_quality === 'auto' || data.audio_quality === 'normal' ? data.audio_quality : 'high',
    autoplayEnabled: data.autoplay !== undefined ? Boolean(data.autoplay) : data.autoplay_enabled !== false,
    crossfadeSeconds: 3,
    privateSession: false,
    offlineMode: false,
    onboardingCompleted:
      data.onboarding_completed !== undefined ? Boolean(data.onboarding_completed) : undefined,
    selectedArtists,
    preferredGenres: Array.isArray(data.preferred_genres) ? data.preferred_genres : undefined,
    eqSettings:
      data.eq_settings && typeof data.eq_settings === 'object' ? data.eq_settings : undefined,
    playlists: Array.isArray(data.playlists) ? data.playlists : undefined,
    searchHistory: Array.isArray(data.search_history) ? data.search_history : undefined,
    preferredArtists: Array.isArray(data.preferred_artists) ? data.preferred_artists : selectedArtists,
  };
}

// Echo guard: ignore realtime events that originated from our own recent write
const lastLocalWriteAt = new Map<string, number>();
const ECHO_GUARD_MS = 1800;

function markLocalWrite(key: string): void {
  lastLocalWriteAt.set(key, Date.now());
}

function isEchoFromSelf(key: string): boolean {
  const ts = lastLocalWriteAt.get(key);
  if (!ts) return false;
  return Date.now() - ts < ECHO_GUARD_MS;
}

// Debounce timers (cleared cleanly on sign-out / account switch)
const timers = new Map<string, number>();
let activeChannel: RealtimeChannel | null = null;

function scheduleDebounced(key: string, delayMs: number, task: () => Promise<void> | void): void {
  const prev = timers.get(key);
  if (prev !== undefined) clearTimeout(prev);
  const id = window.setTimeout(() => {
    timers.delete(key);
    void task();
  }, delayMs);
  timers.set(key, id);
}

export function cancelPendingCloudSync(): void {
  for (const id of timers.values()) clearTimeout(id);
  timers.clear();
  if (activeChannel) {
    const sb = getSupabase();
    if (sb) {
      void sb.removeChannel(activeChannel);
    }
    activeChannel = null;
  }
  lastLocalWriteAt.clear();
  tableAuthBlockedUntil.clear();
}

/**
 * Fetches ALL user-specific records from Supabase in parallel.
 * On login/app boot, this is the single source of truth that overwrites stale local cache.
 */
function mapTrackHistoryRow(row: RawUserTrackHistoryRow): CloudTopTrackRow {
  const playCount = Math.max(0, Number(row.play_count) || 0);
  const skippedCount = Math.max(0, Number(row.skipped_early_count) || 0);
  const dur = Math.max(0, Number(row.duration_sec) || 0);
  const cover = row.cover_url || '';
  const genre = row.genre || 'Music';
  const trackObj: Track = {
    id: row.track_id,
    title: row.title || 'Untitled',
    artist: row.artist || 'Unknown Artist',
    album: row.album || '',
    artwork: cover,
    duration: dur,
    genre,
    source: row.track_id.startsWith('yt_') ? 'youtube' : row.track_id.startsWith('saavn_') ? 'jiosaavn' : 'unresolved',
    youtubeId: row.track_id.startsWith('yt_') ? row.track_id.slice(3) : undefined,
  };
  return {
    user_id: row.user_id,
    track_id: row.track_id,
    title: row.title || 'Untitled',
    artist: row.artist || 'Unknown Artist',
    album: row.album || '',
    cover_url: cover,
    artwork: cover,
    duration_sec: dur,
    genre,
    play_count: playCount,
    skip_count: skippedCount,
    skipped_early_count: skippedCount,
    total_seconds: playCount * dur,
    last_played_at: row.last_played_at || new Date().toISOString(),
    track_json: trackObj,
  };
}

function trackHistoryRowToPlayEvent(row: CloudTopTrackRow): PlayEvent {
  const dur = Math.max(0, Number(row.duration_sec) || row.track_json?.duration || 0);
  const tr: Track = row.track_json || {
    id: row.track_id,
    title: row.title,
    artist: row.artist,
    album: row.album || '',
    artwork: row.artwork,
    duration: dur,
    genre: row.genre || 'Music',
    source: row.track_id.startsWith('yt_') ? 'youtube' : row.track_id.startsWith('saavn_') ? 'jiosaavn' : 'unresolved',
  };
  return {
    trackId: row.track_id,
    title: row.title,
    artist: row.artist,
    artwork: row.artwork,
    genre: row.genre || 'Music',
    durationPlayed: dur,
    trackDuration: dur,
    timestamp: Date.parse(row.last_played_at) || Date.now(),
    completed: true,
    track: tr,
  };
}

export async function fetchAllCloudUserState(userId: string): Promise<FullCloudUserState> {
  const empty: FullCloudUserState = {
    listeningEvents: [],
    listeningHistory: [],
    topTracks: [],
    playbackState: null,
    library: null,
    playlists: null,
    likedSongs: null,
    preferences: null,
    lyricsOffsets: {},
    searchHistory: null,
    tasteProfile: null,
    signals: [],
  };
  if (!userId || !isSupabaseConfigured) return empty;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return empty;
  const sb = getSupabase();
  if (!sb) return empty;

  const [
    listeningHistoryRes,
    playlistsRes,
    likedSongsRes,
    historyRes,
    playbackRes,
    libraryRes,
    prefsRes,
    offsetsRes,
    searchRes,
    tasteRes,
    signalsRes,
  ] = await Promise.allSettled([
    isTableBlocked('user_listening_history')
      ? Promise.resolve({ data: null, error: null, status: 200 })
      : sb
          .from('user_listening_history')
          .select('id, user_id, track_id, title, artist, album, artwork, genre, duration_played, track_duration, completed, skipped_early, track_json, played_at')
          .eq('user_id', userId)
          .order('played_at', { ascending: false })
          .limit(500),
    isTableBlocked('user_playlists')
      ? Promise.resolve({ data: null, error: null, status: 200 })
      : sb
          .from('user_playlists')
          .select('id, user_id, name, description, artwork, tracks, source_url, is_public, created_at, updated_at')
          .eq('user_id', userId)
          .order('created_at', { ascending: false }),
    isTableBlocked('user_liked_songs')
      ? Promise.resolve({ data: null, error: null, status: 200 })
      : sb
          .from('user_liked_songs')
          .select('track_id, title, artist, album, artwork, duration_sec, genre, track_json, liked_at')
          .eq('user_id', userId)
          .order('liked_at', { ascending: false })
          .limit(1000),
    isTableBlocked('user_track_history')
      ? Promise.resolve({ data: null, error: null, status: 200 })
      : sb
          .from('user_track_history')
          .select('user_id, track_id, title, artist, album, cover_url, duration_sec, genre, play_count, skipped_early_count, last_played_at')
          .eq('user_id', userId)
          .order('last_played_at', { ascending: false })
          .limit(300),
    isTableBlocked('user_playback_state')
      ? Promise.resolve({ data: null, error: null, status: 200 })
      : sb
          .from('user_playback_state')
          .select('current_track, queue, position_sec, shuffle, repeat_mode')
          .eq('user_id', userId)
          .maybeSingle(),
    isTableBlocked('user_library')
      ? Promise.resolve({ data: null, error: null, status: 200 })
      : sb.from('user_library').select('*').eq('user_id', userId).maybeSingle(),
    isTableBlocked('user_preferences')
      ? Promise.resolve({ data: null, error: null, status: 200 })
      : sb
          .from('user_preferences')
          .select('*')
          .eq('user_id', userId)
          .maybeSingle(),
    isTableBlocked('lyrics_offsets')
      ? Promise.resolve({ data: null, error: null, status: 200 })
      : sb
          .from('lyrics_offsets')
          .select('track_id, offset_ms')
          .eq('user_id', userId)
          .limit(400),
    isTableBlocked('user_search_history')
      ? Promise.resolve({ data: null, error: null, status: 200 })
      : sb.from('user_search_history').select('items').eq('user_id', userId).maybeSingle(),
    isTableBlocked('user_taste_profiles')
      ? Promise.resolve({ data: null, error: null, status: 200 })
      : sb.from('user_taste_profiles').select('taste_profile').eq('user_id', userId).maybeSingle(),
    isTableBlocked('user_track_signals')
      ? Promise.resolve({ data: null, error: null, status: 200 })
      : sb
          .from('user_track_signals')
          .select('track_id, title, artist, mood, signal, score_delta, played_seconds, created_at')
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(100),
  ]);

  if (listeningHistoryRes.status === 'fulfilled') {
    const { data, error, status } = listeningHistoryRes.value as {
      data: RawUserListeningHistoryRow[] | null;
      error: { code?: string; message?: string } | null;
      status?: number;
    };
    if (error) noteIfMissing('user_listening_history', { ...error, status }, 'select');
    else if (Array.isArray(data)) {
      const mappedEvents = data
        .filter((r) => !r.skipped_early)
        .map(mapListeningHistoryRow)
        .sort((a, b) => b.timestamp - a.timestamp);
      empty.listeningHistory = mappedEvents;
      if (mappedEvents.length > 0) {
        empty.listeningEvents = mappedEvents;
      }
    }
  }

  if (playlistsRes.status === 'fulfilled') {
    const { data, error, status } = playlistsRes.value as {
      data: RawUserPlaylistRow[] | null;
      error: { code?: string; message?: string } | null;
      status?: number;
    };
    if (error) noteIfMissing('user_playlists', { ...error, status }, 'select');
    else if (Array.isArray(data)) {
      empty.playlists = data.map(mapPlaylistRow);
    }
  }

  if (likedSongsRes.status === 'fulfilled') {
    const { data, error, status } = likedSongsRes.value as {
      data: RawUserLikedSongRow[] | null;
      error: { code?: string; message?: string } | null;
      status?: number;
    };
    if (error) noteIfMissing('user_liked_songs', { ...error, status }, 'select');
    else if (Array.isArray(data)) {
      empty.likedSongs = data.map(mapLikedSongRow);
    }
  }

  if (historyRes.status === 'fulfilled') {
    const { data, error, status } = historyRes.value as {
      data: RawUserTrackHistoryRow[] | null;
      error: { code?: string; message?: string } | null;
      status?: number;
    };
    if (error) noteIfMissing('user_track_history', { ...error, status }, 'select');
    else if (Array.isArray(data)) {
      const mapped = data.map(mapTrackHistoryRow);
      empty.topTracks = [...mapped].sort(
        (a, b) =>
          b.play_count - a.play_count ||
          (Date.parse(b.last_played_at) || 0) - (Date.parse(a.last_played_at) || 0)
      );
      if (empty.listeningEvents.length === 0) {
        empty.listeningEvents = mapped
          .filter((r) => r.play_count > 0)
          .sort((a, b) => (Date.parse(b.last_played_at) || 0) - (Date.parse(a.last_played_at) || 0))
          .map(trackHistoryRowToPlayEvent);
      }
    }
  }

  if (playbackRes.status === 'fulfilled') {
    const { data, error, status } = playbackRes.value as {
      data: {
        current_track?: Track | null;
        position_sec?: number;
        progress_seconds?: number;
        queue?: Track[];
        shuffle?: boolean;
        repeat_mode?: 'off' | 'all' | 'one';
      } | null;
      error: { code?: string; message?: string } | null;
      status?: number;
    };
    if (error) noteIfMissing('user_playback_state', { ...error, status });
    else if (data) {
      const q = Array.isArray(data.queue) ? data.queue : [];
      const curTrack = data.current_track || null;
      empty.playbackState = {
        currentTrack: curTrack,
        currentIndex: curTrack ? q.findIndex((t) => t.id === curTrack.id) : -1,
        progressSeconds: Math.max(0, Number(data.position_sec ?? data.progress_seconds) || 0),
        queue: q,
        shuffle: Boolean(data.shuffle),
        repeatMode:
          data.repeat_mode === 'all' || data.repeat_mode === 'one' ? data.repeat_mode : 'off',
      };
    }
  }

  if (libraryRes.status === 'fulfilled') {
    const { data, error, status } = libraryRes.value as {
      data: {
        liked_tracks?: Track[];
        playlists?: Playlist[];
        followed_artists?: ArtistSummary[];
        updated_at?: string;
      } | null;
      error: { code?: string; message?: string } | null;
      status?: number;
    };
    if (error) noteIfMissing('user_library', { ...error, status });
    else if (data) {
      empty.library = {
        likedTracks: Array.isArray(data.liked_tracks) ? data.liked_tracks : [],
        playlists: Array.isArray(data.playlists) ? data.playlists : [],
        followedArtists: Array.isArray(data.followed_artists) ? data.followed_artists : [],
        updatedAt: data.updated_at,
      };
    }
  }

  if (prefsRes.status === 'fulfilled') {
    const { data, error, status } = prefsRes.value as {
      data: {
        display_name?: string;
        audio_quality?: 'auto' | 'high' | 'normal';
        autoplay?: boolean;
        autoplay_enabled?: boolean;
        onboarding_completed?: boolean;
        selected_artists?: ArtistSummary[];
        preferred_genres?: string[];
        eq_settings?: EqSettings | null;
        playlists?: Playlist[];
        search_history?: SearchHistoryItem[];
        preferred_artists?: ArtistSummary[];
      } | null;
      error: { code?: string; message?: string } | null;
      status?: number;
    };
    if (error) noteIfMissing('user_preferences', { ...error, status }, 'select');
    else if (data) {
      empty.preferences = mapPreferencesRow(data);
    }
  }

  if (offsetsRes.status === 'fulfilled') {
    const { data, error, status } = offsetsRes.value as {
      data: Array<{ track_id?: string; offset_ms?: number }> | null;
      error: { code?: string; message?: string } | null;
      status?: number;
    };
    if (error) noteIfMissing('lyrics_offsets', { ...error, status });
    else if (Array.isArray(data)) {
      for (const row of data) {
        if (row.track_id && typeof row.offset_ms === 'number' && Number.isFinite(row.offset_ms)) {
          empty.lyricsOffsets[row.track_id] = row.offset_ms;
        }
      }
    }
  }

  if (searchRes.status === 'fulfilled') {
    const { data, error, status } = searchRes.value as {
      data: { items?: SearchHistoryItem[] } | null;
      error: { code?: string; message?: string } | null;
      status?: number;
    };
    if (error) noteIfMissing('user_search_history', { ...error, status });
    else if (data && Array.isArray(data.items)) empty.searchHistory = data.items;
  }

  if (tasteRes.status === 'fulfilled') {
    const { data, error, status } = tasteRes.value as {
      data: { taste_profile?: Partial<TasteProfile> } | null;
      error: { code?: string; message?: string } | null;
      status?: number;
    };
    if (error) noteIfMissing('user_taste_profiles', { ...error, status });
    else if (data?.taste_profile) {
      empty.tasteProfile = normalizeTasteProfile(data.taste_profile || EMPTY_TASTE_PROFILE());
    }
  }

  if (signalsRes.status === 'fulfilled') {
    const { data, error, status } = signalsRes.value as {
      data: Array<{
        track_id: string;
        title?: string;
        artist: string;
        mood: string;
        signal: 'skip' | 'complete' | 'like';
        score_delta: number;
        played_seconds: number;
        created_at: string;
      }> | null;
      error: { code?: string; message?: string } | null;
      status?: number;
    };
    if (error) noteIfMissing('user_track_signals', { ...error, status });
    else if (Array.isArray(data)) {
      empty.signals = data.map((s) => ({
        trackId: s.track_id,
        title: s.title,
        artist: s.artist,
        mood: s.mood,
        signal: s.signal,
        scoreDelta: Number(s.score_delta) || 0,
        playedSeconds: Number(s.played_seconds) || 0,
        createdAt: s.created_at,
      }));
    }
  }

  return empty;
}

export async function upsertUserPlaylistToCloud(
  userId: string,
  playlist: Playlist
): Promise<boolean> {
  if (!userId || !isSupabaseConfigured || isTableBlocked('user_playlists')) return false;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
  const sb = getSupabase();
  if (!sb) return false;
  try {
    markLocalWrite('user_playlists');
    const { error, status } = await sb.from('user_playlists').upsert(
      {
        user_id: userId,
        id: playlist.id,
        name: playlist.name,
        description: playlist.description || null,
        artwork: playlist.artwork || playlist.tracks?.[0]?.artwork || null,
        tracks: playlist.tracks || [],
        source_url: playlist.sourceUrl || null,
        is_public: playlist.isPublic !== false,
        created_at: new Date(playlist.createdAt || Date.now()).toISOString(),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,id' }
    );
    if (error) {
      noteIfMissing('user_playlists', { ...error, status }, 'upsert');
      return false;
    }
    return true;
  } catch (err) {
    logCloudError('user_playlists', 'upsert', err);
    return false;
  }
}

export async function deleteUserPlaylistFromCloud(
  userId: string,
  playlistId: string
): Promise<boolean> {
  if (!userId || !playlistId || !isSupabaseConfigured || isTableBlocked('user_playlists')) return false;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
  const sb = getSupabase();
  if (!sb) return false;
  try {
    markLocalWrite('user_playlists');
    const { error, status } = await sb
      .from('user_playlists')
      .delete()
      .eq('user_id', userId)
      .eq('id', playlistId);
    if (error) {
      noteIfMissing('user_playlists', { ...error, status }, 'delete');
      return false;
    }
    return true;
  } catch (err) {
    logCloudError('user_playlists', 'delete', err);
    return false;
  }
}

export async function upsertUserLikedSongToCloud(
  userId: string,
  track: Track
): Promise<boolean> {
  if (!userId || !track?.id || !isSupabaseConfigured || isTableBlocked('user_liked_songs')) return false;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
  const sb = getSupabase();
  if (!sb) return false;
  try {
    markLocalWrite('user_liked_songs');
    const { error, status } = await sb.from('user_liked_songs').upsert(
      {
        user_id: userId,
        track_id: track.id,
        title: track.title,
        artist: track.artist,
        album: track.album || '',
        artwork: track.artwork || '',
        duration_sec: Math.max(0, Math.round(track.duration || 0)),
        genre: track.genre || 'Music',
        track_json: {
          id: track.id,
          title: track.title,
          artist: track.artist,
          artistId: track.artistId,
          album: track.album,
          albumId: track.albumId,
          artwork: track.artwork,
          duration: track.duration,
          year: track.year,
          genre: track.genre,
          language: track.language,
          source: track.source,
          youtubeId: track.youtubeId,
        },
        liked_at: new Date(track.addedAt || Date.now()).toISOString(),
      },
      { onConflict: 'user_id,track_id' }
    );
    if (error) {
      noteIfMissing('user_liked_songs', { ...error, status }, 'upsert');
      return false;
    }
    return true;
  } catch (err) {
    logCloudError('user_liked_songs', 'upsert', err);
    return false;
  }
}

export async function deleteUserLikedSongFromCloud(
  userId: string,
  trackId: string
): Promise<boolean> {
  if (!userId || !trackId || !isSupabaseConfigured || isTableBlocked('user_liked_songs')) return false;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
  const sb = getSupabase();
  if (!sb) return false;
  try {
    markLocalWrite('user_liked_songs');
    const { error, status } = await sb
      .from('user_liked_songs')
      .delete()
      .eq('user_id', userId)
      .eq('track_id', trackId);
    if (error) {
      noteIfMissing('user_liked_songs', { ...error, status }, 'delete');
      return false;
    }
    return true;
  } catch (err) {
    logCloudError('user_liked_songs', 'delete', err);
    return false;
  }
}

export async function insertUserListeningHistoryEvent(
  userId: string,
  params: {
    track: Track;
    durationPlayed: number;
    trackDuration: number;
    completed: boolean;
    skippedEarly: boolean;
  }
): Promise<boolean> {
  if (!userId || !isSupabaseConfigured || isTableBlocked('user_listening_history')) return false;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
  const sb = getSupabase();
  if (!sb) return false;
  try {
    markLocalWrite('user_listening_history');
    const { error, status } = await sb.from('user_listening_history').insert({
      user_id: userId,
      track_id: params.track.id,
      title: params.track.title,
      artist: params.track.artist,
      album: params.track.album || '',
      artwork: params.track.artwork || '',
      genre: params.track.genre || 'Music',
      duration_played: Math.max(0, Math.round(params.durationPlayed * 10) / 10),
      track_duration: Math.max(0, Math.round((params.trackDuration || params.track.duration || 0) * 10) / 10),
      completed: params.completed,
      skipped_early: params.skippedEarly,
      track_json: {
        id: params.track.id,
        title: params.track.title,
        artist: params.track.artist,
        artistId: params.track.artistId,
        album: params.track.album,
        albumId: params.track.albumId,
        artwork: params.track.artwork,
        duration: params.track.duration,
        year: params.track.year,
        genre: params.track.genre,
        language: params.track.language,
        source: params.track.source,
        youtubeId: params.track.youtubeId,
      },
      played_at: new Date().toISOString(),
    });
    if (error) {
      noteIfMissing('user_listening_history', { ...error, status }, 'insert');
      return false;
    }
    return true;
  } catch (err) {
    logCloudError('user_listening_history', 'insert', err);
    return false;
  }
}

export async function fetchUserPlaylistsFromCloud(userId: string): Promise<Playlist[] | null> {
  if (!userId || !isSupabaseConfigured || isTableBlocked('user_playlists')) return null;
  const sb = getSupabase();
  if (!sb) return null;
  try {
    const { data, error, status } = await sb
      .from('user_playlists')
      .select('id, user_id, name, description, artwork, tracks, source_url, is_public, created_at, updated_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (error) {
      noteIfMissing('user_playlists', { ...error, status }, 'select');
      return null;
    }
    return Array.isArray(data) ? (data as RawUserPlaylistRow[]).map(mapPlaylistRow) : [];
  } catch (err) {
    logCloudError('user_playlists', 'select', err);
    return null;
  }
}

export async function fetchUserLikedSongsFromCloud(userId: string): Promise<Track[] | null> {
  if (!userId || !isSupabaseConfigured || isTableBlocked('user_liked_songs')) return null;
  const sb = getSupabase();
  if (!sb) return null;
  try {
    const { data, error, status } = await sb
      .from('user_liked_songs')
      .select('track_id, title, artist, album, artwork, duration_sec, genre, track_json, liked_at')
      .eq('user_id', userId)
      .order('liked_at', { ascending: false })
      .limit(1000);
    if (error) {
      noteIfMissing('user_liked_songs', { ...error, status }, 'select');
      return null;
    }
    return Array.isArray(data) ? (data as RawUserLikedSongRow[]).map(mapLikedSongRow) : [];
  } catch (err) {
    logCloudError('user_liked_songs', 'select', err);
    return null;
  }
}

/**
 * Records a completed play or early skip directly to `user_listening_history` and
 * updates the aggregated `user_track_history` counter in Supabase.
 */
export async function recordCloudListeningEvent(
  userId: string,
  params: {
    track: Track;
    durationPlayed: number;
    trackDuration: number;
    completed: boolean;
    skippedEarly: boolean;
  }
): Promise<void> {
  if (!userId || !isSupabaseConfigured || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
  void insertUserListeningHistoryEvent(userId, params);

  if (isTableBlocked('user_track_history')) return;
  const sb = getSupabase();
  if (!sb) return;
  const nowIso = new Date().toISOString();

  try {
    markLocalWrite('user_track_history');
    const { data: existing, error: selErr, status: selStatus } = await sb
      .from('user_track_history')
      .select('play_count, skipped_early_count')
      .eq('user_id', userId)
      .eq('track_id', params.track.id)
      .maybeSingle();
    if (selErr && noteIfMissing('user_track_history', { ...selErr, status: selStatus }, 'select')) return;

    const prevPlays = Number((existing as { play_count?: number } | null)?.play_count) || 0;
    const prevSkips = Number((existing as { skipped_early_count?: number } | null)?.skipped_early_count) || 0;

    const { error: upErr, status: upStatus } = await sb.from('user_track_history').upsert(
      {
        user_id: userId,
        track_id: params.track.id,
        title: params.track.title,
        artist: params.track.artist,
        album: params.track.album || '',
        cover_url: params.track.artwork || '',
        duration_sec: Math.round(params.trackDuration || params.track.duration || 0),
        genre: params.track.genre || 'Music',
        play_count: prevPlays + (params.skippedEarly ? 0 : 1),
        skipped_early_count: prevSkips + (params.skippedEarly ? 1 : 0),
        last_played_at: nowIso,
      },
      { onConflict: 'user_id,track_id' }
    );
    if (upErr) noteIfMissing('user_track_history', { ...upErr, status: upStatus }, 'upsert');
  } catch (err) {
    logCloudError('user_track_history', 'upsert', err);
  }
}

export async function fetchUserTopTracks(userId: string): Promise<CloudTopTrackRow[]> {
  if (!userId || !isSupabaseConfigured || unavailableTables.has('user_track_history')) return [];
  const sb = getSupabase();
  if (!sb) return [];
  try {
    const { data, error, status } = await sb
      .from('user_track_history')
      .select('user_id, track_id, title, artist, album, cover_url, duration_sec, genre, play_count, skipped_early_count, last_played_at')
      .eq('user_id', userId)
      .order('play_count', { ascending: false })
      .order('last_played_at', { ascending: false })
      .limit(100);
    if (error) {
      noteIfMissing('user_track_history', { ...error, status });
      return [];
    }
    return ((data as RawUserTrackHistoryRow[]) || []).map(mapTrackHistoryRow);
  } catch {
    return [];
  }
}

let playbackStateAuthBlockedUntil = 0;

export function syncPlaybackStateDebounced(
  userId: string,
  state: CloudPlaybackState,
  delayMs = 12000
): void {
  if (
    !userId ||
    !isSupabaseConfigured ||
    unavailableTables.has('user_playback_state') ||
    Date.now() < playbackStateAuthBlockedUntil
  ) {
    return;
  }
  scheduleDebounced('user_playback_state', delayMs, async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    if (Date.now() < playbackStateAuthBlockedUntil) return;
    const sb = getSupabase();
    if (!sb) return;
    try {
      const {
        data: { session },
      } = await sb.auth.getSession();
      const authUserId = session?.user?.id;
      if (!authUserId || authUserId !== userId) return;

      markLocalWrite('user_playback_state');
      const compactQueue = state.queue.slice(0, 60).map((t) => ({
        id: t.id,
        title: t.title,
        artist: t.artist,
        artistId: t.artistId,
        album: t.album,
        albumId: t.albumId,
        artwork: t.artwork,
        duration: t.duration,
        year: t.year,
        genre: t.genre,
        language: t.language,
        source: t.source,
        youtubeId: t.youtubeId,
      }));
      const { error, status } = await sb.from('user_playback_state').upsert(
        {
          user_id: authUserId,
          current_track: state.currentTrack
            ? {
                id: state.currentTrack.id,
                title: state.currentTrack.title,
                artist: state.currentTrack.artist,
                artistId: state.currentTrack.artistId,
                album: state.currentTrack.album,
                albumId: state.currentTrack.albumId,
                artwork: state.currentTrack.artwork,
                duration: state.currentTrack.duration,
                year: state.currentTrack.year,
                genre: state.currentTrack.genre,
                language: state.currentTrack.language,
                source: state.currentTrack.source,
                youtubeId: state.currentTrack.youtubeId,
              }
            : null,
          queue: compactQueue,
          position_sec: Math.max(0, Math.round(state.progressSeconds * 10) / 10),
          shuffle: state.shuffle,
          repeat_mode: state.repeatMode,
        },
        { onConflict: 'user_id' }
      );
      if (error) {
        if (status === 401 || status === 403 || String(error.code || '') === '42501') {
          playbackStateAuthBlockedUntil = Date.now() + 60 * 1000;
          console.warn(`[Sync] user_playback_state HTTP ${status}; pausing upserts briefly.`);
          return;
        }
        noteIfMissing('user_playback_state', { ...error, status });
      }
    } catch {
      // non-fatal
    }
  });
}

export function syncLibraryDebounced(
  userId: string,
  library: CloudLibraryState,
  delayMs = 800
): void {
  if (!userId || !isSupabaseConfigured || isTableBlocked('user_library')) return;
  scheduleDebounced('user_library', delayMs, async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const sb = getSupabase();
    if (!sb) return;
    try {
      markLocalWrite('user_library');
      const { error, status } = await sb.from('user_library').upsert(
        {
          user_id: userId,
          liked_tracks: library.likedTracks,
          playlists: library.playlists,
          followed_artists: library.followedArtists,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      );
      if (error) noteIfMissing('user_library', { ...error, status }, 'upsert');
    } catch (err) {
      logCloudError('user_library', 'upsert', err);
    }
  });
}

async function writeUserPreferences(userId: string, prefs: CloudPreferencesState): Promise<boolean> {
  if (!userId || !isSupabaseConfigured || isTableBlocked('user_preferences')) return false;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
  const sb = getSupabase();
  if (!sb) return false;
  const corePayload = {
    user_id: userId,
    audio_quality: prefs.audioQuality,
    autoplay: prefs.autoplayEnabled,
  };
  try {
    markLocalWrite('user_preferences');
    if (prefsExtraColsAvailable) {
      const fullPayload: Record<string, unknown> = {
        ...corePayload,
        ...(prefs.onboardingCompleted !== undefined
          ? { onboarding_completed: prefs.onboardingCompleted }
          : {}),
        ...(prefs.selectedArtists !== undefined ? { selected_artists: prefs.selectedArtists } : {}),
        ...(prefs.preferredGenres !== undefined ? { preferred_genres: prefs.preferredGenres } : {}),
        ...(prefs.eqSettings !== undefined ? { eq_settings: prefs.eqSettings } : {}),
        ...(prefs.playlists !== undefined ? { playlists: prefs.playlists } : {}),
        ...(prefs.searchHistory !== undefined
          ? { search_history: prefs.searchHistory.slice(0, 25) }
          : {}),
        ...(prefs.preferredArtists !== undefined
          ? { preferred_artists: prefs.preferredArtists }
          : {}),
        updated_at: new Date().toISOString(),
      };
      const { error, status } = await sb
        .from('user_preferences')
        .upsert(fullPayload, { onConflict: 'user_id' });
      if (!error) return true;
      if (isMissingColumnError(error)) {
        prefsExtraColsAvailable = false;
        logCloudError('user_preferences', 'upsert (extended cols missing; falling back)', { ...error, status });
      } else {
        noteIfMissing('user_preferences', { ...error, status }, 'upsert');
        return false;
      }
    }
    const { error, status } = await sb
      .from('user_preferences')
      .upsert(corePayload, { onConflict: 'user_id' });
    if (error) {
      noteIfMissing('user_preferences', { ...error, status }, 'upsert');
      return false;
    }
    return true;
  } catch (err) {
    logCloudError('user_preferences', 'upsert', err);
    return false;
  }
}

export async function upsertUserPreferencesNow(
  userId: string,
  prefs: CloudPreferencesState
): Promise<boolean> {
  return writeUserPreferences(userId, prefs);
}

export function syncPreferencesDebounced(
  userId: string,
  prefs: CloudPreferencesState,
  delayMs = 800
): void {
  if (!userId || !isSupabaseConfigured || isTableBlocked('user_preferences')) return;
  scheduleDebounced('user_preferences', delayMs, async () => {
    await writeUserPreferences(userId, prefs);
  });
}

export function syncSearchHistoryDebounced(
  userId: string,
  items: SearchHistoryItem[],
  delayMs = 900
): void {
  if (!userId || !isSupabaseConfigured || unavailableTables.has('user_search_history')) return;
  scheduleDebounced('user_search_history', delayMs, async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const sb = getSupabase();
    if (!sb) return;
    try {
      markLocalWrite('user_search_history');
      const { error, status } = await sb.from('user_search_history').upsert(
        {
          user_id: userId,
          items: items.slice(0, 25),
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      );
      if (error) noteIfMissing('user_search_history', { ...error, status });
    } catch {
      // non-fatal
    }
  });
}

export function syncTasteProfileDebounced(
  userId: string,
  tasteProfile: TasteProfile,
  delayMs = 1500
): void {
  if (!userId || !isSupabaseConfigured || unavailableTables.has('user_taste_profiles')) return;
  scheduleDebounced('user_taste_profiles', delayMs, async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const sb = getSupabase();
    if (!sb) return;
    try {
      markLocalWrite('user_taste_profiles');
      const { error, status } = await sb.from('user_taste_profiles').upsert(
        {
          user_id: userId,
          taste_profile: tasteProfile,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      );
      if (error) noteIfMissing('user_taste_profiles', { ...error, status });
    } catch {
      // non-fatal
    }
  });
}

export async function upsertUserLyricOffset(
  userId: string,
  payload: { trackKey: string; trackId: string; youtubeId?: string; offsetMs: number }
): Promise<void> {
  if (!userId || !isSupabaseConfigured || unavailableTables.has('lyrics_offsets')) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  const sb = getSupabase();
  if (!sb) return;
  const dbTrackId = payload.youtubeId ? `yt:${payload.youtubeId}` : payload.trackId;
  try {
    markLocalWrite(`lyrics_offsets:${dbTrackId}`);
    const { error, status } = await sb.from('lyrics_offsets').upsert(
      {
        user_id: userId,
        track_id: dbTrackId,
        offset_ms: Math.max(-60000, Math.min(60000, Math.round(payload.offsetMs))),
      },
      { onConflict: 'user_id,track_id' }
    );
    if (error) noteIfMissing('lyrics_offsets', { ...error, status });
  } catch {
    // non-fatal
  }
}

/**
 * Single multiplexed Supabase Realtime subscription for all cross-device user data.
 * Uses strict `user_id=eq.${userId}` filters and echo suppression to prevent feedback loops.
 */
export function subscribeToUserCloudSync(
  userId: string,
  callbacks: CloudSyncCallbacks
): () => void {
  if (!userId || !isSupabaseConfigured) return () => {};
  const sb = getSupabase();
  if (!sb) return () => {};

  if (activeChannel) {
    void sb.removeChannel(activeChannel);
    activeChannel = null;
  }

  const filter = `user_id=eq.${userId}`;
  const channel = sb
    .channel(`luma-sync:${userId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'user_library', filter }, (payload) => {
      if (isEchoFromSelf('user_library')) return;
      const row = payload.new as {
        liked_tracks?: Track[];
        playlists?: Playlist[];
        followed_artists?: ArtistSummary[];
        updated_at?: string;
      } | undefined;
      if (!row || !callbacks.onLibrary) return;
      callbacks.onLibrary({
        likedTracks: Array.isArray(row.liked_tracks) ? row.liked_tracks : [],
        playlists: Array.isArray(row.playlists) ? row.playlists : [],
        followedArtists: Array.isArray(row.followed_artists) ? row.followed_artists : [],
        updatedAt: row.updated_at,
      });
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'user_playlists', filter }, () => {
      if (isEchoFromSelf('user_playlists')) return;
      callbacks.onPlaylistsChanged?.();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'user_liked_songs', filter }, () => {
      if (isEchoFromSelf('user_liked_songs')) return;
      callbacks.onLikedSongsChanged?.();
    })
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'user_listening_history', filter }, (payload) => {
      if (isEchoFromSelf('user_listening_history')) return;
      const raw = payload.new as RawUserListeningHistoryRow | undefined;
      if (raw?.track_id && !raw.skipped_early && callbacks.onListeningEvent) {
        callbacks.onListeningEvent(mapListeningHistoryRow(raw));
      }
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'user_preferences', filter }, (payload) => {
      if (isEchoFromSelf('user_preferences')) return;
      const row = payload.new as {
        display_name?: string;
        audio_quality?: 'auto' | 'high' | 'normal';
        autoplay?: boolean;
        autoplay_enabled?: boolean;
        onboarding_completed?: boolean;
        selected_artists?: ArtistSummary[];
        preferred_genres?: string[];
        eq_settings?: EqSettings | null;
        playlists?: Playlist[];
        search_history?: SearchHistoryItem[];
        preferred_artists?: ArtistSummary[];
      } | undefined;
      if (!row || !callbacks.onPreferences) return;
      callbacks.onPreferences(mapPreferencesRow(row));
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'user_playback_state', filter }, (payload) => {
      if (isEchoFromSelf('user_playback_state')) return;
      const row = payload.new as {
        current_track?: Track | null;
        position_sec?: number;
        progress_seconds?: number;
        queue?: Track[];
        shuffle?: boolean;
        repeat_mode?: 'off' | 'all' | 'one';
      } | undefined;
      if (!row || !callbacks.onPlaybackState) return;
      const q = Array.isArray(row.queue) ? row.queue : [];
      const curTrack = row.current_track || null;
      callbacks.onPlaybackState({
        currentTrack: curTrack,
        currentIndex: curTrack ? q.findIndex((t) => t.id === curTrack.id) : -1,
        progressSeconds: Math.max(0, Number(row.position_sec ?? row.progress_seconds) || 0),
        queue: q,
        shuffle: Boolean(row.shuffle),
        repeatMode:
          row.repeat_mode === 'all' || row.repeat_mode === 'one' ? row.repeat_mode : 'off',
      });
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'user_search_history', filter }, (payload) => {
      if (isEchoFromSelf('user_search_history')) return;
      const row = payload.new as { items?: SearchHistoryItem[] } | undefined;
      if (row && Array.isArray(row.items) && callbacks.onSearchHistory) {
        callbacks.onSearchHistory(row.items);
      }
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'lyrics_offsets', filter }, (payload) => {
      const row = payload.new as { track_id?: string; offset_ms?: number } | undefined;
      if (!row?.track_id || typeof row.offset_ms !== 'number') return;
      if (isEchoFromSelf(`lyrics_offsets:${row.track_id}`)) return;
      callbacks.onLyricsOffset?.(row.track_id, row.offset_ms);
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'user_taste_profiles', filter }, (payload) => {
      if (isEchoFromSelf('user_taste_profiles')) return;
      const row = payload.new as { taste_profile?: Partial<TasteProfile> } | undefined;
      if (row?.taste_profile && callbacks.onTasteProfile) {
        callbacks.onTasteProfile(normalizeTasteProfile(row.taste_profile));
      }
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'user_track_history', filter }, (payload) => {
      if (isEchoFromSelf('user_track_history')) return;
      const raw = payload.new as RawUserTrackHistoryRow | undefined;
      if (raw?.track_id && Number(raw.play_count) > 0 && callbacks.onListeningEvent) {
        callbacks.onListeningEvent(trackHistoryRowToPlayEvent(mapTrackHistoryRow(raw)));
      }
      callbacks.onTopTracksDirty?.();
    })
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'user_track_signals', filter }, (payload) => {
      const row = payload.new as {
        track_id?: string;
        title?: string;
        artist?: string;
        mood?: string;
        signal?: 'skip' | 'complete' | 'like';
        score_delta?: number;
        played_seconds?: number;
        created_at?: string;
      } | undefined;
      if (!row?.track_id || !row.signal) return;
      callbacks.onSignal?.({
        trackId: row.track_id,
        title: row.title,
        artist: row.artist || '',
        mood: row.mood || 'chill',
        signal: row.signal,
        scoreDelta: Number(row.score_delta) || 0,
        playedSeconds: Number(row.played_seconds) || 0,
        createdAt: row.created_at || new Date().toISOString(),
      });
    })
    .subscribe();

  activeChannel = channel;

  return () => {
    if (activeChannel === channel) {
      activeChannel = null;
    }
    void sb.removeChannel(channel);
  };
}
