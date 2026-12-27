import { useEffect, useState } from 'react';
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
  Repeat,
  Repeat1,
  Shuffle,
  User,
} from 'lucide-react';
import { getSizedArtworkUrl } from '../../lib/constants';
import type { AlbumSummary, ArtistDetail, LoopMode, Playlist, Track } from '../../types/music';
import { Artwork } from '../Artwork';
import { ArtistLinks } from '../ArtistLinks';
import { TracklistTableHeader, TrackRow } from '../TrackRow';

interface ArtistViewProps {
  artist: ArtistDetail | null;
  loading: boolean;
  onBack: () => void;
  onOpenAlbum: (album: AlbumSummary) => void;
  onPlayQueue: (tracks: Track[], startIndex?: number) => void;
  onShuffleQueue: (tracks: Track[]) => void;
  currentTrack: Track | null;
  isPlaying: boolean;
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

const INITIAL_ARTIST_TRACKS = 15;
const ARTIST_TRACKS_STEP = 20;

export function ArtistView({
  artist,
  loading,
  onBack,
  onOpenAlbum,
  onPlayQueue,
  onShuffleQueue,
  currentTrack,
  isPlaying,
  likedIds,
  offlineIds,
  playlists,
  onToggleLike,
  onAddToQueue,
  onStartRadio,
  onArtistClick,
  onSaveOffline,
  onAddToPlaylist,
}: ArtistViewProps) {
  const [visibleCount, setVisibleCount] = useState(INITIAL_ARTIST_TRACKS);

  useEffect(() => {
    setVisibleCount(INITIAL_ARTIST_TRACKS);
  }, [artist?.id]);

  if (loading) {
    return (
      <div className="py-20 flex flex-col items-center justify-center gap-3 text-zinc-400">
        <Loader2 className="w-6 h-6 animate-spin" />
        <span className="text-sm">Loading complete artist catalog...</span>
      </div>
    );
  }

  if (!artist) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm text-zinc-300 hover:text-white min-h-[40px]"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>
        <p className="text-sm text-zinc-400">Artist details unavailable right now.</p>
      </div>
    );
  }

  const totalTracks = artist.topTracks.length;
  const visibleTracks = artist.topTracks.slice(0, visibleCount);
  const remainingTracks = Math.max(0, totalTracks - visibleTracks.length);
  const appearsOn = artist.appearsOn || [];

  return (
    <div className="space-y-8 pb-10">
      {/* GPU-composited Blurred Header Banner */}
      <div className="relative overflow-hidden rounded-3xl border border-white/10 min-h-[260px] flex flex-col justify-between p-6 sm:p-8 bg-[#0B0D12]/55">
        <img
          src={getSizedArtworkUrl(artist.artwork, 150)}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover blur-2xl opacity-45 scale-115 pointer-events-none [transform:translateZ(0)] will-change-transform"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0B0D12]/90 via-[#0B0D12]/45 to-[#0B0D12]/30 pointer-events-none" />

        <div className="relative z-10">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[40px] px-3 rounded-full bg-black/45 hover:bg-black/65 border border-white/10 text-sm text-white inline-flex items-center gap-1.5 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </button>
        </div>

        <div className="relative z-10 flex flex-col sm:flex-row sm:items-end gap-5 mt-8">
          <Artwork
            src={artist.artwork}
            alt={artist.name}
            className="w-24 h-24 sm:w-28 sm:h-28 border border-white/15 shadow-2xl"
            rounded="rounded-full"
          />
          <div className="flex-1 min-w-0">
            <div className="text-xs text-zinc-300 mb-1 tabular-nums">
              Artist · {artist.genre}
              {totalTracks > 0 ? ` · ${totalTracks} tracks` : ''}
            </div>
            <h1 className="font-display text-3xl sm:text-5xl font-semibold text-white tracking-tight truncate">
              {artist.name}
            </h1>
            <div className="flex items-center gap-2.5 mt-4">
              <button
                type="button"
                onClick={() => totalTracks > 0 && onPlayQueue(artist.topTracks, 0)}
                className="min-h-[44px] px-5 rounded-full bg-white text-[#0B0D12] text-sm font-medium inline-flex items-center gap-2 hover:bg-zinc-200 transition-colors"
              >
                <Play className="w-4 h-4 fill-current" />
                Play
              </button>
              <button
                type="button"
                onClick={() => totalTracks > 0 && onShuffleQueue(artist.topTracks)}
                className="min-h-[44px] px-4 rounded-full bg-white/12 border border-white/15 text-white text-sm font-medium inline-flex items-center gap-2 hover:bg-white/20 transition-colors"
              >
                <Shuffle className="w-4 h-4" />
                Shuffle
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Top Songs with Progressive Pagination */}
      {totalTracks > 0 && (
        <section>
          <div className="flex items-baseline justify-between mb-3">
            <h2 className="font-display text-xl font-semibold text-white">Top Songs</h2>
            <span className="text-xs text-zinc-500 tabular-nums">
              Showing {visibleTracks.length} of {totalTracks}
            </span>
          </div>
          <TracklistTableHeader />
          <div className="space-y-0.5">
            {visibleTracks.map((track, idx) => (
              <TrackRow
                key={track.id}
                track={track}
                index={idx}
                showAlbumColumn
                isCurrent={currentTrack?.id === track.id}
                isPlaying={isPlaying}
                isLiked={likedIds.has(track.id)}
                isOfflineSaved={offlineIds.has(track.id)}
                playlists={playlists}
                onPlay={() => onPlayQueue(artist.topTracks, idx)}
                onToggleLike={onToggleLike}
                onAddToQueue={onAddToQueue}
                onStartRadio={onStartRadio}
                onArtistClick={onArtistClick}
                onSaveOffline={onSaveOffline}
                onAddToPlaylist={onAddToPlaylist}
              />
            ))}
          </div>

          {remainingTracks > 0 && (
            <div className="pt-4 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setVisibleCount((c) => c + ARTIST_TRACKS_STEP)}
                className="min-h-[44px] px-5 rounded-full glass-subtle hover:bg-white/12 text-sm font-medium text-zinc-200 transition-colors"
              >
                Show more ({remainingTracks} remaining)
              </button>
              {remainingTracks > ARTIST_TRACKS_STEP && (
                <button
                  type="button"
                  onClick={() => setVisibleCount(totalTracks)}
                  className="min-h-[44px] px-4 rounded-full text-sm text-zinc-400 hover:text-white transition-colors"
                >
                  Show all
                </button>
              )}
            </div>
          )}
        </section>
      )}

      {/* Albums */}
      {artist.albums.length > 0 && (
        <section>
          <div className="flex items-baseline justify-between mb-4">
            <h2 className="font-display text-xl font-semibold text-white">Albums</h2>
            <span className="text-xs text-zinc-500 tabular-nums">{artist.albums.length}</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
            {artist.albums.map((alb) => (
              <button
                key={alb.id}
                type="button"
                onClick={() => onOpenAlbum(alb)}
                className="group glass-subtle rounded-2xl p-3 text-left hover:bg-white/10 transition-colors"
              >
                <Artwork
                  src={alb.artwork}
                  alt={alb.title}
                  className="w-full aspect-square mb-3 group-hover:scale-[1.02] transition-transform"
                  rounded="rounded-xl"
                />
                <div className="text-sm font-medium text-white truncate">{alb.title}</div>
                <div className="text-xs text-zinc-400 mt-0.5 tabular-nums">
                  {alb.year || 'Album'}{alb.trackCount ? ` · ${alb.trackCount} tracks` : ''}
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Singles & Releases */}
      {artist.singles.length > 0 && (
        <section>
          <div className="flex items-baseline justify-between mb-4">
            <h2 className="font-display text-xl font-semibold text-white">Singles & Releases</h2>
            <span className="text-xs text-zinc-500 tabular-nums">{artist.singles.length}</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
            {artist.singles.map((alb) => (
              <button
                key={alb.id}
                type="button"
                onClick={() => onOpenAlbum(alb)}
                className="group glass-subtle rounded-2xl p-3 text-left hover:bg-white/10 transition-colors"
              >
                <Artwork
                  src={alb.artwork}
                  alt={alb.title}
                  className="w-full aspect-square mb-3 group-hover:scale-[1.02] transition-transform"
                  rounded="rounded-xl"
                />
                <div className="text-sm font-medium text-white truncate">{alb.title}</div>
                <div className="text-xs text-zinc-400 mt-0.5 tabular-nums">
                  {alb.year || 'Single'}{alb.trackCount ? ` · ${alb.trackCount} track${alb.trackCount === 1 ? '' : 's'}` : ''}
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Appears On */}
      {appearsOn.length > 0 && (
        <section>
          <div className="flex items-baseline justify-between mb-4">
            <h2 className="font-display text-xl font-semibold text-white">Appears On</h2>
            <span className="text-xs text-zinc-500 tabular-nums">{appearsOn.length}</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
            {appearsOn.map((alb) => (
              <button
                key={alb.id}
                type="button"
                onClick={() => onOpenAlbum(alb)}
                className="group glass-subtle rounded-2xl p-3 text-left hover:bg-white/10 transition-colors"
              >
                <Artwork
                  src={alb.artwork}
                  alt={alb.title}
                  className="w-full aspect-square mb-3 group-hover:scale-[1.02] transition-transform"
                  rounded="rounded-xl"
                />
                <div className="text-sm font-medium text-white truncate">{alb.title}</div>
                <div className="text-xs text-zinc-400 mt-0.5 truncate tabular-nums">
                  {alb.year ? `${alb.year} · ` : ''}
                  {alb.artist || 'Compilation'}
                </div>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

interface AlbumViewProps {
  album: AlbumSummary | null;
  tracks: Track[];
  loading: boolean;
  isShuffle?: boolean;
  loopMode?: LoopMode;
  parentLabel?: string;
  onNavigateHome?: () => void;
  onNavigateParent?: () => void;
  onCycleLoop?: () => void;
  onSaveAsPlaylist?: (name: string, tracks: Track[]) => void;
  onBack: () => void;
  onPlayQueue: (tracks: Track[], startIndex?: number) => void;
  onShuffleQueue: (tracks: Track[]) => void;
  currentTrack: Track | null;
  isPlaying: boolean;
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

export function AlbumView({
  album,
  tracks,
  loading,
  isShuffle = false,
  loopMode = 'off',
  parentLabel = 'Discover',
  onNavigateHome,
  onNavigateParent,
  onCycleLoop,
  onSaveAsPlaylist,
  onBack,
  onPlayQueue,
  onShuffleQueue,
  currentTrack,
  isPlaying,
  likedIds,
  offlineIds,
  playlists,
  onToggleLike,
  onAddToQueue,
  onStartRadio,
  onArtistClick,
  onSaveOffline,
  onAddToPlaylist,
}: AlbumViewProps) {
  const [heroMenuOpen, setHeroMenuOpen] = useState(false);

  if (loading) {
    return (
      <div className="py-20 flex flex-col items-center justify-center gap-3 text-zinc-400">
        <Loader2 className="w-6 h-6 animate-spin" />
        <span className="text-sm">Loading album...</span>
      </div>
    );
  }

  if (!album) return null;

  const totalSec = tracks.reduce(
    (sum, t) => sum + (Number.isFinite(t.duration) && t.duration > 0 ? t.duration : 0),
    0
  );
  const totalMin = totalSec > 0 ? Math.round(totalSec / 60) : 0;
  const durationLabel =
    totalMin >= 60
      ? `${Math.floor(totalMin / 60)} hr${totalMin % 60 > 0 ? ` ${totalMin % 60} min` : ''}`
      : totalMin > 0
        ? `${totalMin} min`
        : '';
  const genreSet = Array.from(
    new Set(
      tracks
        .map((t) => (t.genre || '').trim())
        .filter((g) => g && g.toLowerCase() !== 'music' && g.toLowerCase() !== 'youtube')
    )
  ).slice(0, 2);

  return (
    <div className="relative space-y-7 pb-[calc(env(safe-area-inset-bottom)+2.5rem)]">
      {/* Single GPU-composited Ambient Blurred Cover-Art Backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-x-4 sm:-inset-x-8 -top-20 h-[440px] overflow-hidden -z-10"
      >
        <img
          src={getSizedArtworkUrl(album.artwork, 150)}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover blur-2xl opacity-42 scale-115 pointer-events-none [transform:translateZ(0)] will-change-transform"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse at 30% 10%, rgba(11,13,18,0.16) 0%, rgba(11,13,18,0.72) 58%, rgba(11,13,18,1) 100%)',
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#0B0D12]/35 via-[#0B0D12]/45 to-[#0B0D12]" />
      </div>

      {/* Hero Header */}
      <div className="relative overflow-hidden rounded-3xl border border-white/12 bg-[#0B0D12]/55 p-5 sm:p-8 shadow-[0_24px_70px_rgba(0,0,0,0.45)]">
        <div className="absolute inset-0 bg-gradient-to-t from-[#0B0D12]/90 via-[#0B0D12]/40 to-[#0B0D12]/25 pointer-events-none" />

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
            <span className="text-zinc-100/90 font-medium truncate">{album.title}</span>
          </nav>
        </div>

        <div className="relative z-10 flex flex-col sm:flex-row sm:items-end gap-6 mt-5">
          <Artwork
            src={album.artwork}
            alt={album.title}
            className="w-36 h-36 sm:w-48 sm:h-48 border border-white/18 shadow-2xl shrink-0"
            rounded="rounded-2xl"
          />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-200/85 mb-1.5 tabular-nums">
              <span>{album.type === 'single' ? 'Single' : 'Album'}</span>
              {album.year && (
                <>
                  <span aria-hidden="true" className="text-zinc-400/70">·</span>
                  <span>{album.year}</span>
                </>
              )}
              <span aria-hidden="true" className="text-zinc-400/70">·</span>
              <span>{tracks.length} {tracks.length === 1 ? 'track' : 'tracks'}</span>
              {durationLabel && (
                <>
                  <span aria-hidden="true" className="text-zinc-400/70">·</span>
                  <span>{durationLabel}</span>
                </>
              )}
            </div>
            <h1 className="font-display text-3xl sm:text-5xl font-semibold text-white tracking-tight">
              {album.title}
            </h1>
            <div className="text-base text-zinc-200/90 mt-2">
              <ArtistLinks
                artists={album.artist}
                primaryArtistId={album.artistId}
                onArtistClick={onArtistClick}
                linkClassName="hover:text-white hover:underline cursor-pointer transition-colors"
              />
            </div>
            {genreSet.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 mt-2.5 text-[11px] text-zinc-200/80">
                {genreSet.map((tag) => (
                  <span
                    key={tag}
                    className="px-2.5 py-0.5 rounded-full bg-white/[0.1] border border-white/[0.12] capitalize"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 mt-5">
              <button
                type="button"
                disabled={tracks.length === 0}
                onClick={() => tracks.length && onPlayQueue(tracks, 0)}
                className="min-h-[44px] px-5 rounded-full bg-white text-[#0B0D12] text-sm font-semibold inline-flex items-center gap-2 hover:bg-zinc-200 disabled:opacity-50 transition-colors luma-press whitespace-nowrap shadow-lg"
              >
                <Play className="w-4 h-4 fill-current" />
                Play
              </button>
              <button
                type="button"
                disabled={tracks.length === 0}
                onClick={() => tracks.length && onShuffleQueue(tracks)}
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
              {onCycleLoop && (
                <button
                  type="button"
                  onClick={onCycleLoop}
                  aria-pressed={loopMode !== 'off'}
                  className={`min-h-[44px] px-4 rounded-full border text-sm font-medium inline-flex items-center gap-2 transition-colors luma-press whitespace-nowrap ${
                    loopMode !== 'off'
                      ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                      : 'bg-white/10 border-white/15 text-white hover:bg-white/20'
                  }`}
                >
                  {loopMode === 'one' ? (
                    <Repeat1 className="w-4 h-4" />
                  ) : (
                    <Repeat className="w-4 h-4" />
                  )}
                  {loopMode === 'one' ? 'Repeat 1' : 'Loop'}
                </button>
              )}
              {onSaveAsPlaylist && (
                <button
                  type="button"
                  disabled={tracks.length === 0}
                  onClick={() => onSaveAsPlaylist(album.title, tracks)}
                  className="min-h-[44px] px-4 rounded-full bg-white/[0.08] border border-white/12 text-zinc-100 text-sm font-medium inline-flex items-center gap-2 hover:bg-white/16 disabled:opacity-50 luma-press whitespace-nowrap"
                >
                  <BookmarkPlus className="w-4 h-4" />
                  Save as Playlist
                </button>
              )}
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
                    <div className="fixed inset-0 z-40" onClick={() => setHeroMenuOpen(false)} />
                    <div className="absolute right-0 sm:left-0 sm:right-auto top-12 z-50 w-52 glass-pill rounded-2xl p-1.5 shadow-2xl">
                      <button
                        type="button"
                        disabled={tracks.length === 0}
                        onClick={() => {
                          tracks.forEach((tr) => onAddToQueue(tr));
                          setHeroMenuOpen(false);
                        }}
                        className="w-full min-h-[44px] flex items-center gap-2.5 px-3 py-2 text-sm text-zinc-200 hover:bg-white/10 rounded-xl text-left disabled:opacity-45"
                      >
                        <ListPlus className="w-4 h-4 text-zinc-400" />
                        Add all to Queue
                      </button>
                      <button
                        type="button"
                        disabled={tracks.length === 0}
                        onClick={() => {
                          if (tracks[0]) onStartRadio(tracks[0]);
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
                          onArtistClick(album.artist, album.artistId);
                          setHeroMenuOpen(false);
                        }}
                        className="w-full min-h-[44px] flex items-center gap-2.5 px-3 py-2 text-sm text-zinc-200 hover:bg-white/10 rounded-xl text-left"
                      >
                        <User className="w-4 h-4 text-zinc-400" />
                        Go to Artist
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(`${album.title} - ${album.artist}`).catch(() => {});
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

      <section>
        <TracklistTableHeader />
        <div className="space-y-0.5">
          {tracks.map((track, idx) => (
            <TrackRow
              key={track.id}
              track={track}
              index={idx}
              showAlbumColumn
              isCurrent={currentTrack?.id === track.id}
              isPlaying={isPlaying}
              isLiked={likedIds.has(track.id)}
              isOfflineSaved={offlineIds.has(track.id)}
              playlists={playlists}
              onPlay={() => onPlayQueue(tracks, idx)}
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
    </div>
  );
}
