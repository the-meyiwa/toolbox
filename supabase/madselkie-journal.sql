-- Madselkie Journal schema for shared Supabase project (ssoruyruzbvgyondxlgj)
-- Public read-only access to published entries (no sign-in on madselkie.com).
-- Write access strictly restricted to meyigbenee@icloud.com via Toolbox auth.

create table if not exists public.madselkie_journal_entries (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  excerpt text not null,
  category text not null check (
    category in ('Engineering', 'Product', 'Experiments', 'Architecture', 'Notes')
  ),
  reading_time text not null default '4 min read',
  published_at timestamptz not null default now(),
  published boolean not null default true,
  cover_image_url text,
  cover_image_alt text,
  body jsonb not null default '[]'::jsonb,
  author_email text not null default 'meyigbenee@icloud.com',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_madselkie_journal_published_at
  on public.madselkie_journal_entries (published, published_at desc);

create index if not exists idx_madselkie_journal_slug
  on public.madselkie_journal_entries (slug);

create or replace function public.set_madselkie_journal_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_madselkie_journal_updated_at
  on public.madselkie_journal_entries;

create trigger trg_madselkie_journal_updated_at
  before update on public.madselkie_journal_entries
  for each row
  execute function public.set_madselkie_journal_updated_at();

alter table public.madselkie_journal_entries enable row level security;

-- Public visitors on madselkie.com can read published entries without signing in
drop policy if exists "Public can read published journal entries"
  on public.madselkie_journal_entries;

create policy "Public can read published journal entries"
  on public.madselkie_journal_entries
  for select
  to anon, authenticated
  using (published = true);

-- Owner (meyigbenee@icloud.com signed in via Toolbox) can read all entries including drafts
drop policy if exists "Owner can read all journal entries"
  on public.madselkie_journal_entries;

create policy "Owner can read all journal entries"
  on public.madselkie_journal_entries
  for select
  to authenticated
  using (lower(coalesce(auth.jwt() ->> 'email', '')) = 'meyigbenee@icloud.com');

-- Owner can insert entries
drop policy if exists "Owner can insert journal entries"
  on public.madselkie_journal_entries;

create policy "Owner can insert journal entries"
  on public.madselkie_journal_entries
  for insert
  to authenticated
  with check (lower(coalesce(auth.jwt() ->> 'email', '')) = 'meyigbenee@icloud.com');

-- Owner can update entries
drop policy if exists "Owner can update journal entries"
  on public.madselkie_journal_entries;

create policy "Owner can update journal entries"
  on public.madselkie_journal_entries
  for update
  to authenticated
  using (lower(coalesce(auth.jwt() ->> 'email', '')) = 'meyigbenee@icloud.com')
  with check (lower(coalesce(auth.jwt() ->> 'email', '')) = 'meyigbenee@icloud.com');

-- Owner can delete entries
drop policy if exists "Owner can delete journal entries"
  on public.madselkie_journal_entries;

create policy "Owner can delete journal entries"
  on public.madselkie_journal_entries
  for delete
  to authenticated
  using (lower(coalesce(auth.jwt() ->> 'email', '')) = 'meyigbenee@icloud.com');

grant select on public.madselkie_journal_entries to anon;
grant select, insert, update, delete on public.madselkie_journal_entries to authenticated;
