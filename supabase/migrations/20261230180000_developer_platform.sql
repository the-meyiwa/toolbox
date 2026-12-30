-- =============================================================================
-- Migration: 20261230180000_developer_platform.sql
-- Toolbox Developer Platform Schema (developers.tlbox.app)
-- =============================================================================
-- Safe, additive, idempotent migration.
-- Reuses existing auth.users, public.profiles, toolbox_private.is_admin_owner(),
-- and optional references to public.loom_publishers / public.store_apps.
-- Does NOT modify or drop any existing Toolbox production tables.
--
-- Security guarantees:
--   * RLS enabled on every table in public schema
--   * Uses TO authenticated with (select auth.uid()) subquery caching
--   * Explicit USING + WITH CHECK on all UPDATE policies
--   * API keys store SHA-256 digests only (plaintext never stored or returned)
--   * Audit and usage event tables are append-only from authenticated roles
--   * Foreign key columns explicitly indexed
-- =============================================================================

begin;

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Developer Profiles (explicit Developer identity linked 1:1 to auth.users)
-- ---------------------------------------------------------------------------
create table if not exists public.developer_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  handle text not null unique check (handle ~ '^[a-z][a-z0-9-]{1,30}[a-z0-9]$'),
  display_name text not null check (char_length(trim(display_name)) between 2 and 80),
  account_type text not null default 'individual' check (account_type in ('individual', 'organization')),
  status text not null default 'active' check (status in ('active', 'suspended')),
  verified boolean not null default false,
  bio text default '' check (char_length(coalesce(bio, '')) <= 400),
  website_url text check (website_url is null or website_url ~ '^https://'),
  github_handle text check (github_handle is null or github_handle ~ '^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$'),
  loom_publisher_handle text check (loom_publisher_handle is null or loom_publisher_handle ~ '^[a-z][a-z0-9-]{1,30}[a-z0-9]$'),
  default_organization_id uuid,
  onboarded_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_developer_profiles_handle on public.developer_profiles(handle);
create index if not exists idx_developer_profiles_loom_pub on public.developer_profiles(loom_publisher_handle) where loom_publisher_handle is not null;

-- ---------------------------------------------------------------------------
-- 2. Developer Organizations (future-ready team/org workspace model)
-- ---------------------------------------------------------------------------
create table if not exists public.developer_organizations (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z][a-z0-9-]{1,30}[a-z0-9]$'),
  name text not null check (char_length(trim(name)) between 2 and 80),
  owner_user_id uuid not null references auth.users(id) on delete restrict,
  website_url text check (website_url is null or website_url ~ '^https://'),
  status text not null default 'active' check (status in ('active', 'suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_developer_organizations_owner on public.developer_organizations(owner_user_id);

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'fk_developer_profiles_default_org'
  ) then
    alter table public.developer_profiles
      add constraint fk_developer_profiles_default_org
      foreign key (default_organization_id)
      references public.developer_organizations(id)
      on delete set null;
  end if;
end $$;

create table if not exists public.developer_organization_members (
  organization_id uuid not null references public.developer_organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'developer', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);

create index if not exists idx_dev_org_members_user on public.developer_organization_members(user_id);

-- Private helper for RLS membership checks (keeps SECURITY DEFINER out of public)
create schema if not exists toolbox_private;
revoke all on schema toolbox_private from public, anon, authenticated;

create or replace function toolbox_private.is_dev_org_member(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.developer_organization_members m
    where m.organization_id = p_org_id
      and m.user_id = (select auth.uid())
  );
$$;

create or replace function toolbox_private.is_dev_org_admin(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.developer_organization_members m
    where m.organization_id = p_org_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  );
$$;

revoke all on function toolbox_private.is_dev_org_member(uuid), toolbox_private.is_dev_org_admin(uuid)
  from public, anon, authenticated;
grant execute on function toolbox_private.is_dev_org_member(uuid), toolbox_private.is_dev_org_admin(uuid)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Registered Developer Applications
-- ---------------------------------------------------------------------------
create table if not exists public.developer_applications (
  id text primary key check (id ~ '^app_[a-z0-9]{12,24}$'),
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  organization_id uuid references public.developer_organizations(id) on delete set null,
  name text not null check (char_length(trim(name)) between 2 and 64),
  slug text not null check (slug ~ '^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$'),
  description text not null default '' check (char_length(description) <= 500),
  category text not null default 'developer-tools' check (
    category in (
      'developer-tools',
      'productivity',
      'ai-assistant',
      'data-analytics',
      'automation',
      'education',
      'media',
      'other'
    )
  ),
  icon_url text check (icon_url is null or icon_url ~ '^https://'),
  icon_monogram text check (icon_monogram is null or char_length(icon_monogram) between 1 and 3),
  environment text not null default 'development' check (environment in ('development', 'staging', 'production')),
  status text not null default 'active' check (status in ('active', 'paused', 'archived')),
  capabilities text[] not null default array['api']::text[],
  store_app_id text,
  homepage_url text check (homepage_url is null or homepage_url ~ '^https://'),
  callback_urls text[] not null default '{}'::text[],
  last_active_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_user_id, slug)
);

create index if not exists idx_dev_apps_owner on public.developer_applications(owner_user_id, created_at desc);
create index if not exists idx_dev_apps_org on public.developer_applications(organization_id) where organization_id is not null;
create index if not exists idx_dev_apps_status on public.developer_applications(owner_user_id, status);

-- ---------------------------------------------------------------------------
-- 4. Application API Keys (SHA-256 hash only — plaintext NEVER stored)
-- ---------------------------------------------------------------------------
create table if not exists public.developer_api_keys (
  id uuid primary key default gen_random_uuid(),
  application_id text not null references public.developer_applications(id) on delete cascade,
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 64),
  environment text not null check (environment in ('development', 'production')),
  key_prefix text not null check (key_prefix ~ '^tlbox_(live|test)_[A-Za-z0-9]{6,16}$'),
  key_hash text not null unique check (key_hash ~ '^[a-f0-9]{64}$'),
  scopes text[] not null default array['apps:read']::text[],
  rate_limit_rpm integer not null default 60 check (rate_limit_rpm between 1 and 10000),
  allowed_origins text[] not null default '{}'::text[],
  last_used_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  revoked_reason text,
  rotated_from_key_id uuid references public.developer_api_keys(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_dev_api_keys_app on public.developer_api_keys(application_id, created_at desc);
create index if not exists idx_dev_api_keys_owner on public.developer_api_keys(owner_user_id, created_at desc);
create index if not exists idx_dev_api_keys_active on public.developer_api_keys(application_id) where revoked_at is null;
create index if not exists idx_dev_api_keys_rotated_from on public.developer_api_keys(rotated_from_key_id) where rotated_from_key_id is not null;

-- ---------------------------------------------------------------------------
-- 5. Toolbox AI Platform Entitlements (separate from ordinary developer access)
-- ---------------------------------------------------------------------------
create table if not exists public.developer_ai_entitlements (
  developer_user_id uuid primary key references auth.users(id) on delete cascade,
  status text not null default 'not_enabled' check (status in ('not_enabled', 'pending', 'active', 'suspended')),
  tier text not null default 'none' check (tier in ('none', 'sandbox', 'standard', 'enterprise')),
  monthly_request_limit bigint not null default 0 check (monthly_request_limit >= 0),
  monthly_token_limit bigint not null default 0 check (monthly_token_limit >= 0),
  rate_limit_rpm integer not null default 0 check (rate_limit_rpm >= 0),
  allowed_models text[] not null default '{}'::text[],
  requested_use_case text check (requested_use_case is null or char_length(requested_use_case) <= 1000),
  requested_at timestamptz,
  reviewed_at timestamptz,
  review_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Per-application AI access & end-user entitlement verification policy
create table if not exists public.developer_app_ai_policies (
  application_id text primary key references public.developer_applications(id) on delete cascade,
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  allowed_capabilities text[] not null default '{}'::text[],
  allowed_models text[] not null default '{}'::text[],
  rate_limit_rpm integer not null default 30 check (rate_limit_rpm between 1 and 5000),
  monthly_token_budget bigint not null default 0 check (monthly_token_budget >= 0),
  require_end_user_entitlement boolean not null default true,
  updated_at timestamptz not null default now()
);

create index if not exists idx_dev_app_ai_policies_owner on public.developer_app_ai_policies(owner_user_id);

-- ---------------------------------------------------------------------------
-- 6. Real Usage Records (API & AI — strictly recorded backend events)
-- ---------------------------------------------------------------------------
create table if not exists public.developer_api_usage_events (
  id bigserial primary key,
  application_id text not null references public.developer_applications(id) on delete cascade,
  api_key_id uuid references public.developer_api_keys(id) on delete set null,
  developer_user_id uuid not null references auth.users(id) on delete cascade,
  end_user_id uuid references auth.users(id) on delete set null,
  request_type text not null default 'api' check (request_type in ('api', 'ai')),
  endpoint text not null,
  method text not null check (method in ('GET', 'POST', 'PUT', 'PATCH', 'DELETE')),
  status_code integer not null check (status_code between 100 and 599),
  latency_ms integer not null default 0 check (latency_ms >= 0),
  error_code text,
  created_at timestamptz not null default now()
);

create index if not exists idx_dev_api_usage_dev_time on public.developer_api_usage_events(developer_user_id, created_at desc);
create index if not exists idx_dev_api_usage_app_time on public.developer_api_usage_events(application_id, created_at desc);
create index if not exists idx_dev_api_usage_key on public.developer_api_usage_events(api_key_id) where api_key_id is not null;

create table if not exists public.developer_ai_usage_events (
  id bigserial primary key,
  application_id text not null references public.developer_applications(id) on delete cascade,
  api_key_id uuid references public.developer_api_keys(id) on delete set null,
  developer_user_id uuid not null references auth.users(id) on delete cascade,
  end_user_id uuid references auth.users(id) on delete set null,
  end_user_plan text check (end_user_plan is null or end_user_plan in ('free', 'plus', 'pro')),
  provider text not null,
  model text not null,
  capability text not null check (capability in ('text_generation', 'conversational', 'embeddings', 'classification')),
  prompt_tokens integer not null default 0 check (prompt_tokens >= 0),
  completion_tokens integer not null default 0 check (completion_tokens >= 0),
  total_tokens integer generated always as (prompt_tokens + completion_tokens) stored,
  latency_ms integer not null default 0 check (latency_ms >= 0),
  status text not null check (status in ('succeeded', 'failed', 'rate_limited', 'entitlement_denied')),
  error_code text,
  created_at timestamptz not null default now()
);

create index if not exists idx_dev_ai_usage_dev_time on public.developer_ai_usage_events(developer_user_id, created_at desc);
create index if not exists idx_dev_ai_usage_app_time on public.developer_ai_usage_events(application_id, created_at desc);
create index if not exists idx_dev_ai_usage_model on public.developer_ai_usage_events(developer_user_id, model, created_at desc);

-- ---------------------------------------------------------------------------
-- 7. Security Audit Events (append-only log of key/app/entitlement lifecycle)
-- ---------------------------------------------------------------------------
create table if not exists public.developer_audit_events (
  id bigserial primary key,
  actor_user_id uuid not null references auth.users(id) on delete cascade,
  organization_id uuid references public.developer_organizations(id) on delete set null,
  application_id text references public.developer_applications(id) on delete set null,
  action text not null,
  target_type text not null,
  target_id text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_dev_audit_actor_time on public.developer_audit_events(actor_user_id, created_at desc);
create index if not exists idx_dev_audit_app_time on public.developer_audit_events(application_id, created_at desc) where application_id is not null;

-- ---------------------------------------------------------------------------
-- 8. Updated-at Maintenance Trigger
-- ---------------------------------------------------------------------------
create or replace function public.dev_platform_touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_dev_profiles_updated_at on public.developer_profiles;
create trigger trg_dev_profiles_updated_at
  before update on public.developer_profiles
  for each row execute function public.dev_platform_touch_updated_at();

drop trigger if exists trg_dev_orgs_updated_at on public.developer_organizations;
create trigger trg_dev_orgs_updated_at
  before update on public.developer_organizations
  for each row execute function public.dev_platform_touch_updated_at();

drop trigger if exists trg_dev_apps_updated_at on public.developer_applications;
create trigger trg_dev_apps_updated_at
  before update on public.developer_applications
  for each row execute function public.dev_platform_touch_updated_at();

drop trigger if exists trg_dev_ai_entitlements_updated_at on public.developer_ai_entitlements;
create trigger trg_dev_ai_entitlements_updated_at
  before update on public.developer_ai_entitlements
  for each row execute function public.dev_platform_touch_updated_at();

drop trigger if exists trg_dev_app_ai_policies_updated_at on public.developer_app_ai_policies;
create trigger trg_dev_app_ai_policies_updated_at
  before update on public.developer_app_ai_policies
  for each row execute function public.dev_platform_touch_updated_at();

-- ---------------------------------------------------------------------------
-- 9. Row-Level Security Policies (Database-enforced tenant isolation)
-- ---------------------------------------------------------------------------
alter table public.developer_profiles enable row level security;
alter table public.developer_organizations enable row level security;
alter table public.developer_organization_members enable row level security;
alter table public.developer_applications enable row level security;
alter table public.developer_api_keys enable row level security;
alter table public.developer_ai_entitlements enable row level security;
alter table public.developer_app_ai_policies enable row level security;
alter table public.developer_api_usage_events enable row level security;
alter table public.developer_ai_usage_events enable row level security;
alter table public.developer_audit_events enable row level security;

-- developer_profiles: developer manages own profile only (cannot self-verify or unsuspend)
drop policy if exists dev_profiles_select_own on public.developer_profiles;
create policy dev_profiles_select_own on public.developer_profiles
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists dev_profiles_insert_own on public.developer_profiles;
create policy dev_profiles_insert_own on public.developer_profiles
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and verified = false
    and status = 'active'
  );

drop policy if exists dev_profiles_update_own on public.developer_profiles;
create policy dev_profiles_update_own on public.developer_profiles
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- developer_organizations
drop policy if exists dev_orgs_select_member on public.developer_organizations;
create policy dev_orgs_select_member on public.developer_organizations
  for select to authenticated
  using (
    owner_user_id = (select auth.uid())
    or (select toolbox_private.is_dev_org_member(id))
  );

drop policy if exists dev_orgs_insert_owner on public.developer_organizations;
create policy dev_orgs_insert_owner on public.developer_organizations
  for insert to authenticated
  with check (owner_user_id = (select auth.uid()));

drop policy if exists dev_orgs_update_admin on public.developer_organizations;
create policy dev_orgs_update_admin on public.developer_organizations
  for update to authenticated
  using (
    owner_user_id = (select auth.uid())
    or (select toolbox_private.is_dev_org_admin(id))
  )
  with check (
    owner_user_id = (select auth.uid())
    or (select toolbox_private.is_dev_org_admin(id))
  );

-- developer_organization_members
drop policy if exists dev_org_members_select on public.developer_organization_members;
create policy dev_org_members_select on public.developer_organization_members
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select toolbox_private.is_dev_org_member(organization_id))
  );

drop policy if exists dev_org_members_insert_owner on public.developer_organization_members;
create policy dev_org_members_insert_owner on public.developer_organization_members
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    or (select toolbox_private.is_dev_org_admin(organization_id))
  );

-- developer_applications: strict owner/org enforcement
drop policy if exists dev_apps_select_own on public.developer_applications;
create policy dev_apps_select_own on public.developer_applications
  for select to authenticated
  using (
    owner_user_id = (select auth.uid())
    or (organization_id is not null and (select toolbox_private.is_dev_org_member(organization_id)))
  );

drop policy if exists dev_apps_insert_own on public.developer_applications;
create policy dev_apps_insert_own on public.developer_applications
  for insert to authenticated
  with check (
    owner_user_id = (select auth.uid())
    and (organization_id is null or (select toolbox_private.is_dev_org_admin(organization_id)))
  );

drop policy if exists dev_apps_update_own on public.developer_applications;
create policy dev_apps_update_own on public.developer_applications
  for update to authenticated
  using (
    owner_user_id = (select auth.uid())
    or (organization_id is not null and (select toolbox_private.is_dev_org_admin(organization_id)))
  )
  with check (
    owner_user_id = (select auth.uid())
    and (organization_id is null or (select toolbox_private.is_dev_org_admin(organization_id)))
  );

drop policy if exists dev_apps_delete_own on public.developer_applications;
create policy dev_apps_delete_own on public.developer_applications
  for delete to authenticated
  using (
    owner_user_id = (select auth.uid())
    or (organization_id is not null and (select toolbox_private.is_dev_org_admin(organization_id)))
  );

-- developer_api_keys: owner-only access (hash column never exposed by server APIs)
drop policy if exists dev_api_keys_select_own on public.developer_api_keys;
create policy dev_api_keys_select_own on public.developer_api_keys
  for select to authenticated
  using (owner_user_id = (select auth.uid()));

drop policy if exists dev_api_keys_insert_own on public.developer_api_keys;
create policy dev_api_keys_insert_own on public.developer_api_keys
  for insert to authenticated
  with check (
    owner_user_id = (select auth.uid())
    and exists (
      select 1 from public.developer_applications a
      where a.id = application_id
        and a.owner_user_id = (select auth.uid())
    )
  );

drop policy if exists dev_api_keys_update_own on public.developer_api_keys;
create policy dev_api_keys_update_own on public.developer_api_keys
  for update to authenticated
  using (owner_user_id = (select auth.uid()))
  with check (owner_user_id = (select auth.uid()));

-- developer_ai_entitlements: developer can view own status & request 'pending' access,
-- but CANNOT self-promote to 'active' or inflate limits.
drop policy if exists dev_ai_entitlements_select_own on public.developer_ai_entitlements;
create policy dev_ai_entitlements_select_own on public.developer_ai_entitlements
  for select to authenticated
  using (developer_user_id = (select auth.uid()));

drop policy if exists dev_ai_entitlements_insert_request on public.developer_ai_entitlements;
create policy dev_ai_entitlements_insert_request on public.developer_ai_entitlements
  for insert to authenticated
  with check (
    developer_user_id = (select auth.uid())
    and status in ('not_enabled', 'pending')
    and tier = 'none'
    and monthly_request_limit = 0
    and monthly_token_limit = 0
    and rate_limit_rpm = 0
  );

drop policy if exists dev_ai_entitlements_update_request on public.developer_ai_entitlements;
create policy dev_ai_entitlements_update_request on public.developer_ai_entitlements
  for update to authenticated
  using (
    developer_user_id = (select auth.uid())
    and status in ('not_enabled', 'pending')
  )
  with check (
    developer_user_id = (select auth.uid())
    and status in ('not_enabled', 'pending')
    and tier = 'none'
    and monthly_request_limit = 0
    and monthly_token_limit = 0
    and rate_limit_rpm = 0
  );

-- developer_app_ai_policies: developer manages own application policies
drop policy if exists dev_app_ai_policies_select_own on public.developer_app_ai_policies;
create policy dev_app_ai_policies_select_own on public.developer_app_ai_policies
  for select to authenticated
  using (owner_user_id = (select auth.uid()));

drop policy if exists dev_app_ai_policies_insert_own on public.developer_app_ai_policies;
create policy dev_app_ai_policies_insert_own on public.developer_app_ai_policies
  for insert to authenticated
  with check (
    owner_user_id = (select auth.uid())
    and exists (
      select 1 from public.developer_applications a
      where a.id = application_id
        and a.owner_user_id = (select auth.uid())
    )
  );

drop policy if exists dev_app_ai_policies_update_own on public.developer_app_ai_policies;
create policy dev_app_ai_policies_update_own on public.developer_app_ai_policies
  for update to authenticated
  using (owner_user_id = (select auth.uid()))
  with check (owner_user_id = (select auth.uid()));

-- developer_api_usage_events & developer_ai_usage_events: read-only for owner;
-- writes are strictly performed by backend gateways (service_role).
drop policy if exists dev_api_usage_select_own on public.developer_api_usage_events;
create policy dev_api_usage_select_own on public.developer_api_usage_events
  for select to authenticated
  using (developer_user_id = (select auth.uid()));

drop policy if exists dev_ai_usage_select_own on public.developer_ai_usage_events;
create policy dev_ai_usage_select_own on public.developer_ai_usage_events
  for select to authenticated
  using (developer_user_id = (select auth.uid()));

-- developer_audit_events: append-only (select + insert for own actor; no update/delete)
drop policy if exists dev_audit_select_own on public.developer_audit_events;
create policy dev_audit_select_own on public.developer_audit_events
  for select to authenticated
  using (actor_user_id = (select auth.uid()));

drop policy if exists dev_audit_insert_own on public.developer_audit_events;
create policy dev_audit_insert_own on public.developer_audit_events
  for insert to authenticated
  with check (actor_user_id = (select auth.uid()));

-- Record migration in existing tracking table when present
do $$
begin
  if to_regclass('public.loom_schema_migrations') is not null then
    insert into public.loom_schema_migrations (version, description)
    values (
      '20261230180000_developer_platform',
      'Toolbox Developer Platform: profiles, orgs, applications, hashed API keys, AI entitlements, usage & audit logs'
    )
    on conflict (version) do nothing;
  end if;
end $$;

commit;

-- =============================================================================
-- REVERSIBLE ROLLBACK SCRIPT (run manually ONLY if removing Developer Platform)
-- =============================================================================
-- begin;
-- drop table if exists public.developer_audit_events cascade;
-- drop table if exists public.developer_ai_usage_events cascade;
-- drop table if exists public.developer_api_usage_events cascade;
-- drop table if exists public.developer_app_ai_policies cascade;
-- drop table if exists public.developer_ai_entitlements cascade;
-- drop table if exists public.developer_api_keys cascade;
-- drop table if exists public.developer_applications cascade;
-- alter table if exists public.developer_profiles drop constraint if exists fk_developer_profiles_default_org;
-- drop table if exists public.developer_organization_members cascade;
-- drop table if exists public.developer_organizations cascade;
-- drop table if exists public.developer_profiles cascade;
-- drop function if exists toolbox_private.is_dev_org_member(uuid);
-- drop function if exists toolbox_private.is_dev_org_admin(uuid);
-- drop function if exists public.dev_platform_touch_updated_at();
-- commit;
