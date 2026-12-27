-- Optional Luma Admin Upgrade Migration (backward compatible, non-destructive)
-- Run in Supabase SQL Editor to enable remote Announcements, Maintenance Mode,
-- Global Blocklist, Featured Playlist Override, and Bug Reports Inbox.

create table if not exists public.luma_app_config (
  id text primary key default 'global',
  announcement_banner text not null default '',
  maintenance_mode boolean not null default false,
  maintenance_message text not null default 'Luma is undergoing quick maintenance. We will be back shortly.',
  featured_playlist_override text not null default '',
  blocklist jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

insert into public.luma_app_config (id)
values ('global')
on conflict (id) do nothing;

alter table public.luma_app_config enable row level security;

drop policy if exists "Anyone can read global app config" on public.luma_app_config;
create policy "Anyone can read global app config"
  on public.luma_app_config for select
  using (true);

-- Note: writes to luma_app_config are performed strictly via the server-side
-- `admin-users` Edge Function using SUPABASE_SERVICE_ROLE_KEY.

create table if not exists public.luma_bug_reports (
  id uuid primary key default gen_random_uuid(),
  user_id text,
  username text not null default 'guest',
  summary text not null check (char_length(summary) between 1 and 160),
  details text not null default '' check (char_length(details) <= 1200),
  route text not null default '/',
  device_info jsonb not null default '{}'::jsonb,
  status text not null default 'open' check (status in ('open', 'resolved')),
  created_at timestamptz not null default now()
);

alter table public.luma_bug_reports enable row level security;

drop policy if exists "Users can submit bug reports" on public.luma_bug_reports;
create policy "Users can submit bug reports"
  on public.luma_bug_reports for insert
  with check (char_length(summary) >= 1 and char_length(summary) <= 160);

-- Note: reading and resolving bug reports happen exclusively through the
-- authenticated `admin-users` Edge Function (service role key).

-- Optional columns on public.luma_users for cross-device suspension tracking:
alter table public.luma_users add column if not exists is_banned boolean not null default false;
alter table public.luma_users add column if not exists avatar_url text;
alter table public.luma_users add column if not exists accent_color text;
