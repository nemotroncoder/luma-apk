import { createContext, useContext, useEffect, useState } from 'react';
import { Check, FolderPlus, Globe, Lock, Plus, X } from 'lucide-react';
import type { Playlist, Track } from '../../types/music';
import { Artwork } from '../Artwork';

interface PlaylistPickerContextValue {
  openAddToPlaylist: (track: Track) => void;
}

const PlaylistPickerContext = createContext<PlaylistPickerContextValue | null>(null);

export const PlaylistPickerProvider = PlaylistPickerContext.Provider;

export function usePlaylistPicker(): PlaylistPickerContextValue | null {
  return useContext(PlaylistPickerContext);
}

interface AddToPlaylistModalProps {
  track: Track | null;
  playlists: Playlist[];
  onClose: () => void;
  onAddTrack: (playlistId: string, track: Track) => void;
  onCreateAndAdd: (name: string, description: string, track: Track, isPublic?: boolean) => void;
}

export function AddToPlaylistModal({
  track,
  playlists,
  onClose,
  onAddTrack,
  onCreateAndAdd,
}: AddToPlaylistModalProps) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isPublic, setIsPublic] = useState(true);

  useEffect(() => {
    if (track) {
      // Auto-expand inline creator when user has no playlists yet
      setCreating(playlists.length === 0);
      setName('');
      setDescription('');
      setIsPublic(true);
    }
  }, [track, playlists.length]);

  useEffect(() => {
    if (!track) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [track, onClose]);

  if (!track) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    onCreateAndAdd(trimmed, description.trim(), track, isPublic);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md glass-pill rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl animate-modal-in max-h-[85dvh] flex flex-col"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <Artwork src={track.artwork} alt={track.title} className="w-11 h-11" rounded="rounded-xl" />
            <div className="min-w-0">
              <div className="text-xs text-zinc-400">Add to playlist</div>
              <div className="text-sm font-semibold text-white truncate">{track.title}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-w-[40px] min-h-[40px] rounded-full hover:bg-white/10 text-zinc-400 hover:text-white flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto py-3 space-y-2">
          {/* Existing playlists */}
          {playlists.length > 0 && (
            <div className="space-y-1">
              {playlists.map((pl) => {
                const alreadyAdded = pl.tracks.some((t) => t.id === track.id);
                return (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => {
                      if (!alreadyAdded) onAddTrack(pl.id, track);
                      onClose();
                    }}
                    className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-3 text-left transition-colors luma-press ${
                      alreadyAdded
                        ? 'bg-emerald-500/12 border border-emerald-400/20 text-emerald-200'
                        : 'bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.06] text-zinc-100'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-8 h-8 rounded-lg bg-white/[0.08] flex items-center justify-center shrink-0">
                        <FolderPlus className="w-4 h-4 text-zinc-300" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-medium truncate">{pl.name}</div>
                        <div className="text-[11px] text-zinc-400 tabular-nums">
                          {pl.tracks.length} {pl.tracks.length === 1 ? 'song' : 'songs'}
                        </div>
                      </div>
                    </div>
                    {alreadyAdded ? (
                      <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <Plus className="w-4 h-4 text-zinc-400 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Create new playlist inline */}
          {!creating ? (
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="w-full min-h-[48px] px-3.5 py-2.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-dashed border-white/20 text-white text-sm font-medium flex items-center justify-center gap-2 transition-colors luma-press mt-2"
            >
              <Plus className="w-4 h-4" />
              Create new playlist
            </button>
          ) : (
            <form
              onSubmit={handleSubmit}
              className="mt-2 p-4 rounded-2xl bg-white/[0.05] border border-white/10 space-y-3"
            >
              <div className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5" />
                Create new playlist
              </div>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Playlist name"
                autoFocus
                maxLength={80}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#0B0D12]/80 border border-white/12 text-base text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-white/25"
              />
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Description (optional)"
                maxLength={160}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#0B0D12]/80 border border-white/12 text-base text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-white/25"
              />
              <div className="flex items-center justify-between gap-2 px-1">
                <span className="text-xs text-zinc-300 flex items-center gap-1.5">
                  {isPublic ? <Globe className="w-3.5 h-3.5 text-emerald-300" /> : <Lock className="w-3.5 h-3.5 text-zinc-400" />}
                  {isPublic ? 'Public (visible on your profile)' : 'Private (only you)'}
                </span>
                <button
                  type="button"
                  onClick={() => setIsPublic((v) => !v)}
                  className={`min-h-[36px] px-3 rounded-lg border text-xs font-medium transition-colors ${
                    isPublic
                      ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                      : 'bg-white/[0.06] border-white/12 text-zinc-300'
                  }`}
                >
                  {isPublic ? 'Public' : 'Private'}
                </button>
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                {playlists.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setCreating(false)}
                    className="min-h-[42px] px-4 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-zinc-200"
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="submit"
                  disabled={!name.trim()}
                  className="min-h-[42px] px-5 rounded-xl bg-white text-[#0B0D12] text-xs font-semibold hover:bg-zinc-200 disabled:opacity-40 transition-colors luma-press"
                >
                  Create &amp; Add
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
