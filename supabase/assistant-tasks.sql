-- Durable, bounded, read-only browser research. No browser cookies/tokens stored.
begin;
create table if not exists public.assistant_tasks (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  request_key text not null, prompt text not null check(length(prompt) between 1 and 2000),
  status text not null default 'queued' check(status in ('queued','running','completed','failed','cancelled')),
  progress text not null default 'Queued', attempts integer not null default 0,
  lease uuid, lease_until timestamptz, result_url text, error text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(user_id,request_key)
);
alter table public.assistant_tasks enable row level security;
revoke all on public.assistant_tasks from anon,authenticated;
grant select on public.assistant_tasks to authenticated;
drop policy if exists tasks_read on public.assistant_tasks;
create policy tasks_read on public.assistant_tasks for select to authenticated using(user_id=auth.uid());
create or replace function public.enqueue_assistant_task(p_prompt text,p_request_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); task public.assistant_tasks;
begin
  if uid is null then raise exception 'Sign in required'; end if;
  perform pg_advisory_xact_lock(hashtext(uid::text));
  select * into task from public.assistant_tasks where user_id=uid and request_key=p_request_key;
  if task.id is not null then return to_jsonb(task); end if;
  if length(p_request_key) not between 1 and 128 then raise exception 'Invalid request key'; end if;
  if (select count(*) from public.assistant_tasks where user_id=uid and created_at>=now()-interval '1 day')>=5 then raise exception 'Daily research limit reached'; end if;
  if (select count(*) from public.assistant_tasks where user_id=uid and status in ('queued','running'))>=2 then raise exception 'Two research tasks are already active'; end if;
  insert into public.assistant_tasks(user_id,request_key,prompt) values(uid,p_request_key,p_prompt) returning * into task;
  return to_jsonb(task);
end $$;
create or replace function public.cancel_assistant_task(p_id uuid) returns boolean language plpgsql security definer set search_path='' as $$
begin
  update public.assistant_tasks set status='cancelled',progress='Cancelled',lease=null,lease_until=null,updated_at=now()
    where id=p_id and user_id=auth.uid() and status in ('queued','running');
  return found;
end $$;
create or replace function public.claim_assistant_task() returns jsonb language plpgsql security definer set search_path='' as $$
declare task public.assistant_tasks; owner boolean; email text;
begin
  update public.assistant_tasks set status='failed',error='The task could not finish after recovery.',progress='Failed',lease=null,lease_until=null,updated_at=now()
    where status='running' and lease_until<now() and attempts>=2;
  select * into task from public.assistant_tasks where attempts<2 and (status='queued' or (status='running' and lease_until<now())) order by created_at for update skip locked limit 1;
  if task.id is null then return null; end if;
  update public.assistant_tasks set status='running',progress='Starting research',attempts=attempts+1,lease=gen_random_uuid(),lease_until=now()+interval '15 minutes',updated_at=now() where id=task.id returning * into task;
  select u.email,exists(select 1 from toolbox_private.admin_owners a where a.email=lower(u.email)) into email,owner from auth.users u where u.id=task.user_id and u.email_confirmed_at is not null;
  if email is null then update public.assistant_tasks set status='failed',error='Account verification required',lease=null,lease_until=null where id=task.id; return null; end if;
  return to_jsonb(task)||jsonb_build_object('email',email,'owner',owner);
end $$;
revoke all on function public.enqueue_assistant_task(text,text),public.cancel_assistant_task(uuid),public.claim_assistant_task() from public,anon,authenticated;
grant execute on function public.enqueue_assistant_task(text,text),public.cancel_assistant_task(uuid) to authenticated;
grant execute on function public.claim_assistant_task() to service_role;
grant all on public.assistant_tasks to service_role;
commit;
