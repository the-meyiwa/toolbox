-- Search only account-owned metadata. File contents are retrieved on demand.
create index if not exists saved_artifacts_search on public.saved_artifacts using gin(to_tsvector('simple',coalesce(name,'')||' '||coalesce(from_tool,'')||' '||coalesce(kind,'')));
create index if not exists workspace_title_search on public.workspace_items using gin(to_tsvector('simple',title));
create or replace function public.search_workspace(p_query text,p_limit integer default 10)
returns table(id text,title text,kind text,object_url text,updated_at timestamptz)
language sql stable security invoker set search_path='' as $$
  select a.id,a.name,a.kind,a.storage_url,a.updated_at from public.saved_artifacts a
    where a.user_id=auth.uid() and to_tsvector('simple',coalesce(a.name,'')||' '||coalesce(a.from_tool,'')||' '||coalesce(a.kind,'')) @@ plainto_tsquery('simple',left(p_query,200))
  union all
  select w.id,w.title,w.namespace,w.object_url,w.updated_at from public.workspace_items w
    where w.user_id=auth.uid() and not w.deleted and to_tsvector('simple',w.title) @@ plainto_tsquery('simple',left(p_query,200))
  order by updated_at desc limit greatest(1,least(coalesce(p_limit,10),20));
$$;
revoke all on function public.search_workspace(text,integer) from public,anon;
grant execute on function public.search_workspace(text,integer) to authenticated;
