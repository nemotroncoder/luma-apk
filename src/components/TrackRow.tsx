import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Clock, Download, FolderPlus, Heart, ListPlus, Loader2, MoreHorizontal, Play, Plus, Radio } from 'lucide-react';
import { formatTime } from '../lib/constants';
import { prefetchTrackStream } from '../lib/waterfallSearch';
import type { Playlist, Track } from '../types/music';
import { Artwork } from './Artwork';
import { ArtistLinks } from './ArtistLinks';
import { usePlaylistPicker } from './modals/AddToPlaylistModal';

export function TracklistTableHeader({ hasExtraAction = false }: { hasExtraAction?: boolean }) {
  return (
    <div
      aria-hidden="true"
      className="hidden sm:flex items-center gap-3 px-3 pb-2 mb-1 border-b border-white/[0.08] text-[11px] font-medium uppercase tracking-[0.08em] text-zinc-500 select-none"
    >
      <span className="w-7 text-center shrink-0">#</span>
      <span className="w-11 shrink-0" />
      <span className="flex-1 min-w-0">Title · Artist</span>
      <span className="hidden md:block w-[22%] max-w-[210px] shrink-0 truncate">Album</span>
      <div className="flex items-center gap-0.5 shrink-0">
        {/* Align spacer with Like + Add to Playlist + Add to Queue hover actions */}
        <span className="w-[36px] shrink-0" />
        <span className="w-[36px] shrink-0" />
        <span className="w-[36px] shrink-0" />
        {hasExtraAction && <span className="w-[44px] shrink-0" />}
        <span className="w-11 flex items-center justify-end mr-1">
          <Clock className="w-3.5 h-3.5" />
        </span>
        <span className="w-[36px] shrink-0" />
      </div>
    </div>
  );
}

interface TrackRowProps {
  track: Track;
  index?: number;
  showRank?: boolean;
  showAlbumColumn?: boolean;
  isCurrent?: boolean;
  isPlaying?: boolean;
  isResolving?: boolean;
  isLiked: boolean;
  isOfflineSaved?: boolean;
  playlists: Playlist[];
  onPlay: (track: Track) => void;
  onToggleLike: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onStartRadio: (track: Track) => void;
  onArtistClick: (artistName: string, artistId?: string) => void;
  onSaveOffline?: (track: Track) => void;
  onAddToPlaylist: (playlistId: string, track: Track) => void;
  extraAction?: React.ReactNode;
}

export const TrackRow = memo(function TrackRow({
  track,
  index,
  showRank = false,
  showAlbumColumn = false,
  isCurrent,
  isPlaying,
  isResolving,
  isLiked,
  isOfflineSaved,
  playlists,
  onPlay,
  onToggleLike,
  onAddToQueue,
  onStartRadio,
  onArtistClick,
  onSaveOffline,
  onAddToPlaylist,
  extraAction,
}: TrackRowProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; maxHeight: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const playlistPicker = usePlaylistPicker();
  const cleanAlbum = track.album && track.album !== 'YouTube' ? track.album : '';

  const closeMenu = useCallback(() => {
    setMenuOpen(false);
    setMenuPos(null);
  }, []);

  const updateMenuPosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const menuWidth = 224; // w-56
    const measuredHeight = menuRef.current?.offsetHeight || 228;
    const pad = 8;
    const bottomReserve = window.innerWidth < 768 ? 104 : 96; // leave clearance above player bar / dock
    const availableBelow = window.innerHeight - rect.bottom - bottomReserve;
    const availableAbove = rect.top - pad;
    const openUpward = availableBelow < measuredHeight && availableAbove > availableBelow;
    const maxHeight = Math.max(
      140,
      openUpward ? availableAbove - 6 : window.innerHeight - rect.bottom - pad - 6
    );
    const effectiveHeight = Math.min(measuredHeight, maxHeight);
    const top = openUpward
      ? Math.max(pad, rect.top - effectiveHeight - 6)
      : Math.min(window.innerHeight - effectiveHeight - pad, rect.bottom + 6);
    const left = Math.min(
      Math.max(pad, rect.right - menuWidth),
      Math.max(pad, window.innerWidth - menuWidth - pad)
    );
    setMenuPos({ top, left, maxHeight });
  }, []);

  useLayoutEffect(() => {
    if (!menuOpen) return;
    updateMenuPosition();
  }, [menuOpen, updateMenuPosition]);

  useEffect(() => {
    if (!menuOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeMenu();
    };
    const handleScroll = () => closeMenu();
    const handleResize = () => closeMenu();
    window.addEventListener('keydown', handleKey);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleResize);
    };
  }, [menuOpen, closeMenu]);

  return (
    <div
      onMouseEnter={() => prefetchTrackStream(track)}
      className={`group relative flex items-center gap-3 px-2.5 sm:px-3 py-1.5 sm:py-2 min-h-[56px] rounded-xl transition-all duration-150 ${
        isCurrent
          ? 'bg-white/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
          : 'hover:bg-white/[0.06] hover:translate-x-[1px]'
      }`}
    >
      {typeof index === 'number' && (
        <button
          type="button"
          onClick={() => onPlay(track)}
          className="hidden sm:flex w-7 h-7 items-center justify-center text-xs text-zinc-400 tabular-nums shrink-0 luma-press"
          aria-label={`Play ${track.title}`}
        >
          {isCurrent && isResolving ? (
            <Loader2 className="w-3.5 h-3.5 text-white animate-spin" />
          ) : isCurrent && isPlaying ? (
            <span
              className="inline-flex items-end gap-[2px] h-3.5 drop-shadow-[0_0_6px_rgba(52,211,153,0.85)]"
              aria-label="Now playing"
            >
              <span className="w-[2.5px] h-full rounded-full bg-[var(--luma-accent)] animate-eq-bar-1" />
              <span className="w-[2.5px] h-full rounded-full bg-[var(--luma-accent)] animate-eq-bar-2" />
              <span className="w-[2.5px] h-full rounded-full bg-[var(--luma-accent)] animate-eq-bar-3" />
            </span>
          ) : (
            <>
              <span
                className={
                  isCurrent
                    ? 'text-[var(--luma-accent)] font-semibold'
                    : showRank && (track.rank ?? index + 1) <= 3
                      ? 'text-emerald-300 font-semibold group-hover:hidden'
                      : 'group-hover:hidden'
                }
              >
                {showRank ? `#${track.rank ?? index + 1}` : index + 1}
              </span>
              <Play className="w-3.5 h-3.5 text-white fill-white hidden group-hover:block" />
            </>
          )}
        </button>
      )}

      <button
        type="button"
        onClick={() => onPlay(track)}
        className="relative shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded-lg"
        aria-label={`Play ${track.title}`}
      >
        <Artwork src={track.artwork} item={track} alt={track.title} className="w-11 h-11" rounded="rounded-lg" artworkSize={100} />
        <span
          className={`absolute inset-0 rounded-lg bg-black/50 flex items-center justify-center transition-opacity ${
            isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          {isCurrent && isResolving ? (
            <Loader2 className="w-4 h-4 text-white animate-spin" />
          ) : isCurrent && isPlaying ? (
            <span
              className="inline-flex items-end gap-[2px] h-3.5 drop-shadow-[0_0_6px_rgba(52,211,153,0.9)]"
              aria-hidden="true"
            >
              <span className="w-[2.5px] h-full rounded-full bg-[var(--luma-accent)] animate-eq-bar-1" />
              <span className="w-[2.5px] h-full rounded-full bg-[var(--luma-accent)] animate-eq-bar-2" />
              <span className="w-[2.5px] h-full rounded-full bg-[var(--luma-accent)] animate-eq-bar-3" />
            </span>
          ) : (
            <Play className="w-4 h-4 text-white fill-white ml-0.5" />
          )}
        </span>
      </button>

      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={() => onPlay(track)}
          className={`block w-full text-left truncate text-[15px] font-medium leading-snug ${
            isCurrent ? 'text-[var(--luma-accent)]' : 'text-zinc-100'
          }`}
        >
          {showRank && typeof index === 'number' && (
            <span
              className={`sm:hidden mr-1.5 text-xs font-semibold tabular-nums ${
                (track.rank ?? index + 1) <= 3 ? 'text-emerald-300' : 'text-zinc-400'
              }`}
            >
              #{track.rank ?? index + 1}
            </span>
          )}
          {track.title}
        </button>
        <div className="flex items-center gap-1.5 text-xs text-zinc-400 truncate mt-0.5">
          <ArtistLinks
            artists={track.artist}
            primaryArtistId={track.artistId}
            onArtistClick={onArtistClick}
            className="truncate min-w-0"
            linkClassName="hover:text-zinc-200 hover:underline cursor-pointer transition-colors"
          />
          {!showAlbumColumn && cleanAlbum && (
            <>
              <span aria-hidden="true" className="text-zinc-600">·</span>
              <span className="truncate hidden md:inline">{cleanAlbum}</span>
            </>
          )}
          {isOfflineSaved && (
            <>
              <span aria-hidden="true" className="text-zinc-600">·</span>
              <span className="text-zinc-300 shrink-0">Saved</span>
            </>
          )}
        </div>
      </div>

      {showAlbumColumn && (
        <span
          title={cleanAlbum || undefined}
          className="hidden md:block w-[22%] max-w-[210px] shrink-0 truncate text-xs text-zinc-400 group-hover:text-zinc-300 transition-colors"
        >
          {cleanAlbum || '—'}
        </span>
      )}

      <div className="flex items-center gap-0.5 shrink-0">
        <button
          type="button"
          onClick={() => onToggleLike(track)}
          className={`min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] flex items-center justify-center rounded-full luma-press ${
            isLiked ? 'text-rose-400' : 'text-zinc-500 hover:text-zinc-200 sm:opacity-0 sm:group-hover:opacity-100'
          }`}
          aria-label={isLiked ? 'Remove from Liked Songs' : 'Like song'}
        >
          <Heart
            key={isLiked ? 'liked' : 'unliked'}
            className={`w-4 h-4 ${isLiked ? 'fill-rose-400 animate-heart-pop' : ''}`}
          />
        </button>

        {playlistPicker && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              playlistPicker.openAddToPlaylist(track);
            }}
            title="Add to Playlist"
            aria-label="Add to Playlist"
            className="hidden sm:flex min-w-[36px] min-h-[36px] items-center justify-center rounded-full text-zinc-500 hover:text-white hover:bg-white/10 sm:opacity-0 sm:group-hover:opacity-100 transition-colors luma-press"
          >
            <Plus className="w-4 h-4" />
          </button>
        )}

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onAddToQueue(track);
          }}
          title="Add to Queue"
          aria-label="Add to Queue"
          className="hidden sm:flex min-w-[36px] min-h-[36px] items-center justify-center rounded-full text-zinc-500 hover:text-white hover:bg-white/10 sm:opacity-0 sm:group-hover:opacity-100 transition-colors luma-press"
        >
          <ListPlus className="w-4 h-4" />
        </button>

        {extraAction}

        <span className="hidden sm:inline-block w-11 text-right text-xs text-zinc-400 tabular-nums mr-1">
          {track.duration > 0 ? formatTime(track.duration) : '—'}
        </span>

        <div>
          <button
            ref={triggerRef}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (menuOpen) {
                closeMenu();
              } else {
                setMenuOpen(true);
              }
            }}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] flex items-center justify-center rounded-full text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
            aria-label="Track options"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>

          {menuOpen &&
            typeof document !== 'undefined' &&
            createPortal(
              <div className="fixed inset-0 z-[9998] pointer-events-auto" onClick={closeMenu}>
                <div
                  ref={menuRef}
                  role="menu"
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    top: menuPos?.top ?? -9999,
                    left: menuPos?.left ?? -9999,
                    maxHeight: menuPos?.maxHeight ?? 360,
                  }}
                  className="fixed z-[9999] w-56 rounded-2xl p-1.5 bg-[#121318]/95 backdrop-blur-xl border border-white/10 shadow-[0_24px_64px_rgba(0,0,0,0.78)] overflow-y-auto pointer-events-auto"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onAddToQueue(track);
                      closeMenu();
                    }}
                    className="w-full min-h-[44px] flex items-center gap-2.5 px-3 py-2 text-sm text-zinc-100 hover:bg-white/10 rounded-xl text-left transition-colors"
                  >
                    <ListPlus className="w-4 h-4 text-zinc-400 shrink-0" />
                    Add to Queue
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onStartRadio(track);
                      closeMenu();
                    }}
                    className="w-full min-h-[44px] flex items-center gap-2.5 px-3 py-2 text-sm text-zinc-100 hover:bg-white/10 rounded-xl text-left transition-colors"
                  >
                    <Radio className="w-4 h-4 text-zinc-400 shrink-0" />
                    Start Radio from Song
                  </button>
                  {onSaveOffline && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onSaveOffline(track);
                        closeMenu();
                      }}
                      className="w-full min-h-[44px] flex items-center gap-2.5 px-3 py-2 text-sm text-zinc-100 hover:bg-white/10 rounded-xl text-left transition-colors"
                    >
                      {isOfflineSaved ? (
                        <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                      ) : (
                        <Download className="w-4 h-4 text-zinc-400 shrink-0" />
                      )}
                      {isOfflineSaved ? 'Saved Offline' : 'Save for Offline'}
                    </button>
                  )}
                  {playlistPicker && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        playlistPicker.openAddToPlaylist(track);
                        closeMenu();
                      }}
                      className="w-full min-h-[44px] flex items-center gap-2.5 px-3 py-2 text-sm text-zinc-100 hover:bg-white/10 rounded-xl text-left transition-colors"
                    >
                      <FolderPlus className="w-4 h-4 text-zinc-400 shrink-0" />
                      Add to Playlist
                    </button>
                  )}
                  {!playlistPicker && playlists.length > 0 && (
                    <div className="mt-1 pt-1 border-t border-white/10">
                      <div className="px-3 py-1 text-[11px] text-zinc-500">Add to playlist</div>
                      <div className="max-h-36 overflow-y-auto">
                        {playlists.map((pl) => (
                          <button
                            key={pl.id}
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              onAddToPlaylist(pl.id, track);
                              closeMenu();
                            }}
                            className="w-full min-h-[40px] flex items-center gap-2.5 px-3 py-2 text-sm text-zinc-200 hover:bg-white/10 rounded-xl text-left truncate transition-colors"
                          >
                            <FolderPlus className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                            <span className="truncate">{pl.name}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>,
              document.body
            )}
        </div>
      </div>
    </div>
  );
});
