import { memo, useEffect, useMemo, useState } from 'react';
import { Clock, CloudOff, Play, RefreshCw, Shuffle } from 'lucide-react';
import {
  getArtistInitials,
  getCachedArtistImage,
  normalizeArtistKey,
  resolveArtistImagesBatch,
} from '../../lib/artistImages';
import {
  DAYLIST_BACKDROP,
  getSizedArtworkUrl,
  getTrackArtwork,
  isValidOfficialAlbum,
  isValidOfficialTrack,
  isValidOriginalTrack,
  SEED_ONBOARDING_ARTISTS,
} from '../../lib/constants';
import { isSafeAvatarUrl } from '../../lib/social';
import type { AlbumSummary, ArtistSummary, DaylistData, MixDetail, PlayEvent, Playlist, Track } from '../../types/music';
import { Artwork } from '../Artwork';
import { SearchSkeletonList } from '../GlassSkeletons';
import { MiniEqualizer } from '../MiniEqualizer';
import { TrackRow } from '../TrackRow';

type HomeFilter = 'all' | 'music' | 'daylist' | 'offline';
type VibeFilter = 'all' | 'soft_rock' | 'late_night' | 'chill_hindi' | 'focus' | 'workout';

const VIBE_OPTIONS: Array<{ id: VibeFilter; label: string; keywords: string[] }> = [
  { id: 'all', label: 'All Vibes', keywords: [] },
  { id: 'soft_rock', label: 'Soft Rock', keywords: ['rock', 'indie', 'acoustic', 'guitar', 'classic', 'pop', 'ballad'] },
  { id: 'late_night', label: 'Late Night', keywords: ['night', 'lofi', 'lo-fi', 'chill', 'sad', 'dream', 'midnight', 'ambient', 'slow', 'sleep'] },
  { id: 'chill_hindi', label: 'Chill Hindi', keywords: ['hindi', 'bollywood', 'arijit', 'romantic', 'love', 'sufi', 'melody', 'punjabi', 'kishore', 'lata', 'rahman'] },
  { id: 'focus', label: 'Focus', keywords: ['focus', 'study', 'instrumental', 'calm', 'piano', 'ambient', 'lofi', 'peace'] },
  { id: 'workout', label: 'Workout', keywords: ['workout', 'gym', 'party', 'dance', 'energy', 'hip', 'rap', 'edm', 'pump', 'high'] },
];

function scoreVibeMatch(text: string, keywords: string[]): number {
  if (keywords.length === 0) return 0;
  const lower = text.toLowerCase();
  let score = 0;
  for (const kw of keywords) {
    if (lower.includes(kw)) score += 1;
  }
  return score;
}

interface HomeViewProps {
  displayName: string;
  avatarUrl?: string;
  accentColor?: string;
  isLoggedIn?: boolean;
  onAvatarClick?: () => void;
  daylist: DaylistData | null;
  daylistLoading: boolean;
  recommendedTracks?: Track[];
  dailyMixes?: Array<{ id: string; title: string; subtitle: string; tracks: Track[] }>;
  trendingTracks?: Track[];
  featuredCharts?: MixDetail[];
  featuredChartsGlobalError?: string | null;
  featuredChartsIndiaError?: string | null;
  featuredChartsLoading?: boolean;
  onRetryFeaturedCharts?: () => void;
  moodPlaylists?: MixDetail[];
  onOpenMoodPlaylist?: (mix: MixDetail) => void;
  onQuickPlayMoodPlaylist?: (mix: MixDetail) => void;
  popularAlbums?: AlbumSummary[];
  popularAlbumsLoading?: boolean;
  onRefreshPopularAlbums?: () => void;
  trendingRefreshing?: boolean;
  trendingUpdatedAt?: number;
  offlineTracks?: Track[];
  onRefreshDaylist: () => void;
  onRefreshTrending?: () => void;
  onPlayQueue: (tracks: Track[], startIndex?: number) => void;
  onShuffleQueue: (tracks: Track[]) => void;
  onOpenMix?: (mix: MixDetail) => void;
  onOpenAlbum?: (album: AlbumSummary) => void;
  history: PlayEvent[];
  likedTracks?: Track[];
  favoriteArtists: ArtistSummary[];
  guestArtists?: ArtistSummary[];
  currentTrack: Track | null;
  isPlaying: boolean;
  resolvingTrackId?: string | null;
  likedIds: Set<string>;
  offlineIds: Set<string>;
  playlists: Playlist[];
  onPlayTrack: (track: Track) => void;
  onToggleLike: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onStartRadio: (track: Track) => void;
  onArtistClick: (artistName: string, artistId?: string) => void;
  onSaveOffline: (track: Track) => void;
  onAddToPlaylist: (playlistId: string, track: Track) => void;
}

const AlbumCard = memo(function AlbumCard({
  album,
  onOpen,
}: {
  album: AlbumSummary;
  onOpen?: (album: AlbumSummary) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen?.(album)}
      className="group snap-start w-[144px] sm:w-[164px] shrink-0 glass-card rounded-2xl p-2.5 text-left hover:bg-white/[0.1] luma-press luma-hover-lift"
    >
      <Artwork
        src={getTrackArtwork(album)}
        item={album}
        alt={album.title}
        artworkSize={300}
        className="w-full aspect-square mb-2.5 group-hover:scale-[1.02] transition-transform"
        rounded="rounded-xl"
      />
      <div className="text-sm font-medium text-white truncate">{album.title}</div>
      <div className="text-xs text-zinc-400 truncate mt-0.5">
        {album.year ? `${album.year} · ` : ''}{album.artist}
      </div>
    </button>
  );
});

const ArtistCard = memo(function ArtistCard({
  artist,
  portraitUrl,
  onArtistClick,
}: {
  artist: ArtistSummary;
  portraitUrl: string;
  onArtistClick: (artistName: string, artistId?: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onArtistClick(artist.name, artist.id.startsWith('popular_') ? undefined : artist.id)}
      className="group snap-start w-[98px] sm:w-[112px] shrink-0 text-center focus-visible:outline-none luma-press"
    >
      <Artwork
        src={portraitUrl}
        alt={artist.name}
        fallbackInitials={getArtistInitials(artist.name)}
        loading="lazy"
        artworkSize={300}
        className="w-[98px] h-[98px] sm:w-[112px] sm:h-[112px] mx-auto group-hover:scale-[1.03] transition-transform duration-200 border border-white/12"
        rounded="rounded-full"
      />
      <div className="mt-2.5 text-xs sm:text-sm font-medium text-zinc-200 truncate group-hover:text-white">
        {artist.name}
      </div>
    </button>
  );
});

const PlaylistCard = memo(function PlaylistCard({
  mood,
  onOpen,
  onQuickPlay,
}: {
  mood: MixDetail;
  onOpen: (mood: MixDetail) => void;
  onQuickPlay: (mood: MixDetail) => void;
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onOpen(mood)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(mood);
        }
      }}
      className="group snap-start w-[160px] sm:w-[180px] shrink-0 glass-card rounded-2xl p-3 text-left hover:bg-white/[0.1] luma-press luma-hover-lift cursor-pointer"
    >
      <div className="relative mb-2.5 overflow-hidden rounded-xl aspect-square flex flex-col justify-between p-3 border border-white/10">
        <div
          className="absolute inset-0 opacity-95"
          style={{
            background: mood.gradient
              ? `linear-gradient(135deg, ${mood.gradient[0]} 0%, ${mood.gradient[1]} 60%, ${mood.gradient[2]} 100%)`
              : 'linear-gradient(135deg, #1e293b, #0b0d12)',
          }}
        />
        {getTrackArtwork(mood) && (
          <img
            src={getSizedArtworkUrl(getTrackArtwork(mood), 300)}
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-25 group-hover:scale-105 transition-transform duration-300"
          />
        )}
        <span className="relative z-10 text-[10px] font-semibold uppercase tracking-wider text-zinc-200/90">
          Mood Mix
        </span>
        <div className="relative z-10 font-display text-sm sm:text-base font-semibold text-white leading-tight drop-shadow">
          {mood.title}
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onQuickPlay(mood);
          }}
          aria-label={`Play ${mood.title}`}
          title={`Quick play ${mood.title}`}
          className="absolute bottom-2 right-2 z-20 w-10 h-10 rounded-full bg-white text-[#0B0D12] shadow-lg flex items-center justify-center opacity-90 sm:opacity-0 sm:translate-y-1 sm:group-hover:opacity-100 sm:group-hover:translate-y-0 transition-all hover:scale-105 active:scale-95"
        >
          <Play className="w-4 h-4 fill-current ml-0.5" />
        </button>
      </div>
      <div className="text-sm font-semibold text-white truncate">{mood.title}</div>
      <div className="text-xs text-zinc-400 truncate mt-0.5 tabular-nums" title={mood.subtitle}>
        {mood.subtitle}
      </div>
    </div>
  );
});

export const HomeView = memo(function HomeView({
  displayName,
  avatarUrl,
  accentColor = '#10b981',
  isLoggedIn = false,
  onAvatarClick,
  daylist,
  daylistLoading,
  recommendedTracks = [],
  dailyMixes = [],
  trendingTracks = [],
  featuredCharts = [],
  featuredChartsGlobalError = null,
  featuredChartsIndiaError = null,
  featuredChartsLoading = false,
  onRetryFeaturedCharts,
  moodPlaylists = [],
  onOpenMoodPlaylist,
  onQuickPlayMoodPlaylist,
  popularAlbums = [],
  popularAlbumsLoading = false,
  onRefreshPopularAlbums,
  trendingRefreshing = false,
  trendingUpdatedAt = 0,
  offlineTracks = [],
  onRefreshDaylist,
  onRefreshTrending,
  onPlayQueue,
  onShuffleQueue,
  onOpenMix,
  onOpenAlbum,
  history,
  likedTracks = [],
  favoriteArtists,
  guestArtists = [],
  currentTrack,
  isPlaying,
  resolvingTrackId,
  likedIds,
  offlineIds,
  playlists,
  onPlayTrack,
  onToggleLike,
  onAddToQueue,
  onStartRadio,
  onArtistClick,
  onSaveOffline,
  onAddToPlaylist,
}: HomeViewProps) {
  const [filter, setFilter] = useState<HomeFilter>('all');
  const [vibe, setVibe] = useState<VibeFilter>('all');

  const hour = new Date().getHours();
  const greeting =
    hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  const isVerifiedOfficialHomeTrack = (t: Track) =>
    t.source !== 'youtube' && !t.id.startsWith('yt_') && isValidOfficialTrack(t);
  const cleanRecommendedTracks = useMemo(
    () => recommendedTracks.filter(isVerifiedOfficialHomeTrack),
    [recommendedTracks]
  );
  const cleanDailyMixes = useMemo(
    () =>
      dailyMixes
        .map((m) => ({ ...m, tracks: m.tracks.filter(isVerifiedOfficialHomeTrack) }))
        .filter((m) => m.tracks.length > 0),
    [dailyMixes]
  );
  const cleanDaylistTracks = useMemo(
    () => (daylist?.tracks || []).filter(isVerifiedOfficialHomeTrack),
    [daylist]
  );
  const cleanTrendingTracks = useMemo(
    () => trendingTracks.filter((t) => isValidOriginalTrack(t)),
    [trendingTracks]
  );
  const cleanPopularAlbums = useMemo(
    () => popularAlbums.filter((alb) => isValidOfficialAlbum(alb, { requireArtistId: true })),
    [popularAlbums]
  );

  const recentTracks: Track[] = [];
  const seenRecent = new Set<string>();
  for (const ev of history) {
    if (!isValidOriginalTrack(ev.track)) continue;
    if (!seenRecent.has(ev.trackId)) {
      seenRecent.add(ev.trackId);
      recentTracks.push(ev.track);
    }
    if (recentTracks.length >= 8) break;
  }

  // Quick Picks 2x3 grid source: Recent -> Liked -> Daylist -> Trending
  const quickGridTracks: Track[] = [];
  const seenQuick = new Set<string>();
  for (const src of [recentTracks, likedTracks, cleanDaylistTracks, cleanTrendingTracks]) {
    for (const t of src) {
      if (!isValidOriginalTrack(t)) continue;
      if (!seenQuick.has(t.id)) {
        seenQuick.add(t.id);
        quickGridTracks.push(t);
      }
      if (quickGridTracks.length >= 6) break;
    }
    if (quickGridTracks.length >= 6) break;
  }

  // Smoothly reorder / prioritize recommendations & mood mixes by selected vibe
  const activeVibeMeta = useMemo(
    () => VIBE_OPTIONS.find((v) => v.id === vibe) || VIBE_OPTIONS[0],
    [vibe]
  );

  const orderedRecommendedTracks = useMemo(() => {
    const source = cleanRecommendedTracks.length > 0 ? cleanRecommendedTracks : cleanTrendingTracks;
    if (vibe === 'all' || activeVibeMeta.keywords.length === 0) return cleanRecommendedTracks;
    return [...source].sort((a, b) => {
      const sa = scoreVibeMatch(`${a.title} ${a.artist} ${a.album || ''}`, activeVibeMeta.keywords);
      const sb = scoreVibeMatch(`${b.title} ${b.artist} ${b.album || ''}`, activeVibeMeta.keywords);
      return sb - sa;
    });
  }, [cleanRecommendedTracks, cleanTrendingTracks, vibe, activeVibeMeta]);

  const orderedMoodPlaylists = useMemo(() => {
    if (vibe === 'all' || activeVibeMeta.keywords.length === 0) return moodPlaylists;
    return [...moodPlaylists].sort((a, b) => {
      const sa = scoreVibeMatch(`${a.title} ${a.subtitle} ${a.badge || ''}`, activeVibeMeta.keywords);
      const sb = scoreVibeMatch(`${b.title} ${b.subtitle} ${b.badge || ''}`, activeVibeMeta.keywords);
      return sb - sa;
    });
  }, [moodPlaylists, vibe, activeVibeMeta]);

  const resumeTrack =
    currentTrack || recentTracks[0] || likedTracks[0] || cleanDaylistTracks[0] || cleanTrendingTracks[0] || null;

  const rotationArtists = useMemo<ArtistSummary[]>(
    () => (isLoggedIn && favoriteArtists.length > 0 ? favoriteArtists : []),
    [isLoggedIn, favoriteArtists]
  );

  const popularArtistsList = useMemo<ArtistSummary[]>(
    () =>
      guestArtists.length > 0
        ? guestArtists
        : SEED_ONBOARDING_ARTISTS.slice(0, 10).map((name, i) => ({
            id: `popular_${i}_${name.toLowerCase().replace(/\s+/g, '_')}`,
            name,
            artwork: '',
          })),
    [guestArtists]
  );

  const allShelfArtists = useMemo<ArtistSummary[]>(() => {
    const seen = new Set<string>();
    const combined: ArtistSummary[] = [];
    for (const a of [...rotationArtists, ...popularArtistsList]) {
      const key = normalizeArtistKey(a.name);
      if (seen.has(key)) continue;
      seen.add(key);
      combined.push(a);
    }
    return combined;
  }, [rotationArtists, popularArtistsList]);

  const artistNamesKey = allShelfArtists.map((a) => normalizeArtistKey(a.name)).join('|');
  const [artistPortraits, setArtistPortraits] = useState<Record<string, string | null>>(() => {
    const initial: Record<string, string | null> = {};
    for (const a of allShelfArtists) {
      const hit = getCachedArtistImage(a.name);
      if (hit !== undefined) initial[normalizeArtistKey(a.name)] = hit;
    }
    return initial;
  });

  useEffect(() => {
    if (allShelfArtists.length === 0) return;
    let cancelled = false;
    const seed: Record<string, string | null> = {};
    const toResolve: string[] = [];

    for (const a of allShelfArtists) {
      const key = normalizeArtistKey(a.name);
      const cached = getCachedArtistImage(a.name);
      if (cached !== undefined) {
        seed[key] = cached;
      } else {
        toResolve.push(a.name);
      }
    }

    if (Object.keys(seed).length > 0) {
      setArtistPortraits((prev) => ({ ...prev, ...seed }));
    }

    if (toResolve.length > 0) {
      void resolveArtistImagesBatch(
        toResolve,
        [...trendingTracks, ...recentTracks],
        (key, url) => {
          if (!cancelled) {
            setArtistPortraits((prev) => (prev[key] === url ? prev : { ...prev, [key]: url }));
          }
        }
      );
    }

    return () => {
      cancelled = true;
    };
  }, [artistNamesKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const weekMs = 7 * 24 * 60 * 60 * 1000;
  const now = Date.now();
  const pastEvents = history.filter((ev) => now - ev.timestamp >= weekMs);
  const capsuleSource = pastEvents.length >= 2 ? pastEvents : history;
  const countMap = new Map<string, { track: Track; count: number }>();
  for (const ev of capsuleSource) {
    if (!isValidOriginalTrack(ev.track)) continue;
    const existing = countMap.get(ev.trackId);
    if (existing) existing.count += 1;
    else countMap.set(ev.trackId, { track: ev.track, count: 1 });
  }
  const timeCapsuleTracks = Array.from(countMap.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 4);

  const initials = (displayName || 'L').slice(0, 1).toUpperCase();
  const showMusic = filter === 'all' || filter === 'music';
  const showDaylist = filter === 'all' || filter === 'daylist';
  const showOffline = filter === 'offline';

  return (
    <div className="space-y-6 sm:space-y-9 pb-10">
      {/* Header: Mobile Spotify-style greeting + avatar + scrollable filter pills */}
      <header className="space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-2xl sm:text-4xl font-semibold tracking-tight text-white truncate">
              {greeting}{displayName && displayName !== 'Listener' ? `, ${displayName}` : ''}
            </h1>
            <p className="hidden md:block text-sm text-zinc-400 mt-1">
              {daylist ? `${daylist.dayName} · ${daylist.slot}` : 'Your personal listening space'}
            </p>
          </div>
          {isLoggedIn && (
            <button
              type="button"
              onClick={onAvatarClick}
              aria-label="Open your profile card"
              className="md:hidden w-11 h-11 rounded-full p-[2px] flex items-center justify-center shrink-0 luma-press"
              style={{
                border: `2px solid ${accentColor}`,
                boxShadow: `0 0 10px ${accentColor}66`,
              }}
            >
              <span className="w-full h-full rounded-full bg-[#12151E] text-sm font-semibold text-white flex items-center justify-center overflow-hidden">
                {isSafeAvatarUrl(avatarUrl) ? (
                  <img src={avatarUrl} alt={displayName} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                ) : (
                  initials
                )}
              </span>
            </button>
          )}
        </div>

        {/* Mobile scrollable filter pills */}
        <div className="md:hidden flex items-center gap-2 overflow-x-auto no-scrollbar -mx-1 px-1 pb-0.5">
          {(
            (isLoggedIn
              ? [
                  ['all', 'All'],
                  ['music', 'Music'],
                  ['daylist', 'Daylist'],
                  ['offline', 'Offline'],
                ]
              : [
                  ['all', 'All'],
                  ['music', 'Music'],
                ]) as Array<[HomeFilter, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`min-h-[36px] px-4 rounded-full text-xs font-medium whitespace-nowrap shrink-0 luma-press transition-colors ${
                filter === id
                  ? 'bg-white text-[#0B0D12]'
                  : 'bg-white/[0.08] text-zinc-200 border border-white/[0.08]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      {/* Dynamic Hero Banner + Desktop 2x3 Quick Picks Grid (eliminates top dead space) */}
      {!showOffline && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 sm:gap-4 items-stretch">
          <div className="lg:col-span-6 xl:col-span-5 relative overflow-hidden rounded-3xl border border-white/[0.12] glass-card p-5 sm:p-6 flex flex-col justify-between gap-4 min-h-[168px] luma-hover-lift">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-12 -right-12 w-48 h-48 rounded-full opacity-45"
              style={{
                background: 'radial-gradient(circle, var(--ambient-a) 0%, transparent 70%)',
              }}
            />
            <div className="relative z-10 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="inline-flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-300/90">
                  {isPlaying && currentTrack ? (
                    <>
                      <MiniEqualizer playing={isPlaying} label="Playing now" />
                      <span className="text-emerald-300">Now Playing</span>
                    </>
                  ) : (
                    <span>{daylist ? `${daylist.dayName} · ${daylist.slot}` : 'Ready to listen'}</span>
                  )}
                </div>
                <h2 className="font-display text-xl sm:text-2xl font-semibold text-white tracking-tight mt-1 truncate">
                  {resumeTrack ? resumeTrack.title : `${greeting}${displayName && displayName !== 'Listener' ? `, ${displayName}` : ''}`}
                </h2>
                <p className="text-xs sm:text-sm text-zinc-400 truncate mt-0.5">
                  {resumeTrack
                    ? `${resumeTrack.artist}${currentTrack ? ' · Pick up where you left off' : ' · Last session'}`
                    : 'Search a song or explore trending mixes below.'}
                </p>
              </div>
              {resumeTrack && (
                <Artwork
                  src={getTrackArtwork(resumeTrack)}
                  item={resumeTrack}
                  alt={resumeTrack.title}
                  artworkSize={150}
                  className="w-16 h-16 sm:w-[72px] sm:h-[72px] shrink-0 border border-white/15 shadow-lg"
                  rounded="rounded-2xl"
                />
              )}
            </div>

            <div className="relative z-10 flex flex-wrap items-center gap-2.5">
              {resumeTrack && (
                <button
                  type="button"
                  onClick={() => onPlayTrack(resumeTrack)}
                  className="min-h-[44px] px-5 rounded-full bg-white text-[#0B0D12] text-xs sm:text-sm font-semibold inline-flex items-center gap-2 hover:bg-zinc-200 luma-press luma-hover-lift shrink-0"
                >
                  <Play className="w-4 h-4 fill-current" />
                  {currentTrack ? 'Resume' : 'Resume Last Session'}
                </button>
              )}
              {cleanTrendingTracks.length > 0 && (
                <button
                  type="button"
                  onClick={() => onShuffleQueue(cleanTrendingTracks)}
                  className="min-h-[44px] px-4 rounded-full bg-white/[0.08] border border-white/[0.12] text-white text-xs sm:text-sm font-medium inline-flex items-center gap-2 hover:bg-white/[0.14] luma-press shrink-0"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  Shuffle Trending
                </button>
              )}
            </div>
          </div>

          {/* Desktop 2x3 Quick Picks Grid */}
          {quickGridTracks.length > 0 && (
            <div className="hidden lg:grid lg:col-span-6 xl:col-span-7 grid-cols-2 xl:grid-cols-3 gap-2.5 content-stretch">
              {quickGridTracks.slice(0, 6).map((track) => {
                const active = currentTrack?.id === track.id;
                return (
                  <button
                    key={`qp_${track.id}`}
                    type="button"
                    onClick={() => onPlayTrack(track)}
                    className={`group flex items-center gap-2.5 rounded-2xl glass-card overflow-hidden pr-3 text-left luma-press luma-hover-lift min-h-[76px] ${
                      active ? 'bg-white/[0.12] border-white/25' : 'hover:bg-white/[0.1]'
                    }`}
                  >
                    <div className="relative h-full w-[76px] shrink-0">
                      <Artwork
                        src={getTrackArtwork(track)}
                        item={track}
                        alt={track.title}
                        artworkSize={150}
                        className="w-[76px] h-full min-h-[76px]"
                        rounded="rounded-none"
                      />
                      <span
                        className={`absolute inset-0 bg-black/45 flex items-center justify-center transition-opacity duration-200 ${
                          active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        {active && isPlaying ? (
                          <MiniEqualizer playing={isPlaying} label="Playing" />
                        ) : (
                          <span className="w-8 h-8 rounded-full bg-white text-[#0B0D12] flex items-center justify-center shadow-lg transition-transform group-hover:scale-105">
                            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                          </span>
                        )}
                      </span>
                    </div>
                    <div className="min-w-0 flex-1 py-2">
                      <div className={`text-xs font-semibold line-clamp-2 leading-snug ${active ? 'text-emerald-300' : 'text-white'}`}>
                        {track.title}
                      </div>
                      <div className="text-[11px] text-zinc-400 truncate mt-0.5">
                        {track.artist}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Interactive Mood & Vibe Filter Bar (re-orders recommendations & mood mixes smoothly) */}
      {!showOffline && showMusic && (
        <div
          className="flex items-center gap-2 overflow-x-auto no-scrollbar -mx-1 px-1 pb-0.5"
          role="tablist"
          aria-label="Filter recommendations by mood"
        >
          {VIBE_OPTIONS.map((opt) => {
            const active = vibe === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setVibe(opt.id)}
                className={`min-h-[38px] px-4 rounded-full text-xs font-medium whitespace-nowrap shrink-0 border luma-press luma-hover-lift transition-all ${
                  active
                    ? 'bg-white text-[#0B0D12] border-white shadow-[0_6px_20px_rgba(255,255,255,0.16)]'
                    : 'bg-white/[0.06] text-zinc-200 border-white/[0.1] hover:bg-white/[0.12]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Offline Filter View (Mobile) */}
      {showOffline && (
        <section className="space-y-4">
          {offlineTracks.length > 0 ? (
            <>
              <div className="glass-subtle rounded-2xl p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <CloudOff className="w-5 h-5 text-emerald-300 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white truncate">Offline Mix</div>
                    <div className="text-xs text-zinc-400 tabular-nums">
                      {offlineTracks.length} cached tracks ready
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onPlayQueue(offlineTracks, 0)}
                  className="min-h-[40px] px-4 rounded-full bg-white text-[#0B0D12] text-xs font-semibold inline-flex items-center gap-1.5 luma-press shrink-0"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Play
                </button>
              </div>
              <div className="space-y-0.5">
                {offlineTracks.map((track, idx) => (
                  <TrackRow
                    key={track.id}
                    track={track}
                    index={idx}
                    isCurrent={currentTrack?.id === track.id}
                    isPlaying={isPlaying}
                    isResolving={resolvingTrackId === track.id}
                    isLiked={likedIds.has(track.id)}
                    isOfflineSaved={offlineIds.has(track.id)}
                    playlists={playlists}
                    onPlay={() => onPlayQueue(offlineTracks, idx)}
                    onToggleLike={onToggleLike}
                    onAddToQueue={onAddToQueue}
                    onStartRadio={onStartRadio}
                    onArtistClick={onArtistClick}
                    onSaveOffline={onSaveOffline}
                    onAddToPlaylist={onAddToPlaylist}
                  />
                ))}
              </div>
            </>
          ) : (
            <div className="glass-card rounded-2xl p-8 text-center">
              <CloudOff className="w-6 h-6 text-zinc-500 mx-auto mb-2" />
              <p className="text-sm text-zinc-300">No offline tracks yet.</p>
              <p className="text-xs text-zinc-500 mt-1">
                Tracks you play or like are silently cached here for offline listening.
              </p>
            </div>
          )}
        </section>
      )}

      {/* Mobile 2-Column Compact Recent / Liked Grid */}
      {!showOffline && showMusic && quickGridTracks.length > 0 && (
        <section className="md:hidden grid grid-cols-2 gap-2.5">
          {quickGridTracks.map((track) => (
            <button
              key={track.id}
              type="button"
              onClick={() => onPlayTrack(track)}
              className="flex items-center gap-2.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.06] overflow-hidden pr-2 text-left luma-press min-h-[54px]"
            >
              <Artwork
                src={track.artwork}
                alt={track.title}
                className="w-[54px] h-[54px] shrink-0"
                rounded="rounded-none"
              />
              <span className="text-xs font-semibold text-white line-clamp-2 leading-tight">
                {track.title}
              </span>
            </button>
          ))}
        </section>
      )}

      {/* Dynamic Daylist / Made for You Hero Card (Logged-In ONLY) */}
      {isLoggedIn && !showOffline && showDaylist && (
        <section
          role={onOpenMix && cleanDaylistTracks.length > 0 ? 'button' : undefined}
          tabIndex={onOpenMix && cleanDaylistTracks.length > 0 ? 0 : undefined}
          onClick={() => {
            if (!onOpenMix || !daylist || cleanDaylistTracks.length === 0) return;
            onOpenMix({
              id: `daylist_${daylist.slot}_${daylist.dayName}`,
              title: daylist.title,
              subtitle: daylist.subtitle,
              badge: `Daylist · ${daylist.dayName}`,
              artwork: cleanDaylistTracks[0]?.artwork || DAYLIST_BACKDROP,
              gradient: daylist.gradient,
              tracks: cleanDaylistTracks,
              source: 'daylist',
            });
          }}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ' ') && onOpenMix && daylist && cleanDaylistTracks.length > 0) {
              e.preventDefault();
              onOpenMix({
                id: `daylist_${daylist.slot}_${daylist.dayName}`,
                title: daylist.title,
                subtitle: daylist.subtitle,
                badge: `Daylist · ${daylist.dayName}`,
                artwork: cleanDaylistTracks[0]?.artwork || DAYLIST_BACKDROP,
                gradient: daylist.gradient,
                tracks: cleanDaylistTracks,
                source: 'daylist',
              });
            }
          }}
          className={`relative overflow-hidden rounded-3xl border border-white/[0.12] min-h-[210px] sm:min-h-[260px] flex flex-col justify-end p-5 sm:p-8 shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] ${
            onOpenMix && cleanDaylistTracks.length > 0 ? 'cursor-pointer group' : ''
          }`}
        >
          <img
            src={DAYLIST_BACKDROP}
            alt=""
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-50 transition-transform duration-500 group-hover:scale-[1.03]"
          />
          <div
            className="absolute inset-0 opacity-80"
            style={{
              background: daylist
                ? `linear-gradient(125deg, ${daylist.gradient[0]}ee 0%, ${daylist.gradient[1]}cc 55%, ${daylist.gradient[2]}e8 100%)`
                : 'linear-gradient(125deg, #2d2552ee 0%, #1b2838cc 65%, #23203ae8 100%)',
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0B0D12]/90 via-[#0B0D12]/25 to-transparent" />

          <div className="relative z-10 flex flex-col sm:flex-row sm:items-end justify-between gap-4 sm:gap-5">
            <div className="max-w-xl">
              <div className="text-xs font-medium text-zinc-300/90 mb-1.5">
                Made for You · Daylist · {cleanDaylistTracks.length} tracks
                {cleanDaylistTracks.length > 0 && onOpenMix ? ' · Tap to view tracks' : ''}
              </div>
              <h2 className="font-display text-2xl sm:text-4xl font-semibold tracking-tight text-white">
                {daylist?.title || 'Curating your session'}
              </h2>
              <p className="text-xs sm:text-sm text-zinc-200/80 mt-1.5 leading-relaxed">
                {daylist?.subtitle || 'Adapted to your taste profile for this time of day.'}
              </p>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                disabled={!daylist || cleanDaylistTracks.length === 0}
                onClick={(e) => {
                  e.stopPropagation();
                  if (cleanDaylistTracks.length > 0) onPlayQueue(cleanDaylistTracks, 0);
                }}
                className="min-h-[44px] px-5 rounded-full bg-white text-[#0B0D12] text-sm font-medium inline-flex items-center gap-2 hover:bg-zinc-200 disabled:opacity-50 luma-press whitespace-nowrap"
              >
                <Play className="w-4 h-4 fill-current" />
                Play
              </button>
              <button
                type="button"
                disabled={!daylist || cleanDaylistTracks.length === 0}
                onClick={(e) => {
                  e.stopPropagation();
                  if (cleanDaylistTracks.length > 0) onShuffleQueue(cleanDaylistTracks);
                }}
                className="min-h-[44px] px-4 rounded-full bg-white/12 text-white border border-white/15 text-sm font-medium inline-flex items-center gap-2 hover:bg-white/20 disabled:opacity-50 luma-press whitespace-nowrap"
              >
                <Shuffle className="w-4 h-4" />
                Shuffle
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onRefreshDaylist();
                }}
                disabled={daylistLoading}
                aria-label="Refresh Daylist"
                className="min-w-[44px] min-h-[44px] rounded-full bg-white/10 border border-white/15 text-white flex items-center justify-center hover:bg-white/20 luma-press"
              >
                <RefreshCw className={`w-4 h-4 ${daylistLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Recommended for You (Artist-Seeded First for New / Onboarded Users, reordered by active Vibe) */}
      {!showOffline && showMusic && orderedRecommendedTracks.length > 0 && (
        <section>
          <div className="flex items-center justify-between mb-3.5">
            <h3 className="font-display text-lg font-semibold text-white">
              {vibe === 'all' ? 'Recommended for You' : `${activeVibeMeta.label} Picks`}
            </h3>
            <span className="text-xs text-zinc-400">
              {vibe === 'all' ? 'From your artists' : 'Reordered for your mood'}
            </span>
          </div>
          <div className="flex gap-3 sm:gap-4 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-2 -mx-1 px-1">
            {orderedRecommendedTracks.slice(0, 14).map((track, idx) => (
              <button
                key={`rec_${vibe}_${track.id}_${idx}`}
                type="button"
                onClick={() => onPlayQueue(orderedRecommendedTracks, idx)}
                className="group snap-start w-[144px] sm:w-[164px] shrink-0 glass-card rounded-2xl p-2.5 text-left hover:bg-white/[0.1] luma-press luma-hover-lift"
              >
                <Artwork
                  src={track.artwork}
                  alt={track.title}
                  className="w-full aspect-square mb-2.5 group-hover:scale-[1.02] transition-transform duration-200"
                  rounded="rounded-xl"
                />
                <div className="text-sm font-medium text-white truncate">{track.title}</div>
                <div className="text-xs text-zinc-400 truncate mt-0.5">{track.artist}</div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Daily Mixes (Seeded directly from chosen artists, Logged-In ONLY) */}
      {isLoggedIn && !showOffline && showMusic && cleanDailyMixes.length > 0 && (
        <section>
          <h3 className="font-display text-lg font-semibold text-white mb-3.5">Daily Mixes</h3>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            {cleanDailyMixes.map((mix) => (
              <div
                key={mix.id}
                role="button"
                tabIndex={0}
                onClick={() => {
                  if (mix.tracks.length === 0) return;
                  if (onOpenMix) {
                    onOpenMix({
                      id: mix.id,
                      title: mix.title,
                      subtitle: mix.subtitle,
                      badge: 'Daily Mix',
                      artwork: mix.tracks[0]?.artwork || '',
                      tracks: mix.tracks,
                      source: 'daily_mix',
                    });
                  } else {
                    onPlayQueue(mix.tracks, 0);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    if (mix.tracks.length === 0) return;
                    if (onOpenMix) {
                      onOpenMix({
                        id: mix.id,
                        title: mix.title,
                        subtitle: mix.subtitle,
                        badge: 'Daily Mix',
                        artwork: mix.tracks[0]?.artwork || '',
                        tracks: mix.tracks,
                        source: 'daily_mix',
                      });
                    } else {
                      onPlayQueue(mix.tracks, 0);
                    }
                  }
                }}
                className="group glass-card rounded-2xl p-3 text-left hover:bg-white/[0.1] luma-press luma-hover-lift cursor-pointer"
              >
                <div className="relative mb-2.5">
                  <Artwork
                    src={getTrackArtwork(mix)}
                    item={mix}
                    alt={mix.title}
                    artworkSize={300}
                    className="w-full aspect-square"
                    rounded="rounded-xl"
                  />
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (mix.tracks.length > 0) onPlayQueue(mix.tracks, 0);
                    }}
                    aria-label={`Play ${mix.title}`}
                    title={`Quick play ${mix.title}`}
                    className="absolute bottom-2 right-2 w-10 h-10 rounded-full bg-white text-[#0B0D12] shadow-lg flex items-center justify-center opacity-90 sm:opacity-0 sm:translate-y-1 sm:group-hover:opacity-100 sm:group-hover:translate-y-0 transition-all hover:scale-105 active:scale-95"
                  >
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  </button>
                </div>
                <div className="text-sm font-semibold text-white truncate">{mix.title}</div>
                <div className="text-xs text-zinc-400 truncate mt-0.5">{mix.subtitle}</div>
                <div className="text-[11px] text-zinc-500 mt-1 tabular-nums">
                  {mix.tracks.length} {mix.tracks.length === 1 ? 'track' : 'tracks'}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Featured Playlists: Your Daylist + 8 Personalized Mood Playlists (Logged-In ONLY) */}
      {!showOffline && showMusic && isLoggedIn && moodPlaylists.length > 0 && (
        <section>
          <div className="flex items-center justify-between mb-3.5">
            <div>
              <h3 className="font-display text-lg font-semibold text-white">Featured Playlists</h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                Your Daylist & personalized mood mixes — tap a card to view tracks
              </p>
            </div>
          </div>
          <div className="flex gap-3 sm:gap-4 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-2 -mx-1 px-1">
            {daylist && cleanDaylistTracks.length > 0 && (
              <div
                role="button"
                tabIndex={0}
                onClick={() =>
                  onOpenMix?.({
                    id: `daylist_${daylist.slot}_${daylist.dayName}`,
                    title: daylist.title,
                    subtitle: daylist.subtitle,
                    badge: `Daylist · ${daylist.dayName}`,
                    artwork: cleanDaylistTracks[0]?.artwork || DAYLIST_BACKDROP,
                    gradient: daylist.gradient,
                    tracks: cleanDaylistTracks,
                    source: 'daylist',
                  })
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onOpenMix?.({
                      id: `daylist_${daylist.slot}_${daylist.dayName}`,
                      title: daylist.title,
                      subtitle: daylist.subtitle,
                      badge: `Daylist · ${daylist.dayName}`,
                      artwork: cleanDaylistTracks[0]?.artwork || DAYLIST_BACKDROP,
                      gradient: daylist.gradient,
                      tracks: cleanDaylistTracks,
                      source: 'daylist',
                    });
                  }
                }}
                className="group snap-start w-[160px] sm:w-[180px] shrink-0 glass-card rounded-2xl p-3 text-left hover:bg-white/[0.1] luma-press cursor-pointer"
              >
                <div className="relative mb-2.5 overflow-hidden rounded-xl aspect-square flex flex-col justify-between p-3 border border-white/10">
                  <div
                    className="absolute inset-0 opacity-95"
                    style={{
                      background: `linear-gradient(135deg, ${daylist.gradient[0]} 0%, ${daylist.gradient[1]} 60%, ${daylist.gradient[2]} 100%)`,
                    }}
                  />
                  {cleanDaylistTracks[0]?.artwork && (
                    <img
                      src={getSizedArtworkUrl(cleanDaylistTracks[0].artwork, 300)}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="absolute inset-0 w-full h-full object-cover opacity-30 group-hover:scale-105 transition-transform duration-300"
                    />
                  )}
                  <span className="relative z-10 text-[10px] font-semibold uppercase tracking-wider text-zinc-100/90">
                    Your Daylist
                  </span>
                  <div className="relative z-10 font-display text-sm sm:text-base font-semibold text-white leading-tight drop-shadow line-clamp-2">
                    {daylist.title}
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onPlayQueue(cleanDaylistTracks, 0);
                    }}
                    aria-label={`Play ${daylist.title}`}
                    title={`Quick play ${daylist.title}`}
                    className="absolute bottom-2 right-2 z-20 w-10 h-10 rounded-full bg-white text-[#0B0D12] shadow-lg flex items-center justify-center opacity-90 sm:opacity-0 sm:translate-y-1 sm:group-hover:opacity-100 sm:group-hover:translate-y-0 transition-all hover:scale-105 active:scale-95"
                  >
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  </button>
                </div>
                <div className="text-sm font-semibold text-white truncate">{daylist.title}</div>
                <div className="text-xs text-zinc-400 truncate mt-0.5 tabular-nums">
                  {daylist.dayName} · {cleanDaylistTracks.length} tracks
                </div>
              </div>
            )}

            {orderedMoodPlaylists.map((mood) => (
              <PlaylistCard
                key={`${vibe}_${mood.id}`}
                mood={mood}
                onOpen={(m) => (onOpenMoodPlaylist ? onOpenMoodPlaylist(m) : onOpenMix?.(m))}
                onQuickPlay={(m) => {
                  if (onQuickPlayMoodPlaylist) onQuickPlayMoodPlaylist(m);
                  else if (m.tracks.length > 0) onPlayQueue(m.tracks, 0);
                  else if (onOpenMoodPlaylist) onOpenMoodPlaylist(m);
                }}
              />
            ))}
          </div>
        </section>
      )}

      {/* Featured Charts (Top Songs Global/India, Top 50 Global/India) */}
      {!showOffline && showMusic && (featuredCharts.length > 0 || featuredChartsGlobalError || featuredChartsIndiaError || featuredChartsLoading) && (
        <section>
          <div className="flex items-center justify-between mb-3.5 gap-2">
            <h3 className="font-display text-lg font-semibold text-white">Featured Charts</h3>
            {onRetryFeaturedCharts && (
              <button
                type="button"
                onClick={onRetryFeaturedCharts}
                disabled={featuredChartsLoading}
                aria-label="Refresh Featured Charts"
                className="min-w-[36px] min-h-[36px] px-3 rounded-full bg-white/[0.06] border border-white/[0.1] text-xs font-medium text-zinc-200 hover:text-white hover:bg-white/[0.12] inline-flex items-center gap-1.5 transition-colors disabled:opacity-60 luma-press"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${featuredChartsLoading ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">Refresh</span>
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            {featuredCharts.map((chart) => (
              <div
                key={chart.id}
                role="button"
                tabIndex={0}
                onClick={() => onOpenMix?.(chart)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onOpenMix?.(chart);
                  }
                }}
                className="group glass-card rounded-2xl p-3 text-left hover:bg-white/[0.1] luma-press luma-hover-lift cursor-pointer"
              >
                <div className="relative mb-2.5 overflow-hidden rounded-xl aspect-square flex flex-col justify-between p-3 border border-white/10">
                  <div
                    className="absolute inset-0 opacity-90"
                    style={{
                      background: chart.gradient
                        ? `linear-gradient(135deg, ${chart.gradient[0]} 0%, ${chart.gradient[1]} 60%, ${chart.gradient[2]} 100%)`
                        : 'linear-gradient(135deg, #1e293b, #0b0d12)',
                    }}
                  />
                  {chart.artwork && (
                    <img
                      src={chart.artwork}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="absolute inset-0 w-full h-full object-cover opacity-25 group-hover:scale-105 transition-transform duration-300"
                    />
                  )}
                  <span className="relative z-10 text-[10px] font-semibold uppercase tracking-wider text-zinc-200/90">
                    {chart.badge || 'Chart'}
                  </span>
                  <div className="relative z-10 font-display text-base sm:text-lg font-semibold text-white leading-tight drop-shadow">
                    {chart.title}
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (chart.tracks.length > 0) onPlayQueue(chart.tracks, 0);
                    }}
                    aria-label={`Play ${chart.title}`}
                    title={`Quick play ${chart.title}`}
                    className="absolute bottom-2 right-2 z-20 w-10 h-10 rounded-full bg-white text-[#0B0D12] shadow-lg flex items-center justify-center opacity-90 sm:opacity-0 sm:translate-y-1 sm:group-hover:opacity-100 sm:group-hover:translate-y-0 transition-all hover:scale-105 active:scale-95"
                  >
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  </button>
                </div>
                <div className="text-sm font-semibold text-white truncate">{chart.title}</div>
                <div className="text-xs text-zinc-400 truncate mt-0.5 tabular-nums">
                  {chart.tracks.length} ranked tracks
                </div>
              </div>
            ))}

            {featuredChartsGlobalError && (
              <div className="glass-card rounded-2xl p-4 flex flex-col justify-between gap-3 border border-rose-500/20 col-span-2 lg:col-span-2">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-rose-300">Global Charts Unavailable</div>
                  <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                    {featuredChartsGlobalError} We never substitute Indian tracks or your history for Global charts.
                  </p>
                </div>
                {onRetryFeaturedCharts && (
                  <button
                    type="button"
                    onClick={onRetryFeaturedCharts}
                    disabled={featuredChartsLoading}
                    className="self-start min-h-[44px] px-4 rounded-full bg-white/10 hover:bg-white/20 text-xs font-medium text-white inline-flex items-center gap-2 transition-colors disabled:opacity-60 luma-press"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${featuredChartsLoading ? 'animate-spin' : ''}`} />
                    Retry Global Charts
                  </button>
                )}
              </div>
            )}

            {featuredChartsIndiaError && (
              <div className="glass-card rounded-2xl p-4 flex flex-col justify-between gap-3 border border-amber-500/20 col-span-2 lg:col-span-2">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-amber-300">India Charts Unavailable</div>
                  <p className="text-xs text-zinc-400 mt-1 leading-relaxed">{featuredChartsIndiaError}</p>
                </div>
                {onRetryFeaturedCharts && (
                  <button
                    type="button"
                    onClick={onRetryFeaturedCharts}
                    disabled={featuredChartsLoading}
                    className="self-start min-h-[44px] px-4 rounded-full bg-white/10 hover:bg-white/20 text-xs font-medium text-white inline-flex items-center gap-2 transition-colors disabled:opacity-60 luma-press"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${featuredChartsLoading ? 'animate-spin' : ''}`} />
                    Retry India Charts
                  </button>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Popular Albums and Singles */}
      {!showOffline && showMusic && cleanPopularAlbums.length > 0 && (
        <section>
          <div className="flex items-center justify-between gap-2 mb-3.5">
            <h3 className="font-display text-lg font-semibold text-white">Popular Albums and Singles</h3>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs text-zinc-400 hidden sm:inline">Tap to view tracks</span>
              {onRefreshPopularAlbums && (
                <button
                  type="button"
                  onClick={onRefreshPopularAlbums}
                  disabled={popularAlbumsLoading}
                  title="Refresh Popular Albums and Singles"
                  aria-label="Refresh Popular Albums and Singles"
                  className="min-w-[44px] min-h-[44px] sm:min-w-[32px] sm:min-h-[32px] flex items-center justify-center rounded-full bg-white/[0.06] border border-white/[0.1] text-zinc-300 hover:text-white hover:bg-white/[0.12] transition-colors disabled:opacity-60 luma-press"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${popularAlbumsLoading ? 'animate-spin' : ''}`} />
                </button>
              )}
            </div>
          </div>
          <div className="flex gap-3 sm:gap-4 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-2 -mx-1 px-1">
            {cleanPopularAlbums.map((alb) => (
              <AlbumCard key={alb.id} album={alb} onOpen={onOpenAlbum} />
            ))}
          </div>
        </section>
      )}

      {/* Trending Songs Horizontal Carousel (Live India Top 25) */}
      {!showOffline && showMusic && cleanTrendingTracks.length > 0 && (
        <section>
          <div className="flex items-center justify-between mb-3.5 gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() =>
                  onOpenMix?.({
                    id: 'india_top_25_chart',
                    title: 'India Top 25',
                    subtitle: 'Live top-played songs across India, updated every 6 hours.',
                    badge: 'Top Chart',
                    artwork: cleanTrendingTracks[0]?.artwork || '',
                    tracks: cleanTrendingTracks,
                    source: 'trending',
                  })
                }
                className="flex items-center gap-2 min-w-0 text-left group"
              >
                <h3 className="font-display text-lg font-semibold text-white truncate group-hover:underline underline-offset-4">
                  Trending Songs
                </h3>
                <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-white/[0.06] border border-white/[0.1] text-zinc-300 shrink-0">
                  India Top 25
                </span>
              </button>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs text-zinc-400 hidden sm:inline">
                {trendingUpdatedAt > 0
                  ? `Updated ${new Date(trendingUpdatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
                  : 'Live chart'}
              </span>
              {onOpenMix && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenMix({
                      id: 'india_top_25_chart',
                      title: 'India Top 25',
                      subtitle: 'Live top-played songs across India, updated every 6 hours.',
                      badge: 'Top Chart',
                      artwork: cleanTrendingTracks[0]?.artwork || '',
                      tracks: cleanTrendingTracks,
                      source: 'trending',
                    })
                  }
                  className="min-h-[36px] sm:min-h-[32px] px-3 rounded-full bg-white/[0.06] border border-white/[0.1] text-[11px] font-medium text-zinc-200 hover:text-white hover:bg-white/[0.12] transition-colors whitespace-nowrap luma-press"
                >
                  View chart
                </button>
              )}
              {onRefreshTrending && (
                <button
                  type="button"
                  onClick={onRefreshTrending}
                  disabled={trendingRefreshing}
                  title="Refresh India Top 25"
                  aria-label="Refresh Trending Songs"
                  className="min-w-[36px] min-h-[36px] sm:min-w-[32px] sm:min-h-[32px] flex items-center justify-center rounded-full bg-white/[0.06] border border-white/[0.1] text-zinc-300 hover:text-white hover:bg-white/[0.12] transition-colors disabled:opacity-60 luma-press"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${trendingRefreshing ? 'animate-spin' : ''}`} />
                </button>
              )}
            </div>
          </div>
          <div className="flex gap-3 sm:gap-4 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-2 -mx-1 px-1">
            {cleanTrendingTracks.map((track, idx) => {
              const rankNum = track.rank || idx + 1;
              return (
                <button
                  key={track.id}
                  type="button"
                  onClick={() => onPlayQueue(cleanTrendingTracks, idx)}
                  className="group snap-start w-[144px] sm:w-[164px] shrink-0 glass-card rounded-2xl p-2.5 text-left hover:bg-white/[0.1] luma-press luma-hover-lift"
                >
                  <div className="relative mb-2.5">
                    <Artwork
                      src={track.artwork}
                      alt={track.title}
                      artworkSize={300}
                      className="w-full aspect-square"
                      rounded="rounded-xl"
                    />
                    <span
                      className={`absolute top-1.5 left-1.5 inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-semibold border ${
                        rankNum <= 3
                          ? 'bg-emerald-500/90 border-emerald-200/40 text-white shadow-sm'
                          : 'bg-black/80 border-white/15 text-zinc-100'
                      }`}
                    >
                      #{rankNum}
                    </span>
                  </div>
                  <div className="text-sm font-medium text-white truncate">{track.title}</div>
                  <div className="text-xs text-zinc-400 truncate mt-0.5">{track.artist}</div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Your Rotation (Logged-In ONLY when user has favorite artists) */}
      {!showOffline && showMusic && rotationArtists.length > 0 && (
        <section>
          <h3 className="font-display text-lg font-semibold text-white mb-3.5">Your Rotation</h3>
          <div className="flex gap-4 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-2 -mx-1 px-1">
            {rotationArtists.map((artist, idx) => {
              const key = normalizeArtistKey(artist.name);
              const portraitUrl = artistPortraits[key] || getCachedArtistImage(artist.name) || '';
              return (
                <ArtistCard
                  key={`rot_${artist.id}_${idx}`}
                  artist={artist}
                  portraitUrl={portraitUrl}
                  onArtistClick={onArtistClick}
                />
              );
            })}
          </div>
        </section>
      )}

      {/* Popular Artists Snap-Scroll Carousel (Visible to BOTH logged-out and logged-in users) */}
      {!showOffline && showMusic && popularArtistsList.length > 0 && (
        <section>
          <h3 className="font-display text-lg font-semibold text-white mb-3.5">Popular Artists</h3>
          <div className="flex gap-4 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-2 -mx-1 px-1">
            {popularArtistsList.map((artist, idx) => {
              const key = normalizeArtistKey(artist.name);
              const portraitUrl = artistPortraits[key] || getCachedArtistImage(artist.name) || '';
              return (
                <ArtistCard
                  key={`pop_${artist.id}_${idx}`}
                  artist={artist}
                  portraitUrl={portraitUrl}
                  onArtistClick={onArtistClick}
                />
              );
            })}
          </div>
        </section>
      )}

      {/* Time Capsule */}
      {!showOffline && showMusic && timeCapsuleTracks.length > 0 && (
        <section className="glass-card rounded-3xl p-5 sm:p-6">
          <div className="flex items-center justify-between gap-4 mb-4">
            <div className="flex items-center gap-2.5">
              <Clock className="w-4 h-4 text-zinc-400" />
              <h3 className="font-display text-lg font-semibold text-white">
                {pastEvents.length >= 2 ? 'On This Day' : 'On Repeat Lately'}
              </h3>
            </div>
            <span className="text-xs text-zinc-400">
              {pastEvents.length >= 2 ? 'Time Capsule' : 'From your recent plays'}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {timeCapsuleTracks.map(({ track, count }) => (
              <button
                key={track.id}
                type="button"
                onClick={() => onPlayTrack(track)}
                className="flex items-center gap-3 p-2.5 rounded-2xl bg-white/[0.045] hover:bg-white/[0.1] text-left luma-press"
              >
                <Artwork src={track.artwork} alt={track.title} className="w-12 h-12" rounded="rounded-xl" />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-white truncate">{track.title}</div>
                  <div className="text-xs text-zinc-400 truncate mt-0.5 tabular-nums">
                    {track.artist} · {count} {count === 1 ? 'play' : 'plays'}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Made for You / Daylist Tracks (Logged-In ONLY) */}
      {isLoggedIn && !showOffline && showDaylist && (
        <section>
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-display text-lg font-semibold text-white">
              {daylistLoading ? 'Updating Daylist...' : 'Made for You'}
            </h3>
            {cleanDaylistTracks.length > 0 && (
              <span className="text-xs text-zinc-400 tabular-nums">{cleanDaylistTracks.length} songs</span>
            )}
          </div>

          {daylistLoading && cleanDaylistTracks.length === 0 ? (
            <SearchSkeletonList rows={5} />
          ) : cleanDaylistTracks.length > 0 ? (
            <div className="space-y-0.5">
              {cleanDaylistTracks.slice(0, 12).map((track, idx) => (
                <TrackRow
                  key={track.id}
                  track={track}
                  index={idx}
                  isCurrent={currentTrack?.id === track.id}
                  isPlaying={isPlaying}
                  isResolving={resolvingTrackId === track.id}
                  isLiked={likedIds.has(track.id)}
                  isOfflineSaved={offlineIds.has(track.id)}
                  playlists={playlists}
                  onPlay={() => onPlayQueue(cleanDaylistTracks, idx)}
                  onToggleLike={onToggleLike}
                  onAddToQueue={onAddToQueue}
                  onStartRadio={onStartRadio}
                  onArtistClick={onArtistClick}
                  onSaveOffline={onSaveOffline}
                  onAddToPlaylist={onAddToPlaylist}
                />
              ))}
            </div>
          ) : (
            <p className="text-sm text-zinc-400 py-6">
              Press Refresh to generate a fresh playlist tailored to this time of day.
            </p>
          )}
        </section>
      )}

      {/* Recently Played (Snap carousel on mobile, grid on desktop) */}
      {!showOffline && showMusic && recentTracks.length > 0 && (
        <section>
          <h3 className="font-display text-lg font-semibold text-white mb-4">Recently Played</h3>
          <div className="flex sm:grid sm:grid-cols-3 md:grid-cols-4 gap-3 sm:gap-4 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-2">
            {recentTracks.map((track) => (
              <button
                key={track.id}
                type="button"
                onClick={() => onPlayTrack(track)}
                className="group snap-start w-[150px] sm:w-auto shrink-0 glass-card rounded-2xl p-3 text-left hover:bg-white/[0.1] luma-press luma-hover-lift"
              >
                <Artwork
                  src={getTrackArtwork(track)}
                  item={track}
                  alt={track.title}
                  artworkSize={300}
                  className="w-full aspect-square mb-3"
                  rounded="rounded-xl"
                />
                <div className="text-sm font-medium text-white truncate">{track.title}</div>
                <div className="text-xs text-zinc-400 truncate mt-0.5">{track.artist}</div>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
});
