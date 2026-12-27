import { memo } from 'react';
import {
  BarChart3,
  Compass,
  EyeOff,
  Heart,
  Home,
  Library,
  ListMusic,
  Radio,
  Search,
  Settings,
  Sparkles,
  Users,
} from 'lucide-react';
import { isSafeAvatarUrl } from '../lib/social';
import type { FriendActivityItem, ProfileAppearance, ViewId } from '../types/music';
import { ChristmasLogoCap } from './ChristmasLogoCap';
import { MiniEqualizer } from './MiniEqualizer';
import { PWAInstallButton } from './PWAInstallButton';

interface SidebarProps {
  activeView: ViewId;
  onNavigate: (view: ViewId) => void;
  friends: FriendActivityItem[];
  pendingRequestCount?: number;
  privateSession: boolean;
  onTogglePrivate: () => void;
  jamRoomCode: string | null;
  jamRoomCount?: number;
  likedCount?: number;
  hasDaylist?: boolean;
  daylistTitle?: string;
  onOpenLiked?: () => void;
  onOpenDaylist?: () => void;
  onOpenJam: () => void;
  onOpenFriends?: () => void;
  userDisplayName?: string;
  userUsername?: string | null;
  userAvatarUrl?: string;
  userAccentColor?: string;
  friendAppearances?: Record<string, ProfileAppearance>;
  isSelfPlaying?: boolean;
  onOpenSelfCard?: () => void;
  onOpenFriendCard?: (username: string, displayName: string, relationId?: string) => void;
  mutedFriends?: Set<string>;
  supabaseReady: boolean;
  hasActiveTrack?: boolean;
  showBottomBanner?: boolean;
}

const DESKTOP_NAV: Array<{ id: ViewId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'discover', label: 'Discover', icon: Compass },
  { id: 'search', label: 'Search', icon: Search },
  { id: 'library', label: 'Library', icon: Library },
  { id: 'friends', label: 'Friends', icon: Users },
  { id: 'stats', label: 'Stats', icon: BarChart3 },
  { id: 'playlists', label: 'Playlists', icon: ListMusic },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const Sidebar = memo(function Sidebar({
  activeView,
  onNavigate,
  friends,
  pendingRequestCount = 0,
  privateSession,
  onTogglePrivate,
  jamRoomCode,
  jamRoomCount,
  likedCount = 0,
  hasDaylist = false,
  daylistTitle,
  onOpenLiked,
  onOpenDaylist,
  onOpenJam,
  onOpenFriends,
  friendAppearances = {},
  isSelfPlaying = false,
  onOpenFriendCard,
  mutedFriends,
  supabaseReady,
  hasActiveTrack = false,
}: SidebarProps) {
  const liveFriends = friends.filter((f) => {
    const isMuted = mutedFriends?.has(f.id.toLowerCase()) || false;
    return f.isPlaying && !isMuted;
  });
  const displayFriends = (liveFriends.length > 0 ? liveFriends : friends).slice(0, 6);
  const effectiveJamCount = typeof jamRoomCount === 'number' ? jamRoomCount : jamRoomCode ? 1 : 0;

  return (
    <>
      {/* Desktop Detached Floating macOS Frosted-Glass Sidebar */}
      <aside className="hidden md:flex flex-col w-[240px] lg:w-[248px] shrink-0 h-full pt-4 pl-4 pb-3">
        <div className="glass-panel rounded-3xl flex flex-col h-full overflow-hidden">
          <div className="px-5 pt-5 pb-3.5 flex items-center gap-3">
            <div className="relative shrink-0">
              <img
                src="/luma-logo.png"
                alt="Luma"
                className="w-9 h-9 bg-transparent object-contain"
              />
              <ChristmasLogoCap className="w-6 h-5 -top-2.5 -right-2 rotate-[16deg] absolute" />
            </div>
            <span className="font-display text-lg font-semibold tracking-tight text-white whitespace-nowrap">
              Luma
            </span>
          </div>

          <nav className="px-3 space-y-0.5 flex-1 overflow-y-auto no-scrollbar">
            {DESKTOP_NAV.map(({ id, label, icon: Icon }) => {
              const active =
                activeView === id || (id === 'discover' && (activeView === 'artist' || activeView === 'album'));
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onNavigate(id)}
                  className={`relative w-full min-h-[40px] px-3.5 rounded-xl flex items-center gap-3 text-sm font-medium border border-transparent luma-press luma-hover-lift whitespace-nowrap ${
                    active
                      ? 'bg-white/[0.14] text-white border-white/[0.12] shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]'
                      : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06]'
                  }`}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute left-1.5 top-1/2 -translate-y-1/2 w-[3px] h-5 rounded-full bg-white animate-view-in"
                    />
                  )}
                  <Icon className="w-[18px] h-[18px] shrink-0" />
                  <span className="flex-1 text-left">{label}</span>
                  {id === 'home' && hasActiveTrack && (
                    <MiniEqualizer playing={isSelfPlaying} className="mr-0.5" label="Now playing" />
                  )}
                  {id === 'friends' && pendingRequestCount > 0 && (
                    <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-white text-[#0B0D12] text-[11px] font-semibold inline-flex items-center justify-center tabular-nums">
                      {pendingRequestCount}
                    </span>
                  )}
                </button>
              );
            })}

            {/* Quick Pinned Section */}
            <div className="pt-3 mt-3 border-t border-white/[0.08] space-y-0.5">
              <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-500">
                Quick Pinned
              </div>
              <button
                type="button"
                onClick={() => (onOpenLiked ? onOpenLiked() : onNavigate('library'))}
                className="w-full min-h-[38px] px-3 rounded-xl flex items-center gap-2.5 text-xs font-medium text-zinc-300 border border-transparent hover:text-white hover:bg-white/[0.07] luma-press luma-hover-lift"
              >
                <span className="w-6 h-6 rounded-lg bg-gradient-to-br from-rose-500/80 to-fuchsia-600/80 border border-white/15 flex items-center justify-center shrink-0">
                  <Heart className="w-3.5 h-3.5 text-white fill-white" />
                </span>
                <span className="flex-1 text-left truncate">Liked Songs</span>
                <span className="text-[11px] text-zinc-400 tabular-nums">{likedCount}</span>
              </button>
              <button
                type="button"
                onClick={() => (onOpenDaylist ? onOpenDaylist() : onNavigate('home'))}
                title={daylistTitle || 'Open your personalized Daylist'}
                className="w-full min-h-[38px] px-3 rounded-xl flex items-center gap-2.5 text-xs font-medium text-zinc-300 border border-transparent hover:text-white hover:bg-white/[0.07] luma-press luma-hover-lift"
              >
                <span className="w-6 h-6 rounded-lg bg-gradient-to-br from-emerald-500/80 to-cyan-500/80 border border-white/15 flex items-center justify-center shrink-0">
                  <Sparkles className="w-3.5 h-3.5 text-white" />
                </span>
                <span className="flex-1 text-left truncate">My Daylist</span>
                {hasDaylist && (
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" aria-hidden="true" />
                )}
              </button>
            </div>

            <div className="pt-3 mt-3 border-t border-white/[0.08] px-2">
              <PWAInstallButton compact />
            </div>
          </nav>

          {/* Friends & Live Jam Rooms */}
          <div className="p-3.5 border-t border-white/[0.09] space-y-2.5 bg-white/[0.02]">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => (onOpenFriends ? onOpenFriends() : onNavigate('friends'))}
                className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-zinc-400 hover:text-white transition-colors"
              >
                <Users className="w-3.5 h-3.5" />
                <span>Friends</span>
                {liveFriends.length > 0 && (
                  <span className="ml-0.5 text-[10px] font-semibold text-emerald-300 normal-case tracking-normal tabular-nums">
                    · {liveFriends.length} live
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={onTogglePrivate}
                title={privateSession ? 'Private Session enabled' : 'Enable Private Session'}
                className={`p-1.5 rounded-lg transition-colors ${
                  privateSession ? 'bg-white/14 text-white' : 'text-zinc-500 hover:text-zinc-200'
                }`}
                aria-label="Toggle Private Session"
              >
                <EyeOff className="w-3.5 h-3.5" />
              </button>
            </div>

            {privateSession ? (
              <p className="text-[11px] text-zinc-400 leading-snug">
                Private session active — your activity is hidden.
              </p>
            ) : (
              <div className="space-y-2">
                {/* Live Friends Circular Avatar Row */}
                {displayFriends.length > 0 ? (
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 px-0.5">
                    {displayFriends.map((f) => {
                      const isMuted = mutedFriends?.has(f.id.toLowerCase()) || false;
                      const activePlay = f.isPlaying && !isMuted;
                      const fInitial = (f.name || f.id || '?').slice(0, 1).toUpperCase();
                      const fApp = friendAppearances[f.id.toLowerCase()];
                      const rawAvatar = f.avatarUrl || fApp?.avatarUrl;
                      const fAvatar = isSafeAvatarUrl(rawAvatar) ? rawAvatar : '';
                      const fAccent = f.accentColor || fApp?.accentColor || '';
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => onOpenFriendCard?.(f.id, f.name)}
                          title={
                            activePlay
                              ? `${f.name} · Listening to ${f.trackTitle}`
                              : `${f.name}${f.trackTitle ? ` · ${f.trackTitle}` : ''}`
                          }
                          aria-label={f.name}
                          className="relative shrink-0 rounded-full luma-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30"
                        >
                          <span
                            className={`w-9 h-9 rounded-full p-[2px] flex items-center justify-center transition-all ${
                              !fAccent && activePlay ? 'luma-avatar-ring-live' : !fAccent ? 'bg-white/14' : ''
                            }`}
                            style={
                              fAccent
                                ? {
                                    border: `2px solid ${fAccent}`,
                                    boxShadow: activePlay
                                      ? `0 0 12px ${fAccent}bb, 0 0 4px ${fAccent}`
                                      : `0 0 5px ${fAccent}40`,
                                  }
                                : undefined
                            }
                          >
                            <span className="w-full h-full rounded-full bg-[#12151E] flex items-center justify-center text-[11px] font-semibold text-zinc-100 overflow-hidden">
                              {fAvatar ? (
                                <img src={fAvatar} alt={f.name} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                              ) : (
                                fInitial
                              )}
                            </span>
                          </span>
                          {activePlay && (
                            <span
                              aria-hidden="true"
                              className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-[#0B0D12] border border-white/25 flex items-center justify-center gap-[1.5px]"
                            >
                              <span className="luma-eq-bar h-2" style={{ width: '1.5px', backgroundColor: fAccent || 'var(--luma-accent)', animationDelay: '0ms' }} />
                              <span className="luma-eq-bar h-2" style={{ width: '1.5px', backgroundColor: fAccent || 'var(--luma-accent)', animationDelay: '220ms' }} />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => (onOpenFriends ? onOpenFriends() : onNavigate('friends'))}
                    className="w-full py-1.5 px-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.06] flex items-center gap-2 text-left transition-colors luma-press"
                  >
                    <span className="flex -space-x-2 shrink-0" aria-hidden="true">
                      <span className="w-6 h-6 rounded-full bg-white/[0.08] border border-white/15 flex items-center justify-center text-[10px] text-zinc-400">
                        <Users className="w-3 h-3" />
                      </span>
                    </span>
                    <span className="text-[11px] text-zinc-400 truncate">
                      {supabaseReady ? 'Add friends to see live activity' : 'Live sync offline'}
                    </span>
                  </button>
                )}

                {/* Compact Jam Rooms Pill Button */}
                <button
                  type="button"
                  onClick={onOpenJam}
                  className={`w-full min-h-[36px] px-3 rounded-full border text-xs font-medium flex items-center justify-between gap-2 transition-colors luma-press ${
                    jamRoomCode
                      ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200 hover:bg-emerald-500/22'
                      : 'bg-white/[0.06] border-white/[0.11] text-zinc-200 hover:bg-white/[0.12]'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <Radio className={`w-3.5 h-3.5 shrink-0 ${jamRoomCode ? 'text-emerald-300' : 'text-zinc-400'}`} />
                    <span className="truncate">
                      Jam Rooms ({effectiveJamCount})
                    </span>
                  </span>
                  {jamRoomCode ? (
                    <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded-full bg-emerald-400/20 text-emerald-200 shrink-0">
                      {jamRoomCode}
                    </span>
                  ) : (
                    <span className="text-[10px] text-zinc-400 shrink-0">Join</span>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Mobile Fixed Bottom Translucent Navigation Dock (Home, Discover, Search, Library, Friends) */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#0d1015]/92 backdrop-blur-lg border-t border-white/[0.08] pb-[env(safe-area-inset-bottom)]"
        aria-label="Primary"
      >
        <div className="grid grid-cols-5 h-[60px] items-center px-0.5">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className={`min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-xl luma-press ${
              activeView === 'home' ? 'text-white' : 'text-zinc-400'
            }`}
          >
            <Home className="w-[19px] h-[19px]" />
            <span className="text-[10px] font-medium leading-none">Home</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('discover')}
            className={`min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-xl luma-press ${
              activeView === 'discover' || activeView === 'artist' || activeView === 'album'
                ? 'text-white'
                : 'text-zinc-400'
            }`}
          >
            <Compass className="w-[19px] h-[19px]" />
            <span className="text-[10px] font-medium leading-none">Discover</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('search')}
            className={`min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-xl luma-press ${
              activeView === 'search' ? 'text-white' : 'text-zinc-400'
            }`}
          >
            <Search className="w-[19px] h-[19px]" />
            <span className="text-[10px] font-medium leading-none">Search</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('library')}
            className={`min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-xl luma-press ${
              activeView === 'library' || activeView === 'playlists' ? 'text-white' : 'text-zinc-400'
            }`}
          >
            <Library className="w-[19px] h-[19px]" />
            <span className="text-[10px] font-medium leading-none">Library</span>
          </button>

          <button
            type="button"
            onClick={() => (onOpenFriends ? onOpenFriends() : onOpenJam())}
            className={`relative min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-xl luma-press ${
              activeView === 'friends' || jamRoomCode ? 'text-white' : 'text-zinc-400'
            }`}
          >
            <Users className="w-[19px] h-[19px]" />
            <span className="text-[10px] font-medium leading-none">Friends</span>
            {pendingRequestCount > 0 && (
              <span className="absolute top-1.5 right-3 w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-[#0d1015]" />
            )}
          </button>
        </div>
      </nav>
    </>
  );
});
