import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  Globe,
  Headphones,
  ListMusic,
  Loader2,
  Lock,
  Music2,
  Palette,
  Play,
  Radio,
  Sparkles,
  UserCog,
  UserMinus,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { extractAmbientColors, type AmbientPalette } from '../../lib/colorExtract';
import {
  ACCENT_COLOR_OPTIONS,
  DEFAULT_ACCENT_HEX,
  computeVibeMatchScore,
  fetchFriendProfileStats,
  formatRelativeTime,
  isCleanProfileTag,
  type ProfileCardStats,
} from '../../lib/social';
import type { FriendActivityItem, Playlist, ProfileAppearance, Track } from '../../types/music';
import { Artwork } from '../Artwork';
import { ArtistLinks } from '../ArtistLinks';

export interface ProfileCardTarget {
  type: 'self' | 'friend';
  username: string;
  displayName: string;
  relationId?: string;
}

export const ACCENT_SWATCHES = ACCENT_COLOR_OPTIONS;

interface ProfileIdCardModalProps {
  target: ProfileCardTarget | null;
  onClose: () => void;
  /** Current user's live state (for Own Card) */
  selfActivity: {
    trackTitle: string;
    artist: string;
    artwork?: string;
    trackId?: string;
    isPlaying: boolean;
    updatedAt: number;
  } | null;
  selfAvatarUrl?: string;
  selfAccentColor: string;
  selfPlaylists: Playlist[];
  selfTopSongs: Track[];
  selfTaste: {
    topArtists: string[];
    topGenres: string[];
    topLanguages: string[];
  };
  /** Live friend activity list + cached appearance map */
  friendActivityList: FriendActivityItem[];
  friendAppearances?: Record<string, ProfileAppearance>;
  isMuted?: boolean;
  onToggleMute?: (username: string) => void;
  onRemoveFriend?: (relationId: string, username: string) => void;
  jamRoomCode?: string | null;
  onJoinJam?: () => void;
  onEditProfile?: () => void;
  onUploadAvatar?: (file: File) => Promise<void>;
  avatarUploading?: boolean;
  onChangeAccentColor: (hex: string) => void;
  onOpenPlaylist: (playlist: Playlist, isOwn: boolean) => void;
  onPlayTrackDirect: (track: Track) => void;
  onPlayActivityTrack: (item: {
    trackId?: string;
    trackTitle: string;
    artist: string;
    artwork?: string;
  }) => Promise<void>;
  onArtistClick?: (artistName: string, artistId?: string) => void;
  resolvingPlay?: boolean;
  onToast: (message: string) => void;
}

export function ProfileIdCardModal({
  target,
  onClose,
  selfActivity,
  selfAvatarUrl,
  selfAccentColor,
  selfPlaylists,
  selfTopSongs,
  selfTaste,
  friendActivityList,
  friendAppearances = {},
  isMuted = false,
  onToggleMute,
  onRemoveFriend,
  jamRoomCode,
  onJoinJam,
  onEditProfile,
  onUploadAvatar,
  avatarUploading = false,
  onChangeAccentColor,
  onOpenPlaylist,
  onPlayTrackDirect,
  onPlayActivityTrack,
  onArtistClick,
  resolvingPlay = false,
  onToast,
}: ProfileIdCardModalProps) {
  const [palette, setPalette] = useState<AmbientPalette>(['#1f2937', '#111827', '#0b0d12']);
  const [friendStats, setFriendStats] = useState<ProfileCardStats | null>(null);
  const [loadingStats, setLoadingStats] = useState(false);
  const [copied, setCopied] = useState(false);
  const [removing, setRemoving] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const isSelf = target?.type === 'self';

  const liveActivity = useMemo(() => {
    if (!target) return null;
    if (isSelf) return selfActivity;
    const uname = target.username.trim().toLowerCase();
    const hit = friendActivityList.find((f) => f.id.toLowerCase() === uname);
    if (!hit) return null;
    return {
      trackId: hit.trackId,
      trackTitle: hit.trackTitle,
      artist: hit.artist,
      artwork: hit.artwork,
      avatarUrl: hit.avatarUrl,
      accentColor: hit.accentColor,
      isPlaying: hit.isPlaying,
      updatedAt: hit.updatedAt,
    };
  }, [target, isSelf, selfActivity, friendActivityList]);

  const friendAppearance = target && !isSelf ? friendAppearances[target.username.toLowerCase()] : undefined;

  const activeAvatarUrl = isSelf
    ? selfAvatarUrl || ''
    : friendStats?.avatarUrl ||
      friendAppearance?.avatarUrl ||
      (liveActivity && 'avatarUrl' in liveActivity ? liveActivity.avatarUrl || '' : '');

  const activeAccentHex = isSelf
    ? selfAccentColor || DEFAULT_ACCENT_HEX
    : friendStats?.accentColor ||
      friendAppearance?.accentColor ||
      (liveActivity && 'accentColor' in liveActivity ? liveActivity.accentColor || DEFAULT_ACCENT_HEX : DEFAULT_ACCENT_HEX);

  // Extract dominant color tint from current or last-played cover art
  useEffect(() => {
    if (!target) return;
    let active = true;
    const seed = liveActivity?.trackTitle || target.username;
    void extractAmbientColors(liveActivity?.artwork || '', seed).then((pal) => {
      if (active) setPalette(pal);
    });
    return () => {
      active = false;
    };
  }, [target, liveActivity?.artwork, liveActivity?.trackTitle]);

  // Fetch best-effort friend metadata (public playlists, top songs, photo, accent) on open
  useEffect(() => {
    if (!target || isSelf) {
      setFriendStats(null);
      setLoadingStats(false);
      return;
    }
    let active = true;
    setLoadingStats(true);
    void fetchFriendProfileStats(target.username).then((stats) => {
      if (!active) return;
      setFriendStats(stats);
      setLoadingStats(false);
    });
    return () => {
      active = false;
    };
  }, [target, isSelf]);

  // Close on Escape key
  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [target, onClose]);

  const vibeMatch = useMemo(() => {
    if (!target || isSelf) return null;
    return computeVibeMatchScore(
      {
        topGenres: selfTaste.topGenres.filter(isCleanProfileTag),
        topLanguages: selfTaste.topLanguages,
        topArtists: selfTaste.topArtists.filter(isCleanProfileTag),
      },
      {
        topGenres: (friendStats?.topGenres || []).filter(isCleanProfileTag),
        topLanguages: friendStats?.topLanguages || [],
        topArtists: (friendStats?.topArtists || []).filter(isCleanProfileTag),
        currentArtist: liveActivity?.artist,
        seed: target.username,
      }
    );
  }, [target, isSelf, selfTaste, friendStats, liveActivity?.artist]);

  if (!target) return null;

  const displayName =
    (isSelf ? target.displayName : friendStats?.displayName || friendAppearance?.displayName || target.displayName) ||
    `@${target.username}`;
  const initials = (displayName.replace(/^@/, '') || target.username || 'L')
    .slice(0, 1)
    .toUpperCase();

  // Strictly clean pills (never show stray generic "Artist" / "Music" tags)
  const topPills = (
    isSelf
      ? [...selfTaste.topArtists.slice(0, 3), ...selfTaste.topGenres.slice(0, 2)]
      : friendStats?.topArtists?.length
        ? [...friendStats.topArtists.slice(0, 3), ...(friendStats.topGenres || []).slice(0, 1)]
        : vibeMatch?.sharedHighlights || []
  )
    .filter((tag) => isCleanProfileTag(tag))
    .slice(0, 4);

  const visiblePlaylists: Playlist[] = isSelf
    ? selfPlaylists
    : (friendStats?.publicPlaylists || []).filter((p) => p.isPublic === true);

  const topSongsList: Track[] = isSelf
    ? selfTopSongs.slice(0, 5)
    : (friendStats?.topSongs || []).slice(0, 5);

  const handleCopyId = async (withLink = false) => {
    const text = withLink
      ? `${window.location.origin}/?u=${encodeURIComponent(target.username)}`
      : `@${target.username}`;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
      } catch {
        // ignore
      }
      document.body.removeChild(ta);
    }
    setCopied(true);
    onToast(withLink ? `Copied profile link for @${target.username}` : `Copied @${target.username}`);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleAvatarFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onUploadAvatar) return;
    void onUploadAvatar(file);
  };

  const handleRemove = () => {
    if (!target.relationId || !onRemoveFriend || removing) return;
    setRemoving(true);
    onRemoveFriend(target.relationId, target.username);
    setRemoving(false);
    onClose();
  };

  const isLivePlaying = Boolean(liveActivity?.isPlaying && liveActivity?.trackTitle);

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-black/70 backdrop-blur-md animate-view-in"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${displayName} profile card`}
    >
      <div
        className="relative w-full max-w-[410px] max-h-[90dvh] overflow-y-auto no-scrollbar rounded-[28px] border border-white/15 shadow-[0_28px_80px_rgba(0,0,0,0.7)] animate-modal-in"
        style={{
          background: `radial-gradient(circle at 18% 12%, ${activeAccentHex}38 0%, transparent 46%), linear-gradient(160deg, ${palette[0]}E8 0%, ${palette[1]}E0 48%, #0B0D12F7 100%)`,
          backdropFilter: 'blur(26px) saturate(145%)',
          WebkitBackdropFilter: 'blur(26px) saturate(145%)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close profile card"
          className="absolute top-3.5 right-3.5 z-20 min-w-[44px] min-h-[44px] rounded-full bg-black/35 hover:bg-white/15 text-zinc-200 flex items-center justify-center transition-colors luma-press"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="relative p-5 sm:p-6 space-y-4">
          {/* Identity Header */}
          <div className="flex items-center gap-4 pr-10">
            <div className="relative shrink-0">
              {isSelf && onUploadAvatar ? (
                <>
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={handleAvatarFileChange}
                  />
                  <button
                    type="button"
                    disabled={avatarUploading}
                    onClick={() => avatarInputRef.current?.click()}
                    title="Click to upload profile photo"
                    aria-label="Upload custom profile photo"
                    className="group relative w-[72px] h-[72px] rounded-full p-[3px] transition-all luma-press focus-visible:outline-none"
                    style={{
                      border: `2.5px solid ${activeAccentHex}`,
                      boxShadow: isLivePlaying
                        ? `0 0 0 3px ${activeAccentHex}33, 0 0 22px ${activeAccentHex}90`
                        : `0 0 14px ${activeAccentHex}66`,
                    }}
                  >
                    <div className="w-full h-full rounded-full bg-[#12151E] flex items-center justify-center text-xl font-display font-semibold text-white overflow-hidden">
                      {activeAvatarUrl ? (
                        <img
                          src={activeAvatarUrl}
                          alt={displayName}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        initials
                      )}
                    </div>
                    <span className="absolute inset-0 rounded-full bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                      {avatarUploading ? (
                        <Loader2 className="w-5 h-5 text-white animate-spin" />
                      ) : (
                        <Camera className="w-5 h-5 text-white" />
                      )}
                    </span>
                    <span
                      className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-[#0B0D12] border flex items-center justify-center"
                      style={{ borderColor: activeAccentHex }}
                    >
                      {avatarUploading ? (
                        <Loader2 className="w-3 h-3 text-white animate-spin" />
                      ) : (
                        <Camera className="w-3 h-3 text-zinc-100" />
                      )}
                    </span>
                  </button>
                </>
              ) : (
                <div className="relative">
                  <div
                    className="w-[72px] h-[72px] rounded-full p-[3px] transition-all"
                    style={{
                      border: `2.5px solid ${activeAccentHex}`,
                      boxShadow: isLivePlaying
                        ? `0 0 0 3px ${activeAccentHex}33, 0 0 22px ${activeAccentHex}90`
                        : `0 0 14px ${activeAccentHex}55`,
                    }}
                  >
                    <div className="w-full h-full rounded-full bg-[#12151E] flex items-center justify-center text-xl font-display font-semibold text-white overflow-hidden">
                      {activeAvatarUrl ? (
                        <img
                          src={activeAvatarUrl}
                          alt={displayName}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        initials
                      )}
                    </div>
                  </div>
                  {isLivePlaying && (
                    <span
                      aria-label="Listening live"
                      className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-[#0B0D12] border border-white/20 flex items-center justify-center gap-[2px]"
                    >
                      <span className="luma-eq-bar h-2.5" style={{ backgroundColor: activeAccentHex, animationDelay: '0ms' }} />
                      <span className="luma-eq-bar h-2.5" style={{ backgroundColor: activeAccentHex, animationDelay: '180ms' }} />
                      <span className="luma-eq-bar h-2.5" style={{ backgroundColor: activeAccentHex, animationDelay: '360ms' }} />
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-display text-xl font-semibold text-white truncate">
                  {displayName}
                </h2>
                {!isSelf && vibeMatch && (
                  <span
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-semibold text-white tabular-nums shrink-0"
                    style={{
                      backgroundColor: `${activeAccentHex}24`,
                      borderColor: `${activeAccentHex}55`,
                    }}
                  >
                    <Sparkles className="w-3 h-3" />
                    {vibeMatch.score}% Vibe Match
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 mt-1">
                <span className="text-xs font-mono text-zinc-300 truncate">
                  @{target.username}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyId(false)}
                  aria-label="Copy username ID"
                  className="min-h-[30px] px-2 rounded-lg bg-white/[0.08] hover:bg-white/[0.16] text-[11px] font-medium text-zinc-200 inline-flex items-center gap-1 transition-colors luma-press shrink-0"
                >
                  {copied ? <Check className="w-3 h-3 text-emerald-300" /> : <Copy className="w-3 h-3" />}
                  {copied ? 'Copied' : 'Copy @ID'}
                </button>
              </div>
            </div>
          </div>

          {/* Live Now Playing / Last Played (Click to Play) */}
          <div className="rounded-2xl bg-black/30 border border-white/12 p-3 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-medium">
              <span
                className="inline-flex items-center gap-1.5"
                style={{ color: isLivePlaying ? activeAccentHex : '#a1a1aa' }}
              >
                {isLivePlaying ? (
                  <>
                    <span
                      className="w-1.5 h-1.5 rounded-full animate-pulse"
                      style={{ backgroundColor: activeAccentHex }}
                    />
                    Now Playing
                  </>
                ) : liveActivity?.trackTitle ? (
                  <>
                    <Headphones className="w-3.5 h-3.5" />
                    Last played {formatRelativeTime(liveActivity.updatedAt)}
                  </>
                ) : (
                  <>
                    <Headphones className="w-3.5 h-3.5" />
                    Quiet right now
                  </>
                )}
              </span>
              {!isSelf && isMuted && (
                <span className="text-[10px] uppercase tracking-wider text-zinc-400">Muted</span>
              )}
            </div>

            {liveActivity?.trackTitle ? (
              <div
                role="button"
                tabIndex={resolvingPlay ? -1 : 0}
                aria-disabled={resolvingPlay}
                onClick={() => {
                  if (!resolvingPlay) void onPlayActivityTrack(liveActivity);
                }}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && !resolvingPlay) {
                    e.preventDefault();
                    void onPlayActivityTrack(liveActivity);
                  }
                }}
                className={`w-full min-h-[56px] flex items-center gap-3 p-1.5 -m-1 rounded-xl hover:bg-white/[0.08] active:bg-white/[0.12] text-left transition-colors luma-press cursor-pointer ${
                  resolvingPlay ? 'opacity-60 pointer-events-none' : ''
                }`}
              >
                <Artwork
                  src={liveActivity.artwork || ''}
                  alt={liveActivity.trackTitle}
                  className="w-11 h-11 shrink-0 border border-white/10"
                  rounded="rounded-lg"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-white truncate">
                    {liveActivity.trackTitle}
                  </div>
                  <div className="text-xs text-zinc-300 truncate">
                    {liveActivity.artist ? (
                      <ArtistLinks
                        artists={liveActivity.artist}
                        onArtistClick={onArtistClick}
                        linkClassName="hover:text-white hover:underline cursor-pointer transition-colors"
                      />
                    ) : (
                      'Unknown artist'
                    )}
                  </div>
                </div>
                <span className="min-w-[44px] min-h-[44px] rounded-full bg-white text-[#0B0D12] flex items-center justify-center shrink-0 shadow-lg">
                  {resolvingPlay ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  )}
                </span>
              </div>
            ) : (
              <div className="py-1 text-xs text-zinc-400">
                {isSelf
                  ? 'Play a track to light up your glowing ring.'
                  : `No recent track shared by @${target.username} yet.`}
              </div>
            )}
          </div>

          {/* Clean Top Artists / Vibe Pills (no stray "Artist" placeholder) */}
          {topPills.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {topPills.map((pill) => (
                <span
                  key={pill}
                  className="px-2.5 py-1 rounded-full bg-white/[0.08] border border-white/10 text-[11px] font-medium text-zinc-200 truncate max-w-[160px]"
                >
                  {pill}
                </span>
              ))}
            </div>
          )}

          {/* Embedded Public Playlists Section */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
                <ListMusic className="w-3.5 h-3.5" />
                {isSelf ? 'Your Playlists' : 'Public Playlists'}
              </h3>
              <span className="text-[11px] text-zinc-400 tabular-nums">{visiblePlaylists.length}</span>
            </div>

            {loadingStats && !isSelf ? (
              <div className="text-xs text-zinc-400 py-2">Loading playlists...</div>
            ) : visiblePlaylists.length === 0 ? (
              <div className="rounded-xl bg-black/20 border border-white/[0.07] px-3.5 py-3 text-xs text-zinc-400">
                {isSelf
                  ? 'No playlists yet. Create one in Playlists to showcase it here.'
                  : 'No public playlists shared yet.'}
              </div>
            ) : (
              <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1 -mx-1 px-1">
                {visiblePlaylists.slice(0, 6).map((pl) => {
                  const isPub = pl.isPublic === true;
                  return (
                    <button
                      key={`card_pl_${pl.id}`}
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenPlaylist(pl, isSelf);
                      }}
                      className="group shrink-0 w-[124px] rounded-xl bg-black/30 hover:bg-white/[0.1] border border-white/[0.09] p-2 text-left transition-colors luma-press"
                    >
                      <div className="relative mb-2">
                        <Artwork
                          src={pl.artwork || pl.tracks[0]?.artwork || ''}
                          alt={pl.name}
                          className="w-full aspect-square"
                          rounded="rounded-lg"
                        />
                        {isSelf && (
                          <span
                            title={isPub ? 'Public playlist' : 'Private playlist'}
                            className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-black/70 border border-white/15 flex items-center justify-center"
                          >
                            {isPub ? (
                              <Globe className="w-2.5 h-2.5 text-emerald-300" />
                            ) : (
                              <Lock className="w-2.5 h-2.5 text-zinc-300" />
                            )}
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-medium text-white truncate">{pl.name}</div>
                      <div className="text-[10px] text-zinc-400 tabular-nums truncate">
                        {pl.tracks.length} {pl.tracks.length === 1 ? 'track' : 'tracks'}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Embedded Top Songs Section */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
              <Music2 className="w-3.5 h-3.5" />
              Top Songs
            </h3>

            {loadingStats && !isSelf ? (
              <div className="text-xs text-zinc-400 py-2">Loading top songs...</div>
            ) : topSongsList.length === 0 ? (
              <div className="rounded-xl bg-black/20 border border-white/[0.07] px-3.5 py-3 text-xs text-zinc-400">
                {isSelf
                  ? 'Play and like songs to fill your Top Songs embed.'
                  : 'No top songs available yet.'}
              </div>
            ) : (
              <div className="space-y-1">
                {topSongsList.map((tr) => (
                  <div
                    key={`card_song_${tr.id}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      onPlayTrackDirect(tr);
                      onToast(`Playing ${tr.title}`);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onPlayTrackDirect(tr);
                        onToast(`Playing ${tr.title}`);
                      }
                    }}
                    className="w-full min-h-[48px] flex items-center gap-2.5 p-1.5 rounded-xl bg-black/25 hover:bg-white/[0.1] border border-white/[0.06] text-left transition-colors luma-press cursor-pointer"
                  >
                    <Artwork
                      src={tr.artwork}
                      alt={tr.title}
                      className="w-9 h-9 shrink-0"
                      rounded="rounded-lg"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-white truncate">{tr.title}</div>
                      <div className="text-[11px] text-zinc-400 truncate">
                        <ArtistLinks
                          artists={tr.artist}
                          primaryArtistId={tr.artistId}
                          onArtistClick={onArtistClick}
                          linkClassName="hover:text-zinc-100 hover:underline cursor-pointer transition-colors"
                        />
                      </div>
                    </div>
                    <Play className="w-3.5 h-3.5 text-zinc-300 shrink-0 mr-1" />
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Actions */}
          {isSelf ? (
            <div className="space-y-3 pt-1 border-t border-white/10">
              <div className="flex items-center justify-between gap-2 px-0.5 pt-2">
                <span className="inline-flex items-center gap-1.5 text-xs text-zinc-200 font-medium">
                  <Palette className="w-3.5 h-3.5" />
                  Accent Ring
                </span>
                <div className="flex items-center gap-2">
                  {ACCENT_SWATCHES.map((sw) => {
                    const active = activeAccentHex.toLowerCase() === sw.hex.toLowerCase();
                    return (
                      <button
                        key={sw.id}
                        type="button"
                        onClick={() => onChangeAccentColor(sw.hex)}
                        aria-label={`Use ${sw.label} accent`}
                        aria-pressed={active}
                        className={`w-7 h-7 rounded-full transition-all luma-press ${
                          active ? 'scale-110 opacity-100' : 'opacity-70 hover:opacity-100'
                        }`}
                        style={{
                          backgroundColor: sw.hex,
                          border: active ? '2px solid #ffffff' : '2px solid transparent',
                          boxShadow: active ? `0 0 12px ${sw.hex}` : 'none',
                        }}
                      />
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onEditProfile?.();
                  }}
                  className="min-h-[44px] px-4 rounded-xl bg-white text-[#0B0D12] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-zinc-200 luma-press"
                >
                  <UserCog className="w-4 h-4" />
                  Edit Profile
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyId(true)}
                  className="min-h-[44px] px-4 rounded-xl bg-white/[0.1] border border-white/15 text-sm font-medium text-white inline-flex items-center justify-center gap-2 hover:bg-white/[0.16] luma-press"
                >
                  <Copy className="w-4 h-4" />
                  Copy Link
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2 pt-1 border-t border-white/10">
              {jamRoomCode && onJoinJam && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onJoinJam();
                  }}
                  className="flex-1 min-h-[44px] px-4 rounded-xl bg-white text-[#0B0D12] text-sm font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-zinc-200 luma-press"
                >
                  <Radio className="w-4 h-4" />
                  Join Jam
                </button>
              )}
              {onToggleMute && (
                <button
                  type="button"
                  onClick={() => onToggleMute(target.username)}
                  className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-white/[0.1] border border-white/15 text-xs font-medium text-zinc-100 inline-flex items-center justify-center gap-1.5 hover:bg-white/[0.16] luma-press"
                >
                  {isMuted ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                  {isMuted ? 'Unmute' : 'Mute Activity'}
                </button>
              )}
              {target.relationId && onRemoveFriend && (
                <button
                  type="button"
                  disabled={removing}
                  onClick={handleRemove}
                  className="min-h-[44px] px-3.5 rounded-xl bg-rose-500/15 border border-rose-400/25 text-xs font-medium text-rose-200 inline-flex items-center justify-center gap-1.5 hover:bg-rose-500/25 disabled:opacity-50 luma-press"
                >
                  <UserMinus className="w-4 h-4" />
                  Remove
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
