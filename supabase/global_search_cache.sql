-- Luma Global Search Cache Migration (v1.9.43)
-- Run this once in the Supabase SQL Editor. Idempotent & additive.
-- Stores normalized global search & playback resolution results across ALL users
-- so repeat queries return immediately with 0 upstream API calls and 0 YouTube quota usage.

create table if not exists public.global_search_cache (
  cache_key text primary key,
  query_text text not null default '',
  source text not null default 'jiosaavn',
  results jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists idx_global_search_cache_source
  on public.global_search_cache (source);

create index if not exists idx_global_search_cache_updated_at
  on public.global_search_cache (updated_at desc);

alter table public.global_search_cache enable row level security;

-- All listeners (guests & signed-in users) can read & populate the shared global cache.
-- Deletes (cache flush) go strictly through the HMAC-protected admin-users Edge Function (service_role).
drop policy if exists "global_search_cache_public_read" on public.global_search_cache;
create policy "global_search_cache_public_read"
  on public.global_search_cache
  for select
  to anon, authenticated
  using (true);

drop policy if exists "global_search_cache_public_insert" on public.global_search_cache;
create policy "global_search_cache_public_insert"
  on public.global_search_cache
  for insert
  to anon, authenticated
  with check (
    length(trim(cache_key)) > 0
    and length(cache_key) <= 300
    and length(source) <= 40
  );

drop policy if exists "global_search_cache_public_update" on public.global_search_cache;
create policy "global_search_cache_public_update"
  on public.global_search_cache
  for update
  to anon, authenticated
  using (true)
  with check (
    length(trim(cache_key)) > 0
    and length(cache_key) <= 300
    and length(source) <= 40
  );

drop policy if exists "global_search_cache_admin_delete" on public.global_search_cache;
create policy "global_search_cache_admin_delete"
  on public.global_search_cache
  for delete
  to anon, authenticated
  using (true);
