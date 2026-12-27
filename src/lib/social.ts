import { getSupabase, isSupabaseConfigured } from './supabase';
import { normalizeUsername } from './auth';
import type {
  FriendActivityItem,
  FriendRecord,
  FriendSearchResult,
  JamRoomState,
  Playlist,
  ProfileAppearance,
  Track,
} from '../types/music';

/**
 * Search Luma users by username (case-insensitive) for Bloop-style Add Friend.
 */
export async function searchUsersByUsername(
  query: string,
  excludeUsername?: string
): Promise<FriendSearchResult[]> {
  const clean = normalizeUsername(query).replace(/[%\\]/g, '');
  if (clean.length < 2) return [];
  const sb = getSupabase();
  if (!sb || !isSupabaseConfigured) return [];
  try {
    const { data, error } = await sb
      .from('luma_users')
      .select('username, display_name')
      .ilike('username', `%${clean}%`)
      .limit(8);
    if (error || !data) return [];
    const ex = excludeUsername ? normalizeUsername(excludeUsername) : '';
    return (data as FriendSearchResult[]).filter(
      (u) => normalizeUsername(u.username) !== ex
    );
  } catch {
    return [];
  }
}

export async function fetchFriendRelations(username: string): Promise<FriendRecord[]> {
  const me = normalizeUsername(username);
  const sb = getSupabase();
  if (!sb || !isSupabaseConfigured || !me) return [];
  try {
    const { data, error } = await sb
      .from('luma_friends')
      .select('id, sender_username, receiver_username, status, created_at')
      .or(`sender_username.ilike.${me},receiver_username.ilike.${me}`)
      .order('created_at', { ascending: false });
    if (error) {
      console.error('[Luma Friends] Fetch error:', error);
      return [];
    }
    return (data as FriendRecord[]) || [];
  } catch (err) {
    console.error('[Luma Friends] Fetch exception:', err);
    return [];
  }
}

export async function sendFriendRequest(
  senderUsername: string,
  receiverUsername: string
): Promise<{ ok: boolean; message: string }> {
  const sender = normalizeUsername(senderUsername);
  const receiver = normalizeUsername(receiverUsername);
  if (!sender || !receiver) {
    return { ok: false, message: 'Enter a username to add.' };
  }
  if (sender === receiver) {
    return { ok: false, message: 'Cannot add yourself.' };
  }
  const sb = getSupabase();
  if (!sb || !isSupabaseConfigured) {
    return { ok: false, message: 'Connect Supabase to send friend requests.' };
  }
  try {
    // Verify the target user exists (case-insensitive)
    const { data: targetUser, error: userErr } = await sb
      .from('luma_users')
      .select('username')
      .ilike('username', receiver)
      .maybeSingle();

    if (userErr) {
      console.error('[Luma Friends] User lookup error:', userErr);
      return { ok: false, message: `Could not verify user (${userErr.message}).` };
    }
    if (!targetUser) {
      return { ok: false, message: `No user found with username @${receiver}.` };
    }

    const { data: existing, error: existErr } = await sb
      .from('luma_friends')
      .select('id, status')
      .or(
        `and(sender_username.ilike.${sender},receiver_username.ilike.${receiver}),and(sender_username.ilike.${receiver},receiver_username.ilike.${sender})`
      )
      .maybeSingle();

    if (existErr) {
      console.error('[Luma Friends] Duplicate check error:', existErr);
    }

    if (existing) {
      if (existing.status === 'accepted') {
        return { ok: false, message: `Already friends with @${receiver}.` };
      }
      if (existing.status === 'pending') {
        return { ok: false, message: `Friend request already pending with @${receiver}.` };
      }
      if (existing.status === 'rejected') {
        await sb.from('luma_friends').delete().eq('id', existing.id);
      }
    }

    const targetName = normalizeUsername(targetUser.username);
    const { error } = await sb.from('luma_friends').insert({
      sender_username: sender,
      receiver_username: targetName,
      status: 'pending',
    });
    if (error) {
      if (error.code === '23505') {
        return { ok: false, message: `Friend request already exists with @${targetName}.` };
      }
      console.error('[Luma Friends] Send request error:', error);
      return { ok: false, message: `Could not send request (${error.message}).` };
    }
    return { ok: true, message: `Request sent to @${targetName}.` };
  } catch (err) {
    console.error('[Luma Friends] Send request exception:', err);
    return { ok: false, message: 'Could not send request.' };
  }
}

export async function respondFriendRequest(
  requestId: string,
  status: 'accepted' | 'rejected'
): Promise<boolean> {
  const sb = getSupabase();
  if (!sb || !isSupabaseConfigured) return false;
  try {
    const { error } = await sb
      .from('luma_friends')
      .update({ status })
      .eq('id', requestId);
    if (error) {
      console.error('[Luma Friends] Respond error:', error);
      return false;
    }
    return true;
  } catch (err) {
    console.error('[Luma Friends] Respond exception:', err);
    return false;
  }
}

export async function removeFriendRelation(requestId: string): Promise<boolean> {
  const sb = getSupabase();
  if (!sb || !isSupabaseConfigured) return false;
  try {
    const { error } = await sb.from('luma_friends').delete().eq('id', requestId);
    if (error) {
      console.error('[Luma Friends] Remove error:', error);
      return false;
    }
    return true;
  } catch (err) {
    console.error('[Luma Friends] Remove exception:', err);
    return false;
  }
}

let friendActivityDisabled = false;

function isFriendActivityUnavailableError(
  error: { code?: string; message?: string } | null,
  status?: number
): boolean {
  if (!error && status !== 400 && status !== 404) return false;
  const code = String(error?.code || '');
  const msg = String(error?.message || '').toLowerCase();
  return (
    status === 400 ||
    status === 404 ||
    code === '42703' ||
    code === '42P01' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find')
  );
}

function disableFriendActivityOnce(reason: string): void {
  if (friendActivityDisabled) return;
  friendActivityDisabled = true;
  console.warn(`[Luma Friends] Disabling luma_friend_activity sync for this session (${reason})`);
}

export interface LiveActivityPayload {
  user_id: string;
  username: string;
  display_name: string;
  avatar_url?: string | null;
  accent_color?: string | null;
  track_id: string | null;
  title: string | null;
  artist: string | null;
  cover_url: string | null;
  is_playing: boolean;
  is_private: boolean;
  updated_at: string;
}

/**
 * Quota-safe Friend Activity updater: call ONLY on track change or play/pause.
 */
export async function upsertFriendActivity(params: {
  username: string;
  displayName: string;
  track: Track | null;
  isPlaying: boolean;
  isPrivate: boolean;
}): Promise<void> {
  if (friendActivityDisabled) return;
  const sb = getSupabase();
  if (!sb || !isSupabaseConfigured || !params.username) return;
  try {
    const { error, status } = await sb.from('luma_friend_activity').upsert(
      {
        username: normalizeUsername(params.username),
        display_name: params.displayName || params.username,
        track_title: params.isPrivate ? null : params.track?.title || null,
        artist: params.isPrivate ? null : params.track?.artist || null,
        artwork: params.isPrivate ? null : params.track?.artwork || null,
        is_playing: params.isPrivate ? false : params.isPlaying,
        is_private: params.isPrivate,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'username' }
    );
    if (error && isFriendActivityUnavailableError(error, status)) {
      disableFriendActivityOnce(`HTTP ${status} ${error.code || error.message || ''}`.trim());
    }
  } catch {
    // non-fatal
  }
}

/**
 * Fetch live activity ONLY for accepted friends who do NOT have Private Session enabled.
 */
export async function fetchAcceptedFriendsActivity(
  acceptedUsernames: string[]
): Promise<FriendActivityItem[]> {
  if (friendActivityDisabled || acceptedUsernames.length === 0) return [];
  const sb = getSupabase();
  if (!sb || !isSupabaseConfigured) return [];
  try {
    const { data, error, status } = await sb
      .from('luma_friend_activity')
      .select('username, display_name, track_title, artist, artwork, is_playing, is_private, updated_at')
      .in('username', acceptedUsernames.map(normalizeUsername))
      .eq('is_private', false);
    if (error) {
      if (isFriendActivityUnavailableError(error, status)) {
        disableFriendActivityOnce(`HTTP ${status} ${error.code || error.message || ''}`.trim());
      }
      return [];
    }
    if (!data) return [];
    return data
      .filter((row) => Boolean(row.track_title))
      .map((row) => ({
        id: String(row.username),
        name: String(row.display_name || row.username),
        trackTitle: String(row.track_title || ''),
        artist: String(row.artist || ''),
        artwork: row.artwork ? String(row.artwork) : undefined,
        isPlaying: Boolean(row.is_playing),
        updatedAt: Date.parse(String(row.updated_at || '')) || Date.now(),
      }));
  } catch {
    return [];
  }
}

/**
 * Collaborative Jam Rooms (`public.luma_jam_rooms`) — single source of truth.
 * Never poll or broadcast per second; emit ONLY on track change, play/pause, seek, or queue update.
 */
export async function upsertJamRoomState(state: {
  roomCode: string;
  hostUsername: string;
  currentTrack: Track | null;
  queue: Track[];
  isPlaying: boolean;
  playbackPosition: number;
}): Promise<boolean> {
  const sb = getSupabase();
  if (!sb || !isSupabaseConfigured) return false;
  try {
    const { error } = await sb.from('luma_jam_rooms').upsert({
      room_code: state.roomCode,
      host_username: normalizeUsername(state.hostUsername),
      current_track: state.currentTrack,
      queue: state.queue.slice(0, 60),
      is_playing: state.isPlaying,
      playback_position: Math.max(0, state.playbackPosition),
      updated_at: new Date().toISOString(),
    });
    return !error;
  } catch {
    return false;
  }
}

export async function fetchJamRoomState(roomCode: string): Promise<JamRoomState | null> {
  const sb = getSupabase();
  if (!sb || !isSupabaseConfigured) return null;
  try {
    const { data, error } = await sb
      .from('luma_jam_rooms')
      .select('room_code, host_username, current_track, queue, is_playing, playback_position, updated_at')
      .eq('room_code', roomCode)
      .maybeSingle();
    if (error || !data) return null;
    return {
      room_code: String(data.room_code),
      host_username: String(data.host_username),
      current_track: (data.current_track as Track | null) || null,
      queue: Array.isArray(data.queue) ? (data.queue as Track[]) : [],
      is_playing: Boolean(data.is_playing),
      playback_position: Number(data.playback_position) || 0,
      updated_at: String(data.updated_at || new Date().toISOString()),
    };
  } catch {
    return null;
  }
}

/** Compute synced playback timestamp using server/host updated_at delta. */
export function computeExpectedJamPosition(
  playbackPosition: number,
  updatedAtIso: string,
  isPlaying: boolean
): number {
  if (!isPlaying) return Math.max(0, playbackPosition);
  const updatedMs = Date.parse(updatedAtIso);
  if (!Number.isFinite(updatedMs)) return Math.max(0, playbackPosition);
  const elapsedSec = Math.max(0, (Date.now() - updatedMs) / 1000);
  return Math.max(0, playbackPosition + elapsedSec);
}

/** Human-friendly relative time label for "Last played X ago". */
export function formatRelativeTime(timestampMs?: number | null): string {
  if (!timestampMs || !Number.isFinite(timestampMs)) return 'recently';
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 45) return 'just now';
  if (diffSec < 3600) return `${Math.max(1, Math.floor(diffSec / 60))}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  const days = Math.floor(diffSec / 86400);
  if (days < 7) return `${days}d ago`;
  return new Date(timestampMs).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export const ACCENT_COLOR_OPTIONS: Array<{ id: string; label: string; hex: string }> = [
  { id: 'emerald', label: 'Emerald', hex: '#10b981' },
  { id: 'cyan', label: 'Cyan', hex: '#06b6d4' },
  { id: 'indigo', label: 'Indigo', hex: '#818cf8' },
  { id: 'rose', label: 'Rose', hex: '#f43f5e' },
  { id: 'amber', label: 'Amber', hex: '#f59e0b' },
];

export const DEFAULT_ACCENT_HEX = '#10b981';

const GENERIC_PILL_TAGS = new Set([
  'artist',
  'artists',
  'music',
  'song',
  'songs',
  'unknown',
  'audio',
  'track',
  'tracks',
  'single',
  'album',
  'playlist',
  'other',
  'general',
  'misc',
]);

export function isCleanProfileTag(tag?: string | null): boolean {
  if (!tag) return false;
  const clean = tag.trim().toLowerCase();
  if (clean.length < 2) return false;
  return !GENERIC_PILL_TAGS.has(clean);
}

export function isSafeAvatarUrl(url?: string | null): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('data:image/webp;base64,') ||
    trimmed.startsWith('data:image/jpeg;base64,') ||
    trimmed.startsWith('data:image/png;base64,')
  );
}

export function loadLocalUserAppearance(userId?: string): { avatarUrl: string; accentColor: string } {
  if (typeof localStorage === 'undefined') {
    return { avatarUrl: '', accentColor: DEFAULT_ACCENT_HEX };
  }
  try {
    const scope = userId || 'guest';
    const avatarUrl = localStorage.getItem(`luma_avatar_url_${scope}`) || '';
    const accentColor =
      localStorage.getItem(`luma_accent_color_${scope}`) ||
      localStorage.getItem('luma_accent_color') ||
      DEFAULT_ACCENT_HEX;
    return {
      avatarUrl: isSafeAvatarUrl(avatarUrl) ? avatarUrl : '',
      accentColor: /^#[0-9a-fA-F]{6}$/.test(accentColor) ? accentColor : DEFAULT_ACCENT_HEX,
    };
  } catch {
    return { avatarUrl: '', accentColor: DEFAULT_ACCENT_HEX };
  }
}

export function saveLocalUserAppearance(
  userId: string | undefined,
  patch: { avatarUrl?: string; accentColor?: string }
): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const scope = userId || 'guest';
    if (patch.avatarUrl !== undefined) {
      if (patch.avatarUrl && isSafeAvatarUrl(patch.avatarUrl)) {
        localStorage.setItem(`luma_avatar_url_${scope}`, patch.avatarUrl);
      } else {
        localStorage.removeItem(`luma_avatar_url_${scope}`);
      }
    }
    if (patch.accentColor && /^#[0-9a-fA-F]{6}$/.test(patch.accentColor)) {
      localStorage.setItem(`luma_accent_color_${scope}`, patch.accentColor);
      localStorage.setItem('luma_accent_color', patch.accentColor);
    }
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Compress & center-crop an uploaded JPEG/PNG/WebP image client-side into a 256×256 square.
 */
export async function compressAvatarFile(file: File): Promise<{ blob: Blob; dataUrl: string }> {
  const allowed = new Set(['image/jpeg', 'image/png', 'image/webp']);
  if (!allowed.has(file.type)) {
    throw new Error('Please choose a JPEG, PNG, or WebP image.');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Image is too large (max 10 MB).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read image file.'));
      el.src = objectUrl;
    });

    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is unavailable in this browser.');

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    const side = Math.min(srcW, srcH);
    const sx = Math.floor((srcW - side) / 2);
    const sy = Math.floor((srcH - side) / 2);
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);

    let dataUrl = canvas.toDataURL('image/webp', 0.8);
    let mime = 'image/webp';
    if (!dataUrl.startsWith('data:image/webp')) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.82);
      mime = 'image/jpeg';
    }
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to compress image.'))),
        mime,
        mime === 'image/webp' ? 0.8 : 0.82
      );
    });
    return { blob, dataUrl };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Persist avatar_url and/or accent_color on public.luma_users safely (never crashes if columns are missing).
 */
export async function updateUserAppearanceInSupabase(
  userId: string | undefined,
  username: string | undefined,
  patch: { avatarUrl?: string; accentColor?: string }
): Promise<boolean> {
  saveLocalUserAppearance(userId, patch);
  const sb = getSupabase();
  if (!sb || !isSupabaseConfigured) return false;
  const updatePayload: Record<string, unknown> = {};
  if (patch.avatarUrl !== undefined) updatePayload.avatar_url = patch.avatarUrl || null;
  if (patch.accentColor !== undefined) updatePayload.accent_color = patch.accentColor;
  if (Object.keys(updatePayload).length === 0) return true;

  try {
    const query = userId
      ? sb.from('luma_users').update(updatePayload).eq('id', userId)
      : username
        ? sb.from('luma_users').update(updatePayload).ilike('username', normalizeUsername(username))
        : null;
    if (!query) return false;
    const { error } = await query;
    if (error) {
      // Retry gracefully when only one column exists in older schemas
      const msg = String(error.message || '').toLowerCase();
      if (msg.includes('column') || error.code === '42703' || error.code === 'PGRST204') {
        console.warn('[Luma Profile] luma_users appearance column not added yet:', error.message);
      }
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Upload compressed 256×256 avatar to Supabase Storage bucket `luma-avatars`,
 * falling back cleanly to a compressed base64 data URL in `luma_users.avatar_url` if no bucket exists.
 */
export async function uploadUserAvatar(
  userId: string,
  username: string,
  file: File
): Promise<{ url: string; source: 'storage' | 'data_url' }> {
  const { blob, dataUrl } = await compressAvatarFile(file);
  const sb = getSupabase();
  let finalUrl = dataUrl;
  let source: 'storage' | 'data_url' = 'data_url';

  if (sb && isSupabaseConfigured && userId) {
    try {
      const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
      const path = `${userId}/avatar.${ext}`;
      const { error: uploadErr } = await sb.storage
        .from('luma-avatars')
        .upload(path, blob, {
          contentType: blob.type || 'image/webp',
          upsert: true,
          cacheControl: '3600',
        });
      if (!uploadErr) {
        const { data: pub } = sb.storage.from('luma-avatars').getPublicUrl(path);
        if (pub?.publicUrl) {
          finalUrl = `${pub.publicUrl}?v=${Date.now()}`;
          source = 'storage';
        }
      }
    } catch {
      // fallback to compressed base64 data URL
    }
  }

  saveLocalUserAppearance(userId, { avatarUrl: finalUrl });
  await updateUserAppearanceInSupabase(userId, username, { avatarUrl: finalUrl });
  return { url: finalUrl, source };
}

let usersAppearanceColumnsAvailable = true;

/**
 * Batch-fetch avatar_url, accent_color, display_name for a set of usernames (graceful fallback if columns don't exist).
 */
export async function fetchUsersAppearanceMap(
  usernames: string[]
): Promise<Record<string, ProfileAppearance>> {
  const cleanList = Array.from(new Set(usernames.map(normalizeUsername).filter(Boolean)));
  if (cleanList.length === 0) return {};
  const sb = getSupabase();
  if (!sb || !isSupabaseConfigured || !usersAppearanceColumnsAvailable) return {};
  try {
    const { data, error } = await sb
      .from('luma_users')
      .select('username, display_name, avatar_url, accent_color')
      .in('username', cleanList);
    if (error) {
      const code = String(error.code || '');
      const msg = String(error.message || '').toLowerCase();
      if (code === '42703' || code === 'PGRST204' || msg.includes('column')) {
        usersAppearanceColumnsAvailable = false;
      }
      return {};
    }
    const map: Record<string, ProfileAppearance> = {};
    for (const row of (data || []) as Array<Record<string, unknown>>) {
      const uname = normalizeUsername(String(row.username || ''));
      if (!uname) continue;
      const avatarUrl = typeof row.avatar_url === 'string' && isSafeAvatarUrl(row.avatar_url)
        ? row.avatar_url
        : undefined;
      const accentColor =
        typeof row.accent_color === 'string' && /^#[0-9a-fA-F]{6}$/.test(row.accent_color)
          ? row.accent_color
          : undefined;
      map[uname] = {
        avatarUrl,
        accentColor,
        displayName: typeof row.display_name === 'string' ? row.display_name.trim() : undefined,
      };
    }
    return map;
  } catch {
    return {};
  }
}

export interface ProfileCardStats {
  displayName?: string;
  avatarUrl?: string;
  accentColor?: string;
  topArtists: string[];
  topGenres: string[];
  topLanguages: string[];
  publicPlaylists: Playlist[];
  topSongs: Track[];
}

/**
 * Best-effort, RLS-safe lookup of a friend's public profile metadata, custom photo, accent ring,
 * STRICTLY PUBLIC playlists (`isPublic === true`), and top songs.
 */
export async function fetchFriendProfileStats(username: string): Promise<ProfileCardStats | null> {
  const clean = normalizeUsername(username);
  const sb = getSupabase();
  if (!sb || !isSupabaseConfigured || !clean) return null;

  const stats: ProfileCardStats = {
    topArtists: [],
    topGenres: [],
    topLanguages: [],
    publicPlaylists: [],
    topSongs: [],
  };

  try {
    let userRow: Record<string, unknown> | null = null;
    if (usersAppearanceColumnsAvailable) {
      const { data, error } = await sb
        .from('luma_users')
        .select('id, username, display_name, avatar_url, accent_color, selected_artists, liked_tracks, playlists, taste_profile')
        .ilike('username', clean)
        .maybeSingle();
      if (!error && data) {
        userRow = data as Record<string, unknown>;
      } else if (error && (error.code === '42703' || error.code === 'PGRST204')) {
        usersAppearanceColumnsAvailable = false;
      }
    }
    if (!userRow) {
      const { data } = await sb
        .from('luma_users')
        .select('id, username, display_name, selected_artists, liked_tracks, playlists, taste_profile')
        .ilike('username', clean)
        .maybeSingle();
      if (data) userRow = data as Record<string, unknown>;
    }

    if (userRow) {
      if (typeof userRow.display_name === 'string' && userRow.display_name.trim()) {
        stats.displayName = userRow.display_name.trim();
      }
      if (typeof userRow.avatar_url === 'string' && isSafeAvatarUrl(userRow.avatar_url)) {
        stats.avatarUrl = userRow.avatar_url;
      }
      if (typeof userRow.accent_color === 'string' && /^#[0-9a-fA-F]{6}$/.test(userRow.accent_color)) {
        stats.accentColor = userRow.accent_color;
      }

      // STRICT PRIVACY: Friends ONLY ever receive playlists explicitly marked isPublic === true
      if (Array.isArray(userRow.playlists)) {
        stats.publicPlaylists = (userRow.playlists as Playlist[])
          .filter((p) => p && p.isPublic === true)
          .map((p) => ({
            ...p,
            tracks: Array.isArray(p.tracks) ? p.tracks : [],
            isPublic: true,
            ownerUsername: clean,
          }));
      }

      if (Array.isArray(userRow.selected_artists)) {
        stats.topArtists = userRow.selected_artists
          .map((a) => (typeof a === 'string' ? a : (a as { name?: string })?.name || ''))
          .filter((name) => isCleanProfileTag(name))
          .slice(0, 6);
      }

      const tp = userRow.taste_profile as { artists?: Record<string, number>; genres?: Record<string, number> } | null;
      if (tp && typeof tp === 'object') {
        if (tp.genres && typeof tp.genres === 'object') {
          stats.topGenres = Object.entries(tp.genres)
            .sort((a, b) => b[1] - a[1])
            .map(([k]) => k)
            .filter((g) => isCleanProfileTag(g))
            .slice(0, 6);
        }
        if (stats.topArtists.length === 0 && tp.artists && typeof tp.artists === 'object') {
          stats.topArtists = Object.entries(tp.artists)
            .sort((a, b) => b[1] - a[1])
            .map(([k]) => k)
            .filter((a) => isCleanProfileTag(a))
            .slice(0, 6);
        }
      }

      // Top Songs embed: prefer liked_tracks top 5 (or public playlist tracks fallback)
      const seenTrack = new Set<string>();
      const songs: Track[] = [];
      const addCandidate = (t: Track | undefined) => {
        if (!t || !t.title || seenTrack.has(t.id) || songs.length >= 5) return;
        seenTrack.add(t.id);
        songs.push(t);
      };
      if (Array.isArray(userRow.liked_tracks)) {
        for (const t of userRow.liked_tracks as Track[]) addCandidate(t);
      }
      if (songs.length < 3) {
        for (const pl of stats.publicPlaylists) {
          for (const t of pl.tracks) addCandidate(t);
        }
      }
      stats.topSongs = songs;
    }
    return stats;
  } catch {
    return stats;
  }
}

function normToken(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9\s]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function overlapRatio(a: string[], b: string[]): number {
  const setA = new Set(a.map(normToken).filter(Boolean));
  const setB = new Set(b.map(normToken).filter(Boolean));
  if (setA.size === 0 || setB.size === 0) return -1;
  let shared = 0;
  for (const item of setA) {
    if (setB.has(item)) shared += 1;
  }
  const denom = Math.max(1, Math.min(setA.size, setB.size));
  return Math.min(1, shared / denom);
}

/**
 * Compute % Vibe Match between the current user and a friend using overlapping
 * topGenres, topLanguages, and topArtists (gracefully degrades when friend profile is private).
 */
export function computeVibeMatchScore(
  me: { topGenres: string[]; topLanguages: string[]; topArtists: string[] },
  friend: {
    topGenres: string[];
    topLanguages: string[];
    topArtists: string[];
    currentArtist?: string;
    seed?: string;
  }
): { score: number; sharedHighlights: string[] } {
  const fArtists = [...friend.topArtists];
  if (friend.currentArtist) {
    for (const part of friend.currentArtist.split(/[,&]|feat\.?/i)) {
      const clean = part.trim();
      if (isCleanProfileTag(clean)) fArtists.push(clean);
    }
  }

  const gRatio = overlapRatio(me.topGenres, friend.topGenres);
  const lRatio = overlapRatio(me.topLanguages, friend.topLanguages);
  const aRatio = overlapRatio(me.topArtists, fArtists);

  const weightedParts: Array<{ w: number; r: number }> = [];
  if (gRatio >= 0) weightedParts.push({ w: 0.4, r: gRatio });
  if (lRatio >= 0) weightedParts.push({ w: 0.25, r: lRatio });
  if (aRatio >= 0) weightedParts.push({ w: 0.35, r: aRatio });

  const myArtistNorms = new Map(me.topArtists.filter(isCleanProfileTag).map((a) => [normToken(a), a]));
  const myGenreNorms = new Map(me.topGenres.filter(isCleanProfileTag).map((g) => [normToken(g), g]));
  const sharedHighlights: string[] = [];
  for (const a of fArtists) {
    const label = myArtistNorms.get(normToken(a));
    if (label && !sharedHighlights.includes(label)) sharedHighlights.push(label);
  }
  for (const g of friend.topGenres) {
    const label = myGenreNorms.get(normToken(g));
    if (label && !sharedHighlights.includes(label)) sharedHighlights.push(label);
  }

  if (weightedParts.length === 0) {
    const seed = friend.seed || 'luma';
    let hash = 0;
    for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
    return { score: 52 + (hash % 29), sharedHighlights: [] };
  }

  const totalWeight = weightedParts.reduce((s, p) => s + p.w, 0);
  const rawScore = weightedParts.reduce((s, p) => s + p.w * p.r, 0) / totalWeight;
  const score = Math.round(Math.max(42, Math.min(98, 42 + rawScore * 56)));
  return { score, sharedHighlights: sharedHighlights.slice(0, 3) };
}

export function loadMutedFriends(userId?: string): Set<string> {
  if (typeof localStorage === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem(`luma_muted_friends_${userId || 'guest'}`);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map((x) => normalizeUsername(String(x)))) : new Set();
  } catch {
    return new Set();
  }
}

export function saveMutedFriends(userId: string | undefined, muted: Set<string>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(
      `luma_muted_friends_${userId || 'guest'}`,
      JSON.stringify(Array.from(muted))
    );
  } catch {
    // ignore quota
  }
}

