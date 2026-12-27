import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { matchPath, useLocation, useNavigate } from 'react-router-dom';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { CloudOff, Menu, Wrench, X } from 'lucide-react';
import { AmbientBackdrop } from './components/AmbientBackdrop';
import { ChristmasLogoCap } from './components/ChristmasLogoCap';
import { PWAInstallButton } from './components/PWAInstallButton';
import { PlayerPill } from './components/PlayerPill';
import { Sidebar } from './components/Sidebar';
import { SplashScreen } from './components/SplashScreen';
import { AddToPlaylistModal, PlaylistPickerProvider } from './components/modals/AddToPlaylistModal';
import { AuthModal } from './components/modals/AuthModal';
import { JamModal } from './components/modals/JamModal';
import { LoginPromptModal } from './components/modals/LoginPromptModal';
import { LogoutConfirmModal } from './components/modals/LogoutConfirmModal';
import { NowPlayingOverlay } from './components/modals/NowPlayingOverlay';
import { OnboardingModal } from './components/modals/OnboardingModal';
import {
  ProfileIdCardModal,
  type ProfileCardTarget,
} from './components/modals/ProfileIdCardModal';
import { QueueModal } from './components/modals/QueueModal';
import { ReportGlitchModal } from './components/modals/ReportGlitchModal';
import { StoryCardModal } from './components/modals/StoryCardModal';
import { AlbumView, ArtistView } from './components/views/ArtistAlbumView';
import { DiscoverView } from './components/views/DiscoverView';
import { FriendsView } from './components/views/FriendsView';
import { HomeView } from './components/views/HomeView';
import { LibraryView } from './components/views/LibraryView';
import { MixDetailView } from './components/views/MixDetailView';
import { PlaylistsView } from './components/views/PlaylistsView';
import { SearchView } from './components/views/SearchView';
import { SettingsView } from './components/views/SettingsView';
import { StatsView } from './components/views/StatsView';
import { useAutoUpdate } from './hooks/useAutoUpdate';
import { useBackNavigation } from './hooks/useBackNavigation';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { DualAudioEngine, type StreamRecoveryReason } from './lib/audioEngine';
import { extractAmbientColors, type AmbientPalette } from './lib/colorExtract';
import {
  cleanOfficialQueue,
  DEFAULT_ALBUM_ART,
  DEFAULT_SETTINGS,
  getPrimaryArtistKey,
  isValidOfficialTrack,
  normalizeQueueTitle,
} from './lib/constants';
import { isBlockedByAdmin, setAdminBlocklistTerms } from './lib/searchRanker';
import {
  deleteOfflineTrack,
  downloadTempPlaybackTrack,
  getAllOfflineTracks,
  getPlayableCachedAudioUrl,
  isQuotaExceededError,
  saveOfflineTrack,
  setActiveOfflineUserId,
} from './lib/indexedDb';
import {
  downloadTrackWithCascade,
  getPendingDownloads,
  removePendingDownload,
} from './lib/offlineDownloader';
import {
  buildArtistSeedKey,
  dedupeTracksExcluding,
  fetchArtistSeededTracks,
  fetchFeaturedCharts,
  fetchLiveIndiaTrending,
  fetchPopularAlbumsAndSingles,
  fetchRandomizedGuestDiscover,
  getCachedTrendingCharts,
  getShuffledGuestArtists,
  loadCachedPopularAlbums,
  reseedGuestFeed,
  type DailyMixShelf,
} from './lib/guestFeed';
import {
  clearRecentlyShownTrackIds,
  generateRefreshSeed,
  loadRecentlyShownTrackIds,
  recordRecentlyShownTrackIds,
  rotateTracksAvoidingRecent,
  seededPickIndex,
} from './lib/freshRotation';
import {
  AUTO_PLAYLIST_CACHE_TTL_MS,
  MAX_AUTO_PLAYLIST_TRACKS,
  MIN_AUTO_PLAYLIST_TRACKS,
  buildPersonalizedMoodPlaylists,
  clearMoodPlaylistCache,
  getUserNicheProfile,
  hydrateMoodPlaylistTracks,
  refreshAllMoodPlaylists,
} from './lib/moodPlaylists';
import {
  PARENT_SUBGENRE_MAP,
  buildVibeProfileSummary,
  classifyTrackVibe,
  matchesAutoplayVibe,
} from './lib/trackVibeClassifier';
import {
  applyRemoteLyricOffset,
  fetchLyrics,
  hydrateLocalLyricsOffsetsFromCloud,
  setActiveLyricsUserId,
} from './lib/lyrics';
import {
  cancelPendingCloudSync,
  deleteUserLikedSongFromCloud,
  deleteUserPlaylistFromCloud,
  derivePreferredGenres,
  fetchAllCloudUserState,
  fetchUserLikedSongsFromCloud,
  fetchUserPlaylistsFromCloud,
  fetchUserTopTracks,
  recordCloudListeningEvent,
  subscribeToUserCloudSync,
  syncLibraryDebounced,
  syncPlaybackStateDebounced,
  syncPreferencesDebounced,
  syncSearchHistoryDebounced,
  syncTasteProfileDebounced,
  upsertUserLikedSongToCloud,
  upsertUserPlaylistToCloud,
  upsertUserPreferencesNow,
  type FullCloudUserState,
} from './lib/syncService';
import { playbackClock } from './lib/playbackClock';
import {
  DEFAULT_ACCENT_HEX,
  computeExpectedJamPosition,
  fetchAcceptedFriendsActivity,
  fetchFriendRelations,
  fetchJamRoomState,
  fetchUsersAppearanceMap,
  isCleanProfileTag,
  isSafeAvatarUrl,
  loadLocalUserAppearance,
  loadMutedFriends,
  removeFriendRelation,
  saveMutedFriends,
  updateUserAppearanceInSupabase,
  uploadUserAvatar,
  upsertFriendActivity,
  upsertJamRoomState,
  type LiveActivityPayload,
} from './lib/social';
import {
  clearStaleRecommendationCaches,
  clearUserScopedCache,
  getClientId,
  loadArtistSeededRecs,
  loadCachedDaylist,
  loadFavoriteArtists,
  loadLastPlaybackPosition,
  loadLastQueue,
  loadLastTrack,
  loadLikedTracks,
  loadPlayHistory,
  loadPlaylists,
  loadSearchHistory,
  loadSession,
  loadSettings,
  loadTasteProfile,
  saveArtistSeededRecs,
  saveCachedDaylist,
  saveFavoriteArtists,
  saveLastPlaybackPosition,
  saveLastQueue,
  saveLastTrack,
  saveLikedTracks,
  savePlayHistory,
  savePlaylists,
  saveSearchHistory,
  saveSession,
  saveSettings,
  saveTasteProfile,
  setActiveStorageUserId,
} from './lib/storage';
import {
  buildWrappedStatsSnapshot,
  clearSupabaseAuthLocally,
  fetchLumaUserState,
  syncUserProfileToRemote,
  upsertLumaUserState,
  validateActiveSession,
} from './lib/auth';
import {
  deleteUserOfflineTrackMeta,
  getSupabase,
  isSupabaseConfigured,
  saveUserTrackSignal,
  upsertUserOfflineTrackMeta,
} from './lib/supabase';
import {
  EMPTY_TASTE_PROFILE,
  blendSmartAutoplayTracks,
  buildSmartAutoplayQueries,
  getTimeSlot,
  getTopArtistsForSlot,
  inferMoodFromTrack,
  rankSmartRecommendations,
  recordTasteSignal,
} from './lib/tasteEngine';
import {
  fetchAlbumTracks,
  fetchArtistPage,
  fetchPlaylistTracksSaavn,
  fetchRecommendationsForSeed,
  fetchSaavnSongSuggestions,
  fetchTracksByArtistStrict,
  getCurrentDaylistSlot,
  pickSaavnUrl,
  pickSaavnUrlForQuality,
  prefetchTrackStream,
  resolveDirectStreamForTrack,
  resolvePlayableTrack,
  smartWaterfallSearch,
} from './lib/waterfallSearch';
import type {
  AlbumSummary,
  AppSettings,
  ArtistDetail,
  ArtistSummary,
  DaylistData,
  FriendActivityItem,
  FriendRecord,
  JamMember,
  JamSyncPayload,
  LoopMode,
  LumaUserProfileData,
  LyricsResult,
  MixDetail,
  PlayEvent,
  Playlist,
  PlaylistSummary,
  ProfileAppearance,
  SearchHistoryItem,
  SleepTimerMode,
  TasteProfile,
  Track,
  UserSession,
  ViewId,
} from './types/music';

interface DiscoverSection {
  id: string;
  title: string;
  subtitle: string;
  tracks: Track[];
}

const IDLE_PALETTE: AmbientPalette = ['#3b2d6f', '#1e3b4c', '#2b234a'];

export default function App({ forceLogin = false }: { forceLogin?: boolean } = {}) {
  const isOnline = useOnlineStatus();
  const clientId = useMemo(() => getClientId(), []);
  const [bootReady, setBootReady] = useState(false);

  // Persisted Session & State (scoped synchronously by active user.id before any user storage read)
  const [session, setSession] = useState<UserSession | null>(() => {
    const loaded = loadSession();
    setActiveStorageUserId(loaded?.userId ?? null);
    setActiveOfflineUserId(loaded?.userId ?? null);
    setActiveLyricsUserId(loaded?.userId ?? null);
    return loaded;
  });
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [likedTracks, setLikedTracks] = useState<Track[]>(() => loadLikedTracks());
  const [playlists, setPlaylists] = useState<Playlist[]>(() => loadPlaylists());
  const [favoriteArtists, setFavoriteArtists] = useState<ArtistSummary[]>(() => loadFavoriteArtists());
  const [tasteProfile, setTasteProfile] = useState<TasteProfile>(() => loadTasteProfile());
  const [playHistory, setPlayHistory] = useState<PlayEvent[]>(() => loadPlayHistory());
  const [searchHistory, setSearchHistory] = useState<SearchHistoryItem[]>(() => loadSearchHistory());

  // Navigation (synced with react-router-dom URL routes)
  const navigate = useNavigate();
  const location = useLocation();
  const [activeView, setActiveView] = useState<ViewId>('home');
  const [prevView, setPrevView] = useState<ViewId>('home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [reportGlitchOpen, setReportGlitchOpen] = useState(false);
  const [appConfigNotice, setAppConfigNotice] = useState<{
    broadcastActive: boolean;
    banner: string;
    maintenance: boolean;
    maintenanceMessage: string;
    latestVersion: string;
    downloadUrl: string;
  } | null>(null);
  const [blockedIds, setBlockedIds] = useState<string[]>([]);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const lastBannerRef = useRef<string>('');
  const globalRefreshActionsRef = useRef<{
    generateDaylist?: (force?: boolean, overrideArtists?: ArtistSummary[], seedOverride?: string) => Promise<DaylistData | null>;
    loadDiscover?: (forceReseed?: boolean, overrideArtists?: ArtistSummary[]) => Promise<void>;
    loadTrendingCharts?: (force?: boolean) => Promise<void>;
    loadFeaturedCharts?: (force?: boolean) => Promise<void>;
    loadPopularAlbums?: (force?: boolean, seedOverride?: string) => Promise<void>;
  }>({});
  const hydratedArtistRouteRef = useRef<string | null>(null);

  // Playback State (currentTime/duration intentionally live in playbackClock for 60-120fps)
  const [queue, setQueue] = useState<Track[]>(() => loadLastQueue());
  const [currentIndex, setCurrentIndex] = useState<number>(() => {
    const last = loadLastTrack();
    const q = loadLastQueue();
    if (!last || q.length === 0) return -1;
    return q.findIndex((t) => t.id === last.id);
  });
  const [currentTrack, setCurrentTrack] = useState<Track | null>(() => loadLastTrack());
  const [isPlaying, setIsPlaying] = useState(false);
  const { applyPendingUpdate } = useAutoUpdate(isPlaying);
  const [resolvingTrackId, setResolvingTrackId] = useState<string | null>(null);
  const [isYouTubeFallback, setIsYouTubeFallback] = useState(false);
  const [volume, setVolume] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [isShuffle, setIsShuffle] = useState<boolean>(() => {
    try {
      return localStorage.getItem('luma_shuffle_mode') === '1';
    } catch {
      return false;
    }
  });
  const [loopMode, setLoopMode] = useState<LoopMode>(() => {
    try {
      const raw = localStorage.getItem('luma_loop_mode');
      return raw === 'playlist' || raw === 'one' ? raw : 'off';
    } catch {
      return 'off';
    }
  });
  const [loopQueue, setLoopQueue] = useState<boolean>(() => {
    try {
      return localStorage.getItem('luma_loop_queue') === '1';
    } catch {
      return false;
    }
  });
  const isShuffleRef = useRef<boolean>(isShuffle);
  isShuffleRef.current = isShuffle;
  const loopModeRef = useRef<LoopMode>(loopMode);
  loopModeRef.current = loopMode;
  const loopQueueRef = useRef<boolean>(loopQueue);
  loopQueueRef.current = loopQueue;
  const originalQueueRef = useRef<Track[]>(loadLastQueue());
  const [sleepTimer, setSleepTimer] = useState<SleepTimerMode>('off');
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number | null>(null);

  // Dynamic Visuals & Lyrics
  const [palette, setPalette] = useState<AmbientPalette>(IDLE_PALETTE);
  const [lyrics, setLyrics] = useState<LyricsResult | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);

  // Offline IndexedDB list
  const [offlineItems, setOfflineItems] = useState<Array<{ track: Track; size: number; savedAt: number }>>([]);

  // Discovery / Artist / Album
  const [daylist, setDaylist] = useState<DaylistData | null>(() => loadCachedDaylist());
  const [daylistLoading, setDaylistLoading] = useState(false);
  const [artistSeededTracks, setArtistSeededTracks] = useState<Track[]>(() => loadArtistSeededRecs()?.tracks || []);
  const [dailyMixes, setDailyMixes] = useState<DailyMixShelf[]>(() => loadArtistSeededRecs()?.dailyMixes || []);
  const [refreshSeed, setRefreshSeed] = useState<string>(() => generateRefreshSeed());
  const refreshSeedRef = useRef<string>(refreshSeed);
  refreshSeedRef.current = refreshSeed;
  const [refreshedMoodsOverride, setRefreshedMoodsOverride] = useState<MixDetail[] | null>(null);
  const moodSwrRanForSessionRef = useRef<string | null>(null);
  const [trendingTracks, setTrendingTracks] = useState<Track[]>(() => getCachedTrendingCharts()?.tracks || []);
  const [featuredCharts, setFeaturedCharts] = useState<MixDetail[]>([]);
  const [featuredChartsGlobalError, setFeaturedChartsGlobalError] = useState<string | null>(null);
  const [featuredChartsIndiaError, setFeaturedChartsIndiaError] = useState<string | null>(null);
  const [featuredChartsLoading, setFeaturedChartsLoading] = useState(false);
  const [popularAlbums, setPopularAlbums] = useState<AlbumSummary[]>(() =>
    loadCachedPopularAlbums(session?.userId)
  );
  const [popularAlbumsLoading, setPopularAlbumsLoading] = useState(false);
  const popularAlbumsLoadKeyRef = useRef<string>('');
  const [trendingUpdatedAt, setTrendingUpdatedAt] = useState<number>(() => getCachedTrendingCharts()?.fetchedAt || 0);
  const [trendingRefreshing, setTrendingRefreshing] = useState(false);
  const trendingTracksRef = useRef<Track[]>([]);
  trendingTracksRef.current = trendingTracks;
  const [discoverSections, setDiscoverSections] = useState<DiscoverSection[]>([]);
  const [discoverLoading, setDiscoverLoading] = useState(false);
  const [artistDetail, setArtistDetail] = useState<ArtistDetail | null>(null);
  const [artistLoading, setArtistLoading] = useState(false);
  const [albumDetail, setAlbumDetail] = useState<AlbumSummary | null>(null);
  const [albumTracks, setAlbumTracks] = useState<Track[]>([]);
  const [albumLoading, setAlbumLoading] = useState(false);
  const [mixDetail, setMixDetail] = useState<MixDetail | null>(null);
  const [mixLoading, setMixLoading] = useState(false);
  const [mixRefreshing, setMixRefreshing] = useState(false);

  // Modals & Guest Auth Gate
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [nowPlayingTab, setNowPlayingTab] = useState<'player' | 'lyrics'>('player');
  const [queueOpen, setQueueOpen] = useState(false);
  const [jamOpen, setJamOpen] = useState(false);
  const [jamInitialTab, setJamInitialTab] = useState<'jam' | 'friends'>('jam');
  const [storyCardOpen, setStoryCardOpen] = useState(false);
  const [storyLyricLine, setStoryLyricLine] = useState('');
  const [editArtistsOpen, setEditArtistsOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(forceLogin);
  const [authInitialMode, setAuthInitialMode] = useState<'login' | 'signup'>('login');
  const [loginPromptOpen, setLoginPromptOpen] = useState(false);
  const [loginPromptReason, setLoginPromptReason] = useState<string>('');
  const [playlistTargetTrack, setPlaylistTargetTrack] = useState<Track | null>(null);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [viewingExternalPlaylist, setViewingExternalPlaylist] = useState<Playlist | null>(null);
  const [playlistReturnView, setPlaylistReturnView] = useState<ViewId>('playlists');
  const [profileCardTarget, setProfileCardTarget] = useState<ProfileCardTarget | null>(null);
  const [profileCardResolving, setProfileCardResolving] = useState(false);
  const [mutedFriends, setMutedFriends] = useState<Set<string>>(() => loadMutedFriends());
  const [userAvatarUrl, setUserAvatarUrl] = useState<string>(
    () => loadLocalUserAppearance(session?.userId).avatarUrl
  );
  const [userAccentColor, setUserAccentColor] = useState<string>(
    () => loadLocalUserAppearance(session?.userId).accentColor || DEFAULT_ACCENT_HEX
  );
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [friendAppearances, setFriendAppearances] = useState<Record<string, ProfileAppearance>>({});
  const [onboardingCheckPending, setOnboardingCheckPending] = useState(false);
  const showOnboarding = Boolean(
    (session && !session.onboardingDone && !onboardingCheckPending) || editArtistsOpen
  );

  useEffect(() => {
    document.documentElement.style.setProperty('--luma-accent', userAccentColor);
  }, [userAccentColor]);

  useEffect(() => {
    setMutedFriends(loadMutedFriends(session?.userId));
    const localApp = loadLocalUserAppearance(session?.userId);
    setUserAvatarUrl(localApp.avatarUrl);
    setUserAccentColor(localApp.accentColor || DEFAULT_ACCENT_HEX);
    if (session?.username && isSupabaseConfigured) {
      void fetchUsersAppearanceMap([session.username]).then((map) => {
        const remote = map[session.username.trim().toLowerCase()];
        if (!remote) return;
        if (remote.avatarUrl) setUserAvatarUrl(remote.avatarUrl);
        if (remote.accentColor) setUserAccentColor(remote.accentColor);
      });
    }
  }, [session?.userId, session?.username]);

  // Supabase Jam & Friend Activity
  const [jamRoomCode, setJamRoomCode] = useState<string | null>(null);
  const [jamIsHost, setJamIsHost] = useState(false);
  const [jamMembers, setJamMembers] = useState<JamMember[]>([]);
  const [friends, setFriends] = useState<FriendActivityItem[]>([]);
  const [friendRelations, setFriendRelations] = useState<FriendRecord[]>([]);
  const [audioOutputId, setAudioOutputId] = useState<string>(() => {
    try {
      return localStorage.getItem('luma_audio_output_id') || '';
    } catch {
      return '';
    }
  });
  const friendRelationsRef = useRef<FriendRecord[]>([]);
  friendRelationsRef.current = friendRelations;
  const liveActivityMapRef = useRef<Map<string, FriendActivityItem>>(new Map());
  const liveActivityChannelRef = useRef<RealtimeChannel | null>(null);
  const currentActivityPayloadRef = useRef<LiveActivityPayload | null>(null);

  // Lightweight toast
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  const openAuth = useCallback((mode: 'login' | 'signup') => {
    setLoginPromptOpen(false);
    setAuthInitialMode(mode);
    setAuthModalOpen(true);
  }, []);

  const GUEST_ALLOWED_VIEWS = useMemo<Set<ViewId>>(
    () => new Set<ViewId>(['home', 'discover', 'search', 'mix', 'album']),
    []
  );

  const requireAuth = useCallback(
    (reason?: string): boolean => {
      if (session) return true;
      setLoginPromptReason(
        reason || 'Create a free Luma account in seconds to stream songs, save playlists, and jam with friends.'
      );
      setLoginPromptOpen(true);
      return false;
    },
    [session]
  );

  const effectiveView: ViewId =
    session || GUEST_ALLOWED_VIEWS.has(activeView) ? activeView : 'home';

  useEffect(() => {
    if (!session && !GUEST_ALLOWED_VIEWS.has(activeView)) {
      setActiveView('home');
    }
  }, [activeView, GUEST_ALLOWED_VIEWS, session]);

  // Session-shuffled balanced multi-genre guest artist pool (fresh on every page load)
  const guestArtists = useMemo(
    () => getShuffledGuestArtists(12, session ? 1 : 0),
    [session?.userId]
  );

  // Load live India Top 25 Trending Songs (6h cached + manual refresh support)
  const loadTrendingCharts = useCallback(async (force = false) => {
    if (!navigator.onLine) return;
    if (force) setTrendingRefreshing(true);
    try {
      const payload = await fetchLiveIndiaTrending({ limit: 25, force });
      if (payload.tracks.length > 0) {
        setTrendingTracks(payload.tracks);
        setTrendingUpdatedAt(payload.fetchedAt);
        if (force) {
          showToast(
            payload.source === 'apple_rss'
              ? 'India Top 25 updated.'
              : 'India Top Charts updated via JioSaavn.'
          );
        }
      } else if (force) {
        showToast('Could not refresh trending charts right now.');
      }
    } finally {
      if (force) setTrendingRefreshing(false);
    }
  }, [showToast]);

  const loadFeaturedCharts = useCallback(
    async (force = false) => {
      setFeaturedChartsLoading(true);
      try {
        const res = await fetchFeaturedCharts(force);
        setFeaturedCharts(res.charts);
        setFeaturedChartsGlobalError(res.globalError);
        setFeaturedChartsIndiaError(res.indiaError);
        if (force) {
          if (res.globalError || res.indiaError) {
            showToast('Some charts could not refresh right now.');
          } else {
            showToast('Featured Charts updated.');
          }
        }
      } finally {
        setFeaturedChartsLoading(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    if (!isOnline) return;
    void loadTrendingCharts(false);
    void loadFeaturedCharts(false);
  }, [isOnline, loadTrendingCharts, loadFeaturedCharts]);

  // Refs for live playback callbacks without stale closures
  const engineRef = useRef<DualAudioEngine | null>(null);
  const loadAbortRef = useRef<AbortController | null>(null);
  const loadSeqRef = useRef(0);
  const prefetchedNextIdRef = useRef<string | null>(null);
  const standbyPreloadAbortRef = useRef<AbortController | null>(null);
  const prefetchAbortRef = useRef<AbortController | null>(null);
  const consecutiveYtCountRef = useRef(0);
  const preResolvedForIdRef = useRef<string | null>(null);
  const cloudHydratedForUserRef = useRef<string | null>(null);
  const recoveryAttemptsRef = useRef<{ trackId: string; count: number; lastAt: number }>({
    trackId: '',
    count: 0,
    lastAt: 0,
  });
  const recoveringRef = useRef(false);
  const recoveredTargetTimeRef = useRef<number | null>(null);
  const lastSavedPosMsRef = useRef(0);
  const lastPlaybackRef = useRef<{
    trackId: string;
    currentTime: number;
    streamUrl?: string;
    expiresAt?: number;
  } | null>(null);
  const wrappedSyncTimerRef = useRef<number | null>(null);
  const mediaPlayRef = useRef<() => void>(() => {});
  const mediaPauseRef = useRef<() => void>(() => {});
  const mediaSeekRef = useRef<(pos: number) => void>(() => {});
  const sessionPlayedIdsRef = useRef<Set<string>>(new Set());
  const recentPlayedIdsRef = useRef<string[]>([]);
  const pushRecentPlayedId = useCallback((trackId: string) => {
    if (!trackId) return;
    const filtered = recentPlayedIdsRef.current.filter((id) => id !== trackId);
    filtered.push(trackId);
    recentPlayedIdsRef.current = filtered.slice(-20);
  }, []);
  const sessionSkippedIdsRef = useRef<Set<string>>(new Set());
  const sessionSkipPenaltiesRef = useRef<Map<string, number>>(new Map());
  const artistCooldownRef = useRef<Map<string, number>>(new Map());
  const recentSkipGenresRef = useRef<string[]>([]);
  const avoidedGenresRef = useRef<Set<string>>(new Set());
  const playHistoryRef = useRef<PlayEvent[]>(playHistory);
  playHistoryRef.current = playHistory;
  const playlistsRef = useRef<Playlist[]>(playlists);
  playlistsRef.current = playlists;
  const likedTracksRef = useRef<Track[]>(likedTracks);
  likedTracksRef.current = likedTracks;

  const persistUserTrackSignal = useCallback(
    (track: Track, signal: 'skip' | 'complete' | 'like', scoreDelta: number, playedSeconds = 0) => {
      const uid = sessionRef.current?.userId || 'guest';
      const primaryArtist = (track.artist || '').split(',')[0].trim();
      const mood = inferMoodFromTrack(track);
      try {
        const key = `${uid}_user_track_signals_v1`;
        const raw = localStorage.getItem(key);
        const list = raw ? (JSON.parse(raw) as Array<Record<string, unknown>>) : [];
        list.unshift({
          trackId: track.id,
          title: track.title,
          artist: primaryArtist,
          mood,
          signal,
          scoreDelta,
          playedSeconds: Math.round(playedSeconds),
          ts: Date.now(),
        });
        localStorage.setItem(key, JSON.stringify(list.slice(0, 100)));
      } catch {
        // ignore storage quota errors
      }
      if (sessionRef.current?.userId && navigator.onLine) {
        void saveUserTrackSignal({
          userId: sessionRef.current.userId,
          trackId: track.id,
          artist: primaryArtist,
          mood,
          signal,
          scoreDelta,
          playedSeconds,
        });
      }
      console.info('[Queue] BaRT-Lite signal:', {
        signal,
        track: `${track.title} - ${primaryArtist}`,
        mood,
        scoreDelta,
        playedSeconds: Math.round(playedSeconds),
        activeCooldowns: Object.fromEntries(artistCooldownRef.current.entries()),
      });
    },
    []
  );

  const currentTrackRef = useRef<Track | null>(currentTrack);
  const queueRef = useRef<Track[]>(queue);
  const currentIndexRef = useRef<number>(currentIndex);
  const isPlayingRef = useRef<boolean>(isPlaying);
  const isUserPausedRef = useRef<boolean>(true);
  const settingsRef = useRef<AppSettings>(settings);
  const sleepTimerRef = useRef<SleepTimerMode>(sleepTimer);
  const tasteRef = useRef<TasteProfile>(tasteProfile);
  const trackStartTimeRef = useRef<number>(0);
  const trackMaxPosRef = useRef<number>(0);
  const jamChannelRef = useRef<RealtimeChannel | null>(null);
  const preBuiltRadioRef = useRef<Map<string, Track[]>>(new Map());
  const isRemoteJamUpdateRef = useRef(false);

  currentTrackRef.current = currentTrack;
  queueRef.current = queue;
  currentIndexRef.current = currentIndex;
  isPlayingRef.current = isPlaying;
  settingsRef.current = settings;
  sleepTimerRef.current = sleepTimer;
  tasteRef.current = tasteProfile;

  const likedIds = useMemo(() => new Set(likedTracks.map((t) => t.id)), [likedTracks]);
  const offlineIds = useMemo(() => new Set(offlineItems.map((i) => i.track.id)), [offlineItems]);
  const searchLocalPool = useMemo(
    () => [
      ...likedTracks,
      ...trendingTracks,
      ...playHistory.slice(0, 40).map((e) => e.track).filter(Boolean),
    ],
    [likedTracks, trendingTracks, playHistory]
  );

  // Refs to prevent redundant sync echoes right after login/hydration
  const skipNextSyncRef = useRef(true);
  const syncTimerRef = useRef<number | null>(null);

  // Persist state locally immediately
  useEffect(() => saveSession(session), [session]);
  useEffect(() => saveSettings(settings), [settings]);
  useEffect(() => saveLikedTracks(likedTracks), [likedTracks]);
  useEffect(() => savePlaylists(playlists), [playlists]);
  useEffect(() => saveFavoriteArtists(favoriteArtists), [favoriteArtists]);
  useEffect(() => saveTasteProfile(tasteProfile), [tasteProfile]);
  useEffect(() => savePlayHistory(playHistory), [playHistory]);
  useEffect(() => saveSearchHistory(searchHistory), [searchHistory]);
  useEffect(() => saveLastTrack(currentTrack), [currentTrack]);
  useEffect(() => saveLastQueue(queue), [queue]);

  // Restore exact playback position (and cached streamUrl) if mobile browser killed the tab in the background
  useEffect(() => {
    const saved = loadLastPlaybackPosition();
    const last = currentTrackRef.current;
    if (saved && last && saved.trackId === last.id && saved.currentTime > 1) {
      lastPlaybackRef.current = {
        trackId: saved.trackId,
        currentTime: saved.currentTime,
        streamUrl: saved.streamUrl,
        expiresAt: saved.expiresAt,
      };
      playbackClock.sync(saved.currentTime, last.duration || 0);
      trackMaxPosRef.current = saved.currentTime;
    }
    const flushPos = () => {
      const active = currentTrackRef.current;
      if (!active) return;
      const curTime = playbackClock.getTime();
      const activeUrl = engineRef.current?.getActiveStreamUrl() || lastPlaybackRef.current?.streamUrl || undefined;
      const exp = lastPlaybackRef.current?.expiresAt;
      lastPlaybackRef.current = {
        trackId: active.id,
        currentTime: curTime,
        streamUrl: activeUrl && !activeUrl.startsWith('blob:') ? activeUrl : undefined,
        expiresAt: activeUrl && !activeUrl.startsWith('blob:') ? exp || Date.now() + 1000 * 60 * 60 * 2 : undefined,
      };
      saveLastPlaybackPosition(active.id, curTime, activeUrl, exp);
      const uid = sessionRef.current?.userId;
      if (uid) {
        syncPlaybackStateDebounced(
          uid,
          {
            currentTrack: active,
            currentIndex: currentIndexRef.current,
            progressSeconds: curTime,
            queue: queueRef.current,
            shuffle: isShuffleRef.current,
            repeatMode: loopModeRef.current === 'playlist' ? 'all' : loopModeRef.current,
          },
          300
        );
      }
    };
    window.addEventListener('pagehide', flushPos);
    window.addEventListener('beforeunload', flushPos);
    document.addEventListener('visibilitychange', flushPos);
    return () => {
      window.removeEventListener('pagehide', flushPos);
      window.removeEventListener('beforeunload', flushPos);
      document.removeEventListener('visibilitychange', flushPos);
    };
  }, []);

  const lastSessionCheckMsRef = useRef(0);
  const sessionCheckInFlightRef = useRef(false);
  const sessionRef = useRef<UserSession | null>(session);
  sessionRef.current = session;

  const forceInvalidateSession = useCallback(
    async (_staleUserId?: string, _staleUsername?: string) => {
      if (syncTimerRef.current) {
        clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
      if (wrappedSyncTimerRef.current) {
        clearTimeout(wrappedSyncTimerRef.current);
        wrappedSyncTimerRef.current = null;
      }
      lastPlaybackRef.current = null;
      cancelPendingCloudSync();
      engineRef.current?.pause();
      setIsPlaying(false);
      skipNextSyncRef.current = true;
      await clearSupabaseAuthLocally();
      saveSession(null);
      setRefreshedMoodsOverride(null);
      moodSwrRanForSessionRef.current = null;
      setOnboardingCheckPending(false);
      setActiveStorageUserId(null);
      setActiveOfflineUserId(null);
      setActiveLyricsUserId(null);
      setSession(null);
      setSettings(DEFAULT_SETTINGS);
      setFavoriteArtists([]);
      setArtistSeededTracks([]);
      setDailyMixes([]);
      setDaylist(null);
      setLikedTracks([]);
      setPlaylists([]);
      setPlayHistory([]);
      setSearchHistory([]);
      setQueue([]);
      setCurrentTrack(null);
      setCurrentIndex(-1);
      setFriends([]);
      setJamRoomCode(null);
      setJamMembers([]);
      setTasteProfile(EMPTY_TASTE_PROFILE());
      setDiscoverSections([]);
      setEditArtistsOpen(false);
      setActiveView('home');
      setAuthModalOpen(true);
      setOfflineItems([]);
      showToast('Your session expired or account was removed. Please sign in again.');
    },
    [showToast]
  );

  // Helper: apply full cloud snapshot as single source of truth (overwriting stale local cache)
  const applyCloudStateToApp = useCallback((cloud: FullCloudUserState) => {
    skipNextSyncRef.current = true;
    const activeUid = sessionRef.current?.userId ?? null;
    if (activeUid) {
      cloudHydratedForUserRef.current = activeUid;
    }

    // Authoritative liked songs: prefer dedicated user_liked_songs table, fallback to user_library
    if (cloud.likedSongs !== null) {
      setLikedTracks(cloud.likedSongs);
      saveLikedTracks(cloud.likedSongs);
    } else if (cloud.library) {
      setLikedTracks(cloud.library.likedTracks);
      saveLikedTracks(cloud.library.likedTracks);
    }

    // Authoritative playlists: prefer dedicated user_playlists table, fallback to user_library / user_preferences
    if (cloud.playlists !== null) {
      if (cloud.playlists.length > 0) {
        setPlaylists(cloud.playlists);
        savePlaylists(cloud.playlists);
      } else if (cloud.library && cloud.library.playlists.length > 0) {
        setPlaylists(cloud.library.playlists);
        savePlaylists(cloud.library.playlists);
      } else if (cloud.preferences?.playlists && cloud.preferences.playlists.length > 0) {
        setPlaylists(cloud.preferences.playlists);
        savePlaylists(cloud.preferences.playlists);
      } else {
        setPlaylists([]);
        savePlaylists([]);
      }
    } else if (cloud.library) {
      setPlaylists(cloud.library.playlists);
      savePlaylists(cloud.library.playlists);
    } else if (cloud.preferences?.playlists) {
      setPlaylists(cloud.preferences.playlists);
      savePlaylists(cloud.preferences.playlists);
    }

    if (cloud.library && cloud.library.followedArtists.length > 0) {
      setFavoriteArtists(cloud.library.followedArtists);
      saveFavoriteArtists(cloud.library.followedArtists);
    }

    if (cloud.preferences) {
      const prefArtists =
        cloud.preferences.selectedArtists && cloud.preferences.selectedArtists.length > 0
          ? cloud.preferences.selectedArtists
          : cloud.preferences.preferredArtists;

      setSettings((prev) => ({
        ...prev,
        audioQuality: cloud.preferences!.audioQuality,
        autoplayEnabled: cloud.preferences!.autoplayEnabled,
        ...(cloud.preferences!.eqSettings ? { eqSettings: cloud.preferences!.eqSettings } : {}),
        ...(cloud.preferences!.preferredGenres
          ? { preferredGenres: cloud.preferences!.preferredGenres }
          : {}),
      }));

      if (prefArtists && prefArtists.length > 0) {
        setFavoriteArtists(prefArtists);
        saveFavoriteArtists(prefArtists);
      }
      if (cloud.preferences.searchHistory && cloud.preferences.searchHistory.length > 0 && !(cloud.searchHistory && cloud.searchHistory.length > 0)) {
        setSearchHistory(cloud.preferences.searchHistory);
        saveSearchHistory(cloud.preferences.searchHistory);
      }
    }

    const authoritativeHistory =
      cloud.listeningHistory.length > 0 ? cloud.listeningHistory : cloud.listeningEvents;
    if (authoritativeHistory.length > 0) {
      setPlayHistory(authoritativeHistory);
      savePlayHistory(authoritativeHistory);
    } else if (cloud.topTracks.length > 0) {
      const synthesized: PlayEvent[] = cloud.topTracks.flatMap((row) => {
        const count = Math.max(1, Math.min(20, row.play_count || 1));
        const ts = Date.parse(row.last_played_at) || Date.now();
        const perPlaySec = Math.max(1, Math.round((row.total_seconds || 0) / count));
        const tr: Track = row.track_json || {
          id: row.track_id,
          title: row.title,
          artist: row.artist,
          album: '',
          artwork: row.artwork,
          duration: perPlaySec,
          genre: row.genre || 'Music',
          source: 'unresolved',
        };
        return Array.from({ length: count }, (_, idx) => ({
          trackId: row.track_id,
          title: row.title,
          artist: row.artist,
          artwork: row.artwork,
          genre: row.genre || 'Music',
          durationPlayed: perPlaySec,
          trackDuration: tr.duration || perPlaySec,
          timestamp: ts - idx * 1000,
          completed: true,
          track: tr,
        }));
      });
      synthesized.sort((a, b) => b.timestamp - a.timestamp);
      setPlayHistory(synthesized);
      savePlayHistory(synthesized);
    }

    if (cloud.searchHistory && cloud.searchHistory.length > 0) {
      setSearchHistory((prev) => {
        const seen = new Set<string>();
        const merged = [...cloud.searchHistory!, ...prev]
          .filter((item) => {
            const key = `${item.type}:${(item.label || item.query).trim().toLowerCase()}`;
            if (!key || seen.has(key)) return false;
            seen.add(key);
            return true;
          })
          .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
          .slice(0, 20);
        saveSearchHistory(merged);
        return merged;
      });
    }

    if (cloud.tasteProfile) {
      setTasteProfile(cloud.tasteProfile);
      saveTasteProfile(cloud.tasteProfile);
    }

    if (Object.keys(cloud.lyricsOffsets).length > 0) {
      hydrateLocalLyricsOffsetsFromCloud(cloud.lyricsOffsets);
    }

    // Only replace local track/queue/progress when nothing is actively playing on this device
    if (cloud.playbackState && !isPlayingRef.current) {
      if (cloud.playbackState.queue.length > 0) {
        const cleanedCloudQueue = cleanOfficialQueue(cloud.playbackState.queue);
        if (cleanedCloudQueue.length > 0) {
          setQueue(cleanedCloudQueue);
          saveLastQueue(cleanedCloudQueue);
        }
      }
      if (cloud.playbackState.currentTrack) {
        setCurrentTrack(cloud.playbackState.currentTrack);
        saveLastTrack(cloud.playbackState.currentTrack);
        const idx =
          cloud.playbackState.currentIndex >= 0
            ? cloud.playbackState.currentIndex
            : cloud.playbackState.queue.findIndex(
                (t) => t.id === cloud.playbackState!.currentTrack!.id
              );
        setCurrentIndex(idx);
        playbackClock.sync(
          cloud.playbackState.progressSeconds,
          cloud.playbackState.currentTrack.duration || 0
        );
        saveLastPlaybackPosition(
          cloud.playbackState.currentTrack.id,
          cloud.playbackState.progressSeconds
        );
      }
      if (typeof cloud.playbackState.shuffle === 'boolean') {
        setIsShuffle(cloud.playbackState.shuffle);
      }
      if (cloud.playbackState.repeatMode) {
        const mapped: LoopMode =
          cloud.playbackState.repeatMode === 'all'
            ? 'playlist'
            : cloud.playbackState.repeatMode === 'one'
              ? 'one'
              : 'off';
        setLoopMode(mapped);
      }
    }
  }, []);

  // Validate active session against Supabase server on startup & focus (never relying solely on cached localStorage/getSession)
  const runServerSessionCheck = useCallback(
    async (force = false) => {
      if (!isSupabaseConfigured || !navigator.onLine) return;
      if (sessionCheckInFlightRef.current) return;
      const now = Date.now();
      if (!force && now - lastSessionCheckMsRef.current < 15000) return;

      const current = sessionRef.current;
      lastSessionCheckMsRef.current = now;
      sessionCheckInFlightRef.current = true;
      try {
        const result = await validateActiveSession(current);
        if (result.status === 'invalid') {
          if (current) {
            await forceInvalidateSession(current.userId, current.username);
          } else {
            await clearSupabaseAuthLocally();
          }
          return;
        }
        if (result.status === 'valid' && current) {
          const [remoteState, fullCloud] = await Promise.all([
            fetchLumaUserState(result.userId),
            fetchAllCloudUserState(result.userId),
          ]);
          const remote = result.profile;
          skipNextSyncRef.current = true;

          if (remote) {
            setFavoriteArtists(remote.selectedArtists);
            setLikedTracks(remote.likedTracks);
            setPlaylists(remote.playlists);
            setTasteProfile(remote.tasteProfile);
            setSettings((prev) =>
              prev.displayName === remote.displayName
                ? prev
                : { ...prev, displayName: remote.displayName }
            );
          }

          if (remoteState) {
            if (remoteState.selectedChoices.length > 0) {
              setFavoriteArtists(remoteState.selectedChoices);
              saveFavoriteArtists(remoteState.selectedChoices);
            }
            // Fallback to wrapped_stats only if normalized listening_events table returned empty
            if (
              fullCloud.listeningEvents.length === 0 &&
              fullCloud.topTracks.length === 0 &&
              remoteState.wrappedStats?.playHistory?.length
            ) {
              setPlayHistory(remoteState.wrappedStats.playHistory);
              savePlayHistory(remoteState.wrappedStats.playHistory);
            }
          }

          // Supabase single source of truth overwrites stale local caches
          applyCloudStateToApp(fullCloud);

          const hasSelectedTaste = Boolean(
            fullCloud.preferences?.onboardingCompleted ||
              (fullCloud.preferences?.selectedArtists && fullCloud.preferences.selectedArtists.length > 0) ||
              (fullCloud.preferences?.preferredGenres && fullCloud.preferences.preferredGenres.length > 0) ||
              (remote?.selectedArtists && remote.selectedArtists.length > 0) ||
              (remoteState?.selectedChoices && remoteState.selectedChoices.length > 0) ||
              (fullCloud.library?.followedArtists && fullCloud.library.followedArtists.length > 0) ||
              (fullCloud.preferences?.preferredArtists && fullCloud.preferences.preferredArtists.length > 0)
          );
          const mergedOnboardingDone = Boolean(
            fullCloud.preferences?.onboardingCompleted ||
              remoteState?.onboardingCompleted ||
              remote?.onboardingDone ||
              hasSelectedTaste ||
              current.onboardingDone
          );
          const mergedDisplayName =
            fullCloud.preferences?.displayName || remote?.displayName || current.displayName;
          if (mergedOnboardingDone !== current.onboardingDone || mergedDisplayName !== current.displayName) {
            const nextSess: UserSession = {
              ...current,
              displayName: mergedDisplayName,
              onboardingDone: mergedOnboardingDone,
            };
            saveSession(nextSess);
            setSession(nextSess);
            if (mergedOnboardingDone && !current.onboardingDone) {
              setActiveView('home');
              navigate('/');
            }
          }
          setOnboardingCheckPending(false);
        }
      } finally {
        setOnboardingCheckPending(false);
        sessionCheckInFlightRef.current = false;
      }
    },
    [applyCloudStateToApp, forceInvalidateSession, navigate]
  );

  useEffect(() => {
    void runServerSessionCheck(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.userId]);

  // Subscribe to live Supabase Realtime postgres_changes across all user-specific tables
  useEffect(() => {
    const uid = session?.userId;
    if (!uid || !isSupabaseConfigured) return;
    const unsubscribe = subscribeToUserCloudSync(uid, {
      onLibrary: (lib) => {
        skipNextSyncRef.current = true;
        setLikedTracks(lib.likedTracks);
        saveLikedTracks(lib.likedTracks);
        setPlaylists(lib.playlists);
        savePlaylists(lib.playlists);
        setFavoriteArtists(lib.followedArtists);
        saveFavoriteArtists(lib.followedArtists);
      },
      onPlaylistsChanged: () => {
        void fetchUserPlaylistsFromCloud(uid).then((rows) => {
          if (rows === null) return;
          skipNextSyncRef.current = true;
          setPlaylists(rows);
          savePlaylists(rows);
        });
      },
      onLikedSongsChanged: () => {
        void fetchUserLikedSongsFromCloud(uid).then((rows) => {
          if (rows === null) return;
          skipNextSyncRef.current = true;
          setLikedTracks(rows);
          saveLikedTracks(rows);
        });
      },
      onPreferences: (prefs) => {
        skipNextSyncRef.current = true;
        setSettings((prev) => ({
          ...prev,
          audioQuality: prefs.audioQuality,
          autoplayEnabled: prefs.autoplayEnabled,
          ...(prefs.eqSettings ? { eqSettings: prefs.eqSettings } : {}),
          ...(prefs.preferredGenres ? { preferredGenres: prefs.preferredGenres } : {}),
        }));
        if (prefs.selectedArtists && prefs.selectedArtists.length > 0) {
          setFavoriteArtists(prefs.selectedArtists);
          saveFavoriteArtists(prefs.selectedArtists);
        }
      },
      onPlaybackState: (state) => {
        if (isPlayingRef.current) return; // Don't hijack active audio on this device
        if (state.queue.length > 0) {
          const cleanedStateQueue = cleanOfficialQueue(state.queue);
          if (cleanedStateQueue.length > 0) {
            setQueue(cleanedStateQueue);
            saveLastQueue(cleanedStateQueue);
          }
        }
        if (state.currentTrack) {
          setCurrentTrack(state.currentTrack);
          saveLastTrack(state.currentTrack);
          setCurrentIndex(state.currentIndex);
          playbackClock.sync(state.progressSeconds, state.currentTrack.duration || 0);
        }
      },
      onSearchHistory: (items) => {
        setSearchHistory(items);
        saveSearchHistory(items);
      },
      onLyricsOffset: (trackKey, offsetMs) => {
        applyRemoteLyricOffset(trackKey, offsetMs);
      },
      onTasteProfile: (profile) => {
        setTasteProfile(profile);
        saveTasteProfile(profile);
      },
      onListeningEvent: (ev) => {
        setPlayHistory((prev) => {
          const exists = prev.some(
            (p) => p.trackId === ev.trackId && Math.abs(p.timestamp - ev.timestamp) < 2000
          );
          if (exists) return prev;
          const next = [ev, ...prev].slice(0, 600);
          savePlayHistory(next);
          return next;
        });
      },
      onTopTracksDirty: () => {
        void fetchUserTopTracks(uid).then((rows) => {
          if (rows.length === 0) return;
          const synthesized: PlayEvent[] = rows.flatMap((r) => {
            const count = Math.max(1, Math.min(20, r.play_count || 1));
            const ts = Date.parse(r.last_played_at) || Date.now();
            const dur = Number(r.duration_sec) || r.track_json?.duration || 0;
            const tr: Track = r.track_json || {
              id: r.track_id,
              title: r.title,
              artist: r.artist,
              album: r.album || '',
              artwork: r.artwork,
              duration: dur,
              genre: r.genre || 'Music',
              source: r.track_id.startsWith('yt_') ? 'youtube' : r.track_id.startsWith('saavn_') ? 'jiosaavn' : 'unresolved',
            };
            return Array.from({ length: count }, (_, idx) => ({
              trackId: r.track_id,
              title: r.title,
              artist: r.artist,
              artwork: r.artwork,
              genre: r.genre || 'Music',
              durationPlayed: dur,
              trackDuration: dur,
              timestamp: ts - idx * 1000,
              completed: true,
              track: tr,
            }));
          });
          synthesized.sort((a, b) => b.timestamp - a.timestamp);
          setPlayHistory(synthesized);
          savePlayHistory(synthesized);
        });
      },
    });
    return () => unsubscribe();
  }, [session?.userId]);

  useEffect(() => {
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void runServerSessionCheck(false);
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [runServerSessionCheck]);

  // Debounce-sync user profile & library to Supabase (both legacy luma_users & normalized user_library)
  useEffect(() => {
    if (!session?.userId) return;
    if (cloudHydratedForUserRef.current !== session.userId) return;
    if (skipNextSyncRef.current) {
      skipNextSyncRef.current = false;
      return;
    }
    syncLibraryDebounced(session.userId, {
      likedTracks,
      playlists,
      followedArtists: favoriteArtists,
    });
    syncTasteProfileDebounced(session.userId, tasteProfile);
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    syncTimerRef.current = window.setTimeout(() => {
      void syncUserProfileToRemote(session.userId, session.username, {
        displayName: settings.displayName || session.displayName,
        onboardingDone: session.onboardingDone,
        selectedArtists: favoriteArtists,
        tasteProfile,
        likedTracks,
        playlists,
      });
    }, 1500);
    return () => {
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    };
  }, [
    session?.userId,
    session?.username,
    session?.onboardingDone,
    session?.displayName,
    settings.displayName,
    favoriteArtists,
    tasteProfile,
    likedTracks,
    playlists,
  ]);

  // Debounce-sync Audio, Lyrics, EQ, Onboarding, Genres, Playlists, Search History & Preferred Artists to Supabase user_preferences
  useEffect(() => {
    if (!session?.userId) return;
    if (cloudHydratedForUserRef.current !== session.userId) return;
    syncPreferencesDebounced(session.userId, {
      displayName: settings.displayName || session.displayName,
      lyricsSyncMode: settings.lyricsSyncMode || 'synced',
      audioQuality: settings.audioQuality || 'high',
      autoplayEnabled: settings.autoplayEnabled !== false,
      crossfadeSeconds: settings.crossfadeSeconds,
      privateSession: settings.privateSession,
      offlineMode: settings.offlineMode,
      onboardingCompleted: session.onboardingDone,
      selectedArtists: favoriteArtists,
      preferredGenres: settings.preferredGenres ?? derivePreferredGenres(favoriteArtists),
      eqSettings: settings.eqSettings,
      playlists,
      searchHistory,
      preferredArtists: favoriteArtists,
    });
  }, [
    session?.userId,
    session?.displayName,
    session?.onboardingDone,
    settings.displayName,
    settings.lyricsSyncMode,
    settings.audioQuality,
    settings.autoplayEnabled,
    settings.crossfadeSeconds,
    settings.privateSession,
    settings.offlineMode,
    settings.eqSettings,
    settings.preferredGenres,
    playlists,
    searchHistory,
    favoriteArtists,
  ]);

  // Debounce-sync Search History to Supabase user_search_history
  useEffect(() => {
    if (!session?.userId) return;
    if (cloudHydratedForUserRef.current !== session.userId) return;
    syncSearchHistoryDebounced(session.userId, searchHistory);
  }, [session?.userId, searchHistory]);

  // Debounce-sync Playback Queue & Current Track to Supabase user_playback_state
  useEffect(() => {
    if (!session?.userId) return;
    if (cloudHydratedForUserRef.current !== session.userId) return;
    syncPlaybackStateDebounced(
      session.userId,
      {
        currentTrack,
        currentIndex,
        progressSeconds: playbackClock.getTime(),
        queue,
        shuffle: isShuffle,
        repeatMode: loopMode === 'playlist' ? 'all' : loopMode,
      },
      currentTrack ? 20000 : 1200
    );
  }, [session?.userId, currentTrack, currentIndex, queue, isShuffle, loopMode]);

  const refreshOfflineList = useCallback(async () => {
    const items = await getAllOfflineTracks();
    setOfflineItems(items);
  }, []);

  useEffect(() => {
    setBootReady(true);
    void refreshOfflineList();
  }, [refreshOfflineList]);

  const scheduleWrappedSync = useCallback((nextHistory: PlayEvent[]) => {
    const uid = sessionRef.current?.userId;
    if (!uid || !isSupabaseConfigured || !navigator.onLine) return;
    if (wrappedSyncTimerRef.current) clearTimeout(wrappedSyncTimerRef.current);
    wrappedSyncTimerRef.current = window.setTimeout(() => {
      wrappedSyncTimerRef.current = null;
      const latestUid = sessionRef.current?.userId;
      if (!latestUid) return;
      void upsertLumaUserState(latestUid, {
        wrappedStats: buildWrappedStatsSnapshot(nextHistory),
      });
    }, 1800);
  }, []);

  // 2. Skip-Penalty & Completion Affinity Scoring ([-5,+5] clamped + 2-skip genre pivot)
  const finalizeTrackEvent = useCallback((track: Track | null, playedSeconds: number, completed: boolean) => {
    if (!track || playedSeconds < 2) return;
    const dur = track.duration || playbackClock.getDuration() || 120;
    const listenedMost = completed || playedSeconds >= Math.max(25, dur * 0.8);
    const genreKey = (track.genre || '').trim().toLowerCase();

    if (listenedMost) {
      const event: PlayEvent = {
        trackId: track.id,
        title: track.title,
        artist: track.artist,
        artwork: track.artwork,
        genre: track.genre || 'Music',
        durationPlayed: playedSeconds,
        trackDuration: dur,
        timestamp: Date.now(),
        completed,
        track,
      };
      const isRepeat = sessionPlayedIdsRef.current.has(track.id) || loopModeRef.current === 'one';
      sessionPlayedIdsRef.current.add(track.id);
      recentSkipGenresRef.current = [];
      setPlayHistory((prev) => {
        const next = [event, ...prev].slice(0, 600);
        scheduleWrappedSync(next);
        return next;
      });
      const positiveDelta = loopModeRef.current === 'one' ? 4 : isRepeat ? 3 : 2;
      setTasteProfile((tp) => recordTasteSignal(tp, track, positiveDelta));
      persistUserTrackSignal(track, 'complete', positiveDelta, playedSeconds);
      const uid = sessionRef.current?.userId;
      if (uid) {
        void recordCloudListeningEvent(uid, {
          track,
          durationPlayed: playedSeconds,
          trackDuration: dur,
          completed,
          skippedEarly: false,
        });
      }
    } else if (Date.now() - trackStartTimeRef.current > 1500) {
      if (playedSeconds < 15) {
        sessionSkippedIdsRef.current.add(track.id);
        const cv = classifyTrackVibe(track);
        const artKey = (track.artist || '')
          .split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0]
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, ' ')
          .trim();
        if (cv.subGenre && cv.subGenre !== 'general') {
          const sk = `sub:${cv.subGenre}`;
          sessionSkipPenaltiesRef.current.set(sk, (sessionSkipPenaltiesRef.current.get(sk) || 0) + 1);
        }
        if (artKey) {
          const ak = `artist:${artKey}`;
          sessionSkipPenaltiesRef.current.set(ak, (sessionSkipPenaltiesRef.current.get(ak) || 0) + 1);
        }
        setTasteProfile((tp) => recordTasteSignal(tp, track, -2));
      } else if (playedSeconds < 30) {
        setTasteProfile((tp) => recordTasteSignal(tp, track, -1));
      }
      // BaRT-Lite: skip < 30s puts artist on a 5-track cooldown and records signal
      if (playedSeconds < 30) {
        const artistNorm = (track.artist || '')
          .split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0]
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, ' ')
          .trim();
        if (artistNorm) {
          artistCooldownRef.current.set(artistNorm, 5);
        }
        persistUserTrackSignal(track, 'skip', playedSeconds < 15 ? -2 : -1, playedSeconds);
        const uid = sessionRef.current?.userId;
        if (uid) {
          void recordCloudListeningEvent(uid, {
            track,
            durationPlayed: playedSeconds,
            trackDuration: dur,
            completed: false,
            skippedEarly: true,
          });
        }
      }
      // Track rapid skips in same genre/vibe -> pivot Smart Autoplay away after 2 skips
      if (playedSeconds < 30 && genreKey && genreKey !== 'music') {
        recentSkipGenresRef.current = [...recentSkipGenresRef.current.slice(-3), genreKey];
        const hits = recentSkipGenresRef.current.filter((g) => g === genreKey).length;
        if (hits >= 2) {
          avoidedGenresRef.current.add(genreKey);
        }
      }
    }
  }, [persistUserTrackSignal, scheduleWrappedSync]);

  const broadcastJamState = useCallback(
    (override?: Partial<JamSyncPayload>) => {
      if (!jamRoomCode || isRemoteJamUpdateRef.current) return;
      const updatedAt = Date.now();
      const nextTrack = override?.track !== undefined ? override.track : currentTrackRef.current;
      const nextPlaying = override?.isPlaying !== undefined ? override.isPlaying : isPlayingRef.current;
      const nextPos = override?.position !== undefined ? override.position : playbackClock.getTime();
      const nextQueue = override?.queue !== undefined ? override.queue : queueRef.current;

      if (jamChannelRef.current) {
        const payload: JamSyncPayload = {
          roomCode: jamRoomCode,
          hostId: jamIsHost ? clientId : '',
          track: nextTrack,
          isPlaying: nextPlaying,
          position: nextPos,
          queue: nextQueue,
          updatedAt,
          senderId: clientId,
        };
        void jamChannelRef.current.send({
          type: 'broadcast',
          event: 'jam:sync',
          payload,
        });
      }

      // Single source of truth persistence (event-driven only, never per second)
      void upsertJamRoomState({
        roomCode: jamRoomCode,
        hostUsername: session?.username || settingsRef.current.displayName || 'host',
        currentTrack: nextTrack,
        queue: nextQueue,
        isPlaying: nextPlaying,
        playbackPosition: nextPos,
      });
    },
    [clientId, jamIsHost, jamRoomCode, session?.username]
  );

  // Fast hedged track loader with AbortController race cancellation + instant resume safeguard
  const startTrackInternal = useCallback(
    async (
      track: Track,
      startAt = 0,
      skipJamBroadcast = false,
      forceReload = false,
      autoSkipOpts?: { fromAutoAdvance?: boolean; unmatchedSkips?: number }
    ) => {
      const engine = engineRef.current;
      if (!engine) return;

      // Instant resume / pause safeguard: NEVER reset audio.src or currentTime when toggling the currently loaded track
      if (
        !forceReload &&
        startAt === 0 &&
        !skipJamBroadcast &&
        engine.hasLoadedTrack(track.id) &&
        currentTrackRef.current?.id === track.id
      ) {
        if (isPlayingRef.current) {
          isUserPausedRef.current = true;
          engine.pause();
          setIsPlaying(false);
          const curUrl = engine.getActiveStreamUrl() || lastPlaybackRef.current?.streamUrl;
          saveLastPlaybackPosition(track.id, playbackClock.getTime(), curUrl, lastPlaybackRef.current?.expiresAt);
          broadcastJamState({ isPlaying: false });
        } else {
          isUserPausedRef.current = false;
          await engine.play();
          setIsPlaying(true);
          broadcastJamState({ isPlaying: true });
        }
        return;
      }

      isUserPausedRef.current = false;

      // Cancel any previous pending track load & background prefetches immediately
      loadAbortRef.current?.abort();
      standbyPreloadAbortRef.current?.abort();
      prefetchAbortRef.current?.abort();
      const abortController = new AbortController();
      loadAbortRef.current = abortController;
      const seq = ++loadSeqRef.current;

      const prevTrack = currentTrackRef.current;
      if (prevTrack && prevTrack.id !== track.id) {
        finalizeTrackEvent(prevTrack, trackMaxPosRef.current, false);
        // Always-on silky ease-out fade on outgoing track when switching/skipping (~200ms)
        if (isPlayingRef.current) {
          await engine.fadeOut(200);
        }
      }
      if (seq !== loadSeqRef.current) return;

      // Record played ID immediately so Endless Smart Autoplay never repeats songs in this session
      sessionPlayedIdsRef.current.add(track.id);
      pushRecentPlayedId(track.id);
      // Decrement active BaRT-Lite 5-track artist cooldowns on each track play
      for (const [k, left] of artistCooldownRef.current.entries()) {
        if (left <= 1) artistCooldownRef.current.delete(k);
        else artistCooldownRef.current.set(k, left - 1);
      }

      // Repeat play in same session signal (+2)
      if (prevTrack && prevTrack.id === track.id && startAt === 0 && trackMaxPosRef.current > 15) {
        setTasteProfile((tp) => recordTasteSignal(tp, track, 2));
      }

      setCurrentTrack(track);
      playbackClock.reset(track.duration || 0);
      prefetchedNextIdRef.current = null;
      standbyPreloadAbortRef.current?.abort();
      recoveryAttemptsRef.current = { trackId: track.id, count: 0, lastAt: 0 };
      recoveredTargetTimeRef.current = null;
      trackStartTimeRef.current = Date.now();
      trackMaxPosRef.current = startAt;
      lastPlaybackRef.current = { trackId: track.id, currentTime: startAt };
      saveLastPlaybackPosition(track.id, startAt);

      engine.updateMediaMetadataOnly(track, true);

      // Check direct fast-path before ever showing a spinner
      const hasDirectHtml5 =
        (track.source === 'jiosaavn' && Boolean(track.streamUrl || track.streamUrls?.length)) ||
        (track.source === 'local' && Boolean(track.streamUrl));

      if (!hasDirectHtml5) {
        setResolvingTrackId(track.id);
      } else {
        setResolvingTrackId(null);
      }

      try {
        // 1. Check Explicit Offline Downloads first, then Temporary Playback Cache
        const offlineUrl = await getPlayableCachedAudioUrl(track.id);
        if (seq !== loadSeqRef.current) {
          if (offlineUrl) URL.revokeObjectURL(offlineUrl);
          return;
        }
        if (offlineUrl) {
          setResolvingTrackId(null);
          await engine.loadAndPlay('html5', offlineUrl, {
            trackId: track.id,
            startAt,
            crossfadeMs: 250,
            isBlobUrl: true,
          });
          if (!skipJamBroadcast) broadcastJamState({ track, isPlaying: true, position: startAt });
          return;
        }

        if (!navigator.onLine) {
          setResolvingTrackId(null);
          showToast("You're offline — playing from Offline Mix.");
          return;
        }

        // 2. Two-Tier Hybrid Pipeline: Primary JioSaavn (HTML5 <audio>) -> Fallback YouTube IFrame Player
        let playable = track;
        let engineKind: 'html5' | 'youtube' = 'html5';
        let directUrl: string | undefined =
          track.source === 'jiosaavn'
            ? pickSaavnUrl(track.streamUrls, settingsRef.current.dataSaver) || track.streamUrl
            : track.source === 'local'
            ? track.streamUrl
            : undefined;
        let youtubeId: string | undefined = undefined;

        if (!directUrl) {
          const resolved = await resolveDirectStreamForTrack(track, settingsRef.current.dataSaver, {
            signal: abortController.signal,
            requestId: seq,
          });
          if (abortController.signal.aborted || seq !== loadSeqRef.current) return;
          if (!resolved) {
            setResolvingTrackId(null);
            engine.pause();
            setIsPlaying(false);
            console.warn(`[Resolver] No playable track found after all retries for: ${track.title} - ${track.artist}`);
            showToast('No playable track found');
            const skips = autoSkipOpts?.unmatchedSkips || 0;
            if (autoSkipOpts?.fromAutoAdvance && skips < 3) {
              const curIdx = queueRef.current.findIndex((t) => t.id === track.id);
              const nextTrack = curIdx >= 0 ? queueRef.current[curIdx + 1] : undefined;
              if (nextTrack) {
                setCurrentIndex(curIdx + 1);
                currentIndexRef.current = curIdx + 1;
                void startTrackInternal(nextTrack, 0, false, false, {
                  fromAutoAdvance: true,
                  unmatchedSkips: skips + 1,
                });
              }
            }
            return;
          }
          playable = resolved.track;
          engineKind = resolved.engine;
          if (resolved.engine === 'html5') {
            directUrl = resolved.url;
          } else {
            youtubeId = resolved.youtubeId;
          }
          setCurrentTrack(playable);
          setQueue((prev) => prev.map((t) => (t.id === track.id ? playable : t)));
        }

        setResolvingTrackId(null);

        // 3. Dispatch to unified DualAudioEngine (JioSaavn HTML5 or YouTube IFrame fallback)
        const expiresAt = Date.now() + 1000 * 60 * 60 * 2;
        if (engineKind === 'html5' && directUrl) {
          setIsYouTubeFallback(false);
          lastPlaybackRef.current = {
            trackId: playable.id,
            currentTime: startAt,
            streamUrl: directUrl,
            expiresAt,
          };
          saveLastPlaybackPosition(playable.id, startAt, directUrl, expiresAt);
          await engine.loadAndPlay('html5', directUrl, {
            trackId: playable.id,
            startAt,
            crossfadeMs: 250,
          });
          // Cache temporarily in bounded LRU playback_cache (max 10 tracks / 100 MB) — NEVER saved as offline download
          if (playable.source === 'jiosaavn' && navigator.onLine && !offlineIds.has(playable.id)) {
            const dlQuality = settingsRef.current.downloadQuality || '160kbps';
            const cacheUrl = pickSaavnUrlForQuality(playable.streamUrls, dlQuality) || directUrl;
            void downloadTempPlaybackTrack(playable, cacheUrl, dlQuality).catch(() => {});
          }
        } else if (youtubeId) {
          setIsYouTubeFallback(true);
          lastPlaybackRef.current = {
            trackId: playable.id,
            currentTime: startAt,
          };
          saveLastPlaybackPosition(playable.id, startAt);
          await engine.loadAndPlay('youtube', youtubeId, {
            trackId: playable.id,
            startAt,
            crossfadeMs: 250,
          });
        }

        if (!skipJamBroadcast && seq === loadSeqRef.current) {
          broadcastJamState({ track: playable, isPlaying: true, position: startAt });
        }
        // Immediate Next-2 Prefetch: preload index+1 into standby <audio>, resolve/cache index+2
        if (seq === loadSeqRef.current) {
          const idx = queueRef.current.findIndex((t) => t.id === track.id || t.id === playable.id);
          if (idx >= 0) {
            const up1 = queueRef.current[idx + 1];
            const up2 = queueRef.current[idx + 2];
            if (up1) {
              prefetchedNextIdRef.current = up1.id;
              void preloadStandbyRef.current(up1);
            }
            if (up2) {
              prefetchAbortRef.current?.abort();
              const pfAc = new AbortController();
              prefetchAbortRef.current = pfAc;
              void resolveDirectStreamForTrack(up2, settingsRef.current.dataSaver, {
                signal: pfAc.signal,
                isBackground: true,
              }).catch(() => {});
            }
          }
        }
      } catch {
        if (!abortController.signal.aborted && seq === loadSeqRef.current) {
          setResolvingTrackId(null);
          showToast('No playable track found');
        }
      }
    },
    [broadcastJamState, finalizeTrackEvent, offlineIds, refreshOfflineList, showToast]
  );

  // Silently preload the next track's direct audio URL into the standby <audio> element
  const preloadStandbyForTrack = useCallback(async (nextTrack: Track) => {
    const engine = engineRef.current;
    if (!engine || !nextTrack || engine.isTrackPreloaded(nextTrack.id)) return;
    standbyPreloadAbortRef.current?.abort();
    const ac = new AbortController();
    standbyPreloadAbortRef.current = ac;

    try {
      const offlineUrl = await getPlayableCachedAudioUrl(nextTrack.id);
      if (ac.signal.aborted) {
        if (offlineUrl) URL.revokeObjectURL(offlineUrl);
        return;
      }
      if (offlineUrl) {
        engine.preloadNext(nextTrack.id, offlineUrl, { isBlobUrl: true });
        return;
      }
      if (!navigator.onLine) return;
      const resolved = await resolveDirectStreamForTrack(nextTrack, settingsRef.current.dataSaver, {
        signal: ac.signal,
        isBackground: true,
      });
      if (ac.signal.aborted || !resolved) return;
      if (resolved.engine === 'html5') {
        engine.preloadNext(nextTrack.id, resolved.url);
        setQueue((prev) => prev.map((t) => (t.id === nextTrack.id ? resolved.track : t)));
      }
    } catch {
      // Safe noop — fallback loads normally when track starts
    }
  }, []);

  const preloadStandbyRef = useRef<(t: Track) => Promise<void>>(async () => {});
  preloadStandbyRef.current = preloadStandbyForTrack;

  // Silent stream URL expiry & stalled-buffer recovery (strict max 2 retries per track, restores currentTime)
  const recoverActiveTrackStream = useCallback(
    async (_reason: StreamRecoveryReason, savedTime: number) => {
      const active = currentTrackRef.current;
      const engine = engineRef.current;
      if (!active || !engine || recoveringRef.current) return;

      const prev = recoveryAttemptsRef.current;
      const count = prev.trackId === active.id ? prev.count + 1 : 1;
      recoveryAttemptsRef.current = { trackId: active.id, count, lastAt: Date.now() };

      if (count > 2) {
        engine.pause();
        setIsPlaying(false);
        showToast('Stream expired or unavailable. Tap Play to retry or skip.');
        return;
      }

      if (!navigator.onLine) {
        engine.pause();
        setIsPlaying(false);
        showToast("You're offline — reconnect to resume streaming.");
        return;
      }

      recoveringRef.current = true;
      recoveredTargetTimeRef.current = savedTime;
      const seq = loadSeqRef.current;
      try {
        // First retry: reuse cached unexpired streamUrl directly (zero re-fetch) if available
        const cachedSaved = lastPlaybackRef.current;
        if (
          count === 1 &&
          cachedSaved?.trackId === active.id &&
          cachedSaved.streamUrl &&
          cachedSaved.expiresAt &&
          Date.now() < cachedSaved.expiresAt &&
          cachedSaved.streamUrl !== engine.getActiveStreamUrl()
        ) {
          await engine.loadAndPlay('html5', cachedSaved.streamUrl, {
            trackId: active.id,
            startAt: savedTime,
            isRecovery: true,
          });
          return;
        }
        const resolved = await resolveDirectStreamForTrack(active, settingsRef.current.dataSaver, {
          forceRefresh: true,
          attempt: count,
          signal: loadAbortRef.current?.signal,
          requestId: seq,
        });
        if (seq !== loadSeqRef.current || currentTrackRef.current?.id !== active.id) return;
        if (!resolved) {
          if (count >= 2) {
            recoveryAttemptsRef.current = { trackId: active.id, count: 3, lastAt: Date.now() };
            engine.pause();
            setIsPlaying(false);
            showToast('Stream expired or unavailable. Tap Play to retry or skip.');
          }
          return;
        }
        setCurrentTrack(resolved.track);
        setQueue((prevQ) => prevQ.map((t) => (t.id === active.id ? resolved.track : t)));
        const expiresAt = Date.now() + 1000 * 60 * 60 * 2;
        if (resolved.engine === 'html5') {
          setIsYouTubeFallback(false);
          lastPlaybackRef.current = {
            trackId: resolved.track.id,
            currentTime: savedTime,
            streamUrl: resolved.url,
            expiresAt,
          };
          saveLastPlaybackPosition(resolved.track.id, savedTime, resolved.url, expiresAt);
          await engine.loadAndPlay('html5', resolved.url, {
            trackId: resolved.track.id,
            startAt: savedTime,
            isRecovery: true,
          });
        } else {
          setIsYouTubeFallback(true);
          lastPlaybackRef.current = {
            trackId: resolved.track.id,
            currentTime: savedTime,
          };
          saveLastPlaybackPosition(resolved.track.id, savedTime);
          await engine.loadAndPlay('youtube', resolved.youtubeId, {
            trackId: resolved.track.id,
            startAt: savedTime,
            isRecovery: true,
          });
        }
      } catch {
        if (count >= 2) {
          recoveryAttemptsRef.current = { trackId: active.id, count: 3, lastAt: Date.now() };
          engine.pause();
          setIsPlaying(false);
          showToast('Stream expired or unavailable. Tap Play to retry or skip.');
        }
      } finally {
        recoveringRef.current = false;
      }
    },
    [showToast]
  );

  const playNextRef = useRef<() => void>(() => {});
  const playPrevRef = useRef<() => void>(() => {});
  const autoplayFetchingRef = useRef(false);
  const autoplaySeededForIdRef = useRef<string | null>(null);
  const appendSmartAutoplayRef = useRef<(seed: Track, playImmediately: boolean) => Promise<void>>(
    async () => {}
  );

  // Endless Smart Autoplay: 60-70% same genre/vibe & related artists + 30-40% fresh discovery
  const appendSmartAutoplay = useCallback(
    async (seed: Track, playImmediately: boolean) => {
      if (autoplayFetchingRef.current || !navigator.onLine) return;
      autoplayFetchingRef.current = true;
      autoplaySeededForIdRef.current = seed.id;
      try {
        const recentQueueTracks = queueRef.current.slice(-6);
        const {
          priorityQuery,
          discoveryQuery,
          adjacentQuery,
          siblingQuery,
          seedArtist,
        } = buildSmartAutoplayQueries(
          seed,
          tasteRef.current,
          recentQueueTracks,
          avoidedGenresRef.current
        );

        const [suggRes, pRes, dRes, aRes] = await Promise.allSettled([
          seed.id?.startsWith('saavn_')
            ? fetchSaavnSongSuggestions(seed.id, 20)
            : Promise.resolve([] as Track[]),
          seedArtist
            ? fetchTracksByArtistStrict(seedArtist, 12)
            : fetchRecommendationsForSeed(priorityQuery, 14, { officialOnly: true }),
          fetchRecommendationsForSeed(discoveryQuery, 18, { officialOnly: true }),
          fetchRecommendationsForSeed(adjacentQuery, 14, { officialOnly: true }),
        ]);

        const suggRaw = suggRes.status === 'fulfilled' ? suggRes.value : [];
        const priorityRaw = [
          ...suggRaw,
          ...(pRes.status === 'fulfilled' ? pRes.value : []),
        ];
        const discoveryRaw = dRes.status === 'fulfilled' ? dRes.value : [];
        const adjacentRaw = aRes.status === 'fulfilled' ? aRes.value : [];

        const excludeIds = new Set(queueRef.current.map((t) => t.id));
        const excludeTitles = new Set(
          queueRef.current
            .map((t) => normalizeQueueTitle(t.title || ''))
            .filter(Boolean)
        );
        const excludeSigs = new Set(
          queueRef.current.map(
            (t) =>
              `${normalizeQueueTitle(t.title || '')}|${getPrimaryArtistKey(t.artist)}`
          )
        );

        const recentWindowTracks = playHistoryRef.current
          .slice(0, 2)
          .map((ev) => ev.track)
          .filter(Boolean)
          .reverse();

        const blendOpts = {
          excludeIds,
          excludeSigs,
          excludeTitles,
          skippedIds: sessionSkippedIdsRef.current,
          playedIds: sessionPlayedIdsRef.current,
          recentPlayedIds: new Set(recentPlayedIdsRef.current),
          recentWindowTracks,
          cooledDownArtists: new Set(artistCooldownRef.current.keys()),
          sessionSkipPenalties: sessionSkipPenaltiesRef.current,
          limit: 15,
          avoidedGenres: avoidedGenresRef.current,
          playHistory: playHistoryRef.current,
        };

        let fresh = blendSmartAutoplayTracks(
          priorityRaw,
          discoveryRaw,
          adjacentRaw,
          seed,
          tasteRef.current,
          blendOpts
        );

        // Guard: if fewer than 5 valid unique tracks remain, pull a sibling sub-genre + language batch
        if (fresh.length < 5 && siblingQuery) {
          const siblingRaw = await fetchRecommendationsForSeed(siblingQuery, 20, {
            officialOnly: true,
          });
          const extraIds = new Set([...excludeIds, ...fresh.map((t) => t.id)]);
          const extraTitles = new Set([
            ...excludeTitles,
            ...fresh.map((t) => normalizeQueueTitle(t.title || '')).filter(Boolean),
          ]);
          const extraSigs = new Set([
            ...excludeSigs,
            ...fresh.map(
              (t) => `${normalizeQueueTitle(t.title || '')}|${getPrimaryArtistKey(t.artist)}`
            ),
          ]);
          const extra = blendSmartAutoplayTracks(
            [],
            siblingRaw,
            [],
            seed,
            tasteRef.current,
            {
              ...blendOpts,
              excludeIds: extraIds,
              excludeTitles: extraTitles,
              excludeSigs: extraSigs,
              limit: 15 - fresh.length,
            }
          );
          fresh = [...fresh, ...extra];
        }

        const baseQueue = queueRef.current;
        const verifiedFresh = cleanOfficialQueue(fresh, {
          excludeIds: new Set(baseQueue.map((t) => t.id)),
          excludeTitles: new Set(
            baseQueue.map((t) => normalizeQueueTitle(t.title || '')).filter(Boolean)
          ),
          seedArtistsWindow: baseQueue.slice(-9).map((t) => getPrimaryArtistKey(t.artist)),
          maxPerArtistInWindow: 2,
          windowSize: 10,
        });

        if (verifiedFresh.length === 0) return;

        const nextQueue = [...baseQueue, ...verifiedFresh];
        const nextIdx = baseQueue.length;
        setQueue(nextQueue);
        queueRef.current = nextQueue;

        if (playImmediately && nextQueue[nextIdx]) {
          setCurrentIndex(nextIdx);
          currentIndexRef.current = nextIdx;
          void startTrackInternal(nextQueue[nextIdx], 0);
        } else if (verifiedFresh[0]) {
          // Immediately preload the first autoplay track into the standby <audio> element
          void preloadStandbyForTrack(verifiedFresh[0]);
        }
      } finally {
        autoplayFetchingRef.current = false;
      }
    },
    [preloadStandbyForTrack, startTrackInternal]
  );

  appendSmartAutoplayRef.current = appendSmartAutoplay;

  const recoverRef = useRef<(reason: StreamRecoveryReason, savedTime: number) => void>(() => {});
  recoverRef.current = (reason, savedTime) => {
    void recoverActiveTrackStream(reason, savedTime);
  };

  const handleNext = useCallback(
    (fromEnded = false) => {
      const q = queueRef.current;
      const cur = currentTrackRef.current;
      if (fromEnded && cur) {
        finalizeTrackEvent(cur, trackMaxPosRef.current || cur.duration || 180, true);
        if (applyPendingUpdate()) return;
        if (sleepTimerRef.current === 'track') {
          engineRef.current?.pause();
          setIsPlaying(false);
          setSleepTimer('off');
          setSleepRemainingSec(null);
          showToast('Sleep timer paused playback.');
          return;
        }
      }
      if (q.length === 0) return;

      // loopMode === 'one': repeat current track indefinitely when it finishes naturally
      if (fromEnded && loopModeRef.current === 'one' && cur) {
        trackStartTimeRef.current = Date.now();
        trackMaxPosRef.current = 0;
        saveLastPlaybackPosition(cur.id, 0);
        if (engineRef.current?.hasLoadedTrack(cur.id)) {
          engineRef.current.seek(0);
          void engineRef.current.play();
          setIsPlaying(true);
          broadcastJamState({ track: cur, isPlaying: true, position: 0 });
        } else {
          void startTrackInternal(cur, 0, false, false, {
            fromAutoAdvance: true,
            unmatchedSkips: 0,
          });
        }
        return;
      }

      if (currentIndexRef.current >= q.length - 1 && cur) {
        // Queue Loop OR Playlist Loop: wrap around to beginning (re-shuffling if shuffle is active)
        if (loopQueueRef.current || loopModeRef.current === 'playlist') {
          let nextQueue = [...q];
          if (isShuffleRef.current && nextQueue.length > 1) {
            for (let i = nextQueue.length - 1; i > 0; i--) {
              const j = Math.floor(Math.random() * (i + 1));
              [nextQueue[i], nextQueue[j]] = [nextQueue[j], nextQueue[i]];
            }
            if (nextQueue[0]?.id === cur.id) {
              const swapIdx = nextQueue.length - 1;
              [nextQueue[0], nextQueue[swapIdx]] = [nextQueue[swapIdx], nextQueue[0]];
            }
            queueRef.current = nextQueue;
            setQueue(nextQueue);
          }
          const wrappedTrack = nextQueue[0];
          if (wrappedTrack) {
            currentIndexRef.current = 0;
            setCurrentIndex(0);
            void startTrackInternal(wrappedTrack, 0, false, false, {
              fromAutoAdvance: fromEnded,
              unmatchedSkips: 0,
            });
          }
          return;
        }
        // Loop off: seamlessly hand off to Smart Autoplay continuation
        void appendSmartAutoplay(cur, true);
        return;
      }
      let workingQueue = q;
      const baseNextIdx = currentIndexRef.current + 1;
      let nextTrack = workingQueue[baseNextIdx];

      // Autoplay lookahead: prefer a JioSaavn track inside Queue[0..2] ONLY if it strictly matches
      // the current track's genre/mood/type; cap at 3 consecutive YouTube tracks before falling back.
      if (fromEnded && cur && nextTrack) {
        const isSaavnReady = (t: Track) =>
          t.source === 'local' ||
          (t.source === 'jiosaavn' && Boolean(t.streamUrl || t.streamUrls?.length));
        const isSameGenreOrVibe = (seed: Track, cand: Track): boolean => {
          const norm = (s?: string) => (s || '').toLowerCase().trim();
          const ignore = new Set(['', 'music', 'unknown', 'song', 'audio']);
          const seedGenre = norm(seed.genre);
          const candGenre = norm(cand.genre);
          const vibeBuckets: Array<[string, RegExp]> = [
            ['ghazal', /\b(ghazal|gazal|nazm|shayari|mehdi hassan|jagjit singh|ghulam ali)\b/i],
            ['soft_rock', /\b(soft rock|classic rock|pop rock|rock|coldplay|fleetwood|eagles|pink floyd)\b/i],
            ['hindi_indie', /\b(hindi indie|indian indie|indie|anuv jain|prateek kuhad|when chai met toast|local train)\b/i],
            ['punjabi', /\b(punjabi|bhangra|diljit|ap dhillon|karan aujla|sidhu)\b/i],
            ['sufi_devotional', /\b(sufi|qawwali|bhajan|devotional|aarti|kirtan|nusrat)\b/i],
            ['lofi', /\b(lo-?fi|chillhop|ambient|study|sleep|rain)\b/i],
            ['hiphop', /\b(hip[- ]?hop|rap|trap|drill)\b/i],
            ['edm', /\b(edm|electronic|house|techno|dubstep|trance|dance)\b/i],
            ['classical', /\b(classical|raga|hindustani|carnatic|instrumental|sitar|flute|piano)\b/i],
            ['pop', /\b(pop|synthpop|k-?pop)\b/i],
            ['acoustic', /\b(acoustic|unplugged|folk|singer-songwriter)\b/i],
          ];
          const getBuckets = (t: Track) => {
            const hay = `${t.genre || ''} ${t.language || ''} ${t.title || ''} ${t.album || ''} ${t.artist || ''}`;
            return vibeBuckets.filter(([, re]) => re.test(hay)).map(([k]) => k);
          };
          const sb = getBuckets(seed);
          const cb = getBuckets(cand);
          if (sb.length > 0 && cb.length > 0) {
            return sb.some((b) => cb.includes(b));
          }
          if (!ignore.has(seedGenre) && !ignore.has(candGenre)) {
            if (seedGenre === candGenre) return true;
            const st = seedGenre.split(/[\s/&,-]+/).filter((w) => w.length > 2);
            const ct = new Set(candGenre.split(/[\s/&,-]+/).filter((w) => w.length > 2));
            return st.some((w) => ct.has(w));
          }
          const seedLang = norm(seed.language);
          const candLang = norm(cand.language);
          return Boolean(seedLang && candLang && seedLang === candLang && sb.length === 0 && cb.length === 0);
        };

        if (!isSaavnReady(nextTrack)) {
          const lookaheadEnd = Math.min(workingQueue.length, baseNextIdx + 3);
          let promotedIdx = -1;
          for (let i = baseNextIdx + 1; i < lookaheadEnd; i++) {
            const cand = workingQueue[i];
            if (cand && isSaavnReady(cand) && isSameGenreOrVibe(cur, cand)) {
              promotedIdx = i;
              break;
            }
          }
          if (promotedIdx > baseNextIdx) {
            const promoted = workingQueue[promotedIdx];
            const reordered = [...workingQueue];
            reordered.splice(promotedIdx, 1);
            reordered.splice(baseNextIdx, 0, promoted);
            workingQueue = reordered;
            queueRef.current = reordered;
            setQueue(reordered);
            console.info(
              `[Lookahead] Promoted same-genre JioSaavn track "${promoted.title}" (${promoted.genre}) over YouTube track "${nextTrack.title}"`
            );
            nextTrack = promoted;
          } else if (consecutiveYtCountRef.current >= 3) {
            console.info(
              `[Lookahead] 3-YT cap reached with no same-genre JioSaavn track in Queue[0..2]; playing "${nextTrack.title}"`
            );
          } else {
            console.info(
              `[Lookahead] No same-genre JioSaavn match in Queue[0..2]; keeping "${nextTrack.title}"`
            );
          }
        }
      }

      const nextIdx = baseNextIdx;
      setCurrentIndex(nextIdx);
      currentIndexRef.current = nextIdx;

      // On natural track `ended`, swap ping-pong <audio> slots synchronously with ZERO fetch() delay
      if (fromEnded && engineRef.current?.activatePreloaded(nextTrack.id)) {
        consecutiveYtCountRef.current = 0;
        sessionPlayedIdsRef.current.add(nextTrack.id);
        pushRecentPlayedId(nextTrack.id);
        setCurrentTrack(nextTrack);
        engineRef.current?.updateMediaMetadataOnly(nextTrack, true);
        setResolvingTrackId(null);
        prefetchedNextIdRef.current = null;
        recoveryAttemptsRef.current = { trackId: nextTrack.id, count: 0, lastAt: 0 };
        recoveredTargetTimeRef.current = null;
        trackStartTimeRef.current = Date.now();
        trackMaxPosRef.current = 0;
        saveLastPlaybackPosition(nextTrack.id, 0);
        broadcastJamState({ track: nextTrack, isPlaying: true, position: 0 });
        // Immediate next-2 prefetch after synchronous swap
        const upcoming1 = q[nextIdx + 1];
        const upcoming2 = q[nextIdx + 2];
        if (upcoming1) {
          prefetchedNextIdRef.current = upcoming1.id;
          void preloadStandbyForTrack(upcoming1);
        }
        if (upcoming2) {
          prefetchAbortRef.current?.abort();
          const pfAc = new AbortController();
          prefetchAbortRef.current = pfAc;
          void resolveDirectStreamForTrack(upcoming2, settingsRef.current.dataSaver, {
            signal: pfAc.signal,
            isBackground: true,
          }).catch(() => {});
        }
        return;
      }

      void startTrackInternal(nextTrack, 0, false, false, {
        fromAutoAdvance: fromEnded,
        unmatchedSkips: 0,
      });
    },
    [appendSmartAutoplay, applyPendingUpdate, broadcastJamState, finalizeTrackEvent, preloadStandbyForTrack, showToast, startTrackInternal]
  );

  const handlePrev = useCallback(() => {
    if (playbackClock.getTime() > 3) {
      engineRef.current?.seek(0);
      broadcastJamState({ position: 0 });
      return;
    }
    const q = queueRef.current;
    if (q.length === 0) return;
    const prevIdx = currentIndexRef.current <= 0 ? q.length - 1 : currentIndexRef.current - 1;
    currentIndexRef.current = prevIdx;
    setCurrentIndex(prevIdx);
    void startTrackInternal(q[prevIdx], 0);
  }, [broadcastJamState, startTrackInternal]);

  playNextRef.current = () => handleNext(false);
  playPrevRef.current = handlePrev;

  // Initialize DualAudioEngine (persistent dual HTML5 ping-pong <audio> elements) once
  useEffect(() => {
    const engine = new DualAudioEngine({
      getIsUserPaused: () => isUserPausedRef.current,
      onProgress: (cur, dur) => {
        if (cur > trackMaxPosRef.current) trackMaxPosRef.current = cur;
        // Reset stream retry counter only after playback genuinely advances past the restored timestamp
        const active = currentTrackRef.current;
        if (
          active &&
          !recoveringRef.current &&
          recoveryAttemptsRef.current.trackId === active.id &&
          recoveryAttemptsRef.current.count > 0 &&
          cur > (recoveredTargetTimeRef.current ?? 0) + 1.5
        ) {
          recoveryAttemptsRef.current = { trackId: active.id, count: 0, lastAt: 0 };
          recoveredTargetTimeRef.current = null;
        }
        // Persist exact playback position + cached streamUrl every ~2s so killed background tabs restore cleanly
        const now = performance.now();
        if (active && now - lastSavedPosMsRef.current >= 2000) {
          lastSavedPosMsRef.current = now;
          const activeUrl = engineRef.current?.getActiveStreamUrl() || lastPlaybackRef.current?.streamUrl;
          const exp = lastPlaybackRef.current?.expiresAt;
          lastPlaybackRef.current = {
            trackId: active.id,
            currentTime: cur,
            streamUrl: activeUrl && !activeUrl.startsWith('blob:') ? activeUrl : undefined,
            expiresAt: activeUrl && !activeUrl.startsWith('blob:') ? exp || Date.now() + 1000 * 60 * 60 * 2 : undefined,
          };
          saveLastPlaybackPosition(active.id, cur, activeUrl, exp);
          const uid = sessionRef.current?.userId;
          if (uid) {
            syncPlaybackStateDebounced(
              uid,
              {
                currentTrack: active,
                currentIndex: currentIndexRef.current,
                progressSeconds: cur,
                queue: queueRef.current,
                shuffle: isShuffleRef.current,
                repeatMode: loopModeRef.current === 'playlist' ? 'all' : loopModeRef.current,
              },
              20000
            );
          }
        }
        // Autoplay Lookahead Pre-Resolver at ~75% progress OR ~30s remaining
        const shouldPreResolve = dur > 0 && (cur / dur >= 0.75 || dur - cur <= 30);
        if (shouldPreResolve && active && preResolvedForIdRef.current !== active.id) {
          preResolvedForIdRef.current = active.id;
          const q = queueRef.current;
          const baseNextIdx = currentIndexRef.current + 1;
          const upcoming = q.slice(baseNextIdx, baseNextIdx + 3);
          if (upcoming.length > 0) {
            const sourceLabel = (t: Track) =>
              t.source === 'local'
                ? 'local'
                : t.source === 'jiosaavn' && Boolean(t.streamUrl || t.streamUrls?.length)
                  ? 'jiosaavn'
                  : t.source === 'youtube' || Boolean(t.youtubeId)
                    ? 'youtube'
                    : 'unresolved';
            const isSaavnReady = (t: Track) =>
              t.source === 'local' ||
              (t.source === 'jiosaavn' && Boolean(t.streamUrl || t.streamUrls?.length));
            const seedVibe = classifyTrackVibe(active);
            const sourcesList = upcoming.map(sourceLabel);
            let winner = upcoming[0];
            if (!isSaavnReady(upcoming[0])) {
              const promoOffset = upcoming.findIndex(
                (cand, idx) => idx > 0 && isSaavnReady(cand) && matchesAutoplayVibe(active, cand)
              );
              if (promoOffset > 0) {
                winner = upcoming[promoOffset];
                const reordered = [...q];
                reordered.splice(baseNextIdx + promoOffset, 1);
                reordered.splice(baseNextIdx, 0, winner);
                queueRef.current = reordered;
                setQueue(reordered);
              } else if (consecutiveYtCountRef.current >= 3) {
                const anySaavnOffset = upcoming.findIndex(
                  (cand, idx) =>
                    idx > 0 &&
                    isSaavnReady(cand) &&
                    classifyTrackVibe(cand).isDevotional === seedVibe.isDevotional
                );
                if (anySaavnOffset > 0) {
                  winner = upcoming[anySaavnOffset];
                  const reordered = [...q];
                  reordered.splice(baseNextIdx + anySaavnOffset, 1);
                  reordered.splice(baseNextIdx, 0, winner);
                  queueRef.current = reordered;
                  setQueue(reordered);
                }
              }
            }
            console.info(
              `[PreResolve] Seed=${seedVibe.language}/${seedVibe.era}/${seedVibe.parentGenre}/${seedVibe.subGenre}${seedVibe.isDevotional ? '/devotional' : ''} | Queue[0..2] sources: [${sourcesList.join(', ')}] | Promoting: ${winner.title} (${sourceLabel(winner)})`
            );
            prefetchedNextIdRef.current = winner.id;
            prefetchTrackStream(winner);
            void preloadStandbyForTrack(winner);
          }
        }
        // Ping-pong preload at 50% progress OR 35 seconds remaining
        const shouldPreload = dur > 0 && (cur / dur >= 0.5 || dur - cur <= 35);
        if (shouldPreload) {
          const next = queueRef.current[currentIndexRef.current + 1];
          if (next && prefetchedNextIdRef.current !== next.id) {
            prefetchedNextIdRef.current = next.id;
            prefetchTrackStream(next);
            void preloadStandbyForTrack(next);
          }
        }
        // Spotify-style Smart Autoplay background refill whenever fewer than 5 valid unique tracks remain
        const remaining = queueRef.current.length - 1 - currentIndexRef.current;
        if (
          remaining < 5 &&
          active &&
          !autoplayFetchingRef.current &&
          autoplaySeededForIdRef.current !== active.id
        ) {
          console.info(`[Queue] Auto-refill triggered (${remaining} remaining) from "${active.title}"`);
          void appendSmartAutoplayRef.current(active, false);
        }
      },
      onEnded: () => handleNext(true),
      onPlayStateChange: (playing) => setIsPlaying(playing),
      onError: (msg) => showToast(msg),
      onRecoverNeeded: (reason, savedTime) => recoverRef.current(reason, savedTime),
      onEngineChange: (eng) => {
        setIsYouTubeFallback(eng === 'youtube');
        if (eng === 'youtube') {
          consecutiveYtCountRef.current += 1;
        } else {
          consecutiveYtCountRef.current = 0;
        }
      },
      onFallbackIframeActive: () => {
        // Silent seamless transition — silent audio anchor keeps background playback alive
      },
    });
    engine.setVolume(volume);
    engine.setMediaHandlers({
      onPlay: () => mediaPlayRef.current(),
      onPause: () => mediaPauseRef.current(),
      onPrev: () => playPrevRef.current(),
      onNext: () => playNextRef.current(),
      onSeek: (pos) => mediaSeekRef.current(pos),
    });
    engineRef.current = engine;

    return () => {
      loadAbortRef.current?.abort();
      standbyPreloadAbortRef.current?.abort();
      engine.destroy();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleMediaPlay = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    isUserPausedRef.current = false;
    const active = currentTrackRef.current;
    if (!active) {
      if (daylist?.tracks.length) {
        setQueue(daylist.tracks);
        setCurrentIndex(0);
        void startTrackInternal(daylist.tracks[0], 0);
      }
      return;
    }
    if (!engine.hasActiveSource() || !engine.hasLoadedTrack(active.id)) {
      const saved = lastPlaybackRef.current || loadLastPlaybackPosition();
      const resumeAt = saved && saved.trackId === active.id ? saved.currentTime : playbackClock.getTime();
      if (
        saved &&
        saved.trackId === active.id &&
        saved.streamUrl &&
        saved.expiresAt &&
        Date.now() < saved.expiresAt
      ) {
        void engine.loadAndPlay('html5', saved.streamUrl, {
          trackId: active.id,
          startAt: resumeAt,
          isRecovery: true,
        });
        setIsPlaying(true);
        broadcastJamState({ isPlaying: true, position: resumeAt });
        return;
      }
      void startTrackInternal(active, resumeAt, false, true);
    } else {
      void engine.play();
      setIsPlaying(true);
      broadcastJamState({ isPlaying: true });
    }
  }, [broadcastJamState, daylist, startTrackInternal]);

  const handleMediaPause = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    isUserPausedRef.current = true;
    engine.pause();
    setIsPlaying(false);
    const active = currentTrackRef.current;
    if (active) {
      const curTime = playbackClock.getTime();
      const activeUrl = engine.getActiveStreamUrl() || lastPlaybackRef.current?.streamUrl;
      const exp = lastPlaybackRef.current?.expiresAt;
      saveLastPlaybackPosition(active.id, curTime, activeUrl, exp);
    }
    if (playHistoryRef.current.length > 0) {
      scheduleWrappedSync(playHistoryRef.current);
    }
    broadcastJamState({ isPlaying: false });
  }, [broadcastJamState, scheduleWrappedSync]);

  const handleTogglePlay = useCallback(() => {
    if (isPlayingRef.current) {
      handleMediaPause();
    } else {
      handleMediaPlay();
    }
  }, [handleMediaPause, handleMediaPlay]);

  const handleSeek = useCallback(
    (time: number) => {
      engineRef.current?.seek(time);
      const active = currentTrackRef.current;
      if (active) {
        const activeUrl = engineRef.current?.getActiveStreamUrl() || lastPlaybackRef.current?.streamUrl;
        saveLastPlaybackPosition(active.id, time, activeUrl, lastPlaybackRef.current?.expiresAt);
      }
      broadcastJamState({ position: time });
    },
    [broadcastJamState]
  );

  // Keep latest control callbacks in refs so Windows/Mobile MediaSession handlers never hit stale closures
  mediaPlayRef.current = handleMediaPlay;
  mediaPauseRef.current = handleMediaPause;
  mediaSeekRef.current = handleSeek;

  // Keep lock-screen / notification metadata and playbackState synced on track/play state changes
  useEffect(() => {
    engineRef.current?.updateMediaMetadataOnly(currentTrack, isPlaying);
  }, [currentTrack, isPlaying]);

  // Dynamic ambient palette extracted from album art (vivid indigo/purple/teal idle)
  useEffect(() => {
    if (!currentTrack?.artwork || currentTrack.artwork === DEFAULT_ALBUM_ART) {
      setPalette(IDLE_PALETTE);
      return;
    }
    let active = true;
    void extractAmbientColors(currentTrack.artwork, currentTrack.title).then((pal) => {
      if (active) setPalette(pal);
    });
    return () => {
      active = false;
    };
  }, [currentTrack?.artwork, currentTrack?.title]);

  // Multi-source lyrics fetch on track change
  useEffect(() => {
    if (!currentTrack) {
      setLyrics(null);
      return;
    }
    let active = true;
    setLyricsLoading(true);
    void fetchLyrics(currentTrack).then((res) => {
      if (!active) return;
      setLyrics(res);
      setLyricsLoading(false);
    });
    return () => {
      active = false;
    };
  }, [currentTrack?.id]);

  // Sleep Timer countdown with smooth fade-out
  useEffect(() => {
    if (sleepTimer === 'off' || sleepTimer === 'track') {
      setSleepRemainingSec(null);
      return;
    }
    const total = parseInt(sleepTimer, 10) * 60;
    setSleepRemainingSec(total);
    const id = window.setInterval(() => {
      setSleepRemainingSec((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          clearInterval(id);
          void (async () => {
            await engineRef.current?.fadeOut(1800);
            engineRef.current?.pause();
            engineRef.current?.setVolume(muted ? 0 : volume);
            setIsPlaying(false);
            setSleepTimer('off');
            showToast('Sleep timer faded out and paused.');
          })();
          return null;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [sleepTimer, muted, volume, showToast]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        handleSeek(playbackClock.getTime() + 10);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        handleSeek(Math.max(0, playbackClock.getTime() - 10));
      } else if (e.code === 'ArrowUp') {
        e.preventDefault();
        setVolume((v) => {
          const next = Math.min(1, v + 0.08);
          engineRef.current?.setVolume(next);
          return next;
        });
      } else if (e.code === 'ArrowDown') {
        e.preventDefault();
        setVolume((v) => {
          const next = Math.max(0, v - 0.08);
          engineRef.current?.setVolume(next);
          return next;
        });
      } else if (e.key.toLowerCase() === 'm') {
        setMuted((m) => {
          engineRef.current?.setMuted(!m);
          return !m;
        });
      } else if (e.key.toLowerCase() === 'n') {
        playNextRef.current();
      } else if (e.key.toLowerCase() === 'p') {
        playPrevRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSeek, handleTogglePlay]);

  // Artist-first recommendation fetcher: queries chosen artists in parallel,
  // rotates with refreshSeed + recentlyShownTrackIds, and supports SWR background refresh.
  const hydrateArtistSeededFeed = useCallback(
    async (artists: ArtistSummary[], force = false, seedOverride?: string) => {
      if (artists.length === 0) return null;
      const expectedKey = buildArtistSeedKey(artists);
      const cached = loadArtistSeededRecs();
      const isFresh = Boolean(
        cached &&
          cached.artistKey === expectedKey &&
          cached.tracks.length > 0 &&
          cached.updatedAt &&
          Date.now() - cached.updatedAt < AUTO_PLAYLIST_CACHE_TTL_MS
      );
      if (!force && isFresh && cached) {
        setArtistSeededTracks(cached.tracks);
        setDailyMixes(cached.dailyMixes);
        return cached;
      }
      const uid = sessionRef.current?.userId;
      const activeSeed = seedOverride || refreshSeedRef.current;
      const recentIds = loadRecentlyShownTrackIds(uid);
      const fresh = await fetchArtistSeededTracks(artists, 10, {
        refreshSeed: activeSeed,
        recentlyShownIds: recentIds,
      });
      if (fresh.tracks.length > 0) {
        setArtistSeededTracks(fresh.tracks);
        setDailyMixes(fresh.dailyMixes);
        saveArtistSeededRecs(fresh);
        recordRecentlyShownTrackIds(
          uid,
          fresh.tracks.slice(0, 12).map((t) => t.id)
        );
      }
      return fresh;
    },
    []
  );

  // Respect 1-hour lock on cold open: serve cached For You picks immediately, only auto-refresh if expired or missing
  const seededSwrRanRef = useRef<string | null>(null);
  useEffect(() => {
    if (!session || favoriteArtists.length === 0 || !isOnline) return;
    const key = `${session.userId}:${buildArtistSeedKey(favoriteArtists)}`;
    if (seededSwrRanRef.current === key) return;
    seededSwrRanRef.current = key;
    void hydrateArtistSeededFeed(favoriteArtists, false);
  }, [favoriteArtists, hydrateArtistSeededFeed, isOnline, session]);

  // Dynamic Daylist blending all 3 signals via Vibe Vector taxonomy:
  // 1) Chosen/favorite artists  2) Recent listening history/likes  3) Recent search history
  // + sibling subGenre discovery rotated by refreshSeed & recentlyShownTrackIds (SWR).
  const generateDaylist = useCallback(async (force = false, overrideArtists?: ArtistSummary[], seedOverride?: string): Promise<DaylistData | null> => {
    const activeArtists = overrideArtists ?? favoriteArtists;
    const activeSeed = seedOverride || refreshSeedRef.current;
    const uid = sessionRef.current?.userId;
    const recentIds = loadRecentlyShownTrackIds(uid);
    const meta = getCurrentDaylistSlot();
    const cached = loadCachedDaylist();
    const isFreshLock = Boolean(
      cached &&
        cached.slot === meta.slot &&
        cached.dayName === meta.dayName &&
        cached.tracks.length > 0 &&
        cached.generatedAt &&
        Date.now() - cached.generatedAt < AUTO_PLAYLIST_CACHE_TTL_MS
    );
    if (!force && isFreshLock && cached) {
      // 1-hour cache lock: serve exact same cached Daylist tracks without regenerating or reshuffling
      setDaylist(cached);
      return cached;
    }
    if (!force && cached && cached.slot === meta.slot && cached.dayName === meta.dayName && cached.tracks.length > 0) {
      setDaylist(cached);
      if (!navigator.onLine) return cached;
    }
    setDaylistLoading(true);
    try {
      const favoritePool: Track[] = [];
      let subtitle = meta.subtitle;

      if (activeArtists.length > 0) {
        const seeded = await hydrateArtistSeededFeed(activeArtists, force, activeSeed);
        if (seeded && seeded.tracks.length > 0) {
          favoritePool.push(...seeded.tracks);
        }
      }

      // Signal 2: Recent listening history (completed plays / likes)
      const historyTracks: Track[] = playHistory
        .filter((ev) => ev.completed || ev.durationPlayed >= 30)
        .slice(0, 30)
        .map((ev) => ev.track);
      const historyAndLikesPool = [...likedTracks.slice(0, 20), ...historyTracks];

      // Signal 3: Recent search history (tracks, artists, and search queries)
      const searchedTracks: Track[] = searchHistory
        .map((s) => s.track)
        .filter((t): t is Track => Boolean(t));
      const searchedArtists = searchHistory
        .filter((s) => s.type === 'artist')
        .map((s) => s.label)
        .filter(Boolean)
        .slice(0, 3);

      // Build hierarchical Vibe Vector profile across listening + search + chosen anchors
      const signalTracks = [...historyAndLikesPool, ...searchedTracks, ...favoritePool.slice(0, 20)];
      const vibeProfile = buildVibeProfileSummary(signalTracks);
      const topLang =
        Array.from(vibeProfile.topLanguages.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
      const topSubGenres = Array.from(vibeProfile.topSubGenres.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([g]) => g);
      const topParents = Array.from(vibeProfile.topParentGenres.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map(([g]) => g);

      // Derive sibling subGenres from the user's parent genre(s)
      const siblingSubGenres: string[] = [];
      for (const p of topParents) {
        const kids = PARENT_SUBGENRE_MAP[p] || [];
        for (const kid of kids) {
          if (!topSubGenres.includes(kid) && !siblingSubGenres.includes(kid)) {
            siblingSubGenres.push(kid);
          }
          if (siblingSubGenres.length >= 4) break;
        }
        if (siblingSubGenres.length >= 4) break;
      }

      const genreDiscoveryQueries: string[] = [];
      if (topSubGenres.length > 0) {
        const pickedSub = topSubGenres[seededPickIndex(topSubGenres.length, activeSeed, 'dl_sub')];
        genreDiscoveryQueries.push(
          [pickedSub, topLang].filter(Boolean).join(' ').trim()
        );
      }
      if (siblingSubGenres.length > 0) {
        const pickedSib = siblingSubGenres[seededPickIndex(siblingSubGenres.length, activeSeed, 'dl_sib')];
        genreDiscoveryQueries.push(
          [pickedSib, topLang].filter(Boolean).join(' ').trim()
        );
      } else if (searchedArtists.length > 0) {
        genreDiscoveryQueries.push(`${searchedArtists[seededPickIndex(searchedArtists.length, activeSeed, 'dl_art')]} ${meta.slot.toLowerCase()} vibes`);
      }
      if (genreDiscoveryQueries.length === 0) {
        const slotTop = getTopArtistsForSlot(
          tasteRef.current,
          meta.slot,
          activeArtists.map((a) => a.name),
          2
        );
        genreDiscoveryQueries.push(
          slotTop.length > 0 ? `${slotTop[0]} ${meta.slot.toLowerCase()} vibes` : meta.query
        );
      }

      const discoverySettled = await Promise.allSettled(
        genreDiscoveryQueries.slice(0, 2).map((q) => fetchRecommendationsForSeed(q, 16, { officialOnly: true }))
      );
      const discoveryPool: Track[] = [];
      for (const res of discoverySettled) {
        if (res.status === 'fulfilled') discoveryPool.push(...res.value);
      }

      // Filter discovery pool to match dominant language when known
      const langMatchedDiscovery = topLang
        ? discoveryPool.filter((t) => {
            const v = classifyTrackVibe(t);
            return v.language === 'other' || v.language === topLang;
          })
        : discoveryPool;

      const rankedFavorites = rotateTracksAvoidingRecent(
        rankSmartRecommendations(favoritePool, tasteRef.current, {
          skippedIds: sessionSkippedIdsRef.current,
          playedIds: new Set(),
          slot: meta.slot,
        }),
        recentIds,
        activeSeed,
        'dl_fav'
      );
      const rankedHistorySearch = rotateTracksAvoidingRecent(
        rankSmartRecommendations(
          [...searchedTracks, ...historyAndLikesPool],
          tasteRef.current,
          { skippedIds: sessionSkippedIdsRef.current, playedIds: new Set(), slot: meta.slot }
        ),
        recentIds,
        activeSeed,
        'dl_hist'
      );
      const rankedDiscovery = rotateTracksAvoidingRecent(
        rankSmartRecommendations(
          langMatchedDiscovery.length > 0 ? langMatchedDiscovery : discoveryPool,
          tasteRef.current,
          { skippedIds: sessionSkippedIdsRef.current, playedIds: new Set(), slot: meta.slot }
        ),
        recentIds,
        activeSeed,
        'dl_disc'
      );

      // Blend cleanly: Favorite anchors + History/Search + Sibling subGenre discovery (strict 15-20 official non-YouTube tracks)
      const seenIds = new Set<string>();
      const seenSigs = new Set<string>();
      const blended: Track[] = [];
      const pushUnique = (t: Track | undefined) => {
        if (!t?.id || blended.length >= MAX_AUTO_PLAYLIST_TRACKS) return;
        if (t.source === 'youtube' || t.id.startsWith('yt_') || !isValidOfficialTrack(t)) return;
        const sig = `${(t.title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}|${(t.artist || '').split(',')[0].toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}`;
        if (seenIds.has(t.id) || (sig !== '|' && seenSigs.has(sig))) return;
        seenIds.add(t.id);
        if (sig !== '|') seenSigs.add(sig);
        blended.push(t);
      };

      const maxLen = Math.max(rankedFavorites.length, rankedHistorySearch.length, rankedDiscovery.length);
      for (let i = 0; i < maxLen && blended.length < MAX_AUTO_PLAYLIST_TRACKS; i++) {
        if (rankedFavorites[i]) pushUnique(rankedFavorites[i]);
        if (rankedDiscovery[i]) pushUnique(rankedDiscovery[i]);
        if (i % 2 === 0 && rankedHistorySearch[i]) pushUnique(rankedHistorySearch[i]);
      }

      // Auto-backfill from remaining official pools if filters left fewer than 15 tracks
      if (blended.length < MIN_AUTO_PLAYLIST_TRACKS) {
        const backfillSources = [...rankedDiscovery, ...rankedFavorites, ...rankedHistorySearch, ...discoveryPool, ...favoritePool];
        for (const candidate of backfillSources) {
          if (blended.length >= MIN_AUTO_PLAYLIST_TRACKS) break;
          pushUnique(candidate);
        }
      }

      const tracks = (blended.length > 0 ? blended : [...rankedFavorites, ...rankedDiscovery]).slice(0, MAX_AUTO_PLAYLIST_TRACKS);
      const genreLabel = [...topSubGenres.slice(0, 1), ...siblingSubGenres.slice(0, 1)]
        .filter(Boolean)
        .map((g) => g.replace(/\b\w/g, (c) => c.toUpperCase()))
        .join(' · ');
      if (genreLabel && activeArtists.length > 0) {
        subtitle = `${genreLabel} blended with ${activeArtists.slice(0, 2).map((a) => a.name).join(', ')} for your ${meta.slot.toLowerCase()}.`;
      } else if (genreLabel) {
        subtitle = `${genreLabel} shaped from your listening & searches.`;
      } else if (activeArtists.length > 0) {
        subtitle = `Built around ${activeArtists.slice(0, 3).map((a) => a.name).join(', ')} for your ${meta.slot.toLowerCase()} session.`;
      }

      const next: DaylistData = {
        title: meta.title,
        subtitle,
        slot: meta.slot,
        dayName: meta.dayName,
        gradient: meta.gradient,
        tracks,
        generatedAt: Date.now(),
      };
      setDaylist(next);
      saveCachedDaylist(next);
      if (tracks.length > 0) {
        recordRecentlyShownTrackIds(
          uid,
          tracks.slice(0, 12).map((t) => t.id)
        );
      }
      try {
        sessionStorage.setItem(`luma_session_daylist:${uid || 'guest'}`, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    } finally {
      setDaylistLoading(false);
    }
  }, [favoriteArtists, hydrateArtistSeededFeed, playHistory, likedTracks, searchHistory]);

  useEffect(() => {
    void generateDaylist(false, undefined, refreshSeedRef.current);
    // Silently pre-build an instant radio mix during idle time after boot
    const buildIdleRadio = () => {
      if (!navigator.onLine) return;
      const seedTrack = currentTrackRef.current;
      const topArtist = favoriteArtists[0]?.name || seedTrack?.artist.split(',')[0].trim();
      if (!topArtist) return;
      const key = seedTrack ? seedTrack.id : topArtist.toLowerCase();
      if (preBuiltRadioRef.current.has(key)) return;
      void (async () => {
        let raw: Track[] = [];
        if (seedTrack) {
          const { discoveryQuery, adjacentQuery } = buildSmartAutoplayQueries(
            seedTrack,
            tasteRef.current,
            [],
            avoidedGenresRef.current
          );
          const [sugg, disc, adj] = await Promise.allSettled([
            seedTrack.id?.startsWith('saavn_')
              ? fetchSaavnSongSuggestions(seedTrack.id, 18)
              : Promise.resolve([] as Track[]),
            fetchRecommendationsForSeed(discoveryQuery, 16, { officialOnly: true }),
            fetchRecommendationsForSeed(adjacentQuery, 12, { officialOnly: true }),
          ]);
          raw = [
            ...(sugg.status === 'fulfilled' ? sugg.value : []),
            ...(disc.status === 'fulfilled' ? disc.value : []),
            ...(adj.status === 'fulfilled' ? adj.value : []),
          ];
        } else {
          raw = await fetchTracksByArtistStrict(topArtist, 18, favoriteArtists[0]?.id);
        }
        const ranked = cleanOfficialQueue(
          rankSmartRecommendations(raw, tasteRef.current, {
            seedTrack: seedTrack || undefined,
            skippedIds: sessionSkippedIdsRef.current,
            playedIds: sessionPlayedIdsRef.current,
          }),
          {
            excludeIds: seedTrack ? new Set([seedTrack.id]) : undefined,
            excludeTitles: seedTrack
              ? new Set([normalizeQueueTitle(seedTrack.title || '')].filter(Boolean))
              : undefined,
            seedArtistsWindow: seedTrack ? [getPrimaryArtistKey(seedTrack.artist)] : undefined,
            maxPerArtistInWindow: 2,
            windowSize: 10,
          }
        );
        if (ranked.length > 0) {
          preBuiltRadioRef.current.set(
            key,
            seedTrack ? [seedTrack, ...ranked.slice(0, 18)] : ranked.slice(0, 18)
          );
        }
      })();
    };
    const ric = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
    const cancelRic = (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
    if (typeof ric === 'function') {
      const id = ric(buildIdleRadio, { timeout: 2500 });
      return () => cancelRic?.(id);
    }
    const timer = window.setTimeout(buildIdleRadio, 1200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Discover / Preview shelves (strictly separated & deduplicated from Trending charts)
  const loadDiscover = useCallback(async (forceReseed = false, overrideArtists?: ArtistSummary[]) => {
    setDiscoverLoading(true);
    try {
      const currentTrending = trendingTracksRef.current;
      if (!session) {
        if (forceReseed) reseedGuestFeed();
        const guestShelves = await fetchRandomizedGuestDiscover(currentTrending);
        setDiscoverSections(guestShelves);
        return;
      }

      const activeArtists = overrideArtists ?? favoriteArtists;
      const slot = getTimeSlot();
      const seeds = activeArtists.length > 0
        ? activeArtists.slice(0, 3).map((a) => a.name)
        : getTopArtistsForSlot(tasteRef.current, slot, [], 2);
      const sections: DiscoverSection[] = [];
      const usedAcross: Track[] = [...currentTrending];

      const settled = await Promise.allSettled(
        seeds.map((name) => {
          const matchedArtist = activeArtists.find((a) => a.name === name);
          return fetchTracksByArtistStrict(name, 10, matchedArtist?.id);
        })
      );

      settled.forEach((res, idx) => {
        if (res.status !== 'fulfilled' || res.value.length === 0) return;
        const name = seeds[idx];
        const officialOnly = res.value.filter(
          (t) => t.source !== 'youtube' && !t.id.startsWith('yt_') && isValidOfficialTrack(t)
        );
        const ranked = rankSmartRecommendations(officialOnly, tasteRef.current, {
          skippedIds: sessionSkippedIdsRef.current,
          playedIds: new Set(),
          slot,
        });
        const unique = dedupeTracksExcluding(ranked.length > 0 ? ranked : officialOnly, usedAcross);
        if (unique.length > 0) {
          usedAcross.push(...unique);
          sections.push({
            id: `because_${name}`,
            title: `Because you like ${name}`,
            subtitle: `Picked for your ${slot.toLowerCase()} taste profile.`,
            tracks: unique,
          });
        }
      });

      // Add shuffled multi-genre discovery shelf with zero overlap against Trending or artist shelves
      const discoveryPool = await fetchRandomizedGuestDiscover(usedAcross);
      if (discoveryPool.length > 0) {
        sections.push(...discoveryPool.slice(0, 2));
      }

      setDiscoverSections(sections);
    } finally {
      setDiscoverLoading(false);
    }
  }, [favoriteArtists, session]);

  useEffect(() => {
    if (effectiveView === 'discover' && discoverSections.length === 0) {
      void loadDiscover();
    }
  }, [effectiveView, discoverSections.length, loadDiscover]);

  const buildMergedFriendActivity = useCallback(
    (rels: FriendRecord[], dbItems: FriendActivityItem[]): FriendActivityItem[] => {
      const me = (session?.username || '').trim().toLowerCase();
      if (!me) return [];
      const acceptedSet = new Set(
        rels
          .filter((r) => r.status === 'accepted')
          .map((r) =>
            (r.sender_username.toLowerCase() === me ? r.receiver_username : r.sender_username).toLowerCase()
          )
      );
      const merged = new Map<string, FriendActivityItem>();
      for (const item of dbItems) {
        const key = item.id.toLowerCase();
        if (acceptedSet.has(key)) merged.set(key, item);
      }
      for (const [key, item] of liveActivityMapRef.current.entries()) {
        if (!acceptedSet.has(key)) continue;
        const prev = merged.get(key);
        if (!prev || item.updatedAt >= prev.updatedAt) {
          merged.set(key, item);
        }
      }
      return Array.from(merged.values()).sort((a, b) => {
        if (a.isPlaying !== b.isPlaying) return a.isPlaying ? -1 : 1;
        return b.updatedAt - a.updatedAt;
      });
    },
    [session?.username]
  );

  // Bloop-style Friends: load relations & accepted-only activity (event-driven, quota-safe)
  const refreshFriends = useCallback(async () => {
    if (!session?.username || !isSupabaseConfigured) {
      liveActivityMapRef.current.clear();
      setFriendRelations([]);
      setFriends([]);
      setFriendAppearances({});
      return;
    }
    const rels = await fetchFriendRelations(session.username);
    setFriendRelations(rels);
    friendRelationsRef.current = rels;
    const me = session.username.toLowerCase();
    const acceptedUsernames = rels
      .filter((r) => r.status === 'accepted')
      .map((r) => (r.sender_username.toLowerCase() === me ? r.receiver_username : r.sender_username));
    const [activity, appMap] = await Promise.all([
      fetchAcceptedFriendsActivity(acceptedUsernames),
      fetchUsersAppearanceMap(acceptedUsernames),
    ]);
    if (Object.keys(appMap).length > 0) {
      setFriendAppearances((prev) => ({ ...prev, ...appMap }));
    }
    const mergedWithApp = activity.map((it) => {
      const app = appMap[it.id.toLowerCase()];
      if (!app) return it;
      return {
        ...it,
        avatarUrl: app.avatarUrl || it.avatarUrl,
        accentColor: app.accentColor || it.accentColor,
      };
    });
    setFriends(buildMergedFriendActivity(rels, mergedWithApp));
  }, [session?.username, buildMergedFriendActivity]);

  useEffect(() => {
    void refreshFriends();
  }, [refreshFriends]);

  // Bidirectional Realtime subscription for luma_friends (incoming & outgoing) + luma_friend_activity
  useEffect(() => {
    if (!session?.username || !isSupabaseConfigured) return;
    const sb = getSupabase();
    if (!sb) return;
    const me = session.username.trim().toLowerCase();
    let timer: number | null = null;
    const scheduleRefresh = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void refreshFriends();
      }, 160);
    };

    const applyRelationPayload = (payload: {
      eventType: string;
      new?: Record<string, unknown>;
      old?: Record<string, unknown>;
    }) => {
      const eventType = payload.eventType;
      if (eventType === 'INSERT' && payload.new?.id) {
        const nextRow = payload.new as unknown as FriendRecord;
        setFriendRelations((prev) => {
          if (prev.some((r) => r.id === nextRow.id)) {
            return prev.map((r) => (r.id === nextRow.id ? { ...r, ...nextRow } : r));
          }
          return [nextRow, ...prev];
        });
        scheduleRefresh();
      } else if (eventType === 'UPDATE' && payload.new?.id) {
        const updatedRow = payload.new as unknown as FriendRecord;
        setFriendRelations((prev) =>
          prev.some((r) => r.id === updatedRow.id)
            ? prev.map((r) => (r.id === updatedRow.id ? { ...r, ...updatedRow } : r))
            : [updatedRow, ...prev]
        );
        // Always run refetch fallback on status UPDATE so both sender & receiver stay exact
        scheduleRefresh();
      } else if (eventType === 'DELETE') {
        const deletedId = payload.old?.id ? String(payload.old.id) : null;
        if (deletedId) {
          const removed = friendRelationsRef.current.find((r) => r.id === deletedId);
          if (removed) {
            const other =
              removed.sender_username.toLowerCase() === me
                ? removed.receiver_username.toLowerCase()
                : removed.sender_username.toLowerCase();
            liveActivityMapRef.current.delete(other);
          }
          const nextRels = friendRelationsRef.current.filter((r) => r.id !== deletedId);
          friendRelationsRef.current = nextRels;
          setFriendRelations(nextRels);
          setFriends((prevDb) => buildMergedFriendActivity(nextRels, prevDb));
        }
        scheduleRefresh();
      } else {
        scheduleRefresh();
      }
    };

    const channel = sb
      .channel(`luma-friends-${me}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'luma_friends', filter: `receiver_username=eq.${me}` },
        applyRelationPayload
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'luma_friends', filter: `sender_username=eq.${me}` },
        applyRelationPayload
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'luma_friend_activity' },
        scheduleRefresh
      )
      .subscribe();

    return () => {
      if (timer) window.clearTimeout(timer);
      void sb.removeChannel(channel);
    };
  }, [session?.username, refreshFriends, buildMergedFriendActivity]);

  // Live zero-lag Friend Listening Activity via Supabase Realtime Presence + Broadcast channel
  useEffect(() => {
    if (!session?.username || !isSupabaseConfigured) {
      liveActivityChannelRef.current = null;
      return;
    }
    const sb = getSupabase();
    if (!sb) return;
    const me = session.username.trim().toLowerCase();

    const applyLivePayload = (raw: unknown) => {
      if (!raw || typeof raw !== 'object') return;
      const p = raw as Partial<LiveActivityPayload>;
      const uname = String(p.username || '').trim().toLowerCase();
      if (!uname || uname === me) return;
      const liveAvatar =
        typeof p.avatar_url === 'string' && isSafeAvatarUrl(p.avatar_url) ? p.avatar_url : undefined;
      const liveAccent =
        typeof p.accent_color === 'string' && /^#[0-9a-fA-F]{6}$/.test(p.accent_color)
          ? p.accent_color
          : undefined;
      if (liveAvatar || liveAccent) {
        setFriendAppearances((prev) => ({
          ...prev,
          [uname]: {
            ...prev[uname],
            ...(liveAvatar ? { avatarUrl: liveAvatar } : {}),
            ...(liveAccent ? { accentColor: liveAccent } : {}),
            ...(p.display_name ? { displayName: String(p.display_name) } : {}),
          },
        }));
      }
      if (p.is_private || !p.title) {
        liveActivityMapRef.current.delete(uname);
      } else {
        const ts = Date.parse(String(p.updated_at || '')) || Date.now();
        const prev = liveActivityMapRef.current.get(uname);
        if (!prev || ts >= prev.updatedAt) {
          liveActivityMapRef.current.set(uname, {
            id: uname,
            name: String(p.display_name || uname),
            avatarUrl: liveAvatar || prev?.avatarUrl,
            accentColor: liveAccent || prev?.accentColor,
            trackId: p.track_id ? String(p.track_id) : undefined,
            trackTitle: String(p.title),
            artist: String(p.artist || ''),
            artwork: p.cover_url ? String(p.cover_url) : undefined,
            isPlaying: Boolean(p.is_playing),
            updatedAt: ts,
          });
        }
      }
      setFriends((prevDb) => buildMergedFriendActivity(friendRelationsRef.current, prevDb));
    };

    const channel = sb.channel('luma-live-activity', {
      config: { broadcast: { self: false }, presence: { key: me } },
    });

    channel
      .on('broadcast', { event: 'activity' }, ({ payload }) => {
        applyLivePayload(payload);
      })
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState() as Record<string, Array<Record<string, unknown>>>;
        for (const entries of Object.values(state)) {
          if (!Array.isArray(entries) || entries.length === 0) continue;
          applyLivePayload(entries[entries.length - 1]);
        }
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED' && currentActivityPayloadRef.current) {
          void channel.track(currentActivityPayloadRef.current);
        }
      });

    liveActivityChannelRef.current = channel;
    return () => {
      liveActivityChannelRef.current = null;
      void sb.removeChannel(channel);
    };
  }, [session?.username, buildMergedFriendActivity]);

  const pendingRequestCount = useMemo(() => {
    if (!session?.username) return 0;
    const me = session.username.trim().toLowerCase();
    return friendRelations.filter(
      (r) => r.status === 'pending' && r.receiver_username.toLowerCase() === me
    ).length;
  }, [friendRelations, session?.username]);

  // Broadcast live listening state via Realtime Presence/Broadcast AND persist to luma_friend_activity
  // ONLY on track change, play/pause, resume, or Private Session toggle (never per second).
  useEffect(() => {
    if (!session?.username || !isSupabaseConfigured) {
      currentActivityPayloadRef.current = null;
      return;
    }
    const isPrivate = Boolean(settings.privateSession);
    const activeTrack = isPrivate ? null : currentTrack;
    const payload: LiveActivityPayload = {
      user_id: session.userId || session.username.toLowerCase(),
      username: session.username.trim().toLowerCase(),
      display_name: settings.displayName || session.displayName || session.username,
      avatar_url: userAvatarUrl || null,
      accent_color: userAccentColor,
      track_id: activeTrack?.id || null,
      title: activeTrack?.title || null,
      artist: activeTrack?.artist || null,
      cover_url: activeTrack?.artwork || null,
      is_playing: activeTrack ? Boolean(isPlaying) : false,
      is_private: isPrivate,
      updated_at: new Date().toISOString(),
    };
    currentActivityPayloadRef.current = payload;

    const liveCh = liveActivityChannelRef.current;
    if (liveCh) {
      void liveCh.send({ type: 'broadcast', event: 'activity', payload });
      void liveCh.track(payload);
    }

    const dbTimer = window.setTimeout(() => {
      void upsertFriendActivity({
        username: session.username,
        displayName: settings.displayName || session.displayName,
        track: activeTrack,
        isPlaying: activeTrack ? isPlaying : false,
        isPrivate,
      });
    }, 350);
    return () => window.clearTimeout(dbTimer);
  }, [
    session?.userId,
    session?.username,
    session?.displayName,
    settings.displayName,
    settings.privateSession,
    userAvatarUrl,
    userAccentColor,
    currentTrack?.id,
    currentTrack?.title,
    currentTrack?.artist,
    currentTrack?.artwork,
    isPlaying,
  ]);

  const handleUploadAvatar = useCallback(
    async (file: File) => {
      if (!session?.userId || !session?.username) return;
      setAvatarUploading(true);
      try {
        const res = await uploadUserAvatar(session.userId, session.username, file);
        setUserAvatarUrl(res.url);
        showToast('Profile photo updated.');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not update profile photo.');
      } finally {
        setAvatarUploading(false);
      }
    },
    [session?.userId, session?.username, showToast]
  );

  const handleChangeAccentColor = useCallback(
    (hex: string) => {
      setUserAccentColor(hex);
      void updateUserAppearanceInSupabase(session?.userId, session?.username, {
        accentColor: hex,
      });
    },
    [session?.userId, session?.username]
  );

  const joinJamRoom = useCallback(
    (code: string, asHost: boolean) => {
      setJamRoomCode(code);
      setJamIsHost(asHost);
      const selfMember: JamMember = {
        id: clientId,
        name: settingsRef.current.displayName || session?.username || 'Listener',
        avatarUrl: userAvatarUrl || undefined,
        accentColor: userAccentColor,
        isHost: asHost,
        joinedAt: Date.now(),
      };
      setJamMembers([selfMember]);

      const sb = getSupabase();
      if (!sb) {
        showToast(`Jam room ${code} created (connect Supabase for live sync).`);
        return;
      }
      if (jamChannelRef.current) void sb.removeChannel(jamChannelRef.current);

      if (asHost) {
        void upsertJamRoomState({
          roomCode: code,
          hostUsername: session?.username || settingsRef.current.displayName || 'host',
          currentTrack: currentTrackRef.current,
          queue: queueRef.current,
          isPlaying: isPlayingRef.current,
          playbackPosition: playbackClock.getTime(),
        });
      } else {
        void fetchJamRoomState(code).then((room) => {
          if (!room) return;
          isRemoteJamUpdateRef.current = true;
          try {
            if (room.queue?.length) setQueue(room.queue);
            const expectedPos = computeExpectedJamPosition(
              room.playback_position,
              room.updated_at,
              room.is_playing
            );
            if (room.current_track && room.current_track.id !== currentTrackRef.current?.id) {
              void startTrackInternal(room.current_track, expectedPos, true);
            } else if (room.current_track) {
              if (Math.abs(expectedPos - playbackClock.getTime()) > 2) {
                engineRef.current?.seek(expectedPos);
              }
              if (room.is_playing && !isPlayingRef.current) {
                void engineRef.current?.play();
                setIsPlaying(true);
              } else if (!room.is_playing && isPlayingRef.current) {
                engineRef.current?.pause();
                setIsPlaying(false);
              }
            }
          } finally {
            setTimeout(() => {
              isRemoteJamUpdateRef.current = false;
            }, 250);
          }
        });
      }

      const ch = sb.channel(`luma:jam:${code}`, {
        config: { broadcast: { self: false }, presence: { key: clientId } },
      });
      ch.on('presence', { event: 'sync' }, () => {
        const state = ch.presenceState() as Record<string, JamMember[]>;
        const list = Object.values(state).flat();
        setJamMembers(list.length > 0 ? list : [selfMember]);
      });
      ch.on('broadcast', { event: 'jam:sync' }, ({ payload }) => {
        const data = payload as JamSyncPayload;
        if (!data || data.senderId === clientId) return;
        isRemoteJamUpdateRef.current = true;
        try {
          if (data.queue?.length) setQueue(data.queue);
          const expectedPos = computeExpectedJamPosition(
            data.position || 0,
            new Date(data.updatedAt || Date.now()).toISOString(),
            data.isPlaying
          );
          if (data.track && data.track.id !== currentTrackRef.current?.id) {
            void startTrackInternal(data.track, expectedPos, true);
          } else if (data.track) {
            const diff = Math.abs(expectedPos - playbackClock.getTime());
            if (diff > 2) engineRef.current?.seek(expectedPos);
            if (data.isPlaying && !isPlayingRef.current) {
              void engineRef.current?.play();
              setIsPlaying(true);
            } else if (!data.isPlaying && isPlayingRef.current) {
              engineRef.current?.pause();
              setIsPlaying(false);
            }
          }
        } finally {
          setTimeout(() => {
            isRemoteJamUpdateRef.current = false;
          }, 250);
        }
      });
      ch.subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await ch.track(selfMember);
          showToast(asHost ? `Jam room ${code} live!` : `Joined Jam room ${code}`);
        }
      });
      jamChannelRef.current = ch;
    },
    [clientId, session?.username, showToast, startTrackInternal]
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const jamParam = params.get('jam');
    if (jamParam && /^\d{6}$/.test(jamParam)) {
      joinJamRoom(jamParam, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const leaveJamRoom = useCallback(() => {
    const sb = getSupabase();
    if (sb && jamChannelRef.current) void sb.removeChannel(jamChannelRef.current);
    jamChannelRef.current = null;
    setJamRoomCode(null);
    setJamIsHost(false);
    setJamMembers([]);
    showToast('Left Jam room.');
  }, [showToast]);

  // Actions (gated for logged-out guests with clean Play Gate modal)
  const fisherYatesShuffle = useCallback((items: Track[]): Track[] => {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }, []);

  const handlePlayQueue = useCallback(
    (tracks: Track[], startIdx = 0, options?: { shuffle?: boolean }) => {
      if (!requireAuth('Log in or sign up free to stream full tracks on Luma.')) return;
      if (tracks.length === 0) return;
      const baseTracks = [...tracks];
      originalQueueRef.current = baseTracks;

      const shouldShuffle = options?.shuffle !== undefined ? options.shuffle : isShuffleRef.current;
      if (options?.shuffle === true && !isShuffleRef.current) {
        setIsShuffle(true);
        isShuffleRef.current = true;
        try {
          localStorage.setItem('luma_shuffle_mode', '1');
        } catch {
          // ignore
        }
      }

      if (shouldShuffle && baseTracks.length > 1) {
        const pickedIdx =
          options?.shuffle === true
            ? Math.floor(Math.random() * baseTracks.length)
            : Math.max(0, Math.min(baseTracks.length - 1, startIdx));
        const firstTrack = baseTracks[pickedIdx];
        const rest = baseTracks.filter((_, idx) => idx !== pickedIdx);
        const shuffledQueue = [firstTrack, ...fisherYatesShuffle(rest)];
        setQueue(shuffledQueue);
        queueRef.current = shuffledQueue;
        setCurrentIndex(0);
        currentIndexRef.current = 0;
        void startTrackInternal(firstTrack, 0);
        return;
      }

      const safeIdx = Math.max(0, Math.min(baseTracks.length - 1, startIdx));
      setQueue(baseTracks);
      queueRef.current = baseTracks;
      setCurrentIndex(safeIdx);
      currentIndexRef.current = safeIdx;
      void startTrackInternal(baseTracks[safeIdx], 0);
    },
    [fisherYatesShuffle, requireAuth, startTrackInternal]
  );

  const handlePlaySingleTrack = useCallback(
    (track: Track) => {
      handlePlayQueue([track], 0, { shuffle: false });
    },
    [handlePlayQueue]
  );

  // Playing from Search Results starts a fresh Spotify-style Radio / Up Next mix instead of queuing raw search results
  const handlePlaySearchTrack = useCallback(
    (track: Track) => {
      if (!requireAuth('Log in or sign up free to stream full tracks on Luma.')) return;
      console.info('[Queue] Search click — seeding 15-track Radio mix (no search list dump):', `${track.title} - ${track.artist}`);
      const seedQueue = [track];
      originalQueueRef.current = seedQueue;
      setQueue(seedQueue);
      queueRef.current = seedQueue;
      setCurrentIndex(0);
      currentIndexRef.current = 0;
      autoplaySeededForIdRef.current = null;
      void startTrackInternal(track, 0);
      void appendSmartAutoplay(track, false);
    },
    [appendSmartAutoplay, requireAuth, startTrackInternal]
  );

  const handleShuffleQueue = useCallback(
    (tracks: Track[]) => {
      if (!requireAuth('Log in or sign up free to shuffle and play music.')) return;
      if (tracks.length === 0) return;
      handlePlayQueue(tracks, 0, { shuffle: true });
    },
    [handlePlayQueue, requireAuth]
  );

  // Toggle Shuffle WITHOUT restarting the currently playing track
  const handleToggleShuffle = useCallback(() => {
    const next = !isShuffleRef.current;
    setIsShuffle(next);
    isShuffleRef.current = next;
    try {
      localStorage.setItem('luma_shuffle_mode', next ? '1' : '0');
    } catch {
      // ignore
    }

    const activeQ = queueRef.current;
    const cur = currentTrackRef.current;
    if (activeQ.length <= 1 || !cur) {
      showToast(next ? 'Shuffle on.' : 'Shuffle off.');
      return;
    }

    if (next) {
      if (originalQueueRef.current.length === 0) {
        originalQueueRef.current = [...activeQ];
      }
      const remaining = activeQ.filter((t, i) => !(i === currentIndexRef.current && t.id === cur.id));
      const reordered = [cur, ...fisherYatesShuffle(remaining)];
      queueRef.current = reordered;
      setQueue(reordered);
      currentIndexRef.current = 0;
      setCurrentIndex(0);
      if (reordered[1]) {
        prefetchedNextIdRef.current = reordered[1].id;
        void preloadStandbyForTrack(reordered[1]);
      }
      showToast('Shuffle on.');
    } else {
      const orig = originalQueueRef.current;
      if (orig.length > 0) {
        const restoredIdx = orig.findIndex((t) => t.id === cur.id);
        if (restoredIdx >= 0) {
          queueRef.current = [...orig];
          setQueue([...orig]);
          currentIndexRef.current = restoredIdx;
          setCurrentIndex(restoredIdx);
          if (orig[restoredIdx + 1]) {
            prefetchedNextIdRef.current = orig[restoredIdx + 1].id;
            void preloadStandbyForTrack(orig[restoredIdx + 1]);
          }
        }
      }
      showToast('Shuffle off.');
    }
  }, [fisherYatesShuffle, preloadStandbyForTrack, showToast]);

  // Player Pill & Now Playing: strictly toggle Single-Track Loop ('one' <-> 'off')
  const handleToggleRepeatTrack = useCallback(() => {
    const cur = loopModeRef.current;
    const next: LoopMode = cur === 'one' ? 'off' : 'one';
    setLoopMode(next);
    loopModeRef.current = next;
    try {
      localStorage.setItem('luma_loop_mode', next);
    } catch {
      // ignore
    }
    showToast(
      next === 'one'
        ? 'Single-track loop ON.'
        : loopQueueRef.current
          ? 'Single-track loop off — Queue Loop active.'
          : 'Single-track loop off.'
    );
  }, [showToast]);

  // Queue Drawer: dedicated Loop Queue toggle (wraps back to first track instead of autoplay)
  const handleToggleLoopQueue = useCallback(() => {
    setLoopQueue((prev) => {
      const next = !prev;
      loopQueueRef.current = next;
      try {
        localStorage.setItem('luma_loop_queue', next ? '1' : '0');
      } catch {
        // ignore
      }
      showToast(next ? 'Queue Loop ON.' : 'Queue Loop off.');
      return next;
    });
  }, [showToast]);

  // Playlist / Mix Detail: toggle Playlist Loop ('playlist' <-> 'off')
  const handleTogglePlaylistLoop = useCallback(() => {
    const cur = loopModeRef.current;
    const next: LoopMode = cur === 'playlist' ? 'off' : 'playlist';
    setLoopMode(next);
    loopModeRef.current = next;
    try {
      localStorage.setItem('luma_loop_mode', next);
    } catch {
      // ignore
    }
    showToast(next === 'playlist' ? 'Looping playlist.' : 'Playlist loop off.');
  }, [showToast]);

  // Legacy MixDetail cycler (kept for mix detail view compatibility)
  const handleCycleLoop = useCallback(() => {
    const cur = loopModeRef.current;
    const next: LoopMode = cur === 'off' ? 'playlist' : cur === 'playlist' ? 'one' : 'off';
    setLoopMode(next);
    loopModeRef.current = next;
    try {
      localStorage.setItem('luma_loop_mode', next);
    } catch {
      // ignore
    }
    showToast(
      next === 'one'
        ? 'Single-track loop ON.'
        : next === 'playlist'
          ? 'Looping playlist.'
          : 'Loop off — Autoplay continues.'
    );
  }, [showToast]);

  const handleOpenSelfCard = useCallback(() => {
    if (!session) {
      openAuth('login');
      return;
    }
    setProfileCardTarget({
      type: 'self',
      username: session.username,
      displayName: settings.displayName || session.displayName || session.username,
    });
  }, [session, settings.displayName, openAuth]);

  const handleOpenFriendCard = useCallback(
    (username: string, displayName: string, relationId?: string) => {
      const lower = username.trim().toLowerCase();
      const matchedRel =
        relationId ||
        friendRelationsRef.current.find(
          (r) =>
            r.status === 'accepted' &&
            (r.sender_username.toLowerCase() === lower || r.receiver_username.toLowerCase() === lower)
        )?.id;
      setProfileCardTarget({
        type: 'friend',
        username: lower,
        displayName: displayName || username,
        relationId: matchedRel,
      });
    },
    []
  );

  const handleToggleMuteFriend = useCallback(
    (username: string) => {
      const clean = username.trim().toLowerCase();
      setMutedFriends((prev) => {
        const next = new Set(prev);
        if (next.has(clean)) {
          next.delete(clean);
          showToast(`Unmuted @${clean}.`);
        } else {
          next.add(clean);
          showToast(`Muted activity for @${clean}.`);
        }
        saveMutedFriends(session?.userId, next);
        return next;
      });
    },
    [session?.userId, showToast]
  );

  const handleRemoveFriendFromCard = useCallback(
    async (relationId: string, username: string) => {
      const ok = await removeFriendRelation(relationId);
      if (ok) {
        liveActivityMapRef.current.delete(username.toLowerCase());
        showToast(`Removed @${username} from friends.`);
        void refreshFriends();
      } else {
        showToast('Could not remove friend right now.');
      }
    },
    [refreshFriends, showToast]
  );

  const handlePlayActivityTrack = useCallback(
    async (item: { trackId?: string; trackTitle: string; artist: string; artwork?: string }) => {
      if (!requireAuth('Log in to play songs from friends.')) return;
      if (!item.trackTitle) return;
      setProfileCardResolving(true);
      try {
        // Reuse existing audio resolver: try exact search query via JioSaavn -> YouTube waterfall
        const q = `${item.trackTitle} ${item.artist || ''}`.trim();
        const res = await smartWaterfallSearch(q, undefined, undefined, { page: 1 });
        const best =
          (item.trackId ? res.tracks.find((t) => t.id === item.trackId) : undefined) ||
          res.tracks[0];
        if (best) {
          handlePlaySingleTrack(best);
          showToast(`Playing ${best.title}`);
        } else {
          // Construct lightweight unresolved track so main resolver takes over
          handlePlaySingleTrack({
            id: item.trackId || `friend_${Date.now()}`,
            title: item.trackTitle,
            artist: item.artist || 'Unknown Artist',
            album: 'Shared Activity',
            artwork: item.artwork || DEFAULT_ALBUM_ART,
            duration: 0,
            source: 'unresolved',
          });
          showToast(`Playing ${item.trackTitle}`);
        }
      } catch {
        showToast('Could not load that track right now.');
      } finally {
        setProfileCardResolving(false);
      }
    },
    [requireAuth, handlePlaySingleTrack, showToast]
  );

  const selfCardTaste = useMemo(() => {
    const topArtists = Object.entries(tasteProfile.artists || {})
      .sort((a, b) => b[1] - a[1])
      .map(([k]) => k)
      .filter((k) => isCleanProfileTag(k))
      .slice(0, 5);
    const mergedArtists =
      topArtists.length > 0
        ? topArtists
        : favoriteArtists.map((a) => a.name).filter((k) => isCleanProfileTag(k)).slice(0, 5);
    const topGenres = Object.entries(tasteProfile.genres || {})
      .sort((a, b) => b[1] - a[1])
      .map(([k]) => k)
      .filter((k) => isCleanProfileTag(k))
      .slice(0, 5);
    const langCounts = new Map<string, number>();
    for (const ev of playHistory.slice(0, 80)) {
      const lang = (ev.track?.language || '').trim().toLowerCase();
      if (lang && isCleanProfileTag(lang)) langCounts.set(lang, (langCounts.get(lang) || 0) + 1);
    }
    const topLanguages = Array.from(langCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([k]) => k)
      .slice(0, 4);
    return {
      topArtists: mergedArtists,
      topGenres,
      topLanguages,
    };
  }, [tasteProfile, favoriteArtists, playHistory]);

  const selfTopSongs = useMemo<Track[]>(() => {
    const counts = new Map<string, { track: Track; count: number }>();
    for (const ev of playHistory) {
      if (!ev.track?.id) continue;
      const key = ev.track.id;
      const prev = counts.get(key);
      if (prev) prev.count += 1;
      else counts.set(key, { track: ev.track, count: 1 });
    }
    const ranked = Array.from(counts.values())
      .sort((a, b) => b.count - a.count)
      .map((entry) => entry.track);
    if (ranked.length >= 5) return ranked.slice(0, 5);
    const seen = new Set(ranked.map((t) => t.id));
    for (const tr of likedTracks) {
      if (!tr?.id || seen.has(tr.id)) continue;
      seen.add(tr.id);
      ranked.push(tr);
      if (ranked.length >= 5) break;
    }
    return ranked;
  }, [playHistory, likedTracks]);

  const handleToggleLike = useCallback(
    (track: Track) => {
      if (!requireAuth('Log in or sign up free to save your liked songs.')) return;
      const uid = sessionRef.current?.userId;
      const exists = likedTracksRef.current.some((t) => t.id === track.id);
      if (exists) {
        setLikedTracks((prev) => prev.filter((t) => t.id !== track.id));
        if (uid) void deleteUserLikedSongFromCloud(uid, track.id);
        showToast('Removed from Liked Songs.');
      } else {
        const likedEntry: Track = { ...track, addedAt: Date.now() };
        setLikedTracks((prev) => (prev.some((t) => t.id === track.id) ? prev : [likedEntry, ...prev]));
        setTasteProfile((tp) => recordTasteSignal(tp, track, 5));
        persistUserTrackSignal(track, 'like', 5);
        if (uid) void upsertUserLikedSongToCloud(uid, likedEntry);
        showToast('Saved to Liked Songs.');
      }
    },
    [persistUserTrackSignal, requireAuth, showToast]
  );

  const handleAddToQueue = useCallback(
    (track: Track) => {
      if (!requireAuth('Log in or sign up free to queue songs.')) return;
      setQueue((prev) => {
        const next = [...prev, track];
        broadcastJamState({ queue: next });
        return next;
      });
      showToast(`Added "${track.title}" to queue.`);
    },
    [broadcastJamState, requireAuth, showToast]
  );

  const handleAddTrackToJamQueue = useCallback(
    (track: Track) => {
      if (!requireAuth('Log in to add songs to a Jam room.')) return;
      const tagged: Track = {
        ...track,
        addedBy: session?.username || settingsRef.current.displayName || 'Listener',
      };
      setQueue((prev) => {
        const next = [...prev, tagged];
        broadcastJamState({ queue: next });
        return next;
      });
      showToast(`Added "${track.title}" to Jam queue.`);
    },
    [broadcastJamState, requireAuth, session?.username, showToast]
  );

  const handleStartRadio = useCallback(
    async (track: Track) => {
      if (!requireAuth('Log in or sign up free to start instant radio mixes.')) return;
      const cached = preBuiltRadioRef.current.get(track.id);
      if (cached && cached.length > 0) {
        const cleanedCached = [
          track,
          ...cleanOfficialQueue(cached, {
            excludeIds: new Set([track.id]),
            excludeTitles: new Set([normalizeQueueTitle(track.title || '')].filter(Boolean)),
            seedArtistsWindow: [getPrimaryArtistKey(track.artist)],
            maxPerArtistInWindow: 2,
            windowSize: 10,
          }),
        ];
        if (cleanedCached.length >= 5) {
          handlePlayQueue(cleanedCached, 0);
          return;
        }
      }
      showToast(`Building radio from ${track.title}...`);
      const { discoveryQuery, adjacentQuery, siblingQuery, seedArtist } =
        buildSmartAutoplayQueries(track, tasteRef.current, [], avoidedGenresRef.current);
      const [suggRes, artistRes, discRes, adjRes] = await Promise.allSettled([
        track.id?.startsWith('saavn_')
          ? fetchSaavnSongSuggestions(track.id, 20)
          : Promise.resolve([] as Track[]),
        seedArtist ? fetchTracksByArtistStrict(seedArtist, 10) : Promise.resolve([] as Track[]),
        fetchRecommendationsForSeed(discoveryQuery, 18, { officialOnly: true }),
        fetchRecommendationsForSeed(adjacentQuery, 14, { officialOnly: true }),
      ]);
      const baseExcludeIds = new Set([track.id]);
      const baseExcludeTitles = new Set([normalizeQueueTitle(track.title || '')].filter(Boolean));
      const baseExcludeSigs = new Set([
        `${normalizeQueueTitle(track.title || '')}|${getPrimaryArtistKey(track.artist)}`,
      ]);
      let blended = blendSmartAutoplayTracks(
        [
          ...(suggRes.status === 'fulfilled' ? suggRes.value : []),
          ...(artistRes.status === 'fulfilled' ? artistRes.value : []),
        ],
        discRes.status === 'fulfilled' ? discRes.value : [],
        adjRes.status === 'fulfilled' ? adjRes.value : [],
        track,
        tasteRef.current,
        {
          excludeIds: baseExcludeIds,
          excludeSigs: baseExcludeSigs,
          excludeTitles: baseExcludeTitles,
          skippedIds: sessionSkippedIdsRef.current,
          playedIds: sessionPlayedIdsRef.current,
          limit: 18,
          avoidedGenres: avoidedGenresRef.current,
          playHistory: playHistoryRef.current,
        }
      );
      if (blended.length < 5 && siblingQuery) {
        const siblingRaw = await fetchRecommendationsForSeed(siblingQuery, 20, {
          officialOnly: true,
        });
        const extra = blendSmartAutoplayTracks([], siblingRaw, [], track, tasteRef.current, {
          excludeIds: new Set([...baseExcludeIds, ...blended.map((t) => t.id)]),
          excludeTitles: new Set([
            ...baseExcludeTitles,
            ...blended.map((t) => normalizeQueueTitle(t.title || '')).filter(Boolean),
          ]),
          excludeSigs: new Set([
            ...baseExcludeSigs,
            ...blended.map(
              (t) => `${normalizeQueueTitle(t.title || '')}|${getPrimaryArtistKey(t.artist)}`
            ),
          ]),
          skippedIds: sessionSkippedIdsRef.current,
          playedIds: sessionPlayedIdsRef.current,
          limit: 18 - blended.length,
          avoidedGenres: avoidedGenresRef.current,
          playHistory: playHistoryRef.current,
        });
        blended = [...blended, ...extra];
      }
      const cleanTail = cleanOfficialQueue(blended, {
        excludeIds: baseExcludeIds,
        excludeTitles: baseExcludeTitles,
        seedArtistsWindow: [getPrimaryArtistKey(track.artist)],
        maxPerArtistInWindow: 2,
        windowSize: 10,
      });
      if (cleanTail.length === 0) {
        showToast('Could not generate radio tracks right now.');
        return;
      }
      const radioQueue = [track, ...cleanTail.slice(0, 18)];
      preBuiltRadioRef.current.set(track.id, radioQueue);
      handlePlayQueue(radioQueue, 0);
      showToast(`Playing ${radioQueue.length}-track smart radio.`);
    },
    [handlePlayQueue, requireAuth, showToast]
  );

  const handleSaveOffline = useCallback(
    async (track: Track) => {
      if (!requireAuth('Log in or sign up free to save songs for offline playback.')) return;
      if (offlineIds.has(track.id)) {
        showToast('Already saved for offline playback.');
        return;
      }
      const dlQuality = settings.downloadQuality || '160kbps';
      showToast(`Saving "${track.title}" offline (${dlQuality})...`);
      try {
        const result = await downloadTrackWithCascade(track, dlQuality);
        if (result.queuedForRetry) {
          showToast(`Offline mirrors busy — queued "${track.title}" for automatic retry.`);
          return;
        }
        void upsertUserOfflineTrackMeta(session?.userId, track, dlQuality);
        await refreshOfflineList();
        // Save Offline counts as explicit +5 taste signal
        setTasteProfile((tp) => recordTasteSignal(tp, track, 5));
        const stageLabel =
          result.stage === 'direct-jiosaavn'
            ? dlQuality
            : result.stage === 'rematch-jiosaavn'
              ? `JioSaavn ${dlQuality}`
              : result.stage === 'cobalt'
                ? 'Audio'
                : 'Adaptive';
        showToast(`Saved "${track.title}" offline (${stageLabel}).`);
      } catch (err) {
        if (isQuotaExceededError(err)) {
          showToast('Device storage is full. Clear offline cache in Settings to save more.');
        } else {
          showToast(err instanceof Error ? err.message : 'Offline download failed.');
        }
      }
    },
    [offlineIds, refreshOfflineList, requireAuth, session?.userId, settings.downloadQuality, showToast]
  );

  // Silent background retry worker for pending_downloads queue
  useEffect(() => {
    const processPending = async () => {
      if (!navigator.onLine || !session?.userId) return;
      const due = getPendingDownloads().filter((p) => p.nextRetryAt <= Date.now());
      for (const item of due.slice(0, 2)) {
        try {
          const res = await downloadTrackWithCascade(item.track, item.quality);
          if (!res.queuedForRetry) {
            removePendingDownload(item.track.id);
            void upsertUserOfflineTrackMeta(session.userId, item.track, item.quality);
            await refreshOfflineList();
          }
        } catch {
          // retry backoff already persisted by enqueuePendingDownload
        }
      }
    };
    const timer = window.setInterval(() => {
      void processPending();
    }, 30_000);
    const onOnline = () => {
      void processPending();
    };
    window.addEventListener('online', onOnline);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', onOnline);
    };
  }, [refreshOfflineList, session?.userId]);

  const handleDeleteOffline = useCallback(
    async (trackId: string) => {
      if (!requireAuth('Log in or sign up free to manage offline downloads.')) return;
      await deleteOfflineTrack(trackId);
      void deleteUserOfflineTrackMeta(session?.userId, trackId);
      await refreshOfflineList();
      showToast('Removed from offline storage.');
    },
    [refreshOfflineList, requireAuth, session?.userId, showToast]
  );

  const handleImportLocalFile = useCallback(
    async (file: File) => {
      if (!requireAuth('Log in or sign up free to import local tracks.')) return;
      try {
        const title = file.name.replace(/\.[^/.]+$/, '').trim() || 'Local Track';
        const track: Track = {
          id: `local_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          title,
          artist: 'Local File',
          album: 'Offline Library',
          artwork: DEFAULT_ALBUM_ART,
          duration: 0,
          source: 'local',
          isOffline: true,
        };
        await saveOfflineTrack(track, file, undefined, { pinned: true });
        void upsertUserOfflineTrackMeta(session?.userId, track, 'local');
        await refreshOfflineList();
        showToast(`Imported "${title}" to Offline Library.`);
      } catch {
        showToast('Could not import audio file.');
      }
    },
    [refreshOfflineList, requireAuth, showToast]
  );

  const handleNavigate = useCallback(
    (view: ViewId) => {
      if (!session && !GUEST_ALLOWED_VIEWS.has(view)) {
        setMobileMenuOpen(false);
        const labels: Partial<Record<ViewId, string>> = {
          library: 'Log in or sign up to access your Library and Liked Songs.',
          friends: 'Log in or sign up to add friends and see what they are playing.',
          stats: 'Log in or sign up to view your Wrapped / Stats.',
          playlists: 'Log in or sign up to view and create Playlists.',
          settings: 'Log in or sign up to access Settings.',
        };
        requireAuth(labels[view] || 'Log in or sign up to continue.');
        return;
      }
      setPrevView((curr) => (curr === view ? curr : effectiveView));
      setActiveView(view);
      setMobileMenuOpen(false);
      const routeMap: Partial<Record<ViewId, string>> = {
        home: '/',
        discover: '/discover',
        search: '/search',
        library: '/library',
        friends: '/friends',
        stats: '/stats',
        settings: '/settings',
        playlists: '/library',
      };
      const targetPath = routeMap[view];
      if (targetPath && location.pathname !== targetPath) {
        navigate(targetPath);
      }
    },
    [effectiveView, GUEST_ALLOWED_VIEWS, location.pathname, navigate, requireAuth, session]
  );

  const handleOpenArtist = useCallback(
    async (artistName: string, artistId?: string) => {
      if (!requireAuth('Log in or sign up to view artist pages and play tracks.')) return;
      setPrevView(effectiveView);
      setActiveView('artist');
      const routeKey = artistId && !/^(yt_|popular_|seed_)/.test(artistId) ? artistId : artistName;
      hydratedArtistRouteRef.current = routeKey;
      const targetPath = `/artist/${encodeURIComponent(routeKey)}`;
      if (location.pathname !== targetPath) {
        navigate(targetPath);
      }
      setArtistLoading(true);
      const lookupId =
        artistId && !/^(yt_|popular_|seed_)/.test(artistId) ? artistId : artistName;
      const data = await fetchArtistPage(lookupId, artistName);
      setArtistDetail(data);
      setArtistLoading(false);
    },
    [effectiveView, location.pathname, navigate, requireAuth]
  );

  const handleOpenAlbum = useCallback(
    async (album: AlbumSummary) => {
      setPrevView(effectiveView);
      setActiveView('album');
      setAlbumDetail(album);
      if (album.tracks && album.tracks.length > 0) {
        setAlbumTracks(album.tracks);
        setAlbumLoading(false);
        return;
      }
      setAlbumLoading(true);
      const data = await fetchAlbumTracks(album.id);
      if (data) {
        setAlbumDetail(data.album);
        setAlbumTracks(data.tracks);
      } else {
        setAlbumTracks([]);
      }
      setAlbumLoading(false);
    },
    [effectiveView]
  );

  const handleOpenSearchPlaylist = useCallback(
    async (pl: PlaylistSummary) => {
      setPrevView(effectiveView);
      setActiveView('album');
      setAlbumDetail({
        id: pl.id,
        title: pl.title,
        artist: pl.subtitle || 'Playlist',
        artwork: pl.artwork,
        trackCount: pl.trackCount,
      });
      setAlbumLoading(true);
      const data = await fetchPlaylistTracksSaavn(pl.id);
      if (data.tracks.length > 0) {
        setAlbumDetail({
          id: pl.id,
          title: data.playlist?.title || pl.title,
          artist: data.playlist?.subtitle || pl.subtitle || 'Playlist',
          artwork: data.playlist?.artwork || pl.artwork,
          trackCount: data.tracks.length,
        });
        setAlbumTracks(data.tracks);
      } else {
        setAlbumTracks([]);
        showToast('Could not load playlist tracks.');
      }
      setAlbumLoading(false);
    },
    [effectiveView, showToast]
  );

  const handleOpenMix = useCallback(
    (mix: MixDetail) => {
      setPrevView(effectiveView);
      setMixDetail(mix);
      setMixLoading(false);
      setActiveView('mix');
    },
    [effectiveView]
  );

  const handleOpenDiscoverDailyMixArtist = useCallback(
    async (artist: ArtistSummary, index: number) => {
      setPrevView(effectiveView);
      setMixDetail({
        id: `discover_daily_mix_${artist.id}_${index}`,
        title: `Daily Mix ${index + 1}`,
        subtitle: `${artist.name} & similar sounds`,
        badge: 'Daily Mix',
        artwork: artist.artwork,
        tracks: [],
        source: 'daily_mix',
      });
      setMixLoading(true);
      setActiveView('mix');
      try {
        const tracks = await fetchTracksByArtistStrict(artist.name, 16);
        setMixDetail((prev) =>
          prev && prev.id === `discover_daily_mix_${artist.id}_${index}`
            ? {
                ...prev,
                artwork: tracks[0]?.artwork || artist.artwork,
                tracks,
              }
            : prev
        );
      } finally {
        setMixLoading(false);
      }
    },
    [effectiveView]
  );

  const userNicheProfile = useMemo(() => {
    if (!session) return null;
    return getUserNicheProfile(
      tasteProfile,
      playHistory,
      likedTracks,
      searchHistory,
      favoriteArtists
    );
  }, [session, tasteProfile, playHistory, likedTracks, searchHistory, favoriteArtists]);

  const loadPopularAlbums = useCallback(
    async (force = false, seedOverride?: string) => {
      if (!navigator.onLine) return;
      const activeSeed = seedOverride || refreshSeedRef.current;
      popularAlbumsLoadKeyRef.current = `${session?.userId || 'guest'}::${userNicheProfile?.signature || 'guest'}::${activeSeed}`;
      setPopularAlbumsLoading(true);
      try {
        const albs = await fetchPopularAlbumsAndSingles({
          force,
          userId: session?.userId,
          refreshSeed: activeSeed,
          favoriteArtists,
          topLanguages: userNicheProfile?.topLanguages,
          topSubGenres: userNicheProfile?.topSubGenres,
          siblingSubGenres: userNicheProfile?.siblingSubGenres,
        });
        setPopularAlbums(albs);
        if (force) {
          showToast(albs.length > 0 ? 'Popular Albums and Singles updated.' : 'Could not refresh albums right now.');
        }
      } finally {
        setPopularAlbumsLoading(false);
      }
    },
    [session?.userId, favoriteArtists, userNicheProfile, showToast]
  );

  useEffect(() => {
    if (!isOnline) return;
    const key = `${session?.userId || 'guest'}::${userNicheProfile?.signature || 'guest'}::${refreshSeed}`;
    if (popularAlbumsLoadKeyRef.current === key) return;
    popularAlbumsLoadKeyRef.current = key;

    // Serve cached albums immediately with zero spinner
    const cached = loadCachedPopularAlbums(session?.userId);
    if (cached.length > 0) {
      setPopularAlbums((prev) => (prev.length > 0 ? prev : cached));
      return;
    }

    // Defer uncached below-the-fold Popular Albums until main thread is idle
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      const idleId = win.requestIdleCallback(() => void loadPopularAlbums(false, refreshSeed), { timeout: 2200 });
      return () => win.cancelIdleCallback?.(idleId);
    }
    const timer = window.setTimeout(() => void loadPopularAlbums(false, refreshSeed), 1400);
    return () => clearTimeout(timer);
  }, [isOnline, session?.userId, userNicheProfile?.signature, refreshSeed, loadPopularAlbums]);

  const moodPlaylists = useMemo<MixDetail[]>(() => {
    if (!session || !userNicheProfile) return [];
    if (refreshedMoodsOverride && refreshedMoodsOverride.length > 0) {
      return refreshedMoodsOverride;
    }
    // Intersects each pure mood with the user's unique niche profile (cached per userId, rotated by refreshSeed)
    return buildPersonalizedMoodPlaylists(
      tasteProfile,
      playHistory,
      likedTracks,
      searchHistory,
      session.userId,
      favoriteArtists,
      userNicheProfile,
      refreshSeed
    );
  }, [session, userNicheProfile, refreshedMoodsOverride, tasteProfile, playHistory, likedTracks, searchHistory, favoriteArtists, refreshSeed]);

  // Only hydrate missing or >1h-expired Mood Playlists on idle (never overwrite locked mixes or block initial load)
  useEffect(() => {
    if (!session || !userNicheProfile || !isOnline) return;
    if (moodSwrRanForSessionRef.current === session.userId) return;
    moodSwrRanForSessionRef.current = session.userId;

    const run = () => {
      void refreshAllMoodPlaylists({
        userId: session.userId,
        taste: tasteRef.current,
        history: playHistory,
        likedTracks,
        searchHistory,
        onboardingArtists: favoriteArtists,
        niche: userNicheProfile,
        refreshSeed: refreshSeedRef.current,
        forceRefresh: false,
        onProgress: (updated) => {
          setRefreshedMoodsOverride(updated);
        },
      });
    };

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      const idleId = win.requestIdleCallback(run, { timeout: 3000 });
      return () => win.cancelIdleCallback?.(idleId);
    }
    const timer = window.setTimeout(run, 1800);
    return () => clearTimeout(timer);
  }, [session, userNicheProfile, isOnline, playHistory, likedTracks, searchHistory, favoriteArtists]);

  // Unified Refresh: generates a brand-new refreshSeed, bypasses caches completely,
  // and regenerates ALL For You playlists (Daylist, Daily Mixes, Daily Picks) + Mood Playlists + Popular Albums.
  const handleRefreshAllAutoPlaylists = useCallback(() => {
    if (!requireAuth('Log in or sign up to refresh personalized playlists.')) return;
    const nextSeed = generateRefreshSeed();
    refreshSeedRef.current = nextSeed;
    setRefreshSeed(nextSeed);
    setRefreshedMoodsOverride(null);
    void generateDaylist(true, favoriteArtists, nextSeed);
    void loadPopularAlbums(true, nextSeed);
    if (session?.userId && userNicheProfile && navigator.onLine) {
      void refreshAllMoodPlaylists({
        userId: session.userId,
        taste: tasteRef.current,
        history: playHistory,
        likedTracks,
        searchHistory,
        onboardingArtists: favoriteArtists,
        niche: userNicheProfile,
        refreshSeed: nextSeed,
        onProgress: (updated) => {
          setRefreshedMoodsOverride(updated);
        },
      });
    }
    showToast('Refreshing your For You & Mood playlists...');
  }, [requireAuth, generateDaylist, loadPopularAlbums, favoriteArtists, session?.userId, userNicheProfile, playHistory, likedTracks, searchHistory, showToast]);

  const handleOpenMoodPlaylist = useCallback(
    async (mood: MixDetail) => {
      setPrevView(effectiveView);
      setMixDetail(mood);
      setActiveView('mix');
      if (mood.tracks.length >= MIN_AUTO_PLAYLIST_TRACKS) {
        setMixLoading(false);
        return;
      }
      setMixLoading(mood.tracks.length === 0);
      try {
        const hydrated = await hydrateMoodPlaylistTracks(
          mood.id,
          mood.tracks,
          tasteRef.current,
          playHistory,
          likedTracks,
          {
            userId: session?.userId,
            searchHistory,
            onboardingArtists: favoriteArtists,
            niche: userNicheProfile || undefined,
            refreshSeed: refreshSeedRef.current,
          }
        );
        const stampedAt = Date.now();
        setMixDetail((prev) =>
          prev && prev.id === mood.id
            ? {
                ...prev,
                artwork: prev.artwork || hydrated[0]?.artwork || '',
                tracks: hydrated,
                generatedAt: prev.generatedAt || stampedAt,
              }
            : prev
        );
      } finally {
        setMixLoading(false);
      }
    },
    [effectiveView, playHistory, likedTracks, searchHistory, favoriteArtists, session?.userId, userNicheProfile]
  );

  // Manual Refresh inside MixDetailView: bypasses 1-hour lock, rotates refreshSeed, resets generatedAt
  const handleRefreshMix = useCallback(
    async (mix: MixDetail) => {
      if (!requireAuth('Log in or sign up to refresh personalized playlists.')) return;
      if (!navigator.onLine) {
        showToast('Connect to the internet to refresh this mix.');
        return;
      }
      const nextSeed = generateRefreshSeed();
      refreshSeedRef.current = nextSeed;
      setRefreshSeed(nextSeed);
      setMixRefreshing(true);
      try {
        if (mix.source === 'daylist') {
          const freshDaylist = await generateDaylist(true, favoriteArtists, nextSeed);
          if (freshDaylist && freshDaylist.tracks.length > 0) {
            setMixDetail((prev) =>
              prev && prev.id === mix.id
                ? {
                    ...prev,
                    title: freshDaylist.title,
                    subtitle: freshDaylist.subtitle,
                    artwork: freshDaylist.tracks[0]?.artwork || prev.artwork,
                    tracks: freshDaylist.tracks,
                    generatedAt: freshDaylist.generatedAt,
                  }
                : prev
            );
            showToast('Daylist refreshed with fresh tracks.');
          }
          return;
        }
        if (mix.source === 'mood') {
          const hydrated = await hydrateMoodPlaylistTracks(
            mix.id,
            [],
            tasteRef.current,
            playHistory,
            likedTracks,
            {
              userId: session?.userId,
              searchHistory,
              onboardingArtists: favoriteArtists,
              niche: userNicheProfile || undefined,
              refreshSeed: nextSeed,
              forceRefresh: true,
            }
          );
          if (hydrated.length > 0) {
            const stampedAt = Date.now();
            setMixDetail((prev) =>
              prev && prev.id === mix.id
                ? {
                    ...prev,
                    artwork: hydrated[0]?.artwork || prev.artwork,
                    tracks: hydrated,
                    generatedAt: stampedAt,
                  }
                : prev
            );
            if (session?.userId && userNicheProfile) {
              setRefreshedMoodsOverride(
                buildPersonalizedMoodPlaylists(
                  tasteRef.current,
                  playHistory,
                  likedTracks,
                  searchHistory,
                  session.userId,
                  favoriteArtists,
                  userNicheProfile,
                  nextSeed
                )
              );
            }
            showToast(`Refreshed ${mix.title}.`);
          }
          return;
        }
        if (mix.source === 'daily_mix' || mix.source === 'discover') {
          const freshFeed = await hydrateArtistSeededFeed(favoriteArtists, true, nextSeed);
          const matchedShelf = freshFeed?.dailyMixes.find(
            (s) => s.id === mix.id || s.title === mix.title
          );
          const freshTracks = matchedShelf?.tracks || freshFeed?.tracks || [];
          if (freshTracks.length > 0) {
            const stampedAt = freshFeed?.updatedAt || Date.now();
            setMixDetail((prev) =>
              prev && prev.id === mix.id
                ? {
                    ...prev,
                    artwork: freshTracks[0]?.artwork || prev.artwork,
                    tracks: freshTracks,
                    generatedAt: stampedAt,
                  }
                : prev
            );
            showToast(`Refreshed ${mix.title}.`);
          }
        }
      } finally {
        setMixRefreshing(false);
      }
    },
    [
      requireAuth,
      showToast,
      generateDaylist,
      favoriteArtists,
      playHistory,
      likedTracks,
      searchHistory,
      session?.userId,
      userNicheProfile,
      hydrateArtistSeededFeed,
    ]
  );

  const handleQuickPlayMoodPlaylist = useCallback(
    async (mood: MixDetail) => {
      if (mood.tracks.length >= 5) {
        handlePlayQueue(mood.tracks, 0);
        return;
      }
      showToast(`Loading ${mood.title}...`);
      const hydrated = await hydrateMoodPlaylistTracks(
        mood.id,
        mood.tracks,
        tasteRef.current,
        playHistory,
        likedTracks,
        {
          userId: session?.userId,
          searchHistory,
          onboardingArtists: favoriteArtists,
          niche: userNicheProfile || undefined,
          refreshSeed: refreshSeedRef.current,
        }
      );
      if (hydrated.length > 0) {
        handlePlayQueue(hydrated, 0);
      } else {
        showToast(`Could not load ${mood.title} right now.`);
      }
    },
    [handlePlayQueue, playHistory, likedTracks, searchHistory, favoriteArtists, session?.userId, userNicheProfile, showToast]
  );


  const handleAddSearchHistory = useCallback((item: Omit<SearchHistoryItem, 'id' | 'timestamp'>) => {
    const labelKey = (item.label || item.query || '').trim().toLowerCase();
    if (!labelKey) return;
    setSearchHistory((prev) => {
      const next = [
        { ...item, id: `sh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, timestamp: Date.now() },
        ...prev.filter((p) => (p.label || p.query || '').trim().toLowerCase() !== labelKey),
      ].slice(0, 20);
      saveSearchHistory(next);
      return next;
    });
    // Search click taste signal (+2)
    if (item.track) {
      setTasteProfile((tp) => recordTasteSignal(tp, item.track!, 2));
    } else if (item.artist) {
      setTasteProfile((tp) =>
        recordTasteSignal(tp, { artist: item.artist!.name, genre: item.artist!.genre }, 2)
      );
    }
  }, []);

  // Unified cross-platform Back navigation (Web History API, Capacitor Android, Tauri Desktop)
  useBackNavigation({
    activeView,
    setActiveView,
    overlays: [
      { isOpen: Boolean(profileCardTarget), close: () => setProfileCardTarget(null) },
      { isOpen: Boolean(playlistTargetTrack), close: () => setPlaylistTargetTrack(null) },
      { isOpen: storyCardOpen, close: () => setStoryCardOpen(false) },
      { isOpen: authModalOpen, close: () => setAuthModalOpen(false) },
      { isOpen: loginPromptOpen, close: () => setLoginPromptOpen(false) },
      { isOpen: editArtistsOpen, close: () => setEditArtistsOpen(false) },
      { isOpen: jamOpen, close: () => setJamOpen(false) },
      { isOpen: queueOpen, close: () => setQueueOpen(false) },
      { isOpen: mobileMenuOpen, close: () => setMobileMenuOpen(false) },
      { isOpen: nowPlayingOpen, close: () => setNowPlayingOpen(false) },
      {
        isOpen:
          activeView === 'playlists' &&
          (Boolean(selectedPlaylistId) || Boolean(viewingExternalPlaylist)),
        close: () => {
          setSelectedPlaylistId(null);
          setViewingExternalPlaylist(null);
          if (playlistReturnView !== 'playlists') {
            setActiveView(playlistReturnView);
            setPlaylistReturnView('playlists');
          }
        },
      },
    ],
    onExitPrompt: () => showToast('Press back again to exit'),
    disableWebViewHistory: true,
  });

  // Keep latest refresh callbacks in a ref so the app_config Realtime listener never resubscribes
  useEffect(() => {
    globalRefreshActionsRef.current = {
      generateDaylist,
      loadDiscover,
      loadTrendingCharts,
      loadFeaturedCharts,
      loadPopularAlbums,
    };
  }, [generateDaylist, loadDiscover, loadTrendingCharts, loadFeaturedCharts, loadPopularAlbums]);

  // Live global app_config subscription (Maintenance Mode, Broadcast Banner, Cache Flush, Blocklist)
  useEffect(() => {
    const sb = getSupabase();
    if (!isSupabaseConfigured || !sb) return;

    const GLOBAL_CACHE_VERSION_KEY = 'luma_global_cache_version';

    const flushLocalAutoCaches = () => {
      try {
        const keysToDrop: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (!k) continue;
          if (
            k.includes('mood_playlists') ||
            k.includes('daylist') ||
            k.includes('daily_mix') ||
            k.includes('popular_albums') ||
            k.includes('featured_charts') ||
            k.includes('recently_shown_tracks')
          ) {
            keysToDrop.push(k);
          }
        }
        keysToDrop.forEach((k) => localStorage.removeItem(k));
      } catch {
        // ignore storage errors
      }
      const actions = globalRefreshActionsRef.current;
      const freshSeed = generateRefreshSeed();
      void actions.generateDaylist?.(true, undefined, freshSeed);
      void actions.loadDiscover?.(true);
      void actions.loadTrendingCharts?.(true);
      void actions.loadFeaturedCharts?.(true);
      void actions.loadPopularAlbums?.(true, freshSeed);
    };

    const applyRemoteAppConfig = (data: Record<string, unknown> | null | undefined) => {
      if (!data) return;

      const rawBlocked = Array.isArray(data.blocked_ids)
        ? data.blocked_ids
        : Array.isArray(data.blocklist)
          ? data.blocklist
          : [];
      const cleanBlocked = Array.from(
        new Set(rawBlocked.map((x: unknown) => String(x || '').trim().toLowerCase()).filter(Boolean))
      );
      setAdminBlocklistTerms(cleanBlocked);
      setBlockedIds(cleanBlocked);

      const banner = String(data.broadcast_message ?? data.announcement_banner ?? '').trim();
      const broadcastActive =
        typeof data.broadcast_active === 'boolean'
          ? data.broadcast_active && Boolean(banner)
          : Boolean(banner);
      const maintenance = Boolean(data.maintenance_mode);
      const maintenanceMessage = String(
        data.maintenance_message || 'Luma is undergoing quick maintenance. We will be back shortly.'
      );
      const latestVersion = String(data.latest_version || '').trim();
      const downloadUrl = String(data.download_url || '').trim();

      if (banner && banner !== lastBannerRef.current) {
        lastBannerRef.current = banner;
        setBannerDismissed(false);
      } else if (!banner) {
        lastBannerRef.current = '';
      }

      setAppConfigNotice({
        broadcastActive,
        banner,
        maintenance,
        maintenanceMessage,
        latestVersion,
        downloadUrl,
      });

      const remoteCacheVer = Number(data.cache_version || 1);
      if (Number.isFinite(remoteCacheVer) && remoteCacheVer >= 1) {
        try {
          const rawStored = localStorage.getItem(GLOBAL_CACHE_VERSION_KEY);
          const storedVer = rawStored !== null ? Number(rawStored) : null;
          if (storedVer === null || !Number.isFinite(storedVer)) {
            localStorage.setItem(GLOBAL_CACHE_VERSION_KEY, String(remoteCacheVer));
          } else if (remoteCacheVer !== storedVer) {
            localStorage.setItem(GLOBAL_CACHE_VERSION_KEY, String(remoteCacheVer));
            flushLocalAutoCaches();
          }
        } catch {
          // ignore storage errors
        }
      }
    };

    let cancelled = false;
    void (async () => {
      try {
        const { data, error } = await sb
          .from('app_config')
          .select('*')
          .eq('id', 1)
          .maybeSingle();
        if (!cancelled && !error && data) {
          applyRemoteAppConfig(data as Record<string, unknown>);
        }
      } catch {
        // Table not migrated yet — fail quietly
      }
    })();

    const channel = sb
      .channel('luma_global_app_config')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'app_config', filter: 'id=eq.1' },
        (payload) => {
          if (payload.new && typeof payload.new === 'object') {
            applyRemoteAppConfig(payload.new as Record<string, unknown>);
          }
        }
      )
      .subscribe();

    return () => {
      cancelled = true;
      void sb.removeChannel(channel);
    };
  }, []);

  // Sync browser URL routes (reloads, deep links, Back/Forward) with active in-app view
  useEffect(() => {
    const path = location.pathname.replace(/\/+$/, '') || '/';
    if (path === '/') {
      if (activeView !== 'album' && activeView !== 'mix') setActiveView('home');
      return;
    }
    if (path === '/discover') {
      setActiveView('discover');
      return;
    }
    if (path === '/search') {
      setActiveView('search');
      return;
    }
    if (path === '/library') {
      if (session) setActiveView('library');
      return;
    }
    if (path === '/friends') {
      if (session) setActiveView('friends');
      return;
    }
    if (path === '/stats') {
      if (session) setActiveView('stats');
      return;
    }
    if (path === '/settings') {
      if (session) setActiveView('settings');
      return;
    }
    const artistMatch = matchPath('/artist/:id', path);
    if (artistMatch?.params?.id && session) {
      const decoded = decodeURIComponent(artistMatch.params.id);
      setActiveView('artist');
      if (hydratedArtistRouteRef.current !== decoded) {
        hydratedArtistRouteRef.current = decoded;
        void (async () => {
          setArtistLoading(true);
          const data = await fetchArtistPage(decoded, decoded);
          setArtistDetail(data);
          setArtistLoading(false);
        })();
      }
      return;
    }
    const playlistMatch = matchPath('/playlist/:id', path);
    if (playlistMatch?.params?.id && session) {
      const decoded = decodeURIComponent(playlistMatch.params.id);
      setSelectedPlaylistId(decoded);
      setActiveView('playlists');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, session?.userId]);

  const urlSearchQuery = useMemo(() => {
    if (location.pathname !== '/search') return '';
    return new URLSearchParams(location.search).get('q') || '';
  }, [location.pathname, location.search]);

  const handleSearchUrlQueryChange = useCallback(
    (q: string) => {
      if (location.pathname !== '/search') return;
      const trimmed = q.trim();
      const target = trimmed ? `/search?q=${encodeURIComponent(trimmed)}` : '/search';
      if (`${location.pathname}${location.search}` !== target) {
        navigate(target, { replace: true });
      }
    },
    [location.pathname, location.search, navigate]
  );

  const handleAuthSuccess = useCallback(
    (nextSession: UserSession, profile: LumaUserProfileData, isSignUp: boolean) => {
      skipNextSyncRef.current = true;
      cloudHydratedForUserRef.current = isSignUp ? nextSession.userId : null;
      // Switch storage & IndexedDB scopes BEFORE hydrating user data so accounts never bleed
      setActiveStorageUserId(nextSession.userId);
      setActiveOfflineUserId(nextSession.userId);
      setActiveLyricsUserId(nextSession.userId);
      if (isSignUp) {
        clearUserScopedCache(nextSession.userId);
        clearMoodPlaylistCache(nextSession.userId);
        clearRecentlyShownTrackIds(nextSession.userId);
      }
      const nextSeed = generateRefreshSeed();
      refreshSeedRef.current = nextSeed;
      setRefreshSeed(nextSeed);
      setRefreshedMoodsOverride(null);
      moodSwrRanForSessionRef.current = null;
      saveSession(nextSession);
      setSession(nextSession);
      setFavoriteArtists(profile.selectedArtists);
      setLikedTracks(profile.likedTracks);
      setPlaylists(profile.playlists);
      setTasteProfile(profile.tasteProfile);
      setPlayHistory(isSignUp ? [] : loadPlayHistory());
      setSearchHistory(isSignUp ? [] : loadSearchHistory());
      setQueue(isSignUp ? [] : loadLastQueue());
      setCurrentTrack(isSignUp ? null : loadLastTrack());
      setCurrentIndex(-1);
      setDaylist(null);
      setFriends([]);
      setJamRoomCode(null);
      setJamMembers([]);
      setArtistSeededTracks([]);
      setDailyMixes([]);
      setSettings({
        ...(isSignUp ? DEFAULT_SETTINGS : loadSettings()),
        displayName: profile.displayName || nextSession.displayName,
      });
      setDiscoverSections([]);
      setEditArtistsOpen(false);
      setAuthModalOpen(false);
      setLoginPromptOpen(false);
      void refreshOfflineList();
      if (nextSession.onboardingDone) {
        setActiveView('home');
        void generateDaylist(true, profile.selectedArtists);
      }
      // Hydrate ALL user data from Supabase on login (single source of truth overwrites local cache)
      if (!isSignUp) {
        if (!nextSession.onboardingDone) {
          setOnboardingCheckPending(true);
        }
        void Promise.all([
          fetchLumaUserState(nextSession.userId),
          fetchAllCloudUserState(nextSession.userId),
        ])
          .then(([userState, fullCloud]) => {
            if (sessionRef.current?.userId !== nextSession.userId) return;
            if (userState) {
              if (userState.selectedChoices.length > 0) {
                setFavoriteArtists(userState.selectedChoices);
                saveFavoriteArtists(userState.selectedChoices);
              }
              if (
                fullCloud.listeningHistory.length === 0 &&
                fullCloud.listeningEvents.length === 0 &&
                fullCloud.topTracks.length === 0 &&
                userState.wrappedStats?.playHistory?.length
              ) {
                setPlayHistory(userState.wrappedStats.playHistory);
                savePlayHistory(userState.wrappedStats.playHistory);
              }
            }
            const hasSavedTaste = Boolean(
              fullCloud.preferences?.onboardingCompleted ||
                (fullCloud.preferences?.selectedArtists && fullCloud.preferences.selectedArtists.length > 0) ||
                (fullCloud.preferences?.preferredGenres && fullCloud.preferences.preferredGenres.length > 0) ||
                userState?.onboardingCompleted ||
                (userState?.selectedChoices && userState.selectedChoices.length > 0) ||
                profile.selectedArtists.length > 0 ||
                (fullCloud.library?.followedArtists && fullCloud.library.followedArtists.length > 0) ||
                (fullCloud.preferences?.preferredArtists && fullCloud.preferences.preferredArtists.length > 0)
            );
            if (hasSavedTaste && !nextSession.onboardingDone) {
              const updated: UserSession = { ...nextSession, onboardingDone: true };
              saveSession(updated);
              setSession(updated);
              setActiveView('home');
              navigate('/');
              const seedArtists =
                fullCloud.preferences?.selectedArtists && fullCloud.preferences.selectedArtists.length > 0
                  ? fullCloud.preferences.selectedArtists
                  : userState?.selectedChoices && userState.selectedChoices.length > 0
                    ? userState.selectedChoices
                    : profile.selectedArtists;
              void generateDaylist(true, seedArtists);
            }
            applyCloudStateToApp(fullCloud);
          })
          .finally(() => {
            if (sessionRef.current?.userId === nextSession.userId) {
              setOnboardingCheckPending(false);
            }
          });
      } else {
        setOnboardingCheckPending(false);
      }
      showToast(
        isSignUp
          ? `Welcome to Luma, ${nextSession.displayName}!`
          : `Welcome back, @${nextSession.username}.`
      );
    },
    [applyCloudStateToApp, generateDaylist, navigate, refreshOfflineList, showToast]
  );

  const handleLogout = useCallback(() => {
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    if (wrappedSyncTimerRef.current) {
      clearTimeout(wrappedSyncTimerRef.current);
      wrappedSyncTimerRef.current = null;
    }
    lastPlaybackRef.current = null;
    cloudHydratedForUserRef.current = null;
    cancelPendingCloudSync();
    const sb = getSupabase();
    if (sb) {
      if (jamChannelRef.current) {
        void sb.removeChannel(jamChannelRef.current);
      }
      if (liveActivityChannelRef.current) {
        void sb.removeChannel(liveActivityChannelRef.current);
      }
    }
    jamChannelRef.current = null;
    liveActivityChannelRef.current = null;
    liveActivityMapRef.current.clear();
    friendRelationsRef.current = [];
    engineRef.current?.pause();
    setIsPlaying(false);
    skipNextSyncRef.current = true;
    // Safe Logout: clear ONLY the auth session token; keep per-user cache & IndexedDB offline audio blobs intact
    void clearSupabaseAuthLocally();
    saveSession(null);
    setRefreshedMoodsOverride(null);
    moodSwrRanForSessionRef.current = null;
    setOnboardingCheckPending(false);
    setActiveStorageUserId(null);
    setActiveOfflineUserId(null);
    setActiveLyricsUserId(null);
    setSession(null);
    setSettings(DEFAULT_SETTINGS);
    setFavoriteArtists([]);
    setArtistSeededTracks([]);
    setDailyMixes([]);
    setDaylist(null);
    setLikedTracks([]);
    setPlaylists([]);
    setPlayHistory([]);
    setSearchHistory([]);
    setQueue([]);
    setCurrentTrack(null);
    setCurrentIndex(-1);
    setFriendRelations([]);
    setFriends([]);
    setFriendAppearances({});
    setUserAvatarUrl('');
    setProfileCardTarget(null);
    setSelectedPlaylistId(null);
    setViewingExternalPlaylist(null);
    setJamRoomCode(null);
    setJamMembers([]);
    setTasteProfile(EMPTY_TASTE_PROFILE());
    setDiscoverSections([]);
    setEditArtistsOpen(false);
    setActiveView('home');
    navigate('/');
    void refreshOfflineList();
    showToast('Signed out.');
  }, [navigate, refreshOfflineList, showToast]);

  const requestLogout = useCallback(() => {
    setLogoutConfirmOpen(true);
  }, []);

  const handleConfirmLogout = useCallback(() => {
    setLogoutConfirmOpen(false);
    handleLogout();
  }, [handleLogout]);

  const handleSkipOnboarding = useCallback(() => {
    setEditArtistsOpen(false);
    if (session) {
      const updatedSession: UserSession = {
        ...session,
        onboardingDone: true,
        displayName: settings.displayName || session.displayName,
      };
      skipNextSyncRef.current = true;
      saveSession(updatedSession);
      setSession(updatedSession);
      void syncUserProfileToRemote(updatedSession.userId, updatedSession.username, {
        displayName: updatedSession.displayName,
        onboardingDone: true,
        selectedArtists: favoriteArtists,
        tasteProfile,
        likedTracks,
        playlists,
      });
      void upsertLumaUserState(updatedSession.userId, {
        onboardingCompleted: true,
        selectedChoices: favoriteArtists,
      });
      void upsertUserPreferencesNow(updatedSession.userId, {
        displayName: updatedSession.displayName,
        lyricsSyncMode: settings.lyricsSyncMode || 'synced',
        audioQuality: settings.audioQuality || 'high',
        autoplayEnabled: settings.autoplayEnabled !== false,
        crossfadeSeconds: settings.crossfadeSeconds,
        privateSession: settings.privateSession,
        offlineMode: settings.offlineMode,
        onboardingCompleted: true,
        selectedArtists: favoriteArtists,
        preferredGenres: settings.preferredGenres ?? derivePreferredGenres(favoriteArtists),
        eqSettings: settings.eqSettings,
        preferredArtists: favoriteArtists,
      });
    }
    setActiveView('home');
    navigate('/');
  }, [favoriteArtists, likedTracks, navigate, playlists, session, settings, tasteProfile]);

  const handleCompleteOnboarding = (artists: ArtistSummary[]) => {
    const nextTaste = artists.reduce(
      (acc, a) => recordTasteSignal(acc, { artist: a.name, genre: a.genre }, 5),
      tasteRef.current
    );

    // Clear stale guest/random recommendation caches immediately for instant artist-first transition
    clearStaleRecommendationCaches();
    saveFavoriteArtists(artists);
    setFavoriteArtists(artists);
    setTasteProfile(nextTaste);
    setArtistSeededTracks([]);
    setDailyMixes([]);
    setDiscoverSections([]);
    setEditArtistsOpen(false);

    if (session) {
      const updatedSession: UserSession = {
        ...session,
        onboardingDone: true,
        displayName: settings.displayName || session.displayName,
      };
      skipNextSyncRef.current = true;
      saveSession(updatedSession);
      setSession(updatedSession);
      void syncUserProfileToRemote(updatedSession.userId, updatedSession.username, {
        displayName: updatedSession.displayName,
        onboardingDone: true,
        selectedArtists: artists,
        tasteProfile: nextTaste,
        likedTracks,
        playlists,
      });
      const genres = derivePreferredGenres(artists);
      setSettings((prev) => ({ ...prev, preferredGenres: genres }));
      void upsertLumaUserState(updatedSession.userId, {
        onboardingCompleted: true,
        selectedChoices: artists,
      });
      void upsertUserPreferencesNow(updatedSession.userId, {
        displayName: updatedSession.displayName,
        lyricsSyncMode: settings.lyricsSyncMode || 'synced',
        audioQuality: settings.audioQuality || 'high',
        autoplayEnabled: settings.autoplayEnabled !== false,
        crossfadeSeconds: settings.crossfadeSeconds,
        privateSession: settings.privateSession,
        offlineMode: settings.offlineMode,
        onboardingCompleted: true,
        selectedArtists: artists,
        preferredGenres: genres,
        eqSettings: settings.eqSettings,
        preferredArtists: artists,
      });
    }

    // Pass selected artists explicitly so zero stale closure occurs on first render after Start Listening
    setActiveView('home');
    navigate('/');
    void generateDaylist(true, artists);
    void loadDiscover(true, artists);
  };

  const handleOpenAddToPlaylist = useCallback(
    (track: Track) => {
      if (!requireAuth('Log in or sign up free to save songs to playlists.')) return;
      setPlaylistTargetTrack(track);
    },
    [requireAuth]
  );

  const handleCreatePlaylistRecord = useCallback(
    (name: string, tracks: Track[] = [], sourceUrl?: string, isPublic = true) => {
      if (!requireAuth('Log in or sign up free to create playlists.')) return;
      const newPl: Playlist = {
        id: `pl_${Date.now()}`,
        name,
        tracks: [...tracks],
        artwork: tracks[0]?.artwork || undefined,
        sourceUrl,
        isPublic,
        createdAt: Date.now(),
      };
      setPlaylists((prev) => [newPl, ...prev]);
      const uid = sessionRef.current?.userId;
      if (uid) void upsertUserPlaylistToCloud(uid, newPl);
      showToast(`Created playlist "${name}".`);
    },
    [requireAuth, showToast]
  );

  const handleUpdatePlaylistRecord = useCallback(
    (id: string, patch: Partial<Playlist>) => {
      const existing = playlistsRef.current.find((p) => p.id === id);
      const updated = existing ? { ...existing, ...patch } : null;
      setPlaylists((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
      const uid = sessionRef.current?.userId;
      if (uid && updated) void upsertUserPlaylistToCloud(uid, updated);
      if (patch.isPublic !== undefined && Object.keys(patch).length === 1) {
        showToast(patch.isPublic ? 'Playlist is now Public.' : 'Playlist is now Private.');
      } else {
        showToast('Playlist updated.');
      }
    },
    [showToast]
  );

  const handleDeletePlaylistRecord = useCallback((id: string) => {
    setPlaylists((prev) => prev.filter((p) => p.id !== id));
    const uid = sessionRef.current?.userId;
    if (uid) void deleteUserPlaylistFromCloud(uid, id);
  }, []);

  const handleRemoveTrackFromPlaylistRecord = useCallback((plId: string, trId: string) => {
    const existing = playlistsRef.current.find((p) => p.id === plId);
    const updated = existing
      ? { ...existing, tracks: existing.tracks.filter((t) => t.id !== trId) }
      : null;
    setPlaylists((prev) =>
      prev.map((p) =>
        p.id === plId ? { ...p, tracks: p.tracks.filter((t) => t.id !== trId) } : p
      )
    );
    const uid = sessionRef.current?.userId;
    if (uid && updated) void upsertUserPlaylistToCloud(uid, updated);
  }, []);

  const handleAddTrackToPlaylist = useCallback(
    (plId: string, tr: Track) => {
      if (!requireAuth('Log in or sign up free to edit playlists.')) return;
      const existing = playlistsRef.current.find((p) => p.id === plId);
      if (existing && !existing.tracks.some((x) => x.id === tr.id)) {
        const updated: Playlist = { ...existing, tracks: [...existing.tracks, tr] };
        setPlaylists((prev) => prev.map((p) => (p.id === plId ? updated : p)));
        const uid = sessionRef.current?.userId;
        if (uid) void upsertUserPlaylistToCloud(uid, updated);
      }
      showToast('Added to playlist.');
    },
    [requireAuth, showToast]
  );

  const handleCreateAndAddPlaylist = useCallback(
    (name: string, description: string, tr: Track, isPublic = true) => {
      if (!requireAuth('Log in or sign up free to create playlists.')) return;
      const newPl: Playlist = {
        id: `pl_${Date.now()}`,
        name,
        description: description || undefined,
        artwork: tr.artwork || undefined,
        tracks: [tr],
        isPublic,
        createdAt: Date.now(),
      };
      setPlaylists((prev) => [newPl, ...prev]);
      const uid = sessionRef.current?.userId;
      if (uid) void upsertUserPlaylistToCloud(uid, newPl);
      showToast(`Created "${name}" & added song.`);
    },
    [requireAuth, showToast]
  );

  const handleOpenPlaylistFromCard = useCallback(
    (pl: Playlist, isOwn: boolean) => {
      setProfileCardTarget(null);
      setPlaylistReturnView(effectiveView);
      if (isOwn) {
        setViewingExternalPlaylist(null);
        setSelectedPlaylistId(pl.id);
      } else {
        setSelectedPlaylistId(null);
        setViewingExternalPlaylist(pl);
      }
      handleNavigate('playlists');
    },
    [effectiveView, handleNavigate]
  );

  const offlineTracksList = useMemo(() => offlineItems.map((i) => i.track), [offlineItems]);
  const handleAvatarClick = useCallback(() => {
    if (session) handleOpenSelfCard();
    else openAuth('login');
  }, [session, handleOpenSelfCard, openAuth]);
  const handleRetryFeaturedChartsCb = useCallback(() => void loadFeaturedCharts(true), [loadFeaturedCharts]);
  const handleRefreshPopularAlbumsCb = useCallback(
    () => void loadPopularAlbums(true, generateRefreshSeed()),
    [loadPopularAlbums]
  );
  const handleRefreshTrendingCb = useCallback(() => void loadTrendingCharts(true), [loadTrendingCharts]);
  const handleOpenMoodPlaylistCb = useCallback(
    (m: MixDetail) => void handleOpenMoodPlaylist(m),
    [handleOpenMoodPlaylist]
  );
  const handleQuickPlayMoodPlaylistCb = useCallback(
    (m: MixDetail) => void handleQuickPlayMoodPlaylist(m),
    [handleQuickPlayMoodPlaylist]
  );
  const handleOpenAlbumCb = useCallback((alb: AlbumSummary) => void handleOpenAlbum(alb), [handleOpenAlbum]);
  const handleStartRadioCb = useCallback((t: Track) => void handleStartRadio(t), [handleStartRadio]);
  const handleArtistClickCb = useCallback(
    (n: string, id?: string) => void handleOpenArtist(n, id),
    [handleOpenArtist]
  );
  const handleSaveOfflineCb = useCallback((t: Track) => void handleSaveOffline(t), [handleSaveOffline]);

  const playlistPickerValue = useMemo(
    () => ({ openAddToPlaylist: handleOpenAddToPlaylist }),
    [handleOpenAddToPlaylist]
  );

  const visibleTrendingTracks = useMemo(
    () => (blockedIds.length ? trendingTracks.filter((t) => !isBlockedByAdmin(t, blockedIds)) : trendingTracks),
    [blockedIds, trendingTracks]
  );
  const visibleRecommendedTracks = useMemo(
    () => (blockedIds.length ? artistSeededTracks.filter((t) => !isBlockedByAdmin(t, blockedIds)) : artistSeededTracks),
    [artistSeededTracks, blockedIds]
  );
  const visiblePopularAlbums = useMemo(
    () =>
      blockedIds.length
        ? popularAlbums.filter((a) => !isBlockedByAdmin({ id: a.id, title: a.title, artist: a.artist }, blockedIds))
        : popularAlbums,
    [blockedIds, popularAlbums]
  );
  const visibleFeaturedCharts = useMemo(
    () =>
      blockedIds.length
        ? featuredCharts.map((c) => ({
            ...c,
            tracks: c.tracks.filter((t) => !isBlockedByAdmin(t, blockedIds)),
          }))
        : featuredCharts,
    [blockedIds, featuredCharts]
  );
  const visibleDiscoverSections = useMemo(
    () =>
      blockedIds.length
        ? discoverSections.map((sec) => ({
            ...sec,
            tracks: sec.tracks.filter((t) => !isBlockedByAdmin(t, blockedIds)),
          }))
        : discoverSections,
    [blockedIds, discoverSections]
  );

  const isAdminSession = useMemo(() => {
    try {
      return Boolean(sessionStorage.getItem('luma_admin_session_token'));
    } catch {
      return false;
    }
  }, [location.pathname]);

  const showMaintenanceScreen =
    Boolean(appConfigNotice?.maintenance) &&
    location.pathname !== '/admin' &&
    !isAdminSession;

  return (
    <PlaylistPickerProvider value={playlistPickerValue}>
    <div className="relative flex flex-col w-full h-[100dvh] overflow-hidden">
      <AmbientBackdrop palette={palette} />

      <SplashScreen ready={bootReady} />

      {showMaintenanceScreen && (
        <div
          role="alertdialog"
          aria-modal="true"
          className="fixed inset-0 z-[120] flex items-center justify-center p-6 bg-[#0B0D12]/90 backdrop-blur-2xl"
        >
          <div className="w-full max-w-md rounded-3xl bg-[#12151E]/95 border border-white/12 p-7 sm:p-8 text-center shadow-2xl space-y-4">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-500/15 border border-amber-400/25 flex items-center justify-center">
              <Wrench className="w-6 h-6 text-amber-300" />
            </div>
            <div className="space-y-1.5">
              <h1 className="font-display text-2xl font-semibold text-white">We&apos;ll be right back</h1>
              <p className="text-sm text-zinc-300 leading-relaxed">
                {appConfigNotice?.maintenanceMessage ||
                  'Luma is undergoing quick maintenance. We will be back shortly.'}
              </p>
            </div>
            <div className="pt-2 flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="min-h-[44px] px-6 rounded-full bg-white text-[#0B0D12] text-sm font-semibold hover:bg-zinc-200 transition-colors"
              >
                Retry
              </button>
              <button
                type="button"
                onClick={() => navigate('/admin')}
                className="min-h-[36px] px-3 text-xs text-zinc-500 hover:text-zinc-300 transition-colors"
              >
                Admin access
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Top Row: Left Sidebar + Main Scrollable Content Area */}
      <div className="flex-1 min-h-0 flex w-full overflow-hidden">
      <Sidebar
        activeView={effectiveView}
        onNavigate={handleNavigate}
        friends={friends}
        pendingRequestCount={pendingRequestCount}
        privateSession={settings.privateSession}
        onTogglePrivate={() => {
          if (!requireAuth('Log in or sign up to change session settings.')) return;
          setSettings((s) => ({ ...s, privateSession: !s.privateSession }));
        }}
        jamRoomCode={jamRoomCode}
        jamRoomCount={jamRoomCode ? 1 : 0}
        likedCount={likedTracks.length}
        hasDaylist={Boolean(daylist?.tracks?.length)}
        daylistTitle={daylist?.title}
        onOpenLiked={() => {
          handleNavigate('library');
        }}
        onOpenDaylist={() => {
          if (!requireAuth('Log in or sign up to view your Daylist.')) return;
          if (daylist?.tracks.length) {
            handleOpenMix({
              id: `daylist_${daylist.slot}_${daylist.dayName}`,
              title: daylist.title,
              subtitle: daylist.subtitle,
              badge: `Daylist · ${daylist.dayName}`,
              artwork: daylist.tracks[0]?.artwork,
              gradient: daylist.gradient,
              tracks: daylist.tracks,
              source: 'daylist',
            });
          } else {
            handleNavigate('home');
          }
        }}
        onOpenJam={() => {
          if (!requireAuth('Log in to start or join a live Jam room.')) return;
          setJamInitialTab('jam');
          setJamOpen(true);
        }}
        onOpenFriends={() => {
          handleNavigate('friends');
        }}
        userDisplayName={session ? settings.displayName || session.displayName : undefined}
        userUsername={session?.username || null}
        userAvatarUrl={userAvatarUrl}
        userAccentColor={userAccentColor}
        friendAppearances={friendAppearances}
        isSelfPlaying={Boolean(session && isPlaying && currentTrack)}
        onOpenSelfCard={handleOpenSelfCard}
        onOpenFriendCard={handleOpenFriendCard}
        mutedFriends={mutedFriends}
        supabaseReady={isSupabaseConfigured}
      />

      {/* Main Content Canvas */}
      <main
        className={`flex-1 min-w-0 h-full overflow-y-auto px-4 sm:px-8 pt-[max(env(safe-area-inset-top),16px)] md:pt-5 ${
          session && currentTrack
            ? 'pb-40 md:pb-8'
            : 'pb-20 md:pb-8'
        }`}
      >
        {/* Desktop Top Header */}
        <div className="hidden md:flex items-center justify-end gap-2.5 mb-5 max-w-[1140px] mx-auto">
          {!session ? (
            <>
              <PWAInstallButton compact />
              <button
                type="button"
                onClick={() => openAuth('signup')}
                className="min-h-[40px] px-4 rounded-full text-sm font-semibold text-zinc-200 hover:text-white hover:bg-white/[0.08] luma-press"
              >
                Sign up
              </button>
              <button
                type="button"
                onClick={() => openAuth('login')}
                className="min-h-[40px] px-6 rounded-full bg-white text-[#0B0D12] text-sm font-semibold hover:bg-zinc-200 luma-press shadow-md"
              >
                Log in
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={handleOpenSelfCard}
              title={`${settings.displayName || session.username} (@${session.username})${isPlaying && currentTrack ? ' · Playing' : ''}`}
              aria-label="Open your profile card"
              className="group relative flex items-center gap-2.5 min-h-[44px] pl-1.5 pr-3.5 rounded-full glass-card hover:bg-white/[0.1] luma-press"
            >
              <span className="relative shrink-0">
                <span
                  className="w-8 h-8 rounded-full p-[2px] flex items-center justify-center transition-all"
                  style={{
                    border: `2px solid ${userAccentColor}`,
                    boxShadow:
                      isPlaying && currentTrack
                        ? `0 0 14px ${userAccentColor}aa, 0 0 4px ${userAccentColor}`
                        : `0 0 8px ${userAccentColor}55`,
                  }}
                >
                  <span className="w-full h-full rounded-full bg-[#12151E] flex items-center justify-center text-xs font-semibold text-white overflow-hidden">
                    {isSafeAvatarUrl(userAvatarUrl) ? (
                      <img
                        src={userAvatarUrl}
                        alt={settings.displayName || session.username}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      (settings.displayName || session.username || 'L').slice(0, 1).toUpperCase()
                    )}
                  </span>
                </span>
                {isPlaying && currentTrack && (
                  <span
                    aria-hidden="true"
                    className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-[#0B0D12] border border-white/25 flex items-center justify-center gap-[1.5px]"
                  >
                    <span className="luma-eq-bar h-2" style={{ width: '1.5px', backgroundColor: userAccentColor, animationDelay: '0ms' }} />
                    <span className="luma-eq-bar h-2" style={{ width: '1.5px', backgroundColor: userAccentColor, animationDelay: '220ms' }} />
                  </span>
                )}
              </span>
              <span className="text-xs font-medium text-zinc-100 max-w-[140px] truncate">
                {settings.displayName || session.username}
              </span>
            </button>
          )}
        </div>

        {/* Mobile compact top bar */}
        <div className="md:hidden flex items-center justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <div className="relative shrink-0">
              <img
                src="/luma-logo.png"
                alt="Luma"
                className="w-8 h-8 bg-transparent object-contain"
              />
              <ChristmasLogoCap className="w-5 h-4 -top-2 -right-2 rotate-[16deg] absolute" />
            </div>
            <span className="font-display text-lg font-semibold text-white">Luma</span>
          </div>
          <div className="flex items-center gap-2">
            {!session ? (
              <button
                type="button"
                onClick={() => openAuth('login')}
                className="min-h-[36px] px-3.5 rounded-full bg-white text-[#0B0D12] text-xs font-semibold luma-press"
              >
                Log in
              </button>
            ) : (
              <button
                type="button"
                onClick={handleOpenSelfCard}
                aria-label="Open your profile card"
                className="relative min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center luma-press"
              >
                <span
                  className="w-9 h-9 rounded-full p-[2px] flex items-center justify-center transition-all"
                  style={{
                    border: `2px solid ${userAccentColor}`,
                    boxShadow:
                      isPlaying && currentTrack
                        ? `0 0 14px ${userAccentColor}aa, 0 0 4px ${userAccentColor}`
                        : `0 0 8px ${userAccentColor}55`,
                  }}
                >
                  <span className="w-full h-full rounded-full bg-[#12151E] flex items-center justify-center text-xs font-semibold text-white overflow-hidden">
                    {isSafeAvatarUrl(userAvatarUrl) ? (
                      <img
                        src={userAvatarUrl}
                        alt={settings.displayName || session.username}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      (settings.displayName || session.username || 'L').slice(0, 1).toUpperCase()
                    )}
                  </span>
                </span>
                {isPlaying && currentTrack && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0.5 right-0.5 w-3.5 h-3.5 rounded-full bg-[#0B0D12] border border-white/25 flex items-center justify-center gap-[1.5px]"
                  >
                    <span className="luma-eq-bar h-2" style={{ width: '1.5px', backgroundColor: userAccentColor, animationDelay: '0ms' }} />
                    <span className="luma-eq-bar h-2" style={{ width: '1.5px', backgroundColor: userAccentColor, animationDelay: '220ms' }} />
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="min-w-[44px] min-h-[44px] rounded-full glass-card flex items-center justify-center text-zinc-200"
              aria-label="More views"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile overflow menu for secondary views */}
        {mobileMenuOpen && (
          <div className="md:hidden glass-pill rounded-2xl p-2 mb-5 grid grid-cols-2 gap-1.5 animate-view-in">
            {(
              [
                ['discover', 'Discover'],
                ['stats', 'Stats / Wrapped'],
                ['playlists', 'Playlists'],
                ['settings', 'Settings'],
              ] as Array<[ViewId, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => handleNavigate(id)}
                className="min-h-[44px] rounded-xl bg-white/[0.07] text-sm text-zinc-100 font-medium"
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {/* Admin Global Broadcast Banner */}
        {appConfigNotice?.broadcastActive && appConfigNotice.banner && !bannerDismissed && (
          <div className="mb-4 px-4 py-2.5 rounded-2xl border flex items-center justify-between gap-3 text-xs bg-indigo-500/15 border-indigo-400/25 text-indigo-100">
            <span className="leading-snug">{appConfigNotice.banner}</span>
            <button
              type="button"
              aria-label="Dismiss announcement"
              onClick={() => setBannerDismissed(true)}
              className="min-w-[32px] min-h-[32px] rounded-full hover:bg-white/10 flex items-center justify-center shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Smart Auto-Offline Banner */}
        {!isOnline && (
          <div className="mb-5 px-4 py-2.5 rounded-2xl bg-amber-500/15 border border-amber-400/25 flex items-center justify-between gap-3 text-xs text-amber-200">
            <div className="flex items-center gap-2 min-w-0">
              <CloudOff className="w-4 h-4 shrink-0" />
              <span className="truncate">
                You&apos;re offline{offlineItems.length > 0 ? ` · ${offlineItems.length} tracks ready` : ''}
              </span>
            </div>
            {offlineItems.length > 0 && (
              <button
                type="button"
                onClick={() => handlePlayQueue(offlineItems.map((i) => i.track), 0)}
                className="min-h-[34px] px-3 rounded-full bg-amber-200 text-[#0B0D12] font-semibold shrink-0 luma-press"
              >
                Play Offline Mix
              </button>
            )}
          </div>
        )}

        {/* GPU-accelerated view transition container */}
        <div key={effectiveView} className="max-w-[1140px] mx-auto animate-view-in">
          {effectiveView === 'home' && (
            <HomeView
              displayName={session ? settings.displayName : 'Listener'}
              avatarUrl={session ? userAvatarUrl : undefined}
              accentColor={userAccentColor}
              isLoggedIn={Boolean(session)}
              onAvatarClick={handleAvatarClick}
              daylist={daylist}
              daylistLoading={daylistLoading}
              recommendedTracks={session ? visibleRecommendedTracks : []}
              dailyMixes={session ? dailyMixes : []}
              trendingTracks={visibleTrendingTracks}
              featuredCharts={visibleFeaturedCharts}
              featuredChartsGlobalError={featuredChartsGlobalError}
              featuredChartsIndiaError={featuredChartsIndiaError}
              featuredChartsLoading={featuredChartsLoading}
              onRetryFeaturedCharts={handleRetryFeaturedChartsCb}
              moodPlaylists={moodPlaylists}
              onOpenMoodPlaylist={handleOpenMoodPlaylistCb}
              onQuickPlayMoodPlaylist={handleQuickPlayMoodPlaylistCb}
              popularAlbums={visiblePopularAlbums}
              popularAlbumsLoading={popularAlbumsLoading}
              onRefreshPopularAlbums={handleRefreshPopularAlbumsCb}
              trendingRefreshing={trendingRefreshing}
              trendingUpdatedAt={trendingUpdatedAt}
              offlineTracks={offlineTracksList}
              onRefreshDaylist={handleRefreshAllAutoPlaylists}
              onRefreshTrending={handleRefreshTrendingCb}
              onPlayQueue={handlePlayQueue}
              onShuffleQueue={handleShuffleQueue}
              onOpenMix={handleOpenMix}
              onOpenAlbum={handleOpenAlbumCb}
              history={playHistory}
              likedTracks={likedTracks}
              favoriteArtists={favoriteArtists}
              guestArtists={guestArtists}
              currentTrack={currentTrack}
              isPlaying={isPlaying}
              resolvingTrackId={resolvingTrackId}
              likedIds={likedIds}
              offlineIds={offlineIds}
              playlists={playlists}
              onPlayTrack={handlePlaySingleTrack}
              onToggleLike={handleToggleLike}
              onAddToQueue={handleAddToQueue}
              onStartRadio={handleStartRadioCb}
              onArtistClick={handleArtistClickCb}
              onSaveOffline={handleSaveOfflineCb}
              onAddToPlaylist={handleAddTrackToPlaylist}
            />
          )}

          {effectiveView === 'discover' && (
            <DiscoverView
              sections={visibleDiscoverSections}
              loading={discoverLoading}
              favoriteArtists={favoriteArtists}
              isLoggedIn={Boolean(session)}
              daylist={session ? daylist : null}
              moodPlaylists={moodPlaylists}
              onOpenMoodPlaylist={(m) => void handleOpenMoodPlaylist(m)}
              onQuickPlayMoodPlaylist={(m) => void handleQuickPlayMoodPlaylist(m)}
              featuredCharts={visibleFeaturedCharts}
              featuredChartsGlobalError={featuredChartsGlobalError}
              featuredChartsIndiaError={featuredChartsIndiaError}
              featuredChartsLoading={featuredChartsLoading}
              onRetryFeaturedCharts={() => void loadFeaturedCharts(true)}
              popularAlbums={visiblePopularAlbums}
              popularAlbumsLoading={popularAlbumsLoading}
              onRefreshPopularAlbums={() => void loadPopularAlbums(true, generateRefreshSeed())}
              onRefresh={() => void loadDiscover(true)}
              onPlayQueue={handlePlayQueue}
              onOpenMix={handleOpenMix}
              onOpenAlbum={(alb) => void handleOpenAlbum(alb)}
              onOpenDailyMixArtist={(artist, idx) => void handleOpenDiscoverDailyMixArtist(artist, idx)}
              onStartRadio={(t) => void handleStartRadio(t)}
              currentTrack={currentTrack}
              isPlaying={isPlaying}
              likedIds={likedIds}
              offlineIds={offlineIds}
              playlists={playlists}
              onToggleLike={handleToggleLike}
              onAddToQueue={handleAddToQueue}
              onArtistClick={(n, id) => void handleOpenArtist(n, id)}
              onSaveOffline={(t) => void handleSaveOffline(t)}
              onAddToPlaylist={handleAddTrackToPlaylist}
            />
          )}

          {effectiveView === 'search' && (
            <SearchView
              history={searchHistory}
              localPool={searchLocalPool}
              initialQuery={urlSearchQuery}
              onQueryChange={handleSearchUrlQueryChange}
              onAddHistory={handleAddSearchHistory}
              onRemoveHistory={(id) =>
                setSearchHistory((prev) => {
                  const next = prev.filter((item) => item.id !== id);
                  saveSearchHistory(next);
                  return next;
                })
              }
              onClearHistory={() => {
                setSearchHistory([]);
                saveSearchHistory([]);
              }}
              onPlayQueue={handlePlayQueue}
              onPlaySearchTrack={handlePlaySearchTrack}
              currentTrack={currentTrack}
              isPlaying={isPlaying}
              likedIds={likedIds}
              offlineIds={offlineIds}
              playlists={playlists}
              onToggleLike={handleToggleLike}
              onAddToQueue={handleAddToQueue}
              onStartRadio={(t) => void handleStartRadio(t)}
              onArtistClick={(n, id) => void handleOpenArtist(n, id)}
              onOpenAlbum={(alb) => void handleOpenAlbum(alb)}
              onOpenPlaylist={(pl) => void handleOpenSearchPlaylist(pl)}
              onSaveOffline={(t) => void handleSaveOffline(t)}
              onAddToPlaylist={handleAddTrackToPlaylist}
            />
          )}

          {session && effectiveView === 'library' && (
            <LibraryView
              likedTracks={likedTracks}
              offlineItems={offlineItems}
              onDeleteOffline={(id) => void handleDeleteOffline(id)}
              onImportLocalFile={(f) => void handleImportLocalFile(f)}
              onPlayQueue={handlePlayQueue}
              onOpenPlaylists={() => {
                setPlaylistReturnView('playlists');
                setViewingExternalPlaylist(null);
                setSelectedPlaylistId(null);
                handleNavigate('playlists');
              }}
              onOpenPlaylist={(playlistId) => {
                setPlaylistReturnView('library');
                setViewingExternalPlaylist(null);
                setSelectedPlaylistId(playlistId);
                setActiveView('playlists');
                navigate(`/playlist/${encodeURIComponent(playlistId)}`);
              }}
              currentTrack={currentTrack}
              isPlaying={isPlaying}
              resolvingTrackId={resolvingTrackId}
              likedIds={likedIds}
              offlineIds={offlineIds}
              playlists={playlists}
              onToggleLike={handleToggleLike}
              onAddToQueue={handleAddToQueue}
              onStartRadio={(t) => void handleStartRadio(t)}
              onArtistClick={(n, id) => void handleOpenArtist(n, id)}
              onSaveOffline={(t) => void handleSaveOffline(t)}
              onAddToPlaylist={handleAddTrackToPlaylist}
            />
          )}

          {session && effectiveView === 'friends' && (
            <FriendsView
              currentUsername={session.username}
              friendRelations={friendRelations}
              friendActivity={friends}
              friendAppearances={friendAppearances}
              jamRoomCode={jamRoomCode}
              supabaseConfigured={isSupabaseConfigured}
              onRefreshFriends={() => void refreshFriends()}
              onOpenFriendCard={handleOpenFriendCard}
              mutedFriends={mutedFriends}
              onOpenJam={() => {
                setJamInitialTab('jam');
                setJamOpen(true);
              }}
            />
          )}

          {session && effectiveView === 'stats' && (
            <StatsView
              history={playHistory}
              tasteProfile={tasteProfile}
              onPlayTrack={handlePlaySingleTrack}
              onArtistClick={(n) => void handleOpenArtist(n)}
            />
          )}

          {session && effectiveView === 'playlists' && (
            <PlaylistsView
              playlists={playlists}
              externalPlaylist={viewingExternalPlaylist}
              selectedPlaylistId={selectedPlaylistId}
              onSelectPlaylistId={(id) => {
                setViewingExternalPlaylist(null);
                if (id) {
                  setPlaylistReturnView('playlists');
                  navigate(`/playlist/${encodeURIComponent(id)}`);
                } else {
                  navigate('/library');
                }
                setSelectedPlaylistId(id);
              }}
              onNavigateHome={() => {
                setSelectedPlaylistId(null);
                setViewingExternalPlaylist(null);
                handleNavigate('home');
              }}
              onBackFromDetail={() => {
                setSelectedPlaylistId(null);
                setViewingExternalPlaylist(null);
                if (playlistReturnView !== 'playlists') {
                  handleNavigate(playlistReturnView);
                  setPlaylistReturnView('playlists');
                } else {
                  navigate('/library');
                }
              }}
              onCreatePlaylist={handleCreatePlaylistRecord}
              onUpdatePlaylist={handleUpdatePlaylistRecord}
              onDeletePlaylist={handleDeletePlaylistRecord}
              onRemoveTrackFromPlaylist={handleRemoveTrackFromPlaylistRecord}
              onPlayQueue={handlePlayQueue}
              onShuffleQueue={handleShuffleQueue}
              isShuffle={isShuffle}
              loopMode={loopMode}
              onTogglePlaylistLoop={handleTogglePlaylistLoop}
              onCycleLoop={handleCycleLoop}
              currentTrack={currentTrack}
              isPlaying={isPlaying}
              likedIds={likedIds}
              offlineIds={offlineIds}
              onToggleLike={handleToggleLike}
              onAddToQueue={handleAddToQueue}
              onStartRadio={(t) => void handleStartRadio(t)}
              onArtistClick={(n, id) => void handleOpenArtist(n, id)}
              onSaveOffline={(t) => void handleSaveOffline(t)}
              onAddToPlaylist={handleAddTrackToPlaylist}
            />
          )}

          {session && effectiveView === 'settings' && (
            <SettingsView
              session={session}
              onLogout={requestLogout}
              settings={settings}
              onUpdateSettings={(patch) => setSettings((s) => ({ ...s, ...patch }))}
              favoriteArtists={favoriteArtists}
              onOpenOnboarding={() => setEditArtistsOpen(true)}
              avatarUrl={userAvatarUrl}
              accentColor={userAccentColor}
              avatarUploading={avatarUploading}
              onUploadAvatar={handleUploadAvatar}
              onChangeAccentColor={handleChangeAccentColor}
              supabaseConfigured={isSupabaseConfigured}
              offlineCount={offlineItems.length}
              onOfflineCleared={() => {
                void refreshOfflineList();
                showToast('Cleared offline audio cache.');
              }}
              onReportGlitch={() => setReportGlitchOpen(true)}
            />
          )}

          {session && effectiveView === 'artist' && (
            <ArtistView
              artist={artistDetail}
              loading={artistLoading}
              onBack={() => setActiveView(prevView === 'artist' ? 'home' : prevView)}
              onOpenAlbum={(a) => void handleOpenAlbum(a)}
              onPlayQueue={handlePlayQueue}
              onShuffleQueue={handleShuffleQueue}
              currentTrack={currentTrack}
              isPlaying={isPlaying}
              likedIds={likedIds}
              offlineIds={offlineIds}
              playlists={playlists}
              onToggleLike={handleToggleLike}
              onAddToQueue={handleAddToQueue}
              onStartRadio={(t) => void handleStartRadio(t)}
              onArtistClick={(n, id) => void handleOpenArtist(n, id)}
              onSaveOffline={(t) => void handleSaveOffline(t)}
              onAddToPlaylist={handleAddTrackToPlaylist}
            />
          )}

          {effectiveView === 'album' && (
            <AlbumView
              album={albumDetail}
              tracks={albumTracks}
              loading={albumLoading}
              isShuffle={isShuffle}
              loopMode={loopMode}
              parentLabel={
                prevView === 'search'
                  ? 'Search'
                  : prevView === 'artist'
                    ? artistDetail?.name || 'Artist'
                    : prevView === 'library'
                      ? 'Library'
                      : 'Discover'
              }
              onNavigateHome={() => handleNavigate('home')}
              onNavigateParent={() => setActiveView(prevView === 'album' ? 'discover' : prevView)}
              onCycleLoop={handleCycleLoop}
              onSaveAsPlaylist={(name, tracks) => handleCreatePlaylistRecord(name, tracks)}
              onBack={() => setActiveView(prevView === 'album' ? 'home' : prevView)}
              onPlayQueue={handlePlayQueue}
              onShuffleQueue={handleShuffleQueue}
              currentTrack={currentTrack}
              isPlaying={isPlaying}
              likedIds={likedIds}
              offlineIds={offlineIds}
              playlists={playlists}
              onToggleLike={handleToggleLike}
              onAddToQueue={handleAddToQueue}
              onStartRadio={(t) => void handleStartRadio(t)}
              onArtistClick={(n, id) => void handleOpenArtist(n, id)}
              onSaveOffline={(t) => void handleSaveOffline(t)}
              onAddToPlaylist={handleAddTrackToPlaylist}
            />
          )}

          {effectiveView === 'mix' && (
            <MixDetailView
              mix={mixDetail}
              loading={mixLoading}
              isShuffle={isShuffle}
              loopMode={loopMode}
              generatedAt={
                mixDetail?.generatedAt ??
                (mixDetail?.source === 'daylist'
                  ? daylist?.generatedAt
                  : mixDetail?.source === 'daily_mix'
                    ? loadArtistSeededRecs()?.updatedAt
                    : undefined)
              }
              isRefreshing={mixRefreshing}
              onRefresh={
                mixDetail &&
                (mixDetail.source === 'daylist' ||
                  mixDetail.source === 'mood' ||
                  mixDetail.source === 'daily_mix' ||
                  mixDetail.source === 'discover')
                  ? () => void handleRefreshMix(mixDetail)
                  : undefined
              }
              parentLabel={
                prevView === 'library'
                  ? 'Library'
                  : prevView === 'playlists'
                    ? 'Playlists'
                    : prevView === 'search'
                      ? 'Search'
                      : 'Discover'
              }
              onNavigateHome={() => handleNavigate('home')}
              onNavigateParent={() => setActiveView(prevView === 'mix' ? 'discover' : prevView)}
              onBack={() => setActiveView(prevView === 'mix' ? 'home' : prevView)}
              onPlayQueue={handlePlayQueue}
              onShuffleQueue={handleShuffleQueue}
              onCycleLoop={handleCycleLoop}
              onSaveAsPlaylist={(name, tracks) => handleCreatePlaylistRecord(name, tracks)}
              currentTrack={currentTrack}
              isPlaying={isPlaying}
              resolvingTrackId={resolvingTrackId}
              likedIds={likedIds}
              offlineIds={offlineIds}
              playlists={playlists}
              onToggleLike={handleToggleLike}
              onAddToQueue={handleAddToQueue}
              onStartRadio={(t) => void handleStartRadio(t)}
              onArtistClick={(n, id) => void handleOpenArtist(n, id)}
              onSaveOffline={(t) => void handleSaveOffline(t)}
              onAddToPlaylist={handleAddTrackToPlaylist}
            />
          )}
        </div>
      </main>
      </div>

      {/* Bottom Row: Desktop PlayerPill flex child (shrink-0); mobile fixed above dock */}
      {session && (
        <PlayerPill
          track={currentTrack}
          palette={palette}
          isPlaying={isPlaying}
          isResolving={Boolean(currentTrack && resolvingTrackId === currentTrack.id)}
          isYouTubeFallback={isYouTubeFallback}
          isLiked={Boolean(currentTrack && likedIds.has(currentTrack.id))}
          volume={volume}
          muted={muted}
          jamActive={Boolean(jamRoomCode)}
          onTogglePlay={handleTogglePlay}
          onPrev={handlePrev}
          onNext={() => handleNext(false)}
          isShuffle={isShuffle}
          loopMode={loopMode}
          onToggleShuffle={handleToggleShuffle}
          onCycleLoop={handleToggleRepeatTrack}
          onSeek={handleSeek}
          onVolumeChange={(v) => {
            setVolume(v);
            setMuted(false);
            engineRef.current?.setMuted(false);
            engineRef.current?.setVolume(v);
          }}
          onToggleMute={() => {
            setMuted((m) => {
              engineRef.current?.setMuted(!m);
              return !m;
            });
          }}
          onToggleLike={() => currentTrack && handleToggleLike(currentTrack)}
          onOpenNowPlaying={() => {
            if (!currentTrack) return;
            setNowPlayingTab('player');
            setNowPlayingOpen(true);
          }}
          onOpenLyrics={() => {
            if (!currentTrack) return;
            setNowPlayingTab('lyrics');
            setNowPlayingOpen(true);
          }}
          onOpenQueue={() => setQueueOpen(true)}
          onOpenJam={() => {
            if (!requireAuth('Log in to start or join a live Jam room.')) return;
            setJamInitialTab('jam');
            setJamOpen(true);
          }}
          onArtistClick={(n, id) => void handleOpenArtist(n, id)}
          outputDeviceId={audioOutputId}
          onSelectOutputDevice={async (deviceId) => {
            const engine = engineRef.current;
            if (!engine) {
              return { ok: false, reason: 'error', message: 'Audio engine is not ready yet.' };
            }
            const res = await engine.setAudioOutputDevice(deviceId);
            if (res.ok || res.reason === 'youtube') {
              setAudioOutputId(deviceId);
              try {
                localStorage.setItem('luma_audio_output_id', deviceId);
              } catch {
                // ignore storage errors
              }
            }
            return res;
          }}
        />
      )}

      {/* Spring Slide-Up Full-Screen Now Playing Sheet */}
      <NowPlayingOverlay
        open={nowPlayingOpen}
        initialTab={nowPlayingTab}
        track={currentTrack}
        isPlaying={isPlaying}
        isResolving={Boolean(currentTrack && resolvingTrackId === currentTrack.id)}
        isYouTubeFallback={isYouTubeFallback}
        isLiked={Boolean(currentTrack && likedIds.has(currentTrack.id))}
        isOfflineSaved={Boolean(currentTrack && offlineIds.has(currentTrack.id))}
        palette={palette}
        lyrics={lyrics}
        lyricsLoading={lyricsLoading}
        sleepTimer={sleepTimer}
        sleepRemainingSec={sleepRemainingSec}
        onClose={() => setNowPlayingOpen(false)}
        onTogglePlay={handleTogglePlay}
        onPrev={handlePrev}
        onNext={() => handleNext(false)}
        isShuffle={isShuffle}
        loopMode={loopMode}
        onToggleShuffle={handleToggleShuffle}
        onCycleLoop={handleToggleRepeatTrack}
        onSeek={handleSeek}
        onToggleLike={() => currentTrack && handleToggleLike(currentTrack)}
        onSaveOffline={(t) => void handleSaveOffline(t)}
        onStartRadio={(t) => void handleStartRadio(t)}
        onOpenQueue={() => setQueueOpen(true)}
        onOpenStoryCard={(line) => {
          setStoryLyricLine(line || '');
          setStoryCardOpen(true);
        }}
        onChangeSleepTimer={(m) => {
          setSleepTimer(m);
          if (m !== 'off') {
            showToast(m === 'track' ? 'Will pause at end of current track.' : `Sleep timer set for ${m}m.`);
          }
        }}
        onArtistClick={(n, id) => void handleOpenArtist(n, id)}
      />

      <StoryCardModal
        open={storyCardOpen}
        track={currentTrack}
        lyricLine={storyLyricLine}
        palette={palette}
        onClose={() => setStoryCardOpen(false)}
      />

      <QueueModal
        open={queueOpen}
        queue={queue}
        currentIndex={currentIndex}
        isPlaying={isPlaying}
        palette={palette}
        loopQueue={loopQueue}
        onToggleLoopQueue={handleToggleLoopQueue}
        onClose={() => setQueueOpen(false)}
        onPlayIndex={(idx) => {
          setCurrentIndex(idx);
          void startTrackInternal(queue[idx], 0);
        }}
        onRemoveIndex={(idx) => setQueue((prev) => prev.filter((_, i) => i !== idx))}
        onClear={() => setQueue([])}
      />

      <JamModal
        open={jamOpen}
        initialTab={jamInitialTab}
        roomCode={jamRoomCode}
        isHost={jamIsHost}
        members={jamMembers}
        currentUsername={session?.username || null}
        friendRelations={friendRelations}
        friendActivity={friends}
        friendAppearances={friendAppearances}
        supabaseConfigured={isSupabaseConfigured}
        onRefreshFriends={() => void refreshFriends()}
        onAddTrackToJamQueue={handleAddTrackToJamQueue}
        onClose={() => setJamOpen(false)}
        onCreateRoom={(code) => joinJamRoom(code, true)}
        onJoinRoom={(code) => joinJamRoom(code, false)}
        onLeaveRoom={leaveJamRoom}
      />

      <LoginPromptModal
        open={loginPromptOpen}
        message={loginPromptReason}
        onClose={() => setLoginPromptOpen(false)}
        onLogin={() => openAuth('login')}
        onSignUp={() => openAuth('signup')}
      />

      <AuthModal
        open={authModalOpen}
        initialMode={authInitialMode}
        supabaseConfigured={isSupabaseConfigured}
        onClose={() => setAuthModalOpen(false)}
        onAuthSuccess={handleAuthSuccess}
      />

      <OnboardingModal
        open={showOnboarding}
        initialSelected={favoriteArtists}
        onComplete={handleCompleteOnboarding}
        onSkip={handleSkipOnboarding}
        onSignOut={requestLogout}
        onClose={session?.onboardingDone ? () => setEditArtistsOpen(false) : undefined}
      />

      <LogoutConfirmModal
        open={logoutConfirmOpen}
        onCancel={() => setLogoutConfirmOpen(false)}
        onConfirm={handleConfirmLogout}
      />

      <ReportGlitchModal
        open={reportGlitchOpen}
        onClose={() => setReportGlitchOpen(false)}
        username={session?.username || null}
        userId={session?.userId || null}
        currentRoute={`${location.pathname}${location.search}`}
      />

      <AddToPlaylistModal
        track={playlistTargetTrack}
        playlists={playlists}
        onClose={() => setPlaylistTargetTrack(null)}
        onAddTrack={handleAddTrackToPlaylist}
        onCreateAndAdd={handleCreateAndAddPlaylist}
      />

      <ProfileIdCardModal
        target={profileCardTarget}
        onClose={() => setProfileCardTarget(null)}
        selfActivity={
          currentTrack
            ? {
                trackId: currentTrack.id,
                trackTitle: currentTrack.title,
                artist: currentTrack.artist,
                artwork: currentTrack.artwork,
                isPlaying,
                updatedAt: Date.now(),
              }
            : null
        }
        selfAvatarUrl={userAvatarUrl}
        selfAccentColor={userAccentColor}
        selfPlaylists={playlists}
        selfTopSongs={selfTopSongs}
        selfTaste={selfCardTaste}
        friendActivityList={friends}
        friendAppearances={friendAppearances}
        isMuted={
          profileCardTarget?.type === 'friend'
            ? mutedFriends.has(profileCardTarget.username.toLowerCase())
            : false
        }
        onToggleMute={handleToggleMuteFriend}
        onRemoveFriend={(relId, uname) => void handleRemoveFriendFromCard(relId, uname)}
        jamRoomCode={jamRoomCode}
        onJoinJam={() => {
          setJamInitialTab('jam');
          setJamOpen(true);
        }}
        onEditProfile={() => handleNavigate('settings')}
        onUploadAvatar={handleUploadAvatar}
        avatarUploading={avatarUploading}
        onChangeAccentColor={handleChangeAccentColor}
        onOpenPlaylist={handleOpenPlaylistFromCard}
        onPlayTrackDirect={(tr) => {
          if (!requireAuth('Log in to play songs.')) return;
          setProfileCardTarget(null);
          handlePlaySingleTrack(tr);
        }}
        onPlayActivityTrack={handlePlayActivityTrack}
        onArtistClick={(artistName, artistId) => {
          setProfileCardTarget(null);
          void handleOpenArtist(artistName, artistId);
        }}
        resolvingPlay={profileCardResolving}
        onToast={showToast}
      />

      {/* Non-blocking status toast */}
      {toast && (
        <div className="fixed top-[max(env(safe-area-inset-top),20px)] left-1/2 -translate-x-1/2 z-[80] pointer-events-none max-w-[calc(100vw-32px)]">
          <div className="glass-pill rounded-full px-4 py-2 text-xs font-medium text-white shadow-2xl text-center">
            {toast}
          </div>
        </div>
      )}
      {/* Permanently mounted YouTube fallback host (non-zero 2x2px prevents background suspension) */}
      <div
        id="luma-yt-fallback-host"
        aria-hidden="true"
        className="fixed bottom-0 right-0 w-[2px] h-[2px] opacity-[0.01] pointer-events-none"
      >
        <div id="luma-yt-fallback-frame" />
      </div>
    </div>
    </PlaylistPickerProvider>
  );
}
