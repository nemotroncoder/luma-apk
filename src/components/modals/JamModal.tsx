import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  ListPlus,
  Loader2,
  LogOut,
  Search,
  Users,
  X,
} from 'lucide-react';
import { generateRoomCode } from '../../lib/constants';
import { isSafeAvatarUrl } from '../../lib/social';
import { smartWaterfallSearch } from '../../lib/waterfallSearch';
import type {
  FriendActivityItem,
  FriendRecord,
  JamMember,
  ProfileAppearance,
  Track,
} from '../../types/music';
import { Artwork } from '../Artwork';
import { FriendsPanel } from '../FriendsPanel';

interface JamModalProps {
  open: boolean;
  initialTab?: 'jam' | 'friends';
  roomCode: string | null;
  isHost: boolean;
  members: JamMember[];
  currentUsername: string | null;
  friendRelations: FriendRecord[];
  friendActivity?: FriendActivityItem[];
  friendAppearances?: Record<string, ProfileAppearance>;
  supabaseConfigured: boolean;
  onRefreshFriends: () => void;
  onAddTrackToJamQueue: (track: Track) => void;
  onClose: () => void;
  onCreateRoom: (code: string) => void;
  onJoinRoom: (code: string) => void;
  onLeaveRoom: () => void;
}

export function JamModal({
  open,
  initialTab = 'jam',
  roomCode,
  isHost,
  members,
  currentUsername,
  friendRelations,
  friendActivity = [],
  friendAppearances = {},
  supabaseConfigured,
  onRefreshFriends,
  onAddTrackToJamQueue,
  onClose,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
}: JamModalProps) {
  const [tab, setTab] = useState<'jam' | 'friends'>(initialTab);

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);
  const [joinInput, setJoinInput] = useState('');
  const [copied, setCopied] = useState(false);

  // Collaborative Jam song search
  const [songQuery, setSongQuery] = useState('');
  const [songResults, setSongResults] = useState<Track[]>([]);
  const [songLoading, setSongLoading] = useState(false);

  useEffect(() => {
    if (!open || !roomCode || !songQuery.trim()) {
      setSongResults([]);
      return;
    }
    const ctrl = new AbortController();
    setSongLoading(true);
    const t = window.setTimeout(async () => {
      try {
        const res = await smartWaterfallSearch(songQuery.trim(), ctrl.signal);
        setSongResults(res.tracks.slice(0, 5));
      } finally {
        setSongLoading(false);
      }
    }, 220);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [open, roomCode, songQuery]);

  if (!open) return null;

  const me = (currentUsername || '').toLowerCase();
  const incomingRequests = friendRelations.filter(
    (r) => r.status === 'pending' && r.receiver_username.toLowerCase() === me
  );

  const inviteLink = roomCode ? `${window.location.origin}/?jam=${roomCode}` : '';

  const copyInvite = async () => {
    if (!inviteLink) return;
    await navigator.clipboard.writeText(inviteLink).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = joinInput.replace(/\D/g, '').slice(0, 6);
    if (clean.length === 6) {
      onJoinRoom(clean);
      setJoinInput('');
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 backdrop-blur-md p-4">
      <div className="glass-pill rounded-3xl w-full max-w-md max-h-[88dvh] flex flex-col shadow-2xl p-6 space-y-4 animate-modal-in overflow-hidden">
        <div className="flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <Users className="w-5 h-5 text-white" />
            <h3 className="font-display text-xl font-semibold text-white">Social & Jam</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] rounded-full hover:bg-white/10 text-zinc-400 flex items-center justify-center luma-press"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Switcher */}
        <div className="grid grid-cols-2 p-1 rounded-2xl bg-white/[0.06] border border-white/[0.08] shrink-0">
          <button
            type="button"
            onClick={() => setTab('jam')}
            className={`min-h-[38px] rounded-xl text-xs font-semibold transition-colors ${
              tab === 'jam' ? 'bg-white text-[#0B0D12]' : 'text-zinc-300 hover:text-white'
            }`}
          >
            {roomCode ? `Jam · ${roomCode}` : 'Jam Room'}
          </button>
          <button
            type="button"
            onClick={() => setTab('friends')}
            className={`min-h-[38px] rounded-xl text-xs font-semibold transition-colors ${
              tab === 'friends' ? 'bg-white text-[#0B0D12]' : 'text-zinc-300 hover:text-white'
            }`}
          >
            Friends {incomingRequests.length > 0 ? `(${incomingRequests.length})` : ''}
          </button>
        </div>

        {!supabaseConfigured && (
          <div className="rounded-2xl bg-amber-500/10 border border-amber-400/20 p-3 text-xs text-amber-200 leading-relaxed shrink-0">
            Connect <span className="font-mono">VITE_SUPABASE_URL</span> &amp;{' '}
            <span className="font-mono">VITE_SUPABASE_ANON_KEY</span> for live multi-device sync &amp; friend requests.
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar space-y-4">
          {tab === 'jam' ? (
            roomCode ? (
              <div className="space-y-4">
                <div className="rounded-2xl bg-white/[0.06] border border-white/10 p-4 text-center">
                  <div className="text-xs text-zinc-400">
                    {isHost ? 'Hosting Jam Room' : 'Joined Jam Room'}
                  </div>
                  <div className="font-mono text-4xl font-semibold tracking-[0.22em] text-white mt-2 tabular-nums">
                    {roomCode}
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyInvite()}
                    className="mt-4 min-h-[40px] px-4 rounded-xl bg-white text-[#0B0D12] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-zinc-200 luma-press"
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? 'Copied invite link' : 'Copy invite link'}
                  </button>
                </div>

                {/* Collaborative Add to Shared Queue */}
                <div className="space-y-2">
                  <div className="text-xs text-zinc-400">Add song to shared queue</div>
                  <div className="relative">
                    <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={songQuery}
                      onChange={(e) => setSongQuery(e.target.value)}
                      placeholder="Search songs for the room..."
                      className="w-full min-h-[42px] pl-9 pr-9 rounded-xl bg-white/[0.06] border border-white/10 text-base text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-white/25"
                    />
                    {songLoading && (
                      <Loader2 className="w-4 h-4 animate-spin text-zinc-400 absolute right-3 top-1/2 -translate-y-1/2" />
                    )}
                  </div>
                  {songResults.length > 0 && (
                    <div className="space-y-1.5">
                      {songResults.map((track) => (
                        <div
                          key={track.id}
                          className="flex items-center gap-2.5 p-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] transition-colors"
                        >
                          <Artwork src={track.artwork} alt={track.title} className="w-9 h-9" rounded="rounded-lg" />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-medium text-white truncate">{track.title}</div>
                            <div className="text-[11px] text-zinc-400 truncate">{track.artist}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              onAddTrackToJamQueue(track);
                              setSongQuery('');
                              setSongResults([]);
                            }}
                            className="min-h-[34px] px-2.5 rounded-lg bg-white text-[#0B0D12] text-[11px] font-semibold inline-flex items-center gap-1 luma-press"
                          >
                            <ListPlus className="w-3.5 h-3.5" />
                            Add
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <div className="text-xs text-zinc-400 mb-2 tabular-nums">
                    In this room · {Math.max(1, members.length)}
                  </div>
                  <div className="space-y-1.5 max-h-32 overflow-y-auto">
                    {members.map((m) => {
                      const mAvatar = isSafeAvatarUrl(m.avatarUrl) ? m.avatarUrl : '';
                      const mAccent = m.accentColor || '';
                      const mInitial = (m.name || 'L').slice(0, 1).toUpperCase();
                      return (
                        <div
                          key={m.id}
                          className="flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl bg-white/[0.04] text-sm"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className="w-7 h-7 rounded-full p-[1.5px] flex items-center justify-center shrink-0"
                              style={{
                                border: `1.5px solid ${mAccent || 'rgba(255,255,255,0.2)'}`,
                                boxShadow: mAccent ? `0 0 8px ${mAccent}66` : undefined,
                              }}
                            >
                              <span className="w-full h-full rounded-full bg-[#12151E] flex items-center justify-center text-[10px] font-semibold text-white overflow-hidden">
                                {mAvatar ? (
                                  <img src={mAvatar} alt={m.name} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                                ) : (
                                  mInitial
                                )}
                              </span>
                            </span>
                            <span className="text-zinc-100 truncate">{m.name}</span>
                          </div>
                          <span className="text-xs text-zinc-400 shrink-0">{m.isHost ? 'Host' : 'Listening'}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onLeaveRoom}
                  className="w-full min-h-[44px] rounded-xl bg-white/10 hover:bg-rose-500/20 text-zinc-200 hover:text-rose-200 text-sm font-medium inline-flex items-center justify-center gap-2 luma-press"
                >
                  <LogOut className="w-4 h-4" />
                  Leave Jam
                </button>
              </div>
            ) : (
              <div className="space-y-5">
                <p className="text-sm text-zinc-300 leading-relaxed">
                  Listen together with a 6-digit code. Anyone in the room can queue songs and playback timestamps stay synced cleanly.
                </p>

                <button
                  type="button"
                  onClick={() => onCreateRoom(generateRoomCode())}
                  className="w-full min-h-[46px] rounded-xl bg-white text-[#0B0D12] text-sm font-medium hover:bg-zinc-200 luma-press"
                >
                  Start a Jam Room
                </button>

                <form onSubmit={handleJoin} className="pt-4 border-t border-white/10 space-y-2.5">
                  <label htmlFor="jam-code-input" className="text-xs text-zinc-400 block">
                    Or join with a 6-digit room code
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="jam-code-input"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={joinInput}
                      onChange={(e) => setJoinInput(e.target.value.replace(/\D/g, ''))}
                      placeholder="482910"
                      className="flex-1 min-h-[44px] px-4 rounded-xl bg-white/[0.06] border border-white/10 text-base text-white font-mono tracking-widest placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-white/25"
                    />
                    <button
                      type="submit"
                      disabled={joinInput.length !== 6}
                      className="min-h-[44px] px-5 rounded-xl bg-white/12 border border-white/15 text-white text-sm font-medium hover:bg-white/20 disabled:opacity-40 luma-press"
                    >
                      Join
                    </button>
                  </div>
                </form>
              </div>
            )
          ) : (
            <FriendsPanel
              currentUsername={currentUsername}
              friendRelations={friendRelations}
              friendActivity={friendActivity}
              friendAppearances={friendAppearances}
              supabaseConfigured={supabaseConfigured}
              onRefreshFriends={onRefreshFriends}
              compact
            />
          )}
        </div>
      </div>
    </div>
  );
}

