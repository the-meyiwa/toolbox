-- Public/private tool publishing and individual access. Run AFTER admin.sql.
-- Safe to rerun. Does not publish any tool or remove existing grants by itself.
begin;
create table if not exists toolbox_private.tool_visibility (
 tool_id text primary key check(tool_id ~ '^[a-z0-9][a-z0-9-]{0,63}$' and tool_id <> 'toolbox-admin'),
 is_public boolean not null, updated_at timestamptz not null default now()
);
create table if not exists toolbox_private.tool_access_denials (
 tool_id text not null, user_id uuid not null references auth.users(id) on delete cascade,
 primary key(tool_id,user_id)
);
alter table toolbox_private.tool_visibility enable row level security;
alter table toolbox_private.tool_access_denials enable row level security;
revoke all on toolbox_private.tool_visibility,toolbox_private.tool_access_denials from public,anon,authenticated;

create or replace function toolbox_private.is_tool_trusted()
returns boolean language plpgsql stable security definer set search_path='' as $$
declare allowed boolean:=false;begin
 if to_regclass('toolbox_private.trusted_users') is not null then
  execute 'select exists(select 1 from toolbox_private.trusted_users where user_id=auth.uid())' into allowed;
 end if;
 return allowed;
end$$;
create or replace function toolbox_private.can_open_tool(p_tool text,p_default_public boolean default false)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare published boolean;begin
 if p_tool='toolbox-admin' then return toolbox_private.is_admin_owner();end if;
 if toolbox_private.is_admin_owner() then return true;end if;
 select is_public into published from toolbox_private.tool_visibility where tool_id=p_tool;
 -- Public tools remain public; saved personal grants apply again when made private.
 if coalesce(published,p_default_public) then return true;end if;
 if auth.uid() is null or not exists(select 1 from auth.users where id=auth.uid() and email_confirmed_at is not null) then return false;end if;
 if exists(select 1 from toolbox_private.tool_access_denials where tool_id=p_tool and user_id=auth.uid()) then return false;end if;
 return toolbox_private.is_tool_trusted() or exists(select 1 from toolbox_private.admin_tool_grants where tool_id=p_tool and user_id=auth.uid());
end$$;
create or replace function toolbox_private.tool_access_snapshot()
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('owner',toolbox_private.is_admin_owner(),
 'trusted',exists(select 1 from auth.users where id=auth.uid() and email_confirmed_at is not null) and toolbox_private.is_tool_trusted(),
 'tools',coalesce((select jsonb_agg(tool_id order by tool_id) from toolbox_private.admin_tool_grants where user_id=auth.uid() and exists(select 1 from auth.users where id=auth.uid() and email_confirmed_at is not null)),'[]'::jsonb),
 'deniedTools',coalesce((select jsonb_agg(tool_id order by tool_id) from toolbox_private.tool_access_denials where user_id=auth.uid()),'[]'::jsonb));
$$;
create or replace function toolbox_private.clear_tool_denial(p_tool text,p_user uuid)
returns void language sql security definer set search_path='' as $$
 delete from toolbox_private.tool_access_denials where tool_id=p_tool and user_id=p_user;
$$;
create or replace function toolbox_private.record_tool_denial(p_tool text,p_user uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 if p_tool is null or p_tool !~ '^[a-z0-9][a-z0-9-]{0,63}$' or p_tool='toolbox-admin' then raise exception 'That tool cannot be shared.' using errcode='22023';end if;
 if exists(select 1 from auth.users u join toolbox_private.admin_owners o on o.email=lower(u.email) where u.id=p_user and u.email_confirmed_at is not null) then raise exception 'Owner access cannot be removed.' using errcode='22023';end if;
 insert into toolbox_private.tool_access_denials values(p_tool,p_user) on conflict do nothing;
end$$;
revoke all on function toolbox_private.is_tool_trusted(),toolbox_private.can_open_tool(text,boolean),toolbox_private.tool_access_snapshot(),toolbox_private.clear_tool_denial(text,uuid),toolbox_private.record_tool_denial(text,uuid) from public,anon,authenticated;

-- Only this small visibility snapshot is public. People and grants stay owner-only.
create or replace function public.tool_visibility()
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_object_agg(tool_id,is_public),'{}'::jsonb) from toolbox_private.tool_visibility;
$$;
create or replace function public.admin_set_tool_visibility(p_tool text,p_public boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform toolbox_private.require_owner();
 if p_tool is null or p_tool !~ '^[a-z0-9][a-z0-9-]{0,63}$' or p_tool='toolbox-admin' or p_public is null then raise exception 'Choose a tool and Public or Private.' using errcode='22023';end if;
 insert into toolbox_private.tool_visibility values(p_tool,p_public,now()) on conflict(tool_id) do update set is_public=excluded.is_public,updated_at=excluded.updated_at;
end$$;
create or replace function public.my_admin_access()
returns jsonb language sql stable security definer set search_path='' as $$ select toolbox_private.tool_access_snapshot(); $$;
revoke all on function public.tool_visibility(),public.admin_set_tool_visibility(text,boolean),public.my_admin_access() from public,anon,authenticated;
grant execute on function public.tool_visibility() to anon,authenticated;
grant execute on function public.admin_set_tool_visibility(text,boolean),public.my_admin_access() to authenticated;

create or replace function public.admin_list_tool_denials()
returns table(tool_id text,user_id uuid) language plpgsql stable security definer set search_path='' as $$
begin perform toolbox_private.require_owner();return query select d.tool_id,d.user_id from toolbox_private.tool_access_denials d;end$$;
revoke all on function public.admin_list_tool_denials() from public,anon;
grant execute on function public.admin_list_tool_denials() to authenticated;

-- Install the access-aware existing grant/revoke RPCs below; their signatures stay compatible.
create or replace function public.admin_grant_tool(p_tool text, p_who text)
returns table(tool_id text, user_id uuid, email text, username text, display_name text, granted_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  who text := lower(trim(coalesce(p_who, '')));
  target uuid;
begin
  perform toolbox_private.require_owner();
  if p_tool is null or p_tool !~ '^[a-z0-9][a-z0-9-]{0,63}$' or p_tool = 'toolbox-admin' then
    raise exception 'That tool cannot be shared.' using errcode = '22023';
  end if;
  if who = '' then raise exception 'Enter the person''s email or username.' using errcode = '22023'; end if;
  select u.id into target
    from auth.users u left join public.profiles p on p.id = u.id
   where u.email_confirmed_at is not null
     and (lower(u.email) = who or lower(coalesce(p.username, '')) = ltrim(who, '@') or u.id::text = who)
   limit 1;
  if target is null then
    raise exception 'No Toolbox account with a verified email matches "%".', trim(p_who) using errcode = 'P0002';
  end if;
  if target = auth.uid() then raise exception 'You already have every private tool.' using errcode = '22023'; end if;
  if to_regprocedure('toolbox_private.clear_tool_denial(text,uuid)') is not null then
    perform toolbox_private.clear_tool_denial(p_tool,target);
  end if;
  insert into toolbox_private.admin_tool_grants(tool_id, user_id) values (p_tool, target) on conflict do nothing;
  return query
  select g.tool_id, g.user_id, u.email::text, p.username, p.display_name, g.granted_at
    from toolbox_private.admin_tool_grants g
    join auth.users u on u.id = g.user_id
    left join public.profiles p on p.id = g.user_id
   where g.tool_id = p_tool and g.user_id = target;
end;
$$;

create or replace function public.admin_revoke_tool(p_tool text, p_user uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform toolbox_private.require_owner();
  if to_regprocedure('toolbox_private.record_tool_denial(text,uuid)') is not null then
    perform toolbox_private.record_tool_denial(p_tool,p_user);
    delete from toolbox_private.admin_tool_grants g where g.tool_id=p_tool and g.user_id=p_user;
    return true;
  end if;
  delete from toolbox_private.admin_tool_grants g where g.tool_id = p_tool and g.user_id = p_user;
  return found;
end;
$$;


revoke all on function public.admin_grant_tool(text,text),public.admin_revoke_tool(text,uuid) from public,anon;
grant execute on function public.admin_grant_tool(text,text),public.admin_revoke_tool(text,uuid) to authenticated;
-- Existing Study RPCs and RLS retain account ownership; only tool availability changes.
do $migration$ begin
 if to_regprocedure('public.study_has_access()') is not null then
  execute $body$create or replace function public.study_has_access() returns boolean language sql stable security definer set search_path='' as $$
   select auth.uid() is not null and exists(select 1 from auth.users where id=auth.uid() and email_confirmed_at is not null) and toolbox_private.can_open_tool('study',false);
  $$$body$;
 end if;
end$migration$;
notify pgrst,'reload schema';
commit;
