import { memo, useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Headphones,
  Loader2,
  Search,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  isSafeAvatarUrl,
  removeFriendRelation,
  respondFriendRequest,
  searchUsersByUsername,
  sendFriendRequest,
} from '../lib/social';
import type {
  FriendActivityItem,
  FriendRecord,
  FriendSearchResult,
  ProfileAppearance,
} from '../types/music';
import { Artwork } from './Artwork';

interface FriendsPanelProps {
  currentUsername: string | null;
  friendRelations: FriendRecord[];
  friendActivity: FriendActivityItem[];
  friendAppearances?: Record<string, ProfileAppearance>;
  supabaseConfigured: boolean;
  onRefreshFriends: () => void;
  onOpenFriendCard?: (username: string, displayName: string, relationId?: string) => void;
  mutedFriends?: Set<string>;
  compact?: boolean;
}

export const FriendsPanel = memo(function FriendsPanel({
  currentUsername,
  friendRelations,
  friendActivity,
  friendAppearances = {},
  supabaseConfigured,
  onRefreshFriends,
  onOpenFriendCard,
  mutedFriends,
  compact = false,
}: FriendsPanelProps) {
  const [friendQuery, setFriendQuery] = useState('');
  const [friendMatches, setFriendMatches] = useState<FriendSearchResult[]>([]);
  const [friendLoading, setFriendLoading] = useState(false);
  const [submittingTarget, setSubmittingTarget] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const q = friendQuery.trim();
    if (!supabaseConfigured || q.length < 2) {
      setFriendMatches([]);
      setFriendLoading(false);
      return;
    }
    let active = true;
    setFriendLoading(true);
    const t = window.setTimeout(async () => {
      try {
        const rows = await searchUsersByUsername(q, currentUsername || undefined);
        if (active) setFriendMatches(rows);
      } finally {
        if (active) setFriendLoading(false);
      }
    }, 220);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [friendQuery, currentUsername, supabaseConfigured]);

  const me = (currentUsername || '').trim().toLowerCase();

  const incomingRequests = friendRelations.filter(
    (r) => r.status === 'pending' && r.receiver_username.toLowerCase() === me
  );
  const sentRequests = friendRelations.filter(
    (r) => r.status === 'pending' && r.sender_username.toLowerCase() === me
  );
  const acceptedFriends = friendRelations.filter((r) => r.status === 'accepted');

  const activityByUsername = new Map<string, FriendActivityItem>();
  for (const item of friendActivity) {
    activityByUsername.set(item.id.toLowerCase(), item);
  }

  const getRelationFor = (username: string): FriendRecord | undefined => {
    const lower = username.trim().toLowerCase();
    return friendRelations.find((r) => {
      const s = r.sender_username.toLowerCase();
      const rc = r.receiver_username.toLowerCase();
      return (s === me && rc === lower) || (rc === me && s === lower);
    });
  };

  const handleAddFriend = async (target: string) => {
    if (!currentUsername) return;
    const clean = target.trim().replace(/^@+/, '').toLowerCase();
    if (!clean) {
      setNotice({ ok: false, text: 'Enter a username to add.' });
      return;
    }
    setSubmittingTarget(clean);
    setNotice(null);
    const res = await sendFriendRequest(currentUsername, clean);
    setNotice({ ok: res.ok, text: res.message });
    setSubmittingTarget(null);
    if (res.ok) {
      setFriendQuery('');
      setFriendMatches([]);
      onRefreshFriends();
    }
  };

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    void handleAddFriend(friendQuery);
  };

  const handleRespond = async (id: string, status: 'accepted' | 'rejected') => {
    setBusyId(id);
    setNotice(null);
    const ok = await respondFriendRequest(id, status);
    setBusyId(null);
    if (ok) {
      setNotice({
        ok: true,
        text: status === 'accepted' ? 'Friend request accepted.' : 'Friend request rejected.',
      });
      onRefreshFriends();
    } else {
      setNotice({
        ok: false,
        text: 'Could not update friend request. Please try again.',
      });
    }
  };

  const handleRemove = async (id: string, label: string) => {
    setBusyId(id);
    setNotice(null);
    const ok = await removeFriendRelation(id);
    setBusyId(null);
    if (ok) {
      setNotice({ ok: true, text: label });
      onRefreshFriends();
    } else {
      setNotice({
        ok: false,
        text: 'Could not remove connection. Please try again.',
      });
    }
  };

  const cleanInput = friendQuery.trim().replace(/^@+/, '');

  return (
    <div className={compact ? 'space-y-4' : 'space-y-6'}>
      {!supabaseConfigured && (
        <div className="rounded-2xl bg-amber-500/10 border border-amber-400/20 p-3.5 text-xs text-amber-200 leading-relaxed">
          Connect <span className="font-mono">VITE_SUPABASE_URL</span> &amp;{' '}
          <span className="font-mono">VITE_SUPABASE_ANON_KEY</span> for live friend requests and listening activity.
        </div>
      )}

      {/* Find & Add Friend */}
      <section className={compact ? 'space-y-2.5' : 'glass-card rounded-3xl p-5 sm:p-6 space-y-3.5'}>
        {!compact && (
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-semibold text-white">Find &amp; Add Friend</h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Search by username (case-insensitive) to send a friend request.
              </p>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmitForm} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={friendQuery}
              onChange={(e) => {
                setFriendQuery(e.target.value);
                if (notice) setNotice(null);
              }}
              placeholder="Enter username..."
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              className="w-full min-h-[44px] pl-10 pr-10 rounded-xl bg-white/[0.06] border border-white/10 text-base text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-white/25"
            />
            {friendLoading && (
              <Loader2 className="w-4 h-4 animate-spin text-zinc-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
            )}
          </div>
          <button
            type="submit"
            disabled={!cleanInput || Boolean(submittingTarget) || !supabaseConfigured}
            className="min-h-[44px] px-5 rounded-xl bg-white text-[#0B0D12] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-zinc-200 disabled:opacity-40 whitespace-nowrap shrink-0 luma-press"
          >
            {submittingTarget === cleanInput.toLowerCase() ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <UserPlus className="w-4 h-4" />
            )}
            Add Friend
          </button>
        </form>

        {notice && (
          <p
            className={`text-xs px-1 ${
              notice.ok ? 'text-emerald-300' : 'text-rose-300'
            }`}
          >
            {notice.text}
          </p>
        )}

        {friendMatches.length > 0 && (
          <div className="space-y-1.5 pt-1">
            {friendMatches.map((u) => {
              const rel = getRelationFor(u.username);
              const lower = u.username.toLowerCase();
              const isPending = rel?.status === 'pending';
              const isAccepted = rel?.status === 'accepted';
              return (
                <div
                  key={u.username}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-2xl bg-white/[0.05] border border-white/[0.06]"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-white truncate">
                      {u.display_name || u.username}
                    </div>
                    <div className="text-xs text-zinc-400 truncate">@{u.username}</div>
                  </div>
                  {isAccepted ? (
                    <span className="text-xs text-emerald-300 font-medium px-3 shrink-0">
                      Friends
                    </span>
                  ) : isPending ? (
                    <span className="text-xs text-zinc-400 font-medium px-3 shrink-0">
                      Pending
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={submittingTarget === lower}
                      onClick={() => void handleAddFriend(u.username)}
                      className="min-h-[44px] px-3.5 rounded-xl bg-white text-[#0B0D12] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-zinc-200 disabled:opacity-50 shrink-0 luma-press"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      Add Friend
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Incoming Friend Requests */}
      <section className={compact ? 'space-y-2 pt-2 border-t border-white/10' : 'glass-card rounded-3xl p-5 sm:p-6 space-y-3'}>
        <div className="flex items-center justify-between">
          <h3 className={compact ? 'text-xs font-medium text-zinc-300' : 'font-display text-base font-semibold text-white'}>
            Incoming Requests
          </h3>
          <span className="text-xs text-zinc-400 tabular-nums">{incomingRequests.length}</span>
        </div>

        {incomingRequests.length === 0 ? (
          <p className="text-xs text-zinc-500">No incoming friend requests right now.</p>
        ) : (
          <div className="space-y-2">
            {incomingRequests.map((req) => (
              <div
                key={req.id}
                className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-2xl bg-white/[0.06] border border-white/[0.07]"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-white truncate">
                    @{req.sender_username}
                  </div>
                  <div className="text-[11px] text-zinc-400">Wants to connect on Luma</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busyId === req.id}
                    onClick={() => void handleRespond(req.id, 'accepted')}
                    className="min-h-[44px] px-3.5 rounded-xl bg-white text-[#0B0D12] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-zinc-200 disabled:opacity-50 luma-press"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Accept
                  </button>
                  <button
                    type="button"
                    disabled={busyId === req.id}
                    onClick={() => void handleRespond(req.id, 'rejected')}
                    className="min-h-[44px] px-3.5 rounded-xl bg-white/10 text-zinc-200 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-rose-500/25 hover:text-rose-200 disabled:opacity-50 luma-press"
                  >
                    <X className="w-3.5 h-3.5" />
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Sent Requests */}
      {sentRequests.length > 0 && (
        <section className={compact ? 'space-y-2 pt-2 border-t border-white/10' : 'glass-card rounded-3xl p-5 sm:p-6 space-y-3'}>
          <div className="flex items-center justify-between">
            <h3 className={compact ? 'text-xs font-medium text-zinc-300' : 'font-display text-base font-semibold text-white'}>
              Sent Requests
            </h3>
            <span className="text-xs text-zinc-400 tabular-nums">{sentRequests.length}</span>
          </div>
          <div className="space-y-2">
            {sentRequests.map((req) => (
              <div
                key={req.id}
                className="flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-2xl bg-white/[0.04] border border-white/[0.06]"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Clock className="w-4 h-4 text-zinc-500 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm text-zinc-100 truncate">@{req.receiver_username}</div>
                    <div className="text-[11px] text-zinc-500">Pending acceptance</div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busyId === req.id}
                  onClick={() =>
                    void handleRemove(req.id, `Cancelled request to @${req.receiver_username}.`)
                  }
                  className="min-h-[44px] px-3.5 rounded-xl bg-white/10 text-zinc-300 text-xs font-medium hover:bg-rose-500/20 hover:text-rose-200 disabled:opacity-50 shrink-0 luma-press"
                >
                  Cancel
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Friends List with Live Listening Activity */}
      <section className={compact ? 'space-y-2 pt-2 border-t border-white/10' : 'glass-card rounded-3xl p-5 sm:p-6 space-y-3'}>
        <div className="flex items-center justify-between">
          <h3 className={compact ? 'text-xs font-medium text-zinc-300' : 'font-display text-base font-semibold text-white'}>
            Your Friends
          </h3>
          <span className="text-xs text-zinc-400 tabular-nums">{acceptedFriends.length}</span>
        </div>

        {acceptedFriends.length === 0 ? (
          <div className="py-5 text-center space-y-2">
            <Users className="w-6 h-6 text-zinc-600 mx-auto" />
            <p className="text-xs text-zinc-400">
              No friends added yet. Search by username above to see what your friends play live.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Compact Friend Circles Strip */}
            <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1 -mx-1 px-1">
              {acceptedFriends.map((rel) => {
                const other =
                  rel.sender_username.toLowerCase() === me
                    ? rel.receiver_username
                    : rel.sender_username;
                const activity = activityByUsername.get(other.toLowerCase());
                const isMuted = mutedFriends?.has(other.toLowerCase()) || false;
                const isLive = Boolean(activity?.isPlaying && !isMuted);
                const display = activity?.name || other;
                const initials = (display || other).slice(0, 1).toUpperCase();
                const app = friendAppearances[other.toLowerCase()];
                const rawAvatar = activity?.avatarUrl || app?.avatarUrl;
                const fAvatar = isSafeAvatarUrl(rawAvatar) ? rawAvatar : '';
                const fAccent = activity?.accentColor || app?.accentColor || '';
                const subtitle = isLive
                  ? `${display} · Listening to ${activity?.trackTitle}`
                  : activity?.trackTitle
                    ? `${display} · Last played ${activity.trackTitle}`
                    : `${display} · Offline`;
                return (
                  <button
                    key={`circle_${rel.id}`}
                    type="button"
                    onClick={() => onOpenFriendCard?.(other, activity?.name || other, rel.id)}
                    title={subtitle}
                    className="group shrink-0 w-[68px] flex flex-col items-center gap-1.5 text-center luma-press focus-visible:outline-none"
                  >
                    <span className="relative">
                      <span
                        className={`w-14 h-14 rounded-full p-[2.5px] flex items-center justify-center transition-all ${
                          !fAccent && isLive ? 'luma-avatar-ring-live' : !fAccent ? 'bg-white/14 group-hover:bg-white/25' : ''
                        }`}
                        style={
                          fAccent
                            ? {
                                border: `2.5px solid ${fAccent}`,
                                boxShadow: isLive
                                  ? `0 0 16px ${fAccent}bb, 0 0 4px ${fAccent}`
                                  : `0 0 8px ${fAccent}44`,
                              }
                            : undefined
                        }
                      >
                        <span className="w-full h-full rounded-full bg-[#12151E] flex items-center justify-center text-base font-display font-semibold text-white overflow-hidden">
                          {fAvatar ? (
                            <img src={fAvatar} alt={display} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                          ) : (
                            initials
                          )}
                        </span>
                      </span>
                      {isLive && (
                        <span
                          aria-label="Playing live"
                          className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-[#0B0D12] border border-white/20 flex items-center justify-center gap-[1.5px]"
                        >
                          <span className="luma-eq-bar h-2.5" style={{ width: '2px', backgroundColor: fAccent || 'var(--luma-accent)', animationDelay: '0ms' }} />
                          <span className="luma-eq-bar h-2.5" style={{ width: '2px', backgroundColor: fAccent || 'var(--luma-accent)', animationDelay: '180ms' }} />
                          <span className="luma-eq-bar h-2.5" style={{ width: '2px', backgroundColor: fAccent || 'var(--luma-accent)', animationDelay: '360ms' }} />
                        </span>
                      )}
                    </span>
                    <span className="w-full text-[11px] font-medium text-zinc-200 truncate">
                      {display}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Detailed Friend Rows */}
            <div className="space-y-2">
              {acceptedFriends.map((rel) => {
                const other =
                  rel.sender_username.toLowerCase() === me
                    ? rel.receiver_username
                    : rel.sender_username;
                const activity = activityByUsername.get(other.toLowerCase());
                const isMuted = mutedFriends?.has(other.toLowerCase()) || false;
                const isLive = Boolean(activity?.isPlaying && !isMuted);
                const display = activity?.name || `@${other}`;
                const initials = other.slice(0, 1).toUpperCase();
                const app = friendAppearances[other.toLowerCase()];
                const rawAvatar = activity?.avatarUrl || app?.avatarUrl;
                const fAvatar = isSafeAvatarUrl(rawAvatar) ? rawAvatar : '';
                const fAccent = activity?.accentColor || app?.accentColor || '';
                return (
                  <div
                    key={rel.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-2xl bg-white/[0.04] border border-white/[0.06] hover:bg-white/[0.08] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenFriendCard?.(other, activity?.name || other, rel.id)}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left min-h-[48px] luma-press"
                    >
                      <span className="relative shrink-0">
                        <span
                          className={`w-11 h-11 rounded-full p-[2px] flex items-center justify-center ${
                            !fAccent && isLive ? 'luma-avatar-ring-live' : !fAccent ? 'bg-white/12' : ''
                          }`}
                          style={
                            fAccent
                              ? {
                                  border: `2px solid ${fAccent}`,
                                  boxShadow: isLive
                                    ? `0 0 12px ${fAccent}aa`
                                    : `0 0 6px ${fAccent}44`,
                                }
                              : undefined
                          }
                        >
                          {fAvatar ? (
                            <img
                              src={fAvatar}
                              alt={display}
                              className="w-full h-full rounded-full object-cover"
                            />
                          ) : activity?.artwork ? (
                            <Artwork
                              src={activity.artwork}
                              alt={activity.trackTitle}
                              className="w-full h-full"
                              rounded="rounded-full"
                            />
                          ) : (
                            <span className="w-full h-full rounded-full bg-[#12151E] flex items-center justify-center text-sm font-semibold text-zinc-200">
                              {initials}
                            </span>
                          )}
                        </span>
                        {isLive && (
                          <span
                            aria-hidden="true"
                            className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[#0B0D12] border border-white/20 flex items-center justify-center gap-[1.5px]"
                          >
                            <span className="luma-eq-bar h-2" style={{ width: '1.5px', backgroundColor: fAccent || 'var(--luma-accent)', animationDelay: '0ms' }} />
                            <span className="luma-eq-bar h-2" style={{ width: '1.5px', backgroundColor: fAccent || 'var(--luma-accent)', animationDelay: '220ms' }} />
                          </span>
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium text-white truncate flex items-center gap-1.5">
                          <span className="truncate">{display}</span>
                          {isMuted && (
                            <span className="text-[10px] text-zinc-500 font-normal shrink-0">Muted</span>
                          )}
                        </div>
                        {activity ? (
                          <div
                            className={`flex items-center gap-1.5 text-xs truncate mt-0.5 ${
                              isLive ? 'text-[var(--luma-accent)]' : 'text-zinc-400'
                            }`}
                          >
                            {!isLive && (
                              <Headphones className="w-3.5 h-3.5 shrink-0 text-zinc-500" />
                            )}
                            <span className="truncate">
                              {isLive ? `Listening to ${activity.trackTitle}` : activity.trackTitle}
                              {activity.artist ? ` · ${activity.artist}` : ''}
                              {!isLive && (
                                <span className="text-zinc-500"> · Last played</span>
                              )}
                            </span>
                          </div>
                        ) : (
                          <div className="text-xs text-zinc-500 truncate mt-0.5">
                            @{other} · Quiet right now
                          </div>
                        )}
                      </div>
                    </button>

                    <button
                      type="button"
                      disabled={busyId === rel.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleRemove(rel.id, `Removed @${other} from friends.`);
                      }}
                      className="min-h-[44px] min-w-[44px] px-3 rounded-xl flex items-center justify-center gap-1.5 text-xs text-zinc-400 hover:text-rose-200 hover:bg-rose-500/15 disabled:opacity-50 shrink-0 luma-press"
                      aria-label={`Remove @${other}`}
                    >
                      <UserMinus className="w-3.5 h-3.5" />
                      <span className={compact ? 'hidden' : 'hidden sm:inline'}>Remove</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>
    </div>
  );
});
