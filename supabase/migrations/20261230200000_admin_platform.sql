-- =============================================================================
-- Toolbox Administration Platform (admin.tlbox.app)
-- Migration: 20261230200000_admin_platform.sql
--
-- Additive, idempotent, non-destructive PostgreSQL migration for:
--   1. Role-Based Access Control (6 admin roles) in toolbox_private.admin_accounts
--   2. Server-tracked revocable admin sessions (toolbox_private.admin_sessions)
--   3. Hashed one-time MFA recovery codes (toolbox_private.admin_mfa_recovery_codes)
--   4. Append-only immutable admin audit trail (toolbox_private.admin_audit_logs)
--   5. Security & auth rate-limit events (toolbox_private.admin_security_events)
--   6. Auth rate-limit & brute-force lockout buckets (toolbox_private.admin_auth_attempts)
--   7. Platform feature flags (toolbox_private.admin_feature_flags)
--   8. Platform security & operational settings (toolbox_private.admin_platform_settings)
--
-- Security invariants:
--   * All admin governance tables live in non-exposed schema `toolbox_private`
--   * RLS enabled on every table; zero direct access for `public`, `anon`, `authenticated`
--   * `meyigbenee@icloud.com` seeded as canonical active Super Administrator
--   * Append-only immutability trigger prevents UPDATE/DELETE on audit logs
--   * Preserves all existing Toolbox tables, policies, and RPCs untouched
-- =============================================================================

begin;

create schema if not exists toolbox_private;
revoke all on schema toolbox_private from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 1. Administrator Accounts & RBAC
-- -----------------------------------------------------------------------------
create table if not exists toolbox_private.admin_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users(id) on delete set null,
  email text not null unique check (email = lower(btrim(email)) and position('@' in email) > 1),
  display_name text,
  role text not null check (
    role in (
      'super_admin',
      'platform_admin',
      'ops_admin',
      'security_admin',
      'support_admin',
      'read_only_admin'
    )
  ),
  status text not null default 'active' check (status in ('active', 'suspended', 'revoked')),
  mfa_required boolean not null default true,
  mfa_enrolled_at timestamptz,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz not null default now(),
  last_login_at timestamptz,
  last_active_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_admin_accounts_user_id
  on toolbox_private.admin_accounts(user_id)
  where user_id is not null;
create index if not exists idx_admin_accounts_role_status
  on toolbox_private.admin_accounts(role, status);

-- Seed canonical Super Administrator (meyigbenee@icloud.com) and link user_id if already registered
insert into toolbox_private.admin_accounts (
  user_id,
  email,
  display_name,
  role,
  status,
  mfa_required,
  notes
)
select
  u.id,
  'meyigbenee@icloud.com',
  coalesce(u.raw_user_meta_data->>'full_name', 'Toolbox Super Administrator'),
  'super_admin',
  'active',
  true,
  'Primary bootstrap Super Administrator'
from (select 1) as seed
left join auth.users u on lower(u.email) = 'meyigbenee@icloud.com'
on conflict (email) do update set
  user_id = coalesce(toolbox_private.admin_accounts.user_id, excluded.user_id),
  role = 'super_admin',
  status = 'active',
  mfa_required = true,
  updated_at = now();

-- Ensure meyigbenee@icloud.com is also present in legacy toolbox_private.admin_owners if that table exists
do $$
begin
  if to_regclass('toolbox_private.admin_owners') is not null then
    insert into toolbox_private.admin_owners(email)
    values ('meyigbenee@icloud.com')
    on conflict do nothing;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 2. Revocable Administrative Sessions
-- -----------------------------------------------------------------------------
create table if not exists toolbox_private.admin_sessions (
  id uuid primary key default gen_random_uuid(),
  admin_account_id uuid not null references toolbox_private.admin_accounts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  auth_session_id text,
  ip_hash text,
  user_agent text,
  aal text not null default 'aal1' check (aal in ('aal1', 'aal2')),
  mfa_verified_at timestamptz,
  reauthenticated_at timestamptz,
  last_activity_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  revoked_by uuid references auth.users(id) on delete set null,
  revoke_reason text,
  created_at timestamptz not null default now()
);

create index if not exists idx_admin_sessions_account_active
  on toolbox_private.admin_sessions(admin_account_id, revoked_at, expires_at desc);
create index if not exists idx_admin_sessions_user_id
  on toolbox_private.admin_sessions(user_id, created_at desc);

-- -----------------------------------------------------------------------------
-- 3. Hashed One-Time MFA Recovery Codes
-- -----------------------------------------------------------------------------
create table if not exists toolbox_private.admin_mfa_recovery_codes (
  id uuid primary key default gen_random_uuid(),
  admin_account_id uuid not null references toolbox_private.admin_accounts(id) on delete cascade,
  code_hash text not null check (length(code_hash) = 64),
  used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (admin_account_id, code_hash)
);

create index if not exists idx_admin_mfa_recovery_account
  on toolbox_private.admin_mfa_recovery_codes(admin_account_id)
  where used_at is null and revoked_at is null;

-- -----------------------------------------------------------------------------
-- 4. Append-Only Administrative Audit Trail
-- -----------------------------------------------------------------------------
create table if not exists toolbox_private.admin_audit_logs (
  id bigint generated always as identity primary key,
  correlation_id text not null,
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_email text,
  actor_role text,
  action text not null check (length(btrim(action)) between 2 and 120),
  category text not null check (
    category in (
      'authentication',
      'authorization',
      'users',
      'administrators',
      'tools_registry',
      'applications',
      'organizations',
      'workspaces',
      'security',
      'configuration',
      'operations',
      'notifications'
    )
  ),
  severity text not null default 'info' check (severity in ('info', 'warning', 'critical')),
  target_type text,
  target_id text,
  description text not null,
  result text not null check (result in ('success', 'denied', 'failure')),
  metadata jsonb not null default '{}'::jsonb,
  ip_hash text,
  user_agent text,
  created_at timestamptz not null default now()
);

create index if not exists idx_admin_audit_created_at
  on toolbox_private.admin_audit_logs(created_at desc);
create index if not exists idx_admin_audit_actor
  on toolbox_private.admin_audit_logs(actor_user_id, created_at desc);
create index if not exists idx_admin_audit_category_severity
  on toolbox_private.admin_audit_logs(category, severity, created_at desc);
create index if not exists idx_admin_audit_correlation
  on toolbox_private.admin_audit_logs(correlation_id);

-- Enforce strict append-only immutability at the database boundary
create or replace function toolbox_private.prevent_audit_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Administrative audit logs are append-only and cannot be modified or deleted.'
    using errcode = '42501';
end;
$$;

drop trigger if exists trg_admin_audit_logs_immutable on toolbox_private.admin_audit_logs;
create trigger trg_admin_audit_logs_immutable
  before update or delete on toolbox_private.admin_audit_logs
  for each row execute function toolbox_private.prevent_audit_mutation();

-- -----------------------------------------------------------------------------
-- 5. Security Events & Brute-Force Protection Buckets
-- -----------------------------------------------------------------------------
create table if not exists toolbox_private.admin_security_events (
  id bigint generated always as identity primary key,
  correlation_id text not null,
  event_type text not null,
  severity text not null check (severity in ('low', 'medium', 'high', 'critical')),
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_identifier_hash text,
  ip_hash text,
  user_agent text,
  summary text not null,
  details jsonb not null default '{}'::jsonb,
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_admin_security_events_created
  on toolbox_private.admin_security_events(created_at desc);
create index if not exists idx_admin_security_events_severity
  on toolbox_private.admin_security_events(severity, created_at desc);

create table if not exists toolbox_private.admin_auth_attempts (
  bucket_key text primary key,
  scope text not null check (scope in ('login', 'mfa', 'password_reset', 'reauth')),
  attempts integer not null default 0 check (attempts >= 0),
  window_started_at timestamptz not null default now(),
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists idx_admin_auth_attempts_locked
  on toolbox_private.admin_auth_attempts(locked_until)
  where locked_until is not null;

-- -----------------------------------------------------------------------------
-- 6. Feature Flags & Platform Settings
-- -----------------------------------------------------------------------------
create table if not exists toolbox_private.admin_feature_flags (
  key text primary key check (key ~ '^[a-z0-9][a-z0-9._-]{1,63}$'),
  name text not null,
  description text not null default '',
  enabled boolean not null default false,
  rollout_percentage integer not null default 0 check (rollout_percentage between 0 and 100),
  environment text not null default 'production' check (environment in ('production', 'staging', 'all')),
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists toolbox_private.admin_platform_settings (
  key text primary key check (key ~ '^[a-z0-9][a-z0-9._-]{1,63}$'),
  category text not null check (category in ('security', 'sessions', 'authentication', 'operations', 'general')),
  value jsonb not null,
  description text not null default '',
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into toolbox_private.admin_platform_settings (key, category, value, description)
values
  ('session.idle_timeout_minutes', 'sessions', '30'::jsonb, 'Maximum idle time before an administrative session expires.'),
  ('session.absolute_timeout_hours', 'sessions', '8'::jsonb, 'Maximum total lifetime of an administrative session before full re-authentication.'),
  ('session.reauth_window_minutes', 'sessions', '10'::jsonb, 'Fresh authentication window required for sensitive destructive operations.'),
  ('mfa.enforce_privileged_roles', 'security', 'true'::jsonb, 'Require verified TOTP MFA for Super, Platform, Operations, and Security Administrators.'),
  ('auth.max_failed_attempts', 'authentication', '5'::jsonb, 'Failed authentication attempts before temporary lockout.'),
  ('auth.lockout_duration_minutes', 'authentication', '15'::jsonb, 'Duration of temporary lockout after repeated authentication failures.'),
  ('operations.maintenance_mode', 'operations', 'false'::jsonb, 'Operational maintenance notice flag for administrative tracking.')
on conflict (key) do nothing;

-- -----------------------------------------------------------------------------
-- 7. Strict RLS & Privilege Isolation (Defense in Depth)
-- -----------------------------------------------------------------------------
alter table toolbox_private.admin_accounts enable row level security;
alter table toolbox_private.admin_sessions enable row level security;
alter table toolbox_private.admin_mfa_recovery_codes enable row level security;
alter table toolbox_private.admin_audit_logs enable row level security;
alter table toolbox_private.admin_security_events enable row level security;
alter table toolbox_private.admin_auth_attempts enable row level security;
alter table toolbox_private.admin_feature_flags enable row level security;
alter table toolbox_private.admin_platform_settings enable row level security;

revoke all on
  toolbox_private.admin_accounts,
  toolbox_private.admin_sessions,
  toolbox_private.admin_mfa_recovery_codes,
  toolbox_private.admin_audit_logs,
  toolbox_private.admin_security_events,
  toolbox_private.admin_auth_attempts,
  toolbox_private.admin_feature_flags,
  toolbox_private.admin_platform_settings
from public, anon, authenticated;

revoke all on function toolbox_private.prevent_audit_mutation() from public, anon, authenticated;

commit;
