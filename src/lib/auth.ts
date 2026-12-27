import { getSupabase, isSupabaseConfigured } from './supabase';
import { clearSupabaseAuthStorageTokens } from './storage';
import { EMPTY_TASTE_PROFILE, normalizeTasteProfile } from './tasteEngine';
import type {
  ArtistSummary,
  LumaUserProfileData,
  LumaUserStateRecord,
  PlayEvent,
  Playlist,
  TasteProfile,
  Track,
  UserSession,
  WrappedStatsSnapshot,
} from '../types/music';

interface AuthResult {
  session: UserSession;
  profile: LumaUserProfileData;
  source: 'supabase';
}

interface RemoteUserRow {
  id: string;
  username?: string | null;
  display_name?: string | null;
  onboarding_done?: boolean | null;
  selected_artists?: ArtistSummary[] | null;
  taste_profile?: Partial<TasteProfile> | null;
  liked_tracks?: Track[] | null;
  playlists?: Playlist[] | null;
}

const USERNAME_RE = /^[a-z0-9_]{3,24}$/;
const INTERNAL_DOMAIN = '@luma.local';

export function normalizeUsername(raw: string): string {
  return raw.replace(/\s+/g, '').trim().toLowerCase();
}

export function validateUsername(raw: string): string | null {
  const u = normalizeUsername(raw);
  if (!u) return 'Enter a username.';
  if (u.length < 3) return 'Username must be at least 3 characters.';
  if (u.length > 24) return 'Username must be 24 characters or fewer.';
  if (!USERNAME_RE.test(u)) return 'Use only lowercase letters, numbers, and underscores.';
  return null;
}

function toInternalEmail(username: string): string {
  return `${normalizeUsername(username)}${INTERNAL_DOMAIN}`;
}

function sanitizeAuthMessage(msg: string): string {
  return msg
    .replace(/@luma\.local/gi, '')
    .replace(/user already registered/gi, 'That username is already taken.')
    .replace(/invalid login credentials/gi, 'Incorrect username or password.')
    .replace(/email address .* is invalid/gi, 'Use only lowercase letters, numbers, and underscores.')
    .replace(/\bemail\b/gi, 'username')
    .trim();
}

function defaultProfile(displayName: string): LumaUserProfileData {
  return {
    displayName,
    onboardingDone: false,
    selectedArtists: [],
    tasteProfile: EMPTY_TASTE_PROFILE(),
    likedTracks: [],
    playlists: [],
  };
}

function rowToProfile(row: RemoteUserRow, fallbackName: string): LumaUserProfileData {
  return {
    displayName: row.display_name || fallbackName,
    onboardingDone: Boolean(row.onboarding_done),
    selectedArtists: Array.isArray(row.selected_artists) ? row.selected_artists : [],
    tasteProfile: normalizeTasteProfile(row.taste_profile || EMPTY_TASTE_PROFILE()),
    likedTracks: Array.isArray(row.liked_tracks) ? row.liked_tracks : [],
    playlists: Array.isArray(row.playlists) ? row.playlists : [],
  };
}

/**
 * Real Supabase Auth Sign-Up using Username + Password ONLY.
 * Internally maps `<username>` -> `<username>@luma.local` and stores username in user_metadata.
 */
export async function signUpUser(params: {
  username: string;
  password: string;
}): Promise<AuthResult> {
  const sb = getSupabase();
  if (!sb || !isSupabaseConfigured) {
    throw new Error('Supabase Auth is not configured. Please connect Supabase to create an account.');
  }

  const usernameError = validateUsername(params.username);
  if (usernameError) throw new Error(usernameError);
  if (params.password.length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }

  const username = normalizeUsername(params.username);
  const internalEmail = toInternalEmail(username);

  // Case-insensitive pre-check against public.luma_users so duplicate usernames are rejected clearly
  try {
    const { data: existingUser } = await sb
      .from('luma_users')
      .select('id, username')
      .ilike('username', username)
      .maybeSingle();
    if (existingUser) {
      throw new Error('That username is already taken.');
    }
  } catch (err) {
    if (err instanceof Error && err.message === 'That username is already taken.') {
      throw err;
    }
    // Non-fatal if RLS prevents unauthenticated select; Supabase Auth & DB unique index still enforce uniqueness
  }

  const { data, error } = await sb.auth.signUp({
    email: internalEmail,
    password: params.password,
    options: {
      data: {
        username,
        display_name: username,
      },
    },
  });

  if (error) {
    console.error('[Luma Auth] signUp error:', {
      status: (error as { status?: number }).status,
      code: (error as { code?: string }).code,
      message: error.message,
    });
    const status = (error as { status?: number }).status;
    const suffix = status ? ` (HTTP ${status})` : '';
    throw new Error(`${sanitizeAuthMessage(error.message || 'Could not create account.')}${suffix}`);
  }
  if (!data.user) {
    throw new Error('Account creation failed. Please try again.');
  }

  const initialProfile = defaultProfile(username);

  // Best-effort profile row sync in public.luma_users for Friends / library sync
  try {
    const { error: upsertErr } = await sb.from('luma_users').upsert(
      {
        id: data.user.id,
        username,
        display_name: username,
        password_hash: 'supabase_auth',
        onboarding_done: false,
        selected_artists: [],
        taste_profile: initialProfile.tasteProfile,
        liked_tracks: [],
        playlists: [],
      },
      { onConflict: 'id' }
    );
    if (upsertErr?.code === '23505') {
      throw new Error('That username is already taken.');
    }
  } catch (err) {
    if (err instanceof Error && err.message === 'That username is already taken.') {
      throw err;
    }
    // non-fatal — Supabase Auth user is already created
  }

  return {
    session: {
      userId: data.user.id,
      username,
      displayName: username,
      onboardingDone: false,
      loggedInAt: Date.now(),
    },
    profile: initialProfile,
    source: 'supabase',
  };
}

/**
 * Real Supabase Auth Sign-In using Username + Password ONLY.
 * Internally maps `<username>` -> `<username>@luma.local`.
 */
export async function loginUser(params: {
  username: string;
  password: string;
}): Promise<AuthResult> {
  const sb = getSupabase();
  if (!sb || !isSupabaseConfigured) {
    throw new Error('Supabase Auth is not configured. Please connect Supabase to sign in.');
  }

  const usernameError = validateUsername(params.username);
  if (usernameError) throw new Error(usernameError);
  if (!params.password) throw new Error('Enter your password.');

  const username = normalizeUsername(params.username);
  const internalEmail = toInternalEmail(username);

  const { data, error } = await sb.auth.signInWithPassword({
    email: internalEmail,
    password: params.password,
  });

  if (error) {
    console.error('[Luma Auth] signInWithPassword error:', {
      status: (error as { status?: number }).status,
      code: (error as { code?: string }).code,
      message: error.message,
    });
    const status = (error as { status?: number }).status;
    const suffix = status ? ` (HTTP ${status})` : '';
    throw new Error(`${sanitizeAuthMessage(error.message || 'Incorrect username or password.')}${suffix}`);
  }
  if (!data.user) {
    throw new Error('Sign in failed. Please check your credentials.');
  }

  const meta = (data.user.user_metadata || {}) as {
    username?: string;
    display_name?: string;
  };
  const fallbackUsername = normalizeUsername(meta.username || username);
  const fallbackDisplayName = meta.display_name || fallbackUsername;

  let profile = defaultProfile(fallbackDisplayName);
  let resolvedUsername = fallbackUsername;

  try {
    const { data: rowData } = await sb
      .from('luma_users')
      .select(
        'id, username, display_name, onboarding_done, selected_artists, taste_profile, liked_tracks, playlists'
      )
      .eq('id', data.user.id)
      .maybeSingle();

    if (rowData) {
      const row = rowData as RemoteUserRow;
      resolvedUsername = row.username || fallbackUsername;
      profile = rowToProfile(row, fallbackDisplayName);
    }
  } catch {
    // non-fatal — fall back to Auth user_metadata defaults
  }

  return {
    session: {
      userId: data.user.id,
      username: resolvedUsername,
      displayName: profile.displayName,
      onboardingDone: profile.onboardingDone,
      loggedInAt: Date.now(),
    },
    profile,
    source: 'supabase',
  };
}

export async function syncUserProfileToRemote(
  userId: string,
  username: string,
  patch: Partial<LumaUserProfileData>
): Promise<boolean> {
  const sb = getSupabase();
  if (!sb || !isSupabaseConfigured || !userId) return false;

  const payload: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  if (patch.displayName !== undefined) payload.display_name = patch.displayName;
  if (patch.onboardingDone !== undefined) payload.onboarding_done = patch.onboardingDone;
  if (patch.selectedArtists !== undefined) payload.selected_artists = patch.selectedArtists;
  if (patch.tasteProfile !== undefined) payload.taste_profile = patch.tasteProfile;
  if (patch.likedTracks !== undefined) payload.liked_tracks = patch.likedTracks;
  if (patch.playlists !== undefined) payload.playlists = patch.playlists;

  try {
    const { error } = await sb.from('luma_users').upsert(
      {
        id: userId,
        username: normalizeUsername(username),
        password_hash: 'supabase_auth',
        ...payload,
      },
      { onConflict: 'id' }
    );
    return !error;
  } catch {
    return false;
  }
}

export async function fetchRemoteUserProfile(
  userId: string
): Promise<LumaUserProfileData | null> {
  const sb = getSupabase();
  if (!sb || !isSupabaseConfigured || !userId) return null;

  try {
    const { data, error } = await sb
      .from('luma_users')
      .select(
        'id, username, display_name, onboarding_done, selected_artists, taste_profile, liked_tracks, playlists'
      )
      .eq('id', userId)
      .maybeSingle();

    if (error || !data) return null;
    return rowToProfile(data as RemoteUserRow, 'Listener');
  } catch {
    return null;
  }
}

export type SessionValidationResult =
  | { status: 'valid'; profile?: LumaUserProfileData; userId: string }
  | { status: 'invalid'; reason: 'auth_error' | 'user_not_found' }
  | { status: 'skip' };

function isExplicitAuthFailure(
  err: { status?: number; code?: string; message?: string } | null | undefined
): boolean {
  if (!err) return false;
  const status = typeof err.status === 'number' ? err.status : 0;
  const code = String(err.code || '').toLowerCase();
  const msg = String(err.message || '').toLowerCase();

  // Never treat offline / network timeouts / 5xx server hiccups as invalid sessions
  if (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('timeout') ||
    msg.includes('aborted') ||
    status >= 500
  ) {
    return false;
  }

  if (status === 401 || status === 403) return true;
  if (
    code === 'user_not_found' ||
    code === 'session_not_found' ||
    code === 'invalid_jwt' ||
    code === 'bad_jwt' ||
    code === 'refresh_token_not_found' ||
    code === 'pgrst301' ||
    code === 'pgrst302'
  ) {
    return true;
  }

  return (
    msg.includes('user_not_found') ||
    msg.includes('user from sub claim in jwt does not exist') ||
    msg.includes('session_not_found') ||
    msg.includes('invalid jwt') ||
    msg.includes('jwt expired') ||
    msg.includes('refresh token not found') ||
    msg.includes('not authorized') ||
    msg.includes('auth session missing')
  );
}

export async function clearSupabaseAuthLocally(): Promise<void> {
  const sb = getSupabase();
  if (sb) {
    try {
      await sb.auth.signOut({ scope: 'local' });
    } catch {
      // ignore local signOut errors
    }
  }
  clearSupabaseAuthStorageTokens();
}

/**
 * Validates the active Supabase Auth session directly against the server using `supabase.auth.getUser()`.
 * - Never trusts cached `localStorage` or `getSession()` alone.
 * - Forces logout ONLY on explicit auth failures (`user_not_found`, `401`, `403`, invalid JWT) or missing server user.
 * - Preserves valid sessions while offline or during transient network timeouts.
 */
export async function validateActiveSession(
  localSession: UserSession | null
): Promise<SessionValidationResult> {
  const sb = getSupabase();
  if (!sb || !isSupabaseConfigured) return { status: 'skip' };
  if (typeof navigator !== 'undefined' && !navigator.onLine) return { status: 'skip' };

  try {
    const { data: userData, error: authErr } = await sb.auth.getUser();
    if (authErr) {
      if (isExplicitAuthFailure(authErr)) {
        if (localSession) {
          return { status: 'invalid', reason: 'auth_error' };
        }
        const { data: cachedAuth } = await sb.auth.getSession().catch(() => ({ data: { session: null } }));
        if (cachedAuth?.session) {
          return { status: 'invalid', reason: 'auth_error' };
        }
        return { status: 'skip' };
      }
      return { status: 'skip' };
    }

    const user = userData?.user;
    if (!user) {
      return localSession ? { status: 'invalid', reason: 'user_not_found' } : { status: 'skip' };
    }

    if (localSession && localSession.userId !== user.id) {
      return { status: 'invalid', reason: 'auth_error' };
    }

    const profile = await fetchRemoteUserProfile(user.id);
    return {
      status: 'valid',
      userId: user.id,
      profile: profile || undefined,
    };
  } catch {
    return { status: 'skip' };
  }
}

let userStateTableUnavailable = false;

function isMissingUserStateTable(err: { code?: string; message?: string; status?: number } | null): boolean {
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

/**
 * Builds a compact per-user Wrapped snapshot (minutes, top tracks, top artists, recent history)
 * suitable for storing in public.luma_user_state.wrapped_stats.
 */
export function buildWrappedStatsSnapshot(playHistory: PlayEvent[]): WrappedStatsSnapshot {
  let totalSeconds = 0;
  const trackMap = new Map<
    string,
    { id: string; title: string; artist: string; artwork: string; count: number; seconds: number }
  >();
  const artistMap = new Map<string, { name: string; count: number; seconds: number }>();

  for (const ev of playHistory) {
    const secs = Math.max(0, Number(ev.durationPlayed) || 0);
    totalSeconds += secs;
    const tKey = ev.trackId || `${ev.title}::${ev.artist}`;
    const existingTrack = trackMap.get(tKey);
    if (existingTrack) {
      existingTrack.count += 1;
      existingTrack.seconds += secs;
    } else {
      trackMap.set(tKey, {
        id: ev.trackId,
        title: ev.title,
        artist: ev.artist,
        artwork: ev.artwork,
        count: 1,
        seconds: secs,
      });
    }
    const primaryArtist = (ev.artist || 'Unknown Artist').split(',')[0].trim();
    const existingArtist = artistMap.get(primaryArtist);
    if (existingArtist) {
      existingArtist.count += 1;
      existingArtist.seconds += secs;
    } else {
      artistMap.set(primaryArtist, { name: primaryArtist, count: 1, seconds: secs });
    }
  }

  const topTracks = Array.from(trackMap.values())
    .sort((a, b) => b.seconds - a.seconds || b.count - a.count)
    .slice(0, 20)
    .map((t) => ({
      id: t.id,
      title: t.title,
      artist: t.artist,
      artwork: t.artwork,
      count: t.count,
      minutes: Math.round(t.seconds / 60),
    }));

  const topArtists = Array.from(artistMap.values())
    .sort((a, b) => b.seconds - a.seconds || b.count - a.count)
    .slice(0, 15)
    .map((a) => ({
      name: a.name,
      count: a.count,
      minutes: Math.round(a.seconds / 60),
    }));

  return {
    totalMinutes: Math.round(totalSeconds / 60),
    totalPlays: playHistory.length,
    topTracks,
    topArtists,
    playHistory: playHistory.slice(0, 200),
    updatedAt: Date.now(),
  };
}

/**
 * Fetches onboarding_completed, selected_choices, and wrapped_stats from public.luma_user_state.
 */
export async function fetchLumaUserState(userId: string): Promise<LumaUserStateRecord | null> {
  if (!userId || userStateTableUnavailable) return null;
  const sb = getSupabase();
  if (!sb || !isSupabaseConfigured) return null;

  try {
    const { data, error, status } = await sb
      .from('luma_user_state')
      .select('onboarding_completed, selected_choices, wrapped_stats')
      .eq('user_id', userId)
      .maybeSingle();

    if (error) {
      if (isMissingUserStateTable({ code: error.code, message: error.message, status })) {
        userStateTableUnavailable = true;
      }
      return null;
    }
    if (!data) return null;
    const row = data as {
      onboarding_completed?: boolean | null;
      selected_choices?: ArtistSummary[] | null;
      wrapped_stats?: WrappedStatsSnapshot | null;
    };
    return {
      onboardingCompleted: Boolean(row.onboarding_completed),
      selectedChoices: Array.isArray(row.selected_choices) ? row.selected_choices : [],
      wrappedStats:
        row.wrapped_stats && typeof row.wrapped_stats === 'object' ? row.wrapped_stats : null,
    };
  } catch {
    return null;
  }
}

/**
 * Upserts onboarding_completed, selected_choices, and/or wrapped_stats into public.luma_user_state.
 */
export async function upsertLumaUserState(
  userId: string,
  patch: Partial<LumaUserStateRecord>
): Promise<boolean> {
  if (!userId || userStateTableUnavailable) return false;
  const sb = getSupabase();
  if (!sb || !isSupabaseConfigured) return false;

  const payload: Record<string, unknown> = {
    user_id: userId,
    updated_at: new Date().toISOString(),
  };
  if (patch.onboardingCompleted !== undefined) {
    payload.onboarding_completed = patch.onboardingCompleted;
  }
  if (patch.selectedChoices !== undefined) {
    payload.selected_choices = patch.selectedChoices;
  }
  if (patch.wrappedStats !== undefined) {
    payload.wrapped_stats = patch.wrappedStats;
  }

  try {
    const { error, status } = await sb
      .from('luma_user_state')
      .upsert(payload, { onConflict: 'user_id' });
    if (error) {
      if (isMissingUserStateTable({ code: error.code, message: error.message, status })) {
        userStateTableUnavailable = true;
      }
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

