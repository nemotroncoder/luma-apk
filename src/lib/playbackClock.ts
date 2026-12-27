type ClockListener = (currentTime: number, duration: number) => void;

/**
 * Isolated external clock for playback progress updates.
 * Allows scrubbers, time labels, and synced lyrics to update smoothly at 60fps
 * WITHOUT triggering re-renders on the root App, Sidebar, or Track lists.
 */
class PlaybackClock {
  private currentTime = 0;
  private duration = 0;
  private listeners = new Set<ClockListener>();
  private rafId: number | null = null;
  private lastEmitTime = 0;
  private isPlaying = false;
  private lastAnchorTime = 0;
  private lastAnchorPerf = 0;
  private rate = 1;

  public subscribe(fn: ClockListener): () => void {
    this.listeners.add(fn);
    fn(this.currentTime, this.duration);
    return () => {
      this.listeners.delete(fn);
    };
  }

  public getTime(): number {
    return this.currentTime;
  }

  public getDuration(): number {
    return this.duration;
  }

  public setPlaying(playing: boolean, rate = this.rate): void {
    this.isPlaying = playing;
    this.rate = rate;
    this.lastAnchorTime = this.currentTime;
    this.lastAnchorPerf = performance.now();
    if (playing) {
      this.startLoop();
    } else {
      this.stopLoop();
      this.emit(true);
    }
  }

  public setRate(rate: number): void {
    this.lastAnchorTime = this.currentTime;
    this.lastAnchorPerf = performance.now();
    this.rate = rate;
  }

  public sync(current: number, duration: number): void {
    this.currentTime = Number.isFinite(current) ? Math.max(0, current) : 0;
    if (Number.isFinite(duration) && duration > 0) {
      this.duration = duration;
    }
    this.lastAnchorTime = this.currentTime;
    this.lastAnchorPerf = performance.now();
    this.emit(true);
  }

  public reset(duration = 0): void {
    this.currentTime = 0;
    this.duration = duration;
    this.lastAnchorTime = 0;
    this.lastAnchorPerf = performance.now();
    this.emit(true);
  }

  private startLoop(): void {
    if (this.rafId !== null) return;
    const tick = () => {
      if (!this.isPlaying) {
        this.rafId = null;
        return;
      }
      const elapsedSec = ((performance.now() - this.lastAnchorPerf) / 1000) * this.rate;
      const estimated = this.lastAnchorTime + elapsedSec;
      this.currentTime = this.duration > 0 ? Math.min(this.duration, estimated) : estimated;
      this.emit(false);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private emit(force: boolean): void {
    const now = performance.now();
    // Throttle React listener fan-out smoothly (~12–15fps is visually butter-smooth for scrubbers & lyrics while keeping CPU ultra-low)
    if (!force && now - this.lastEmitTime < 80) return;
    this.lastEmitTime = now;
    for (const listener of this.listeners) {
      listener(this.currentTime, this.duration);
    }
  }
}

export const playbackClock = new PlaybackClock();
