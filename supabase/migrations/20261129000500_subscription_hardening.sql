-- Toolbox billing hardening. Additive and rerunnable: no row is deleted and no
-- existing column changes type. Apply after supabase/subscriptions.sql and
-- supabase/assistant-quotas.sql.
--
-- Why: the webhook used to guess the account from a tx_ref prefix, non-SUB
-- charges were dropped on the floor, renewals PATCHed the plan instead of
-- extending the period, and the Assistant quota was a set of constants in SQL
-- plus an email allowlist in JS. This migration moves plan semantics into the
-- database so a client cannot claim a tier and one file is not the source of
-- truth for limits.
begin;

create schema if not exists toolbox_private;

-- ---------------------------------------------------------------- subscriptions
-- Mirrors supabase/subscriptions.sql so this file is safe on a fresh project.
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

alter table toolbox_private.subscriptions
  add column if not exists provider_subscription_id text,
  add column if not exists plan_interval text,
  add column if not exists trial_ends_at timestamptz,
  add column if not exists grace_until timestamptz,
  add column if not exists admin_override boolean not null default false;

-- The column the tooling already writes is "interval"; plan_interval is the
-- name the billing plan asked for. Keep them in step rather than trusting JS.
create or replace function toolbox_private.sync_subscription_interval()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.plan_interval is null then new.plan_interval := new.interval; end if;
  if new.interval is null then new.interval := new.plan_interval; end if;
  new.updated_at := coalesce(new.updated_at, now());
  return new;
end;
$$;

drop trigger if exists sync_subscription_interval on toolbox_private.subscriptions;
create trigger sync_subscription_interval before insert or update on toolbox_private.subscriptions
for each row execute function toolbox_private.sync_subscription_interval();

create unique index if not exists toolbox_subscription_provider_id
  on toolbox_private.subscriptions(provider_subscription_id)
  where provider_subscription_id is not null;

-- ------------------------------------------------------------- payment plans
-- The Flutterwave payment_plan id per plan and interval, so the server stops
-- reading six environment variables and guessing.
create table if not exists toolbox_private.billing_payment_plans (
  plan text not null check (plan in ('plus','pro')),
  plan_interval text not null check (plan_interval in ('month','year')),
  currency text not null default 'NGN',
  provider text not null default 'flutterwave',
  provider_plan_id text,
  amount numeric(12,2),
  updated_at timestamptz not null default now(),
  primary key (plan, plan_interval, currency, provider)
);

insert into toolbox_private.billing_payment_plans(plan, plan_interval, currency, amount) values
  ('plus','month','NGN',2500), ('plus','year','NGN',25000),
  ('pro','month','NGN',6000),  ('pro','year','NGN',60000),
  ('plus','month','USD',3),    ('plus','year','USD',30),
  ('pro','month','USD',8),     ('pro','year','USD',80)
on conflict do nothing;

-- ------------------------------------------------------------------ charges
-- Every charge Flutterwave tells us about, once per tx_ref, including the ones
-- we cannot attribute to an account. Nothing is discarded any more.
create table if not exists toolbox_private.subscription_charges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  provider_tx_ref text not null,
  provider_subscription_id text,
  transaction_id text,
  plan text,
  plan_interval text,
  amount numeric(12,2),
  currency text,
  status text not null default 'unknown',
  event text not null default 'charge',
  matched boolean not null default false,
  paid_at timestamptz,
  raw jsonb,
  created_at timestamptz not null default now(),
  constraint subscription_charges_tx_ref_key unique (provider_tx_ref)
);

create index if not exists subscription_charges_subscription
  on toolbox_private.subscription_charges(provider_subscription_id);
create index if not exists subscription_charges_user_paid
  on toolbox_private.subscription_charges(user_id, paid_at desc);

alter table toolbox_private.subscription_charges enable row level security;
drop policy if exists subscription_charges_no_client on toolbox_private.subscription_charges;
-- Deliberately no client policy: service role only.
revoke all on toolbox_private.subscription_charges from public, anon, authenticated;

-- ------------------------------------------------------------- admin emails
-- The owner allowlist as data, not a string literal in a function body.
create table if not exists toolbox_private.admin_emails (
  email text primary key,
  note text,
  granted_at timestamptz not null default now()
);
alter table toolbox_private.admin_emails enable row level security;
revoke all on toolbox_private.admin_emails from public, anon, authenticated;

insert into toolbox_private.admin_emails(email, note) values
  ('meyigbenee@gmail.com','owner'), ('meyigbenee@icloud.com','owner'),
  ('laoluwaabiodun1@gmail.com','pre-existing exemption, review')
on conflict do nothing;

-- ------------------------------------------------------------- plan limits
-- One row per plan. The Assistant quota and the storage limits read this.
-- Free reproduces the old constants exactly; Plus and Pro scale from the
-- published entitlements in js/lib/plans.js.
create table if not exists toolbox_private.plan_limits (
  plan text primary key check (plan in ('free','plus','pro')),
  assistant_messages_per_day integer not null check (assistant_messages_per_day > 0),
  assistant_requests_per_day integer not null check (assistant_requests_per_day > 0),
  assistant_requests_per_minute integer not null check (assistant_requests_per_minute > 0),
  assistant_burst integer not null check (assistant_burst > 0),
  assistant_light_per_day integer not null check (assistant_light_per_day > 0),
  assistant_max_steps_per_turn integer not null check (assistant_max_steps_per_turn > 0),
  cloud_storage_mb integer not null check (cloud_storage_mb > 0),
  max_upload_mb integer not null check (max_upload_mb > 0),
  history_days integer not null check (history_days > 0),
  updated_at timestamptz not null default now()
);

insert into toolbox_private.plan_limits values
  ('free',   40,  150, 20,  8, 120,  16,   250,  25,   30, now()),
  ('plus',  300,  600, 30, 12, 600,  24,  5000, 100,  365, now()),
  ('pro',  2000, 3000, 40, 20, 2000, 32, 25000, 250, 3650, now())
on conflict (plan) do nothing;

alter table toolbox_private.plan_limits enable row level security;
revoke all on toolbox_private.plan_limits from public, anon, authenticated;

-- ------------------------------------------------- single active-plan rule
-- One implementation. A paid plan is in force until the later of the paid
-- period end and any grace window; "canceled" keeps the paid period, exactly
-- as js/lib/plans.js already did.
create or replace function toolbox_private.active_plan(p_user uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((
    select s.plan from toolbox_private.subscriptions s
    where s.user_id = p_user
      and s.plan <> 'free'
      and s.status in ('active','past_due','trialing','canceled')
      and coalesce(s.grace_until, s.current_period_end, 'infinity'::timestamptz) > now()
  ), 'free');
$$;

create or replace function toolbox_private.is_admin(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(
    select 1 from toolbox_private.subscriptions s where s.user_id = p_user and s.admin_override
  ) or exists(
    select 1 from auth.users u
    join toolbox_private.admin_emails a on a.email = lower(u.email)
    where u.id = p_user and u.email_confirmed_at is not null
  );
$$;

create or replace function toolbox_private.subscription_summary(p_user uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'plan', toolbox_private.active_plan(p_user),
    'status', coalesce((select status from toolbox_private.subscriptions where user_id = p_user), 'none'),
    'currentPeriodEnd', (select current_period_end from toolbox_private.subscriptions where user_id = p_user),
    'graceUntil', (select grace_until from toolbox_private.subscriptions where user_id = p_user),
    'cancelAtPeriodEnd', coalesce((select cancel_at_period_end from toolbox_private.subscriptions where user_id = p_user), false),
    'adminOverride', toolbox_private.is_admin(p_user)
  );
$$;

grant execute on function toolbox_private.active_plan(uuid) to service_role;
grant execute on function toolbox_private.is_admin(uuid) to service_role;
grant execute on function toolbox_private.subscription_summary(uuid) to service_role;

-- ------------------------------------------------------- the limits in force
create or replace function toolbox_private.limits_for(p_user uuid)
returns toolbox_private.plan_limits language sql stable security definer set search_path = '' as $$
  select * from toolbox_private.plan_limits where plan = toolbox_private.active_plan(p_user);
$$;
revoke all on function toolbox_private.limits_for(uuid) from public, anon, authenticated;

-- What the browser and the storage worker ask for. Returns limits, never money.
create or replace function public.toolbox_storage_limits()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v toolbox_private.plan_limits; v_plan text;
begin
  if v_user is null then raise exception 'Sign in to Toolbox first.' using errcode = '42501'; end if;
  v_plan := toolbox_private.active_plan(v_user);
  select * into v from toolbox_private.plan_limits where plan = v_plan;
  if not found then select * into v from toolbox_private.plan_limits where plan = 'free'; end if;
  return jsonb_build_object('plan', v_plan, 'maxUploadMb', v.max_upload_mb, 'cloudStorageMb', v.cloud_storage_mb);
end;
$$;
revoke all on function public.toolbox_storage_limits() from public, anon;
grant execute on function public.toolbox_storage_limits() to authenticated;

-- ------------------------------------------------------- Assistant quota
-- Same behaviour, but every limit comes from the plan in force. A client
-- cannot claim a tier because the tier is read from subscriptions here, and
-- the constants that lived in js and in SQL now live in plan_limits.
create or replace function toolbox_private.assistant_quota_summary(p_user uuid, p_now timestamptz, p_unlimited boolean)
returns jsonb language plpgsql stable set search_path = '' as $$
declare v toolbox_private.plan_limits; a toolbox_private.assistant_quota_accounts;
begin
  select * into v from toolbox_private.plan_limits where plan = toolbox_private.active_plan(p_user);
  if not found then select * into v from toolbox_private.plan_limits where plan = 'free'; end if;
  select * into a from toolbox_private.assistant_quota_accounts where user_id = p_user;
  return jsonb_build_object(
    'isUnlimited', p_unlimited,
    'plan', toolbox_private.active_plan(p_user),
    'messagesUsed', coalesce(a.messages_count, 0),
    'messagesLimit', case when p_unlimited then null else v.assistant_messages_per_day end,
    'messagesRemaining', case when p_unlimited then null else greatest(0, v.assistant_messages_per_day - coalesce(a.messages_count,0)) end,
    'lightRemaining', case when p_unlimited then null else greatest(0, v.assistant_light_per_day - coalesce(a.light_count,0)) end,
    'burstRemaining', case when p_unlimited then null else greatest(0, v.assistant_burst - (select count(*) from toolbox_private.assistant_quota_turns t where t.user_id = p_user and t.counted and t.started_at > p_now - interval '1 minute')) end,
    'requestsUsed', coalesce(a.requests_count, 0),
    'requestsRemaining', case when p_unlimited then null else greatest(0, v.assistant_requests_per_day - coalesce(a.requests_count,0)) end,
    'resetsAt', to_char((coalesce(a.usage_day, (p_now at time zone 'UTC')::date) + 1)::timestamp, 'YYYY-MM-DD"T"HH24:MI:SS".000Z"'),
    'storage', 'shared'
  );
end;
$$;

create or replace function public.toolbox_assistant_quota(
  p_action text, p_reservation_id uuid default null, p_turn_key text default null, p_light boolean default false
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid(); v_now timestamptz; v_day date; v_unlimited boolean;
  v_plan text; v_limits toolbox_private.plan_limits;
  v_account toolbox_private.assistant_quota_accounts;
  v_turn toolbox_private.assistant_quota_turns;
  v_receipt toolbox_private.assistant_quota_reservations;
  v_recent integer; v_oldest timestamptz; v_removed integer; v_charged boolean;
  v_reason text; v_retry integer := 0;
begin
  if v_user is null then raise exception 'Sign in to Toolbox first.' using errcode='42501'; end if;
  if p_action not in ('summary','reserve') or p_action is null then raise exception 'Invalid quota operation'; end if;
  if p_action='reserve' and (p_reservation_id is null or (p_turn_key is not null and p_turn_key !~ '^[A-Za-z0-9_-]{8,128}:[a-f0-9]{64}$')) then raise exception 'Invalid quota reservation'; end if;

  -- A row lock serializes this user's operations across every gateway instance.
  -- Different users proceed independently. Compute the day after acquiring it.
  insert into toolbox_private.assistant_quota_accounts(user_id, usage_day)
    values(v_user, (clock_timestamp() at time zone 'UTC')::date) on conflict do nothing;
  select * into v_account from toolbox_private.assistant_quota_accounts where user_id=v_user for update;
  v_now := clock_timestamp(); v_day := (v_now at time zone 'UTC')::date;
  if v_account.usage_day <> v_day then
    update toolbox_private.assistant_quota_accounts set usage_day=v_day,messages_count=0,requests_count=0,light_count=0 where user_id=v_user;
  end if;

  -- The plan decides the limits. Administrators are named in a table, not in this body.
  v_plan := toolbox_private.active_plan(v_user);
  select * into v_limits from toolbox_private.plan_limits where plan=v_plan;
  if not found then select * into v_limits from toolbox_private.plan_limits where plan='free'; end if;
  select toolbox_private.is_admin(v_user)
    or exists(select 1 from toolbox_private.assistant_quota_exemptions where user_id=v_user)
    or exists(select 1 from toolbox_private.trusted_users where user_id=v_user) into v_unlimited;

  -- Refund abandoned pending replies, but never refund provider work attempts.
  -- The lease is longer than the gateway's maximum reply duration.
  update toolbox_private.assistant_quota_reservations set status='failed'
    where user_id=v_user and status='pending' and expires_at<=v_now;
  update toolbox_private.assistant_quota_turns t set steps=(select count(*) from toolbox_private.assistant_quota_reservations r where r.turn_id=t.id and r.status<>'failed')
    where t.user_id=v_user and t.counted;
  select count(*) into v_removed from toolbox_private.assistant_quota_turns where user_id=v_user and counted and steps=0 and usage_day=v_day;
  update toolbox_private.assistant_quota_accounts set messages_count=greatest(0,messages_count-v_removed) where user_id=v_user;
  update toolbox_private.assistant_quota_turns set counted=false where user_id=v_user and counted and steps=0;
  delete from toolbox_private.assistant_quota_turns where user_id=v_user and usage_day<v_day-2;
  select * into v_account from toolbox_private.assistant_quota_accounts where user_id=v_user;

  if p_action='summary' then return toolbox_private.assistant_quota_summary(v_user,v_now,v_unlimited); end if;
  select * into v_receipt from toolbox_private.assistant_quota_reservations where id=p_reservation_id;
  if found then
    -- Retrying a timed-out reserve must return the same receipt without charging twice.
    if v_receipt.user_id<>v_user or v_receipt.status<>'pending' then raise exception 'Reservation unavailable'; end if;
    select * into v_turn from toolbox_private.assistant_quota_turns where id=v_receipt.turn_id;
    if v_turn.turn_key is distinct from p_turn_key then raise exception 'Reservation does not match this task'; end if;
    return jsonb_build_object('allowed',true,'charged',v_receipt.charged,'reservationId',v_receipt.id,'summary',toolbox_private.assistant_quota_summary(v_user,v_now,v_unlimited));
  end if;
  -- Light turn: one cheap step, its own daily allowance, still inside the per-minute step limit.
  if coalesce(p_light,false) then
    select count(*),min(created_at) into v_recent,v_oldest from toolbox_private.assistant_quota_reservations where user_id=v_user and created_at>v_now-interval '1 minute';
    if not v_unlimited and v_account.light_count>=v_limits.assistant_light_per_day then
      return jsonb_build_object('allowed',false,'status',429,'reason','Daily small-talk limit reached. Ask the Assistant to do something, or come back tomorrow.','retryAfter',greatest(0,ceil(extract(epoch from ((v_day+1)::timestamp at time zone 'UTC')-v_now))));
    elsif not v_unlimited and v_recent>=v_limits.assistant_requests_per_minute then
      return jsonb_build_object('allowed',false,'status',429,'reason','The Assistant is handling too many steps. Please wait a minute and try again.','retryAfter',greatest(0,ceil(extract(epoch from v_oldest+interval '1 minute'-v_now))));
    end if;
    insert into toolbox_private.assistant_quota_turns(user_id,usage_day,turn_key,started_at,last_at,counted)
      values(v_user,v_day,p_turn_key,v_now,v_now,false) returning * into v_turn;
    update toolbox_private.assistant_quota_accounts set light_count=light_count+1 where user_id=v_user;
    insert into toolbox_private.assistant_quota_reservations(id,user_id,turn_id,created_at,expires_at,charged)
      values(p_reservation_id,v_user,v_turn.id,v_now,v_now+interval '15 minutes',false);
    return jsonb_build_object('allowed',true,'charged',false,'reservationId',p_reservation_id,'summary',toolbox_private.assistant_quota_summary(v_user,v_now,v_unlimited));
  end if;
  if p_turn_key is not null then
    select * into v_turn from toolbox_private.assistant_quota_turns where user_id=v_user and usage_day=v_day and turn_key=p_turn_key and counted
      and last_at>v_now-interval '30 minutes' order by last_at desc limit 1;
  end if;
  if not v_unlimited and v_account.requests_count>=v_limits.assistant_requests_per_day then
    v_reason := 'Daily Assistant work limit reached. It resets at midnight UTC.';
    v_retry := ceil(extract(epoch from ((v_day+1)::timestamp at time zone 'UTC')-v_now));
  else
    select count(*),min(created_at) into v_recent,v_oldest from toolbox_private.assistant_quota_reservations where user_id=v_user and created_at>v_now-interval '1 minute';
    if not v_unlimited and v_recent>=v_limits.assistant_requests_per_minute then
      v_reason := 'The Assistant is handling too many steps. Please wait a minute and try again.';
      v_retry := ceil(extract(epoch from v_oldest+interval '1 minute'-v_now));
    elsif not v_unlimited and v_turn.id is not null and v_turn.steps>=v_limits.assistant_max_steps_per_turn then
      v_reason := 'This Assistant task has used its available steps. Start a new message.';
    elsif v_turn.id is null and not v_unlimited and v_account.messages_count>=v_limits.assistant_messages_per_day then
      v_reason := 'Daily Assistant message limit reached. It resets at midnight UTC.';
      v_retry := ceil(extract(epoch from ((v_day+1)::timestamp at time zone 'UTC')-v_now));
    elsif v_turn.id is null and not v_unlimited then
      select count(*),min(started_at) into v_recent,v_oldest from toolbox_private.assistant_quota_turns where user_id=v_user and counted and started_at>v_now-interval '1 minute';
      if v_recent>=v_limits.assistant_burst then
        v_reason := 'Too many Assistant messages in one minute. Please wait and try again.';
        v_retry := ceil(extract(epoch from v_oldest+interval '1 minute'-v_now));
      end if;
    end if;
  end if;
  if v_reason is not null then return jsonb_build_object('allowed',false,'status',429,'reason',v_reason,'retryAfter',greatest(0,v_retry)); end if;

  v_charged := v_turn.id is null;
  if v_charged then
    insert into toolbox_private.assistant_quota_turns(user_id,usage_day,turn_key,started_at,last_at)
      values(v_user,v_day,p_turn_key,v_now,v_now) returning * into v_turn;
    update toolbox_private.assistant_quota_accounts set messages_count=messages_count+1 where user_id=v_user;
  else
    update toolbox_private.assistant_quota_turns set steps=steps+1,last_at=v_now where id=v_turn.id;
  end if;
  update toolbox_private.assistant_quota_accounts set requests_count=requests_count+1 where user_id=v_user;
  insert into toolbox_private.assistant_quota_reservations(id,user_id,turn_id,created_at,expires_at,charged)
    values(p_reservation_id,v_user,v_turn.id,v_now,v_now+interval '15 minutes',v_charged);
  return jsonb_build_object('allowed',true,'charged',v_charged,'reservationId',p_reservation_id,'summary',toolbox_private.assistant_quota_summary(v_user,v_now,v_unlimited));
end;
$$;

revoke all on function toolbox_private.assistant_quota_summary(uuid,timestamptz,boolean) from public,anon,authenticated;
revoke all on function public.toolbox_assistant_quota(text,uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.toolbox_assistant_quota(text,uuid,text,boolean) to authenticated;

commit;
