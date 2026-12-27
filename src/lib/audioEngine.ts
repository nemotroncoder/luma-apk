import { cleanMediaMetadataText, DEFAULT_ALBUM_ART, upgradeArtwork } from './constants';
import { isAndroidNative } from './platform';
import { playbackClock } from './playbackClock';
import type { Track } from '../types/music';

declare global {
  interface Window {
    YT?: {
      Player: new (el: string | HTMLElement, config: Record<string, unknown>) => YTPlayerInstance;
      PlayerState: {
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface YTPlayerInstance {
  loadVideoById: (id: string, startSeconds?: number) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo?: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  setVolume: (vol: number) => void;
  getPlayerState: () => number;
}

export type StreamRecoveryReason = 'error' | 'stalled' | 'waiting';

export interface MediaSessionHandlers {
  onPlay: () => void;
  onPause: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (pos: number) => void;
}

export interface AudioCallbacks {
  onProgress?: (current: number, duration: number) => void;
  onEnded: () => void;
  onPlayStateChange: (playing: boolean) => void;
  onError: (msg: string) => void;
  onRecoverNeeded?: (reason: StreamRecoveryReason, savedTime: number) => void;
  onFallbackIframeActive?: () => void;
  onEngineChange?: (engine: 'html5' | 'youtube') => void;
  getIsUserPaused?: () => boolean;
}

interface PreloadedSlotInfo {
  slot: 0 | 1;
  trackId: string;
  url: string;
  isBlobUrl?: boolean;
}

function guessImageMime(url: string): string {
  const lower = url.toLowerCase().split('?')[0];
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.png')) return 'image/png';
  return 'image/jpeg';
}

function buildMediaArtworkList(rawUrl: string | undefined): MediaImage[] {
  const base = rawUrl && rawUrl.startsWith('http') ? rawUrl : DEFAULT_ALBUM_ART;
  const absolute = base.startsWith('http')
    ? base
    : typeof window !== 'undefined'
      ? new URL(base, window.location.origin).href
      : base;
  const sizes = [96, 192, 256, 384, 512];
  return sizes.map((sz) => {
    const sized = upgradeArtwork(absolute, sz);
    return {
      src: sized,
      sizes: `${sz}x${sz}`,
      type: guessImageMime(sized),
    };
  });
}

function createPersistentAudioElement(id: string): HTMLAudioElement {
  const el = document.createElement('audio');
  el.id = id;
  el.preload = 'auto';
  el.playbackRate = 1.0;
  (el as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
  el.setAttribute('playsinline', 'true');
  el.setAttribute('webkit-playsinline', 'true');
  el.setAttribute('aria-hidden', 'true');
  (el as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = true;
  return el;
}

// Generates a valid 1-second 8kHz 8-bit mono silent PCM WAV data URI synchronously
// to keep mobile browser audio sessions & MediaSession controls alive during YouTube IFrame fallback.
function buildSilentWavDataUri(): string {
  const sampleRate = 8000;
  const numSamples = sampleRate; // 1 second
  const buffer = new ArrayBuffer(44 + numSamples);
  const view = new DataView(buffer);
  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate, true); // byte rate
  view.setUint16(32, 1, true); // block align
  view.setUint16(34, 8, true); // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, numSamples, true);
  new Uint8Array(buffer, 44, numSamples).fill(0x80); // unsigned 8-bit PCM silence
  let binary = '';
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return `data:audio/wav;base64,${btoa(binary)}`;
}

let cachedSilentWavUri: string | null = null;
function getSilentWavUri(): string {
  if (!cachedSilentWavUri) cachedSilentWavUri = buildSilentWavDataUri();
  return cachedSilentWavUri;
}

export class DualAudioEngine {
  private els: [HTMLAudioElement, HTMLAudioElement];
  private activeSlot: 0 | 1 = 0;
  private slotBlobUrls: [string | null, string | null] = [null, null];
  private preloaded: PreloadedSlotInfo | null = null;
  private hostContainer: HTMLDivElement | null = null;

  private ytPlayer: YTPlayerInstance | null = null;
  private ytHostEl: HTMLDivElement | null = null;
  private ytHostOwned = false;
  private silentAnchorEl: HTMLAudioElement | null = null;
  private ytReady = false;
  private ytLoadingPromise: Promise<void> | null = null;
  private ytPollId: number | null = null;
  private pendingYtId: string | null = null;
  private ytResumeTimers: number[] = [];

  private activeEngine: 'html5' | 'youtube' = 'html5';
  private activeTrackId: string | null = null;
  private activeSrcUrl: string | null = null;
  private preferredSinkId = '';
  private volume = 0.85;
  private muted = false;
  private fadeRafId: number | null = null;
  private currentGain = 0.85;
  private hasLoadedSrc = false;

  private lastCurrentTime = 0;
  private waitingTimerId: number | null = null;
  private stalledTimerId: number | null = null;
  private intendedPlaying = false;
  private isUserPaused = true;
  private wakeLock: WakeLockSentinel | null = null;
  private lastMediaPosSyncMs = 0;
  private lastRecoveryEmitMs = 0;

  private mediaHandlers: MediaSessionHandlers | null = null;
  private mediaActionsBound = false;
  private callbacks: AudioCallbacks;
  private onVisibilityChange: () => void;

  constructor(callbacks: AudioCallbacks) {
    this.callbacks = callbacks;

    const audioA = createPersistentAudioElement('luma-audio-a');
    const audioB = createPersistentAudioElement('luma-audio-b');
    this.els = [audioA, audioB];

    // Mount both persistent hidden <audio> elements once at document root
    if (typeof document !== 'undefined' && document.body) {
      const host = document.createElement('div');
      host.id = 'luma-audio-pingpong-host';
      host.setAttribute('aria-hidden', 'true');
      host.style.position = 'fixed';
      host.style.width = '0';
      host.style.height = '0';
      host.style.opacity = '0';
      host.style.overflow = 'hidden';
      host.style.pointerEvents = 'none';
      host.style.bottom = '0';
      host.style.left = '0';
      host.appendChild(audioA);
      host.appendChild(audioB);
      const silentEl = createPersistentAudioElement('luma-silent-anchor');
      silentEl.loop = true;
      silentEl.volume = 0.01; // unmuted near-zero volume so iOS/Android keep the media session alive
      silentEl.src = getSilentWavUri();
      host.appendChild(silentEl);
      this.silentAnchorEl = silentEl;
      document.body.appendChild(host);
      this.hostContainer = host;
    }

    this.attachSlotListeners(0);
    this.attachSlotListeners(1);

    this.onVisibilityChange = () => {
      // NEVER pause playback when screen locks or tab goes into the background.
      const pausedByUser = this.isEffectivelyUserPaused();
      if (!pausedByUser && this.hasLoadedSrc) {
        this.startSilentAnchor();
        this.bindMediaActionHandlers();
        if (this.activeEngine === 'youtube') {
          this.setMediaSessionPlaybackState('playing');
          this.scheduleYouTubeResumeLoop();
        } else {
          const activeEl = this.getActiveEl();
          if (activeEl.paused && !activeEl.ended) {
            this.intendedPlaying = true;
            void activeEl.play().catch(() => {});
          }
        }
      }
      if (document.visibilityState === 'visible') {
        const cur = playbackClock.getTime();
        const dur = playbackClock.getDuration();
        this.syncMediaSessionPosition(cur, dur, true);
        this.bindMediaActionHandlers();
        if (!pausedByUser && this.hasLoadedSrc) {
          void this.requestWakeLock();
        }
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }
  }

  private startSilentAnchor(): void {
    const el = this.silentAnchorEl;
    if (!el || this.isUserPaused) return;
    try {
      if (el.paused) {
        el.volume = 0.01;
        void el.play().catch(() => {});
      }
    } catch {
      // safe noop
    }
  }

  private stopSilentAnchor(): void {
    const el = this.silentAnchorEl;
    if (!el) return;
    try {
      if (!el.paused) el.pause();
    } catch {
      // safe noop
    }
  }

  private clearYtResumeTimers(): void {
    if (this.ytResumeTimers.length === 0) return;
    for (const id of this.ytResumeTimers) clearTimeout(id);
    this.ytResumeTimers = [];
  }

  private isEffectivelyUserPaused(): boolean {
    return this.isUserPaused || Boolean(this.callbacks.getIsUserPaused?.());
  }

  private tryResumeYouTubeNow(target?: YTPlayerInstance | null): void {
    if (this.activeEngine !== 'youtube' || this.isEffectivelyUserPaused() || !this.ytReady) return;
    const player = target || this.ytPlayer;
    if (!player) return;
    try {
      const state = player.getPlayerState?.();
      const PS = window.YT?.PlayerState;
      if (!PS || (state !== PS.PLAYING && state !== PS.BUFFERING)) {
        this.startSilentAnchor();
        this.setMediaSessionPlaybackState('playing');
        player.playVideo();
      }
    } catch {
      // safe noop
    }
  }

  private scheduleYouTubeResumeLoop(target?: YTPlayerInstance | null): void {
    this.clearYtResumeTimers();
    if (this.activeEngine !== 'youtube' || this.isEffectivelyUserPaused()) return;
    const delays = [150, 450, 950];
    this.ytResumeTimers = delays.map((ms) =>
      window.setTimeout(() => {
        if (this.activeEngine !== 'youtube' || this.isEffectivelyUserPaused()) {
          this.clearYtResumeTimers();
          return;
        }
        this.tryResumeYouTubeNow(target);
      }, ms)
    );
  }

  private async requestWakeLock(): Promise<void> {
    if (typeof document === 'undefined' || document.visibilityState !== 'visible') return;
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
    if (this.wakeLock && !this.wakeLock.released) return;
    try {
      const sentinel = await navigator.wakeLock.request('screen');
      if (this.isUserPaused) {
        void sentinel.release().catch(() => {});
        return;
      }
      this.wakeLock = sentinel;
      sentinel.addEventListener('release', () => {
        if (this.wakeLock === sentinel) this.wakeLock = null;
      });
    } catch {
      // Screen Wake Lock unavailable or blocked — safe noop
    }
  }

  private releaseWakeLock(): void {
    const sentinel = this.wakeLock;
    this.wakeLock = null;
    if (sentinel && !sentinel.released) {
      void sentinel.release().catch(() => {});
    }
  }

  private getActiveEl(): HTMLAudioElement {
    return this.els[this.activeSlot];
  }

  private getStandbySlot(): 0 | 1 {
    return this.activeSlot === 0 ? 1 : 0;
  }

  private clearRecoveryTimers(): void {
    if (this.waitingTimerId !== null) {
      clearTimeout(this.waitingTimerId);
      this.waitingTimerId = null;
    }
    if (this.stalledTimerId !== null) {
      clearTimeout(this.stalledTimerId);
      this.stalledTimerId = null;
    }
  }

  private emitRecovery(reason: StreamRecoveryReason): void {
    if (!this.intendedPlaying || this.activeEngine !== 'html5') return;
    const now = performance.now();
    if (now - this.lastRecoveryEmitMs < 2000) return;
    this.lastRecoveryEmitMs = now;
    const savedTime = Math.max(0, this.getActiveEl().currentTime || this.lastCurrentTime || 0);
    if (this.callbacks.onRecoverNeeded) {
      this.callbacks.onRecoverNeeded(reason, savedTime);
    } else if (reason === 'error') {
      playbackClock.setPlaying(false);
      this.setMediaSessionPlaybackState('paused');
      this.callbacks.onError('Stream unavailable. Try another track.');
    }
  }

  private setMediaSessionPlaybackState(state: 'playing' | 'paused' | 'none'): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.playbackState = state;
    } catch {
      // safe noop
    }
  }

  /**
   * Bind MediaSession action handlers ONCE using stable wrapper closures reading
   * the latest `this.mediaHandlers` ref. Register each action in its own try/catch
   * so an unsupported optional action never blocks Next/Previous on mobile lock screens.
   */
  private bindMediaActionHandlers(force = false): void {
    if (this.mediaActionsBound && !force) return;
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const register = (action: MediaSessionAction, handler: MediaSessionActionHandler) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // unsupported action on this browser
      }
    };

    register('play', () => {
      this.isUserPaused = false;
      this.mediaHandlers?.onPlay();
    });
    register('pause', () => {
      this.isUserPaused = true;
      this.mediaHandlers?.onPause();
    });
    register('previoustrack', () => {
      this.mediaHandlers?.onPrev();
    });
    register('nexttrack', () => {
      this.mediaHandlers?.onNext();
    });
    register('seekto', (details) => {
      if (typeof details.seekTime === 'number' && Number.isFinite(details.seekTime)) {
        const clamped = Math.max(0, details.seekTime);
        this.mediaHandlers?.onSeek(clamped);
        this.syncMediaSessionPosition(clamped, playbackClock.getDuration(), true);
      }
    });
    register('seekbackward', (details) => {
      const cur = playbackClock.getTime();
      const target = Math.max(0, cur - (details.seekOffset || 10));
      this.mediaHandlers?.onSeek(target);
      this.syncMediaSessionPosition(target, playbackClock.getDuration(), true);
    });
    register('seekforward', (details) => {
      const cur = playbackClock.getTime();
      const target = cur + (details.seekOffset || 10);
      this.mediaHandlers?.onSeek(target);
      this.syncMediaSessionPosition(target, playbackClock.getDuration(), true);
    });
    this.mediaActionsBound = true;
  }

  private attachSlotListeners(slot: 0 | 1): void {
    const el = this.els[slot];

    el.addEventListener('timeupdate', () => {
      if (this.activeEngine !== 'html5' || this.activeSlot !== slot) return;
      this.clearRecoveryTimers();
      const cur = el.currentTime || 0;
      const dur = Number.isFinite(el.duration) ? el.duration : 0;
      if (cur > 0) this.lastCurrentTime = cur;
      playbackClock.sync(cur, dur);
      this.syncMediaSessionPosition(cur, dur, false);
      this.callbacks.onProgress?.(cur, dur);
    });

    el.addEventListener('loadedmetadata', () => {
      if (this.activeEngine !== 'html5' || this.activeSlot !== slot) return;
      const dur = Number.isFinite(el.duration) ? el.duration : 0;
      const cur = el.currentTime || 0;
      playbackClock.sync(cur, dur);
      this.syncMediaSessionPosition(cur, dur, true);
      this.bindMediaActionHandlers();
    });

    el.addEventListener('playing', () => {
      if (this.activeEngine !== 'html5' || this.activeSlot !== slot) return;
      this.clearRecoveryTimers();
      this.intendedPlaying = true;
      this.startSilentAnchor();
      playbackClock.setPlaying(true, 1.0);
      this.setMediaSessionPlaybackState('playing');
      this.bindMediaActionHandlers(true);
      void this.requestWakeLock();
      this.callbacks.onPlayStateChange(true);
    });

    el.addEventListener('canplay', () => {
      if (this.activeEngine !== 'html5' || this.activeSlot !== slot) return;
      this.clearRecoveryTimers();
    });

    el.addEventListener('play', () => {
      if (this.activeEngine !== 'html5' || this.activeSlot !== slot) {
        el.pause();
        return;
      }
      this.intendedPlaying = true;
      this.startSilentAnchor();
      playbackClock.setPlaying(true, 1.0);
      this.setMediaSessionPlaybackState('playing');
      this.callbacks.onPlayStateChange(true);
    });

    el.addEventListener('pause', () => {
      if (this.activeEngine !== 'html5' || this.activeSlot !== slot) return;
      this.clearRecoveryTimers();
      if (el.ended) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden' && !this.isUserPaused) {
        this.startSilentAnchor();
        return;
      }
      this.intendedPlaying = false;
      this.stopSilentAnchor();
      playbackClock.setPlaying(false);
      this.setMediaSessionPlaybackState('paused');
      this.callbacks.onPlayStateChange(false);
    });

    el.addEventListener('ended', () => {
      if (this.activeEngine !== 'html5' || this.activeSlot !== slot) return;
      this.clearRecoveryTimers();
      this.stopSilentAnchor();
      playbackClock.setPlaying(false);
      this.setMediaSessionPlaybackState('paused');
      this.callbacks.onEnded();
    });

    el.addEventListener('waiting', () => {
      if (this.activeEngine !== 'html5' || this.activeSlot !== slot || !this.intendedPlaying) return;
      if (this.waitingTimerId !== null) clearTimeout(this.waitingTimerId);
      this.waitingTimerId = window.setTimeout(() => {
        this.waitingTimerId = null;
        if (
          this.activeEngine === 'html5' &&
          this.activeSlot === slot &&
          this.intendedPlaying &&
          el.readyState < 3
        ) {
          this.emitRecovery('waiting');
        }
      }, 6000);
    });

    el.addEventListener('stalled', () => {
      if (this.activeEngine !== 'html5' || this.activeSlot !== slot || !this.intendedPlaying) return;
      if (this.stalledTimerId !== null) clearTimeout(this.stalledTimerId);
      this.stalledTimerId = window.setTimeout(() => {
        this.stalledTimerId = null;
        if (
          this.activeEngine === 'html5' &&
          this.activeSlot === slot &&
          this.intendedPlaying &&
          el.readyState < 3
        ) {
          this.emitRecovery('stalled');
        }
      }, 4500);
    });

    el.addEventListener('error', () => {
      if (this.activeEngine !== 'html5' || this.activeSlot !== slot || !el.src) return;
      this.clearRecoveryTimers();
      this.emitRecovery('error');
    });
  }

  private ensureYouTubeApi(): Promise<void> {
    if (this.ytPlayer && this.ytReady) return Promise.resolve();
    if (this.ytLoadingPromise) return this.ytLoadingPromise;
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return Promise.resolve();
    }

    this.ytLoadingPromise = new Promise<void>((resolve) => {
      const mountPlayer = () => {
        if (this.ytPlayer) {
          resolve();
          return;
        }
        try {
          if (!this.ytHostEl) {
            const existingHost = document.getElementById('luma-yt-fallback-host') as HTMLDivElement | null;
            if (existingHost) {
              this.ytHostEl = existingHost;
              this.ytHostOwned = false;
            } else {
              const host = document.createElement('div');
              host.id = 'luma-yt-fallback-host';
              host.setAttribute('aria-hidden', 'true');
              const inner = document.createElement('div');
              inner.id = 'luma-yt-fallback-frame';
              host.appendChild(inner);
              document.body.appendChild(host);
              this.ytHostEl = host;
              this.ytHostOwned = true;
            }
          }

          // Keep a tiny non-zero, non-hidden fixed box so browsers do not suspend the iframe
          this.ytHostEl.style.position = 'fixed';
          this.ytHostEl.style.width = '2px';
          this.ytHostEl.style.height = '2px';
          this.ytHostEl.style.opacity = '0.01';
          this.ytHostEl.style.pointerEvents = 'none';
          this.ytHostEl.style.bottom = '0';
          this.ytHostEl.style.right = '0';

          if (!this.ytHostEl.firstElementChild) {
            const inner = document.createElement('div');
            inner.id = 'luma-yt-fallback-frame';
            this.ytHostEl.appendChild(inner);
          }

          const targetEl = this.ytHostEl.firstElementChild as HTMLElement;
          if (!window.YT?.Player || !targetEl) {
            this.ytLoadingPromise = null;
            resolve();
            return;
          }

          this.ytPlayer = new window.YT.Player(targetEl, {
            host: 'https://www.youtube-nocookie.com',
            height: '2',
            width: '2',
            playerVars: {
              autoplay: 1,
              controls: 0,
              playsinline: 1,
              rel: 0,
              modestbranding: 1,
              disablekb: 1,
              fs: 0,
              origin: window.location.origin,
            },
            events: {
              onReady: () => {
                this.ytReady = true;
                const iframe = this.ytHostEl?.querySelector('iframe');
                if (iframe) {
                  iframe.style.width = '2px';
                  iframe.style.height = '2px';
                  iframe.style.display = 'block';
                }
                this.setInternalGain(this.muted ? 0 : this.volume, true);
                if (this.activeEngine === 'youtube' && this.pendingYtId) {
                  const vid = this.pendingYtId;
                  this.pendingYtId = null;
                  try {
                    this.ytPlayer?.loadVideoById(vid, this.lastCurrentTime || 0);
                    this.ytPlayer?.playVideo();
                    this.setMediaSessionPlaybackState('playing');
                    this.bindMediaActionHandlers(true);
                    this.startYtPoll();
                  } catch {
                    // safe noop
                  }
                }
                resolve();
              },
              onStateChange: (event: { data: number; target?: YTPlayerInstance }) => {
                if (this.activeEngine !== 'youtube' || !window.YT) return;
                const state = event.data;
                const PS = window.YT.PlayerState;
                if (state === PS.PLAYING) {
                  this.clearRecoveryTimers();
                  this.clearYtResumeTimers();
                  this.intendedPlaying = true;
                  this.startSilentAnchor();
                  const cur = this.ytPlayer?.getCurrentTime?.() || this.lastCurrentTime || 0;
                  const dur = this.ytPlayer?.getDuration?.() || 0;
                  if (cur > 0) this.lastCurrentTime = cur;
                  playbackClock.sync(cur, dur);
                  playbackClock.setPlaying(true, 1.0);
                  this.setMediaSessionPlaybackState('playing');
                  this.bindMediaActionHandlers();
                  void this.requestWakeLock();
                  this.startYtPoll();
                  this.callbacks.onPlayStateChange(true);
                } else if (state === PS.PAUSED) {
                  if (!this.isEffectivelyUserPaused()) {
                    // Accidental browser/OS pause (e.g. tab switch or minimize) — auto-resume after 150ms
                    if (typeof document !== 'undefined' && document.hidden) {
                      this.startSilentAnchor();
                      this.setMediaSessionPlaybackState('playing');
                      this.scheduleYouTubeResumeLoop(event.target || this.ytPlayer);
                      return;
                    }
                    this.startSilentAnchor();
                    this.setMediaSessionPlaybackState('playing');
                    this.scheduleYouTubeResumeLoop(event.target || this.ytPlayer);
                    return;
                  }
                  this.clearYtResumeTimers();
                  this.intendedPlaying = false;
                  this.stopYtPoll();
                  this.stopSilentAnchor();
                  playbackClock.setPlaying(false);
                  this.setMediaSessionPlaybackState('paused');
                  this.callbacks.onPlayStateChange(false);
                } else if (state === PS.ENDED) {
                  const cur = this.ytPlayer?.getCurrentTime?.() || this.lastCurrentTime || 0;
                  const dur = this.ytPlayer?.getDuration?.() || 0;
                  if (!this.isEffectivelyUserPaused() && dur > 5 && cur < dur - 3) {
                    // Premature OS-throttled ENDED while mid-track — auto-resume loop
                    this.startSilentAnchor();
                    this.setMediaSessionPlaybackState('playing');
                    this.scheduleYouTubeResumeLoop(event.target || this.ytPlayer);
                    return;
                  }
                  this.clearYtResumeTimers();
                  this.stopYtPoll();
                  this.stopSilentAnchor();
                  this.releaseWakeLock();
                  playbackClock.setPlaying(false);
                  this.setMediaSessionPlaybackState('paused');
                  this.callbacks.onEnded();
                }
              },
              onError: (event: { data?: number }) => {
                if (this.activeEngine !== 'youtube') return;
                this.stopYtPoll();
                this.intendedPlaying = false;
                playbackClock.setPlaying(false);
                this.setMediaSessionPlaybackState('paused');
                this.callbacks.onPlayStateChange(false);
                const code = event?.data;
                if (code === 101 || code === 150) {
                  this.callbacks.onError('This YouTube track blocks embedded playback. Try another version.');
                } else {
                  this.callbacks.onError('YouTube fallback failed to play this track.');
                }
              },
            },
          });
        } catch {
          this.ytLoadingPromise = null;
          resolve();
        }
      };

      if (window.YT?.Player) {
        mountPlayer();
        return;
      }

      const prevReady = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        prevReady?.();
        mountPlayer();
      };

      const existing = document.querySelector('script[src*="youtube.com/iframe_api"]');
      if (!existing) {
        const script = document.createElement('script');
        script.src = 'https://www.youtube.com/iframe_api';
        script.async = true;
        script.onerror = () => {
          this.ytLoadingPromise = null;
          resolve();
        };
        document.head.appendChild(script);
      }
    });

    return this.ytLoadingPromise;
  }

  private startYtPoll(): void {
    this.stopYtPoll();
    this.ytPollId = window.setInterval(() => {
      if (this.activeEngine === 'youtube' && this.ytPlayer && this.ytReady) {
        const cur = this.ytPlayer.getCurrentTime?.() || 0;
        const dur = this.ytPlayer.getDuration?.() || 0;
        if (cur > 0) this.lastCurrentTime = cur;
        playbackClock.sync(cur, dur);
        this.syncMediaSessionPosition(cur, dur, false);
        this.callbacks.onProgress?.(cur, dur);
      }
    }, 350);
  }

  private stopYtPoll(): void {
    if (this.ytPollId !== null) {
      clearInterval(this.ytPollId);
      this.ytPollId = null;
    }
  }

  private clearFade(): void {
    if (this.fadeRafId !== null) {
      cancelAnimationFrame(this.fadeRafId);
      this.fadeRafId = null;
    }
  }

  private setInternalGain(val: number, _immediate = false): void {
    const clamped = Math.max(0, Math.min(1, val));
    this.currentGain = clamped;
    this.els[this.activeSlot].volume = clamped;
    if (this.ytPlayer && this.ytReady) {
      try {
        this.ytPlayer.setVolume(Math.round(clamped * 100));
      } catch {
        // noop
      }
    }
  }

  /** Always-on silky ease-in ramp up to the user's current target volume (~250ms default). */
  public fadeIn(durationMs = 250): void {
    this.clearFade();
    const target = this.muted ? 0 : this.volume;
    if (target <= 0 || durationMs <= 0) {
      this.setInternalGain(target, true);
      return;
    }
    const startTime = performance.now();
    this.setInternalGain(0, true);
    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / durationMs);
      const eased = Math.sin(t * Math.PI * 0.5);
      this.setInternalGain(target * eased, true);
      if (t < 1) {
        this.fadeRafId = requestAnimationFrame(tick);
      } else {
        this.fadeRafId = null;
        this.setInternalGain(target, true);
      }
    };
    this.fadeRafId = requestAnimationFrame(tick);
  }

  /** Always-on silky ease-out ramp down to 0 (~200ms default). */
  public fadeOut(durationMs = 200): Promise<void> {
    this.clearFade();
    const start = this.muted ? 0 : Math.min(this.volume, Math.max(0.01, this.currentGain));
    if (this.muted || start <= 0 || durationMs <= 0) {
      this.setInternalGain(0, true);
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const startTime = performance.now();
      const tick = (now: number) => {
        const t = Math.min(1, (now - startTime) / durationMs);
        const eased = Math.cos(t * Math.PI * 0.5);
        this.setInternalGain(start * eased, true);
        if (t < 1) {
          this.fadeRafId = requestAnimationFrame(tick);
        } else {
          this.fadeRafId = null;
          this.setInternalGain(0, true);
          resolve();
        }
      };
      this.fadeRafId = requestAnimationFrame(tick);
    });
  }

  public stopInactiveEngines(next: 'html5' | 'youtube'): void {
    if (next === 'html5') {
      this.clearYtResumeTimers();
      this.stopYtPoll();
      this.pendingYtId = null;
      try {
        this.ytPlayer?.pauseVideo?.();
        this.ytPlayer?.stopVideo?.();
      } catch {
        // noop
      }
    } else {
      this.els[0].pause();
      this.els[1].pause();
    }
  }

  private revokeSlotBlob(slot: 0 | 1, nextUrl?: string): void {
    const oldBlob = this.slotBlobUrls[slot];
    if (oldBlob && oldBlob !== nextUrl) {
      try {
        URL.revokeObjectURL(oldBlob);
      } catch {
        // noop
      }
      this.slotBlobUrls[slot] = null;
    }
  }

  public preloadNext(trackId: string, url: string, options: { isBlobUrl?: boolean } = {}): void {
    if (!url) return;
    const standbySlot = this.getStandbySlot();
    if (
      this.preloaded &&
      this.preloaded.slot === standbySlot &&
      this.preloaded.trackId === trackId &&
      this.preloaded.url === url
    ) {
      return;
    }

    const standby = this.els[standbySlot];
    this.revokeSlotBlob(standbySlot, url);
    if (options.isBlobUrl) {
      this.slotBlobUrls[standbySlot] = url;
    }
    standby.playbackRate = 1.0;
    standby.src = url;
    standby.preload = 'auto';
    standby.load();
    this.preloaded = {
      slot: standbySlot,
      trackId,
      url,
      isBlobUrl: options.isBlobUrl,
    };
  }

  public isTrackPreloaded(trackId: string): boolean {
    return Boolean(this.preloaded && this.preloaded.trackId === trackId);
  }

  public activatePreloaded(
    trackId: string,
    options: { crossfadeMs?: number; startAt?: number } = {}
  ): boolean {
    if (!this.preloaded || this.preloaded.trackId !== trackId) return false;
    const nextSlot = this.preloaded.slot;
    const nextEl = this.els[nextSlot];
    if (!nextEl.src) return false;

    const preloadedUrl = this.preloaded.url;
    const isBlobPreload = Boolean(this.preloaded.isBlobUrl);
    const isHiddenBackground =
      typeof document !== 'undefined' && document.visibilityState === 'hidden';

    const prevSlot = this.activeSlot;
    const prevEl = this.els[prevSlot];

    this.clearFade();
    this.clearRecoveryTimers();
    this.activeEngine = 'html5';
    this.callbacks.onEngineChange?.('html5');
    this.stopInactiveEngines('html5');
    this.preloaded = null;
    this.hasLoadedSrc = true;
    this.activeTrackId = trackId;
    this.activeSrcUrl = preloadedUrl;
    this.isUserPaused = false;
    this.intendedPlaying = true;
    this.lastCurrentTime = options.startAt || 0;
    void this.requestWakeLock();

    // When screen is locked or app is backgrounded, reuse the currently active <audio> element
    // so mobile browsers never drop audio focus / MediaSession token by swapping elements.
    if (isHiddenBackground) {
      this.revokeSlotBlob(prevSlot, preloadedUrl);
      if (isBlobPreload) this.slotBlobUrls[prevSlot] = preloadedUrl;
      prevEl.playbackRate = 1.0;
      prevEl.src = preloadedUrl;
      prevEl.preload = 'auto';
      if (typeof options.startAt === 'number' && options.startAt > 0) {
        try {
          prevEl.currentTime = options.startAt;
        } catch {
          // noop
        }
      }
      this.setInternalGain(this.muted ? 0 : this.volume, true);
      playbackClock.sync(options.startAt || 0, Number.isFinite(prevEl.duration) ? prevEl.duration : 0);
      this.bindMediaActionHandlers();
      const bgPlay = prevEl.play();
      if (bgPlay && typeof bgPlay.catch === 'function') {
        bgPlay.catch(() => this.emitRecovery('error'));
      }
      return true;
    }

    this.activeSlot = nextSlot;
    nextEl.playbackRate = 1.0;

    if (prevSlot !== nextSlot) {
      try {
        prevEl.pause();
      } catch {
        // noop
      }
    }

    if (typeof options.startAt === 'number' && options.startAt > 0) {
      try {
        nextEl.currentTime = options.startAt;
      } catch {
        // noop
      }
    }
    if (options.crossfadeMs) {
      this.fadeIn(options.crossfadeMs);
    } else {
      this.setInternalGain(this.muted ? 0 : this.volume, true);
    }

    playbackClock.sync(options.startAt || 0, Number.isFinite(nextEl.duration) ? nextEl.duration : 0);
    this.bindMediaActionHandlers();
    const playPromise = nextEl.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        this.emitRecovery('error');
      });
    }
    return true;
  }

  public async loadAndPlay(
    source: 'html5' | 'youtube',
    srcOrId: string,
    options: {
      trackId?: string;
      startAt?: number;
      crossfadeMs?: number;
      isBlobUrl?: boolean;
      isRecovery?: boolean;
    } = {}
  ): Promise<void> {
    const startAt = options.startAt || 0;

    // Instant resume safeguard: never reset audio.src or currentTime when resuming the exact same loaded track
    if (
      source === 'html5' &&
      !options.isRecovery &&
      options.trackId &&
      this.activeEngine === 'html5' &&
      this.hasLoadedSrc &&
      this.activeTrackId === options.trackId &&
      this.getActiveEl().src
    ) {
      this.isUserPaused = false;
      this.intendedPlaying = true;
      void this.requestWakeLock();
      if (options.crossfadeMs) {
        this.fadeIn(options.crossfadeMs);
      } else {
        this.setInternalGain(this.muted ? 0 : this.volume, true);
      }
      this.bindMediaActionHandlers();
      await this.getActiveEl().play().catch(() => {});
      return;
    }

    // Instant resume safeguard for YouTube fallback as well
    if (
      source === 'youtube' &&
      !options.isRecovery &&
      options.trackId &&
      this.activeEngine === 'youtube' &&
      this.hasLoadedSrc &&
      this.activeTrackId === options.trackId &&
      this.ytPlayer &&
      this.ytReady
    ) {
      this.isUserPaused = false;
      this.intendedPlaying = true;
      void this.requestWakeLock();
      if (options.crossfadeMs) {
        this.fadeIn(options.crossfadeMs);
      } else {
        this.setInternalGain(this.muted ? 0 : this.volume, true);
      }
      this.bindMediaActionHandlers();
      this.ytPlayer.playVideo();
      this.startYtPoll();
      return;
    }

    this.clearFade();
    this.clearRecoveryTimers();

    this.activeEngine = source;
    this.callbacks.onEngineChange?.(source);
    this.stopInactiveEngines(source);
    if (options.trackId !== undefined) this.activeTrackId = options.trackId;
    this.activeSrcUrl = source === 'html5' ? srcOrId : null;
    this.isUserPaused = false;
    this.intendedPlaying = true;
    this.lastCurrentTime = startAt;
    playbackClock.sync(startAt, 0);
    void this.requestWakeLock();

    if (source === 'html5') {
      const slot = this.activeSlot;
      const el = this.els[slot];
      this.els[this.getStandbySlot()].pause();

      this.revokeSlotBlob(slot, srcOrId);
      if (options.isBlobUrl) {
        this.slotBlobUrls[slot] = srcOrId;
      }

      el.playbackRate = 1.0;
      el.src = srcOrId;
      el.preload = 'auto';
      this.hasLoadedSrc = true;
      if (startAt > 0 && options.isRecovery) {
        // Wait for loadedmetadata / canplay before seeking and resuming so restored position sticks reliably
        await new Promise<void>((resolve) => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            el.removeEventListener('loadedmetadata', onReady);
            el.removeEventListener('canplay', onReady);
            el.removeEventListener('error', finish);
            clearTimeout(timer);
            resolve();
          };
          const onReady = () => {
            try {
              const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : startAt;
              const target = Math.max(0, Math.min(startAt, dur > 0.5 ? dur - 0.5 : dur));
              if (Math.abs((el.currentTime || 0) - target) > 0.5) {
                el.currentTime = target;
              }
            } catch {
              // noop
            }
            finish();
          };
          const timer = window.setTimeout(finish, 4000);
          el.addEventListener('loadedmetadata', onReady, { once: true });
          el.addEventListener('canplay', onReady, { once: true });
          el.addEventListener('error', finish, { once: true });
          el.load();
          if (el.readyState >= 1) onReady();
        });
      } else if (startAt > 0) {
        const seekOnce = () => {
          try {
            if (Math.abs(el.currentTime - startAt) > 0.5) {
              el.currentTime = startAt;
            }
          } catch {
            // noop
          }
          el.removeEventListener('loadedmetadata', seekOnce);
        };
        el.addEventListener('loadedmetadata', seekOnce);
        try {
          el.currentTime = startAt;
        } catch {
          // wait for loadedmetadata
        }
      }
      if (options.crossfadeMs) {
        this.fadeIn(options.crossfadeMs);
      } else {
        this.setInternalGain(this.muted ? 0 : this.volume, true);
      }
      this.setMediaSessionPlaybackState('playing');
      this.bindMediaActionHandlers(true);
      try {
        await el.play();
      } catch {
        if (!options.isRecovery) {
          this.callbacks.onError('Tap Play to start audio playback.');
        }
      }
    } else {
      this.hasLoadedSrc = true;
      this.pendingYtId = srcOrId;
      this.startSilentAnchor();
      this.setMediaSessionPlaybackState('playing');
      this.bindMediaActionHandlers(true);
      this.callbacks.onFallbackIframeActive?.();
      await this.ensureYouTubeApi();
      if (this.activeEngine !== 'youtube') return;
      if (this.ytPlayer && this.ytReady) {
        this.pendingYtId = null;
        this.ytPlayer.loadVideoById(srcOrId, startAt);
        this.ytPlayer.playVideo();
        this.startSilentAnchor();
        if (options.crossfadeMs) {
          this.fadeIn(options.crossfadeMs);
        } else {
          this.setInternalGain(this.muted ? 0 : this.volume, true);
        }
        this.setMediaSessionPlaybackState('playing');
        this.bindMediaActionHandlers(true);
        this.startYtPoll();
      }
    }
  }

  public hasActiveSource(): boolean {
    if (this.activeEngine === 'youtube') return Boolean(this.ytPlayer && this.ytReady);
    return this.hasLoadedSrc && Boolean(this.getActiveEl().src);
  }

  public hasLoadedTrack(trackId: string): boolean {
    if (!trackId || !this.hasLoadedSrc || this.activeTrackId !== trackId) return false;
    if (this.activeEngine === 'youtube') return Boolean(this.ytPlayer && this.ytReady);
    return Boolean(this.getActiveEl().src);
  }

  public getActiveTrackId(): string | null {
    return this.activeTrackId;
  }

  public getActiveStreamUrl(): string | null {
    return this.activeSrcUrl;
  }

  public getLastCurrentTime(): number {
    return this.lastCurrentTime;
  }

  public async play(): Promise<void> {
    this.isUserPaused = false;
    this.intendedPlaying = true;
    this.startSilentAnchor();
    void this.requestWakeLock();
    if (this.activeEngine === 'html5') {
      this.stopInactiveEngines('html5');
      this.getActiveEl().playbackRate = 1.0;
      await this.getActiveEl().play().catch(() => {});
    } else if (this.ytPlayer && this.ytReady) {
      this.stopInactiveEngines('youtube');
      this.ytPlayer.playVideo();
      this.startYtPoll();
    }
    this.bindMediaActionHandlers();
  }

  public pause(): void {
    this.isUserPaused = true;
    this.intendedPlaying = false;
    this.clearYtResumeTimers();
    this.releaseWakeLock();
    this.clearRecoveryTimers();
    this.stopSilentAnchor();
    if (this.activeEngine === 'html5') {
      this.getActiveEl().pause();
    } else if (this.ytPlayer && this.ytReady) {
      this.ytPlayer.pauseVideo();
      this.stopYtPoll();
    }
    playbackClock.setPlaying(false);
    this.setMediaSessionPlaybackState('paused');
  }

  public seek(seconds: number): void {
    const safe = Math.max(0, seconds);
    if (this.activeEngine === 'html5') {
      const el = this.getActiveEl();
      const dur = Number.isFinite(el.duration) ? el.duration : safe;
      const clamped = Math.min(safe, dur);
      el.currentTime = clamped;
      this.lastCurrentTime = clamped;
      const reportedDur = Number.isFinite(el.duration) ? el.duration : 0;
      playbackClock.sync(clamped, reportedDur);
      this.syncMediaSessionPosition(clamped, reportedDur, true);
    } else if (this.ytPlayer && this.ytReady) {
      this.ytPlayer.seekTo(safe, true);
      this.lastCurrentTime = safe;
      const reportedDur = this.ytPlayer.getDuration?.() || 0;
      playbackClock.sync(safe, reportedDur);
      this.syncMediaSessionPosition(safe, reportedDur, true);
    }
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (!this.muted) {
      this.setInternalGain(this.volume);
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.setInternalGain(muted ? 0 : this.volume);
  }

  public supportsAudioOutputSelection(): boolean {
    if (isAndroidNative) return false;
    if (typeof window === 'undefined' || typeof HTMLMediaElement === 'undefined') return false;
    return typeof (HTMLMediaElement.prototype as HTMLMediaElement & { setSinkId?: unknown }).setSinkId === 'function';
  }

  public getAudioOutputDeviceId(): string {
    return this.preferredSinkId;
  }

  public async setAudioOutputDevice(
    deviceId: string
  ): Promise<{ ok: boolean; reason?: 'unsupported' | 'youtube' | 'error'; message?: string }> {
    this.preferredSinkId = deviceId;
    if (!this.supportsAudioOutputSelection()) {
      return {
        ok: false,
        reason: 'unsupported',
        message: isAndroidNative
          ? "Use your phone's Bluetooth / Media Output panel to switch audio devices."
          : 'Output switching requires Chromium (Chrome/Edge) or the desktop app.',
      };
    }

    type SinkAudioEl = HTMLAudioElement & { setSinkId: (id: string) => Promise<void> };
    const sinkTarget = deviceId === 'default' ? '' : deviceId;
    let applied = false;
    let lastError: string | undefined;

    for (const el of this.els) {
      try {
        await (el as SinkAudioEl).setSinkId(sinkTarget);
        applied = true;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
    }

    if (this.activeEngine === 'youtube') {
      return {
        ok: false,
        reason: 'youtube',
        message:
          'Output switching requires a direct audio stream (not YouTube iframe) or the native app. Your selection will apply to the next direct track.',
      };
    }

    if (!applied) {
      return {
        ok: false,
        reason: 'error',
        message: lastError || 'Could not switch audio output device.',
      };
    }
    return { ok: true };
  }

  private syncMediaSessionPosition(position: number, duration: number, force = false): void {
    if (
      typeof navigator === 'undefined' ||
      !('mediaSession' in navigator) ||
      typeof navigator.mediaSession.setPositionState !== 'function'
    ) {
      return;
    }
    const now = performance.now();
    if (!force && now - this.lastMediaPosSyncMs < 1000) return;
    if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(position)) return;
    this.lastMediaPosSyncMs = now;
    try {
      navigator.mediaSession.setPositionState({
        duration,
        playbackRate: 1,
        position: Math.max(0, Math.min(duration, position)),
      });
    } catch {
      // Unsupported positionState values — safe noop
    }
  }

  public setMediaHandlers(handlers: MediaSessionHandlers): void {
    this.mediaHandlers = handlers;
    this.bindMediaActionHandlers();
  }

  public updateMediaMetadataOnly(track: Track | null, playing: boolean): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    if (!track) {
      navigator.mediaSession.metadata = null;
      this.setMediaSessionPlaybackState('none');
      return;
    }
    try {
      const cleanTitle = cleanMediaMetadataText(track.title) || track.title || 'Unknown Title';
      const cleanArtist = cleanMediaMetadataText(track.artist) || track.artist || 'Unknown Artist';
      const rawAlbum =
        track.album && track.album !== 'YouTube' && track.album !== 'YouTube Music'
          ? cleanMediaMetadataText(track.album)
          : '';
      navigator.mediaSession.metadata = new MediaMetadata({
        title: cleanTitle,
        artist: cleanArtist,
        album: rawAlbum || 'Luma',
        artwork: buildMediaArtworkList(track.artwork),
      });
      this.setMediaSessionPlaybackState(playing ? 'playing' : 'paused');
      this.bindMediaActionHandlers(true);
      this.syncMediaSessionPosition(
        playbackClock.getTime(),
        playbackClock.getDuration() || track.duration || 0,
        true
      );
    } catch {
      // safe noop
    }
  }

  public updateMediaSession(
    track: Track | null,
    playing: boolean,
    handlers: MediaSessionHandlers
  ): void {
    this.mediaHandlers = handlers;
    this.updateMediaMetadataOnly(track, playing);
  }

  public getCurrentEngine(): 'html5' | 'youtube' {
    return this.activeEngine;
  }

  public destroy(): void {
    this.isUserPaused = true;
    this.releaseWakeLock();
    this.clearFade();
    this.clearRecoveryTimers();
    this.clearYtResumeTimers();
    this.stopYtPoll();
    this.stopSilentAnchor();
    this.els[0].pause();
    this.els[1].pause();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
    }
    this.revokeSlotBlob(0);
    this.revokeSlotBlob(1);
    if (this.hostContainer && this.hostContainer.parentNode) {
      this.hostContainer.parentNode.removeChild(this.hostContainer);
      this.hostContainer = null;
    }
    if (this.ytHostOwned && this.ytHostEl && this.ytHostEl.parentNode) {
      this.ytHostEl.parentNode.removeChild(this.ytHostEl);
    }
    this.ytHostEl = null;
    this.ytHostOwned = false;
  }
}
