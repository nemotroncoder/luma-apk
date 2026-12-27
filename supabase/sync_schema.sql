-- =============================================================================
-- Luma Cross-Device Cloud Sync Schema (Single Source of Truth)
-- Run this script once in the Supabase SQL Editor.
-- Every table is protected with strict Row Level Security scoped to auth.uid().
-- =============================================================================

-- 1. Listening Events (every completed play or early skip, ordered by played_at)
create table if not exists public.listening_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  track_id text not null,
  title text not null,
  artist text not null,
  artwork text not null default '',
  genre text not null default 'Music',
  duration_played double precision not null default 0,
  track_duration double precision not null default 0,
  completed boolean not null default false,
  skipped_early boolean not null default false,
  track_json jsonb,
  played_at timestamptz not null default now()
);

create index if not exists listening_events_user_played_idx
  on public.listening_events (user_id, played_at desc);
create index if not exists listening_events_user_track_idx
  on public.listening_events (user_id, track_id);

alter table public.listening_events enable row level security;

drop policy if exists "Users read own listening_events" on public.listening_events;
create policy "Users read own listening_events"
  on public.listening_events for select
  using (auth.uid() = user_id);

drop policy if exists "Users insert own listening_events" on public.listening_events;
create policy "Users insert own listening_events"
  on public.listening_events for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users update own listening_events" on public.listening_events;
create policy "Users update own listening_events"
  on public.listening_events for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users delete own listening_events" on public.listening_events;
create policy "Users delete own listening_events"
  on public.listening_events for delete
  using (auth.uid() = user_id);

-- 2. Aggregated User Top Tracks (single source of truth for Top Tracks & Top Artists)
create table if not exists public.user_top_tracks (
  user_id uuid not null references auth.users(id) on delete cascade,
  track_id text not null,
  title text not null,
  artist text not null,
  artwork text not null default '',
  genre text not null default 'Music',
  play_count integer not null default 0,
  skip_count integer not null default 0,
  total_seconds double precision not null default 0,
  last_played_at timestamptz not null default now(),
  track_json jsonb,
  primary key (user_id, track_id)
);

create index if not exists user_top_tracks_rank_idx
  on public.user_top_tracks (user_id, play_count desc, total_seconds desc, last_played_at desc);

alter table public.user_top_tracks enable row level security;

drop policy if exists "Users read own user_top_tracks" on public.user_top_tracks;
create policy "Users read own user_top_tracks"
  on public.user_top_tracks for select
  using (auth.uid() = user_id);

drop policy if exists "Users insert own user_top_tracks" on public.user_top_tracks;
create policy "Users insert own user_top_tracks"
  on public.user_top_tracks for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users update own user_top_tracks" on public.user_top_tracks;
create policy "Users update own user_top_tracks"
  on public.user_top_tracks for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users delete own user_top_tracks" on public.user_top_tracks;
create policy "Users delete own user_top_tracks"
  on public.user_top_tracks for delete
  using (auth.uid() = user_id);

-- 3. Active Playback & Queue State (resume across devices)
create table if not exists public.user_playback_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  current_track jsonb,
  current_index integer not null default -1,
  progress_seconds double precision not null default 0,
  queue jsonb not null default '[]'::jsonb,
  shuffle boolean not null default false,
  repeat_mode text not null default 'off' check (repeat_mode in ('off', 'all', 'one')),
  updated_at timestamptz not null default now()
);

alter table public.user_playback_state enable row level security;

drop policy if exists "Users read own user_playback_state" on public.user_playback_state;
create policy "Users read own user_playback_state"
  on public.user_playback_state for select
  using (auth.uid() = user_id);

drop policy if exists "Users insert own user_playback_state" on public.user_playback_state;
create policy "Users insert own user_playback_state"
  on public.user_playback_state for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users update own user_playback_state" on public.user_playback_state;
create policy "Users update own user_playback_state"
  on public.user_playback_state for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users delete own user_playback_state" on public.user_playback_state;
create policy "Users delete own user_playback_state"
  on public.user_playback_state for delete
  using (auth.uid() = user_id);

-- 4. User Library (liked tracks, ordered custom playlists, followed artists)
create table if not exists public.user_library (
  user_id uuid primary key references auth.users(id) on delete cascade,
  liked_tracks jsonb not null default '[]'::jsonb,
  playlists jsonb not null default '[]'::jsonb,
  followed_artists jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.user_library enable row level security;

drop policy if exists "Users read own user_library" on public.user_library;
create policy "Users read own user_library"
  on public.user_library for select
  using (auth.uid() = user_id);

drop policy if exists "Users insert own user_library" on public.user_library;
create policy "Users insert own user_library"
  on public.user_library for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users update own user_library" on public.user_library;
create policy "Users update own user_library"
  on public.user_library for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users delete own user_library" on public.user_library;
create policy "Users delete own user_library"
  on public.user_library for delete
  using (auth.uid() = user_id);

-- 5. Audio, EQ & Lyrics Preferences
create table if not exists public.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Listener',
  active_eq_id text not null default 'flat',
  eq_bands jsonb not null default '[0,0,0,0,0]'::jsonb,
  eq_bypassed boolean not null default false,
  custom_eq_presets jsonb not null default '[]'::jsonb,
  auto_eq boolean not null default true,
  lyrics_sync_mode text not null default 'synced' check (lyrics_sync_mode in ('synced', 'plain')),
  audio_quality text not null default 'high' check (audio_quality in ('auto', 'high', 'normal')),
  autoplay_enabled boolean not null default true,
  crossfade_seconds integer not null default 3,
  private_session boolean not null default false,
  offline_mode boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.user_preferences enable row level security;

drop policy if exists "Users read own user_preferences" on public.user_preferences;
create policy "Users read own user_preferences"
  on public.user_preferences for select
  using (auth.uid() = user_id);

drop policy if exists "Users insert own user_preferences" on public.user_preferences;
create policy "Users insert own user_preferences"
  on public.user_preferences for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users update own user_preferences" on public.user_preferences;
create policy "Users update own user_preferences"
  on public.user_preferences for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users delete own user_preferences" on public.user_preferences;
create policy "Users delete own user_preferences"
  on public.user_preferences for delete
  using (auth.uid() = user_id);

-- 6. Per-User, Per-Track Lyrics Sync Offsets (-60s to +60s in ms)
create table if not exists public.user_lyrics_offsets (
  user_id uuid not null references auth.users(id) on delete cascade,
  track_key text not null,
  track_id text not null,
  youtube_id text,
  offset_ms integer not null default 0 check (offset_ms >= -60000 and offset_ms <= 60000),
  updated_at timestamptz not null default now(),
  primary key (user_id, track_key)
);

create index if not exists user_lyrics_offsets_user_idx
  on public.user_lyrics_offsets (user_id, updated_at desc);

alter table public.user_lyrics_offsets enable row level security;

drop policy if exists "Users read own user_lyrics_offsets" on public.user_lyrics_offsets;
create policy "Users read own user_lyrics_offsets"
  on public.user_lyrics_offsets for select
  using (auth.uid() = user_id);

drop policy if exists "Users insert own user_lyrics_offsets" on public.user_lyrics_offsets;
create policy "Users insert own user_lyrics_offsets"
  on public.user_lyrics_offsets for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users update own user_lyrics_offsets" on public.user_lyrics_offsets;
create policy "Users update own user_lyrics_offsets"
  on public.user_lyrics_offsets for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users delete own user_lyrics_offsets" on public.user_lyrics_offsets;
create policy "Users delete own user_lyrics_offsets"
  on public.user_lyrics_offsets for delete
  using (auth.uid() = user_id);

-- 7. Search History (ordered recent searches per account)
create table if not exists public.user_search_history (
  user_id uuid primary key references auth.users(id) on delete cascade,
  items jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.user_search_history enable row level security;

drop policy if exists "Users read own user_search_history" on public.user_search_history;
create policy "Users read own user_search_history"
  on public.user_search_history for select
  using (auth.uid() = user_id);

drop policy if exists "Users insert own user_search_history" on public.user_search_history;
create policy "Users insert own user_search_history"
  on public.user_search_history for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users update own user_search_history" on public.user_search_history;
create policy "Users update own user_search_history"
  on public.user_search_history for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users delete own user_search_history" on public.user_search_history;
create policy "Users delete own user_search_history"
  on public.user_search_history for delete
  using (auth.uid() = user_id);

-- 8. BaRT-Lite Recommendation Signals (skips, completions, likes)
create table if not exists public.user_track_signals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  track_id text not null,
  title text,
  artist text not null,
  mood text not null default 'chill',
  signal text not null check (signal in ('skip', 'complete', 'like')),
  score_delta integer not null default 0,
  played_seconds integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists user_track_signals_user_created_idx
  on public.user_track_signals (user_id, created_at desc);

alter table public.user_track_signals enable row level security;

drop policy if exists "Users read own user_track_signals" on public.user_track_signals;
create policy "Users read own user_track_signals"
  on public.user_track_signals for select
  using (auth.uid() = user_id);

drop policy if exists "Users insert own user_track_signals" on public.user_track_signals;
create policy "Users insert own user_track_signals"
  on public.user_track_signals for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users delete own user_track_signals" on public.user_track_signals;
create policy "Users delete own user_track_signals"
  on public.user_track_signals for delete
  using (auth.uid() = user_id);

-- 9. Taste Profile & Artist Weights
create table if not exists public.user_taste_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  taste_profile jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.user_taste_profiles enable row level security;

drop policy if exists "Users read own user_taste_profiles" on public.user_taste_profiles;
create policy "Users read own user_taste_profiles"
  on public.user_taste_profiles for select
  using (auth.uid() = user_id);

drop policy if exists "Users insert own user_taste_profiles" on public.user_taste_profiles;
create policy "Users insert own user_taste_profiles"
  on public.user_taste_profiles for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users update own user_taste_profiles" on public.user_taste_profiles;
create policy "Users update own user_taste_profiles"
  on public.user_taste_profiles for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users delete own user_taste_profiles" on public.user_taste_profiles;
create policy "Users delete own user_taste_profiles"
  on public.user_taste_profiles for delete
  using (auth.uid() = user_id);

-- 10. Enable Supabase Realtime replication for live cross-device sync
do $$
declare
  tbl text;
  tbls text[] := array[
    'listening_events',
    'user_top_tracks',
    'user_playback_state',
    'user_library',
    'user_preferences',
    'user_lyrics_offsets',
    'user_search_history',
    'user_track_signals',
    'user_taste_profiles'
  ];
begin
  foreach tbl in array tbls loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    exception
      when duplicate_object then null;
      when undefined_object then null;
    end;
  end loop;
end $$;
