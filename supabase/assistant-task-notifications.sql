-- Run after assistant-tasks.sql and web-push.sql. Completion and its alert
-- enter the same database transaction; retries cannot enqueue duplicates.
begin;
create or replace function public.enqueue_assistant_task_push()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status not in ('completed','failed') or old.status = new.status then return new; end if;
  insert into toolbox_push_jobs(subscription_id,user_id,source_id,payload)
  select s.id,s.user_id,'research-'||new.id||'-'||new.status,
    jsonb_build_object('title',case when new.status='completed' then 'Your research is ready' else 'Your research needs attention' end,
      'body',case when new.status='completed' then 'Open Toolbox to read your saved report.' else 'Open Toolbox to check your saved task.' end,
      'link','#assistant?research='||new.id,'taskId',new.id,'userId',new.user_id)
  from toolbox_push_subscriptions s where s.user_id=new.user_id
  on conflict(subscription_id,source_id) do nothing;
  return new;
end $$;
revoke all on function public.enqueue_assistant_task_push() from public,anon,authenticated;
drop trigger if exists assistant_task_push on public.assistant_tasks;
create trigger assistant_task_push after update of status on public.assistant_tasks for each row execute function public.enqueue_assistant_task_push();
commit;
