import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Download,
  Heart,
  ListMusic,
  Loader2,
  Moon,
  Pause,
  Play,
  Radio,
  Repeat,
  Repeat1,
  RotateCcw,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import type { AmbientPalette } from '../../lib/colorExtract';
import { formatTime } from '../../lib/constants';
import { ArtistLinks } from '../ArtistLinks';
import {
  clampLyricOffsetMs,
  loadLyricsOffsetMs,
  loadLyricsOffsetMsAsync,
  saveLyricsOffsetMs,
} from '../../lib/lyrics';
import { playbackClock } from '../../lib/playbackClock';
import type { LoopMode, LyricsResult, SleepTimerMode, Track } from '../../types/music';
import { Artwork } from '../Artwork';
import { AudioVisualizer } from '../AudioVisualizer';

interface NowPlayingOverlayProps {
  open: boolean;
  initialTab?: 'player' | 'lyrics';
  track: Track | null;
  isPlaying: boolean;
  isResolving: boolean;
  isYouTubeFallback?: boolean;
  isLiked: boolean;
  isOfflineSaved: boolean;
  palette: AmbientPalette;
  lyrics: LyricsResult | null;
  lyricsLoading: boolean;
  sleepTimer: SleepTimerMode;
  sleepRemainingSec: number | null;
  onClose: () => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  isShuffle?: boolean;
  loopMode?: LoopMode;
  onToggleShuffle?: () => void;
  onCycleLoop?: () => void;
  onSeek: (time: number) => void;
  onToggleLike: () => void;
  onSaveOffline: (track: Track) => void;
  onStartRadio: (track: Track) => void;
  onOpenQueue: () => void;
  onOpenStoryCard: (lyricLine?: string) => void;
  onChangeSleepTimer: (mode: SleepTimerMode) => void;
  onArtistClick: (artistName: string, artistId?: string) => void;
}

function SheetScrubber({
  fallbackDuration,
  accentColor,
  onSeek,
}: {
  fallbackDuration: number;
  accentColor?: string;
  onSeek: (t: number) => void;
}) {
  const [pos, setPos] = useState(playbackClock.getTime());
  const [dur, setDur] = useState(playbackClock.getDuration() || fallbackDuration);

  useEffect(() => {
    return playbackClock.subscribe((cur, total) => {
      setPos(cur);
      setDur(total > 0 ? total : fallbackDuration);
    });
  }, [fallbackDuration]);

  const effective = dur > 0 ? dur : fallbackDuration;
  const pct = effective > 0 ? Math.max(0, Math.min(100, (pos / effective) * 100)) : 0;
  const glowColor = accentColor || '#34d399';

  return (
    <div className="w-full mt-4">
      <div className="group relative w-full h-6 flex items-center">
        <div className="relative w-full h-[5px] group-hover:h-[6px] rounded-full bg-white/[0.18] transition-all duration-150">
          <div
            className="absolute inset-y-0 left-0 rounded-full"
            style={{
              width: `${pct}%`,
              background: `linear-gradient(90deg, ${glowColor} 0%, #ffffff 100%)`,
              boxShadow: `0 0 12px ${glowColor}99`,
            }}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-white scale-90 group-hover:scale-125 group-active:scale-125 transition-transform duration-150"
            style={{
              left: `${pct}%`,
              boxShadow: `0 0 14px ${glowColor}, 0 2px 6px rgba(0,0,0,0.6)`,
            }}
          />
        </div>
        <input
          type="range"
          min={0}
          max={effective || 100}
          step={0.5}
          value={Math.min(pos, effective || 100)}
          onChange={(e) => onSeek(Number(e.target.value))}
          className="luma-scrubber-input absolute inset-0 w-full h-full touch-none"
          aria-label="Seek"
        />
      </div>
      <div className="flex justify-between text-xs text-zinc-400 tabular-nums mt-1">
        <span>{formatTime(pos)}</span>
        <span>{formatTime(effective)}</span>
      </div>
    </div>
  );
}

function SyncedLyricsList({
  open,
  isPlaying,
  lyrics,
  offsetMs,
  userScrolling,
  selectedLyric,
  onSelectLyric,
  onSeek,
}: {
  open: boolean;
  isPlaying: boolean;
  lyrics: LyricsResult;
  offsetMs: number;
  userScrolling: boolean;
  selectedLyric: string;
  onSelectLyric: (t: string) => void;
  onSeek: (time: number) => void;
}) {
  const [activeIdx, setActiveIdx] = useState(-1);
  const activeLineRef = useRef<HTMLButtonElement>(null);
  const lastIdxRef = useRef(-1);

  const syncedLines = lyrics.synced;

  // High-accuracy requestAnimationFrame sync loop (active ONLY when lyrics open & playing)
  useEffect(() => {
    if (!open || syncedLines.length === 0) return;

    const computeIndex = (currentTime: number) => {
      const effectiveTime = currentTime - offsetMs / 1000;
      const target = effectiveTime + 0.08;
      let idx = -1;
      for (let i = 0; i < syncedLines.length; i++) {
        if (syncedLines[i].time <= target) idx = i;
        else break;
      }
      return idx;
    };

    const syncNow = () => {
      const idx = computeIndex(playbackClock.getTime());
      if (idx !== lastIdxRef.current) {
        lastIdxRef.current = idx;
        setActiveIdx(idx);
      }
    };

    syncNow();
    if (!isPlaying) return;

    let rafId = 0;
    const tick = () => {
      syncNow();
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [open, isPlaying, syncedLines, offsetMs]);

  useEffect(() => {
    if (open && !userScrolling && activeLineRef.current) {
      activeLineRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeIdx, open, userScrolling]);

  if (syncedLines.length > 0) {
    return (
      <>
        {syncedLines.map((line, i) => {
          const isActive = i === activeIdx;
          const isSelected = selectedLyric === line.text;
          return (
            <button
              key={`${line.time}_${i}`}
              ref={isActive ? activeLineRef : undefined}
              type="button"
              onClick={() => {
                onSelectLyric(line.text);
                onSeek(Math.max(0, line.time + offsetMs / 1000));
              }}
              className={`block w-full text-left font-display text-2xl sm:text-3xl font-semibold leading-snug transition-all duration-200 ${
                isActive
                  ? 'text-white scale-[1.01] origin-left'
                  : isSelected
                    ? 'text-zinc-200'
                    : 'text-white/35 hover:text-white/75'
              }`}
            >
              {line.text}
            </button>
          );
        })}
        {activeIdx >= syncedLines.length - 1 && (
          <div className="pt-4 text-xs tracking-wide text-zinc-400/80 select-none">
            ♪ Instrumental · Playing to end of track
          </div>
        )}
      </>
    );
  }

  const plainLines = lyrics.plain.split(/\r?\n/).filter((l) => l.trim());
  return (
    <>
      {plainLines.map((line, i) => (
        <button
          key={i}
          type="button"
          onClick={() => onSelectLyric(line)}
          className={`block w-full text-left font-display text-xl sm:text-2xl font-medium leading-relaxed transition-colors ${
            selectedLyric === line ? 'text-white' : 'text-white/70 hover:text-white'
          }`}
        >
          {line}
        </button>
      ))}
    </>
  );
}

export function NowPlayingOverlay({
  open,
  initialTab = 'player',
  track,
  isPlaying,
  isResolving,
  isYouTubeFallback = false,
  isLiked,
  isOfflineSaved,
  palette,
  lyrics,
  lyricsLoading,
  sleepTimer,
  sleepRemainingSec,
  onClose,
  onTogglePlay,
  onPrev,
  onNext,
  isShuffle = false,
  loopMode = 'off',
  onToggleShuffle,
  onCycleLoop,
  onSeek,
  onToggleLike,
  onSaveOffline,
  onStartRadio,
  onOpenQueue,
  onOpenStoryCard,
  onChangeSleepTimer,
  onArtistClick,
}: NowPlayingOverlayProps) {
  const [mobileTab, setMobileTab] = useState<'player' | 'lyrics'>(initialTab);
  const [showSleepMenu, setShowSleepMenu] = useState(false);
  const [selectedLyric, setSelectedLyric] = useState('');
  const [lyricOffsetMs, setLyricOffsetMs] = useState(0);
  const [isAutoOffset, setIsAutoOffset] = useState(false);
  const [offsetLookupDoneForId, setOffsetLookupDoneForId] = useState<string | null>(null);
  const hasSavedOffsetRef = useRef(false);
  const [liveDurationSec, setLiveDurationSec] = useState(0);
  const [userScrollingLyrics, setUserScrollingLyrics] = useState(false);
  const scrollPauseTimerRef = useRef<number | null>(null);

  // Drag-down sheet minimize gesture state (GPU transform only)
  const [dragY, setDragY] = useState(0);
  const dragStartYRef = useRef<number | null>(null);

  // Horizontal swipe on album art to skip/prev track
  const [artSwipeX, setArtSwipeX] = useState(0);
  const artStartXRef = useRef<number | null>(null);

  useEffect(() => {
    if (open) {
      setMobileTab(initialTab);
      setDragY(0);
      setArtSwipeX(0);
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // Load saved lyricOffsetMs (localStorage synchronously -> IndexedDB -> Supabase luma_track_cache)
  useEffect(() => {
    setSelectedLyric('');
    setIsAutoOffset(false);
    hasSavedOffsetRef.current = false;
    setLiveDurationSec(0);

    if (!track) {
      setLyricOffsetMs(0);
      setOffsetLookupDoneForId(null);
      return;
    }

    const activeId = track.id;
    const syncSaved = loadLyricsOffsetMs(track);
    if (syncSaved !== null) {
      hasSavedOffsetRef.current = true;
      setLyricOffsetMs(syncSaved);
      setOffsetLookupDoneForId(activeId);
      return;
    }

    setLyricOffsetMs(0);
    setOffsetLookupDoneForId(null);
    let cancelled = false;
    void loadLyricsOffsetMsAsync(track).then((found) => {
      if (cancelled) return;
      if (found !== null) {
        hasSavedOffsetRef.current = true;
        setLyricOffsetMs(found);
        setIsAutoOffset(false);
      }
      setOffsetLookupDoneForId(activeId);
    });
    return () => {
      cancelled = true;
    };
  }, [track?.id, track?.youtubeId]);

  // Apply live Realtime lyrics offset adjustments from other devices
  useEffect(() => {
    if (!track) return;
    const activeKey = track.youtubeId ? `yt:${track.youtubeId}` : `id:${track.id}`;
    const onRemoteOffset = (ev: Event) => {
      const detail = (ev as CustomEvent<{ trackKey?: string; offsetMs?: number }>).detail;
      if (!detail?.trackKey || typeof detail.offsetMs !== 'number') return;
      if (detail.trackKey === activeKey || detail.trackKey === `id:${track.id}`) {
        hasSavedOffsetRef.current = true;
        setIsAutoOffset(false);
        setLyricOffsetMs(detail.offsetMs);
      }
    };
    window.addEventListener('luma:lyric-offset-updated', onRemoteOffset);
    return () => window.removeEventListener('luma:lyric-offset-updated', onRemoteOffset);
  }, [track?.id, track?.youtubeId]);

  // Capture live playback duration for YouTube tracks (initial search metadata can be 0s)
  useEffect(() => {
    if (!track) return;
    const currentDur = playbackClock.getDuration() || track.duration || 0;
    if (currentDur > 0) {
      setLiveDurationSec(currentDur);
      return;
    }
    const unsub = playbackClock.subscribe((_cur, total) => {
      if (total > 0) {
        setLiveDurationSec(total);
        unsub();
      }
    });
    return unsub;
  }, [track?.id, track?.duration]);

  // Auto-detect duration mismatch (> 3s and <= 45s vs LRCLIB duration) and pre-apply estimated initial offset
  useEffect(() => {
    if (!track || hasSavedOffsetRef.current) return;
    if (offsetLookupDoneForId !== track.id) return;
    if (!lyrics || lyrics.synced.length === 0 || !lyrics.duration) return;
    const audioDur = liveDurationSec || track.duration || 0;
    if (audioDur <= 0) return;

    const diffSec = audioDur - lyrics.duration;
    if (Math.abs(diffSec) > 3 && Math.abs(diffSec) <= 45) {
      const suggestedMs = clampLyricOffsetMs(diffSec * 1000);
      setLyricOffsetMs(suggestedMs);
      setIsAutoOffset(true);
    }
  }, [track, lyrics, liveDurationSec, offsetLookupDoneForId]);

  useEffect(() => {
    return () => {
      if (scrollPauseTimerRef.current) clearTimeout(scrollPauseTimerRef.current);
    };
  }, []);

  const pauseAutoScroll = () => {
    setUserScrollingLyrics(true);
    if (scrollPauseTimerRef.current) clearTimeout(scrollPauseTimerRef.current);
    scrollPauseTimerRef.current = window.setTimeout(() => {
      setUserScrollingLyrics(false);
    }, 3000);
  };

  const nudgeLyricsMs = (deltaMs: number) => {
    if (!track) return;
    const next = clampLyricOffsetMs(lyricOffsetMs + deltaMs);
    hasSavedOffsetRef.current = true;
    setIsAutoOffset(false);
    setLyricOffsetMs(next);
    saveLyricsOffsetMs(track, next);
  };

  const resetLyricsOffset = () => {
    if (!track) return;
    hasSavedOffsetRef.current = true;
    setIsAutoOffset(false);
    setLyricOffsetMs(0);
    saveLyricsOffsetMs(track, 0);
  };

  if (!open || !track) return null;

  const shareText =
    selectedLyric ||
    (lyrics?.synced[0]?.text ?? '') ||
    (lyrics?.plain.split(/\r?\n/).find((l) => l.trim()) ?? '');

  // Sheet vertical drag handlers (attached to header/handle)
  const onSheetTouchStart = (e: React.TouchEvent) => {
    dragStartYRef.current = e.touches[0].clientY;
  };
  const onSheetTouchMove = (e: React.TouchEvent) => {
    if (dragStartYRef.current === null) return;
    const dy = e.touches[0].clientY - dragStartYRef.current;
    if (dy > 0) setDragY(dy);
  };
  const onSheetTouchEnd = () => {
    if (dragY > 90) {
      onClose();
    }
    setDragY(0);
    dragStartYRef.current = null;
  };

  // Album art horizontal swipe handlers (next / prev)
  const onArtTouchStart = (e: React.TouchEvent) => {
    artStartXRef.current = e.touches[0].clientX;
  };
  const onArtTouchMove = (e: React.TouchEvent) => {
    if (artStartXRef.current === null) return;
    const dx = e.touches[0].clientX - artStartXRef.current;
    setArtSwipeX(Math.max(-110, Math.min(110, dx)));
  };
  const onArtTouchEnd = () => {
    if (artSwipeX < -65) onNext();
    else if (artSwipeX > 65) onPrev();
    setArtSwipeX(0);
    artStartXRef.current = null;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col overflow-hidden overflow-x-hidden bg-[#0B0D12] animate-sheet-up"
      style={{
        height: '100dvh',
        transform: dragY > 0 ? `translate3d(0, ${dragY}px, 0)` : undefined,
        opacity: dragY > 0 ? Math.max(0.55, 1 - dragY / 500) : 1,
        transition: dragStartYRef.current !== null ? 'none' : 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease',
      }}
    >
      {/* Pure GPU radial backdrop matching macOS glass */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: `radial-gradient(circle at 22% 18%, ${palette[0]}cc 0%, transparent 58%), radial-gradient(circle at 82% 78%, ${palette[2]}cc 0%, transparent 62%), radial-gradient(circle at 50% 50%, ${palette[1]}88 0%, #0B0D12 100%)`,
        }}
      />

      {/* Sticky Top Header with Back/Collapse chevron + Share */}
      <div
        className="sticky top-0 relative z-10 shrink-0 px-4 sm:px-6 pt-[max(env(safe-area-inset-top),16px)] pb-2 touch-none"
        onTouchStart={onSheetTouchStart}
        onTouchMove={onSheetTouchMove}
        onTouchEnd={onSheetTouchEnd}
      >
        <div className="lg:hidden w-10 h-1 rounded-full bg-white/30 mx-auto mb-2" />
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] px-2 rounded-full hover:bg-white/10 text-zinc-200 flex items-center gap-1.5 luma-press"
            aria-label="Back to Luma"
          >
            <ChevronDown className="w-6 h-6" />
            <span className="hidden sm:inline text-xs font-medium text-zinc-300">Back</span>
          </button>

          <div className="lg:hidden flex items-center gap-1 p-1 rounded-full bg-white/10">
            <button
              type="button"
              onClick={() => setMobileTab('player')}
              className={`px-4 py-1.5 rounded-full text-xs font-medium transition-colors ${
                mobileTab === 'player' ? 'bg-white text-[#0B0D12]' : 'text-zinc-200'
              }`}
            >
              Playing
            </button>
            <button
              type="button"
              onClick={() => setMobileTab('lyrics')}
              className={`px-4 py-1.5 rounded-full text-xs font-medium transition-colors ${
                mobileTab === 'lyrics' ? 'bg-white text-[#0B0D12]' : 'text-zinc-200'
              }`}
            >
              Lyrics
            </button>
          </div>

          <div className="hidden lg:block text-xs text-zinc-300">Now Playing</div>

          <button
            type="button"
            onClick={() => onOpenStoryCard(shareText)}
            className="min-w-[44px] min-h-[44px] rounded-full hover:bg-white/10 text-zinc-200 flex items-center justify-center luma-press"
            aria-label="Share story card"
          >
            <Share2 className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Main Split Content (fits cleanly inside 100dvh without clipping) */}
      <div className="relative z-10 flex-1 min-h-0 px-4 sm:px-10 lg:px-16 pb-[max(env(safe-area-inset-bottom),16px)] pt-1 max-w-[1360px] w-full mx-auto grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-14 items-center overflow-hidden">
        {/* Left: Responsive Artwork & Transport */}
        <div
          className={`${mobileTab === 'lyrics' ? 'hidden lg:flex' : 'flex'} flex-col items-center lg:items-start justify-center w-full max-w-md mx-auto min-h-0`}
        >
          <div
            onTouchStart={onArtTouchStart}
            onTouchMove={onArtTouchMove}
            onTouchEnd={onArtTouchEnd}
            style={{
              transform: `translate3d(${artSwipeX}px, 0, 0) scale(${isPlaying ? 1 : 0.95})`,
              transition: artStartXRef.current !== null ? 'none' : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
              willChange: 'transform',
            }}
            className="touch-pan-y select-none max-w-full"
          >
            <Artwork
              src={track.artwork}
              alt={track.title}
              className="max-h-[38vh] md:max-h-[42vh] max-w-[calc(100vw-32px)] aspect-square w-auto shadow-[0_28px_80px_rgba(0,0,0,0.6)] border border-white/[0.14]"
              rounded="rounded-3xl"
            />
          </div>
          <p className="lg:hidden text-[11px] text-zinc-500 mt-1.5">
            Swipe art to skip · Pull down to minimize
          </p>

          <div className="w-full mt-4 lg:mt-5 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <h2 className="font-display text-xl sm:text-2xl font-semibold text-white truncate">
                {track.title}
              </h2>
              <div className="flex items-center gap-2 min-w-0 mt-0.5">
                <ArtistLinks
                  artists={track.artist}
                  primaryArtistId={track.artistId}
                  onArtistClick={(name, id) => {
                    onClose();
                    onArtistClick(name, id);
                  }}
                  className="text-sm sm:text-base text-zinc-300 truncate block min-w-0"
                  linkClassName="hover:text-white hover:underline cursor-pointer transition-colors"
                />
                {track.source === 'local' ? (
                  <span
                    title="Playing local audio file"
                    className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-medium tracking-wide bg-white/[0.06] border border-white/[0.1] text-zinc-300 shrink-0"
                  >
                    Local
                  </span>
                ) : isYouTubeFallback || track.source === 'youtube' ? (
                  <span
                    title="Active source: YouTube fallback"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium tracking-wide bg-amber-500/12 border border-amber-400/25 text-amber-200 shrink-0"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                    YouTube
                  </span>
                ) : (
                  <span
                    title={`Active source: ${track.streamProvider || 'JioSaavn'}`}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium tracking-wide bg-emerald-500/12 border border-emerald-400/25 text-emerald-200 shrink-0"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                    {track.streamProvider || 'JioSaavn'}
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={onToggleLike}
              className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full shrink-0 luma-press ${
                isLiked ? 'text-rose-400 bg-white/10' : 'text-zinc-300 hover:bg-white/10'
              }`}
              aria-label={isLiked ? 'Unlike' : 'Like'}
            >
              <Heart
                key={isLiked ? 'liked' : 'unliked'}
                className={`w-5 h-5 ${isLiked ? 'fill-rose-400 animate-heart-pop' : ''}`}
              />
            </button>
          </div>

          <AudioVisualizer
            isPlaying={isPlaying}
            palette={palette}
            variant="bars"
            barCount={34}
            className="w-full h-9 mt-3 opacity-90"
          />

          <SheetScrubber
            fallbackDuration={track.duration || 0}
            accentColor={palette[0]}
            onSeek={onSeek}
          />

          {/* Primary Transport */}
          <div className="w-full flex items-center justify-center gap-4 sm:gap-6 mt-4">
            {onToggleShuffle && (
              <button
                type="button"
                onClick={onToggleShuffle}
                aria-pressed={isShuffle}
                aria-label={isShuffle ? 'Disable shuffle' : 'Enable shuffle'}
                title={isShuffle ? 'Shuffle on' : 'Shuffle off'}
                className={`relative min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full transition-colors luma-press ${
                  isShuffle
                    ? 'text-emerald-300 bg-emerald-500/15'
                    : 'text-zinc-300 hover:text-white hover:bg-white/10'
                }`}
              >
                <Shuffle className="w-[18px] h-[18px]" />
                {isShuffle && (
                  <span className="absolute bottom-1.5 w-1 h-1 rounded-full bg-emerald-400" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onPrev}
              className="min-w-[48px] min-h-[48px] flex items-center justify-center rounded-full text-zinc-200 hover:text-white hover:bg-white/10 transition-colors"
              aria-label="Previous"
            >
              <SkipBack className="w-6 h-6 fill-current" />
            </button>
            <button
              type="button"
              onClick={onTogglePlay}
              className="w-16 h-16 flex items-center justify-center rounded-full bg-white text-[#0B0D12] hover:scale-105 active:scale-95 transition-transform shadow-2xl"
              aria-label={isResolving ? 'Loading' : isPlaying ? 'Pause' : 'Play'}
            >
              {isResolving ? (
                <Loader2 className="w-6 h-6 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-7 h-7 fill-current" />
              ) : (
                <Play className="w-7 h-7 fill-current ml-1" />
              )}
            </button>
            <button
              type="button"
              onClick={onNext}
              className="min-w-[48px] min-h-[48px] flex items-center justify-center rounded-full text-zinc-200 hover:text-white hover:bg-white/10 transition-colors"
              aria-label="Next"
            >
              <SkipForward className="w-6 h-6 fill-current" />
            </button>
            {onCycleLoop && (
              <button
                type="button"
                onClick={onCycleLoop}
                aria-pressed={loopMode === 'one'}
                title={
                  loopMode === 'one'
                    ? 'Single-track loop ON (click to turn off)'
                    : 'Repeat current track'
                }
                aria-label={
                  loopMode === 'one'
                    ? 'Single-track loop active'
                    : 'Repeat current track'
                }
                className={`relative min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full transition-colors luma-press ${
                  loopMode === 'one'
                    ? 'text-emerald-300 bg-emerald-500/15'
                    : 'text-zinc-300 hover:text-white hover:bg-white/10'
                }`}
              >
                {loopMode === 'one' ? (
                  <Repeat1 className="w-[18px] h-[18px]" />
                ) : (
                  <Repeat className="w-[18px] h-[18px]" />
                )}
                {loopMode === 'one' && (
                  <span className="absolute bottom-1.5 w-1 h-1 rounded-full bg-emerald-400" />
                )}
              </button>
            )}
          </div>

          {/* Utility Row */}
          <div className="w-full mt-5 flex items-center justify-between text-zinc-300 relative">
            <button
              type="button"
              onClick={() => onStartRadio(track)}
              className="min-w-[44px] min-h-[44px] rounded-full hover:bg-white/10 flex items-center justify-center"
              title="Radio from Song"
              aria-label="Start Radio"
            >
              <Radio className="w-4 h-4" />
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setShowSleepMenu((s) => !s)}
                className={`min-h-[44px] px-3 rounded-full hover:bg-white/10 inline-flex items-center gap-1.5 text-xs ${
                  sleepTimer !== 'off' ? 'text-amber-300 bg-amber-500/15' : 'text-zinc-300'
                }`}
                aria-label="Sleep Timer"
              >
                <Moon className="w-4 h-4" />
                {sleepTimer === 'track'
                  ? 'End'
                  : sleepRemainingSec !== null
                    ? formatTime(sleepRemainingSec)
                    : null}
              </button>

              {showSleepMenu && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setShowSleepMenu(false)} />
                  <div className="absolute bottom-12 left-1/2 -translate-x-1/2 z-50 w-44 glass-pill rounded-2xl p-1.5 shadow-2xl">
                    {(
                      [
                        ['off', 'Off'],
                        ['15', '15 minutes'],
                        ['30', '30 minutes'],
                        ['45', '45 minutes'],
                        ['60', '60 minutes'],
                        ['track', 'End of track'],
                      ] as Array<[SleepTimerMode, string]>
                    ).map(([m, label]) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          onChangeSleepTimer(m);
                          setShowSleepMenu(false);
                        }}
                        className={`w-full px-3 py-2.5 rounded-xl text-xs text-left transition-colors ${
                          sleepTimer === m ? 'bg-white text-[#0B0D12] font-medium' : 'text-zinc-200 hover:bg-white/10'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => onSaveOffline(track)}
              className={`min-w-[44px] min-h-[44px] rounded-full hover:bg-white/10 flex items-center justify-center ${
                isOfflineSaved ? 'text-emerald-300' : ''
              }`}
              title={isOfflineSaved ? 'Saved Offline' : 'Save Offline'}
              aria-label="Save Offline"
            >
              <Download className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onOpenQueue}
              className="min-w-[44px] min-h-[44px] rounded-full hover:bg-white/10 flex items-center justify-center"
              title="Queue"
              aria-label="Queue"
            >
              <ListMusic className="w-4 h-4" />
            </button>
          </div>

          {/* Mobile expandable Lyrics preview card */}
          <button
            type="button"
            onClick={() => setMobileTab('lyrics')}
            className="lg:hidden w-full mt-3 rounded-2xl bg-white/[0.08] backdrop-blur-md border border-white/[0.1] p-3.5 text-left luma-press"
          >
            <div className="flex items-center justify-between text-[11px] font-medium text-zinc-300 mb-1">
              <span>Lyrics</span>
              <span className="text-zinc-400">Tap to expand</span>
            </div>
            <p className="font-display text-sm text-white/90 line-clamp-2 leading-snug">
              {lyricsLoading
                ? 'Loading lyrics...'
                : lyrics?.synced?.[0]?.text ||
                  lyrics?.plain?.split(/\r?\n/).find((l) => l.trim()) ||
                  'Tap to view synced lyrics'}
            </p>
          </button>
        </div>

        {/* Right: Clean Independently Scrollable Synced Lyrics (no Edit button) */}
        <div
          className={`${
            mobileTab === 'player' ? 'hidden lg:flex' : 'flex'
          } flex-col min-h-0 h-full w-full overflow-hidden`}
        >
          <div className="flex items-center justify-between mb-3 shrink-0">
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <span>
                {lyrics
                  ? lyrics.synced.length > 0
                    ? `Synced · ${lyrics.source}`
                    : lyrics.autoGenerated
                      ? 'Lyrics'
                      : `Lyrics · ${lyrics.source}`
                  : 'Lyrics'}
              </span>
              {lyrics?.autoGenerated && (
                <span className="px-2 py-0.5 rounded-full bg-white/[0.08] border border-white/10 text-[10px] text-zinc-300">
                  Auto-generated
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {lyrics && lyrics.synced.length > 0 && (
                <div className="flex items-center gap-0.5 bg-white/[0.07] backdrop-blur-md rounded-full px-1.5 py-0.5 border border-white/[0.12]">
                  <button
                    type="button"
                    onClick={() => nudgeLyricsMs(-500)}
                    className="px-1.5 py-1 text-[11px] text-zinc-300 hover:text-white rounded-full transition-colors luma-press"
                    title="Shift lyrics 0.5s earlier"
                    aria-label="Lyrics minus 0.5 seconds"
                  >
                    -0.5s
                  </button>
                  <span
                    className={`inline-flex items-center gap-1 text-[10px] tabular-nums px-1.5 py-0.5 rounded-full ${
                      isAutoOffset
                        ? 'text-emerald-300 bg-emerald-400/10'
                        : lyricOffsetMs !== 0
                          ? 'text-white bg-white/[0.08]'
                          : 'text-zinc-400'
                    }`}
                    title={
                      isAutoOffset
                        ? 'Auto-detected intro offset — nudge to fine-tune & save'
                        : 'Current lyrics sync offset'
                    }
                  >
                    {isAutoOffset && <span className="w-1 h-1 rounded-full bg-emerald-300" />}
                    {lyricOffsetMs > 0
                      ? `+${(lyricOffsetMs / 1000).toFixed(1)}s`
                      : `${(lyricOffsetMs / 1000).toFixed(1)}s`}
                  </span>
                  <button
                    type="button"
                    onClick={() => nudgeLyricsMs(500)}
                    className="px-1.5 py-1 text-[11px] text-zinc-300 hover:text-white rounded-full transition-colors luma-press"
                    title="Shift lyrics 0.5s later"
                    aria-label="Lyrics plus 0.5 seconds"
                  >
                    +0.5s
                  </button>
                  <button
                    type="button"
                    onClick={resetLyricsOffset}
                    className="p-1 text-zinc-400 hover:text-white rounded-full transition-colors luma-press"
                    title="Reset lyrics offset to 0.0s"
                    aria-label="Reset lyrics sync offset"
                  >
                    <RotateCcw className="w-3 h-3" />
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={() => onOpenStoryCard(shareText)}
                className="text-xs text-zinc-200 hover:text-white underline underline-offset-4 luma-press"
              >
                Share Card
              </button>
            </div>
          </div>

          <div
            onWheel={pauseAutoScroll}
            onTouchStart={pauseAutoScroll}
            className="min-h-0 flex-1 overflow-y-auto no-scrollbar pr-2 space-y-5 py-6"
          >
            {lyricsLoading ? (
              <div className="space-y-4">
                {Array.from({ length: 7 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-7 rounded-lg luma-skeleton"
                    style={{ width: `${55 + ((i * 19) % 38)}%` }}
                  />
                ))}
              </div>
            ) : lyrics?.instrumental ? (
              <p className="font-display text-2xl text-zinc-300">Instrumental track</p>
            ) : lyrics && (lyrics.synced.length > 0 || lyrics.plain) ? (
              <SyncedLyricsList
                open={open}
                isPlaying={isPlaying}
                lyrics={lyrics}
                offsetMs={lyricOffsetMs}
                userScrolling={userScrollingLyrics}
                selectedLyric={selectedLyric}
                onSelectLyric={setSelectedLyric}
                onSeek={onSeek}
              />
            ) : (
              <p className="font-display text-xl text-zinc-400">
                No lyrics available for this track.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
