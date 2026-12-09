-- Toolbox Rebirth: Real Linux Development Environments schema
-- Apply in Supabase SQL Editor. Idempotent and safe to re-run.
--
-- Security model:
--   - Authenticated users may SELECT only their own rows (auth.uid() = user_id).
--   - All INSERT / UPDATE / DELETE mutations are performed server-side by the Render API
--     using SUPABASE_SERVICE_ROLE_KEY (which bypasses RLS). Never expose the service role
--     key to the browser and never store Daytona API keys in this database.

create extension if not exists pgcrypto;

-- 1. Development Environments
create table if not exists public.development_environments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null default 'daytona',
  provider_environment_id text,
  name text not null check (char_length(name) between 1 and 80),
  operating_system text not null default 'ubuntu-24.04',
  template text not null default 'general' check (template in ('general', 'node', 'python', 'web')),
  resource_profile text not null default 'basic' check (resource_profile in ('basic', 'standard', 'advanced')),
  status text not null default 'creating' check (
    status in ('creating', 'starting', 'running', 'stopping', 'stopped', 'error', 'deleting')
  ),
  status_detail text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_active_at timestamptz not null default now(),
  last_started_at timestamptz
);

create index if not exists idx_dev_envs_user_id
  on public.development_environments(user_id, created_at desc);

create index if not exists idx_dev_envs_provider_ref
  on public.development_environments(provider, provider_environment_id)
  where provider_environment_id is not null;

-- 2. Terminal Sessions
create table if not exists public.terminal_sessions (
  id uuid primary key default gen_random_uuid(),
  environment_id uuid not null references public.development_environments(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  provider_session_id text not null,
  name text not null default 'Shell',
  status text not null default 'running' check (status in ('running', 'exited', 'closed')),
  cols integer not null default 120,
  rows integer not null default 32,
  cwd text not null default '/workspace',
  exit_code integer,
  started_at timestamptz not null default now(),
  last_active_at timestamptz not null default now(),
  ended_at timestamptz
);

create index if not exists idx_terminal_sessions_env
  on public.terminal_sessions(environment_id, started_at desc);

create index if not exists idx_terminal_sessions_user
  on public.terminal_sessions(user_id, status);

-- 3. Environment Usage Records
create table if not exists public.environment_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  environment_id uuid not null references public.development_environments(id) on delete cascade,
  cpu_usage numeric(6, 2),
  memory_usage bigint,
  storage_usage bigint,
  execution_seconds integer not null default 0,
  commands_count integer not null default 0,
  bytes_written bigint not null default 0,
  recorded_at timestamptz not null default now()
);

create index if not exists idx_env_usage_env_time
  on public.environment_usage(environment_id, recorded_at desc);

create index if not exists idx_env_usage_user_time
  on public.environment_usage(user_id, recorded_at desc);

-- 4. Audit Log (security and abuse accountability)
create table if not exists public.environment_audit_log (
  id bigserial primary key,
  user_id uuid references auth.users(id) on delete set null,
  environment_id uuid references public.development_environments(id) on delete set null,
  action text not null,
  outcome text not null check (outcome in ('allowed', 'denied', 'error')),
  detail text,
  ip_address text,
  created_at timestamptz not null default now()
);

create index if not exists idx_env_audit_user_time
  on public.environment_audit_log(user_id, created_at desc);

create index if not exists idx_env_audit_env_time
  on public.environment_audit_log(environment_id, created_at desc);

-- Updated-at trigger for development_environments
create or replace function public.touch_dev_env_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_dev_env_updated_at on public.development_environments;
create trigger trg_dev_env_updated_at
  before update on public.development_environments
  for each row execute function public.touch_dev_env_updated_at();

-- Row Level Security
alter table public.development_environments enable row level security;
alter table public.terminal_sessions enable row level security;
alter table public.environment_usage enable row level security;
alter table public.environment_audit_log enable row level security;

-- Drop existing policies before recreating for idempotency
drop policy if exists "Users read own development_environments" on public.development_environments;
create policy "Users read own development_environments"
  on public.development_environments for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users read own terminal_sessions" on public.terminal_sessions;
create policy "Users read own terminal_sessions"
  on public.terminal_sessions for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users read own environment_usage" on public.environment_usage;
create policy "Users read own environment_usage"
  on public.environment_usage for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users read own environment_audit_log" on public.environment_audit_log;
create policy "Users read own environment_audit_log"
  on public.environment_audit_log for select
  to authenticated
  using (auth.uid() = user_id);

-- Revoke direct client write privileges; all mutations go through the authenticated Render API.
revoke insert, update, delete on public.development_environments from anon, authenticated;
revoke insert, update, delete on public.terminal_sessions from anon, authenticated;
revoke insert, update, delete on public.environment_usage from anon, authenticated;
revoke insert, update, delete on public.environment_audit_log from anon, authenticated;
