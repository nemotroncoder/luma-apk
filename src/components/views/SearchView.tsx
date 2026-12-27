import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Clock,
  Disc3,
  Download,
  Heart,
  ListMusic,
  ListPlus,
  Loader2,
  MoreVertical,
  Pause,
  Play,
  Radio,
  Search as SearchIcon,
  Trash2,
  X,
} from 'lucide-react';
import { formatTime } from '../../lib/constants';
import {
  deriveArtistsFromTracks,
  getPrimaryArtistNormalized,
  isSongTitleOrLyricQuery,
  rankSearchTracks,
  type SearchPersonalization,
} from '../../lib/searchRanker';
import { buildVibeProfileSummary } from '../../lib/trackVibeClassifier';
import {
  fuzzyLocalSearch,
  getInstantCachedSearch,
  searchDedupeKey,
  smartWaterfallSearch,
} from '../../lib/waterfallSearch';
import type {
  AlbumSummary,
  ArtistSummary,
  Playlist,
  PlaylistSummary,
  SearchHistoryItem,
  Track,
} from '../../types/music';
import { Artwork } from '../Artwork';
import { ArtistLinks } from '../ArtistLinks';
import { EmptyStateCard } from '../EmptyStateCard';
import { SearchSkeletonList } from '../GlassSkeletons';
import { TrackRow } from '../TrackRow';

type SearchFilter = 'all' | 'tracks' | 'artists' | 'albums' | 'playlists';

interface SearchViewProps {
  history: SearchHistoryItem[];
  localPool?: Track[];
  onAddHistory: (item: Omit<SearchHistoryItem, 'id' | 'timestamp'>) => void;
  onRemoveHistory: (id: string) => void;
  onClearHistory: () => void;
  onPlayQueue: (tracks: Track[], startIndex?: number) => void;
  onPlaySearchTrack?: (track: Track) => void;
  currentTrack: Track | null;
  isPlaying: boolean;
  likedIds: Set<string>;
  offlineIds: Set<string>;
  playlists: Playlist[];
  onToggleLike: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onStartRadio: (track: Track) => void;
  onArtistClick: (artistName: string, artistId?: string) => void;
  onOpenAlbum?: (album: AlbumSummary) => void;
  onOpenPlaylist?: (playlist: PlaylistSummary) => void;
  onSaveOffline: (track: Track) => void;
  onAddToPlaylist: (playlistId: string, track: Track) => void;
  initialQuery?: string;
  onQueryChange?: (query: string) => void;
}

const FILTER_OPTIONS: Array<{ id: SearchFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'tracks', label: 'Tracks' },
  { id: 'artists', label: 'Artists' },
  { id: 'albums', label: 'Albums' },
  { id: 'playlists', label: 'Playlists' },
];

export function SearchView({
  history,
  localPool = [],
  onAddHistory,
  onRemoveHistory,
  onClearHistory,
  onPlayQueue,
  onPlaySearchTrack,
  currentTrack,
  isPlaying,
  likedIds,
  offlineIds,
  playlists,
  onToggleLike,
  onAddToQueue,
  onStartRadio,
  onArtistClick,
  onOpenAlbum,
  onOpenPlaylist,
  onSaveOffline,
  onAddToPlaylist,
  initialQuery = '',
  onQueryChange,
}: SearchViewProps) {
  const [query, setQuery] = useState(initialQuery);
  const [filter, setFilter] = useState<SearchFilter>('all');
  const [results, setResults] = useState<Track[]>([]);
  const [youtubeTracks, setYoutubeTracks] = useState<Track[]>([]);
  const [artists, setArtists] = useState<ArtistSummary[]>([]);
  const [albums, setAlbums] = useState<AlbumSummary[]>([]);
  const [searchPlaylists, setSearchPlaylists] = useState<PlaylistSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [nextPage, setNextPage] = useState(2);
  const [searchedQuery, setSearchedQuery] = useState('');
  const [tierNote, setTierNote] = useState<string>('');
  const [mobileMenuTrackId, setMobileMenuTrackId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const reqIdRef = useRef(0);

  // Sync external URL ?q= updates (e.g. Back/Forward navigation or direct reload)
  useEffect(() => {
    if (typeof initialQuery === 'string' && initialQuery !== query) {
      setQuery(initialQuery);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery]);

  useEffect(() => {
    onQueryChange?.(query);
  }, [onQueryChange, query]);

  // Build lightweight personalization profile from liked tracks + search history
  const personalization = useMemo<SearchPersonalization>(() => {
    const likedArtists = new Set<string>();
    for (const t of localPool) {
      if (likedIds.has(t.id)) {
        const primary = getPrimaryArtistNormalized(t.artist);
        if (primary) likedArtists.add(primary);
      }
    }
    const historyArtistCounts = new Map<string, number>();
    for (const h of history) {
      const artistStr = h.track?.artist || (h.type === 'artist' ? h.label : '');
      const primary = getPrimaryArtistNormalized(artistStr);
      if (primary) {
        historyArtistCounts.set(primary, (historyArtistCounts.get(primary) || 0) + 1);
      }
    }
    const likedTracksList = localPool.filter((t) => likedIds.has(t.id));
    const historyTracksList = history
      .map((h) => h.track)
      .filter((t): t is Track => Boolean(t));
    const vibeProfile = buildVibeProfileSummary([...likedTracksList, ...historyTracksList]);
    return { likedIds, likedArtists, historyArtistCounts, vibeProfile };
  }, [likedIds, localPool, history]);

  const personalizationRef = useRef(personalization);
  personalizationRef.current = personalization;

  // Close mobile row action menu when clicking outside
  useEffect(() => {
    if (!mobileMenuTrackId) return;
    const onDocClick = () => setMobileMenuTrackId(null);
    window.addEventListener('click', onDocClick);
    return () => window.removeEventListener('click', onDocClick);
  }, [mobileMenuTrackId]);

  // Instant typo-tolerant local fuzzy match + 150ms debounced multi-type remote search
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setYoutubeTracks([]);
      setArtists([]);
      setAlbums([]);
      setSearchPlaylists([]);
      setHasMore(false);
      setNextPage(2);
      setSearchedQuery('');
      setLoading(false);
      setLoadingMore(false);
      setTierNote('');
      return;
    }

    // 0ms instant hit for repeated / backspaced queries cached in memory
    const cachedHit = getInstantCachedSearch(trimmed);
    if (cachedHit) {
      setResults(rankSearchTracks(cachedHit.tracks, trimmed, personalizationRef.current));
      setYoutubeTracks(
        rankSearchTracks(cachedHit.youtubeTracks || [], trimmed, personalizationRef.current)
      );
      setArtists(cachedHit.artists);
      setAlbums(cachedHit.albums || []);
      setSearchPlaylists(cachedHit.playlists || []);
      setHasMore(Boolean(cachedHit.hasMore));
      setNextPage(cachedHit.nextPage || 2);
      setSearchedQuery(trimmed);
      setLoading(false);
      setTierNote(cachedHit.groundTruthMatched ? 'Verified match' : 'Instant match');
      return;
    }

    // Immediate fuzzy match from cached history / liked / trending tracks
    const historyTracks = history.map((h) => h.track).filter((t): t is Track => Boolean(t));
    const localHits = rankSearchTracks(
      fuzzyLocalSearch(trimmed, [...historyTracks, ...localPool], 10),
      trimmed,
      personalizationRef.current
    ).slice(0, 6);
    if (localHits.length > 0) {
      setResults(localHits);
      setTierNote('Instant match');
    }

    setLoading(true);
    setYoutubeTracks([]);
    setHasMore(false);
    setNextPage(2);
    const controller = new AbortController();
    const currentReqId = ++reqIdRef.current;
    const timer = window.setTimeout(async () => {
      try {
        const res = await smartWaterfallSearch(
          trimmed,
          controller.signal,
          (partial) => {
            if (currentReqId !== reqIdRef.current) return;
            setResults(rankSearchTracks(partial.tracks, trimmed, personalizationRef.current));
            setSearchedQuery(trimmed);
            setTierNote('Fast match');
          },
          { includeFallback: true }
        );
        if (currentReqId !== reqIdRef.current) return;
        if (res.tracks.length > 0) {
          setResults(rankSearchTracks(res.tracks, trimmed, personalizationRef.current));
        } else if (localHits.length === 0) {
          setResults([]);
        }
        setYoutubeTracks(
          rankSearchTracks(res.youtubeTracks || [], trimmed, personalizationRef.current)
        );
        setArtists(res.artists);
        setAlbums(res.albums || []);
        setSearchPlaylists(res.playlists || []);
        setHasMore(Boolean(res.hasMore));
        setNextPage(res.nextPage || 2);
        setSearchedQuery(trimmed);
        setTierNote(
          res.tierUsed === 2
            ? 'Extended match'
            : res.groundTruthMatched
              ? 'Verified match'
              : localHits.length > 0
                ? 'Local match'
                : ''
        );
      } finally {
        if (currentReqId === reqIdRef.current) {
          setLoading(false);
        }
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, history, localPool]);

  const handleLoadMore = useCallback(async () => {
    const trimmed = query.trim();
    if (!trimmed || loading || loadingMore || !hasMore) return;
    const currentReqId = reqIdRef.current;
    setLoadingMore(true);
    try {
      const more = await smartWaterfallSearch(trimmed, undefined, undefined, { page: nextPage });
      if (currentReqId !== reqIdRef.current) return;
      if (more.tracks.length > 0) {
        setResults((prev) => {
          const seen = new Set(prev.map(searchDedupeKey));
          const additions = more.tracks.filter((t) => {
            const key = searchDedupeKey(t);
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          });
          return [...prev, ...additions];
        });
      }
      setHasMore(Boolean(more.hasMore) && more.tracks.length > 0);
      setNextPage(more.nextPage || nextPage + 1);
    } finally {
      if (currentReqId === reqIdRef.current) {
        setLoadingMore(false);
      }
    }
  }, [query, loading, loadingMore, hasMore, nextPage]);

  // Subtle auto-load when user scrolls near the bottom of Tracks
  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || !hasMore || loading || loadingMore) return;
    if (filter !== 'all' && filter !== 'tracks') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void handleLoadMore();
        }
      },
      { rootMargin: '220px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, loading, loadingMore, filter, handleLoadMore]);

  const handlePlayTrackFromList = (list: Track[], idx: number) => {
    const track = list[idx];
    if (!track) return;
    onAddHistory({
      query: query.trim() || track.title,
      type: 'track',
      label: track.title,
      sublabel: track.artist,
      artwork: track.artwork,
      track,
    });
    if (onPlaySearchTrack) {
      onPlaySearchTrack(track);
    } else {
      onPlayQueue(list, idx);
    }
  };

  const handlePlayFromResults = (idx: number) => handlePlayTrackFromList(results, idx);
  const handlePlayFromYouTube = (idx: number) => handlePlayTrackFromList(youtubeTracks, idx);

  const isSongQuery = useMemo(() => isSongTitleOrLyricQuery(query), [query]);

  // Strictly derive Artists from top-ranked matching tracks (never show unrelated cached/popular singers)
  const displayArtists = useMemo<ArtistSummary[]>(() => {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const rankedCombined = rankSearchTracks(
      [...results, ...youtubeTracks],
      trimmed,
      personalizationRef.current
    );
    return deriveArtistsFromTracks(rankedCombined, trimmed, artists, 10);
  }, [artists, results, youtubeTracks, query]);

  const handleOpenArtist = (artist: ArtistSummary) => {
    onAddHistory({
      query: artist.name,
      type: 'artist',
      label: artist.name,
      sublabel: artist.genre || 'Artist',
      artwork: artist.artwork,
      artist,
    });
    const safeId =
      artist.id && !/^(yt_|popular_|seed_|derived_)/.test(artist.id) ? artist.id : undefined;
    onArtistClick(artist.name, safeId);
  };

  const showArtists = (filter === 'all' || filter === 'artists') && displayArtists.length > 0;
  const showAlbums = (filter === 'all' || filter === 'albums') && albums.length > 0;
  const showPlaylists = (filter === 'all' || filter === 'playlists') && searchPlaylists.length > 0;
  const showTracks = filter === 'all' || filter === 'tracks';

  const getCountForFilter = (id: SearchFilter): number | null => {
    if (!query.trim()) return null;
    if (id === 'tracks') return results.length + youtubeTracks.length;
    if (id === 'artists') return displayArtists.length;
    if (id === 'albums') return albums.length;
    if (id === 'playlists') return searchPlaylists.length;
    return null;
  };

  return (
    <div className="space-y-6 pb-10">
      <header className="space-y-4">
        <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-white">
          Search
        </h1>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const trimmed = query.trim();
            if (!trimmed) return;
            onAddHistory({
              query: trimmed,
              type: 'query',
              label: trimmed,
              sublabel: 'Search',
            });
            inputRef.current?.blur();
          }}
          className="relative"
        >
          <SearchIcon className="w-5 h-5 text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={inputRef}
            type="search"
            enterKeyHint="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Songs, artists, albums, playlists..."
            className="w-full min-h-[52px] pl-12 pr-12 rounded-2xl glass-subtle text-white placeholder:text-zinc-500 text-base focus:outline-none focus:ring-2 focus:ring-white/25 transition-shadow"
            autoComplete="off"
          />
          {loading ? (
            <Loader2 className="w-4 h-4 text-zinc-300 animate-spin absolute right-4 top-1/2 -translate-y-1/2" />
          ) : (
            query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setFilter('all');
                  inputRef.current?.focus();
                }}
                aria-label="Clear search"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-zinc-400 hover:text-white absolute right-1 top-1/2 -translate-y-1/2"
              >
                <X className="w-4 h-4" />
              </button>
            )
          )}
        </form>

        {/* Category Filter Chips */}
        {query.trim() && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
            {FILTER_OPTIONS.map((opt) => {
              const active = filter === opt.id;
              const count = getCountForFilter(opt.id);
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFilter(opt.id)}
                  className={`shrink-0 min-h-[38px] px-4 rounded-full text-xs sm:text-sm font-medium transition-colors ${
                    active
                      ? 'bg-white text-[#0B0D12]'
                      : 'bg-white/[0.06] text-zinc-300 hover:bg-white/12 hover:text-white'
                  }`}
                >
                  {opt.label}
                  {count !== null && count > 0 ? (
                    <span className={`ml-1.5 tabular-nums text-[11px] ${active ? 'text-[#0B0D12]/70' : 'text-zinc-500'}`}>
                      {count}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        )}
      </header>

      {/* Search History when empty */}
      {!query.trim() && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-white">Recent Searches</h2>
            {history.length > 0 && (
              <button
                type="button"
                onClick={onClearHistory}
                className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white transition-colors min-h-[36px] px-2"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear all
              </button>
            )}
          </div>

          {history.length === 0 ? (
            <div className="glass-subtle rounded-2xl p-8 text-center">
              <p className="text-sm text-zinc-400">
                Start typing above for instant live results across songs, artists, albums & playlists.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 mt-4">
                {['Garvit - Priyansh', 'Kesariya', 'Blinding Lights', 'Tum Hi Ho', 'Die With A Smile'].map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => {
                      setQuery(s);
                      onAddHistory({ query: s, type: 'query', label: s, sublabel: 'Search' });
                    }}
                    className="px-3.5 py-2 rounded-full bg-white/[0.06] hover:bg-white/12 text-xs text-zinc-200 transition-colors min-h-[36px]"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-1">
              {history.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-white/[0.06] transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onAddHistory({
                        query: item.query,
                        type: item.type,
                        label: item.label,
                        sublabel: item.sublabel,
                        artwork: item.artwork,
                        track: item.track,
                        artist: item.artist,
                      });
                      if (item.type === 'artist' && item.artist) {
                        onArtistClick(item.artist.name, item.artist.id);
                      } else if (item.type === 'track' && item.track) {
                        if (onPlaySearchTrack) {
                          onPlaySearchTrack(item.track);
                        } else {
                          onPlayQueue([item.track], 0);
                        }
                      } else {
                        setQuery(item.query);
                      }
                    }}
                    className="flex items-center gap-3 flex-1 min-w-0 text-left"
                  >
                    {item.artwork ? (
                      <Artwork
                        src={item.artwork}
                        alt={item.label}
                        className="w-10 h-10"
                        rounded={item.type === 'artist' ? 'rounded-full' : 'rounded-lg'}
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-lg bg-white/[0.06] flex items-center justify-center text-zinc-400 shrink-0">
                        <Clock className="w-4 h-4" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-zinc-100 truncate">{item.label}</div>
                      {item.sublabel && (
                        <div className="text-xs text-zinc-400 truncate">{item.sublabel}</div>
                      )}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveHistory(item.id)}
                    aria-label={`Remove ${item.label} from history`}
                    className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-zinc-500 hover:text-white hover:bg-white/10"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Multi-Type Live Results */}
      {query.trim() && (
        <div className="flex flex-col gap-5 md:gap-7">
          {/* Top Result Card (mobile always; desktop too when query looks like a song/lyric) */}
          {filter === 'all' && (results.length > 0 || youtubeTracks.length > 0) && (() => {
            const topFromPrimary = results.length > 0;
            const top = topFromPrimary ? results[0] : youtubeTracks[0];
            const isTopCurrent = currentTrack?.id === top.id;
            return (
              <section className={isSongQuery ? 'md:order-1' : 'md:hidden'}>
                <button
                  type="button"
                  onClick={() => (topFromPrimary ? handlePlayFromResults(0) : handlePlayFromYouTube(0))}
                  className="w-full md:max-w-xl flex items-center gap-3.5 p-3 rounded-2xl bg-[#12151E]/90 border border-white/[0.08] hover:bg-white/[0.08] active:scale-[0.99] transition-all text-left"
                >
                  <Artwork
                    src={top.artwork}
                    alt={top.title}
                    className="w-14 h-14 md:w-16 md:h-16 shrink-0"
                    rounded="rounded-lg"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-medium uppercase tracking-wider text-emerald-400/90 leading-tight mb-0.5">
                      Top Result
                    </div>
                    <div className={`text-[15px] md:text-base font-semibold truncate leading-snug ${isTopCurrent ? 'text-emerald-300' : 'text-white'}`}>
                      {top.title}
                    </div>
                    <div className="text-[12px] md:text-xs text-zinc-400 truncate leading-tight mt-0.5">
                      {top.artist}
                      {top.duration > 0 ? ` · ${formatTime(top.duration)}` : ''}
                    </div>
                  </div>
                  <div className="w-11 h-11 rounded-full bg-white text-[#0B0D12] flex items-center justify-center shrink-0">
                    {isTopCurrent && isPlaying ? (
                      <Pause className="w-4 h-4 fill-current" />
                    ) : (
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    )}
                  </div>
                </button>
              </section>
            );
          })()}

          {showTracks && (results.length > 0 || loading || youtubeTracks.length === 0) && (
            <section className={isSongQuery ? 'md:order-2' : 'md:order-3'}>
              <div className="flex items-center justify-between mb-1.5 md:mb-2">
                <h2 className="text-xs md:text-sm font-medium text-zinc-400">
                  {loading && results.length === 0
                    ? 'Searching...'
                    : `Tracks${results.length > 0 ? ` · ${results.length}` : ''}`}
                </h2>
                {tierNote && !loading && (
                  <span className="text-[11px] md:text-xs text-zinc-500">{tierNote}</span>
                )}
              </div>

              {loading && results.length === 0 ? (
                <SearchSkeletonList rows={6} />
              ) : results.length === 0 && youtubeTracks.length === 0 && !loading && searchedQuery ? (
                <EmptyStateCard
                  icon={SearchIcon}
                  title={`No tracks matched "${searchedQuery}"`}
                  description="Try checking the spelling, searching by artist name, or clearing your search."
                  actionLabel="Clear Search"
                  onAction={() => {
                    setQuery('');
                    setFilter('all');
                    inputRef.current?.focus();
                  }}
                />
              ) : (
                <>
                  {/* Compact Mobile Track List (< 768px): ~58px row height, 7-9 tracks per screen */}
                  <div className="md:hidden divide-y divide-white/[0.04]">
                    {results.map((track, idx) => {
                      const isCurrent = currentTrack?.id === track.id;
                      const isLiked = likedIds.has(track.id);
                      const isOffline = offlineIds.has(track.id);
                      const menuOpen = mobileMenuTrackId === track.id;
                      return (
                        <div
                          key={track.id}
                          className={`relative flex items-center gap-3 py-2 min-h-[58px] px-1 rounded-lg transition-colors ${
                            isCurrent ? 'bg-white/[0.06]' : 'active:bg-white/[0.05]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => handlePlayFromResults(idx)}
                            className="flex items-center gap-3 flex-1 min-w-0 text-left min-h-[44px]"
                          >
                            <div className="relative w-[46px] h-[46px] shrink-0">
                              <Artwork
                                src={track.artwork}
                                alt={track.title}
                                className="w-[46px] h-[46px]"
                                rounded="rounded-md"
                              />
                              {isCurrent && (
                                <div className="absolute inset-0 rounded-md bg-black/45 flex items-center justify-center">
                                  {isPlaying ? (
                                    <Pause className="w-4 h-4 text-emerald-300 fill-current" />
                                  ) : (
                                    <Play className="w-4 h-4 text-white fill-current ml-0.5" />
                                  )}
                                </div>
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div
                                className={`text-[14px] font-medium truncate leading-tight ${
                                  isCurrent ? 'text-emerald-300' : 'text-zinc-100'
                                }`}
                              >
                                {track.title}
                              </div>
                              <div className="text-[12px] text-zinc-400 truncate leading-tight mt-1">
                                <ArtistLinks
                                  artists={track.artist}
                                  primaryArtistId={track.artistId}
                                  onArtistClick={onArtistClick}
                                  linkClassName="hover:text-zinc-100 hover:underline cursor-pointer transition-colors"
                                />
                              </div>
                            </div>
                          </button>

                          <div className="flex items-center shrink-0">
                            {track.duration > 0 && (
                              <span className="text-[11px] text-zinc-500 tabular-nums pr-0.5">
                                {formatTime(track.duration)}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setMobileMenuTrackId(menuOpen ? null : track.id);
                              }}
                              aria-label={`More options for ${track.title}`}
                              className="w-11 h-11 -mr-1.5 flex items-center justify-center rounded-full text-zinc-400 active:bg-white/10"
                            >
                              <MoreVertical className="w-4 h-4" />
                            </button>
                          </div>

                          {menuOpen && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="absolute right-2 top-[54px] z-30 w-52 rounded-xl bg-[#12151E]/95 border border-white/10 shadow-2xl py-1.5"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  onToggleLike(track);
                                  setMobileMenuTrackId(null);
                                }}
                                className="w-full px-3.5 min-h-[44px] flex items-center gap-3 text-sm text-zinc-100 active:bg-white/10 text-left"
                              >
                                <Heart className={`w-4 h-4 ${isLiked ? 'text-rose-400 fill-current' : 'text-zinc-400'}`} />
                                {isLiked ? 'Remove Like' : 'Like Song'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onAddToQueue(track);
                                  setMobileMenuTrackId(null);
                                }}
                                className="w-full px-3.5 min-h-[44px] flex items-center gap-3 text-sm text-zinc-100 active:bg-white/10 text-left"
                              >
                                <ListPlus className="w-4 h-4 text-zinc-400" />
                                Add to Queue
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onStartRadio(track);
                                  setMobileMenuTrackId(null);
                                }}
                                className="w-full px-3.5 min-h-[44px] flex items-center gap-3 text-sm text-zinc-100 active:bg-white/10 text-left"
                              >
                                <Radio className="w-4 h-4 text-zinc-400" />
                                Start Radio
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onSaveOffline(track);
                                  setMobileMenuTrackId(null);
                                }}
                                className="w-full px-3.5 min-h-[44px] flex items-center gap-3 text-sm text-zinc-100 active:bg-white/10 text-left"
                              >
                                {isOffline ? (
                                  <Check className="w-4 h-4 text-emerald-400" />
                                ) : (
                                  <Download className="w-4 h-4 text-zinc-400" />
                                )}
                                {isOffline ? 'Saved Offline' : 'Save Offline'}
                              </button>
                              {playlists.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onAddToPlaylist(playlists[0].id, track);
                                    setMobileMenuTrackId(null);
                                  }}
                                  className="w-full px-3.5 min-h-[44px] flex items-center gap-3 text-sm text-zinc-100 active:bg-white/10 text-left truncate"
                                >
                                  <ListMusic className="w-4 h-4 text-zinc-400 shrink-0" />
                                  <span className="truncate">Add to {playlists[0].name}</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop Track List (md+ unchanged) */}
                  <div className="hidden md:block space-y-0.5">
                    {results.map((track, idx) => (
                      <TrackRow
                        key={track.id}
                        track={track}
                        index={idx}
                        isCurrent={currentTrack?.id === track.id}
                        isPlaying={isPlaying}
                        isLiked={likedIds.has(track.id)}
                        isOfflineSaved={offlineIds.has(track.id)}
                        playlists={playlists}
                        onPlay={() => handlePlayFromResults(idx)}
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
              )}

              {/* Load More / Infinite Scroll Sentinel */}
              {hasMore && (
                <div ref={loadMoreRef} className="pt-4 flex justify-center">
                  <button
                    type="button"
                    onClick={() => void handleLoadMore()}
                    disabled={loadingMore}
                    className="min-h-[44px] px-6 rounded-full glass-subtle hover:bg-white/12 text-sm font-medium text-zinc-200 inline-flex items-center gap-2 transition-colors disabled:opacity-60"
                  >
                    {loadingMore ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Loading more tracks...
                      </>
                    ) : (
                      'Load more tracks'
                    )}
                  </button>
                </div>
              )}
            </section>
          )}

          {/* Dedicated "From YouTube" section so niche/indie fallback matches are always visible */}
          {showTracks && youtubeTracks.length > 0 && (
            <section className={isSongQuery ? 'md:order-3' : 'md:order-4'}>
              <div className="flex items-center justify-between mb-1.5 md:mb-2">
                <h2 className="text-xs md:text-sm font-medium text-zinc-300 flex items-center gap-2">
                  <span>From YouTube</span>
                  <span className="text-[11px] font-normal text-zinc-500 tabular-nums">
                    {youtubeTracks.length}
                  </span>
                </h2>
                <span className="text-[11px] text-zinc-500">Extended catalog</span>
              </div>

              {/* Compact Mobile YouTube Rows (< 768px) */}
              <div className="md:hidden divide-y divide-white/[0.04]">
                {youtubeTracks.map((track, idx) => {
                  const isCurrent = currentTrack?.id === track.id;
                  return (
                    <div
                      key={track.id}
                      className={`relative flex items-center gap-3 py-2 min-h-[58px] px-1 rounded-lg transition-colors ${
                        isCurrent ? 'bg-white/[0.06]' : 'active:bg-white/[0.05]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handlePlayFromYouTube(idx)}
                        className="flex items-center gap-3 flex-1 min-w-0 text-left min-h-[44px]"
                      >
                        <div className="relative w-[46px] h-[46px] shrink-0">
                          <Artwork
                            src={track.artwork}
                            alt={track.title}
                            className="w-[46px] h-[46px]"
                            rounded="rounded-md"
                          />
                          {isCurrent && (
                            <div className="absolute inset-0 rounded-md bg-black/45 flex items-center justify-center">
                              {isPlaying ? (
                                <Pause className="w-4 h-4 text-emerald-300 fill-current" />
                              ) : (
                                <Play className="w-4 h-4 text-white fill-current ml-0.5" />
                              )}
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div
                            className={`text-[14px] font-medium truncate leading-tight ${
                              isCurrent ? 'text-emerald-300' : 'text-zinc-100'
                            }`}
                          >
                            {track.title}
                          </div>
                          <div className="text-[12px] text-zinc-400 truncate leading-tight mt-1">
                            <ArtistLinks
                              artists={track.artist}
                              primaryArtistId={track.artistId}
                              onArtistClick={onArtistClick}
                              linkClassName="hover:text-zinc-100 hover:underline cursor-pointer transition-colors"
                            />
                          </div>
                        </div>
                      </button>
                      <div className="flex items-center shrink-0">
                        {track.duration > 0 && (
                          <span className="text-[11px] text-zinc-500 tabular-nums pr-0.5">
                            {formatTime(track.duration)}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onAddToQueue(track);
                          }}
                          aria-label={`Add ${track.title} to queue`}
                          className="w-11 h-11 -mr-1.5 flex items-center justify-center rounded-full text-zinc-400 active:bg-white/10"
                        >
                          <ListPlus className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop YouTube Track List */}
              <div className="hidden md:block space-y-0.5">
                {youtubeTracks.map((track, idx) => (
                  <TrackRow
                    key={track.id}
                    track={track}
                    index={idx}
                    isCurrent={currentTrack?.id === track.id}
                    isPlaying={isPlaying}
                    isLiked={likedIds.has(track.id)}
                    isOfflineSaved={offlineIds.has(track.id)}
                    playlists={playlists}
                    onPlay={() => handlePlayFromYouTube(idx)}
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
          )}

          {showArtists && (
            <section className={isSongQuery ? 'md:order-4' : 'md:order-2'}>
              <div className="flex items-center justify-between mb-2 md:mb-3">
                <h2 className="text-xs md:text-sm font-medium text-zinc-400">Artists</h2>
                <span className="text-[11px] md:text-xs text-zinc-500 tabular-nums">{displayArtists.length}</span>
              </div>
              {/* Compact Mobile Artist Rows (< 768px) */}
              <div className="md:hidden divide-y divide-white/[0.04]">
                {(filter === 'artists' ? displayArtists : displayArtists.slice(0, 5)).map((artist, idx) => (
                  <button
                    key={`m_${artist.id}_${idx}`}
                    type="button"
                    onClick={() => handleOpenArtist(artist)}
                    className="w-full flex items-center gap-3 py-2 px-1 min-h-[56px] text-left active:bg-white/[0.05] rounded-lg"
                  >
                    <Artwork
                      src={artist.artwork}
                      alt={artist.name}
                      className="w-11 h-11 shrink-0"
                      rounded="rounded-full"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-medium text-white truncate">{artist.name}</div>
                      <div className="text-[12px] text-zinc-400 truncate">{artist.genre || 'Artist'}</div>
                    </div>
                  </button>
                ))}
              </div>
              {/* Desktop Artists Grid (md+ unchanged) */}
              <div className="hidden md:grid md:grid-cols-3 lg:grid-cols-4 gap-3">
                {(filter === 'artists' ? displayArtists : displayArtists.slice(0, 8)).map((artist, idx) => (
                  <button
                    key={`${artist.id}_${idx}`}
                    type="button"
                    onClick={() => handleOpenArtist(artist)}
                    className="flex items-center gap-3 p-2.5 rounded-2xl glass-card hover:bg-white/10 text-left luma-press luma-hover-lift min-h-[60px]"
                  >
                    <Artwork
                      src={artist.artwork}
                      alt={artist.name}
                      className="w-11 h-11 shrink-0"
                      rounded="rounded-full"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-white truncate">{artist.name}</div>
                      <div className="text-xs text-zinc-400 truncate">{artist.genre || 'Artist'}</div>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {filter === 'artists' && displayArtists.length === 0 && !loading && (
            <EmptyStateCard
              icon={SearchIcon}
              title="No matching artists"
              description={`No artists matched "${searchedQuery || query}".`}
              actionLabel="View All Results"
              onAction={() => setFilter('all')}
            />
          )}

          {showAlbums && (
            <section className="md:order-5">
              <div className="flex items-center justify-between mb-2 md:mb-3">
                <h2 className="text-xs md:text-sm font-medium text-zinc-400">Albums & Singles</h2>
                <span className="text-[11px] md:text-xs text-zinc-500 tabular-nums">{albums.length}</span>
              </div>
              {/* Compact Mobile Album Rows (< 768px) */}
              <div className="md:hidden divide-y divide-white/[0.04]">
                {(filter === 'albums' ? albums : albums.slice(0, 5)).map((alb) => (
                  <button
                    key={`m_${alb.id}`}
                    type="button"
                    onClick={() => {
                      onAddHistory({
                        query: alb.title,
                        type: 'query',
                        label: alb.title,
                        sublabel: alb.artist || 'Album',
                        artwork: alb.artwork,
                      });
                      onOpenAlbum?.(alb);
                    }}
                    className="w-full flex items-center gap-3 py-2 px-1 min-h-[56px] text-left active:bg-white/[0.05] rounded-lg"
                  >
                    <Artwork
                      src={alb.artwork}
                      alt={alb.title}
                      className="w-11 h-11 shrink-0"
                      rounded="rounded-md"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-medium text-white truncate">{alb.title}</div>
                      <div className="text-[12px] text-zinc-400 truncate tabular-nums">
                        {alb.year ? `${alb.year} · ` : ''}
                        {alb.artist || 'Album'}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
              {/* Desktop Albums Grid (md+ unchanged) */}
              <div className="hidden md:grid md:grid-cols-3 lg:grid-cols-4 gap-3.5">
                {(filter === 'albums' ? albums : albums.slice(0, 8)).map((alb) => (
                  <button
                    key={alb.id}
                    type="button"
                    onClick={() => {
                      onAddHistory({
                        query: alb.title,
                        type: 'query',
                        label: alb.title,
                        sublabel: alb.artist || 'Album',
                        artwork: alb.artwork,
                      });
                      onOpenAlbum?.(alb);
                    }}
                    className="group glass-card rounded-2xl p-3 text-left hover:bg-white/10 luma-press luma-hover-lift"
                  >
                    <Artwork
                      src={alb.artwork}
                      alt={alb.title}
                      className="w-full aspect-square mb-2.5 group-hover:scale-[1.02] transition-transform"
                      rounded="rounded-xl"
                    />
                    <div className="text-sm font-medium text-white truncate">{alb.title}</div>
                    <div className="text-xs text-zinc-400 truncate mt-0.5 tabular-nums">
                      {alb.year ? `${alb.year} · ` : ''}
                      {alb.artist || 'Album'}
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {filter === 'albums' && albums.length === 0 && !loading && (
            <EmptyStateCard
              icon={Disc3}
              title="No matching albums"
              description={`No albums matched "${searchedQuery || query}".`}
              actionLabel="View All Results"
              onAction={() => setFilter('all')}
            />
          )}

          {showPlaylists && (
            <section className="md:order-6">
              <div className="flex items-center justify-between mb-2 md:mb-3">
                <h2 className="text-xs md:text-sm font-medium text-zinc-400">Playlists</h2>
                <span className="text-[11px] md:text-xs text-zinc-500 tabular-nums">{searchPlaylists.length}</span>
              </div>
              {/* Compact Mobile Playlist Rows (< 768px) */}
              <div className="md:hidden divide-y divide-white/[0.04]">
                {(filter === 'playlists' ? searchPlaylists : searchPlaylists.slice(0, 5)).map((pl) => (
                  <button
                    key={`m_${pl.id}`}
                    type="button"
                    onClick={() => {
                      onAddHistory({
                        query: pl.title,
                        type: 'query',
                        label: pl.title,
                        sublabel: pl.subtitle || 'Playlist',
                        artwork: pl.artwork,
                      });
                      onOpenPlaylist?.(pl);
                    }}
                    className="w-full flex items-center gap-3 py-2 px-1 min-h-[56px] text-left active:bg-white/[0.05] rounded-lg"
                  >
                    <Artwork
                      src={pl.artwork}
                      alt={pl.title}
                      className="w-11 h-11 shrink-0"
                      rounded="rounded-md"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-medium text-white truncate">{pl.title}</div>
                      <div className="text-[12px] text-zinc-400 truncate tabular-nums">
                        {pl.trackCount ? `${pl.trackCount} tracks` : pl.subtitle || 'Playlist'}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
              {/* Desktop Playlists Grid (md+ unchanged) */}
              <div className="hidden md:grid md:grid-cols-3 lg:grid-cols-4 gap-3.5">
                {(filter === 'playlists' ? searchPlaylists : searchPlaylists.slice(0, 8)).map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => {
                      onAddHistory({
                        query: pl.title,
                        type: 'query',
                        label: pl.title,
                        sublabel: pl.subtitle || 'Playlist',
                        artwork: pl.artwork,
                      });
                      onOpenPlaylist?.(pl);
                    }}
                    className="group glass-card rounded-2xl p-3 text-left hover:bg-white/10 luma-press luma-hover-lift"
                  >
                    <Artwork
                      src={pl.artwork}
                      alt={pl.title}
                      className="w-full aspect-square mb-2.5 group-hover:scale-[1.02] transition-transform"
                      rounded="rounded-xl"
                    />
                    <div className="text-sm font-medium text-white truncate">{pl.title}</div>
                    <div className="text-xs text-zinc-400 truncate mt-0.5 tabular-nums">
                      {pl.trackCount ? `${pl.trackCount} tracks` : pl.subtitle || 'Playlist'}
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {filter === 'playlists' && searchPlaylists.length === 0 && !loading && (
            <EmptyStateCard
              icon={ListMusic}
              title="No matching playlists"
              description={`No playlists matched "${searchedQuery || query}".`}
              actionLabel="View All Results"
              onAction={() => setFilter('all')}
            />
          )}
        </div>
      )}
    </div>
  );
}
