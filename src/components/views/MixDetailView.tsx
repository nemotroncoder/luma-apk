import { useState } from 'react';
import {
  ArrowLeft,
  BookmarkPlus,
  ChevronRight,
  Copy,
  ListPlus,
  Loader2,
  MoreHorizontal,
  Play,
  Radio,
  RefreshCw,
  Repeat,
  Repeat1,
  Shuffle,
} from 'lucide-react';
import { DAYLIST_BACKDROP, getSizedArtworkUrl } from '../../lib/constants';
import { AUTO_PLAYLIST_CACHE_TTL_MS } from '../../lib/moodPlaylists';
import type { LoopMode, MixDetail, Playlist, Track } from '../../types/music';
import { Artwork } from '../Artwork';
import { TracklistTableHeader, TrackRow } from '../TrackRow';

interface MixDetailViewProps {
  mix: MixDetail | null;
  loading?: boolean;
  isShuffle: boolean;
  loopMode: LoopMode;
  generatedAt?: number;
  isRefreshing?: boolean;
  onRefresh?: () => void;
  parentLabel?: string;
  onNavigateHome?: () => void;
  onNavigateParent?: () => void;
  onBack: () => void;
  onPlayQueue: (tracks: Track[], startIndex?: number) => void;
  onShuffleQueue: (tracks: Track[]) => void;
  onCycleLoop: () => void;
  onSaveAsPlaylist: (name: string, tracks: Track[]) => void;
  currentTrack: Track | null;
  isPlaying: boolean;
  resolvingTrackId?: string | null;
  likedIds: Set<string>;
  offlineIds: Set<string>;
  playlists: Playlist[];
  onToggleLike: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onStartRadio: (track: Track) => void;
  onArtistClick: (artistName: string, artistId?: string) => void;
  onSaveOffline: (track: Track) => void;
  onAddToPlaylist: (playlistId: string, track: Track) => void;
}

function formatTotalDuration(tracks: Track[]): string {
  const totalSec = tracks.reduce((sum, t) => sum + (Number.isFinite(t.duration) && t.duration > 0 ? t.duration : 0), 0);
  if (totalSec <= 0) return '';
  const totalMin = Math.round(totalSec / 60);
  if (totalMin < 60) return `${totalMin} min`;
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return mins > 0 ? `${hrs} hr ${mins} min` : `${hrs} hr`;
}

function extractGenreTags(tracks: Track[]): string[] {
  const counts = new Map<string, number>();
  for (const t of tracks) {
    const g = (t.genre || '').trim();
    if (!g || g.toLowerCase() === 'music' || g.toLowerCase() === 'youtube') continue;
    counts.set(g, (counts.get(g) || 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([label]) => label);
}

export function MixDetailView({
  mix,
  loading = false,
  isShuffle,
  loopMode,
  generatedAt,
  isRefreshing = false,
  onRefresh,
  parentLabel = 'Discover',
  onNavigateHome,
  onNavigateParent,
  onBack,
  onPlayQueue,
  onShuffleQueue,
  onCycleLoop,
  onSaveAsPlaylist,
  currentTrack,
  isPlaying,
  resolvingTrackId,
  likedIds,
  offlineIds,
  playlists,
  onToggleLike,
  onAddToQueue,
  onStartRadio,
  onArtistClick,
  onSaveOffline,
  onAddToPlaylist,
}: MixDetailViewProps) {
  const [heroMenuOpen, setHeroMenuOpen] = useState(false);

  if (loading) {
    return (
      <div className="py-20 flex flex-col items-center justify-center gap-3 text-zinc-400">
        <Loader2 className="w-6 h-6 animate-spin" />
        <span className="text-sm">Loading mix tracklist...</span>
      </div>
    );
  }

  if (!mix) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm text-zinc-300 hover:text-white min-h-[44px]"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>
        <p className="text-sm text-zinc-400">Mix details are unavailable right now.</p>
      </div>
    );
  }

  const coverArt = mix.artwork || mix.tracks[0]?.artwork || DAYLIST_BACKDROP;
  const durationLabel = formatTotalDuration(mix.tracks);
  const genreTags = extractGenreTags(mix.tracks);
  const loopLabel =
    loopMode === 'one' ? 'Repeat 1' : loopMode === 'playlist' ? 'Loop Mix' : 'Loop';
  const isLoopActive = loopMode !== 'off';
  const effectiveGeneratedAt = generatedAt ?? mix.generatedAt;
  const remainingLockMs =
    typeof effectiveGeneratedAt === 'number'
      ? Math.max(0, AUTO_PLAYLIST_CACHE_TTL_MS - (Date.now() - effectiveGeneratedAt))
      : 0;
  const remainingLockMin = remainingLockMs > 0 ? Math.max(1, Math.ceil(remainingLockMs / 60000)) : 0;
  const refreshHint =
    remainingLockMin > 0
      ? `Refreshes in ${remainingLockMin}m`
      : mix.source === 'daylist' || mix.source === 'daily_mix' || mix.source === 'mood' || mix.source === 'discover'
        ? 'Curated for you'
        : mix.source === 'trending'
          ? 'Updated daily'
          : '';

  return (
    <div className="relative space-y-6 pb-[calc(env(safe-area-inset-bottom)+2.5rem)]">
      {/* Single GPU-composited Ambient Blurred Cover-Art Backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-x-4 sm:-inset-x-8 -top-20 h-[440px] overflow-hidden -z-10"
      >
        <img
          src={getSizedArtworkUrl(coverArt, 150)}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover blur-2xl opacity-40 scale-115 pointer-events-none [transform:translateZ(0)] will-change-transform"
        />
        {mix.gradient && (
          <div
            className="absolute inset-0 opacity-45"
            style={{
              background: `radial-gradient(ellipse at 25% 20%, ${mix.gradient[0]}cc 0%, ${mix.gradient[1]}66 45%, transparent 78%)`,
            }}
          />
        )}
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse at 30% 10%, rgba(11,13,18,0.18) 0%, rgba(11,13,18,0.72) 58%, rgba(11,13,18,1) 100%)',
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#0B0D12]/35 via-[#0B0D12]/45 to-[#0B0D12]" />
      </div>

      {/* Hero Section */}
      <div className="relative overflow-hidden rounded-3xl border border-white/12 bg-[#0B0D12]/55 min-h-[250px] flex flex-col justify-between p-5 sm:p-8 shadow-[0_24px_70px_rgba(0,0,0,0.45)]">
        {mix.gradient ? (
          <div
            className="absolute inset-0 opacity-55 pointer-events-none"
            style={{
              background: `linear-gradient(125deg, ${mix.gradient[0]}cc 0%, ${mix.gradient[1]}88 55%, ${mix.gradient[2]}cc 100%)`,
            }}
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-t from-[#0B0D12]/88 via-[#0B0D12]/40 to-[#0B0D12]/25 pointer-events-none" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#0B0D12]/90 via-[#0B0D12]/32 to-transparent pointer-events-none" />

        <div className="relative z-10 space-y-2">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[44px] px-3.5 rounded-full bg-black/45 hover:bg-black/65 border border-white/10 text-sm text-white inline-flex items-center gap-1.5 transition-colors luma-press"
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </button>

          {/* Subtle Breadcrumbs */}
          <nav
            aria-label="Breadcrumb"
            className="flex items-center gap-1.5 text-xs text-zinc-300/75 min-w-0 overflow-hidden px-1"
          >
            <button
              type="button"
              onClick={onNavigateHome || onBack}
              className="hover:text-white transition-colors shrink-0"
            >
              Home
            </button>
            <ChevronRight className="w-3 h-3 text-zinc-500 shrink-0" aria-hidden="true" />
            <button
              type="button"
              onClick={onNavigateParent || onBack}
              className="hover:text-white transition-colors shrink-0"
            >
              {parentLabel}
            </button>
            <ChevronRight className="w-3 h-3 text-zinc-500 shrink-0" aria-hidden="true" />
            <span className="text-zinc-100/90 font-medium truncate">{mix.title}</span>
          </nav>
        </div>

        <div className="relative z-10 flex flex-col sm:flex-row sm:items-end gap-5 mt-5">
          <Artwork
            src={coverArt}
            alt={mix.title}
            className="w-32 h-32 sm:w-40 sm:h-40 border border-white/18 shadow-2xl shrink-0"
            rounded="rounded-2xl"
          />
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-zinc-200/85 mb-1.5 tabular-nums">
              <span>{mix.badge || 'Mix'}</span>
              <span aria-hidden="true" className="text-zinc-400/70">·</span>
              <span>{mix.tracks.length} {mix.tracks.length === 1 ? 'track' : 'tracks'}</span>
              {durationLabel && (
                <>
                  <span aria-hidden="true" className="text-zinc-400/70">·</span>
                  <span>{durationLabel}</span>
                </>
              )}
              {refreshHint && (
                <>
                  <span aria-hidden="true" className="text-zinc-400/70">·</span>
                  <span className="text-emerald-200/90">{refreshHint}</span>
                </>
              )}
            </div>
            <h1 className="font-display text-2xl sm:text-4xl lg:text-5xl font-semibold text-white tracking-tight">
              {mix.title}
            </h1>
            {mix.subtitle && (
              <p className="text-xs sm:text-sm text-zinc-200/80 mt-1.5 line-clamp-2 max-w-2xl">
                {mix.subtitle}
              </p>
            )}
            {genreTags.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 mt-2.5 text-[11px] text-zinc-200/80">
                {genreTags.map((tag) => (
                  <span
                    key={tag}
                    className="px-2.5 py-0.5 rounded-full bg-white/[0.1] border border-white/[0.12] capitalize"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 mt-4">
              <button
                type="button"
                disabled={mix.tracks.length === 0}
                onClick={() => onPlayQueue(mix.tracks, 0)}
                className="min-h-[44px] px-5 rounded-full bg-white text-[#0B0D12] text-sm font-semibold inline-flex items-center gap-2 hover:bg-zinc-200 disabled:opacity-50 luma-press whitespace-nowrap shadow-lg"
              >
                <Play className="w-4 h-4 fill-current" />
                Play
              </button>

              <button
                type="button"
                disabled={mix.tracks.length === 0}
                onClick={() => onShuffleQueue(mix.tracks)}
                aria-pressed={isShuffle}
                className={`min-h-[44px] px-4 rounded-full border text-sm font-medium inline-flex items-center gap-2 transition-colors disabled:opacity-50 luma-press whitespace-nowrap ${
                  isShuffle
                    ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                    : 'bg-white/10 border-white/15 text-white hover:bg-white/20'
                }`}
              >
                <Shuffle className="w-4 h-4" />
                Shuffle
              </button>

              <button
                type="button"
                onClick={onCycleLoop}
                aria-pressed={isLoopActive}
                title={`Loop mode: ${loopLabel}`}
                className={`min-h-[44px] px-4 rounded-full border text-sm font-medium inline-flex items-center gap-2 transition-colors luma-press whitespace-nowrap ${
                  isLoopActive
                    ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                    : 'bg-white/10 border-white/15 text-white hover:bg-white/20'
                }`}
              >
                {loopMode === 'one' ? (
                  <Repeat1 className="w-4 h-4" />
                ) : (
                  <Repeat className="w-4 h-4" />
                )}
                {loopLabel}
              </button>

              {onRefresh && (
                <button
                  type="button"
                  disabled={isRefreshing}
                  onClick={onRefresh}
                  title="Generate a fresh mix now"
                  aria-label="Refresh playlist"
                  className="min-h-[44px] px-4 rounded-full bg-white/10 border border-white/15 text-white text-sm font-medium inline-flex items-center justify-center gap-2 hover:bg-white/20 disabled:opacity-60 transition-colors luma-press whitespace-nowrap"
                >
                  <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
                  <span>{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
                </button>
              )}

              <button
                type="button"
                disabled={mix.tracks.length === 0}
                onClick={() => onSaveAsPlaylist(mix.title, mix.tracks)}
                className="min-h-[44px] px-4 rounded-full bg-white/[0.08] border border-white/12 text-zinc-100 text-sm font-medium inline-flex items-center gap-2 hover:bg-white/16 disabled:opacity-50 luma-press whitespace-nowrap"
              >
                <BookmarkPlus className="w-4 h-4" />
                Save as Playlist
              </button>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setHeroMenuOpen((v) => !v)}
                  aria-label="More options"
                  className="min-w-[44px] min-h-[44px] rounded-full bg-white/[0.08] border border-white/12 text-zinc-100 inline-flex items-center justify-center hover:bg-white/16 luma-press"
                >
                  <MoreHorizontal className="w-4 h-4" />
                </button>
                {heroMenuOpen && (
                  <>
                    <div className="fixed inset-0 z-[9998]" onClick={() => setHeroMenuOpen(false)} />
                    <div className="absolute right-0 sm:left-0 sm:right-auto top-12 z-[9999] w-52 rounded-2xl p-1.5 bg-[#121318]/95 backdrop-blur-xl border border-white/10 shadow-2xl">
                      <button
                        type="button"
                        disabled={mix.tracks.length === 0}
                        onClick={() => {
                          mix.tracks.forEach((tr) => onAddToQueue(tr));
                          setHeroMenuOpen(false);
                        }}
                        className="w-full min-h-[44px] flex items-center gap-2.5 px-3 py-2 text-sm text-zinc-200 hover:bg-white/10 rounded-xl text-left disabled:opacity-45"
                      >
                        <ListPlus className="w-4 h-4 text-zinc-400" />
                        Add all to Queue
                      </button>
                      <button
                        type="button"
                        disabled={mix.tracks.length === 0}
                        onClick={() => {
                          if (mix.tracks[0]) onStartRadio(mix.tracks[0]);
                          setHeroMenuOpen(false);
                        }}
                        className="w-full min-h-[44px] flex items-center gap-2.5 px-3 py-2 text-sm text-zinc-200 hover:bg-white/10 rounded-xl text-left disabled:opacity-45"
                      >
                        <Radio className="w-4 h-4 text-zinc-400" />
                        Start Radio
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(mix.title).catch(() => {});
                          setHeroMenuOpen(false);
                        }}
                        className="w-full min-h-[44px] flex items-center gap-2.5 px-3 py-2 text-sm text-zinc-200 hover:bg-white/10 rounded-xl text-left"
                      >
                        <Copy className="w-4 h-4 text-zinc-400" />
                        Copy title
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Full Numbered Tracklist */}
      {mix.tracks.length === 0 ? (
        <div className="glass-subtle rounded-2xl p-8 text-center text-sm text-zinc-400">
          {mix.source === 'mood'
            ? 'Building tracks tailored to your mood...'
            : 'No tracks found in this mix yet.'}
        </div>
      ) : (
        <section>
          <TracklistTableHeader />
          <div className="space-y-0.5">
            {mix.tracks.map((track, idx) => (
              <TrackRow
                key={`${track.id}_${idx}`}
                track={track}
                index={idx}
                showRank={mix.source === 'trending'}
                showAlbumColumn
                isCurrent={currentTrack?.id === track.id}
                isPlaying={isPlaying}
                isResolving={resolvingTrackId === track.id}
                isLiked={likedIds.has(track.id)}
                isOfflineSaved={offlineIds.has(track.id)}
                playlists={playlists}
                onPlay={() => onPlayQueue(mix.tracks, idx)}
                onToggleLike={onToggleLike}
                onAddToQueue={onAddToQueue}
                onStartRadio={onStartRadio}
                onArtistClick={onArtistClick}
                onSaveOffline={onSaveOffline}
                onAddToPlaylist={onAddToPlaylist}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
