-- Luma Global Admin Control Migration (v1.9.42)
-- Run this once in the Supabase SQL Editor. Idempotent & additive.
-- Tables:
--   1. public.app_config       (global singleton row id = 1, Realtime enabled)
--   2. public.daily_api_usage  (daily API quota tracking + increment_api_usage RPC)
--   3. public.bug_reports      (in-app glitch reports inbox)

-- ---------------------------------------------------------------------------
-- 1. Global App Config (singleton row id = 1)
-- ---------------------------------------------------------------------------
create table if not exists public.app_config (
  id integer primary key default 1 check (id = 1),
  maintenance_mode boolean not null default false,
  maintenance_message text not null default 'Luma is undergoing quick maintenance. We will be back shortly.',
  broadcast_active boolean not null default false,
  broadcast_message text not null default '',
  cache_version integer not null default 1,
  blocked_ids jsonb not null default '[]'::jsonb,
  latest_version text not null default '1.9.42',
  download_url text not null default '',
  featured_playlist_override text not null default '',
  featured_playlist_id text not null default '',
  updated_at timestamptz not null default now()
);

alter table public.app_config
  add column if not exists featured_playlist_id text not null default '';

-- Seed singleton row id = 1
insert into public.app_config (id)
values (1)
on conflict (id) do nothing;

alter table public.app_config enable row level security;

-- All clients (guests & signed-in users) can read global config & receive Realtime updates.
drop policy if exists "app_config_public_read" on public.app_config;
create policy "app_config_public_read"
  on public.app_config
  for select
  to anon, authenticated
  using (true);

-- Direct Admin Dashboard updates on singleton row id = 1.
drop policy if exists "app_config_admin_update" on public.app_config;
create policy "app_config_admin_update"
  on public.app_config
  for update
  to anon, authenticated
  using (id = 1)
  with check (id = 1);

-- ---------------------------------------------------------------------------
-- 2. Daily API Usage (YouTube quota counter) + atomic RPC
-- ---------------------------------------------------------------------------
create table if not exists public.daily_api_usage (
  usage_date date not null default current_date,
  provider text not null,
  count integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (usage_date, provider)
);

alter table public.daily_api_usage enable row level security;

-- Atomic upsert/increment called by clients whenever a YouTube Data API search/fallback executes.
create or replace function public.increment_api_usage(p_provider text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_provider text := lower(trim(coalesce(p_provider, '')));
  v_next integer;
begin
  if v_provider = '' or length(v_provider) > 40 then
    return 0;
  end if;

  insert into public.daily_api_usage (usage_date, provider, count, updated_at)
  values (current_date, v_provider, 1, now())
  on conflict (usage_date, provider)
  do update set
    count = public.daily_api_usage.count + 1,
    updated_at = now()
  returning count into v_next;

  return coalesce(v_next, 0);
end;
$$;

revoke all on function public.increment_api_usage(text) from public;
grant execute on function public.increment_api_usage(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Bug Reports Inbox
-- ---------------------------------------------------------------------------
create table if not exists public.bug_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid null,
  username text not null default 'guest',
  summary text not null,
  details text not null default '',
  route text not null default '/',
  device_info jsonb not null default '{}'::jsonb,
  status text not null default 'open' check (status in ('open', 'resolved')),
  created_at timestamptz not null default now()
);

create index if not exists idx_bug_reports_created_at
  on public.bug_reports (created_at desc);

alter table public.bug_reports enable row level security;

-- Anyone using Luma can submit a glitch report.
drop policy if exists "bug_reports_public_insert" on public.bug_reports;
create policy "bug_reports_public_insert"
  on public.bug_reports
  for insert
  to anon, authenticated
  with check (true);

-- Direct Admin Dashboard reads & status toggles on bug_reports.
drop policy if exists "bug_reports_admin_select" on public.bug_reports;
create policy "bug_reports_admin_select"
  on public.bug_reports
  for select
  to anon, authenticated
  using (true);

drop policy if exists "bug_reports_admin_update" on public.bug_reports;
create policy "bug_reports_admin_update"
  on public.bug_reports
  for update
  to anon, authenticated
  using (true)
  with check (status in ('open', 'resolved'));

-- ---------------------------------------------------------------------------
-- 4. Enable Supabase Realtime publication (safe if already added or missing)
-- ---------------------------------------------------------------------------
do $$
begin
  alter publication supabase_realtime add table public.app_config;
exception when duplicate_object or undefined_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.user_playback_state;
exception when duplicate_object or undefined_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.luma_friend_activity;
exception when duplicate_object or undefined_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.bug_reports;
exception when duplicate_object or undefined_object then null;
end $$;
