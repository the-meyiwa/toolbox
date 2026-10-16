-- Run AFTER admin.sql and assistant-quotas.sql. Rerunnable; no data is discarded.
begin;
create table if not exists toolbox_private.trusted_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  granted_at timestamptz not null default now()
);
alter table toolbox_private.trusted_users enable row level security;
revoke all on toolbox_private.trusted_users from public,anon,authenticated;
create table if not exists toolbox_private.assistant_provider_daily (
  user_id uuid references auth.users(id) on delete cascade, day date, provider text, calls integer not null default 0,
  primary key(user_id,day,provider)
);
create table if not exists toolbox_private.assistant_monthly_budget (
  month date primary key, calls integer not null default 0
);
create table if not exists toolbox_private.assistant_model_setting (
  singleton boolean primary key default true check(singleton),
  model text not null check(model in ('gpt-5-mini','gpt-4.1-mini','gpt-4.1-nano'))
);
insert into toolbox_private.assistant_model_setting values(true,'gpt-5-mini') on conflict do nothing;
alter table toolbox_private.assistant_provider_daily enable row level security;
alter table toolbox_private.assistant_monthly_budget enable row level security;
alter table toolbox_private.assistant_model_setting enable row level security;
revoke all on toolbox_private.assistant_provider_daily,toolbox_private.assistant_monthly_budget,toolbox_private.assistant_model_setting from public,anon,authenticated;

create or replace function public.my_assistant_access() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('owner',toolbox_private.is_admin_owner(),
 'trusted',exists(select 1 from toolbox_private.trusted_users where user_id=auth.uid()),
 'model',(select model from toolbox_private.assistant_model_setting where singleton));
$$;
create or replace function public.my_admin_access() returns jsonb language plpgsql stable security definer set search_path='' as $$
 begin
 if to_regprocedure('toolbox_private.tool_access_snapshot()') is not null then return toolbox_private.tool_access_snapshot();end if;
 return jsonb_build_object('owner',toolbox_private.is_admin_owner(),'trusted',exists(select 1 from toolbox_private.trusted_users where user_id=auth.uid()),'tools',coalesce((select jsonb_agg(tool_id order by tool_id) from toolbox_private.admin_tool_grants where user_id=auth.uid()),'[]'::jsonb));
 end$$;
create or replace function public.admin_list_trusted_users() returns table(user_id uuid,email text,username text,granted_at timestamptz)
 language plpgsql stable security definer set search_path='' as $$
 begin perform toolbox_private.require_owner();
 return query select t.user_id,u.email::text,p.username,t.granted_at from toolbox_private.trusted_users t join auth.users u on u.id=t.user_id left join public.profiles p on p.id=t.user_id order by t.granted_at desc; end;
$$;
create or replace function public.admin_set_trusted_user(p_who text,p_trusted boolean) returns void
 language plpgsql security definer set search_path='' as $$
 declare target uuid; who text:=lower(trim(coalesce(p_who,'')));
 begin perform toolbox_private.require_owner();
 select u.id into target from auth.users u left join public.profiles p on p.id=u.id where u.email_confirmed_at is not null and (lower(u.email)=who or lower(p.username)=ltrim(who,'@') or u.id::text=who);
 if target is null then raise exception 'No verified Toolbox account matches that person.' using errcode='22023'; end if;
 if p_trusted then insert into toolbox_private.trusted_users(user_id) values(target) on conflict do nothing;
 else delete from toolbox_private.trusted_users where user_id=target; end if;
 end;
$$;
create or replace function public.admin_set_assistant_model(p_model text) returns void language plpgsql security definer set search_path='' as $$
 begin perform toolbox_private.require_owner();
 if p_model not in ('gpt-5-mini','gpt-4.1-mini','gpt-4.1-nano') or p_model is null then raise exception 'Choose a budget-approved model.' using errcode='22023'; end if;
 update toolbox_private.assistant_model_setting set model=p_model where singleton;
 end;
$$;

-- Server-only atomic reservation. $0.05 conservatively covers each bounded OpenAI attempt.
-- 200 attempts = $10/month, including owner and trusted attempts. Daily caps exempt them.
create or replace function public.assistant_reserve_provider(p_user uuid,p_provider text) returns boolean language plpgsql security definer set search_path='' as $$
 declare d date:=(now() at time zone 'UTC')::date; m date:=date_trunc('month',now() at time zone 'UTC')::date; n integer; privileged boolean;
 begin
 if p_provider not in ('openai','gemini','groq','openrouter','deepseek') then return false; end if;
 select exists(select 1 from auth.users u join toolbox_private.admin_owners o on o.email=lower(u.email) where u.id=p_user and u.email_confirmed_at is not null)
 or exists(select 1 from toolbox_private.trusted_users where user_id=p_user) into privileged;
 if not exists(select 1 from auth.users where id=p_user and email_confirmed_at is not null) then return false; end if;
 if p_provider='openai' then
 insert into toolbox_private.assistant_monthly_budget(month) values(m) on conflict do nothing;
 select calls into n from toolbox_private.assistant_monthly_budget where month=m for update;
 if n>=200 then return false; end if;
 end if;
 insert into toolbox_private.assistant_provider_daily(user_id,day,provider) values(p_user,d,p_provider) on conflict do nothing;
 select calls into n from toolbox_private.assistant_provider_daily where user_id=p_user and day=d and provider=p_provider for update;
 if not privileged and n>=5 then return false; end if;
 update toolbox_private.assistant_provider_daily set calls=calls+1 where user_id=p_user and day=d and provider=p_provider;
 if p_provider='openai' then update toolbox_private.assistant_monthly_budget set calls=calls+1 where month=m; end if;
 return true;
 end;
$$;
revoke all on function public.assistant_reserve_provider(uuid,text) from public,anon,authenticated;
grant execute on function public.assistant_reserve_provider(uuid,text) to service_role;
revoke all on function public.my_assistant_access(),public.admin_list_trusted_users(),public.admin_set_trusted_user(text,boolean),public.admin_set_assistant_model(text) from public,anon,authenticated;
grant execute on function public.my_assistant_access(),public.admin_list_trusted_users(),public.admin_set_trusted_user(text,boolean),public.admin_set_assistant_model(text) to authenticated;
commit;

-- Session-authorized reservation: keeps the ledger durable on deployments that
-- use only the anon key and a verified user session. No user can spend for another.
create or replace function public.assistant_reserve_provider(p_provider text)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  return public.assistant_reserve_provider(auth.uid(), p_provider);
end;
$$;
revoke all on function public.assistant_reserve_provider(text) from public, anon;
grant execute on function public.assistant_reserve_provider(text) to authenticated;
