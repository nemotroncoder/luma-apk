import { Play } from 'lucide-react';
import type { PlayEvent, TasteProfile, Track } from '../../types/music';
import { Artwork } from '../Artwork';

interface StatsViewProps {
  history: PlayEvent[];
  tasteProfile: TasteProfile;
  onPlayTrack: (track: Track) => void;
  onArtistClick: (artistName: string) => void;
}

export function StatsView({ history, tasteProfile, onPlayTrack, onArtistClick }: StatsViewProps) {
  const totalSeconds = history.reduce((sum, ev) => sum + (ev.durationPlayed || ev.trackDuration || 0), 0);
  const totalMinutes = Math.round(totalSeconds / 60);

  // Top 5 Artists
  const artistCounts = new Map<string, { name: string; plays: number; artwork: string }>();
  for (const ev of history) {
    const primary = ev.artist.split(',')[0].trim();
    const cur = artistCounts.get(primary);
    if (cur) cur.plays += 1;
    else artistCounts.set(primary, { name: primary, plays: 1, artwork: ev.artwork });
  }
  const topArtists = Array.from(artistCounts.values())
    .sort((a, b) => b.plays - a.plays)
    .slice(0, 5);

  // Top Tracks
  const trackCounts = new Map<string, { track: Track; plays: number }>();
  for (const ev of history) {
    const cur = trackCounts.get(ev.trackId);
    if (cur) cur.plays += 1;
    else trackCounts.set(ev.trackId, { track: ev.track, plays: 1 });
  }
  const topTracks = Array.from(trackCounts.values())
    .sort((a, b) => b.plays - a.plays)
    .slice(0, 5);

  // Peak listening hour
  const hours = new Array(24).fill(0) as number[];
  for (const ev of history) {
    hours[new Date(ev.timestamp).getHours()] += 1;
  }
  const maxHourVal = Math.max(1, ...hours);
  const peakHourIdx = hours.indexOf(Math.max(...hours));
  const formatHour = (h: number) => {
    if (h === 0) return '12 AM';
    if (h < 12) return `${h} AM`;
    if (h === 12) return '12 PM';
    return `${h - 12} PM`;
  };

  // Most Active Day of week
  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const dayCounts = new Array(7).fill(0) as number[];
  for (const ev of history) {
    dayCounts[new Date(ev.timestamp).getDay()] += 1;
  }
  const mostActiveDayIdx = dayCounts.indexOf(Math.max(...dayCounts));
  const mostActiveDay = history.length > 0 ? dayNames[mostActiveDayIdx] : '—';

  // Current Listening Streak (consecutive calendar days ending today or yesterday)
  const dayKey = (ts: number) => {
    const d = new Date(ts);
    return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  };
  const uniqueDays = new Set(history.map((ev) => dayKey(ev.timestamp)));
  let streakDays = 0;
  if (uniqueDays.size > 0) {
    const cursor = new Date();
    if (!uniqueDays.has(dayKey(cursor.getTime()))) {
      cursor.setDate(cursor.getDate() - 1);
    }
    while (uniqueDays.has(dayKey(cursor.getTime()))) {
      streakDays += 1;
      cursor.setDate(cursor.getDate() - 1);
    }
  }

  // Top Taste Genres
  const topGenres = Object.entries(tasteProfile.genres)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4);

  return (
    <div className="space-y-8 pb-10">
      <header>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-white">
          Wrapped & Stats
        </h1>
        <p className="text-sm text-zinc-400 mt-1">
          Live, real-time summary of your listening habits — updates as you play.
        </p>
      </header>

      {/* Summary KPI Row */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="glass-subtle rounded-2xl p-5 luma-press">
          <div className="text-xs text-zinc-400">Minutes Listened</div>
          <div className="font-display text-3xl sm:text-4xl font-semibold text-white mt-2 tabular-nums">
            {totalMinutes}
          </div>
          <div className="text-xs text-zinc-500 mt-1 tabular-nums">{history.length} total plays logged</div>
        </div>
        <div className="glass-subtle rounded-2xl p-5 luma-press">
          <div className="text-xs text-zinc-400">Current Streak</div>
          <div className="font-display text-3xl sm:text-4xl font-semibold text-white mt-2 tabular-nums">
            {streakDays} {streakDays === 1 ? 'day' : 'days'}
          </div>
          <div className="text-xs text-zinc-500 mt-1">Consecutive listening</div>
        </div>
        <div className="glass-subtle rounded-2xl p-5 luma-press">
          <div className="text-xs text-zinc-400">Peak Hour</div>
          <div className="font-display text-3xl sm:text-4xl font-semibold text-white mt-2 tabular-nums">
            {history.length > 0 ? formatHour(peakHourIdx) : '—'}
          </div>
          <div className="text-xs text-zinc-500 mt-1">Most active hour</div>
        </div>
        <div className="glass-subtle rounded-2xl p-5 luma-press">
          <div className="text-xs text-zinc-400">Most Active Day</div>
          <div className="font-display text-2xl sm:text-3xl font-semibold text-white mt-2 truncate">
            {mostActiveDay}
          </div>
          <div className="text-xs text-zinc-500 mt-1 truncate">
            {topGenres[0] ? `Top genre · ${topGenres[0][0]}` : `${artistCounts.size} unique artists`}
          </div>
        </div>
      </section>

      {/* 24-Hour Rhythm Distribution */}
      <section className="glass-subtle rounded-3xl p-6">
        <div className="flex items-center justify-between mb-5">
          <h2 className="font-display text-lg font-semibold text-white">Listening Rhythm</h2>
          <span className="text-xs text-zinc-400">By hour of day</span>
        </div>
        <div className="grid grid-cols-12 sm:grid-cols-24 gap-1 items-end h-28">
          {hours.map((val, h) => {
            const pct = history.length > 0 ? Math.max(6, (val / maxHourVal) * 100) : 8;
            const isPeak = history.length > 0 && h === peakHourIdx;
            return (
              <div key={h} className="flex flex-col items-center justify-end h-full gap-1.5" title={`${formatHour(h)}: ${val} plays`}>
                <div
                  className={`w-full rounded-t-sm transition-all duration-300 ${
                    isPeak ? 'bg-white' : val > 0 ? 'bg-white/35' : 'bg-white/10'
                  }`}
                  style={{ height: `${pct}%` }}
                />
              </div>
            );
          })}
        </div>
        <div className="flex justify-between text-[11px] text-zinc-500 mt-2 tabular-nums">
          <span>12 AM</span>
          <span>6 AM</span>
          <span>12 PM</span>
          <span>6 PM</span>
          <span>11 PM</span>
        </div>
      </section>

      {history.length === 0 ? (
        <div className="glass-subtle rounded-2xl p-10 text-center text-sm text-zinc-400">
          Play a few tracks and your Top Artists, Top Songs, and Listening Rhythm will populate here automatically.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Top 5 Artists */}
          <section className="glass-subtle rounded-3xl p-6 space-y-4">
            <h2 className="font-display text-lg font-semibold text-white">Top 5 Artists</h2>
            <div className="space-y-3">
              {topArtists.map((a, idx) => (
                <button
                  key={a.name}
                  type="button"
                  onClick={() => onArtistClick(a.name)}
                  className="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-white/[0.06] text-left transition-colors"
                >
                  <span className="w-5 text-xs text-zinc-400 tabular-nums">{idx + 1}</span>
                  <Artwork src={a.artwork} alt={a.name} className="w-11 h-11" rounded="rounded-full" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-white truncate">{a.name}</div>
                    <div className="text-xs text-zinc-400 tabular-nums">
                      {a.plays} {a.plays === 1 ? 'play' : 'plays'}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </section>

          {/* Top 5 Tracks */}
          <section className="glass-subtle rounded-3xl p-6 space-y-4">
            <h2 className="font-display text-lg font-semibold text-white">Top Tracks</h2>
            <div className="space-y-3">
              {topTracks.map(({ track, plays }, idx) => (
                <button
                  key={track.id}
                  type="button"
                  onClick={() => onPlayTrack(track)}
                  className="group w-full flex items-center gap-3 p-2 rounded-xl hover:bg-white/[0.06] text-left transition-colors"
                >
                  <span className="w-5 text-xs text-zinc-400 tabular-nums">{idx + 1}</span>
                  <Artwork src={track.artwork} alt={track.title} className="w-11 h-11" rounded="rounded-lg" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-white truncate">{track.title}</div>
                    <div className="text-xs text-zinc-400 truncate tabular-nums">
                      {track.artist} · {plays} {plays === 1 ? 'play' : 'plays'}
                    </div>
                  </div>
                  <Play className="w-4 h-4 text-zinc-500 group-hover:text-white shrink-0" />
                </button>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
