// Supabase Edge Function: admin-users
// Deploy with: supabase functions deploy admin-users
// Required Secrets:
//   supabase secrets set ADMIN_USERNAME=<your-admin-username>
//   supabase secrets set ADMIN_PASSWORD=<your-strong-password>
//   (Optional) supabase secrets set ADMIN_TOKEN_SECRET=<random-32-byte-secret>
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically by Supabase.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-admin-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const TOKEN_TTL_MS = 1000 * 60 * 60 * 2; // 2 hours
const encoder = new TextEncoder();

interface AdminRequestBody {
  action?: string;
  username?: string;
  password?: string;
  userId?: string;
  token?: string;
  banned?: boolean;
  reportId?: string;
  status?: string;
  mode?: 'youtube' | 'all';
  settings?: {
    announcement_banner?: string;
    broadcast_active?: boolean;
    broadcast_message?: string;
    maintenance_mode?: boolean;
    maintenance_message?: string;
    featured_playlist_override?: string;
    blocklist?: string[];
    blocked_ids?: string[];
    latest_version?: string;
    download_url?: string;
    cache_version?: number;
  };
}

interface MergedUser {
  id: string;
  email: string;
  username: string;
  display_name: string;
  avatar_url: string;
  accent_color: string;
  onboarding_done: boolean;
  selected_artists: string[];
  liked_count: number;
  playlist_count: number;
  is_banned: boolean;
  created_at: string | null;
  last_sign_in_at: string | null;
  status: string;
  source: 'auth+profile' | 'auth' | 'profile';
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function timingSafeEqual(a: string, b: string): boolean {
  const bufA = encoder.encode(a);
  const bufB = encoder.encode(b);
  if (bufA.length !== bufB.length) return false;
  let diff = 0;
  for (let i = 0; i < bufA.length; i++) {
    diff |= bufA[i] ^ bufB[i];
  }
  return diff === 0;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function signPayload(payloadB64: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(payloadB64)));
  return base64UrlEncode(sig);
}

async function issueAdminToken(username: string, secret: string): Promise<string> {
  const payload = JSON.stringify({
    sub: username,
    role: 'luma_admin',
    exp: Date.now() + TOKEN_TTL_MS,
  });
  const payloadB64 = base64UrlEncode(encoder.encode(payload));
  const sig = await signPayload(payloadB64, secret);
  return `${payloadB64}.${sig}`;
}

async function verifyAdminToken(token: string, secret: string): Promise<boolean> {
  if (!token || !token.includes('.')) return false;
  const [payloadB64, providedSig] = token.split('.');
  if (!payloadB64 || !providedSig) return false;
  const expectedSig = await signPayload(payloadB64, secret);
  if (!timingSafeEqual(expectedSig, providedSig)) return false;
  try {
    const padded = payloadB64.replace(/-/g, '+').replace(/_/g, '/');
    const json = JSON.parse(atob(padded)) as { role?: string; exp?: number };
    return json.role === 'luma_admin' && typeof json.exp === 'number' && json.exp > Date.now();
  } catch {
    return false;
  }
}

function cleanHandle(raw: string): string {
  return (raw || '').replace(/@luma\.local$/i, '').trim().toLowerCase();
}

function extractArtistNames(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (typeof item === 'string') return item.trim();
      if (item && typeof item === 'object' && 'name' in item) {
        return String((item as { name?: unknown }).name || '').trim();
      }
      return '';
    })
    .filter(Boolean)
    .slice(0, 20);
}

async function listAllAuthUsers(
  supabaseAdmin: ReturnType<typeof createClient>
): Promise<Array<Record<string, unknown>>> {
  const all: Array<Record<string, unknown>> = [];
  const perPage = 1000;
  for (let page = 1; page <= 25; page++) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage });
    if (error) {
      console.error('[admin-users] auth listUsers error:', error.message);
      break;
    }
    const batch = (data?.users || []) as Array<Record<string, unknown>>;
    all.push(...batch);
    if (batch.length < perPage) break;
  }
  return all;
}

async function fetchMergedUsers(
  supabaseAdmin: ReturnType<typeof createClient>
): Promise<MergedUser[]> {
  const [authUsers, profileRes, stateRes] = await Promise.all([
    listAllAuthUsers(supabaseAdmin),
    supabaseAdmin.from('luma_users').select('*'),
    supabaseAdmin.from('luma_user_state').select('*'),
  ]);

  const stateByUser = new Map<string, Record<string, unknown>>();
  if (!stateRes.error && Array.isArray(stateRes.data)) {
    for (const st of stateRes.data as Array<Record<string, unknown>>) {
      const uid = String(st.user_id || st.id || '');
      if (uid) stateByUser.set(uid, st);
    }
  }

  const byId = new Map<string, MergedUser>();
  const idByHandle = new Map<string, string>();

  // 1. Seed from Supabase Auth users (all pages)
  for (const u of authUsers) {
    const id = String(u.id || '');
    const email = String(u.email || '');
    const username = cleanHandle(email);
    const bannedUntil = u.banned_until ? String(u.banned_until) : '';
    const isBanned = Boolean(bannedUntil && new Date(bannedUntil).getTime() > Date.now());
    const confirmed = Boolean(u.email_confirmed_at || u.confirmed_at);
    const status = isBanned ? 'Banned' : confirmed ? 'Active' : 'Unconfirmed';
    const merged: MergedUser = {
      id,
      email,
      username,
      display_name: username,
      avatar_url: '',
      accent_color: '',
      onboarding_done: false,
      selected_artists: [],
      liked_count: 0,
      playlist_count: 0,
      is_banned: isBanned,
      created_at: (u.created_at as string) || null,
      last_sign_in_at: (u.last_sign_in_at as string) || null,
      status,
      source: 'auth',
    };
    byId.set(id, merged);
    if (username) idByHandle.set(username, id);
  }

  // 2. Merge canonical public.luma_users rows (captures profile-only accounts too)
  if (!profileRes.error && Array.isArray(profileRes.data)) {
    for (const p of profileRes.data as Array<Record<string, unknown>>) {
      const rawId = String(p.id || p.user_id || '');
      const username = cleanHandle(String(p.username || p.email || ''));
      const matchedId =
        (rawId && byId.has(rawId) ? rawId : '') ||
        (username && idByHandle.has(username) ? idByHandle.get(username) || '' : '') ||
        rawId ||
        `profile_${username}`;

      const state = stateByUser.get(matchedId) || (rawId ? stateByUser.get(rawId) : undefined);
      const artists = [
        ...extractArtistNames(p.selected_artists),
        ...extractArtistNames(state?.selected_choices),
      ].filter((v, i, arr) => arr.findIndex((x) => x.toLowerCase() === v.toLowerCase()) === i);

      const likedCount = Array.isArray(p.liked_tracks) ? p.liked_tracks.length : 0;
      const playlistCount = Array.isArray(p.playlists) ? p.playlists.length : 0;
      const onboardingDone = Boolean(
        p.onboarding_done || state?.onboarding_completed || artists.length > 0
      );
      const isBannedFromProfile = Boolean(p.is_banned);
      const existing = byId.get(matchedId);

      if (existing) {
        existing.username = existing.username || username;
        existing.display_name = String(p.display_name || existing.display_name || username);
        existing.avatar_url = String(p.avatar_url || '');
        existing.accent_color = String(p.accent_color || '');
        existing.onboarding_done = onboardingDone;
        existing.selected_artists = artists;
        existing.liked_count = likedCount;
        existing.playlist_count = playlistCount;
        existing.is_banned = existing.is_banned || isBannedFromProfile;
        if (existing.is_banned) existing.status = 'Banned';
        existing.created_at = existing.created_at || (p.created_at as string) || null;
        existing.last_sign_in_at = existing.last_sign_in_at || (p.updated_at as string) || null;
        existing.source = 'auth+profile';
      } else {
        const merged: MergedUser = {
          id: rawId || matchedId,
          email: String(p.email || (username ? `${username}@luma.local` : '')),
          username,
          display_name: String(p.display_name || username || 'User'),
          avatar_url: String(p.avatar_url || ''),
          accent_color: String(p.accent_color || ''),
          onboarding_done: onboardingDone,
          selected_artists: artists,
          liked_count: likedCount,
          playlist_count: playlistCount,
          is_banned: isBannedFromProfile,
          created_at: (p.created_at as string) || null,
          last_sign_in_at: (p.updated_at as string) || null,
          status: isBannedFromProfile ? 'Banned' : 'Active',
          source: 'profile',
        };
        byId.set(matchedId, merged);
        if (username) idByHandle.set(username, matchedId);
      }
    }
  }

  return Array.from(byId.values()).sort((a, b) => {
    const ta = a.last_sign_in_at ? new Date(a.last_sign_in_at).getTime() : 0;
    const tb = b.last_sign_in_at ? new Date(b.last_sign_in_at).getTime() : 0;
    return tb - ta;
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const adminUsername = Deno.env.get('ADMIN_USERNAME') || '';
  const adminPassword = Deno.env.get('ADMIN_PASSWORD') || '';
  const tokenSecret = Deno.env.get('ADMIN_TOKEN_SECRET') || serviceRoleKey;

  if (!supabaseUrl || !serviceRoleKey || !adminUsername || !adminPassword || !tokenSecret) {
    return jsonResponse(
      { error: 'Server secrets missing. Configure ADMIN_USERNAME and ADMIN_PASSWORD.' },
      500
    );
  }

  let body: AdminRequestBody = {};
  try {
    body = (await req.json()) as AdminRequestBody;
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }

  const action = String(body.action || '');

  if (action === 'login') {
    const u = typeof body.username === 'string' ? body.username.trim() : '';
    const p = typeof body.password === 'string' ? body.password : '';
    const userOk = timingSafeEqual(u, adminUsername);
    const passOk = timingSafeEqual(p, adminPassword);
    if (!userOk || !passOk) {
      return jsonResponse({ error: 'Invalid admin credentials' }, 401);
    }
    const token = await issueAdminToken(adminUsername, tokenSecret);
    return jsonResponse({ token, expiresInMs: TOKEN_TTL_MS });
  }

  // All other actions require a valid signed admin token
  const adminTokenHeader = (req.headers.get('x-admin-token') || '').trim();
  const authHeader = req.headers.get('Authorization') || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const bodyToken = typeof body.token === 'string' ? body.token.trim() : '';
  const adminToken = adminTokenHeader || bearerToken || bodyToken;
  const valid = await verifyAdminToken(adminToken, tokenSecret);
  if (!valid) {
    return jsonResponse({ error: 'Unauthorized or expired admin session' }, 401);
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  if (action === 'list') {
    try {
      const users = await fetchMergedUsers(supabaseAdmin);
      return jsonResponse({ users });
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : 'Failed to list users' },
        500
      );
    }
  }

  if (action === 'overview') {
    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);
    const todayUtcDate = new Date().toISOString().slice(0, 10);
    const activeCutoffMs = Date.now() - 1000 * 60 * 3; // strict 3-minute live window

    const [users, playbackRes, activityRes, historyRes, legacyEventsRes, jamRes, ytUsageRes] =
      await Promise.all([
        fetchMergedUsers(supabaseAdmin),
        supabaseAdmin
          .from('user_playback_state')
          .select('*')
          .order('updated_at', { ascending: false })
          .limit(30),
        supabaseAdmin
          .from('luma_friend_activity')
          .select('*')
          .order('updated_at', { ascending: false })
          .limit(30),
        supabaseAdmin
          .from('user_listening_history')
          .select('id', { count: 'exact', head: true })
          .gte('played_at', startOfDay.toISOString()),
        supabaseAdmin
          .from('listening_events')
          .select('id', { count: 'exact', head: true })
          .gte('played_at', startOfDay.toISOString()),
        supabaseAdmin.from('luma_jam_rooms').select('room_code', { count: 'exact' }),
        supabaseAdmin
          .from('daily_api_usage')
          .select('count')
          .eq('provider', 'youtube')
          .eq('usage_date', todayUtcDate)
          .maybeSingle(),
      ]);

    const userById = new Map<string, MergedUser>();
    for (const u of users) userById.set(u.id, u);

    interface FeedEntry {
      key: string;
      username: string;
      trackTitle: string;
      artist: string;
      isPlaying: boolean;
      updatedAt: string;
      ts: number;
    }

    const mergedFeed = new Map<string, FeedEntry>();
    const upsertFeed = (entry: FeedEntry) => {
      const prev = mergedFeed.get(entry.key);
      if (!prev || entry.ts >= prev.ts) {
        mergedFeed.set(entry.key, entry);
      }
    };

    if (!activityRes.error && Array.isArray(activityRes.data)) {
      for (const r of activityRes.data as Array<Record<string, unknown>>) {
        const uid = String(r.user_id || '');
        const uname = cleanHandle(String(r.username || userById.get(uid)?.username || 'listener'));
        const updatedAt = String(r.updated_at || '');
        const ts = updatedAt ? new Date(updatedAt).getTime() : 0;
        upsertFeed({
          key: uid || uname,
          username: uname,
          trackTitle: String(r.track_title || ''),
          artist: String(r.artist || ''),
          isPlaying: Boolean(r.is_playing),
          updatedAt,
          ts,
        });
      }
    }

    if (!playbackRes.error && Array.isArray(playbackRes.data)) {
      for (const r of playbackRes.data as Array<Record<string, unknown>>) {
        const uid = String(r.user_id || '');
        const matched = uid ? userById.get(uid) : undefined;
        const trackObj =
          r.current_track && typeof r.current_track === 'object'
            ? (r.current_track as Record<string, unknown>)
            : null;
        const uname = cleanHandle(String(r.username || matched?.username || uid.slice(0, 8) || 'listener'));
        const updatedAt = String(r.updated_at || '');
        const ts = updatedAt ? new Date(updatedAt).getTime() : 0;
        upsertFeed({
          key: uid || uname,
          username: uname,
          trackTitle: String(r.track_title || trackObj?.title || ''),
          artist: String(r.artist || trackObj?.artist || ''),
          isPlaying: Boolean(r.is_playing),
          updatedAt,
          ts,
        });
      }
    }

    const sortedFeed = Array.from(mergedFeed.values()).sort((a, b) => b.ts - a.ts);
    const activeLast3Min = sortedFeed.filter((item) => item.ts >= activeCutoffMs);
    const activeNow = activeLast3Min.filter((item) => item.isPlaying).length || activeLast3Min.length;

    const songsPlayedToday = !historyRes.error
      ? historyRes.count ?? 0
      : !legacyEventsRes.error
        ? legacyEventsRes.count ?? 0
        : 0;

    const ytQuotaUsed =
      !ytUsageRes.error && ytUsageRes.data && typeof ytUsageRes.data.count === 'number'
        ? ytUsageRes.data.count
        : 0;

    return jsonResponse({
      kpis: {
        totalUsers: users.length,
        activeNow,
        songsPlayedToday,
        activeJamRooms: !jamRes.error ? jamRes.count ?? 0 : 0,
        ytQuotaUsed,
      },
      liveFeed: sortedFeed.slice(0, 15).map((r) => ({
        username: r.username,
        trackTitle: r.trackTitle,
        artist: r.artist,
        isPlaying: r.isPlaying,
        updatedAt: r.updatedAt,
      })),
    });
  }

  if (action === 'update_password') {
    const userId = typeof body.userId === 'string' ? body.userId.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!userId || password.length < 6) {
      return jsonResponse({ error: 'Valid userId and password (min 6 chars) required.' }, 400);
    }
    const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, { password });
    if (error) {
      return jsonResponse({ error: error.message }, 500);
    }
    return jsonResponse({ ok: true });
  }

  if (action === 'reset_onboarding') {
    const userId = typeof body.userId === 'string' ? body.userId.trim() : '';
    if (!userId) return jsonResponse({ error: 'userId required.' }, 400);
    await Promise.allSettled([
      supabaseAdmin
        .from('luma_users')
        .update({ onboarding_done: false, selected_artists: [] })
        .eq('id', userId),
      supabaseAdmin
        .from('luma_user_state')
        .upsert({ user_id: userId, onboarding_completed: false, selected_choices: [] }),
    ]);
    return jsonResponse({ ok: true });
  }

  if (action === 'toggle_ban') {
    const userId = typeof body.userId === 'string' ? body.userId.trim() : '';
    const banned = Boolean(body.banned);
    if (!userId) return jsonResponse({ error: 'userId required.' }, 400);
    const results = await Promise.allSettled([
      supabaseAdmin.auth.admin.updateUserById(userId, {
        ban_duration: banned ? '876000h' : 'none',
      }),
      supabaseAdmin.from('luma_users').update({ is_banned: banned }).eq('id', userId),
    ]);
    const authRes = results[0];
    if (authRes.status === 'fulfilled' && authRes.value.error) {
      console.warn('[admin-users] toggle_ban auth warning:', authRes.value.error.message);
    }
    return jsonResponse({ ok: true, banned });
  }

  if (action === 'delete_user') {
    const userId = typeof body.userId === 'string' ? body.userId.trim() : '';
    if (!userId) return jsonResponse({ error: 'userId required.' }, 400);
    await Promise.allSettled([
      supabaseAdmin.from('luma_user_state').delete().eq('user_id', userId),
      supabaseAdmin.from('luma_users').delete().eq('id', userId),
      supabaseAdmin.auth.admin.deleteUser(userId),
    ]);
    return jsonResponse({ ok: true });
  }

  if (action === 'clear_yt_cache') {
    const mode = body.mode === 'all' ? 'all' : 'youtube';
    const globalDel =
      mode === 'all'
        ? await supabaseAdmin.from('global_search_cache').delete().neq('cache_key', '')
        : await supabaseAdmin.from('global_search_cache').delete().eq('source', 'youtube');
    if (globalDel.error) {
      return jsonResponse({ error: globalDel.error.message }, 500);
    }
    // Also clean legacy yt_search_cache if present (ignore if table absent)
    await supabaseAdmin
      .from('yt_search_cache')
      .delete()
      .neq('query_key', '')
      .then(() => undefined, () => undefined);
    return jsonResponse({ ok: true, mode });
  }

  if (action === 'get_settings') {
    const defaultConfig = {
      id: 1,
      maintenance_mode: false,
      maintenance_message: 'Luma is undergoing quick maintenance. We will be back shortly.',
      broadcast_active: false,
      broadcast_message: '',
      cache_version: 1,
      blocked_ids: [] as string[],
      latest_version: '1.9.42',
      download_url: '',
      featured_playlist_override: '',
    };
    const { data, error } = await supabaseAdmin
      .from('app_config')
      .select('*')
      .eq('id', 1)
      .maybeSingle();
    if (error) {
      return jsonResponse({ settings: defaultConfig, tableMissing: true, error: error.message });
    }
    const row = data || defaultConfig;
    return jsonResponse({
      settings: {
        id: 1,
        maintenance_mode: Boolean(row.maintenance_mode),
        maintenance_message: String(
          row.maintenance_message || defaultConfig.maintenance_message
        ),
        broadcast_active: Boolean(row.broadcast_active),
        broadcast_message: String(row.broadcast_message || ''),
        cache_version: Number(row.cache_version || 1),
        blocked_ids: Array.isArray(row.blocked_ids)
          ? row.blocked_ids.map((x: unknown) => String(x || '').trim()).filter(Boolean)
          : [],
        latest_version: String(row.latest_version || defaultConfig.latest_version),
        download_url: String(row.download_url || ''),
        featured_playlist_override: String(row.featured_playlist_override || ''),
        updated_at: row.updated_at || null,
      },
    });
  }

  if (action === 'save_settings') {
    const s = body.settings || {};
    const rawBlocked = Array.isArray(s.blocked_ids)
      ? s.blocked_ids
      : Array.isArray(s.blocklist)
        ? s.blocklist
        : [];
    const cleanBlockedIds = Array.from(
      new Set(
        rawBlocked
          .map((x) => String(x || '').trim())
          .filter(Boolean)
      )
    ).slice(0, 500);

    const { data: existing } = await supabaseAdmin
      .from('app_config')
      .select('cache_version')
      .eq('id', 1)
      .maybeSingle();
    const currentCacheVersion = Number(existing?.cache_version || 1);

    const rawBroadcastMsg = String(s.broadcast_message ?? s.announcement_banner ?? '').slice(0, 280);
    const broadcastActive =
      typeof s.broadcast_active === 'boolean'
        ? s.broadcast_active && rawBroadcastMsg.trim().length > 0
        : rawBroadcastMsg.trim().length > 0;

    const payload = {
      id: 1,
      maintenance_mode: Boolean(s.maintenance_mode),
      maintenance_message: String(
        s.maintenance_message || 'Luma is undergoing quick maintenance. We will be back shortly.'
      ).slice(0, 280),
      broadcast_active: broadcastActive,
      broadcast_message: rawBroadcastMsg,
      cache_version:
        typeof s.cache_version === 'number' && Number.isFinite(s.cache_version) && s.cache_version >= currentCacheVersion
          ? Math.floor(s.cache_version)
          : currentCacheVersion,
      blocked_ids: cleanBlockedIds,
      latest_version: String(s.latest_version || '1.9.42').slice(0, 40),
      download_url: String(s.download_url || '').slice(0, 400),
      featured_playlist_override: String(s.featured_playlist_override || '').slice(0, 120),
      updated_at: new Date().toISOString(),
    };
    const { error } = await supabaseAdmin.from('app_config').upsert(payload, { onConflict: 'id' });
    if (error) {
      return jsonResponse({ error: error.message }, 500);
    }
    return jsonResponse({ ok: true, settings: payload });
  }

  if (action === 'flush_cache') {
    const { data: existing, error: readErr } = await supabaseAdmin
      .from('app_config')
      .select('cache_version')
      .eq('id', 1)
      .maybeSingle();
    if (readErr) {
      return jsonResponse({ error: readErr.message }, 500);
    }
    const nextVersion = Number(existing?.cache_version || 1) + 1;
    const { error: updateErr } = await supabaseAdmin
      .from('app_config')
      .upsert(
        { id: 1, cache_version: nextVersion, updated_at: new Date().toISOString() },
        { onConflict: 'id' }
      );
    if (updateErr) {
      return jsonResponse({ error: updateErr.message }, 500);
    }
    return jsonResponse({ ok: true, cache_version: nextVersion });
  }

  if (action === 'list_bug_reports') {
    const { data, error } = await supabaseAdmin
      .from('bug_reports')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) {
      return jsonResponse({ reports: [], tableMissing: true, error: error.message });
    }
    return jsonResponse({ reports: data || [] });
  }

  if (action === 'resolve_bug_report') {
    const reportId = typeof body.reportId === 'string' ? body.reportId.trim() : '';
    const nextStatus = body.status === 'open' ? 'open' : 'resolved';
    if (!reportId) return jsonResponse({ error: 'reportId required.' }, 400);
    const { error } = await supabaseAdmin
      .from('bug_reports')
      .update({ status: nextStatus })
      .eq('id', reportId);
    if (error) {
      return jsonResponse({ error: error.message }, 500);
    }
    return jsonResponse({ ok: true, status: nextStatus });
  }

  return jsonResponse({ error: 'Unknown action' }, 400);
});
