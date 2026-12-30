-- =============================================================================
-- Migration: 20261230203000_developer_approval_gate.sql
-- Toolbox Developer Platform — Exclusive Developer & Super Admin Approval Gate
-- =============================================================================
-- Enforces that only explicitly approved developer accounts and the platform
-- Super Administrator (meyigbenee@icloud.com) can access developers.tlbox.app.
-- Prevents ordinary Toolbox users from self-inserting or self-approving.
-- =============================================================================

begin;

alter table public.developer_profiles
  add column if not exists approved boolean not null default false,
  add column if not exists approved_at timestamptz,
  add column if not exists approved_by uuid references auth.users(id) on delete set null;

create index if not exists idx_developer_profiles_approved_status
  on public.developer_profiles(approved, status);

-- Seed canonical Super Administrator (meyigbenee@icloud.com) as approved developer
insert into public.developer_profiles (
  user_id,
  handle,
  display_name,
  account_type,
  status,
  verified,
  approved,
  approved_at,
  loom_publisher_handle
)
select
  u.id,
  'madselkie',
  coalesce(u.raw_user_meta_data->>'full_name', 'MADSELKIE'),
  'individual',
  'active',
  true,
  true,
  now(),
  'madselkie'
from auth.users u
where lower(u.email) = 'meyigbenee@icloud.com'
on conflict (user_id) do update set
  approved = true,
  verified = true,
  status = 'active',
  approved_at = coalesce(public.developer_profiles.approved_at, now()),
  updated_at = now();

-- Prevent ordinary users from self-inserting developer profiles
drop policy if exists dev_profiles_insert_own on public.developer_profiles;
create policy dev_profiles_insert_admin_only on public.developer_profiles
  for insert to authenticated
  with check (
    (select toolbox_private.is_admin_owner())
  );

-- Prevent non-admin developers from self-approving, self-verifying, or unsuspending
create or replace function public.prevent_developer_privilege_escalation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated' and not toolbox_private.is_admin_owner() then
    if new.approved is distinct from old.approved
       or new.approved_at is distinct from old.approved_at
       or new.approved_by is distinct from old.approved_by
       or new.verified is distinct from old.verified
       or new.status is distinct from old.status then
      raise exception 'Developer approval and verification status can only be changed by an administrator.'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_dev_profiles_no_self_approval on public.developer_profiles;
create trigger trg_dev_profiles_no_self_approval
  before update on public.developer_profiles
  for each row execute function public.prevent_developer_privilege_escalation();

do $$
begin
  if to_regclass('public.loom_schema_migrations') is not null then
    insert into public.loom_schema_migrations (version, description)
    values (
      '20261230203000_developer_approval_gate',
      'Restrict developer portal access exclusively to approved developer accounts and Super Administrator'
    )
    on conflict (version) do nothing;
  end if;
end $$;

commit;
