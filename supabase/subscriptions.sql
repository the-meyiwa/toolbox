-- Toolbox subscriptions. Run once in the Supabase SQL editor, after admin.sql.
-- Safe to rerun. Nothing here publishes a tool or bills anyone by itself.

begin;

create schema if not exists toolbox_private;

create table if not exists toolbox_private.subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan text not null check (plan in ('free','plus','pro')),
  status text not null check (status in ('pending','active','past_due','canceled','trialing')),
  interval text check (interval in ('month','year')),
  currency text check (currency in ('NGN','USD','CAD','GBP')),
  amount numeric(12,2) check (amount >= 0),
  provider text not null default 'flutterwave',
  provider_ref text,
  started_at timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists toolbox_subscription_ref on toolbox_private.subscriptions(provider_ref);
create index if not exists toolbox_subscription_period on toolbox_private.subscriptions(current_period_end);

-- Every payment that ever started or extended a plan, once each.
create table if not exists toolbox_private.subscription_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  tx_ref text unique not null,
  transaction_id text,
  plan text not null,
  interval text,
  amount numeric(12,2),
  currency text,
  event text not null default 'payment',
  created_at timestamptz not null default now()
);

alter table toolbox_private.subscriptions enable row level security;
alter table toolbox_private.subscription_events enable row level security;
revoke all on toolbox_private.subscriptions, toolbox_private.subscription_events from public, anon, authenticated;

-- The plan in force for an account right now: the paid plan until the period
-- ends, Free after that. The server uses this; so may future policies.
create or replace function toolbox_private.active_plan(p_user uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((
    select s.plan from toolbox_private.subscriptions s
    where s.user_id = p_user
      and s.plan <> 'free'
      and s.status in ('active','past_due','trialing')
      and (s.current_period_end is null or s.current_period_end > now())
  ), 'free');
$$;

create or replace function toolbox_private.subscription_summary(p_user uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'plan', toolbox_private.active_plan(p_user),
    'status', coalesce((select status from toolbox_private.subscriptions where user_id = p_user), 'none'),
    'currentPeriodEnd', (select current_period_end from toolbox_private.subscriptions where user_id = p_user),
    'cancelAtPeriodEnd', coalesce((select cancel_at_period_end from toolbox_private.subscriptions where user_id = p_user), false)
  );
$$;

grant execute on function toolbox_private.active_plan(uuid) to service_role;
grant execute on function toolbox_private.subscription_summary(uuid) to service_role;

commit;
