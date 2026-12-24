-- Toolbox Music: connected YouTube Music (Google) credentials
-- Run once in the Supabase SQL editor (safe to re-run).
--
-- token_blob holds the OAuth access/refresh tokens encrypted with
-- AES-256-GCM on the server (MAIL_TOKEN_SECRET); the database never
-- sees them in plaintext. Only the server, using the service-role key,
-- reads or writes this table: RLS is on and there are no policies, so
-- the anon and authenticated roles get nothing.
--
-- Spotify and Apple Music sign in inside the browser (PKCE and MusicKit)
-- and keep their tokens on the device, so they have no rows here.

create table if not exists public.music_accounts (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  provider    text not null check (provider in ('youtube')),
  email       text not null,
  token_blob  text not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint music_accounts_user_provider_key unique (user_id, provider)
);

create index if not exists music_accounts_user_id_idx on public.music_accounts (user_id);

alter table public.music_accounts enable row level security;

revoke all on table public.music_accounts from anon, authenticated;
