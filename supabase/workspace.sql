-- Account-scoped metadata. Snapshot contents are private R2 objects.
begin;
create table if not exists public.workspace_items (
  user_id uuid not null references auth.users(id) on delete cascade,
  namespace text not null check(namespace in ('study','tool')),
  id text not null check(length(id) between 1 and 200),
  title text not null,
  object_url text not null,
  revision bigint not null default 1,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key(user_id,namespace,id)
);
alter table public.workspace_items enable row level security;
revoke all on public.workspace_items from anon,authenticated;
grant select on public.workspace_items to authenticated;
drop policy if exists workspace_read on public.workspace_items;
create policy workspace_read on public.workspace_items for select to authenticated using(user_id=auth.uid());
create or replace function public.save_workspace_item(p_namespace text,p_id text,p_title text,p_object_url text,p_revision bigint,p_deleted boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare saved public.workspace_items; uid uuid:=auth.uid();
begin
  if uid is null then raise exception 'Sign in required'; end if;
  if length(p_title)>500 or p_namespace not in ('study','tool') or length(p_id) not between 1 and 200 then raise exception 'Invalid workspace item'; end if;
  if not p_deleted and p_object_url not like '/api/storage/objects/toolbox-work/%' then raise exception 'Invalid object address'; end if;
  if not p_deleted and split_part(p_object_url,'/',6)<>uid::text then raise exception 'Invalid object owner'; end if;
  insert into public.workspace_items(user_id,namespace,id,title,object_url,revision,deleted)
    select uid,p_namespace,p_id,p_title,p_object_url,1,p_deleted where p_revision=0
    on conflict do nothing returning * into saved;
  if saved.id is not null then return to_jsonb(saved); end if;
  update public.workspace_items set title=p_title,object_url=p_object_url,revision=revision+1,deleted=p_deleted,updated_at=now()
    where user_id=uid and namespace=p_namespace and id=p_id and revision=p_revision returning * into saved;
  if saved.id is null then raise exception 'This work changed on another device' using errcode='40001'; end if;
  return to_jsonb(saved);
end $$;
revoke all on function public.save_workspace_item(text,text,text,text,bigint,boolean) from public,anon;
grant execute on function public.save_workspace_item(text,text,text,text,bigint,boolean) to authenticated;
commit;
