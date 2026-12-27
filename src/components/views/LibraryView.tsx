import { useRef, useState } from 'react';
import { CloudOff, Globe, Heart, ListMusic, Lock, Play, Trash2, Upload } from 'lucide-react';
import { getTrackArtwork } from '../../lib/constants';
import { formatBytes } from '../../lib/indexedDb';
import type { Playlist, Track } from '../../types/music';
import { Artwork } from '../Artwork';
import { EmptyStateCard } from '../EmptyStateCard';
import { TrackRow } from '../TrackRow';

interface OfflineItem {
  track: Track;
  size: number;
  savedAt: number;
}

interface LibraryViewProps {
  likedTracks: Track[];
  offlineItems: OfflineItem[];
  onDeleteOffline: (trackId: string) => void;
  onImportLocalFile: (file: File) => void;
  onPlayQueue: (tracks: Track[], startIndex?: number) => void;
  onOpenPlaylists: () => void;
  onOpenPlaylist?: (playlistId: string) => void;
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

export function LibraryView({
  likedTracks,
  offlineItems,
  onDeleteOffline,
  onImportLocalFile,
  onPlayQueue,
  onOpenPlaylists,
  onOpenPlaylist,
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
}: LibraryViewProps) {
  const [tab, setTab] = useState<'liked' | 'offline' | 'playlists'>('liked');
  const fileRef = useRef<HTMLInputElement>(null);

  const totalOfflineBytes = offlineItems.reduce((sum, it) => sum + it.size, 0);
  const visibleTracks = tab === 'liked' ? likedTracks : offlineItems.map((i) => i.track);

  return (
    <div className="space-y-7 pb-10">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-white">
            Library
          </h1>
          <p className="text-sm text-zinc-400 mt-1 tabular-nums">
            {likedTracks.length} liked · {offlineItems.length} offline ({formatBytes(totalOfflineBytes)}) · {playlists.length} playlists
          </p>
        </div>

        <div className="flex items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onImportLocalFile(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="min-h-[44px] px-4 rounded-xl glass-subtle text-sm text-zinc-200 inline-flex items-center gap-2 hover:bg-white/10 luma-press"
          >
            <Upload className="w-4 h-4" />
            Import MP3
          </button>
        </div>
      </header>

      {/* Automatic Offline Mix Card */}
      {offlineItems.length > 0 && (
        <section className="glass-subtle rounded-3xl p-5 flex items-center justify-between gap-4 border border-white/[0.12]">
          <div className="flex items-center gap-4 min-w-0">
            <Artwork
              src={offlineItems[0]?.track.artwork}
              alt="Offline Mix"
              className="w-16 h-16 shrink-0 shadow-lg"
              rounded="rounded-2xl"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-emerald-300 font-medium">
                <CloudOff className="w-3.5 h-3.5" />
                Auto-cached for offline listening
              </div>
              <h2 className="font-display text-xl font-semibold text-white truncate mt-0.5">
                Offline Mix
              </h2>
              <p className="text-xs text-zinc-400 tabular-nums">
                {offlineItems.length} tracks · {formatBytes(totalOfflineBytes)} saved on device
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onPlayQueue(offlineItems.map((i) => i.track), 0)}
            className="min-h-[44px] px-5 rounded-full bg-white text-[#0B0D12] text-sm font-medium inline-flex items-center gap-2 hover:bg-zinc-200 shrink-0 luma-press"
          >
            <Play className="w-4 h-4 fill-current" />
            Play
          </button>
        </section>
      )}

      {/* Clean Top Library Switchers: Liked Songs, Saved Offline, Custom Playlists */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <button
          type="button"
          onClick={() => setTab('liked')}
          className={`min-h-[76px] rounded-2xl p-3.5 sm:p-4 text-left luma-press luma-hover-lift ${
            tab === 'liked'
              ? 'bg-white/[0.14] border border-white/25'
              : 'glass-card hover:bg-white/[0.09]'
          }`}
        >
          <Heart className={`w-4 h-4 mb-2 ${tab === 'liked' ? 'text-rose-400 fill-rose-400' : 'text-zinc-300'}`} />
          <div className="text-sm font-semibold text-white truncate">Liked Songs</div>
          <div className="text-xs text-zinc-400 tabular-nums mt-0.5">{likedTracks.length}</div>
        </button>

        <button
          type="button"
          onClick={() => setTab('offline')}
          className={`min-h-[76px] rounded-2xl p-3.5 sm:p-4 text-left luma-press luma-hover-lift ${
            tab === 'offline'
              ? 'bg-white/[0.14] border border-white/25'
              : 'glass-card hover:bg-white/[0.09]'
          }`}
        >
          <CloudOff className={`w-4 h-4 mb-2 ${tab === 'offline' ? 'text-amber-300' : 'text-zinc-300'}`} />
          <div className="text-sm font-semibold text-white truncate">Saved Offline</div>
          <div className="text-xs text-zinc-400 tabular-nums mt-0.5">{offlineItems.length}</div>
        </button>

        <button
          type="button"
          onClick={() => setTab('playlists')}
          className={`min-h-[76px] rounded-2xl p-3.5 sm:p-4 text-left luma-press luma-hover-lift ${
            tab === 'playlists'
              ? 'bg-white/[0.14] border border-white/25'
              : 'glass-card hover:bg-white/[0.09]'
          }`}
        >
          <ListMusic className="w-4 h-4 mb-2 text-zinc-300" />
          <div className="text-sm font-semibold text-white truncate">Playlists</div>
          <div className="text-xs text-zinc-400 tabular-nums mt-0.5">{playlists.length}</div>
        </button>
      </div>

      {/* Tab Content */}
      {tab === 'playlists' ? (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-zinc-400 tabular-nums">{playlists.length} custom playlists</span>
            <button
              type="button"
              onClick={onOpenPlaylists}
              className="min-h-[40px] px-4 rounded-full bg-white text-[#0B0D12] text-xs font-medium hover:bg-zinc-200 transition-colors"
            >
              Manage & Import
            </button>
          </div>

          {playlists.length === 0 ? (
            <EmptyStateCard
              icon={ListMusic}
              title="No custom playlists yet"
              description="Organize your favorite tracks or import playlists from Spotify and YouTube."
              actionLabel="Create or Import Playlist"
              onAction={onOpenPlaylists}
            />
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 sm:gap-4">
              {playlists.map((pl) => (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => (onOpenPlaylist ? onOpenPlaylist(pl.id) : onOpenPlaylists())}
                  className="group glass-card rounded-2xl p-3 text-left hover:bg-white/[0.1] active:bg-white/[0.14] cursor-pointer luma-press luma-hover-lift"
                >
                  <div className="relative mb-3 pointer-events-none">
                    <Artwork
                      src={pl.tracks[0]?.artwork || pl.artwork}
                      alt={pl.name}
                      className="w-full aspect-square"
                      rounded="rounded-xl"
                    />
                    <span
                      className="absolute top-2 right-2 w-6 h-6 rounded-full bg-[#0B0D12]/80 border border-white/15 flex items-center justify-center"
                      aria-hidden="true"
                    >
                      {pl.isPublic === false ? (
                        <Lock className="w-3 h-3 text-zinc-300" />
                      ) : (
                        <Globe className="w-3 h-3 text-emerald-300" />
                      )}
                    </span>
                  </div>
                  <div className="text-sm font-medium text-white truncate pointer-events-none">{pl.name}</div>
                  <div className="text-xs text-zinc-400 mt-0.5 tabular-nums pointer-events-none">
                    {pl.tracks.length} {pl.tracks.length === 1 ? 'track' : 'tracks'}
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      ) : (
        <section className="space-y-3">
          {visibleTracks.length > 0 && (
            <div className="flex items-center justify-between">
              <span className="text-xs text-zinc-400 tabular-nums">{visibleTracks.length} songs</span>
              <button
                type="button"
                onClick={() => onPlayQueue(visibleTracks, 0)}
                className="min-h-[40px] px-4 rounded-full bg-white text-[#0B0D12] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-zinc-200 transition-colors"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Play all
              </button>
            </div>
          )}

          {visibleTracks.length === 0 ? (
            tab === 'offline' ? (
              <EmptyStateCard
                icon={CloudOff}
                title="No offline tracks yet"
                description="Open any track menu to save it for offline listening, or import a local audio file."
                actionLabel="Import MP3"
                onAction={() => fileRef.current?.click()}
              />
            ) : (
              <EmptyStateCard
                icon={Heart}
                title="Your liked songs will appear here"
                description="Tap the heart icon on any track to save it and sharpen your recommendations."
                actionLabel="Browse Playlists"
                onAction={onOpenPlaylists}
              />
            )
          ) : (
            <div className="space-y-0.5">
              {visibleTracks.map((track, idx) => (
                <TrackRow
                  key={track.id}
                  track={{ ...track, artwork: getTrackArtwork(track) }}
                  index={idx}
                  isCurrent={currentTrack?.id === track.id}
                  isPlaying={isPlaying}
                  isResolving={resolvingTrackId === track.id}
                  isLiked={likedIds.has(track.id)}
                  isOfflineSaved={offlineIds.has(track.id)}
                  playlists={playlists}
                  onPlay={() => onPlayQueue(visibleTracks, idx)}
                  onToggleLike={onToggleLike}
                  onAddToQueue={onAddToQueue}
                  onStartRadio={onStartRadio}
                  onArtistClick={onArtistClick}
                  onSaveOffline={onSaveOffline}
                  onAddToPlaylist={onAddToPlaylist}
                  extraAction={
                    tab === 'offline' ? (
                      <button
                        type="button"
                        onClick={() => onDeleteOffline(track.id)}
                        aria-label={`Remove ${track.title} from offline cache`}
                        className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-zinc-500 hover:text-rose-400 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    ) : undefined
                  }
                />
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
