import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  Ban,
  Bug,
  CheckCircle2,
  Database,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Megaphone,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { setAdminBlocklistTerms } from '../../lib/searchRanker';
import { buildJioSaavnProxyUrl, getSupabase, isSupabaseConfigured, supabaseUrl } from '../../lib/supabase';
import { EmptyStateCard } from '../EmptyStateCard';

type AdminTab = 'overview' | 'users' | 'content' | 'broadcasts' | 'bugs';

interface AdminUserRow {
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
  source?: string;
}

interface OverviewData {
  kpis: {
    totalUsers: number;
    activeNow: number;
    songsPlayedToday: number;
    activeJamRooms: number;
    ytQuotaUsed?: number;
  };
  liveFeed: Array<{
    username: string;
    trackTitle: string;
    artist: string;
    isPlaying: boolean;
    updatedAt: string;
  }>;
}

interface AppSettingsConfig {
  broadcast_active: boolean;
  broadcast_message: string;
  maintenance_mode: boolean;
  maintenance_message: string;
  featured_playlist_id: string;
  blocked_ids: string[];
  cache_version: number;
  latest_version: string;
  download_url: string;
}

interface BugReportRow {
  id: string;
  username: string;
  summary: string;
  details: string;
  route: string;
  status: 'open' | 'resolved';
  created_at: string;
  device_info?: {
    viewport?: string;
    platform?: string;
    version?: string;
    online?: boolean;
    route?: string;
  };
}

const ADMIN_TOKEN_SESSION_KEY = 'luma_admin_session_token';

const DEFAULT_CONFIG: AppSettingsConfig = {
  broadcast_active: false,
  broadcast_message: '',
  maintenance_mode: false,
  maintenance_message: 'Luma is undergoing quick maintenance. We will be back shortly.',
  featured_playlist_id: '',
  blocked_ids: [],
  cache_version: 1,
  latest_version: '1.9.45',
  download_url: '',
};

function formatDisplayUser(raw: string): string {
  return (raw || '').replace(/@luma\.local$/i, '');
}

function getEdgeFunctionUrl(): string {
  if (!supabaseUrl) return '';
  return `${supabaseUrl}/functions/v1/admin-users`;
}

function formatDate(iso: string | null): string {
  if (!iso) return 'Never';
  try {
    return new Date(iso).toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function formatYtQuota(used?: number): string {
  return `${Number(used || 0)} / 40 today`;
}

function normalizeUserRow(u: Record<string, unknown>, idx: number): AdminUserRow {
  const email = String(u?.email ?? u?.user_email ?? '');
  const username = formatDisplayUser(String(u?.username || email || ''));
  const id = String(u?.id ?? u?.user_id ?? u?.uid ?? (email || `user-${idx}`));
  const bannedUntil = u?.banned_until ?? u?.bannedUntil;
  const isBanned = Boolean(u?.is_banned || (bannedUntil && new Date(String(bannedUntil)).getTime() > Date.now()));
  const confirmed = u?.email_confirmed_at ?? u?.confirmed_at ?? u?.confirmedAt;
  const rawStatus = typeof u?.status === 'string' ? u.status.trim() : '';
  const status = rawStatus
    ? rawStatus
    : isBanned
      ? 'Banned'
      : confirmed
        ? 'Active'
        : 'Unconfirmed';
  const artists = Array.isArray(u?.selected_artists)
    ? u.selected_artists
        .map((a) =>
          typeof a === 'string'
            ? a
            : a && typeof a === 'object' && 'name' in a
              ? String((a as { name?: unknown }).name || '')
              : ''
        )
        .filter(Boolean)
    : [];
  return {
    id,
    email,
    username,
    display_name: String(u?.display_name || username || 'User'),
    avatar_url: String(u?.avatar_url || ''),
    accent_color: String(u?.accent_color || ''),
    onboarding_done: Boolean(u?.onboarding_done),
    selected_artists: artists,
    liked_count: Number(u?.liked_count || 0),
    playlist_count: Number(u?.playlist_count || 0),
    is_banned: isBanned,
    created_at: (u?.created_at ?? u?.createdAt ?? null) as string | null,
    last_sign_in_at: (u?.last_sign_in_at ?? u?.lastSignInAt ?? null) as string | null,
    status,
    source: u?.source ? String(u.source) : undefined,
  };
}

export function AdminView() {
  const navigate = useNavigate();
  const [token, setToken] = useState<string>(() => {
    try {
      return sessionStorage.getItem(ADMIN_TOKEN_SESSION_KEY) || '';
    } catch {
      return '';
    }
  });
  const [tab, setTab] = useState<AdminTab>('overview');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const [selectedUser, setSelectedUser] = useState<AdminUserRow | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [drawerFeedback, setDrawerFeedback] = useState<{ kind: 'ok' | 'err'; msg: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [apiHealth, setApiHealth] = useState<{
    saavn: 'idle' | 'checking' | 'ok' | 'err';
    latencyMs: number | null;
    source?: string;
  }>({
    saavn: 'idle',
    latencyMs: null,
  });

  const [config, setConfig] = useState<AppSettingsConfig>(DEFAULT_CONFIG);
  const [blocklistText, setBlocklistText] = useState('');
  const [settingsMsg, setSettingsMsg] = useState<{ kind: 'ok' | 'err'; msg: string } | null>(null);
  const [cacheMsg, setCacheMsg] = useState<{ kind: 'ok' | 'err'; msg: string } | null>(null);
  const [appVersion, setAppVersion] = useState('—');

  const [bugReports, setBugReports] = useState<BugReportRow[]>([]);
  const [bugsError, setBugsError] = useState<string | null>(null);
  const [adminToast, setAdminToast] = useState<{ kind: 'ok' | 'err'; msg: string } | null>(null);

  const showAdminToast = useCallback((kind: 'ok' | 'err', msg: string) => {
    setAdminToast({ kind, msg });
    window.setTimeout(() => {
      setAdminToast((prev) => (prev?.msg === msg ? null : prev));
    }, 3600);
  }, []);

  const fnUrl = getEdgeFunctionUrl();

  const clearSession = useCallback(() => {
    setToken('');
    setUsers([]);
    setListError(null);
    setSelectedUser(null);
    setNewPassword('');
    setDrawerFeedback(null);
    setConfirmDeleteId(null);
    try {
      sessionStorage.removeItem(ADMIN_TOKEN_SESSION_KEY);
    } catch {
      // ignore
    }
  }, []);

  const callAdmin = useCallback(
    async (action: string, extra: Record<string, unknown> = {}) => {
      if (!fnUrl || !token) throw new Error('Admin session missing.');
      const res = await fetch(fnUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-token': token,
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action, token, ...extra }),
      });
      const data = await res.json().catch(() => null);
      if (res.status === 401 || res.status === 403) {
        clearSession();
        setAuthError('Session expired or unauthorized. Please sign in again.');
        throw new Error('Session expired');
      }
      if (!res.ok) {
        throw new Error(String(data?.error || data?.message || `Request failed (HTTP ${res.status})`));
      }
      return data;
    },
    [clearSession, fnUrl, token]
  );

  const fetchUsers = useCallback(async () => {
    if (!fnUrl || !token) return;
    setListLoading(true);
    setListError(null);
    try {
      const data = await callAdmin('list');
      const rawList = data?.users ?? data?.data?.users ?? (Array.isArray(data) ? data : []);
      const merged = new Map<string, AdminUserRow>();
      const handleMap = new Map<string, string>();
      if (Array.isArray(rawList)) {
        rawList.forEach((u: Record<string, unknown>, idx: number) => {
          const row = normalizeUserRow(u, idx);
          merged.set(row.id, row);
          if (row.username) handleMap.set(row.username.toLowerCase(), row.id);
        });
      }
      // Client-side safety merge against canonical public.luma_users in case an older Edge Function is deployed
      const sb = getSupabase();
      if (isSupabaseConfigured && sb) {
        const { data: profiles } = await sb.from('luma_users').select('*');
        if (Array.isArray(profiles)) {
          profiles.forEach((p: Record<string, unknown>, idx: number) => {
            const pId = String(p.id || p.user_id || `profile_${idx}`);
            const pHandle = formatDisplayUser(String(p.username || '')).toLowerCase();
            const matchId = merged.has(pId) ? pId : handleMap.get(pHandle);
            if (matchId && merged.has(matchId)) {
              const ex = merged.get(matchId)!;
              ex.display_name = String(p.display_name || ex.display_name || ex.username);
              ex.avatar_url = ex.avatar_url || String(p.avatar_url || '');
              ex.accent_color = ex.accent_color || String(p.accent_color || '');
              ex.onboarding_done = ex.onboarding_done || Boolean(p.onboarding_done);
              ex.liked_count = ex.liked_count || (Array.isArray(p.liked_tracks) ? p.liked_tracks.length : 0);
              ex.playlist_count = ex.playlist_count || (Array.isArray(p.playlists) ? p.playlists.length : 0);
              if (ex.selected_artists.length === 0 && Array.isArray(p.selected_artists)) {
                ex.selected_artists = p.selected_artists
                  .map((a) => (typeof a === 'string' ? a : String((a as { name?: unknown })?.name || '')))
                  .filter(Boolean);
              }
            } else {
              const row = normalizeUserRow({ ...p, source: 'profile' }, idx);
              merged.set(row.id, row);
              if (row.username) handleMap.set(row.username.toLowerCase(), row.id);
            }
          });
        }
      }
      setUsers(Array.from(merged.values()));
    } catch (err) {
      if ((err as Error).message !== 'Session expired') {
        setListError(err instanceof Error ? err.message : 'Unable to load users.');
      }
    } finally {
      setListLoading(false);
    }
  }, [callAdmin, fnUrl, token]);

  const fetchOverview = useCallback(async () => {
    if (!token) return;
    try {
      const data = await callAdmin('overview');
      if (data?.kpis) {
        setOverview({
          kpis: data.kpis,
          liveFeed: Array.isArray(data.liveFeed) ? data.liveFeed : [],
        });
      }
    } catch {
      // Older Edge Function may not have 'overview' action yet; fallback gracefully
    }
  }, [callAdmin, token]);

  const fetchSettings = useCallback(async () => {
    if (!token) return;
    const sb = getSupabase();
    if (!isSupabaseConfigured || !sb) {
      setSettingsMsg({ kind: 'err', msg: 'Supabase is not configured.' });
      return;
    }
    try {
      const { data, error } = await sb
        .from('app_config')
        .select('*')
        .eq('id', 1)
        .maybeSingle();
      if (error) {
        setSettingsMsg({ kind: 'err', msg: error.message });
        return;
      }
      if (data) {
        const row = data as Record<string, unknown>;
        const rawBlocked = Array.isArray(row.blocked_ids)
          ? row.blocked_ids
          : Array.isArray(row.blocklist)
            ? row.blocklist
            : [];
        const cleanBlocked = rawBlocked.map((x: unknown) => String(x || '').trim()).filter(Boolean);
        const next: AppSettingsConfig = {
          broadcast_active: Boolean(row.broadcast_active),
          broadcast_message: String(row.broadcast_message ?? row.announcement_banner ?? ''),
          maintenance_mode: Boolean(row.maintenance_mode),
          maintenance_message: String(
            row.maintenance_message || DEFAULT_CONFIG.maintenance_message
          ),
          featured_playlist_id: String(
            row.featured_playlist_id ?? row.featured_playlist_override ?? ''
          ),
          blocked_ids: cleanBlocked,
          cache_version: Number(row.cache_version || 1),
          latest_version: String(row.latest_version || DEFAULT_CONFIG.latest_version),
          download_url: String(row.download_url || ''),
        };
        setConfig(next);
        setBlocklistText(next.blocked_ids.join('\n'));
        setAdminBlocklistTerms(next.blocked_ids);
      }
    } catch (err) {
      setSettingsMsg({
        kind: 'err',
        msg: err instanceof Error ? err.message : 'Failed to load app_config from Supabase.',
      });
    }
  }, [token]);

  const fetchBugs = useCallback(async () => {
    if (!token) return;
    const sb = getSupabase();
    if (!isSupabaseConfigured || !sb) {
      setBugsError('Supabase is not configured.');
      return;
    }
    try {
      const { data, error } = await sb
        .from('bug_reports')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) {
        setBugReports([]);
        setBugsError(error.message);
        return;
      }
      setBugsError(null);
      setBugReports(Array.isArray(data) ? (data as BugReportRow[]) : []);
    } catch (err) {
      setBugReports([]);
      setBugsError(err instanceof Error ? err.message : 'Failed to load bug reports from Supabase.');
    }
  }, [token]);

  const pingSaavnHealth = useCallback(async () => {
    setApiHealth({ saavn: 'checking', latencyMs: null });
    const start = performance.now();
    try {
      const proxyUrl = buildJioSaavnProxyUrl('/search/songs', {
        query: 'kesariya',
        limit: 1,
        page: 1,
      });
      if (!proxyUrl) {
        setApiHealth({ saavn: 'err', latencyMs: null });
        return;
      }
      const res = await fetch(proxyUrl, {
        signal: AbortSignal.timeout(6000),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        source?: string;
      } | null;
      const healthy = res.ok && json?.success === true;
      setApiHealth({
        saavn: healthy ? 'ok' : 'err',
        latencyMs: Math.round(performance.now() - start),
        source: healthy ? String(json?.source || 'jiosaavn-direct') : undefined,
      });
    } catch {
      setApiHealth({ saavn: 'err', latencyMs: null });
    }
  }, []);

  useEffect(() => {
    fetch('/version.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.version) setAppVersion(String(d.version));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!token) return;
    void fetchUsers();
    void fetchOverview();
    void fetchSettings();
    void fetchBugs();
    void pingSaavnHealth();
  }, [fetchBugs, fetchOverview, fetchSettings, fetchUsers, pingSaavnHealth, token]);

  // Realtime sync for Live Pulse, Active Now, app_config, and Bug Reports while /admin is open
  useEffect(() => {
    if (!token) return;
    const sb = getSupabase();
    if (!isSupabaseConfigured || !sb) return;

    let overviewTimer: number | null = null;
    const scheduleOverviewRefresh = () => {
      if (overviewTimer !== null) return;
      overviewTimer = window.setTimeout(() => {
        overviewTimer = null;
        void fetchOverview();
      }, 600);
    };

    const channel = sb
      .channel('luma_admin_live_pulse')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'user_playback_state' },
        scheduleOverviewRefresh
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'luma_friend_activity' },
        scheduleOverviewRefresh
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'bug_reports' },
        () => {
          void fetchBugs();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'app_config', filter: 'id=eq.1' },
        () => {
          void fetchSettings();
        }
      )
      .subscribe();

    return () => {
      if (overviewTimer !== null) window.clearTimeout(overviewTimer);
      void sb.removeChannel(channel);
    };
  }, [fetchBugs, fetchOverview, fetchSettings, token]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!isSupabaseConfigured || !fnUrl) {
      setAuthError('Supabase URL is not configured in this environment.');
      return;
    }
    const u = username.trim();
    if (!u || !password) {
      setAuthError('Enter both admin username and password.');
      return;
    }
    setAuthLoading(true);
    try {
      const res = await fetch(fnUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'login', username: u, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.token) {
        throw new Error(data?.error || `Invalid admin credentials (HTTP ${res.status})`);
      }
      const nextToken = String(data.token);
      try {
        sessionStorage.setItem(ADMIN_TOKEN_SESSION_KEY, nextToken);
      } catch {
        // ignore
      }
      setPassword('');
      setToken(nextToken);
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Could not reach admin-users Edge Function. Check secrets and deployment.'
      );
    } finally {
      setAuthLoading(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser) return;
    if (newPassword.length < 6) {
      setDrawerFeedback({ kind: 'err', msg: 'Password must be at least 6 characters.' });
      return;
    }
    setActionBusy(true);
    setDrawerFeedback(null);
    try {
      await callAdmin('update_password', { userId: selectedUser.id, password: newPassword });
      setDrawerFeedback({ kind: 'ok', msg: `Password updated for @${selectedUser.username}.` });
      setNewPassword('');
    } catch (err) {
      setDrawerFeedback({ kind: 'err', msg: err instanceof Error ? err.message : 'Update failed.' });
    } finally {
      setActionBusy(false);
    }
  };

  const handleResetOnboarding = async () => {
    if (!selectedUser) return;
    setActionBusy(true);
    setDrawerFeedback(null);
    try {
      await callAdmin('reset_onboarding', { userId: selectedUser.id });
      setUsers((prev) =>
        prev.map((u) => (u.id === selectedUser.id ? { ...u, onboarding_done: false, selected_artists: [] } : u))
      );
      setSelectedUser((u) => (u ? { ...u, onboarding_done: false, selected_artists: [] } : u));
      setDrawerFeedback({ kind: 'ok', msg: 'Onboarding reset. User will pick artists on next login.' });
    } catch (err) {
      setDrawerFeedback({ kind: 'err', msg: err instanceof Error ? err.message : 'Reset failed.' });
    } finally {
      setActionBusy(false);
    }
  };

  const handleToggleBan = async () => {
    if (!selectedUser) return;
    const nextBanned = !selectedUser.is_banned;
    setActionBusy(true);
    setDrawerFeedback(null);
    try {
      await callAdmin('toggle_ban', { userId: selectedUser.id, banned: nextBanned });
      setUsers((prev) =>
        prev.map((u) =>
          u.id === selectedUser.id
            ? { ...u, is_banned: nextBanned, status: nextBanned ? 'Banned' : 'Active' }
            : u
        )
      );
      setSelectedUser((u) =>
        u ? { ...u, is_banned: nextBanned, status: nextBanned ? 'Banned' : 'Active' } : u
      );
      setDrawerFeedback({ kind: 'ok', msg: nextBanned ? 'Account suspended.' : 'Account restored.' });
    } catch (err) {
      setDrawerFeedback({ kind: 'err', msg: err instanceof Error ? err.message : 'Action failed.' });
    } finally {
      setActionBusy(false);
    }
  };

  const handleDeleteUser = async () => {
    if (!selectedUser) return;
    setActionBusy(true);
    setDrawerFeedback(null);
    try {
      await callAdmin('delete_user', { userId: selectedUser.id });
      setUsers((prev) => prev.filter((u) => u.id !== selectedUser.id));
      setSelectedUser(null);
      setConfirmDeleteId(null);
    } catch (err) {
      setDrawerFeedback({ kind: 'err', msg: err instanceof Error ? err.message : 'Delete failed.' });
    } finally {
      setActionBusy(false);
    }
  };

  const handleFlushAutoPlaylistCache = async () => {
    setCacheMsg(null);
    const sb = getSupabase();
    if (!isSupabaseConfigured || !sb) {
      const msg = 'Supabase is not configured.';
      setCacheMsg({ kind: 'err', msg });
      showAdminToast('err', msg);
      return;
    }
    try {
      const { data: existing, error: readErr } = await sb
        .from('app_config')
        .select('cache_version')
        .eq('id', 1)
        .maybeSingle();
      if (readErr) {
        setCacheMsg({ kind: 'err', msg: readErr.message });
        showAdminToast('err', readErr.message);
        return;
      }
      const nextVer = Number(existing?.cache_version || config.cache_version || 1) + 1;
      const { error: updateErr } = await sb
        .from('app_config')
        .update({ cache_version: nextVer, updated_at: new Date().toISOString() })
        .eq('id', 1);
      if (updateErr) {
        setCacheMsg({ kind: 'err', msg: updateErr.message });
        showAdminToast('err', updateErr.message);
        return;
      }
      setConfig((prev) => ({ ...prev, cache_version: nextVer }));
      const msg = `Saved globally for all users (auto-playlist cache bumped to v${nextVer}).`;
      setCacheMsg({ kind: 'ok', msg });
      showAdminToast('ok', 'Saved globally for all users');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to increment cache_version.';
      setCacheMsg({ kind: 'err', msg });
      showAdminToast('err', msg);
    }
  };

  const handleClearYtCache = async (mode: 'youtube' | 'all' = 'youtube') => {
    setCacheMsg(null);
    const sb = getSupabase();
    if (!isSupabaseConfigured || !sb) {
      const msg = 'Supabase is not configured.';
      setCacheMsg({ kind: 'err', msg });
      showAdminToast('err', msg);
      return;
    }
    try {
      const { error } =
        mode === 'all'
          ? await sb.from('global_search_cache').delete().neq('cache_key', '')
          : await sb.from('global_search_cache').delete().eq('source', 'youtube');
      if (error) {
        setCacheMsg({ kind: 'err', msg: error.message });
        showAdminToast('err', error.message);
        return;
      }
      setCacheMsg({
        kind: 'ok',
        msg:
          mode === 'all'
            ? 'Flushed all rows from Supabase global_search_cache.'
            : 'Cleared YouTube rows (source = youtube) from Supabase global_search_cache.',
      });
      showAdminToast('ok', 'Saved globally for all users');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to clear global_search_cache.';
      setCacheMsg({ kind: 'err', msg });
      showAdminToast('err', msg);
    }
  };

  const handleSaveSettings = async (override?: Partial<AppSettingsConfig>) => {
    const sb = getSupabase();
    if (!isSupabaseConfigured || !sb) {
      const msg = 'Supabase is not configured.';
      setSettingsMsg({ kind: 'err', msg });
      setCacheMsg({ kind: 'err', msg });
      showAdminToast('err', msg);
      return;
    }

    const cleanBlockedIds = Array.from(
      new Set(
        blocklistText
          .split(/[\n,]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      )
    );
    const nextConfig: AppSettingsConfig = {
      ...config,
      ...override,
      blocked_ids: override?.blocked_ids ?? cleanBlockedIds,
    };
    const broadcastMessage = String(nextConfig.broadcast_message || '').slice(0, 280);
    const broadcastActive = Boolean(nextConfig.broadcast_active) && broadcastMessage.trim().length > 0;

    setSettingsMsg(null);
    setCacheMsg(null);
    try {
      const { error } = await sb
        .from('app_config')
        .update({
          broadcast_active: broadcastActive,
          broadcast_message: broadcastMessage,
          maintenance_mode: Boolean(nextConfig.maintenance_mode),
          maintenance_message: String(
            nextConfig.maintenance_message || DEFAULT_CONFIG.maintenance_message
          ).slice(0, 280),
          latest_version: String(nextConfig.latest_version || DEFAULT_CONFIG.latest_version).slice(0, 40),
          download_url: String(nextConfig.download_url || '').slice(0, 400),
          blocked_ids: nextConfig.blocked_ids,
          featured_playlist_id: String(nextConfig.featured_playlist_id || '').slice(0, 120),
          updated_at: new Date().toISOString(),
        })
        .eq('id', 1);

      if (error) {
        setSettingsMsg({ kind: 'err', msg: error.message });
        setCacheMsg({ kind: 'err', msg: error.message });
        showAdminToast('err', error.message);
        return;
      }

      setConfig({
        ...nextConfig,
        broadcast_active: broadcastActive,
        broadcast_message: broadcastMessage,
      });
      setAdminBlocklistTerms(nextConfig.blocked_ids);
      setSettingsMsg({ kind: 'ok', msg: 'Saved globally for all users' });
      setCacheMsg({ kind: 'ok', msg: 'Saved globally for all users' });
      showAdminToast('ok', 'Saved globally for all users');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update app_config in Supabase.';
      setSettingsMsg({ kind: 'err', msg });
      setCacheMsg({ kind: 'err', msg });
      showAdminToast('err', msg);
    }
  };

  const handleClearBroadcast = async () => {
    await handleSaveSettings({ broadcast_active: false, broadcast_message: '' });
  };

  const handleToggleBugResolved = async (report: BugReportRow) => {
    const sb = getSupabase();
    if (!isSupabaseConfigured || !sb) {
      setBugsError('Supabase is not configured.');
      showAdminToast('err', 'Supabase is not configured.');
      return;
    }
    const nextStatus: 'open' | 'resolved' = report.status === 'resolved' ? 'open' : 'resolved';
    try {
      const { error } = await sb
        .from('bug_reports')
        .update({ status: nextStatus })
        .eq('id', report.id);
      if (error) {
        setBugsError(error.message);
        showAdminToast('err', error.message);
        return;
      }
      setBugsError(null);
      setBugReports((prev) => prev.map((r) => (r.id === report.id ? { ...r, status: nextStatus } : r)));
      showAdminToast('ok', 'Saved globally for all users');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update bug report status.';
      setBugsError(msg);
      showAdminToast('err', msg);
    }
  };

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        (u.username || '').toLowerCase().includes(q) ||
        (u.display_name || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.id || '').toLowerCase().includes(q) ||
        (u.status || '').toLowerCase().includes(q)
    );
  }, [search, users]);

  const openBugCount = useMemo(
    () => bugReports.filter((r) => r.status === 'open').length,
    [bugReports]
  );

  const navTabs: Array<{ id: AdminTab; label: string; icon: typeof Activity; badge?: number }> = [
    { id: 'overview', label: 'Overview & Pulse', icon: Activity },
    { id: 'users', label: 'Users', icon: Users, badge: users.length || undefined },
    { id: 'content', label: 'Content & Cache', icon: Database },
    { id: 'broadcasts', label: 'Broadcasts', icon: Megaphone },
    { id: 'bugs', label: 'Bug Reports', icon: Bug, badge: openBugCount || undefined },
  ];

  const kpis = overview?.kpis || {
    totalUsers: users.length,
    activeNow: 0,
    songsPlayedToday: 0,
    activeJamRooms: 0,
    ytQuotaUsed: 0,
  };

  return (
    <div className="min-h-[100dvh] w-full bg-[#0B0D12] text-zinc-100 flex flex-col">
      {adminToast && (
        <div
          role="status"
          className={`fixed top-4 right-4 z-[100] max-w-sm px-4 py-3 rounded-2xl border shadow-2xl backdrop-blur-xl text-xs font-medium flex items-center gap-2 ${
            adminToast.kind === 'ok'
              ? 'bg-emerald-500/20 border-emerald-400/35 text-emerald-100'
              : 'bg-rose-500/20 border-rose-400/35 text-rose-100'
          }`}
        >
          {adminToast.kind === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-300" />
          ) : (
            <ShieldAlert className="w-4 h-4 shrink-0 text-rose-300" />
          )}
          <span className="leading-snug">{adminToast.msg}</span>
        </div>
      )}
      <div
        aria-hidden="true"
        className="fixed inset-0 -z-10 pointer-events-none"
        style={{
          background:
            'radial-gradient(ellipse at 20% 10%, rgba(59,45,111,0.32) 0%, transparent 50%), radial-gradient(ellipse at 85% 90%, rgba(30,59,76,0.28) 0%, transparent 50%)',
        }}
      />

      {!token ? (
        <div className="flex-1 flex items-center justify-center p-4">
          <div className="w-full max-w-md glass-pill rounded-3xl p-6 sm:p-8 shadow-2xl animate-modal-in">
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-white/[0.1] border border-white/15 flex items-center justify-center">
                  <Lock className="w-5 h-5 text-white" />
                </div>
                <div>
                  <h1 className="font-display text-xl font-semibold text-white">Luma Admin</h1>
                  <p className="text-xs text-zinc-400">Restricted console</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => navigate('/')}
                className="min-h-[44px] px-3.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs text-zinc-300 inline-flex items-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Luma
              </button>
            </div>

            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label htmlFor="admin-username" className="block text-xs text-zinc-400 mb-1.5">
                  Admin Username
                </label>
                <input
                  id="admin-username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter admin username"
                  className="w-full min-h-[46px] px-4 rounded-xl bg-white/[0.06] border border-white/12 text-base text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-white/25"
                />
              </div>

              <div>
                <label htmlFor="admin-password" className="block text-xs text-zinc-400 mb-1.5">
                  Admin Password
                </label>
                <input
                  id="admin-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter admin password"
                  className="w-full min-h-[46px] px-4 rounded-xl bg-white/[0.06] border border-white/12 text-base text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-white/25"
                />
              </div>

              {authError && (
                <div className="p-3 rounded-xl bg-rose-500/12 border border-rose-400/25 text-xs text-rose-200 leading-relaxed">
                  {authError}
                </div>
              )}

              <button
                type="submit"
                disabled={authLoading}
                className="w-full min-h-[46px] rounded-xl bg-white text-[#0B0D12] text-sm font-semibold hover:bg-zinc-200 disabled:opacity-50 inline-flex items-center justify-center gap-2 transition-colors luma-press"
              >
                {authLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Verifying...
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-4 h-4" />
                    Sign in to Admin
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      ) : (
        <div className="flex-1 w-full max-w-6xl mx-auto p-4 sm:p-8 space-y-5">
          {/* Header */}
          <header className="glass-panel rounded-3xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-400/25 flex items-center justify-center">
                <ShieldCheck className="w-5 h-5 text-emerald-300" />
              </div>
              <div>
                <h1 className="font-display text-xl sm:text-2xl font-semibold text-white">
                  Luma Admin
                </h1>
                <p className="text-xs text-zinc-400 tabular-nums">
                  {users.length} accounts · v{appVersion}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => navigate('/')}
                className="min-h-[44px] px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Luma
              </button>
              <button
                type="button"
                onClick={() => {
                  void fetchUsers();
                  void fetchOverview();
                  void fetchBugs();
                  void pingSaavnHealth();
                }}
                disabled={listLoading}
                className="min-h-[44px] px-3.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-white inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${listLoading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
              <button
                type="button"
                onClick={clearSession}
                className="min-h-[44px] px-4 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/20 text-xs font-medium text-rose-200 inline-flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" />
                Logout
              </button>
            </div>
          </header>

          {/* 5-Tab Bar */}
          <nav className="flex items-center gap-2 overflow-x-auto pb-1">
            {navTabs.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`min-h-[44px] px-4 rounded-2xl text-xs font-medium whitespace-nowrap inline-flex items-center gap-2 transition-colors ${
                    active
                      ? 'bg-white text-[#0B0D12] font-semibold'
                      : 'bg-white/[0.05] text-zinc-300 hover:bg-white/[0.1]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                  {item.badge !== undefined && (
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded-full tabular-nums ${
                        active ? 'bg-[#0B0D12]/15 text-[#0B0D12]' : 'bg-white/12 text-zinc-200'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Tab 1: Overview & Live Pulse */}
          {tab === 'overview' && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                {[
                  { label: 'Total Users', value: kpis.totalUsers },
                  { label: 'Active Now', value: kpis.activeNow },
                  { label: 'Songs Played Today', value: kpis.songsPlayedToday },
                  { label: 'Active Jam Rooms', value: kpis.activeJamRooms },
                ].map((kpi) => (
                  <div key={kpi.label} className="glass-subtle rounded-3xl p-5 space-y-1 luma-hover-lift">
                    <div className="text-xs text-zinc-400">{kpi.label}</div>
                    <div className="font-display text-3xl font-semibold text-white tabular-nums">
                      {kpi.value}
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="lg:col-span-2 glass-panel rounded-3xl p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-lg font-semibold text-white inline-flex items-center gap-2">
                      <Radio className="w-4 h-4 text-emerald-400" />
                      Live Listening Feed
                    </h2>
                    <span className="text-[11px] text-zinc-500">Latest activity</span>
                  </div>
                  {overview?.liveFeed?.length ? (
                    <div className="divide-y divide-white/[0.06]">
                      {overview.liveFeed.map((item, i) => (
                        <div key={`${item.username}_${i}`} className="py-3 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-white truncate">
                              @{item.username}{' '}
                              <span className="text-zinc-400 font-normal">
                                {item.isPlaying ? 'playing' : 'last played'} {item.trackTitle || 'a track'}
                              </span>
                            </div>
                            <div className="text-xs text-zinc-500 truncate">{item.artist}</div>
                          </div>
                          <span className="text-[11px] text-zinc-500 shrink-0 tabular-nums">
                            {formatDate(item.updatedAt)}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-zinc-500 py-6 text-center">
                      No recent live playback events yet.
                    </p>
                  )}
                </div>

                <div className="glass-panel rounded-3xl p-5 space-y-4">
                  <h2 className="font-display text-lg font-semibold text-white">API Health</h2>
                  <div className="space-y-3 text-sm">
                    <div className="p-3.5 rounded-2xl bg-white/[0.04] flex items-center justify-between gap-2">
                      <div>
                        <div className="text-zinc-200 font-medium">JioSaavn Proxy</div>
                        <div className="text-[11px] text-zinc-500">
                          {apiHealth.source || 'jiosaavn-proxy'}
                        </div>
                      </div>
                      <span
                        className={`text-xs font-medium tabular-nums ${
                          apiHealth.saavn === 'ok'
                            ? 'text-emerald-300'
                            : apiHealth.saavn === 'err'
                              ? 'text-rose-300'
                              : 'text-zinc-400'
                        }`}
                      >
                        {apiHealth.saavn === 'checking'
                          ? 'Checking...'
                          : apiHealth.saavn === 'ok'
                            ? `Online · ${apiHealth.latencyMs}ms`
                            : apiHealth.saavn === 'err'
                              ? 'Unreachable'
                              : 'Idle'}
                      </span>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-white/[0.04] flex items-center justify-between gap-2">
                      <div>
                        <div className="text-zinc-200 font-medium">YouTube Quota</div>
                        <div className="text-[11px] text-zinc-500">Global daily_api_usage</div>
                      </div>
                      <span className="text-xs text-zinc-300 tabular-nums">{formatYtQuota(kpis.ytQuotaUsed)}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Tab 2: Users */}
          {tab === 'users' && (
            <div className="space-y-4">
              <div className="relative">
                <Search className="w-4 h-4 text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter users by username, name, ID, or status..."
                  className="w-full min-h-[46px] pl-11 pr-4 rounded-2xl bg-white/[0.05] border border-white/10 text-base text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-white/25"
                />
              </div>

              {listError && (
                <div className="p-4 rounded-2xl bg-rose-500/12 border border-rose-400/25 text-sm text-rose-200">
                  {listError}
                </div>
              )}

              <div className="glass-panel rounded-3xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse min-w-[680px]">
                    <thead>
                      <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-zinc-400">
                        <th className="py-3.5 px-5 font-medium">User</th>
                        <th className="py-3.5 px-4 font-medium">Library</th>
                        <th className="py-3.5 px-4 font-medium">Last Sign In</th>
                        <th className="py-3.5 px-4 font-medium">Status</th>
                        <th className="py-3.5 px-5 font-medium text-right">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06] text-sm">
                      {listLoading && users.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-14 text-center text-zinc-400">
                            <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2" />
                            Loading users...
                          </td>
                        </tr>
                      ) : filteredUsers.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-14 text-center text-zinc-500">
                            {search ? 'No users match your filter.' : 'No registered users found.'}
                          </td>
                        </tr>
                      ) : (
                        filteredUsers.map((u) => {
                          const ring = u.accent_color || '#10b981';
                          return (
                            <tr
                              key={u.id}
                              onClick={() => {
                                setSelectedUser(u);
                                setNewPassword('');
                                setDrawerFeedback(null);
                                setConfirmDeleteId(null);
                              }}
                              className="hover:bg-white/[0.04] transition-colors cursor-pointer"
                            >
                              <td className="py-3.5 px-5">
                                <div className="flex items-center gap-3">
                                  <div
                                    className="w-10 h-10 rounded-full shrink-0 overflow-hidden bg-[#12151E] flex items-center justify-center text-sm font-semibold text-white"
                                    style={{ border: `2px solid ${ring}` }}
                                  >
                                    {u.avatar_url ? (
                                      <img
                                        src={u.avatar_url}
                                        alt={u.display_name}
                                        className="w-full h-full object-cover"
                                      />
                                    ) : (
                                      (u.display_name || u.username || 'L').slice(0, 1).toUpperCase()
                                    )}
                                  </div>
                                  <div className="min-w-0">
                                    <div className="font-medium text-white truncate">
                                      {u.display_name || u.username}
                                    </div>
                                    <div className="text-[11px] text-zinc-400 truncate">
                                      @{u.username || formatDisplayUser(u.email)}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className="py-3.5 px-4 text-xs text-zinc-300 tabular-nums whitespace-nowrap">
                                {u.liked_count} likes · {u.playlist_count} playlists
                              </td>
                              <td className="py-3.5 px-4 text-xs text-zinc-300 tabular-nums whitespace-nowrap">
                                {formatDate(u.last_sign_in_at)}
                              </td>
                              <td className="py-3.5 px-4">
                                <span
                                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium ${
                                    u.status === 'Banned'
                                      ? 'bg-rose-500/15 text-rose-300 border border-rose-400/20'
                                      : u.status === 'Active'
                                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/20'
                                        : 'bg-white/[0.08] text-zinc-300 border border-white/10'
                                  }`}
                                >
                                  {u.status}
                                </span>
                              </td>
                              <td className="py-3.5 px-5 text-right">
                                <span className="text-xs font-medium text-zinc-300 hover:text-white">
                                  Inspect →
                                </span>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* Tab 3: Content & Cache Control */}
          {tab === 'content' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="glass-panel rounded-3xl p-6 space-y-4">
                <h2 className="font-display text-lg font-semibold text-white">Cache Controls</h2>
                <p className="text-xs text-zinc-400">
                  Clear cached auto-generated mixes locally or flush the shared YouTube search cache in Supabase.
                </p>
                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handleFlushAutoPlaylistCache()}
                    className="min-h-[44px] px-4 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] text-xs font-medium text-white inline-flex items-center gap-2"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Flush Auto-Playlist Cache (v{config.cache_version})
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleClearYtCache('youtube')}
                    className="min-h-[44px] px-4 rounded-xl bg-white/[0.08] hover:bg-amber-500/20 text-xs font-medium text-zinc-200 hover:text-amber-200 inline-flex items-center gap-2"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear YT Search Cache
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleClearYtCache('all')}
                    className="min-h-[44px] px-4 rounded-xl bg-white/[0.08] hover:bg-rose-500/20 text-xs font-medium text-zinc-200 hover:text-rose-200 inline-flex items-center gap-2"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Flush All Search Cache
                  </button>
                </div>

                <div className="pt-3 border-t border-white/[0.08] space-y-2">
                  <label htmlFor="admin-featured-override" className="block text-xs text-zinc-400">
                    Featured Playlist Override (ID or title)
                  </label>
                  <input
                    id="admin-featured-override"
                    type="text"
                    value={config.featured_playlist_id}
                    onChange={(e) =>
                      setConfig((c) => ({ ...c, featured_playlist_id: e.target.value }))
                    }
                    placeholder="Optional playlist ID or title..."
                    className="w-full min-h-[44px] px-4 rounded-xl bg-white/[0.06] border border-white/10 text-base text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-white/25"
                  />
                </div>

                {cacheMsg && (
                  <div
                    className={`p-3 rounded-xl text-xs border ${
                      cacheMsg.kind === 'ok'
                        ? 'bg-emerald-500/12 border-emerald-400/25 text-emerald-200'
                        : 'bg-rose-500/12 border-rose-400/25 text-rose-200'
                    }`}
                  >
                    {cacheMsg.msg}
                  </div>
                )}
              </div>

              <div className="glass-panel rounded-3xl p-6 space-y-4">
                <h2 className="font-display text-lg font-semibold text-white">
                  Global Song / Channel Blocklist
                </h2>
                <p className="text-xs text-zinc-400">
                  One keyword, artist, or channel per line. Filtered automatically from search rankings.
                </p>
                <textarea
                  rows={6}
                  value={blocklistText}
                  onChange={(e) => setBlocklistText(e.target.value)}
                  placeholder="zzang karaoke&#10;spam channel name"
                  className="w-full p-4 rounded-2xl bg-white/[0.06] border border-white/10 text-base text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-white/25 resize-none"
                />
                <button
                  type="button"
                  onClick={() => void handleSaveSettings()}
                  className="min-h-[44px] px-5 rounded-xl bg-white text-[#0B0D12] text-xs font-semibold hover:bg-zinc-200 inline-flex items-center gap-2 luma-press"
                >
                  <Save className="w-3.5 h-3.5" />
                  Save Blocklist & Override
                </button>
              </div>
            </div>
          )}

          {/* Tab 4: Broadcasts & Maintenance */}
          {tab === 'broadcasts' && (
            <div className="glass-panel rounded-3xl p-6 space-y-5 max-w-2xl">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-white">Global Broadcast Banner</div>
                  <div className="text-xs text-zinc-400">
                    Show or hide the top announcement banner for all users in real time.
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={config.broadcast_active}
                  onClick={() => setConfig((c) => ({ ...c, broadcast_active: !c.broadcast_active }))}
                  className={`relative w-12 h-7 rounded-full shrink-0 transition-colors ${
                    config.broadcast_active ? 'bg-indigo-400' : 'bg-white/15'
                  }`}
                >
                  <span
                    className={`absolute top-1 left-1 w-5 h-5 rounded-full transition-transform ${
                      config.broadcast_active ? 'translate-x-5 bg-[#0B0D12]' : 'translate-x-0 bg-zinc-300'
                    }`}
                  />
                </button>
              </div>

              <div className="space-y-2">
                <label htmlFor="admin-banner" className="block text-xs text-zinc-400">
                  Broadcast Message
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="admin-banner"
                    type="text"
                    maxLength={280}
                    value={config.broadcast_message}
                    onChange={(e) =>
                      setConfig((c) => ({ ...c, broadcast_message: e.target.value }))
                    }
                    placeholder="Enter global announcement message..."
                    className="flex-1 min-h-[46px] px-4 rounded-xl bg-white/[0.06] border border-white/12 text-base text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-white/25"
                  />
                  <button
                    type="button"
                    onClick={() => void handleClearBroadcast()}
                    className="min-h-[46px] px-4 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-zinc-200 shrink-0"
                  >
                    Clear Broadcast
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-4 pt-3 border-t border-white/[0.08]">
                <div>
                  <div className="text-sm font-medium text-white">Maintenance Mode</div>
                  <div className="text-xs text-zinc-400">
                    Locks non-admin users behind the maintenance screen in real time (/admin always bypasses).
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={config.maintenance_mode}
                  onClick={() => setConfig((c) => ({ ...c, maintenance_mode: !c.maintenance_mode }))}
                  className={`relative w-12 h-7 rounded-full shrink-0 transition-colors ${
                    config.maintenance_mode ? 'bg-amber-400' : 'bg-white/15'
                  }`}
                >
                  <span
                    className={`absolute top-1 left-1 w-5 h-5 rounded-full transition-transform ${
                      config.maintenance_mode ? 'translate-x-5 bg-[#0B0D12]' : 'translate-x-0 bg-zinc-300'
                    }`}
                  />
                </button>
              </div>

              <div className="space-y-2">
                <label htmlFor="admin-maint-msg" className="block text-xs text-zinc-400">
                  Maintenance Message
                </label>
                <input
                  id="admin-maint-msg"
                  type="text"
                  maxLength={280}
                  value={config.maintenance_message}
                  onChange={(e) => setConfig((c) => ({ ...c, maintenance_message: e.target.value }))}
                  className="w-full min-h-[44px] px-4 rounded-xl bg-white/[0.06] border border-white/12 text-base text-white focus:outline-none focus:ring-2 focus:ring-white/25"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-white/[0.08]">
                <div className="space-y-1.5">
                  <label htmlFor="admin-latest-version" className="block text-xs text-zinc-400">
                    Latest Version (Running: v{appVersion})
                  </label>
                  <input
                    id="admin-latest-version"
                    type="text"
                    maxLength={40}
                    value={config.latest_version}
                    onChange={(e) => setConfig((c) => ({ ...c, latest_version: e.target.value }))}
                    placeholder="1.9.42"
                    className="w-full min-h-[44px] px-4 rounded-xl bg-white/[0.06] border border-white/12 text-base font-mono text-white focus:outline-none focus:ring-2 focus:ring-white/25"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="admin-download-url" className="block text-xs text-zinc-400">
                    Download URL (.apk / .exe)
                  </label>
                  <input
                    id="admin-download-url"
                    type="url"
                    maxLength={400}
                    value={config.download_url}
                    onChange={(e) => setConfig((c) => ({ ...c, download_url: e.target.value }))}
                    placeholder="https://github.com/.../releases/latest"
                    className="w-full min-h-[44px] px-4 rounded-xl bg-white/[0.06] border border-white/12 text-base text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-white/25"
                  />
                </div>
              </div>

              {settingsMsg && (
                <div
                  className={`p-3 rounded-xl text-xs border ${
                    settingsMsg.kind === 'ok'
                      ? 'bg-emerald-500/12 border-emerald-400/25 text-emerald-200'
                      : 'bg-rose-500/12 border-rose-400/25 text-rose-200'
                  }`}
                >
                  {settingsMsg.msg}
                </div>
              )}

              <button
                type="button"
                onClick={() => void handleSaveSettings()}
                className="min-h-[44px] px-5 rounded-xl bg-white text-[#0B0D12] text-sm font-semibold hover:bg-zinc-200 inline-flex items-center gap-2 luma-press"
              >
                <Save className="w-4 h-4" />
                Save Broadcast Settings
              </button>
            </div>
          )}

          {/* Tab 5: Bug Reports Inbox */}
          {tab === 'bugs' && (
            <div className="space-y-4">
              {bugsError && (
                <div className="p-3.5 rounded-2xl bg-rose-500/12 border border-rose-400/25 text-xs text-rose-200">
                  {bugsError}
                </div>
              )}
              <div className="glass-panel rounded-3xl divide-y divide-white/[0.06]">
                {bugReports.length === 0 ? (
                  <div className="p-6">
                    <EmptyStateCard
                      icon={Bug}
                      title="All clear — zero bug reports"
                      description="User-submitted glitches and playback issues will appear here in real time."
                      className="bg-transparent border-none shadow-none"
                    />
                  </div>
                ) : (
                  bugReports.map((r) => (
                    <div key={r.id} className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-white">{r.summary}</span>
                          <span
                            className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                              r.status === 'resolved'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-amber-500/15 text-amber-300'
                            }`}
                          >
                            {r.status}
                          </span>
                        </div>
                        {r.details && <p className="text-xs text-zinc-300 leading-relaxed">{r.details}</p>}
                        <div className="text-[11px] text-zinc-500 flex flex-wrap gap-x-3 gap-y-1">
                          <span>@{r.username}</span>
                          <span>Route: {r.route}</span>
                          {r.device_info?.viewport && <span>Screen: {r.device_info.viewport}</span>}
                          {r.device_info?.version && <span>v{r.device_info.version}</span>}
                          {r.device_info?.platform && <span>{r.device_info.platform}</span>}
                          <span>{formatDate(r.created_at)}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleToggleBugResolved(r)}
                        className="min-h-[44px] px-4 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] text-xs font-medium text-white inline-flex items-center gap-1.5 shrink-0"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {r.status === 'resolved' ? 'Reopen' : 'Resolve'}
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Slide-over User Detail Drawer */}
      {selectedUser && (
        <div
          className="fixed inset-0 z-[80] flex justify-end bg-black/65 backdrop-blur-sm"
          onClick={() => setSelectedUser(null)}
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md h-[100dvh] bg-[#12151E]/98 border-l border-white/12 p-6 overflow-y-auto space-y-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="w-14 h-14 rounded-full shrink-0 overflow-hidden bg-[#0B0D12] flex items-center justify-center text-lg font-display font-semibold text-white"
                  style={{
                    border: `2.5px solid ${selectedUser.accent_color || '#10b981'}`,
                    boxShadow: `0 0 18px ${(selectedUser.accent_color || '#10b981')}55`,
                  }}
                >
                  {selectedUser.avatar_url ? (
                    <img
                      src={selectedUser.avatar_url}
                      alt={selectedUser.display_name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    (selectedUser.display_name || selectedUser.username || 'L').slice(0, 1).toUpperCase()
                  )}
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-lg font-semibold text-white truncate">
                    {selectedUser.display_name}
                  </h2>
                  <p className="text-xs text-zinc-400 truncate">@{selectedUser.username}</p>
                  <p className="text-[11px] font-mono text-zinc-500 truncate">{selectedUser.id}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedUser(null)}
                aria-label="Close drawer"
                className="min-w-[44px] min-h-[44px] rounded-full hover:bg-white/10 text-zinc-400 hover:text-white flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-center">
              <div className="p-3 rounded-2xl bg-white/[0.04]">
                <div className="text-lg font-semibold text-white tabular-nums">{selectedUser.liked_count}</div>
                <div className="text-[11px] text-zinc-400">Likes</div>
              </div>
              <div className="p-3 rounded-2xl bg-white/[0.04]">
                <div className="text-lg font-semibold text-white tabular-nums">{selectedUser.playlist_count}</div>
                <div className="text-[11px] text-zinc-400">Playlists</div>
              </div>
              <div className="p-3 rounded-2xl bg-white/[0.04]">
                <div className="text-sm font-semibold text-white">{selectedUser.onboarding_done ? 'Done' : 'Pending'}</div>
                <div className="text-[11px] text-zinc-400">Onboarding</div>
              </div>
            </div>

            {selectedUser.selected_artists.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs uppercase tracking-wider text-zinc-400">Favorite Artists</h3>
                <div className="flex flex-wrap gap-1.5">
                  {selectedUser.selected_artists.slice(0, 12).map((artist) => (
                    <span
                      key={artist}
                      className="px-2.5 py-1 rounded-full bg-white/[0.07] text-xs text-zinc-200"
                    >
                      {artist}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="text-xs text-zinc-400 space-y-1 border-t border-white/[0.08] pt-4">
              <div>Created: {formatDate(selectedUser.created_at)}</div>
              <div>Last Sign In: {formatDate(selectedUser.last_sign_in_at)}</div>
              {selectedUser.accent_color && (
                <div className="flex items-center gap-2">
                  <span>Accent Ring:</span>
                  <span
                    className="w-3.5 h-3.5 rounded-full inline-block border border-white/30"
                    style={{ backgroundColor: selectedUser.accent_color }}
                  />
                  <span className="font-mono">{selectedUser.accent_color}</span>
                </div>
              )}
            </div>

            {/* Reset Password */}
            <form onSubmit={handleUpdatePassword} className="space-y-3 border-t border-white/[0.08] pt-4">
              <label htmlFor="admin-drawer-pw" className="text-xs font-medium text-zinc-300 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5" />
                Reset Password
              </label>
              <div className="flex gap-2">
                <input
                  id="admin-drawer-pw"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min 6 chars"
                  className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-white/[0.06] border border-white/12 text-base text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-white/25"
                />
                <button
                  type="submit"
                  disabled={actionBusy || newPassword.length < 6}
                  className="min-h-[44px] px-4 rounded-xl bg-white text-[#0B0D12] text-xs font-semibold hover:bg-zinc-200 disabled:opacity-40"
                >
                  Save
                </button>
              </div>
            </form>

            {drawerFeedback && (
              <div
                className={`p-3 rounded-xl text-xs border ${
                  drawerFeedback.kind === 'ok'
                    ? 'bg-emerald-500/12 border-emerald-400/25 text-emerald-200'
                    : 'bg-rose-500/12 border-rose-400/25 text-rose-200'
                }`}
              >
                {drawerFeedback.msg}
              </div>
            )}

            {/* User Actions */}
            <div className="space-y-2.5 border-t border-white/[0.08] pt-4">
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleResetOnboarding()}
                className="w-full min-h-[44px] px-4 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] text-xs font-medium text-white inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Onboarding
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleToggleBan()}
                className={`w-full min-h-[44px] px-4 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-2 disabled:opacity-50 ${
                  selectedUser.is_banned
                    ? 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200'
                    : 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-200'
                }`}
              >
                <Ban className="w-3.5 h-3.5" />
                {selectedUser.is_banned ? 'Unban / Restore Account' : 'Ban / Suspend Account'}
              </button>

              {confirmDeleteId === selectedUser.id ? (
                <div className="p-3.5 rounded-2xl bg-rose-500/12 border border-rose-400/30 space-y-2.5">
                  <div className="text-xs text-rose-200 inline-flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    Permanently delete @{selectedUser.username}?
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="flex-1 min-h-[44px] rounded-xl bg-white/[0.08] text-xs text-zinc-200"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleDeleteUser()}
                      className="flex-1 min-h-[44px] rounded-xl bg-rose-500 hover:bg-rose-400 text-xs font-semibold text-white"
                    >
                      Confirm Delete
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => setConfirmDeleteId(selectedUser.id)}
                  className="w-full min-h-[44px] px-4 rounded-xl bg-rose-500/12 hover:bg-rose-500/22 text-xs font-medium text-rose-200 inline-flex items-center justify-center gap-2"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Account
                </button>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
