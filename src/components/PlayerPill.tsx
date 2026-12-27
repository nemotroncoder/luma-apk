import { memo, useEffect, useRef, useState } from 'react';
import {
  Check,
  Headphones,
  Heart,
  ListMusic,
  Loader2,
  Maximize2,
  MessageSquareQuote,
  Pause,
  Play,
  Plus,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Speaker,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AmbientPalette } from '../lib/colorExtract';
import { formatTime } from '../lib/constants';
import { isAndroidNative } from '../lib/platform';
import { ArtistLinks } from './ArtistLinks';
import { playbackClock } from '../lib/playbackClock';
import { CHRISTMAS_MODE } from '../lib/seasonal';
import type { LoopMode, Track } from '../types/music';
import { Artwork } from './Artwork';
import { MiniEqualizer } from './MiniEqualizer';
import { usePlaylistPicker } from './modals/AddToPlaylistModal';

interface PlayerPillProps {
  track: Track | null;
  palette?: AmbientPalette;
  isPlaying: boolean;
  isResolving: boolean;
  isYouTubeFallback?: boolean;
  isLiked: boolean;
  volume: number;
  muted: boolean;
  jamActive: boolean;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  isShuffle?: boolean;
  loopMode?: LoopMode;
  onToggleShuffle?: () => void;
  onCycleLoop?: () => void;
  onSeek: (time: number) => void;
  onVolumeChange: (val: number) => void;
  onToggleMute: () => void;
  onToggleLike: () => void;
  onOpenNowPlaying: () => void;
  onOpenLyrics: () => void;
  onOpenQueue: () => void;
  onOpenJam: () => void;
  onArtistClick: (artist: string, artistId?: string) => void;
  outputDeviceId?: string;
  onSelectOutputDevice?: (
    deviceId: string
  ) => Promise<{ ok: boolean; reason?: 'unsupported' | 'youtube' | 'error'; message?: string }>;
}

/** Isolated scrubber subscribes directly to playbackClock so App never re-renders on tick */
function DesktopScrubber({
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
    <div className="w-full flex items-center gap-2.5">
      <span className="text-[11px] text-zinc-400 tabular-nums w-9 text-right">
        {formatTime(pos)}
      </span>
      <div className="group relative flex-1 h-5 flex items-center">
        <div className="relative w-full h-1 group-hover:h-[5px] rounded-full bg-white/[0.16] transition-all duration-150">
          <div
            className="absolute inset-y-0 left-0 rounded-full"
            style={{
              width: `${pct}%`,
              background: `linear-gradient(90deg, ${glowColor} 0%, #ffffff 100%)`,
              boxShadow: `0 0 10px ${glowColor}88`,
            }}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-white scale-0 opacity-0 group-hover:scale-125 group-hover:opacity-100 group-focus-within:scale-125 group-focus-within:opacity-100 transition-all duration-150"
            style={{
              left: `${pct}%`,
              boxShadow: `0 0 12px ${glowColor}, 0 2px 6px rgba(0,0,0,0.6)`,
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
          className="luma-scrubber-input absolute inset-0 w-full h-full"
          aria-label="Seek position"
        />
      </div>
      <span className="text-[11px] text-zinc-400 tabular-nums w-9">
        {formatTime(effective)}
      </span>
    </div>
  );
}

function MobileScrubber({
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
    <div
      className="flex md:hidden items-center gap-2 px-3 pt-1 pb-0.5"
      onTouchStart={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
    >
      <span className="text-[10px] text-zinc-400 tabular-nums w-8 text-right shrink-0">
        {formatTime(pos)}
      </span>
      <div className="group relative flex-1 h-6 flex items-center touch-none">
        <div className="relative w-full h-1 rounded-full bg-white/[0.16]">
          <div
            className="absolute inset-y-0 left-0 rounded-full"
            style={{
              width: `${pct}%`,
              background: `linear-gradient(90deg, ${glowColor} 0%, #ffffff 100%)`,
              boxShadow: `0 0 8px ${glowColor}77`,
            }}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-white group-active:scale-125 transition-transform duration-150"
            style={{
              left: `${pct}%`,
              boxShadow: `0 0 10px ${glowColor}, 0 1px 4px rgba(0,0,0,0.55)`,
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
          aria-label="Seek position"
        />
      </div>
      <span className="text-[10px] text-zinc-400 tabular-nums w-8 shrink-0">
        {formatTime(effective)}
      </span>
    </div>
  );
}

export const PlayerPill = memo(function PlayerPill({
  track,
  palette,
  isPlaying,
  isResolving,
  isYouTubeFallback = false,
  isLiked,
  volume,
  muted,
  jamActive,
  onTogglePlay,
  onPrev,
  onNext,
  isShuffle = false,
  loopMode = 'off',
  onToggleShuffle,
  onCycleLoop,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleLike,
  onOpenNowPlaying,
  onOpenLyrics,
  onOpenQueue,
  onOpenJam,
  onArtistClick,
  outputDeviceId = '',
  onSelectOutputDevice,
}: PlayerPillProps) {
  const [renderedTrack, setRenderedTrack] = useState<Track | null>(track);
  const [shown, setShown] = useState(Boolean(track));
  const [swipeX, setSwipeX] = useState(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const playlistPicker = usePlaylistPicker();

  const [outputMenuOpen, setOutputMenuOpen] = useState(false);
  const [outputDevices, setOutputDevices] = useState<MediaDeviceInfo[]>([]);
  const [hasNewOutputDevice, setHasNewOutputDevice] = useState(false);
  const [outputNotice, setOutputNotice] = useState<string | null>(null);
  const knownOutputIdsRef = useRef<Set<string> | null>(null);
  const outputPopoverRef = useRef<HTMLDivElement | null>(null);

  const supportsSinkId =
    !isAndroidNative &&
    typeof window !== 'undefined' &&
    typeof HTMLMediaElement !== 'undefined' &&
    typeof (HTMLMediaElement.prototype as HTMLMediaElement & { setSinkId?: unknown }).setSinkId === 'function';

  useEffect(() => {
    if (track) {
      setRenderedTrack(track);
      const raf = requestAnimationFrame(() => setShown(true));
      return () => cancelAnimationFrame(raf);
    }
    setShown(false);
    const timer = window.setTimeout(() => setRenderedTrack(null), 260);
    return () => clearTimeout(timer);
  }, [track]);

  useEffect(() => {
    if (!supportsSinkId) return;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    let cancelled = false;
    const refreshDevices = async (isDeviceChangeEvent = false) => {
      try {
        const all = await navigator.mediaDevices.enumerateDevices();
        if (cancelled) return;
        const outputs = all.filter((d) => d.kind === 'audiooutput');
        setOutputDevices(outputs);
        const nextIds = new Set(outputs.map((d) => d.deviceId));
        if (knownOutputIdsRef.current && isDeviceChangeEvent) {
          for (const id of nextIds) {
            if (!knownOutputIdsRef.current.has(id)) {
              setHasNewOutputDevice(true);
              break;
            }
          }
        }
        knownOutputIdsRef.current = nextIds;
      } catch {
        // Permissions or API unavailable
      }
    };
    void refreshDevices(false);
    const onDeviceChange = () => {
      void refreshDevices(true);
    };
    navigator.mediaDevices.addEventListener?.('devicechange', onDeviceChange);
    return () => {
      cancelled = true;
      navigator.mediaDevices.removeEventListener?.('devicechange', onDeviceChange);
    };
  }, []);

  useEffect(() => {
    if (!outputMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (outputPopoverRef.current && !outputPopoverRef.current.contains(e.target as Node)) {
        setOutputMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOutputMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [outputMenuOpen]);

  if (!renderedTrack) return null;

  const onPillTouchStart = (e: React.TouchEvent) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('input[type="range"], button')) {
      touchStartRef.current = null;
      return;
    }
    touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };
  const onPillTouchMove = (e: React.TouchEvent) => {
    if (!touchStartRef.current) return;
    const dx = e.touches[0].clientX - touchStartRef.current.x;
    const dy = e.touches[0].clientY - touchStartRef.current.y;
    if (Math.abs(dx) > Math.abs(dy)) {
      setSwipeX(Math.max(-90, Math.min(90, dx)));
    }
  };
  const onPillTouchEnd = (e: React.TouchEvent) => {
    if (!touchStartRef.current) return;
    const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
    const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
    if (dy < -42 && Math.abs(dx) < 50) {
      onOpenNowPlaying();
    } else if (dx < -55) {
      onNext();
    } else if (dx > 55) {
      onPrev();
    }
    setSwipeX(0);
    touchStartRef.current = null;
  };

  return (
    <div
      className="fixed left-2.5 right-2.5 z-40 pointer-events-none md:static md:left-auto md:right-auto md:bottom-auto md:shrink-0 md:w-full md:px-3 md:pb-3 md:pt-1"
      style={{
        bottom: 'calc(env(safe-area-inset-bottom, 0px) + 66px)',
        opacity: shown ? 1 : 0,
        transform: shown
          ? `translate3d(${swipeX}px, 0, 0)`
          : 'translate3d(0, 18px, 0)',
        transition:
          touchStartRef.current && swipeX !== 0
            ? 'none'
            : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease-out',
        willChange: 'transform, opacity',
      }}
    >
      <div
        data-luma-pill-wrap
        onTouchStart={onPillTouchStart}
        onTouchMove={onPillTouchMove}
        onTouchEnd={onPillTouchEnd}
        className={`relative mx-auto max-w-[1380px] rounded-[20px] md:rounded-3xl bg-[#0d1015]/90 backdrop-blur-lg border transition-shadow duration-500 ${
          CHRISTMAS_MODE
            ? 'border-rose-200/15 hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_20px_56px_rgba(0,0,0,0.62),0_0_26px_rgba(217,56,72,0.18)] shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_20px_56px_rgba(0,0,0,0.62),0_0_18px_rgba(217,56,72,0.1)]'
            : 'border-white/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_20px_56px_rgba(0,0,0,0.62)]'
        } ${
          shown ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
      >
        {/* Subtle GPU-composited dynamic ambient glow derived from cover art */}
        {(palette || CHRISTMAS_MODE) && (
          <div
            aria-hidden="true"
            className="absolute inset-0 overflow-hidden rounded-[20px] md:rounded-3xl pointer-events-none"
          >
            <div
              className="absolute inset-0"
              style={{
                background: CHRISTMAS_MODE
                  ? `radial-gradient(ellipse at 12% 50%, ${palette?.[0] || '#7f1d2d'}55 0%, transparent 52%), radial-gradient(ellipse at 50% 0%, rgba(217,56,72,0.16) 0%, transparent 58%), radial-gradient(ellipse at 88% 50%, rgba(254,243,199,0.12) 0%, transparent 55%)`
                  : `radial-gradient(ellipse at 12% 50%, ${palette![0]}66 0%, transparent 52%), radial-gradient(ellipse at 88% 50%, ${palette![2]}55 0%, transparent 55%)`,
                opacity: isPlaying ? 0.62 : 0.34,
                transition: 'opacity 600ms ease-out',
                willChange: 'opacity',
              }}
            />
          </div>
        )}
        <div className="relative z-10">
        <div className="px-2.5 sm:px-3 pt-2 pb-1 md:py-2 lg:px-5 lg:py-3 flex items-center gap-2 md:gap-3 lg:gap-6">
          {/* Left: Track Info */}
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 lg:w-[290px] lg:flex-none">
            <button
              type="button"
              onClick={onOpenNowPlaying}
              className="relative shrink-0 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded-xl"
              aria-label="Open full-screen player"
            >
              <Artwork
                src={renderedTrack.artwork}
                alt={renderedTrack.title}
                className="w-11 h-11 lg:w-12 lg:h-12"
                rounded="rounded-xl"
              />
              <span className="absolute inset-0 rounded-xl bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                <Maximize2 className="w-4 h-4 text-white" />
              </span>
            </button>

            <div className="min-w-0 flex-1" onClick={onOpenNowPlaying}>
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  className="block min-w-0 truncate text-left text-sm font-medium text-white"
                >
                  {renderedTrack.title}
                </button>
                <MiniEqualizer
                  playing={isPlaying}
                  color={palette?.[0] || 'var(--luma-accent)'}
                  label="Playback equalizer"
                />
              </div>
              <div className="flex items-center gap-1.5 min-w-0">
                <ArtistLinks
                  artists={renderedTrack.artist}
                  primaryArtistId={renderedTrack.artistId}
                  onArtistClick={onArtistClick}
                  className="block min-w-0 truncate text-left text-xs text-zinc-400"
                  linkClassName="hover:text-zinc-100 hover:underline cursor-pointer transition-colors"
                />
                {renderedTrack.source === 'local' ? (
                  <span
                    title="Playing local audio file"
                    className="inline-flex items-center px-1.5 py-[1px] rounded text-[9px] font-medium tracking-wide bg-white/[0.06] border border-white/[0.1] text-zinc-300 shrink-0"
                  >
                    Local
                  </span>
                ) : isYouTubeFallback || renderedTrack.source === 'youtube' ? (
                  <span
                    title="Active source: YouTube fallback"
                    className="inline-flex items-center gap-1 px-1.5 py-[1px] rounded text-[9px] font-medium tracking-wide bg-amber-500/12 border border-amber-400/25 text-amber-200 shrink-0"
                  >
                    <span className="w-1 h-1 rounded-full bg-amber-400" />
                    YouTube
                  </span>
                ) : (
                  <span
                    title={`Active source: ${renderedTrack.streamProvider || 'JioSaavn'}`}
                    className="inline-flex items-center gap-1 px-1.5 py-[1px] rounded text-[9px] font-medium tracking-wide bg-emerald-500/12 border border-emerald-400/25 text-emerald-200 shrink-0"
                  >
                    <span className="w-1 h-1 rounded-full bg-emerald-400" />
                    {renderedTrack.streamProvider || 'JioSaavn'}
                  </span>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={onToggleLike}
              className={`hidden sm:flex min-w-[36px] min-h-[36px] items-center justify-center rounded-full luma-press ${
                isLiked ? 'text-rose-400' : 'text-zinc-500 hover:text-zinc-200'
              }`}
              aria-label={isLiked ? 'Unlike song' : 'Like song'}
            >
              <Heart
                key={isLiked ? 'liked' : 'unliked'}
                className={`w-4 h-4 ${isLiked ? 'fill-rose-400 animate-heart-pop' : ''}`}
              />
            </button>
            {playlistPicker && (
              <button
                type="button"
                onClick={() => playlistPicker.openAddToPlaylist(renderedTrack)}
                title="Add to Playlist"
                aria-label="Add to Playlist"
                className="hidden sm:flex min-w-[36px] min-h-[36px] items-center justify-center rounded-full text-zinc-500 hover:text-white hover:bg-white/10 transition-colors luma-press"
              >
                <Plus className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Center: Desktop Transport + Isolated Scrubber */}
          <div className="hidden md:flex flex-col items-center flex-1 max-w-xl gap-1.5">
            <div className="flex items-center gap-2">
              {onToggleShuffle && (
                <button
                  type="button"
                  onClick={onToggleShuffle}
                  aria-pressed={isShuffle}
                  title={isShuffle ? 'Shuffle on' : 'Shuffle off'}
                  aria-label={isShuffle ? 'Disable shuffle' : 'Enable shuffle'}
                  className={`relative min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full transition-colors luma-press ${
                    isShuffle
                      ? 'text-emerald-300 bg-emerald-500/12'
                      : 'text-zinc-400 hover:text-white hover:bg-white/10'
                  }`}
                >
                  <Shuffle className="w-[15px] h-[15px]" />
                  {isShuffle && (
                    <span className="absolute bottom-1 w-1 h-1 rounded-full bg-emerald-400" />
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={onPrev}
                className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-full text-zinc-300 hover:text-white hover:bg-white/10 transition-colors"
                aria-label="Previous track"
              >
                <SkipBack className="w-[18px] h-[18px] fill-current" />
              </button>
              <button
                type="button"
                onClick={onTogglePlay}
                className="w-10 h-10 flex items-center justify-center rounded-full bg-white text-[#0B0D12] hover:scale-105 active:scale-95 transition-transform shadow-lg"
                aria-label={isResolving ? 'Loading' : isPlaying ? 'Pause' : 'Play'}
              >
                {isResolving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : isPlaying ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                )}
              </button>
              <button
                type="button"
                onClick={onNext}
                className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-full text-zinc-300 hover:text-white hover:bg-white/10 transition-colors"
                aria-label="Next track"
              >
                <SkipForward className="w-[18px] h-[18px] fill-current" />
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
                  className={`relative min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full transition-colors luma-press ${
                    loopMode === 'one'
                      ? 'text-emerald-300 bg-emerald-500/15'
                      : 'text-zinc-400 hover:text-white hover:bg-white/10'
                  }`}
                >
                  {loopMode === 'one' ? (
                    <Repeat1 className="w-[15px] h-[15px]" />
                  ) : (
                    <Repeat className="w-[15px] h-[15px]" />
                  )}
                  {loopMode === 'one' && (
                    <span className="absolute bottom-1 w-1 h-1 rounded-full bg-emerald-400" />
                  )}
                </button>
              )}
            </div>

            <DesktopScrubber
              fallbackDuration={track?.duration || 0}
              accentColor={palette?.[0]}
              onSeek={onSeek}
            />
          </div>

          {/* Mobile mini pill transport (Previous + Play/Pause + Next >=44px touch targets) */}
          <div className="flex md:hidden items-center gap-0 shrink-0">
            <button
              type="button"
              onClick={onPrev}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-zinc-200 active:bg-white/10 luma-press"
              aria-label="Previous track"
            >
              <SkipBack className="w-[18px] h-[18px] fill-current" />
            </button>
            <button
              type="button"
              onClick={onTogglePlay}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-white text-[#0B0D12] luma-press shadow-md"
              aria-label={isResolving ? 'Loading' : isPlaying ? 'Pause' : 'Play'}
            >
              {isResolving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>
            <button
              type="button"
              onClick={onNext}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-zinc-200 active:bg-white/10 luma-press"
              aria-label="Next track"
            >
              <SkipForward className="w-[18px] h-[18px] fill-current" />
            </button>
          </div>

          {/* Right: Desktop Quick Toggles + Volume */}
          <div className="hidden md:flex items-center justify-end gap-1 shrink-0">
            <button
              type="button"
              onClick={onOpenLyrics}
              title="Lyrics"
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
              aria-label="Open Lyrics"
            >
              <MessageSquareQuote className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onOpenQueue}
              title="Queue"
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
              aria-label="Open Queue"
            >
              <ListMusic className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onOpenJam}
              title="Jam with Friends"
              className={`min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full luma-press ${
                jamActive ? 'bg-white/16 text-white' : 'text-zinc-400 hover:text-white hover:bg-white/10'
              }`}
              aria-label="Open Jam session"
            >
              <Users className="w-4 h-4" />
            </button>

            <div className="relative" ref={outputPopoverRef}>
              <button
                type="button"
                onClick={() => {
                  const next = !outputMenuOpen;
                  setOutputMenuOpen(next);
                  if (next) {
                    setHasNewOutputDevice(false);
                    if (isAndroidNative) {
                      setOutputNotice(
                        "Use your phone's Bluetooth / Media Output panel to switch audio devices."
                      );
                      return;
                    }
                    setOutputNotice(
                      !supportsSinkId
                        ? 'Output switching requires Chromium (Chrome/Edge) or the desktop app.'
                        : isYouTubeFallback || renderedTrack.source === 'youtube'
                          ? 'Output switching requires a direct audio stream (not YouTube iframe) or the desktop app.'
                          : null
                    );
                    if (supportsSinkId) {
                      void navigator.mediaDevices
                        ?.enumerateDevices?.()
                        .then((all) => setOutputDevices(all.filter((d) => d.kind === 'audiooutput')))
                        .catch(() => {});
                    }
                  }
                }}
                title="Audio Output Device"
                aria-label="Select audio output device"
                aria-expanded={outputMenuOpen}
                className={`relative min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full transition-colors luma-press ${
                  outputMenuOpen
                    ? 'bg-white/16 text-white'
                    : 'text-zinc-400 hover:text-white hover:bg-white/10'
                }`}
              >
                <Headphones className="w-4 h-4" />
                {hasNewOutputDevice && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-[#0d1015]"
                  />
                )}
              </button>

              {outputMenuOpen && (
                <div
                  role="menu"
                  className="absolute bottom-full right-0 mb-3 w-72 rounded-2xl bg-[#12151E]/95 backdrop-blur-xl border border-white/12 shadow-[0_20px_56px_rgba(0,0,0,0.68)] p-2 z-50"
                >
                  <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-white/[0.08] mb-1">
                    <span className="text-xs font-semibold text-white">Audio Output</span>
                    {supportsSinkId && (
                      <span className="text-[10px] text-zinc-400 tabular-nums">
                        {outputDevices.length || 1} detected
                      </span>
                    )}
                  </div>

                  {!supportsSinkId ? (
                    <div className="mx-1 my-1 px-2.5 py-2.5 rounded-xl bg-white/[0.06] border border-white/[0.08] text-[12px] leading-snug text-zinc-200">
                      {isAndroidNative
                        ? "Use your phone's Bluetooth / Media Output panel to switch audio devices."
                        : 'Output switching requires Chromium (Chrome/Edge) or the desktop app.'}
                    </div>
                  ) : (
                    <>
                      {outputNotice && (
                        <div className="mx-1 mb-2 px-2.5 py-2 rounded-xl bg-amber-500/10 border border-amber-400/20 text-[11px] leading-snug text-amber-200">
                          {outputNotice}
                        </div>
                      )}

                      <div className="max-h-56 overflow-y-auto space-y-0.5">
                        {(outputDevices.length > 0
                          ? outputDevices
                          : ([{ deviceId: 'default', label: 'System Default Output', kind: 'audiooutput' }] as MediaDeviceInfo[])
                        ).map((dev, idx) => {
                          const activeId = outputDeviceId || 'default';
                          const isSelected =
                            dev.deviceId === activeId ||
                            (activeId === '' && (dev.deviceId === 'default' || idx === 0));
                          const label =
                            dev.label?.trim() ||
                            (dev.deviceId === 'default' ? 'System Default Output' : `Audio Output ${idx + 1}`);
                          return (
                            <button
                              key={dev.deviceId || `out-${idx}`}
                              type="button"
                              role="menuitem"
                              onClick={async () => {
                                if (!onSelectOutputDevice) return;
                                const res = await onSelectOutputDevice(dev.deviceId);
                                if (res.ok) {
                                  setOutputNotice(null);
                                  setOutputMenuOpen(false);
                                } else if (res.message) {
                                  setOutputNotice(res.message);
                                }
                              }}
                              className={`w-full min-h-[40px] px-2.5 py-2 rounded-xl flex items-center gap-2.5 text-left transition-colors ${
                                isSelected
                                  ? 'bg-emerald-500/15 text-emerald-200'
                                  : 'text-zinc-200 hover:bg-white/[0.08]'
                              }`}
                            >
                              <Speaker className="w-3.5 h-3.5 shrink-0 opacity-80" />
                              <span className="text-xs truncate flex-1">{label}</span>
                              {isSelected && <Check className="w-3.5 h-3.5 shrink-0 text-emerald-400" />}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5 ml-2 pl-2 border-l border-white/10">
              <button
                type="button"
                onClick={onToggleMute}
                className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-full text-zinc-400 hover:text-white transition-colors"
                aria-label={muted ? 'Unmute' : 'Mute'}
              >
                {muted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={muted ? 0 : volume}
                onChange={(e) => onVolumeChange(Number(e.target.value))}
                className="luma-range w-20"
                aria-label="Volume"
              />
            </div>
          </div>
        </div>
        <MobileScrubber
          fallbackDuration={renderedTrack.duration || 0}
          accentColor={palette?.[0]}
          onSeek={onSeek}
        />
        </div>
      </div>
    </div>
  );
});
