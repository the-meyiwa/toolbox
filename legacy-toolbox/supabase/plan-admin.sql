-- Toolbox Admin: subscribers, and the limits each plan actually gets.
-- Run once in the Supabase SQL editor, after admin.sql and
-- supabase/migrations/20261129000500_subscription_hardening.sql. Rerunnable.
--
-- The numbers the Assistant and the storage worker enforce already live in
-- toolbox_private.plan_limits, read by toolbox_private.active_plan and
-- public.toolbox_storage_limits. This file adds the owner's side of that
-- table, so changing a plan here changes it for everyone on that plan.
-- Nothing here charges anybody.

begin;

create schema if not exists toolbox_private;

-- The flags the catalog shows, beside the numbers the database enforces.
alter table toolbox_private.plan_limits add column if not exists early_access boolean not null default false;
alter table toolbox_private.plan_limits add column if not exists priority_support boolean not null default false;
alter table toolbox_private.plan_limits add column if not exists assistant_model_tier text not null default 'standard';

update toolbox_private.plan_limits set early_access = true where plan in ('plus','pro');
update toolbox_private.plan_limits set priority_support = true where plan = 'pro';
update toolbox_private.plan_limits set assistant_model_tier = 'preferred' where plan = 'pro';

alter table toolbox_private.plan_limits drop constraint if exists plan_limits_model_tier_check;
alter table toolbox_private.plan_limits add constraint plan_limits_model_tier_check
  check (assistant_model_tier in ('standard','preferred'));

-- ------------------------------------------------------------ the matrix
-- For the browser and the server: every plan's effective limits. Not money,
-- not people, so it is readable with the anonymous key.
create or replace function public.toolbox_plan_limits()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(plan, jsonb_build_object(
    'plan', plan,
    'assistantTurnsPerDay', assistant_messages_per_day,
    'assistantRequestsPerDay', assistant_requests_per_day,
    'assistantRequestsPerMinute', assistant_requests_per_minute,
    'assistantBurst', assistant_burst,
    'assistantLightPerDay', assistant_light_per_day,
    'assistantMaxStepsPerTurn', assistant_max_steps_per_turn,
    'cloudStorageMb', cloud_storage_mb,
    'maxUploadMb', max_upload_mb,
    'historyDays', history_days,
    'earlyAccess', early_access,
    'prioritySupport', priority_support,
    'assistantModelTier', assistant_model_tier,
    'updatedAt', updated_at
  )), '{}'::jsonb) from toolbox_private.plan_limits;
$$;
revoke all on function public.toolbox_plan_limits() from public;
grant execute on function public.toolbox_plan_limits() to anon, authenticated;

-- The same matrix, for the owner only, with the write path beside it.
create or replace function public.admin_plan_limits()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform toolbox_private.require_owner();
  return public.toolbox_plan_limits();
end;
$$;
revoke all on function public.admin_plan_limits() from public, anon;
grant execute on function public.admin_plan_limits() to authenticated;

create or replace function public.admin_save_plan_limits(p_plan text, p_limits jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_plan text := lower(trim(coalesce(p_plan, '')));
  -- Generous but bounded: a typo must not hand out a million messages a day.
  cap constant integer := 1000000;
begin
  perform toolbox_private.require_owner();
  if v_plan not in ('free','plus','pro') then
    raise exception 'Unknown plan.' using errcode = '22023';
  end if;
  if p_limits is null or jsonb_typeof(p_limits) <> 'object' then
    raise exception 'Send the limits as an object.' using errcode = '22023';
  end if;

  update toolbox_private.plan_limits l set
    assistant_messages_per_day = least(greatest(coalesce((p_limits->>'assistantTurnsPerDay')::integer, l.assistant_messages_per_day), 1), cap),
    assistant_requests_per_day = least(greatest(coalesce((p_limits->>'assistantRequestsPerDay')::integer, l.assistant_requests_per_day), 1), cap),
    assistant_requests_per_minute = least(greatest(coalesce((p_limits->>'assistantRequestsPerMinute')::integer, l.assistant_requests_per_minute), 1), cap),
    assistant_burst = least(greatest(coalesce((p_limits->>'assistantBurst')::integer, l.assistant_burst), 1), cap),
    assistant_light_per_day = least(greatest(coalesce((p_limits->>'assistantLightPerDay')::integer, l.assistant_light_per_day), 1), cap),
    assistant_max_steps_per_turn = least(greatest(coalesce((p_limits->>'assistantMaxStepsPerTurn')::integer, l.assistant_max_steps_per_turn), 1), cap),
    cloud_storage_mb = least(greatest(coalesce((p_limits->>'cloudStorageMb')::integer, l.cloud_storage_mb), 1), cap),
    max_upload_mb = least(greatest(coalesce((p_limits->>'maxUploadMb')::integer, l.max_upload_mb), 1), cap),
    history_days = least(greatest(coalesce((p_limits->>'historyDays')::integer, l.history_days), 1), 36500),
    early_access = coalesce((p_limits->>'earlyAccess')::boolean, l.early_access),
    priority_support = coalesce((p_limits->>'prioritySupport')::boolean, l.priority_support),
    assistant_model_tier = case when p_limits->>'assistantModelTier' in ('standard','preferred')
      then p_limits->>'assistantModelTier' else l.assistant_model_tier end,
    updated_at = now()
  where l.plan = v_plan;

  if not found then raise exception 'That plan is not in plan_limits.' using errcode = 'P0002'; end if;
  return public.admin_plan_limits();
end;
$$;
revoke all on function public.admin_save_plan_limits(text, jsonb) from public, anon;
grant execute on function public.admin_save_plan_limits(text, jsonb) to authenticated;

-- --------------------------------------------------------- the subscribers
create or replace function public.admin_list_subscribers(p_query text default '', p_limit integer default 50, p_offset integer default 0)
returns table(user_id uuid, email text, username text, display_name text, plan text, status text,
              billing_interval text, currency text, amount numeric, current_period_end timestamptz, grace_until timestamptz,
              cancel_at_period_end boolean, admin_override boolean, provider text, updated_at timestamptz, total bigint)
language plpgsql stable security definer set search_path = '' as $$
declare q text := lower(trim(coalesce(p_query, '')));
begin
  perform toolbox_private.require_owner();
  q := replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_');
  return query
  select s.user_id, u.email::text, p.username, p.display_name, s.plan, s.status,
         s.interval, s.currency, s.amount, s.current_period_end, s.grace_until,
         s.cancel_at_period_end, s.admin_override, s.provider, s.updated_at,
         count(*) over ()
    from toolbox_private.subscriptions s
    join auth.users u on u.id = s.user_id
    left join public.profiles p on p.id = s.user_id
   where s.plan <> 'free'
     and (q = '' or lower(u.email) like '%' || q || '%' or lower(coalesce(p.username, '')) like '%' || q || '%'
          or lower(coalesce(p.display_name, '')) like '%' || q || '%')
   order by s.current_period_end desc nulls last, s.updated_at desc
   limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0);
end;
$$;
revoke all on function public.admin_list_subscribers(text, integer, integer) from public, anon;
grant execute on function public.admin_list_subscribers(text, integer, integer) to authenticated;

-- Put someone on a plan without taking money: a comp, a correction, a fix.
create or replace function public.admin_grant_plan(p_user uuid, p_plan text, p_interval text default 'month',
                                                   p_days integer default null, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_plan text := lower(trim(coalesce(p_plan, '')));
  v_interval text := case when p_interval in ('month','year') then p_interval else 'month' end;
  v_days integer := coalesce(p_days, case when p_interval = 'year' then 365 else 30 end);
begin
  perform toolbox_private.require_owner();
  if v_plan not in ('plus','pro') then
    raise exception 'Granting is for Plus or Pro.' using errcode = '22023';
  end if;
  if v_days < 1 or v_days > 3650 then
    raise exception 'Days must be between 1 and 3650.' using errcode = '22023';
  end if;
  if not exists (select 1 from auth.users where id = p_user) then
    raise exception 'No such account.' using errcode = 'P0002';
  end if;

  insert into toolbox_private.subscriptions as s
    (user_id, plan, status, interval, currency, amount, provider, started_at, current_period_end, cancel_at_period_end, admin_override, updated_at)
  values
    (p_user, v_plan, 'active', v_interval, 'NGN', 0, 'admin', now(), now() + make_interval(days => v_days), false, true, now())
  on conflict (user_id) do update set
    plan = excluded.plan, status = 'active', interval = excluded.interval,
    current_period_end = now() + make_interval(days => v_days),
    grace_until = null, cancel_at_period_end = false, admin_override = true, updated_at = now();

  insert into toolbox_private.subscription_events (user_id, tx_ref, plan, interval, amount, currency, event)
  values (p_user, 'admin-' || gen_random_uuid()::text, v_plan, v_interval, 0, 'NGN',
          coalesce(nullif(trim(p_note), ''), 'admin grant'));
end;
$$;
revoke all on function public.admin_grant_plan(uuid, text, text, integer, text) from public, anon;
grant execute on function public.admin_grant_plan(uuid, text, text, integer, text) to authenticated;

-- More time on the plan they are on: from the period end, not from today.
create or replace function public.admin_extend_plan(p_user uuid, p_days integer)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare v_end timestamptz;
begin
  perform toolbox_private.require_owner();
  if p_days is null or p_days < 1 or p_days > 3650 then
    raise exception 'Days must be between 1 and 3650.' using errcode = '22023';
  end if;
  update toolbox_private.subscriptions s set
    current_period_end = greatest(coalesce(s.current_period_end, now()), now()) + make_interval(days => p_days),
    status = 'active', cancel_at_period_end = false, updated_at = now()
  where s.user_id = p_user and s.plan <> 'free'
  returning s.current_period_end into v_end;
  if v_end is null then raise exception 'That account is not on a paid plan.' using errcode = 'P0002'; end if;
  insert into toolbox_private.subscription_events (user_id, tx_ref, plan, interval, amount, currency, event)
    select p_user, 'admin-' || gen_random_uuid()::text, s.plan, s.interval, 0, coalesce(s.currency, 'NGN'), 'admin extend'
      from toolbox_private.subscriptions s where s.user_id = p_user;
  return v_end;
end;
$$;
revoke all on function public.admin_extend_plan(uuid, integer) from public, anon;
grant execute on function public.admin_extend_plan(uuid, integer) to authenticated;

-- Back to Free, now, whatever the period said.
create or replace function public.admin_revoke_plan(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform toolbox_private.require_owner();
  update toolbox_private.subscriptions s set
    plan = 'free', status = 'canceled', current_period_end = now(), grace_until = null,
    cancel_at_period_end = true, admin_override = false, updated_at = now()
  where s.user_id = p_user;
  if not found then raise exception 'That account has no subscription to revoke.' using errcode = 'P0002'; end if;
  insert into toolbox_private.subscription_events (user_id, tx_ref, plan, interval, amount, currency, event)
  values (p_user, 'admin-' || gen_random_uuid()::text, 'free', null, 0, 'NGN', 'admin revoke');
end;
$$;
revoke all on function public.admin_revoke_plan(uuid) from public, anon;
grant execute on function public.admin_revoke_plan(uuid) to authenticated;

commit;
