-- Token-priced credits; run after admin.sql. Additive and safe to re-run.
-- Service-only settlement prevents clients inventing usage/refunds.
begin;
create schema if not exists toolbox_private;
create table if not exists toolbox_private.assistant_credit_accounts(
  user_id uuid not null references auth.users(id) on delete cascade, month date not null,
  spent bigint not null default 0 check(spent>=0), held bigint not null default 0 check(held>=0),
  primary key(user_id,month)
);
create table if not exists toolbox_private.assistant_credit_budgets(
  month date primary key, spent bigint not null default 0 check(spent>=0), held bigint not null default 0 check(held>=0)
);
create table if not exists toolbox_private.assistant_credit_attempts(
  id uuid primary key,user_id uuid not null references auth.users(id) on delete cascade,month date not null,
  provider text not null,model text not null,reserved bigint not null,paid_reserved bigint not null,
  actual bigint,estimated boolean not null default true,created_at timestamptz not null default now(),settled_at timestamptz,
  check(reserved>=0 and paid_reserved>=0 and paid_reserved<=reserved),check(actual>=0)
);
create index if not exists assistant_credit_attempts_user_time on toolbox_private.assistant_credit_attempts(user_id,created_at desc);
alter table toolbox_private.assistant_credit_accounts enable row level security;
alter table toolbox_private.assistant_credit_budgets enable row level security;
alter table toolbox_private.assistant_credit_attempts enable row level security;
revoke all on toolbox_private.assistant_credit_accounts,toolbox_private.assistant_credit_budgets,toolbox_private.assistant_credit_attempts from public,anon,authenticated;

create or replace function public.assistant_credit_summary()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid();m date:=date_trunc('month',now() at time zone 'UTC')::date;a toolbox_private.assistant_credit_accounts;unlimited boolean;
begin
  if u is null then raise exception 'Sign in to check credits.' using errcode='42501';end if;
  select * into a from toolbox_private.assistant_credit_accounts where user_id=u and month=m;
  unlimited:=toolbox_private.is_admin_owner();
  return jsonb_build_object('kind','credits','creditsUsed',coalesce(a.spent,0)/2000.0,'creditsReserved',coalesce(a.held,0)/2000.0,
    'creditsLimit',case when unlimited then null else 60000 end,'creditsRemaining',case when unlimited then null else greatest(0,120000000-coalesce(a.spent,0)-coalesce(a.held,0))/2000.0 end,
    'isUnlimited',unlimited,'resetsAt',(m+interval '1 month') at time zone 'UTC','storage','shared');
end $$;

create or replace function public.assistant_credit_reserve(p_id uuid,p_user uuid,p_provider text,p_model text,p_units bigint,p_paid_units bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare m date:=date_trunc('month',now() at time zone 'UTC')::date;a toolbox_private.assistant_credit_accounts;b toolbox_private.assistant_credit_budgets;r toolbox_private.assistant_credit_attempts;unlimited boolean;n integer;
begin
  if p_units is null or p_units<=0 or p_units>10000000000 or p_paid_units is null or p_paid_units not in(0,p_units) or p_provider not in('openai','gemini','groq','openrouter','deepseek') or p_model is null or length(p_model)>120 then raise exception 'Invalid reservation.';end if;
  if (p_provider='openai') is distinct from (p_paid_units=p_units) then raise exception 'Invalid paid reservation.';end if;
  -- One consistent lock order serializes concurrent reservations across API instances.
  insert into toolbox_private.assistant_credit_budgets(month) values(m) on conflict do nothing;
  select * into b from toolbox_private.assistant_credit_budgets where month=m for update;
  insert into toolbox_private.assistant_credit_accounts(user_id,month) values(p_user,m) on conflict do nothing;
  select * into a from toolbox_private.assistant_credit_accounts where user_id=p_user and month=m for update;
  select * into r from toolbox_private.assistant_credit_attempts where id=p_id;
  if found then
    if r.user_id<>p_user or r.provider<>p_provider or r.model<>p_model or r.reserved<>p_units or r.paid_reserved<>p_paid_units then raise exception 'Reservation mismatch.';end if;
    return jsonb_build_object('allowed',true,'id',r.id);
  end if;
  select exists(select 1 from auth.users where id=p_user and email_confirmed_at is not null and lower(email) in('meyigbenee@gmail.com','meyigbenee@icloud.com','laoluwaabiodun1@gmail.com')) into unlimited;
  if not unlimited and a.spent+a.held+p_units>120000000 then return jsonb_build_object('allowed',false,'code','credits_exhausted','reason','Not enough credits for this request. Try a smaller request or wait for your monthly refill.');end if;
  -- $9.50 leaves $0.50 outside the application guard for billing variation.
  -- Pending/disconnected attempts remain reserved conservatively; never auto-refund an ambiguous bill.
  if b.spent+b.held+p_paid_units>9500000000 then return jsonb_build_object('allowed',false,'code','platform_budget_exhausted','reason','The shared OpenAI budget is resting until next month. Another available provider may still answer.');end if;
  select count(*) into n from toolbox_private.assistant_credit_attempts where user_id=p_user and created_at>now()-interval '1 minute';
  if n>=20 then return jsonb_build_object('allowed',false,'code','credit_rate_limited','reason','Please wait a moment while your current tasks finish.');end if;
  insert into toolbox_private.assistant_credit_attempts(id,user_id,month,provider,model,reserved,paid_reserved) values(p_id,p_user,m,p_provider,p_model,p_units,p_paid_units);
  update toolbox_private.assistant_credit_accounts set held=held+p_units where user_id=p_user and month=m;
  update toolbox_private.assistant_credit_budgets set held=held+p_paid_units where month=m;
  return jsonb_build_object('allowed',true,'id',p_id);
end $$;

create or replace function public.assistant_credit_settle(p_id uuid,p_units bigint,p_estimated boolean default false)
returns boolean language plpgsql security definer set search_path='' as $$
declare r toolbox_private.assistant_credit_attempts;
begin
  if p_units is null or p_units<0 or p_units>100000000000 then raise exception 'Invalid usage.';end if;
  select * into r from toolbox_private.assistant_credit_attempts where id=p_id;
  if not found then raise exception 'Reservation not found.';end if;
  -- Match reserve's lock order, then re-read the receipt under lock for exactly-once settlement.
  perform 1 from toolbox_private.assistant_credit_budgets where month=r.month for update;
  perform 1 from toolbox_private.assistant_credit_accounts where user_id=r.user_id and month=r.month for update;
  select * into r from toolbox_private.assistant_credit_attempts where id=p_id for update;
  if r.settled_at is not null then return true;end if;
  update toolbox_private.assistant_credit_accounts set held=held-r.reserved,spent=spent+p_units where user_id=r.user_id and month=r.month;
  update toolbox_private.assistant_credit_budgets set held=held-r.paid_reserved,spent=spent+case when r.provider='openai' then p_units else 0 end where month=r.month;
  update toolbox_private.assistant_credit_attempts set actual=p_units,estimated=coalesce(p_estimated,true),settled_at=now() where id=p_id;
  return true;
end $$;
revoke all on function public.assistant_credit_summary() from public,anon;
grant execute on function public.assistant_credit_summary() to authenticated;
revoke all on function public.assistant_credit_reserve(uuid,uuid,text,text,bigint,bigint),public.assistant_credit_settle(uuid,bigint,boolean) from public,anon,authenticated;
grant execute on function public.assistant_credit_reserve(uuid,uuid,text,text,bigint,bigint),public.assistant_credit_settle(uuid,bigint,boolean) to service_role;
notify pgrst,'reload schema';
commit;
