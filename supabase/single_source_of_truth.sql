-- =============================================================================
-- Luma Single Source of Truth Schema Upgrade (Additive & Idempotent)
-- Ensures all user data persists reliably across logouts, cache clears, and devices.
-- Safe to run multiple times in Supabase SQL Editor.
-- =============================================================================

-- 1. Extend user_preferences with onboarding, selected artists/genres, and EQ settings
create table if not exists public.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Listener',
  audio_quality text not null default 'high',
  autoplay_enabled boolean not null default true,
  onboarding_completed boolean not null default false,
  selected_artists jsonb not null default '[]'::jsonb,
  preferred_genres jsonb not null default '[]'::jsonb,
  eq_settings jsonb not null default '{"presetId":"flat","bands":[0,0,0,0,0],"bypassed":false,"autoEq":true}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.user_preferences
  add column if not exists onboarding_completed boolean not null default false,
  add column if not exists selected_artists jsonb not null default '[]'::jsonb,
  add column if not exists preferred_genres jsonb not null default '[]'::jsonb,
  add column if not exists eq_settings jsonb not null default '{"presetId":"flat","bands":[0,0,0,0,0],"bypassed":false,"autoEq":true}'::jsonb,
  add column if not exists updated_at timestamptz not null default now();

alter table public.user_preferences enable row level security;

drop policy if exists "Users read own user_preferences" on public.user_preferences;
create policy "Users read own user_preferences"
  on public.user_preferences for select using (auth.uid() = user_id);

drop policy if exists "Users insert own user_preferences" on public.user_preferences;
create policy "Users insert own user_preferences"
  on public.user_preferences for insert with check (auth.uid() = user_id);

drop policy if exists "Users update own user_preferences" on public.user_preferences;
create policy "Users update own user_preferences"
  on public.user_preferences for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users delete own user_preferences" on public.user_preferences;
create policy "Users delete own user_preferences"
  on public.user_preferences for delete using (auth.uid() = user_id);

-- 2. User Playlists (row-per-playlist, full write-through persistence)
create table if not exists public.user_playlists (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null,
  name text not null,
  description text,
  artwork text,
  tracks jsonb not null default '[]'::jsonb,
  source_url text,
  is_public boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists user_playlists_user_updated_idx
  on public.user_playlists (user_id, updated_at desc);

alter table public.user_playlists enable row level security;

drop policy if exists "Users read own user_playlists" on public.user_playlists;
create policy "Users read own user_playlists"
  on public.user_playlists for select using (auth.uid() = user_id);

drop policy if exists "Users insert own user_playlists" on public.user_playlists;
create policy "Users insert own user_playlists"
  on public.user_playlists for insert with check (auth.uid() = user_id);

drop policy if exists "Users update own user_playlists" on public.user_playlists;
create policy "Users update own user_playlists"
  on public.user_playlists for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users delete own user_playlists" on public.user_playlists;
create policy "Users delete own user_playlists"
  on public.user_playlists for delete using (auth.uid() = user_id);

-- 3. User Liked Songs (row-per-liked-track)
create table if not exists public.user_liked_songs (
  user_id uuid not null references auth.users(id) on delete cascade,
  track_id text not null,
  title text not null,
  artist text not null,
  album text not null default '',
  artwork text not null default '',
  duration_sec integer not null default 0,
  genre text not null default 'Music',
  track_json jsonb,
  liked_at timestamptz not null default now(),
  primary key (user_id, track_id)
);

create index if not exists user_liked_songs_user_liked_idx
  on public.user_liked_songs (user_id, liked_at desc);

alter table public.user_liked_songs enable row level security;

drop policy if exists "Users read own user_liked_songs" on public.user_liked_songs;
create policy "Users read own user_liked_songs"
  on public.user_liked_songs for select using (auth.uid() = user_id);

drop policy if exists "Users insert own user_liked_songs" on public.user_liked_songs;
create policy "Users insert own user_liked_songs"
  on public.user_liked_songs for insert with check (auth.uid() = user_id);

drop policy if exists "Users update own user_liked_songs" on public.user_liked_songs;
create policy "Users update own user_liked_songs"
  on public.user_liked_songs for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users delete own user_liked_songs" on public.user_liked_songs;
create policy "Users delete own user_liked_songs"
  on public.user_liked_songs for delete using (auth.uid() = user_id);

-- 4. User Listening History (append-only play log for Recently Played & monthly Wrapped stats)
create table if not exists public.user_listening_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  track_id text not null,
  title text not null,
  artist text not null,
  album text not null default '',
  artwork text not null default '',
  genre text not null default 'Music',
  duration_played double precision not null default 0,
  track_duration double precision not null default 0,
  completed boolean not null default false,
  skipped_early boolean not null default false,
  track_json jsonb,
  played_at timestamptz not null default now()
);

create index if not exists user_listening_history_user_played_idx
  on public.user_listening_history (user_id, played_at desc);

alter table public.user_listening_history enable row level security;

drop policy if exists "Users read own user_listening_history" on public.user_listening_history;
create policy "Users read own user_listening_history"
  on public.user_listening_history for select using (auth.uid() = user_id);

drop policy if exists "Users insert own user_listening_history" on public.user_listening_history;
create policy "Users insert own user_listening_history"
  on public.user_listening_history for insert with check (auth.uid() = user_id);

drop policy if exists "Users update own user_listening_history" on public.user_listening_history;
create policy "Users update own user_listening_history"
  on public.user_listening_history for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users delete own user_listening_history" on public.user_listening_history;
create policy "Users delete own user_listening_history"
  on public.user_listening_history for delete using (auth.uid() = user_id);

-- 5. Enable Supabase Realtime replication for the canonical tables
do $$
declare
  tbl text;
  tbls text[] := array[
    'user_preferences',
    'user_playlists',
    'user_liked_songs',
    'user_listening_history'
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
