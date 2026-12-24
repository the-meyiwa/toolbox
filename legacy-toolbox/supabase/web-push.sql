-- Run after messaging.sql. Subscriptions and durable delivery jobs are server-private.
begin;
create table if not exists public.toolbox_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  subscription jsonb not null,
  updated_at timestamptz not null default now()
);
create index if not exists toolbox_push_user on public.toolbox_push_subscriptions(user_id);
create table if not exists public.toolbox_push_jobs (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.toolbox_push_subscriptions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  source_id text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  not_before timestamptz not null default now(),
  claimed_until timestamptz,
  attempts integer not null default 0,
  sent_at timestamptz,
  unique(subscription_id, source_id)
);
create index if not exists toolbox_push_due on public.toolbox_push_jobs(not_before) where sent_at is null;
alter table public.toolbox_push_subscriptions enable row level security;
alter table public.toolbox_push_jobs enable row level security;
revoke all on public.toolbox_push_subscriptions, public.toolbox_push_jobs from public, anon, authenticated;
grant all on public.toolbox_push_subscriptions, public.toolbox_push_jobs to service_role;

create or replace function public.claim_toolbox_push_jobs()
returns table(id uuid, subscription_id uuid, user_id uuid, payload jsonb, attempts integer, subscription jsonb)
language plpgsql security definer set search_path = public as $$
begin
  delete from toolbox_push_jobs where created_at < now() - interval '24 hours';
  return query
  with due as (
    select j.id from toolbox_push_jobs j join toolbox_push_subscriptions s on s.id=j.subscription_id and s.user_id=j.user_id
    where j.sent_at is null and j.attempts < 6 and j.not_before <= now() and (j.claimed_until is null or j.claimed_until < now())
    order by j.not_before limit 20 for update of j skip locked
  ), claimed as (
    update toolbox_push_jobs j set claimed_until=now()+interval '5 minutes', attempts=j.attempts+1
    from due where j.id=due.id returning j.*
  ) select c.id, c.subscription_id, c.user_id, c.payload, c.attempts, s.subscription from claimed c join toolbox_push_subscriptions s on s.id=c.subscription_id;
end $$;
revoke all on function public.claim_toolbox_push_jobs() from public, anon, authenticated;
grant execute on function public.claim_toolbox_push_jobs() to service_role;

-- A database trigger is independent of the sender's or recipient's browser staying open.
create or replace function public.enqueue_toolbox_message_push()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into toolbox_push_jobs(subscription_id,user_id,source_id,payload)
  select s.id,s.user_id,'message-'||new.id,
    jsonb_build_object('title','New Toolbox message','body','Open Toolbox to read your message.',
      'link','#messaging?conversation='||new.conversation_id,'sourceId','message-'||new.id,
      'conversationId',new.conversation_id,'messageId',new.id,'userId',s.user_id)
  from toolbox_conversation_members m join toolbox_push_subscriptions s on s.user_id=m.user_id
  where m.conversation_id=new.conversation_id and m.user_id<>new.sender_id
  on conflict(subscription_id,source_id) do nothing;
  return new;
end $$;
revoke all on function public.enqueue_toolbox_message_push() from public, anon, authenticated;
drop trigger if exists toolbox_message_push on public.toolbox_messages;
create trigger toolbox_message_push after insert on public.toolbox_messages for each row execute function public.enqueue_toolbox_message_push();
commit;
