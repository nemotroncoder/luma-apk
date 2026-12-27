import { Play, Radio, RefreshCw } from 'lucide-react';
import { isValidOriginalTrack } from '../../lib/constants';
import type { AlbumSummary, ArtistSummary, MixDetail, Playlist, Track } from '../../types/music';
import { Artwork } from '../Artwork';
import { TrackRow } from '../TrackRow';

interface DiscoverSection {
  id: string;
  title: string;
  subtitle: string;
  tracks: Track[];
}

interface DiscoverViewProps {
  sections: DiscoverSection[];
  loading: boolean;
  favoriteArtists: ArtistSummary[];
  isLoggedIn?: boolean;
  daylist?: { title: string; subtitle: string; slot: string; dayName: string; gradient: [string, string, string]; tracks: Track[] } | null;
  moodPlaylists?: MixDetail[];
  onOpenMoodPlaylist?: (mix: MixDetail) => void;
  onQuickPlayMoodPlaylist?: (mix: MixDetail) => void;
  featuredCharts?: MixDetail[];
  featuredChartsGlobalError?: string | null;
  featuredChartsIndiaError?: string | null;
  featuredChartsLoading?: boolean;
  onRetryFeaturedCharts?: () => void;
  popularAlbums?: AlbumSummary[];
  popularAlbumsLoading?: boolean;
  onRefreshPopularAlbums?: () => void;
  onRefresh: () => void;
  onPlayQueue: (tracks: Track[], startIndex?: number) => void;
  onOpenMix?: (mix: MixDetail) => void;
  onOpenAlbum?: (album: AlbumSummary) => void;
  onOpenDailyMixArtist?: (artist: ArtistSummary, index: number) => void;
  onStartRadio: (track: Track) => void;
  currentTrack: Track | null;
  isPlaying: boolean;
  likedIds: Set<string>;
  offlineIds: Set<string>;
  playlists: Playlist[];
  onToggleLike: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onArtistClick: (artistName: string, artistId?: string) => void;
  onSaveOffline: (track: Track) => void;
  onAddToPlaylist: (playlistId: string, track: Track) => void;
}

export function DiscoverView({
  sections,
  loading,
  favoriteArtists,
  isLoggedIn = false,
  daylist = null,
  moodPlaylists = [],
  onOpenMoodPlaylist,
  onQuickPlayMoodPlaylist,
  featuredCharts = [],
  featuredChartsGlobalError = null,
  featuredChartsIndiaError = null,
  featuredChartsLoading = false,
  onRetryFeaturedCharts,
  popularAlbums = [],
  popularAlbumsLoading = false,
  onRefreshPopularAlbums,
  onRefresh,
  onPlayQueue,
  onOpenMix,
  onOpenAlbum,
  onOpenDailyMixArtist,
  onStartRadio,
  currentTrack,
  isPlaying,
  likedIds,
  offlineIds,
  playlists,
  onToggleLike,
  onAddToQueue,
  onArtistClick,
  onSaveOffline,
  onAddToPlaylist,
}: DiscoverViewProps) {
  const cleanSections = sections
    .map((section) => ({
      ...section,
      tracks: section.tracks.filter((t) => isValidOriginalTrack(t)),
    }))
    .filter((section) => section.tracks.length > 0);

  return (
    <div className="space-y-9 pb-10">
      {/* Personalized "For You" Header — Logged-In ONLY */}
      {isLoggedIn && (
        <header className="flex items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-white">
              For You
            </h1>
            <p className="text-sm text-zinc-400 mt-1">
              Daily mixes, curated discovery playlists, and one-click radio shaped by your listening taste.
            </p>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="min-h-[44px] px-4 rounded-xl glass-subtle text-sm text-zinc-200 inline-flex items-center gap-2 hover:bg-white/10 transition-colors shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </header>
      )}

      {/* Daily Mixes (Logged-In ONLY) */}
      {isLoggedIn && favoriteArtists.length > 0 && (
        <section>
          <h2 className="font-display text-lg font-semibold text-white mb-4">Daily Mixes</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {favoriteArtists.slice(0, 3).map((artist, idx) => (
              <div
                key={`${artist.id}_${idx}`}
                role="button"
                tabIndex={0}
                onClick={() => {
                  if (onOpenDailyMixArtist) {
                    onOpenDailyMixArtist(artist, idx);
                  } else {
                    onArtistClick(artist.name, artist.id);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    if (onOpenDailyMixArtist) onOpenDailyMixArtist(artist, idx);
                    else onArtistClick(artist.name, artist.id);
                  }
                }}
                className="group glass-subtle rounded-2xl p-4 flex items-center gap-4 hover:bg-white/[0.08] transition-colors cursor-pointer luma-press"
              >
                <div className="relative shrink-0">
                  <Artwork
                    src={artist.artwork}
                    alt={artist.name}
                    className="w-16 h-16"
                    rounded="rounded-xl"
                  />
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onStartRadio({
                        id: `seed_${artist.id}`,
                        title: artist.name,
                        artist: artist.name,
                        artwork: artist.artwork,
                        duration: 0,
                        source: 'unresolved',
                        album: '',
                        genre: artist.genre,
                      });
                    }}
                    aria-label={`Play Daily Mix ${idx + 1}`}
                    title={`Quick play Daily Mix ${idx + 1}`}
                    className="absolute bottom-1 right-1 w-8 h-8 rounded-full bg-white text-[#0B0D12] shadow-md flex items-center justify-center opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity hover:scale-105"
                  >
                    <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                  </button>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs text-zinc-400">Daily Mix {idx + 1}</div>
                  <div className="text-base font-semibold text-white truncate">{artist.name}</div>
                  <div className="mt-1.5 flex items-center gap-2">
                    <span className="text-xs font-medium text-zinc-300 group-hover:text-white">
                      View tracks
                    </span>
                    <span className="text-zinc-600" aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onStartRadio({
                          id: `seed_${artist.id}`,
                          title: artist.name,
                          artist: artist.name,
                          artwork: artist.artwork,
                          duration: 0,
                          source: 'unresolved',
                          album: '',
                          genre: artist.genre,
                        });
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium text-zinc-300 hover:text-white"
                    >
                      <Radio className="w-3 h-3" />
                      Radio
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Featured Playlists: Your Daylist + 8 Personalized Mood Playlists (Logged-In ONLY) */}
      {isLoggedIn && moodPlaylists.length > 0 && (
        <section>
          <div className="mb-4">
            <h2 className="font-display text-lg font-semibold text-white">Featured Playlists</h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Your Daylist & personalized mood mixes — tap a card to open its tracklist
            </p>
          </div>
          <div className="flex gap-3 sm:gap-4 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-2 -mx-1 px-1">
            {daylist && daylist.tracks.length > 0 && (
              <div
                role="button"
                tabIndex={0}
                onClick={() =>
                  onOpenMix?.({
                    id: `daylist_${daylist.slot}_${daylist.dayName}`,
                    title: daylist.title,
                    subtitle: daylist.subtitle,
                    badge: `Daylist · ${daylist.dayName}`,
                    artwork: daylist.tracks[0]?.artwork || '',
                    gradient: daylist.gradient,
                    tracks: daylist.tracks,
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
                      artwork: daylist.tracks[0]?.artwork || '',
                      gradient: daylist.gradient,
                      tracks: daylist.tracks,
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
                  {daylist.tracks[0]?.artwork && (
                    <img
                      src={daylist.tracks[0].artwork}
                      alt=""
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
                      onPlayQueue(daylist.tracks, 0);
                    }}
                    aria-label={`Play ${daylist.title}`}
                    className="absolute bottom-2 right-2 z-20 w-10 h-10 rounded-full bg-white text-[#0B0D12] shadow-lg flex items-center justify-center opacity-90 sm:opacity-0 sm:translate-y-1 sm:group-hover:opacity-100 sm:group-hover:translate-y-0 transition-all hover:scale-105 active:scale-95"
                  >
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  </button>
                </div>
                <div className="text-sm font-semibold text-white truncate">{daylist.title}</div>
                <div className="text-xs text-zinc-400 truncate mt-0.5 tabular-nums">
                  {daylist.dayName} · {daylist.tracks.length} tracks
                </div>
              </div>
            )}

            {moodPlaylists.map((mood) => (
              <div
                key={`disc_${mood.id}`}
                role="button"
                tabIndex={0}
                onClick={() => (onOpenMoodPlaylist ? onOpenMoodPlaylist(mood) : onOpenMix?.(mood))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    if (onOpenMoodPlaylist) onOpenMoodPlaylist(mood);
                    else onOpenMix?.(mood);
                  }
                }}
                className="group snap-start w-[160px] sm:w-[180px] shrink-0 glass-card rounded-2xl p-3 text-left hover:bg-white/[0.1] luma-press cursor-pointer"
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
                  {mood.artwork && (
                    <img
                      src={mood.artwork}
                      alt=""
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
                      if (onQuickPlayMoodPlaylist) onQuickPlayMoodPlaylist(mood);
                      else if (mood.tracks.length > 0) onPlayQueue(mood.tracks, 0);
                      else if (onOpenMoodPlaylist) onOpenMoodPlaylist(mood);
                    }}
                    aria-label={`Play ${mood.title}`}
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
            ))}
          </div>
        </section>
      )}

      {/* Featured Charts */}
      {(featuredCharts.length > 0 || featuredChartsGlobalError || featuredChartsIndiaError || featuredChartsLoading) && (
        <section>
          <div className="flex items-center justify-between mb-4 gap-2">
            <h2 className="font-display text-lg font-semibold text-white">Featured Charts</h2>
            {onRetryFeaturedCharts && (
              <button
                type="button"
                onClick={onRetryFeaturedCharts}
                disabled={featuredChartsLoading}
                className="min-h-[36px] px-3 rounded-full bg-white/[0.06] border border-white/[0.1] text-xs font-medium text-zinc-200 hover:text-white hover:bg-white/[0.12] inline-flex items-center gap-1.5 transition-colors disabled:opacity-60 luma-press"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${featuredChartsLoading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            {featuredCharts.map((chart) => (
              <div
                key={`disc_${chart.id}`}
                role="button"
                tabIndex={0}
                onClick={() => onOpenMix?.(chart)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onOpenMix?.(chart);
                  }
                }}
                className="group glass-card rounded-2xl p-3 text-left hover:bg-white/[0.1] luma-press cursor-pointer"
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
      {popularAlbums.length > 0 && (
        <section>
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="font-display text-lg font-semibold text-white">Popular Albums and Singles</h2>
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
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
            {popularAlbums.slice(0, 8).map((alb) => (
              <button
                key={`disc_alb_${alb.id}`}
                type="button"
                onClick={() => onOpenAlbum?.(alb)}
                className="group glass-card rounded-2xl p-3 text-left hover:bg-white/[0.1] luma-press"
              >
                <Artwork
                  src={alb.artwork}
                  alt={alb.title}
                  className="w-full aspect-square mb-2.5 group-hover:scale-[1.02] transition-transform"
                  rounded="rounded-xl"
                />
                <div className="text-sm font-semibold text-white truncate">{alb.title}</div>
                <div className="text-xs text-zinc-400 truncate mt-0.5">
                  {alb.year ? `${alb.year} · ` : ''}{alb.artist}
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Discover Mixes Card Grid — click card body to inspect full tracklist, Play button to quick-play */}
      {cleanSections.length > 0 && (
        <section>
          <h2 className="font-display text-lg font-semibold text-white mb-4">Discover Mixes</h2>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            {cleanSections.map((section) => (
              <div
                key={`card_${section.id}`}
                role="button"
                tabIndex={0}
                onClick={() => {
                  if (onOpenMix) {
                    onOpenMix({
                      id: section.id,
                      title: section.title,
                      subtitle: section.subtitle,
                      badge: 'Discover Mix',
                      artwork: section.tracks[0]?.artwork || '',
                      tracks: section.tracks,
                      source: 'discover',
                    });
                  } else {
                    onPlayQueue(section.tracks, 0);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    if (onOpenMix) {
                      onOpenMix({
                        id: section.id,
                        title: section.title,
                        subtitle: section.subtitle,
                        badge: 'Discover Mix',
                        artwork: section.tracks[0]?.artwork || '',
                        tracks: section.tracks,
                        source: 'discover',
                      });
                    } else {
                      onPlayQueue(section.tracks, 0);
                    }
                  }
                }}
                className="group glass-card rounded-2xl p-3 text-left hover:bg-white/[0.1] luma-press cursor-pointer"
              >
                <div className="relative mb-2.5">
                  <Artwork
                    src={section.tracks[0]?.artwork || ''}
                    alt={section.title}
                    className="w-full aspect-square"
                    rounded="rounded-xl"
                  />
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onPlayQueue(section.tracks, 0);
                    }}
                    aria-label={`Play ${section.title}`}
                    title={`Quick play ${section.title}`}
                    className="absolute bottom-2 right-2 w-10 h-10 rounded-full bg-white text-[#0B0D12] shadow-lg flex items-center justify-center opacity-90 sm:opacity-0 sm:translate-y-1 sm:group-hover:opacity-100 sm:group-hover:translate-y-0 transition-all hover:scale-105 active:scale-95"
                  >
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  </button>
                </div>
                <div className="text-sm font-semibold text-white truncate">{section.title}</div>
                <div className="text-xs text-zinc-400 truncate mt-0.5">{section.subtitle}</div>
                <div className="text-[11px] text-zinc-500 mt-1 tabular-nums">
                  {section.tracks.length} {section.tracks.length === 1 ? 'track' : 'tracks'}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {loading && cleanSections.length === 0 ? (
        <div className="space-y-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 rounded-2xl bg-white/[0.04] animate-pulse" />
          ))}
        </div>
      ) : (
        cleanSections.map((section) => (
          <section key={section.id} className="space-y-3">
            <div className="flex items-end justify-between gap-4">
              <button
                type="button"
                onClick={() =>
                  onOpenMix?.({
                    id: section.id,
                    title: section.title,
                    subtitle: section.subtitle,
                    badge: 'Discover Mix',
                    artwork: section.tracks[0]?.artwork || '',
                    tracks: section.tracks,
                    source: 'discover',
                  })
                }
                className="text-left group min-w-0"
              >
                <h2 className="font-display text-xl font-semibold text-white group-hover:underline underline-offset-4 truncate">
                  {section.title}
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5 truncate">
                  {section.subtitle} · {section.tracks.length} tracks
                </p>
              </button>
              <div className="flex items-center gap-2 shrink-0">
                {onOpenMix && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenMix({
                        id: section.id,
                        title: section.title,
                        subtitle: section.subtitle,
                        badge: 'Discover Mix',
                        artwork: section.tracks[0]?.artwork || '',
                        tracks: section.tracks,
                        source: 'discover',
                      })
                    }
                    className="hidden sm:inline-flex min-h-[38px] px-3.5 rounded-full bg-white/[0.06] hover:bg-white/14 text-xs font-medium text-zinc-200 items-center transition-colors whitespace-nowrap"
                  >
                    View mix
                  </button>
                )}
                {section.tracks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onPlayQueue(section.tracks, 0)}
                    className="min-h-[38px] px-4 rounded-full bg-white/10 hover:bg-white/20 text-xs font-medium text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    Play all
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-0.5">
              {section.tracks.slice(0, 6).map((track, idx) => (
                <TrackRow
                  key={track.id}
                  track={track}
                  index={idx}
                  isCurrent={currentTrack?.id === track.id}
                  isPlaying={isPlaying}
                  isLiked={likedIds.has(track.id)}
                  isOfflineSaved={offlineIds.has(track.id)}
                  playlists={playlists}
                  onPlay={() => onPlayQueue(section.tracks, idx)}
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
        ))
      )}
    </div>
  );
}
