-- Optional Supabase Schema for Luma Music Streaming
-- Run this in your Supabase SQL Editor to enable persistent YouTube search caching
-- and optional invite/access code gating for SaaS distribution.
-- Realtime "Jam with Friends" and Friend Activity work immediately via Supabase Broadcast & Presence.

create table if not exists public.yt_search_cache (
  query_key text primary key,
  results jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.yt_search_cache enable row level security;

create policy "Anyone can read cached search results"
  on public.yt_search_cache for select
  using (true);

create policy "Anyone can upsert cached search results"
  on public.yt_search_cache for insert
  with check (true);

create policy "Anyone can update cached search results"
  on public.yt_search_cache for update
  using (true);

-- Note: Luma is 100% free — access_keys table is no longer used.

-- User Profiles & Cross-Device Sync (Username + salted SHA-256 password_hash)
-- Note: For strict multi-tenant production security, consider moving password verification
-- to Supabase Auth or an Edge Function so password hashes are never readable via anon key.
create table if not exists public.luma_users (
  id uuid primary key default gen_random_uuid(),
  username text unique not null check (char_length(username) >= 3 and char_length(username) <= 24),
  display_name text not null,
  password_hash text not null,
  onboarding_done boolean not null default false,
  selected_artists jsonb not null default '[]'::jsonb,
  taste_profile jsonb not null default '{}'::jsonb,
  liked_tracks jsonb not null default '[]'::jsonb,
  playlists jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists luma_users_username_idx on public.luma_users (username);
create unique index if not exists luma_users_username_lower_idx on public.luma_users (lower(username));

alter table public.luma_users enable row level security;

create policy "Allow reading luma_users for login and sync"
  on public.luma_users for select
  using (true);

create policy "Allow creating new luma_users account"
  on public.luma_users for insert
  with check (char_length(username) >= 3 and char_length(password_hash) = 64);

create policy "Allow updating luma_users profile sync"
  on public.luma_users for update
  using (true)
  with check (char_length(username) >= 3);

-- Bloop-style Friends System
create table if not exists public.luma_friends (
  id uuid primary key default gen_random_uuid(),
  sender_username text not null,
  receiver_username text not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  created_at timestamptz not null default now(),
  unique (sender_username, receiver_username)
);

create index if not exists luma_friends_sender_idx on public.luma_friends (lower(sender_username));
create index if not exists luma_friends_receiver_idx on public.luma_friends (lower(receiver_username));

alter table public.luma_friends enable row level security;

create policy "Allow reading luma_friends"
  on public.luma_friends for select
  using (true);

create policy "Allow inserting luma_friends"
  on public.luma_friends for insert
  with check (lower(sender_username) <> lower(receiver_username));

create policy "Allow updating luma_friends status"
  on public.luma_friends for update
  using (true);

create policy "Allow deleting luma_friends"
  on public.luma_friends for delete
  using (true);

-- Quota-safe Friend Activity (updated ONLY on track change / play-pause, never per second)
create table if not exists public.luma_friend_activity (
  username text primary key,
  display_name text not null,
  track_title text,
  artist text,
  artwork text,
  is_playing boolean not null default false,
  is_private boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.luma_friend_activity enable row level security;

create policy "Allow reading luma_friend_activity"
  on public.luma_friend_activity for select
  using (true);

create policy "Allow upserting luma_friend_activity"
  on public.luma_friend_activity for insert
  with check (char_length(username) >= 3);

create policy "Allow updating luma_friend_activity"
  on public.luma_friend_activity for update
  using (true);

-- Collaborative Jam Rooms (single source of truth; event-driven updates only)
create table if not exists public.luma_jam_rooms (
  room_code text primary key,
  host_username text not null,
  current_track jsonb,
  queue jsonb not null default '[]'::jsonb,
  is_playing boolean not null default false,
  playback_position double precision not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.luma_jam_rooms enable row level security;

create policy "Allow reading luma_jam_rooms"
  on public.luma_jam_rooms for select
  using (true);

create policy "Allow creating luma_jam_rooms"
  on public.luma_jam_rooms for insert
  with check (char_length(room_code) = 6);

create policy "Allow updating luma_jam_rooms"
  on public.luma_jam_rooms for update
  using (true);

create policy "Allow deleting luma_jam_rooms"
  on public.luma_jam_rooms for delete
  using (true);

-- Realtime sync: enable full row payloads so UPDATE and DELETE events carry sender/receiver columns.
-- Also ensure tables are added to the publication in Supabase SQL Editor:
--   alter publication supabase_realtime add table public.luma_friends, public.luma_friend_activity;
alter table public.luma_friends replica identity full;
alter table public.luma_friend_activity replica identity full;
