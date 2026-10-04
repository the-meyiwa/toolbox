-- Toolbox Messages: authenticated directory, 24-hour chats, files and game state.
alter table public.profiles add column if not exists username text;
alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists profile_picture text default 'default';
alter table public.profiles add column if not exists messaging_enabled boolean not null default true;
create unique index if not exists profiles_username_unique on public.profiles (lower(username)) where username is not null;
update public.profiles set username = lower(regexp_replace(split_part(email,'@',1),'[^a-zA-Z0-9_-]','','g')) || '-' || substr(id::text,1,6) where username is null and email is not null;
create or replace function public.enable_new_user_messaging() returns trigger language plpgsql security definer set search_path=public as $$
begin
  update profiles set username=coalesce(username,lower(regexp_replace(split_part(new.email,'@',1),'[^a-zA-Z0-9_-]','','g')) || '-' || substr(new.id::text,1,6)), messaging_enabled=true where id=new.id;
  return new;
end $$;
drop trigger if exists zz_enable_new_user_messaging on auth.users;
create trigger zz_enable_new_user_messaging after insert on auth.users for each row execute procedure public.enable_new_user_messaging();
drop policy if exists "Authenticated users can discover profiles" on public.profiles;
create policy "Authenticated users can discover profiles" on public.profiles for select to authenticated using (messaging_enabled = true or auth.uid() = id);

create table if not exists public.toolbox_conversations (
  id uuid primary key default gen_random_uuid(), kind text not null default 'direct' check (kind in ('direct','group')),
  created_at timestamptz not null default now()
);
create table if not exists public.toolbox_conversation_members (
  conversation_id uuid references public.toolbox_conversations on delete cascade,
  user_id uuid references auth.users on delete cascade, joined_at timestamptz not null default now(),
  primary key (conversation_id,user_id)
);
create table if not exists public.toolbox_messages (
  id uuid primary key default gen_random_uuid(), conversation_id uuid references public.toolbox_conversations on delete cascade not null,
  sender_id uuid references auth.users on delete cascade not null, body text not null default '',
  kind text not null default 'text', payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(), expires_at timestamptz not null default (now() + interval '24 hours'),
  check (char_length(body) <= 2000)
);
alter table public.toolbox_messages drop constraint if exists toolbox_messages_kind_check;
alter table public.toolbox_messages add constraint toolbox_messages_kind_check check (kind in ('text','file','game','poll','participant_request'));
-- Messages live online for 24 hours at most (people may choose less; "Forever" is kept on their own device).
alter table public.toolbox_messages drop constraint if exists toolbox_messages_expiry_check;
alter table public.toolbox_messages add constraint toolbox_messages_expiry_check check (expires_at <= created_at + interval '24 hours 5 minutes') not valid;
create index if not exists toolbox_messages_conversation_created on public.toolbox_messages(conversation_id,created_at);
alter table public.toolbox_conversations enable row level security;
alter table public.toolbox_conversation_members enable row level security;
alter table public.toolbox_messages enable row level security;
drop policy if exists "Members see conversations" on public.toolbox_conversations;
create policy "Members see conversations" on public.toolbox_conversations for select to authenticated using (exists(select 1 from public.toolbox_conversation_members m where m.conversation_id=id and m.user_id=auth.uid()));
drop policy if exists "Members see members" on public.toolbox_conversation_members;
create policy "Members see own memberships" on public.toolbox_conversation_members for select to authenticated using (user_id=auth.uid());
drop policy if exists "Members read live messages" on public.toolbox_messages;
-- Inside these subqueries an unqualified conversation_id means the member row's own column,
-- which made every check true: always qualify it with the messages table.
create policy "Members read live messages" on public.toolbox_messages for select to authenticated using (expires_at > now() and exists(select 1 from public.toolbox_conversation_members m where m.conversation_id=toolbox_messages.conversation_id and m.user_id=auth.uid()));
drop policy if exists "Members send messages" on public.toolbox_messages;
create policy "Members send messages" on public.toolbox_messages for insert to authenticated with check (sender_id=auth.uid() and exists(select 1 from public.toolbox_conversation_members m where m.conversation_id=toolbox_messages.conversation_id and m.user_id=auth.uid()));
drop policy if exists "Members update interactive messages" on public.toolbox_messages;
drop policy if exists "Members update game messages" on public.toolbox_messages;
create policy "Members update interactive messages" on public.toolbox_messages for update to authenticated using (kind in ('game','poll') and expires_at > now() and exists(select 1 from public.toolbox_conversation_members m where m.conversation_id=toolbox_messages.conversation_id and m.user_id=auth.uid()));

create or replace function public.get_or_create_direct_conversation(other_user_id uuid) returns uuid language plpgsql security definer set search_path=public as $$
declare cid uuid;
begin
  if auth.uid() is null or other_user_id=auth.uid() then raise exception 'Invalid participant'; end if;
  select c.id into cid from toolbox_conversations c
  where c.kind='direct' and (select count(*) from toolbox_conversation_members m where m.conversation_id=c.id)=2
    and exists(select 1 from toolbox_conversation_members m where m.conversation_id=c.id and m.user_id=auth.uid())
    and exists(select 1 from toolbox_conversation_members m where m.conversation_id=c.id and m.user_id=other_user_id) limit 1;
  if cid is null then insert into toolbox_conversations default values returning id into cid;
    insert into toolbox_conversation_members(conversation_id,user_id) values(cid,auth.uid()),(cid,other_user_id); end if;
  return cid;
end $$;
grant execute on function public.get_or_create_direct_conversation(uuid) to authenticated;

create or replace function public.list_my_conversations() returns table(conversation_id uuid, other_id uuid, other_email text, other_username text, other_name text, other_avatar_url text, other_profile_picture text, last_message_at timestamptz) language sql security definer set search_path=public as $$
  select c.id,min(p.id::text)::uuid,min(p.email),min(p.username),string_agg(coalesce(p.display_name,p.username),' · ' order by coalesce(p.display_name,p.username)),min(p.avatar_url),min(p.profile_picture),max(msg.created_at)
  from toolbox_conversations c join toolbox_conversation_members mine on mine.conversation_id=c.id and mine.user_id=auth.uid()
  join toolbox_conversation_members them on them.conversation_id=c.id and them.user_id<>auth.uid()
  join profiles p on p.id=them.user_id left join toolbox_messages msg on msg.conversation_id=c.id and msg.expires_at>now()
  group by c.id,c.created_at order by max(msg.created_at) desc nulls last,c.created_at desc;
$$;
grant execute on function public.list_my_conversations() to authenticated;

create or replace function public.list_conversation_participants(target_conversation_id uuid) returns table(id uuid,email text,username text,name text,avatar_url text,profile_picture text) language sql security definer set search_path=public as $$
  select p.id,p.email,p.username,p.display_name,p.avatar_url,p.profile_picture from toolbox_conversation_members m join profiles p on p.id=m.user_id
  where m.conversation_id=target_conversation_id and exists(select 1 from toolbox_conversation_members mine where mine.conversation_id=target_conversation_id and mine.user_id=auth.uid());
$$;
grant execute on function public.list_conversation_participants(uuid) to authenticated;

drop function if exists public.add_approved_conversation_participant(uuid);
create or replace function public.approve_conversation_participant(request_message_id uuid) returns boolean language plpgsql security definer set search_path=public as $$
declare msg toolbox_messages; member_count int; approval_count int; target_id uuid;
begin
  select * into msg from toolbox_messages where id=request_message_id and kind='participant_request' and expires_at>now();
  if msg.id is null or not exists(select 1 from toolbox_conversation_members where conversation_id=msg.conversation_id and user_id=auth.uid()) then raise exception 'Request is unavailable'; end if;
  target_id := (msg.payload->>'target_id')::uuid;
  if not (coalesce(msg.payload->'approvals','[]'::jsonb) @> to_jsonb(array[auth.uid()::text])) then
    update toolbox_messages set payload=jsonb_set(msg.payload,'{approvals}',coalesce(msg.payload->'approvals','[]'::jsonb) || to_jsonb(auth.uid()::text),true) where id=msg.id returning * into msg;
  end if;
  select count(*) into member_count from toolbox_conversation_members where conversation_id=msg.conversation_id;
  select count(distinct value::uuid) into approval_count from jsonb_array_elements_text(coalesce(msg.payload->'approvals','[]'::jsonb));
  if approval_count < member_count then return false; end if;
  insert into toolbox_conversation_members(conversation_id,user_id) values(msg.conversation_id,target_id) on conflict do nothing;
  update toolbox_conversations set kind='group' where id=msg.conversation_id;
  return true;
end $$;
grant execute on function public.approve_conversation_participant(uuid) to authenticated;

-- Poll votes are recorded here, one row lock at a time, so two people voting at once never
-- overwrite each other (the page used to send back the whole poll). Voting for the option you
-- already chose takes the vote back. Returns the poll as it now stands.
create or replace function public.vote_poll(poll_message_id uuid, option_index int) returns jsonb language plpgsql security definer set search_path=public as $$
declare msg toolbox_messages; opts jsonb; me jsonb := to_jsonb(auth.uid()::text); n int; i int; voters jsonb; had boolean; result jsonb;
begin
  select * into msg from toolbox_messages where id=poll_message_id and kind='poll' and expires_at>now() for update;
  if msg.id is null or not exists(select 1 from toolbox_conversation_members where conversation_id=msg.conversation_id and user_id=auth.uid()) then raise exception 'This poll is no longer available'; end if;
  opts := coalesce(msg.payload->'options','[]'::jsonb);
  n := jsonb_array_length(opts);
  if option_index is null or option_index < 0 or option_index >= n then raise exception 'That option does not exist'; end if;
  had := coalesce(opts->option_index->'voters','[]'::jsonb) @> jsonb_build_array(me);
  for i in 0..n-1 loop
    select coalesce(jsonb_agg(v),'[]'::jsonb) into voters from jsonb_array_elements(coalesce(opts->i->'voters','[]'::jsonb)) v where v <> me;
    if i = option_index and not had then voters := voters || jsonb_build_array(me); end if;
    opts := jsonb_set(opts, array[i::text], jsonb_set(opts->i, '{voters}', voters, true));
  end loop;
  update toolbox_messages set payload=jsonb_set(msg.payload,'{options}',opts,true) where id=msg.id returning payload into result;
  return result;
end $$;
grant execute on function public.vote_poll(uuid,int) to authenticated;
