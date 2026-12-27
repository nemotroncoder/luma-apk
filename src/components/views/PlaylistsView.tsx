import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Copy,
  Globe,
  Link2,
  ListPlus,
  Loader2,
  Lock,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  Radio,
  Repeat,
  Search,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import { getSizedArtworkUrl } from '../../lib/constants';
import { importPlaylistFromUrl, smartWaterfallSearch } from '../../lib/waterfallSearch';
import type { LoopMode, Playlist, Track } from '../../types/music';
import { Artwork } from '../Artwork';
import { TracklistTableHeader, TrackRow } from '../TrackRow';

interface PlaylistsViewProps {
  playlists: Playlist[];
  externalPlaylist?: Playlist | null;
  selectedPlaylistId?: string | null;
  onSelectPlaylistId?: (id: string | null) => void;
  onNavigateHome?: () => void;
  onBackFromDetail?: () => void;
  onCreatePlaylist: (name: string, tracks?: Track[], sourceUrl?: string, isPublic?: boolean) => void;
  onUpdatePlaylist?: (id: string, patch: { name?: string; artwork?: string; isPublic?: boolean }) => void;
  onDeletePlaylist: (id: string) => void;
  onRemoveTrackFromPlaylist: (playlistId: string, trackId: string) => void;
  onPlayQueue: (tracks: Track[], startIndex?: number) => void;
  onShuffleQueue?: (tracks: Track[]) => void;
  isShuffle?: boolean;
  loopMode?: LoopMode;
  onTogglePlaylistLoop?: () => void;
  onCycleLoop?: () => void;
  currentTrack: Track | null;
  isPlaying: boolean;
  likedIds: Set<string>;
  offlineIds: Set<string>;
  onToggleLike: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onStartRadio: (track: Track) => void;
  onArtistClick: (artistName: string, artistId?: string) => void;
  onSaveOffline: (track: Track) => void;
  onAddToPlaylist: (playlistId: string, track: Track) => void;
}

export function PlaylistsView({
  playlists,
  externalPlaylist = null,
  selectedPlaylistId,
  onSelectPlaylistId,
  onNavigateHome,
  onBackFromDetail,
  onCreatePlaylist,
  onUpdatePlaylist,
  onDeletePlaylist,
  onRemoveTrackFromPlaylist,
  onPlayQueue,
  onShuffleQueue,
  isShuffle = false,
  loopMode = 'off',
  onTogglePlaylistLoop,
  onCycleLoop,
  currentTrack,
  isPlaying,
  likedIds,
  offlineIds,
  onToggleLike,
  onAddToQueue,
  onStartRadio,
  onArtistClick,
  onSaveOffline,
  onAddToPlaylist,
}: PlaylistsViewProps) {
  const [localSelectedId, setLocalSelectedId] = useState<string | null>(null);
  const selectedId = selectedPlaylistId !== undefined ? selectedPlaylistId : localSelectedId;
  const setSelectedId = (id: string | null) => {
    if (onSelectPlaylistId) onSelectPlaylistId(id);
    else setLocalSelectedId(id);
  };

  const [newName, setNewName] = useState('');
  const [newIsPublic, setNewIsPublic] = useState(true);
  const [importInput, setImportInput] = useState('');
  const [importing, setImporting] = useState(false);
  const [importMsg, setImportMsg] = useState<string>('');
  const [importError, setImportError] = useState<string>('');
  const [importPreview, setImportPreview] = useState<{
    name: string;
    tracks: Track[];
    sourceUrl?: string;
    totalParsed?: number;
  } | null>(null);

  // Detail view edit + add tracks state
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editCover, setEditCover] = useState('');
  const [showAddTracks, setShowAddTracks] = useState(false);
  const [addQuery, setAddQuery] = useState('');
  const [addResults, setAddResults] = useState<Track[]>([]);
  const [addLoading, setAddLoading] = useState(false);
  const [heroMenuOpen, setHeroMenuOpen] = useState(false);

  const isReadOnlyExternal = Boolean(externalPlaylist);
  const selected = externalPlaylist || playlists.find((p) => p.id === selectedId) || null;

  useEffect(() => {
    setEditing(false);
    setShowAddTracks(false);
    setAddQuery('');
    setAddResults([]);
  }, [selectedId]);

  useEffect(() => {
    if (!showAddTracks || !addQuery.trim() || addQuery.trim().length < 2) {
      setAddResults([]);
      setAddLoading(false);
      return;
    }
    const ctrl = new AbortController();
    setAddLoading(true);
    const t = window.setTimeout(() => {
      void smartWaterfallSearch(addQuery.trim(), ctrl.signal, undefined, { page: 1 })
        .then((res) => {
          if (!ctrl.signal.aborted) setAddResults((res.tracks || []).slice(0, 8));
        })
        .catch(() => {})
        .finally(() => {
          if (!ctrl.signal.aborted) setAddLoading(false);
        });
    }, 300);
    return () => {
      ctrl.abort();
      clearTimeout(t);
    };
  }, [showAddTracks, addQuery]);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    onCreatePlaylist(trimmed, undefined, undefined, newIsPublic);
    setNewName('');
    setNewIsPublic(true);
  };

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importInput.trim()) return;
    setImporting(true);
    setImportMsg('');
    setImportError('');
    setImportPreview(null);
    try {
      const res = await importPlaylistFromUrl(importInput);
      if (res.tracks.length === 0) {
        setImportError(
          'No playable matches found. Try pasting one "Song - Artist" per line.'
        );
      } else {
        setImportPreview({
          name: res.name,
          tracks: res.tracks,
          sourceUrl: res.sourceUrl,
          totalParsed: res.totalParsed,
        });
      }
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setImporting(false);
    }
  };

  const handleConfirmImport = () => {
    if (!importPreview || importPreview.tracks.length === 0) return;
    const finalName = importPreview.name.trim() || 'Imported Playlist';
    onCreatePlaylist(finalName, importPreview.tracks, importPreview.sourceUrl, true);
    setImportMsg(`Imported "${finalName}" with ${importPreview.tracks.length} playable tracks.`);
    setImportPreview(null);
    setImportInput('');
  };

  if (selected) {
    const loopHandler = onTogglePlaylistLoop || onCycleLoop;
    const isPlaylistLooping = loopMode === 'playlist';
    const existingIds = new Set(selected.tracks.map((t) => t.id));
    const coverArt = selected.artwork || selected.tracks[0]?.artwork || '';
    const totalSec = selected.tracks.reduce(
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

    return (
      <div className="relative space-y-6 pb-[calc(env(safe-area-inset-bottom)+2.5rem)]">
        {/* Single GPU-composited Ambient Blurred Cover-Art Backdrop */}
        {coverArt && (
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
            <div
              className="absolute inset-0"
              style={{
                background:
                  'radial-gradient(ellipse at 30% 10%, rgba(11,13,18,0.18) 0%, rgba(11,13,18,0.72) 58%, rgba(11,13,18,1) 100%)',
              }}
            />
            <div className="absolute inset-0 bg-gradient-to-b from-[#0B0D12]/35 via-[#0B0D12]/45 to-[#0B0D12]" />
          </div>
        )}

        <div className="relative overflow-hidden rounded-3xl border border-white/12 bg-[#0B0D12]/55 p-5 sm:p-8 shadow-[0_24px_70px_rgba(0,0,0,0.45)]">
          <div className="absolute inset-0 bg-gradient-to-t from-[#0B0D12]/90 via-[#0B0D12]/42 to-[#0B0D12]/25 pointer-events-none" />

          <div className="relative z-10 space-y-2">
            <button
              type="button"
              onClick={() => {
                if (onBackFromDetail) onBackFromDetail();
                else setSelectedId(null);
              }}
              className="min-h-[44px] px-3.5 rounded-full bg-black/45 hover:bg-black/65 border border-white/10 text-sm text-white inline-flex items-center gap-1.5 transition-colors luma-press"
            >
              <ArrowLeft className="w-4 h-4" />
              Back
            </button>

            <nav
              aria-label="Breadcrumb"
              className="flex items-center gap-1.5 text-xs text-zinc-300/75 min-w-0 overflow-hidden px-1"
            >
              <button
                type="button"
                onClick={() => (onNavigateHome ? onNavigateHome() : setSelectedId(null))}
                className="hover:text-white transition-colors shrink-0"
              >
                Home
              </button>
              <ChevronRight className="w-3 h-3 text-zinc-500 shrink-0" aria-hidden="true" />
              <button
                type="button"
                onClick={() => {
                  if (onBackFromDetail) onBackFromDetail();
                  else setSelectedId(null);
                }}
                className="hover:text-white transition-colors shrink-0"
              >
                Playlists
              </button>
              <ChevronRight className="w-3 h-3 text-zinc-500 shrink-0" aria-hidden="true" />
              <span className="text-zinc-100/90 font-medium truncate">{selected.name}</span>
            </nav>
          </div>

          <div className="relative z-10 flex flex-col sm:flex-row sm:items-end justify-between gap-4 mt-5">
            <div className="flex flex-col sm:flex-row sm:items-end gap-5 w-full">
              <Artwork
                src={coverArt || undefined}
                alt={selected.name}
                className="w-32 h-32 sm:w-40 sm:h-40 border border-white/18 shadow-2xl shrink-0"
                rounded="rounded-2xl"
              />
              <div className="min-w-0 flex-1">
                <div className="text-xs text-zinc-200/85 flex items-center gap-2 flex-wrap tabular-nums">
                  <span>
                    {isReadOnlyExternal && selected.ownerUsername
                      ? `Public playlist by @${selected.ownerUsername}`
                      : 'Playlist'}{' '}
                    · {selected.tracks.length} {selected.tracks.length === 1 ? 'track' : 'tracks'}
                    {durationLabel ? ` · ${durationLabel}` : ''}
                  </span>
                  {!isReadOnlyExternal && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-zinc-200">
                      {selected.isPublic === false ? (
                        <>
                          <Lock className="w-3 h-3 text-zinc-400" /> Private
                        </>
                      ) : (
                        <>
                          <Globe className="w-3 h-3 text-emerald-400" /> Public
                        </>
                      )}
                    </span>
                  )}
                </div>
                <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-semibold text-white mt-1 truncate">
                  {selected.name}
                </h1>
                <div className="flex flex-wrap items-center gap-2 mt-4">
                <button
                  type="button"
                  disabled={selected.tracks.length === 0}
                  onClick={() => onPlayQueue(selected.tracks, 0)}
                  className="min-h-[44px] px-5 rounded-full bg-white text-[#0B0D12] text-sm font-medium inline-flex items-center gap-2 hover:bg-zinc-200 disabled:opacity-50 luma-press"
                >
                  <Play className="w-4 h-4 fill-current" />
                  Play All
                </button>
                {onShuffleQueue && (
                  <button
                    type="button"
                    disabled={selected.tracks.length === 0}
                    onClick={() => onShuffleQueue(selected.tracks)}
                    aria-pressed={isShuffle}
                    className={`min-h-[44px] px-4 rounded-full border text-sm font-medium inline-flex items-center gap-2 transition-colors disabled:opacity-50 luma-press ${
                      isShuffle
                        ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                        : 'glass-subtle border-white/15 text-zinc-200 hover:bg-white/10'
                    }`}
                  >
                    <Shuffle className="w-4 h-4" />
                    Shuffle
                  </button>
                )}
                {loopHandler && (
                  <button
                    type="button"
                    onClick={loopHandler}
                    aria-pressed={isPlaylistLooping}
                    className={`min-h-[44px] px-4 rounded-full border text-sm font-medium inline-flex items-center gap-2 transition-colors luma-press ${
                      isPlaylistLooping
                        ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                        : 'glass-subtle border-white/15 text-zinc-200 hover:bg-white/10'
                    }`}
                  >
                    <Repeat className="w-4 h-4" />
                    {isPlaylistLooping ? 'Looping' : 'Loop Playlist'}
                  </button>
                )}
                {!isReadOnlyExternal && (
                  <>
                    {onUpdatePlaylist && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdatePlaylist(selected.id, {
                            isPublic: selected.isPublic === false ? true : false,
                          })
                        }
                        aria-pressed={selected.isPublic !== false}
                        className={`min-h-[44px] px-4 rounded-full border text-sm font-medium inline-flex items-center gap-2 transition-colors luma-press ${
                          selected.isPublic === false
                            ? 'glass-subtle border-white/15 text-zinc-300 hover:bg-white/10'
                            : 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200 hover:bg-emerald-500/25'
                        }`}
                      >
                        {selected.isPublic === false ? (
                          <Lock className="w-4 h-4" />
                        ) : (
                          <Globe className="w-4 h-4" />
                        )}
                        {selected.isPublic === false ? 'Private' : 'Public'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowAddTracks((v) => !v)}
                      className={`min-h-[44px] px-4 rounded-full border text-sm font-medium inline-flex items-center gap-2 transition-colors luma-press ${
                        showAddTracks
                          ? 'bg-white/15 border-white/25 text-white'
                          : 'glass-subtle border-white/15 text-zinc-200 hover:bg-white/10'
                      }`}
                    >
                      <Plus className="w-4 h-4" />
                      Add Tracks
                    </button>
                    {onUpdatePlaylist && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditTitle(selected.name);
                          setEditCover(selected.artwork || '');
                          setEditing((v) => !v);
                        }}
                        className="min-h-[44px] px-4 rounded-full glass-subtle border border-white/15 text-sm text-zinc-200 hover:bg-white/10 inline-flex items-center gap-2 luma-press"
                      >
                        <Pencil className="w-4 h-4" />
                        Edit
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onDeletePlaylist(selected.id);
                        if (onBackFromDetail) onBackFromDetail();
                        else setSelectedId(null);
                      }}
                      className="min-h-[44px] px-4 rounded-full bg-white/[0.08] border border-white/12 text-sm text-zinc-300 hover:text-rose-400 inline-flex items-center gap-2 luma-press"
                    >
                      <Trash2 className="w-4 h-4" />
                      Delete
                    </button>
                  </>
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
                          disabled={selected.tracks.length === 0}
                          onClick={() => {
                            selected.tracks.forEach((tr) => onAddToQueue(tr));
                            setHeroMenuOpen(false);
                          }}
                          className="w-full min-h-[44px] flex items-center gap-2.5 px-3 py-2 text-sm text-zinc-200 hover:bg-white/10 rounded-xl text-left disabled:opacity-45"
                        >
                          <ListPlus className="w-4 h-4 text-zinc-400" />
                          Add all to Queue
                        </button>
                        <button
                          type="button"
                          disabled={selected.tracks.length === 0}
                          onClick={() => {
                            if (selected.tracks[0]) onStartRadio(selected.tracks[0]);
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
                            void navigator.clipboard?.writeText(selected.name).catch(() => {});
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
        </div>

        {/* Inline Edit Title / Cover */}
        {!isReadOnlyExternal && editing && onUpdatePlaylist && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const cleanName = editTitle.trim();
              if (!cleanName) return;
              onUpdatePlaylist(selected.id, {
                name: cleanName,
                artwork: editCover.trim() || undefined,
              });
              setEditing(false);
            }}
            className="glass-subtle rounded-2xl p-4 space-y-3 border border-white/10"
          >
            <div className="text-sm font-medium text-white">Edit Playlist</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                placeholder="Playlist title"
                className="min-h-[44px] px-3.5 rounded-xl bg-white/[0.06] border border-white/10 text-base text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-white/25"
              />
              <input
                type="url"
                value={editCover}
                onChange={(e) => setEditCover(e.target.value)}
                placeholder="Custom cover image URL (optional)"
                className="min-h-[44px] px-3.5 rounded-xl bg-white/[0.06] border border-white/10 text-base text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-white/25"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="min-h-[44px] px-5 rounded-xl bg-white text-[#0B0D12] text-sm font-semibold hover:bg-zinc-200 luma-press"
              >
                Save Changes
              </button>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="min-h-[44px] px-4 rounded-xl bg-white/[0.06] text-sm text-zinc-300 hover:bg-white/12 luma-press"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {/* Inline Add Tracks Search */}
        {!isReadOnlyExternal && showAddTracks && (
          <div className="glass-subtle rounded-2xl p-4 space-y-3 border border-white/10">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-white">Add songs to &ldquo;{selected.name}&rdquo;</span>
              <button
                type="button"
                onClick={() => setShowAddTracks(false)}
                className="min-w-[44px] min-h-[44px] -m-2 rounded-full text-zinc-400 hover:text-white flex items-center justify-center"
                aria-label="Close add tracks"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="relative">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={addQuery}
                onChange={(e) => setAddQuery(e.target.value)}
                placeholder="Search songs or artists to add..."
                className="w-full min-h-[44px] pl-10 pr-10 rounded-xl bg-white/[0.06] border border-white/10 text-base text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-white/25"
              />
              {addLoading && (
                <Loader2 className="w-4 h-4 animate-spin text-zinc-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
              )}
            </div>
            {addResults.length > 0 && (
              <div className="max-h-64 overflow-y-auto divide-y divide-white/[0.05]">
                {addResults.map((tr) => {
                  const alreadyIn = existingIds.has(tr.id);
                  return (
                    <div key={`add_${tr.id}`} className="flex items-center gap-3 py-2">
                      <Artwork src={tr.artwork} alt={tr.title} className="w-10 h-10 shrink-0" rounded="rounded-lg" />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium text-white truncate">{tr.title}</div>
                        <div className="text-xs text-zinc-400 truncate">{tr.artist}</div>
                      </div>
                      <button
                        type="button"
                        disabled={alreadyIn}
                        onClick={() => onAddToPlaylist(selected.id, tr)}
                        className="min-h-[44px] px-3.5 rounded-xl bg-white/[0.1] hover:bg-white/[0.18] disabled:opacity-45 text-xs font-medium text-white inline-flex items-center gap-1 shrink-0 luma-press"
                      >
                        {alreadyIn ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Plus className="w-3.5 h-3.5" />}
                        {alreadyIn ? 'Added' : 'Add'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {selected.tracks.length === 0 ? (
          <div className="glass-subtle rounded-2xl p-8 text-center text-sm text-zinc-400">
            {isReadOnlyExternal ? (
              'This playlist has no tracks yet.'
            ) : (
              <>
                This playlist is empty. Tap <span className="text-zinc-200 font-medium">Add Tracks</span> above or add songs from any track&apos;s menu.
              </>
            )}
          </div>
        ) : (
          <section>
            <TracklistTableHeader hasExtraAction={!isReadOnlyExternal} />
            <div className="space-y-0.5">
              {selected.tracks.map((track, idx) => (
                <TrackRow
                  key={`${track.id}_${idx}`}
                  track={track}
                  index={idx}
                  showAlbumColumn
                  isCurrent={currentTrack?.id === track.id}
                  isPlaying={isPlaying}
                  isLiked={likedIds.has(track.id)}
                  isOfflineSaved={offlineIds.has(track.id)}
                  playlists={playlists}
                  onPlay={() => onPlayQueue(selected.tracks, idx)}
                  onToggleLike={onToggleLike}
                  onAddToQueue={onAddToQueue}
                  onStartRadio={onStartRadio}
                  onArtistClick={onArtistClick}
                  onSaveOffline={onSaveOffline}
                  onAddToPlaylist={onAddToPlaylist}
                  extraAction={
                    isReadOnlyExternal ? undefined : (
                      <button
                        type="button"
                        onClick={() => onRemoveTrackFromPlaylist(selected.id, track.id)}
                        aria-label="Remove from playlist"
                        className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-zinc-500 hover:text-rose-400"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )
                  }
                />
              ))}
            </div>
          </section>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-10">
      <header>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-white">
          Playlists
        </h1>
        <p className="text-sm text-zinc-400 mt-1">
          Build custom collections or import from a Spotify or YouTube playlist link.
        </p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Create Playlist */}
        <form onSubmit={handleCreate} className="glass-subtle rounded-3xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-sm font-medium text-white">Create Playlist</div>
            <button
              type="button"
              onClick={() => setNewIsPublic((v) => !v)}
              aria-pressed={newIsPublic}
              className={`min-h-[36px] px-3 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 transition-colors luma-press ${
                newIsPublic
                  ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                  : 'bg-white/[0.06] border-white/10 text-zinc-300'
              }`}
            >
              {newIsPublic ? <Globe className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
              {newIsPublic ? 'Public' : 'Private'}
            </button>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Midnight Drives"
              className="flex-1 min-h-[44px] px-4 rounded-xl bg-white/[0.06] border border-white/10 text-base text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-white/25"
            />
            <button
              type="submit"
              className="min-h-[44px] px-4 rounded-xl bg-white text-[#0B0D12] text-sm font-medium inline-flex items-center gap-1.5 hover:bg-zinc-200 transition-colors shrink-0"
            >
              <Plus className="w-4 h-4" />
              Create
            </button>
          </div>
        </form>

        {/* Import Spotify / YouTube URL */}
        <form onSubmit={handleImport} className="glass-subtle rounded-3xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-medium text-white">
            <Link2 className="w-4 h-4 text-zinc-400" />
            Import from Spotify / YouTube
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <textarea
              rows={1}
              value={importInput}
              onChange={(e) => setImportInput(e.target.value)}
              placeholder="Paste playlist URL or one 'Song - Artist' per line"
              className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-white/[0.06] border border-white/10 text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-white/25 resize-none"
            />
            <button
              type="submit"
              disabled={importing}
              className="min-h-[44px] px-4 rounded-xl bg-white/12 border border-white/15 text-white text-sm font-medium inline-flex items-center justify-center gap-2 hover:bg-white/20 disabled:opacity-50 shrink-0"
            >
              {importing ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              {importing ? 'Matching...' : 'Import'}
            </button>
          </div>
          {importMsg && <p className="text-xs text-emerald-300">{importMsg}</p>}
          {importError && <p className="text-xs text-rose-300">{importError}</p>}
        </form>
      </div>

      {/* Matched Import Preview */}
      {importPreview && (
        <section className="glass-subtle rounded-3xl p-5 border border-white/10 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex-1 min-w-0 space-y-1">
              <div className="text-xs font-medium uppercase tracking-wider text-emerald-400">
                Import Preview · {importPreview.tracks.length}
                {importPreview.totalParsed ? ` / ${importPreview.totalParsed}` : ''} matched
              </div>
              <input
                type="text"
                value={importPreview.name}
                onChange={(e) =>
                  setImportPreview((prev) => (prev ? { ...prev, name: e.target.value } : null))
                }
                aria-label="Playlist name"
                className="w-full sm:max-w-sm min-h-[44px] px-3.5 rounded-xl bg-white/[0.06] border border-white/10 text-base font-medium text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-white/25"
              />
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setImportPreview(null)}
                className="min-h-[44px] px-4 rounded-xl bg-white/[0.06] hover:bg-white/12 text-sm text-zinc-300 inline-flex items-center gap-1.5 transition-colors"
              >
                <X className="w-4 h-4" />
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmImport}
                disabled={importPreview.tracks.length === 0}
                className="min-h-[44px] px-5 rounded-xl bg-white text-[#0B0D12] text-sm font-medium inline-flex items-center gap-1.5 hover:bg-zinc-200 disabled:opacity-50 transition-colors"
              >
                <Check className="w-4 h-4" />
                Save Playlist
              </button>
            </div>
          </div>

          <div className="max-h-72 overflow-y-auto divide-y divide-white/[0.05] pr-1">
            {importPreview.tracks.map((track, idx) => (
              <div
                key={`${track.id}_${idx}`}
                className="flex items-center gap-3 py-2 min-h-[56px]"
              >
                <Artwork
                  src={track.artwork}
                  alt={track.title}
                  className="w-11 h-11 shrink-0"
                  rounded="rounded-md"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-white truncate">{track.title}</div>
                  <div className="text-xs text-zinc-400 truncate">
                    {track.artist}
                    {track.source === 'jiosaavn' ? ' · Studio' : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setImportPreview((prev) =>
                      prev
                        ? {
                            ...prev,
                            tracks: prev.tracks.filter((_, i) => i !== idx),
                          }
                        : null
                    )
                  }
                  aria-label={`Remove ${track.title}`}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-zinc-500 hover:text-rose-400 hover:bg-white/[0.06] shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Playlist Grid */}
      {playlists.length === 0 ? (
        <div className="glass-subtle rounded-2xl p-10 text-center text-sm text-zinc-400">
          No playlists yet. Create one or paste a link above to import.
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
          {playlists.map((pl) => (
            <button
              key={pl.id}
              type="button"
              onClick={() => setSelectedId(pl.id)}
              className="group glass-subtle rounded-2xl p-3 text-left hover:bg-white/10 transition-colors"
            >
              <div className="relative mb-3">
                <Artwork
                  src={pl.tracks[0]?.artwork || pl.artwork}
                  alt={pl.name}
                  className="w-full aspect-square group-hover:scale-[1.02] transition-transform"
                  rounded="rounded-xl"
                />
                <span
                  title={pl.isPublic === false ? 'Private playlist' : 'Public playlist'}
                  className="absolute top-2 right-2 w-6 h-6 rounded-full bg-[#0B0D12]/80 border border-white/15 flex items-center justify-center"
                >
                  {pl.isPublic === false ? (
                    <Lock className="w-3 h-3 text-zinc-300" />
                  ) : (
                    <Globe className="w-3 h-3 text-emerald-300" />
                  )}
                </span>
              </div>
              <div className="text-sm font-medium text-white truncate">{pl.name}</div>
              <div className="text-xs text-zinc-400 mt-0.5 tabular-nums">
                {pl.tracks.length} {pl.tracks.length === 1 ? 'track' : 'tracks'}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
