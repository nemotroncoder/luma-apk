import { ListMusic, Plus, Repeat, Trash2, X } from 'lucide-react';
import type { AmbientPalette } from '../../lib/colorExtract';
import { formatTime } from '../../lib/constants';
import type { Track } from '../../types/music';
import { Artwork } from '../Artwork';
import { AudioVisualizer } from '../AudioVisualizer';
import { EmptyStateCard } from '../EmptyStateCard';
import { MiniEqualizer } from '../MiniEqualizer';
import { usePlaylistPicker } from './AddToPlaylistModal';

interface QueueModalProps {
  open: boolean;
  queue: Track[];
  currentIndex: number;
  isPlaying?: boolean;
  palette?: AmbientPalette;
  loopQueue?: boolean;
  onToggleLoopQueue?: () => void;
  onClose: () => void;
  onPlayIndex: (idx: number) => void;
  onRemoveIndex: (idx: number) => void;
  onClear: () => void;
}

export function QueueModal({
  open,
  queue,
  currentIndex,
  isPlaying = false,
  palette,
  loopQueue = false,
  onToggleLoopQueue,
  onClose,
  onPlayIndex,
  onRemoveIndex,
  onClear,
}: QueueModalProps) {
  const playlistPicker = usePlaylistPicker();
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60] flex justify-end bg-black/60 backdrop-blur-sm">
      <div className="flex-1" onClick={onClose} />
      <div className="w-full max-w-md h-full glass-pill rounded-none sm:rounded-l-3xl flex flex-col shadow-2xl pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10 shrink-0 gap-2">
          <div className="min-w-0">
            <h3 className="font-display text-lg font-semibold text-white">Up Next</h3>
            <div className="text-xs text-zinc-400 tabular-nums">
              {queue.length} tracks in queue{loopQueue ? ' · Looping' : ''}
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {onToggleLoopQueue && (
              <button
                type="button"
                onClick={onToggleLoopQueue}
                aria-pressed={loopQueue}
                title={
                  loopQueue
                    ? 'Queue Loop ON (wraps to first track)'
                    : 'Turn on Queue Loop'
                }
                aria-label={loopQueue ? 'Loop Queue active' : 'Enable Loop Queue'}
                className={`relative min-h-[44px] px-3 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-colors luma-press whitespace-nowrap ${
                  loopQueue
                    ? 'bg-emerald-500/20 border border-emerald-400/35 text-emerald-200'
                    : 'text-zinc-300 hover:text-white hover:bg-white/10'
                }`}
              >
                <Repeat className="w-3.5 h-3.5" />
                <span>Loop Queue</span>
              </button>
            )}
            {queue.length > 0 && (
              <button
                type="button"
                onClick={onClear}
                className="min-h-[44px] px-3 rounded-xl text-xs text-zinc-400 hover:text-white hover:bg-white/10"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="min-w-[44px] min-h-[44px] rounded-full hover:bg-white/10 text-zinc-400 flex items-center justify-center"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-1">
          {queue.length === 0 ? (
            <EmptyStateCard
              icon={ListMusic}
              title="Your queue is empty"
              description="Play any song or start Radio to line up tracks automatically."
              actionLabel="Close Queue"
              onAction={onClose}
              visual={
                <AudioVisualizer
                  isPlaying={isPlaying}
                  palette={palette}
                  variant="ring"
                  barCount={28}
                  className="w-28 h-28"
                />
              }
              className="mt-4"
            />
          ) : (
            queue.map((track, idx) => {
              const isCurrent = idx === currentIndex;
              return (
                <div
                  key={`${track.id}_${idx}`}
                  className={`flex items-center gap-3 p-2 rounded-xl transition-colors ${
                    isCurrent ? 'bg-white/12' : 'hover:bg-white/[0.06]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onPlayIndex(idx)}
                    className="flex items-center gap-3 flex-1 min-w-0 text-left"
                  >
                    <div className="relative shrink-0">
                      <Artwork src={track.artwork} alt={track.title} className="w-10 h-10" rounded="rounded-lg" />
                      {isCurrent && (
                        <span className="absolute inset-0 rounded-lg bg-black/50 flex items-center justify-center">
                          <MiniEqualizer playing={isPlaying} color={palette?.[0] || 'var(--luma-accent)'} />
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className={`text-sm font-medium truncate ${isCurrent ? 'text-white' : 'text-zinc-200'}`}>
                        {track.title}
                      </div>
                      <div className="text-xs text-zinc-400 truncate">
                        {track.artist}
                        {track.addedBy ? ` · Added by @${track.addedBy}` : ''}
                      </div>
                    </div>
                  </button>
                  <span className="text-xs text-zinc-500 tabular-nums shrink-0">
                    {track.duration > 0 ? formatTime(track.duration) : ''}
                  </span>
                  {playlistPicker && (
                    <button
                      type="button"
                      onClick={() => playlistPicker.openAddToPlaylist(track)}
                      title="Add to Playlist"
                      aria-label="Add to Playlist"
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-zinc-500 hover:text-white"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onRemoveIndex(idx)}
                    aria-label="Remove from queue"
                    className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-zinc-500 hover:text-rose-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
