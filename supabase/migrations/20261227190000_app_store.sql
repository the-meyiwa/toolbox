-- =============================================================================
-- Migration: 20261227190000_app_store.sql
-- Toolbox Remote App Store & Private Distribution Schema (Phase 2 — Batch 2C)
-- =============================================================================
-- Safe, idempotent, additive migration consistent with D1 0002_app_store.sql.
-- Reuses public.loom_publishers, public.loom_signing_keys, and public.loom_schema_migrations.
-- =============================================================================

alter table public.loom_signing_keys
  add column if not exists revocation_type text
  check (revocation_type is null or revocation_type in ('rotation', 'compromise'));

create table if not exists public.store_apps (
  app_id text primary key check (app_id ~ '^[a-z0-9][a-z0-9._-]{2,63}$' and app_id !~ '^com\.toolbox\.'),
  owner_publisher_id uuid not null references public.loom_publishers(id) on delete restrict,
  visibility text not null default 'public' check (visibility in ('public', 'private')),
  status text not null default 'active' check (status in ('active', 'unpublished', 'takedown')),
  deprecated boolean not null default false,
  deprecation_reason text,
  replacement_app_id text,
  deprecated_at timestamptz,
  deprecated_by text,
  acl_version integer not null default 1,
  screenshots jsonb not null default '[]'::jsonb,
  pricing jsonb not null default '{"model":"free"}'::jsonb,
  authorized_successors jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_store_apps_owner on public.store_apps(owner_publisher_id);
create index if not exists idx_store_apps_vis_status on public.store_apps(visibility, status, updated_at desc);

create table if not exists public.store_app_versions (
  app_id text not null references public.store_apps(app_id) on delete restrict,
  version text not null,
  publisher_id uuid not null references public.loom_publishers(id) on delete restrict,
  manifest jsonb not null,
  min_sdk_version text not null,
  package_sha256 text not null check (package_sha256 ~ '^sha256-[a-f0-9]{64}$'),
  manifest_sha256 text not null check (manifest_sha256 ~ '^sha256-[a-f0-9]{64}$'),
  package_bytes integer not null check (package_bytes > 0 and package_bytes <= 2097152),
  r2_object_key text not null unique,
  signature_schema text not null default 'toolbox.app.sig.v1' check (signature_schema = 'toolbox.app.sig.v1'),
  signature_scope text not null default 'toolbox-app' check (signature_scope = 'toolbox-app'),
  signature_key_id uuid not null references public.loom_signing_keys(id) on delete restrict,
  signature_base64 text not null,
  signed_at timestamptz not null,
  published_at timestamptz not null default now(),
  changelog text not null default '',
  security_takedown boolean not null default false,
  yanked_reason text,
  yanked_at timestamptz,
  downloads bigint not null default 0,
  primary key (app_id, version)
);
create index if not exists idx_store_versions_app on public.store_app_versions(app_id, published_at desc);

create or replace function public.prevent_published_store_version_mutation()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.app_id <> new.app_id
     or old.version <> new.version
     or old.publisher_id <> new.publisher_id
     or old.manifest <> new.manifest
     or old.min_sdk_version <> new.min_sdk_version
     or old.package_sha256 <> new.package_sha256
     or old.manifest_sha256 <> new.manifest_sha256
     or old.package_bytes <> new.package_bytes
     or old.r2_object_key <> new.r2_object_key
     or old.signature_schema <> new.signature_schema
     or old.signature_scope <> new.signature_scope
     or old.signature_key_id <> new.signature_key_id
     or old.signature_base64 <> new.signature_base64
     or old.signed_at <> new.signed_at then
    raise exception 'Published Toolbox Store application versions are immutable';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_store_app_versions_immutable on public.store_app_versions;
create trigger trg_store_app_versions_immutable
  before update on public.store_app_versions
  for each row execute function public.prevent_published_store_version_mutation();

create or replace function public.prevent_published_store_version_delete()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'Published Toolbox Store application versions cannot be deleted; use security_takedown instead';
end;
$$;

drop trigger if exists trg_store_app_versions_no_delete on public.store_app_versions;
create trigger trg_store_app_versions_no_delete
  before delete on public.store_app_versions
  for each row execute function public.prevent_published_store_version_delete();

create table if not exists public.store_orgs (
  org_id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  owner_account_id uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);

create table if not exists public.store_org_members (
  org_id uuid not null references public.store_orgs(org_id) on delete cascade,
  account_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'member')),
  created_at timestamptz not null default now(),
  primary key (org_id, account_id)
);
create index if not exists idx_store_org_members_acct on public.store_org_members(account_id);

create table if not exists public.store_app_acl (
  app_id text not null references public.store_apps(app_id) on delete cascade,
  subject_type text not null check (subject_type in ('account', 'org')),
  subject_id text not null,
  granted_by text not null,
  created_at timestamptz not null default now(),
  primary key (app_id, subject_type, subject_id)
);
create index if not exists idx_store_acl_subject on public.store_app_acl(subject_type, subject_id);

create table if not exists public.store_app_invites (
  id uuid primary key default gen_random_uuid(),
  app_id text not null references public.store_apps(app_id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  target_email text,
  max_uses integer not null default 1 check (max_uses >= 1),
  uses_count integer not null default 0 check (uses_count >= 0),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_by text not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_store_invites_app on public.store_app_invites(app_id);

create table if not exists public.store_ownership_transfers (
  id uuid primary key default gen_random_uuid(),
  app_id text not null references public.store_apps(app_id) on delete cascade,
  from_publisher_id uuid not null references public.loom_publishers(id) on delete restrict,
  to_publisher_id uuid not null references public.loom_publishers(id) on delete restrict,
  status text not null check (status in ('pending', 'accepted', 'declined', 'cancelled', 'expired')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists idx_store_transfers_app on public.store_ownership_transfers(app_id, status);
create unique index if not exists idx_store_transfers_one_pending
  on public.store_ownership_transfers(app_id) where status = 'pending';

create table if not exists public.store_app_reports (
  id uuid primary key default gen_random_uuid(),
  app_id text not null references public.store_apps(app_id) on delete cascade,
  version text,
  reporter_account_id uuid not null references auth.users(id) on delete cascade,
  category text not null default 'security',
  reason text not null,
  status text not null default 'open' check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  created_at timestamptz not null default now()
);
create index if not exists idx_store_reports_reporter on public.store_app_reports(reporter_account_id, created_at desc);

-- Strict Row-Level Security: public read ONLY for active public listings/versions;
-- private ACLs, invites, transfers, and reports are server-only (service_role).
alter table public.store_apps enable row level security;
alter table public.store_app_versions enable row level security;
alter table public.store_orgs enable row level security;
alter table public.store_org_members enable row level security;
alter table public.store_app_acl enable row level security;
alter table public.store_app_invites enable row level security;
alter table public.store_ownership_transfers enable row level security;
alter table public.store_app_reports enable row level security;

drop policy if exists store_apps_public_read on public.store_apps;
create policy store_apps_public_read on public.store_apps
  for select using (visibility = 'public' and status = 'active');

drop policy if exists store_app_versions_public_read on public.store_app_versions;
create policy store_app_versions_public_read on public.store_app_versions
  for select using (
    security_takedown = false
    and exists (
      select 1 from public.store_apps a
      where a.app_id = store_app_versions.app_id
        and a.visibility = 'public'
        and a.status = 'active'
    )
  );

insert into public.loom_schema_migrations (version, description)
values ('20261227190000_app_store', 'Toolbox Remote App Store, Private ACLs, Orgs, Invites & Ownership Transfers')
on conflict (version) do nothing;
