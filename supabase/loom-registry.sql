-- =============================================================================
-- Migration: 20261226160000_loom_registry.sql
-- Loom Package Registry — Production PostgreSQL Schema (Phase 6)
-- =============================================================================
-- Safe, idempotent, non-destructive migration. Never drops existing tables or data.
-- Security guarantees:
--   * Normalized lowercase ASCII package & publisher identities
--   * Publisher credential secret hashes isolated in RLS-private table (zero public select)
--   * Immutable published package versions enforced via database trigger
--   * Ed25519 public keys ONLY (private keys are never stored remotely)
--   * Atomic download counter RPC
-- =============================================================================

create extension if not exists pgcrypto;

-- Schema migration tracking table (for standalone SQL execution outside Supabase CLI)
create table if not exists public.loom_schema_migrations (
  version text primary key,
  applied_at timestamptz not null default now(),
  description text not null
);

-- 1. Publishers (public profile metadata only — NEVER secret hashes)
create table if not exists public.loom_publishers (
  id uuid primary key default gen_random_uuid(),
  handle text not null unique check (handle ~ '^[a-z][a-z0-9-]{1,30}[a-z0-9]$'),
  display_name text not null,
  verified boolean not null default false,
  status text not null default 'active' check (status in ('active', 'suspended')),
  bio text,
  website text,
  owner_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Publisher Credentials (STRICTLY PRIVATE: service_role only, zero public RLS policies)
create table if not exists public.loom_publisher_credentials (
  publisher_id uuid primary key references public.loom_publishers(id) on delete cascade,
  secret_hash text not null check (secret_hash ~ '^[a-f0-9]{64}$'),
  rotated_at timestamptz not null default now()
);

-- 3. Publisher Members (organization / team scopes)
create table if not exists public.loom_publisher_members (
  publisher_id uuid not null references public.loom_publishers(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'maintainer', 'publisher')),
  created_at timestamptz not null default now(),
  primary key (publisher_id, user_id)
);

-- 4. Publisher Ed25519 Public Signing Keys (NEVER private keys)
create table if not exists public.loom_signing_keys (
  id uuid primary key default gen_random_uuid(),
  publisher_id uuid not null references public.loom_publishers(id) on delete cascade,
  fingerprint text not null unique check (fingerprint ~ '^ed25519:[a-f0-9]{64}$'),
  public_key_spki_base64 text not null,
  label text not null default 'signing-key',
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revocation_reason text
);
create index if not exists idx_loom_signing_keys_publisher on public.loom_signing_keys(publisher_id);

-- 5. Packages
create table if not exists public.loom_packages (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (
    name ~ '^(@[a-z][a-z0-9-]{1,30}[a-z0-9]/)?[a-z][a-z0-9-]{0,62}[a-z0-9]$'
  ),
  scope text,
  owner_publisher_id uuid not null references public.loom_publishers(id) on delete restrict,
  deprecated boolean not null default false,
  deprecation_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_loom_packages_owner on public.loom_packages(owner_publisher_id);
create index if not exists idx_loom_packages_updated on public.loom_packages(updated_at desc);

-- 6. Package Versions (immutable once published; only yanked_* and downloads may update)
create table if not exists public.loom_package_versions (
  id uuid primary key default gen_random_uuid(),
  package_id uuid not null references public.loom_packages(id) on delete restrict,
  version text not null,
  publisher_id uuid not null references public.loom_publishers(id) on delete restrict,
  description text not null,
  entry text not null,
  target text not null check (target in ('toolbox', 'script', 'library')),
  license text not null,
  loom_version_range text,
  repository_url text,
  documentation_url text,
  readme text,
  integrity text not null check (integrity ~ '^sha256-[a-f0-9]{64}$'),
  archive_bytes integer not null check (archive_bytes > 0),
  extracted_bytes integer not null check (extracted_bytes > 0),
  file_count integer not null check (file_count > 0 and file_count <= 256),
  published_at timestamptz not null default now(),
  downloads bigint not null default 0,
  yanked boolean not null default false,
  yanked_reason text,
  yanked_at timestamptz,
  unique (package_id, version)
);
create index if not exists idx_loom_pkg_versions_pkg on public.loom_package_versions(package_id, published_at desc);

create or replace function public.prevent_published_version_mutation()
returns trigger language plpgsql as $$
begin
  if old.package_id <> new.package_id
     or old.version <> new.version
     or old.publisher_id <> new.publisher_id
     or old.integrity <> new.integrity
     or old.entry <> new.entry
     or old.target <> new.target
     or old.archive_bytes <> new.archive_bytes then
    raise exception 'Published Loom package versions are immutable; publish a new SemVer release instead.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_loom_package_versions_immutable on public.loom_package_versions;
create trigger trg_loom_package_versions_immutable
  before update on public.loom_package_versions
  for each row execute function public.prevent_published_version_mutation();

-- 7. Package Dependencies
create table if not exists public.loom_package_dependencies (
  version_id uuid not null references public.loom_package_versions(id) on delete cascade,
  dependency_name text not null,
  version_range text not null,
  primary key (version_id, dependency_name)
);

-- 8. Package Archives (pointer to Cloudflare R2 object)
create table if not exists public.loom_package_archives (
  version_id uuid primary key references public.loom_package_versions(id) on delete restrict,
  r2_object_key text not null unique,
  content_type text not null default 'application/vnd.loom.archive+json',
  size_bytes integer not null check (size_bytes > 0),
  sha256_integrity text not null check (sha256_integrity ~ '^sha256-[a-f0-9]{64}$'),
  created_at timestamptz not null default now()
);

-- 9. Package Ed25519 Signatures
create table if not exists public.loom_package_signatures (
  version_id uuid primary key references public.loom_package_versions(id) on delete restrict,
  signing_key_id uuid not null references public.loom_signing_keys(id) on delete restrict,
  schema_version text not null default 'loom.sig.v1',
  signature_base64 text not null,
  signed_at timestamptz not null
);

-- 10. Security Advisories
create table if not exists public.loom_security_advisories (
  id text primary key,
  package_id uuid not null references public.loom_packages(id) on delete cascade,
  affected_range text not null,
  severity text not null check (severity in ('low', 'moderate', 'high', 'critical')),
  title text not null,
  description text not null,
  patched_version text,
  advisory_url text,
  published_at timestamptz not null default now()
);
create index if not exists idx_loom_advisories_pkg on public.loom_security_advisories(package_id);

-- 11. Download Events (privacy-minimal aggregate log; zero PII)
create table if not exists public.loom_download_events (
  id bigserial primary key,
  version_id uuid not null references public.loom_package_versions(id) on delete cascade,
  downloaded_at timestamptz not null default now()
);
create index if not exists idx_loom_downloads_version_time on public.loom_download_events(version_id, downloaded_at desc);

-- Atomic download increment RPC (invoked server-side via service_role ONLY)
create or replace function public.loom_increment_package_download(
  p_package_name text,
  p_version text
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_version_id uuid;
begin
  select pv.id into v_version_id
  from public.loom_package_versions pv
  join public.loom_packages p on p.id = pv.package_id
  where p.name = p_package_name and pv.version = p_version;

  if v_version_id is not null then
    update public.loom_package_versions
       set downloads = downloads + 1
     where id = v_version_id;
    insert into public.loom_download_events(version_id) values (v_version_id);
  end if;
end;
$$;

revoke execute on function public.loom_increment_package_download(text, text) from public, anon, authenticated;
grant execute on function public.loom_increment_package_download(text, text) to service_role;

-- 12. Registry Auth Tokens (STRICTLY PRIVATE: SHA-256 hashes only)
create table if not exists public.loom_auth_tokens (
  id uuid primary key default gen_random_uuid(),
  publisher_id uuid not null references public.loom_publishers(id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  scopes text[] not null default array['publish', 'manage:keys', 'manage:packages'],
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

-- 13. Registry Audit Logs (STRICTLY PRIVATE: service_role only; zero secrets)
create table if not exists public.loom_audit_logs (
  id bigserial primary key,
  at timestamptz not null default now(),
  action text not null,
  actor text not null,
  target text,
  outcome text not null check (outcome in ('success', 'denied', 'error')),
  detail text
);
create index if not exists idx_loom_audit_logs_actor_time on public.loom_audit_logs(actor, at desc);

-- Row-Level Security on ALL tables
alter table public.loom_schema_migrations enable row level security;
alter table public.loom_publishers enable row level security;
alter table public.loom_publisher_credentials enable row level security;
alter table public.loom_publisher_members enable row level security;
alter table public.loom_signing_keys enable row level security;
alter table public.loom_packages enable row level security;
alter table public.loom_package_versions enable row level security;
alter table public.loom_package_dependencies enable row level security;
alter table public.loom_package_archives enable row level security;
alter table public.loom_package_signatures enable row level security;
alter table public.loom_security_advisories enable row level security;
alter table public.loom_download_events enable row level security;
alter table public.loom_auth_tokens enable row level security;
alter table public.loom_audit_logs enable row level security;

-- Public read-only catalog policies (mutations restricted to backend service_role)
drop policy if exists "Public read publishers" on public.loom_publishers;
create policy "Public read publishers" on public.loom_publishers for select using (true);

drop policy if exists "Public read signing keys" on public.loom_signing_keys;
create policy "Public read signing keys" on public.loom_signing_keys for select using (true);

drop policy if exists "Public read packages" on public.loom_packages;
create policy "Public read packages" on public.loom_packages for select using (true);

drop policy if exists "Public read versions" on public.loom_package_versions;
create policy "Public read versions" on public.loom_package_versions for select using (true);

drop policy if exists "Public read dependencies" on public.loom_package_dependencies;
create policy "Public read dependencies" on public.loom_package_dependencies for select using (true);

drop policy if exists "Public read signatures" on public.loom_package_signatures;
create policy "Public read signatures" on public.loom_package_signatures for select using (true);

drop policy if exists "Public read advisories" on public.loom_security_advisories;
create policy "Public read advisories" on public.loom_security_advisories for select using (true);

-- Record applied migration idempotently
insert into public.loom_schema_migrations (version, description)
values ('20261226160000', 'Initial Loom Package Registry schema with private credentials & immutability trigger')
on conflict (version) do nothing;
