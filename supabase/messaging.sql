-- ============================================================
-- TOOLBOX — Messages (everything the Messages tool needs)
--
-- Run AFTER toolbox-all.sql (it needs public.profiles). Self-contained
-- and rerunnable: safe on a fresh project or over an existing one, and
-- it never deletes messages. This is the only file that defines
-- Messages; toolbox-all.sql and security-hardening.sql no longer touch
-- it, so re-running those can't undo anything here.
--
--   1. Profile fields for Messages (username, picture, opt-in)
--   2. Finding people (without exposing private profile columns)
--   3. Conversations, members, messages
--   4. Who can read and send (row-level security)
--   5. Message rules: what can change, how long it lives online
--   6. Typing indicator
--   7. Conversation functions (start, list, add a person, vote)
--   8. Attachments (private "message-files" bucket)
--   9. Permissions
--
-- How long messages live online: at most 24 hours. The app may ask for
-- less (the "1 hour" setting); "Forever" is kept only on the person's
-- own device, never here.
-- ============================================================

begin;


-- ════════════════════════════════════════════════════════════
-- 1. PROFILE FIELDS FOR MESSAGES
-- ════════════════════════════════════════════════════════════

alter table public.profiles add column if not exists username text;
alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists profile_picture text default 'default';
alter table public.profiles add column if not exists messaging_enabled boolean not null default true;

create unique index if not exists profiles_username_unique
  on public.profiles (lower(username)) where username is not null;

-- Existing profiles without a username get one from their email.
update public.profiles
  set username = lower(regexp_replace(split_part(email, '@', 1), '[^a-zA-Z0-9_-]', '', 'g'))
                 || '-' || substr(id::text, 1, 6)
  where username is null and email is not null;

-- New accounts get a username and can be found in Messages.
create or replace function public.enable_new_user_messaging()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update profiles
    set username = coalesce(
          username,
          lower(regexp_replace(split_part(new.email, '@', 1), '[^a-zA-Z0-9_-]', '', 'g'))
          || '-' || substr(new.id::text, 1, 6)),
        messaging_enabled = true
    where id = new.id;
  return new;
end $$;

drop trigger if exists zz_enable_new_user_messaging on auth.users;
create trigger zz_enable_new_user_messaging
  after insert on auth.users
  for each row execute procedure public.enable_new_user_messaging();


-- ════════════════════════════════════════════════════════════
-- 2. FINDING PEOPLE
-- ════════════════════════════════════════════════════════════

-- An old policy let every signed-in user read every column of every
-- profile (emails included). Search goes through this function instead,
-- which returns only public fields.
drop policy if exists "Authenticated users can discover profiles" on public.profiles;

create or replace function public.search_message_profiles(search_query text default '', result_limit integer default 20)
returns table(id uuid, email text, username text, display_name text, avatar_url text, profile_picture text)
language sql stable security definer set search_path = public as $$
  select p.id, null::text, p.username, p.display_name, p.avatar_url, p.profile_picture
    from public.profiles p
   where auth.uid() is not null and p.id <> auth.uid() and p.messaging_enabled = true
     and (nullif(trim(search_query), '') is null
       or strpos(lower(coalesce(p.username, '')), lower(left(trim(search_query), 100))) > 0
       or strpos(lower(coalesce(p.display_name, '')), lower(left(trim(search_query), 100))) > 0
       -- An exact email finds someone without ever returning their address.
       or lower(p.email) = lower(trim(search_query)))
   order by p.username nulls last, p.id
   limit greatest(1, least(coalesce(result_limit, 20), 50));
$$;


-- ════════════════════════════════════════════════════════════
-- 3. CONVERSATIONS, MEMBERS, MESSAGES
-- ════════════════════════════════════════════════════════════

create table if not exists public.toolbox_conversations (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'direct' check (kind in ('direct', 'group')),
  created_at timestamptz not null default now()
);

create table if not exists public.toolbox_conversation_members (
  conversation_id uuid references public.toolbox_conversations on delete cascade,
  user_id uuid references auth.users on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create table if not exists public.toolbox_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid references public.toolbox_conversations on delete cascade not null,
  sender_id uuid references auth.users on delete cascade not null,
  body text not null default '',
  kind text not null default 'text',
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  check (char_length(body) <= 2000)
);

alter table public.toolbox_messages drop constraint if exists toolbox_messages_kind_check;
alter table public.toolbox_messages
  add constraint toolbox_messages_kind_check
  check (kind in ('text', 'file', 'game', 'poll', 'participant_request'));

-- Online, a message lives 24 hours at most. ("not valid": rows already
-- stored are not re-checked; they expire on their own.)
alter table public.toolbox_messages drop constraint if exists toolbox_messages_expiry_check;
alter table public.toolbox_messages
  add constraint toolbox_messages_expiry_check
  check (expires_at <= created_at + interval '24 hours 5 minutes') not valid;

create index if not exists toolbox_messages_conversation_created
  on public.toolbox_messages (conversation_id, created_at);

-- Who agreed to add a person to a chat. Written only by the server
-- function in section 7, never trusted from the message itself.
create table if not exists public.toolbox_participant_approvals (
  message_id uuid not null references public.toolbox_messages(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key (message_id, user_id)
);

alter table public.toolbox_conversations enable row level security;
alter table public.toolbox_conversation_members enable row level security;
alter table public.toolbox_messages enable row level security;
alter table public.toolbox_participant_approvals enable row level security;


-- ════════════════════════════════════════════════════════════
-- 4. WHO CAN READ AND SEND
-- ════════════════════════════════════════════════════════════
-- Inside these subqueries an unqualified conversation_id would mean the
-- member row's own column (always true): always qualify it.

drop policy if exists "Members see conversations" on public.toolbox_conversations;
create policy "Members see conversations" on public.toolbox_conversations
  for select to authenticated
  using (exists(
    select 1 from public.toolbox_conversation_members m
     where m.conversation_id = toolbox_conversations.id and m.user_id = auth.uid()
  ));

drop policy if exists "Members see members" on public.toolbox_conversation_members;
drop policy if exists "Members see own memberships" on public.toolbox_conversation_members;
create policy "Members see own memberships" on public.toolbox_conversation_members
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Members read live messages" on public.toolbox_messages;
create policy "Members read live messages" on public.toolbox_messages
  for select to authenticated
  using (
    expires_at > now()
    and exists(
      select 1 from public.toolbox_conversation_members m
       where m.conversation_id = toolbox_messages.conversation_id and m.user_id = auth.uid()
    )
  );

drop policy if exists "Members send messages" on public.toolbox_messages;
create policy "Members send messages" on public.toolbox_messages
  for insert to authenticated
  with check (
    sender_id = auth.uid()
    and exists(
      select 1 from public.toolbox_conversation_members m
       where m.conversation_id = toolbox_messages.conversation_id and m.user_id = auth.uid()
    )
  );

-- Polls are voted through vote_poll() (section 7); only game state is
-- updated directly, and only its payload (see section 9).
drop policy if exists "Members update interactive messages" on public.toolbox_messages;
drop policy if exists "Members update game messages" on public.toolbox_messages;
create policy "Members update game messages" on public.toolbox_messages
  for update to authenticated
  using (
    kind = 'game' and expires_at > now()
    and exists(
      select 1 from public.toolbox_conversation_members m
       where m.conversation_id = toolbox_messages.conversation_id and m.user_id = auth.uid()
    )
  )
  with check (
    kind = 'game' and expires_at > now()
    and exists(
      select 1 from public.toolbox_conversation_members m
       where m.conversation_id = toolbox_messages.conversation_id and m.user_id = auth.uid()
    )
  );


-- ════════════════════════════════════════════════════════════
-- 5. MESSAGE RULES
-- ════════════════════════════════════════════════════════════
-- On send: the server sets the time, and the online lifetime is what the
-- app asked for (its "1 hour" or "24 hours" setting), kept between one
-- minute and 24 hours. Afterwards only the payload (poll or game state)
-- may change.

create or replace function public.protect_message_fields()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE'
     and (new.id, new.conversation_id, new.sender_id, new.kind, new.body, new.created_at, new.expires_at)
         is distinct from
         (old.id, old.conversation_id, old.sender_id, old.kind, old.body, old.created_at, old.expires_at) then
    raise exception 'Only interactive message state can be changed';
  end if;
  if octet_length(new.payload::text) > 1048576 then
    raise exception 'Message attachment metadata is too large';
  end if;
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.expires_at := least(
      greatest(coalesce(new.expires_at, now() + interval '24 hours'), now() + interval '1 minute'),
      now() + interval '24 hours');
    if new.kind = 'participant_request' then
      new.payload := jsonb_set(new.payload, '{approvals}', jsonb_build_array(new.sender_id::text), true);
    end if;
  end if;
  return new;
end $$;

drop trigger if exists protect_message_fields on public.toolbox_messages;
create trigger protect_message_fields
  before insert or update on public.toolbox_messages
  for each row execute function public.protect_message_fields();


-- ════════════════════════════════════════════════════════════
-- 6. TYPING INDICATOR
-- ════════════════════════════════════════════════════════════
-- Holds no draft text, only "typing until": it lapses after six seconds.

create table if not exists public.toolbox_message_typing (
  conversation_id uuid not null,
  user_id uuid not null,
  expires_at timestamptz not null,
  primary key (conversation_id, user_id),
  foreign key (conversation_id, user_id)
    references public.toolbox_conversation_members (conversation_id, user_id) on delete cascade
);

alter table public.toolbox_message_typing enable row level security;
create index if not exists toolbox_message_typing_expiry on public.toolbox_message_typing (expires_at);

drop policy if exists "Members see live typing" on public.toolbox_message_typing;
create policy "Members see live typing" on public.toolbox_message_typing
  for select to authenticated
  using (
    expires_at > now()
    and exists(
      select 1 from public.toolbox_conversation_members m
       where m.conversation_id = toolbox_message_typing.conversation_id and m.user_id = auth.uid()
    )
  );

create or replace function public.set_message_typing(target_conversation_id uuid, is_typing boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not exists(
    select 1 from toolbox_conversation_members m
     where m.conversation_id = target_conversation_id and m.user_id = auth.uid()
  ) then raise exception 'Conversation unavailable'; end if;

  delete from toolbox_message_typing
   where user_id = auth.uid() and (expires_at <= now() or conversation_id = target_conversation_id);

  if is_typing then
    insert into toolbox_message_typing (conversation_id, user_id, expires_at)
      values (target_conversation_id, auth.uid(), now() + interval '6 seconds')
      on conflict (conversation_id, user_id) do update set expires_at = excluded.expires_at;
  end if;
end $$;


-- ════════════════════════════════════════════════════════════
-- 7. CONVERSATION FUNCTIONS
-- ════════════════════════════════════════════════════════════

create or replace function public.get_or_create_direct_conversation(other_user_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if auth.uid() is null or other_user_id = auth.uid() then
    raise exception 'Invalid participant';
  end if;

  select c.id into cid
    from toolbox_conversations c
   where c.kind = 'direct'
     and (select count(*) from toolbox_conversation_members m where m.conversation_id = c.id) = 2
     and exists(select 1 from toolbox_conversation_members m where m.conversation_id = c.id and m.user_id = auth.uid())
     and exists(select 1 from toolbox_conversation_members m where m.conversation_id = c.id and m.user_id = other_user_id)
   limit 1;

  if cid is null then
    insert into toolbox_conversations default values returning id into cid;
    insert into toolbox_conversation_members (conversation_id, user_id)
      values (cid, auth.uid()), (cid, other_user_id);
  end if;

  return cid;
end $$;

-- Your chats, newest first. Other people's emails are never returned.
-- (The latest message is looked up separately: joining the messages in
-- would repeat each name once per message.)
create or replace function public.list_my_conversations()
returns table(
  conversation_id uuid, other_id uuid, other_email text, other_username text,
  other_name text, other_avatar_url text, other_profile_picture text,
  last_message_at timestamptz
) language sql stable security definer set search_path = public as $$
  select c.id,
         min(p.id::text)::uuid,
         null::text,
         min(p.username),
         string_agg(distinct coalesce(p.display_name, p.username), ' · '),
         min(p.avatar_url),
         min(p.profile_picture),
         (select max(msg.created_at) from public.toolbox_messages msg
           where msg.conversation_id = c.id and msg.expires_at > now())
    from public.toolbox_conversations c
    join public.toolbox_conversation_members mine on mine.conversation_id = c.id and mine.user_id = auth.uid()
    join public.toolbox_conversation_members them on them.conversation_id = c.id and them.user_id <> auth.uid()
    join public.profiles p on p.id = them.user_id
   group by c.id, c.created_at
   order by 8 desc nulls last, c.created_at desc;
$$;

create or replace function public.list_conversation_participants(target_conversation_id uuid)
returns table(id uuid, email text, username text, name text, avatar_url text, profile_picture text)
language sql stable security definer set search_path = public as $$
  select p.id, null::text, p.username, p.display_name, p.avatar_url, p.profile_picture
    from public.toolbox_conversation_members m
    join public.profiles p on p.id = m.user_id
   where m.conversation_id = target_conversation_id
     and exists(
       select 1 from public.toolbox_conversation_members mine
        where mine.conversation_id = target_conversation_id and mine.user_id = auth.uid()
     );
$$;

-- Adding a person needs everyone in the chat to agree. Approvals are
-- recorded server-side and the request row is locked, so two people
-- agreeing at once are both counted.
drop function if exists public.add_approved_conversation_participant(uuid);
create or replace function public.approve_conversation_participant(request_message_id uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  msg public.toolbox_messages;
  member_count int;
  approval_count int;
  target_id uuid;
  approved jsonb;
begin
  select * into msg from public.toolbox_messages
   where id = request_message_id and kind = 'participant_request' and expires_at > now()
   for update;

  if auth.uid() is null or msg.id is null
     or not exists(select 1 from public.toolbox_conversation_members
                    where conversation_id = msg.conversation_id and user_id = auth.uid())
  then raise exception 'Request is unavailable'; end if;

  target_id := (msg.payload->>'target_id')::uuid;
  if not exists(select 1 from public.profiles where id = target_id and messaging_enabled = true) then
    raise exception 'Participant is unavailable';
  end if;

  insert into public.toolbox_participant_approvals (message_id, user_id)
    values (msg.id, auth.uid()) on conflict do nothing;
  -- Sending the request counts as the sender's approval; no other claimed votes count.
  insert into public.toolbox_participant_approvals (message_id, user_id)
    select msg.id, msg.sender_id
     where exists(select 1 from public.toolbox_conversation_members
                   where conversation_id = msg.conversation_id and user_id = msg.sender_id)
    on conflict do nothing;

  select count(*) into member_count
    from public.toolbox_conversation_members where conversation_id = msg.conversation_id;
  select count(*), coalesce(jsonb_agg(a.user_id::text), '[]'::jsonb) into approval_count, approved
    from public.toolbox_participant_approvals a
    join public.toolbox_conversation_members m on m.user_id = a.user_id and m.conversation_id = msg.conversation_id
   where a.message_id = msg.id;

  update public.toolbox_messages set payload = jsonb_set(msg.payload, '{approvals}', approved, true) where id = msg.id;
  if approval_count < member_count then return false; end if;

  insert into public.toolbox_conversation_members (conversation_id, user_id)
    values (msg.conversation_id, target_id) on conflict do nothing;
  update public.toolbox_conversations set kind = 'group' where id = msg.conversation_id;
  return true;
end $$;

-- Poll votes are recorded here with the poll row locked, so two people
-- voting at once never overwrite each other. Voting for the option you
-- already chose takes the vote back. Returns the poll as it now stands.
create or replace function public.vote_poll(poll_message_id uuid, option_index int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  msg toolbox_messages;
  opts jsonb;
  me jsonb := to_jsonb(auth.uid()::text);
  n int; i int;
  voters jsonb;
  had boolean;
  result jsonb;
begin
  select * into msg from toolbox_messages
   where id = poll_message_id and kind = 'poll' and expires_at > now()
   for update;

  if msg.id is null
     or not exists(select 1 from toolbox_conversation_members
                    where conversation_id = msg.conversation_id and user_id = auth.uid())
  then raise exception 'This poll is no longer available'; end if;

  opts := coalesce(msg.payload->'options', '[]'::jsonb);
  n := jsonb_array_length(opts);
  if option_index is null or option_index < 0 or option_index >= n then
    raise exception 'That option does not exist';
  end if;

  had := coalesce(opts->option_index->'voters', '[]'::jsonb) @> jsonb_build_array(me);

  for i in 0..n-1 loop
    select coalesce(jsonb_agg(v), '[]'::jsonb) into voters
      from jsonb_array_elements(coalesce(opts->i->'voters', '[]'::jsonb)) v
     where v <> me;
    if i = option_index and not had then
      voters := voters || jsonb_build_array(me);
    end if;
    opts := jsonb_set(opts, array[i::text], jsonb_set(opts->i, '{voters}', voters, true));
  end loop;

  update toolbox_messages
     set payload = jsonb_set(msg.payload, '{options}', opts, true)
   where id = msg.id
  returning payload into result;

  return result;
end $$;


-- ════════════════════════════════════════════════════════════
-- 8. ATTACHMENTS
-- ════════════════════════════════════════════════════════════
-- Private bucket, 8 MB per file. Files sit under <conversation>/<sender>/
-- and can be read only by members, and only while their message is live.

insert into storage.buckets (id, name, public, file_size_limit)
  values ('message-files', 'message-files', false, 8388608)
  on conflict (id) do update set public = false, file_size_limit = 8388608;

drop policy if exists "Members upload message files" on storage.objects;
create policy "Members upload message files" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'message-files'
    and (storage.foldername(name))[2] = auth.uid()::text
    and exists(select 1 from public.toolbox_conversation_members m
                where m.conversation_id::text = (storage.foldername(name))[1] and m.user_id = auth.uid())
  );

drop policy if exists "Members read live message files" on storage.objects;
create policy "Members read live message files" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'message-files'
    and exists(
      select 1 from public.toolbox_messages msg
      join public.toolbox_conversation_members m on m.conversation_id = msg.conversation_id and m.user_id = auth.uid()
     where msg.kind = 'file' and msg.expires_at > now()
       and msg.payload->>'storagePath' = storage.objects.name
       and msg.conversation_id::text = (storage.foldername(storage.objects.name))[1]
    )
  );

drop policy if exists "Owners remove message files" on storage.objects;
create policy "Owners remove message files" on storage.objects
  for delete to authenticated
  using (bucket_id = 'message-files' and (storage.foldername(name))[2] = auth.uid()::text);

-- Older messages linked files in the general toolbox-files bucket.
drop policy if exists "Members read legacy live attachments" on storage.objects;
create policy "Members read legacy live attachments" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'toolbox-files'
    and exists(
      select 1 from public.toolbox_messages msg
      join public.toolbox_conversation_members m on m.conversation_id = msg.conversation_id and m.user_id = auth.uid()
     where msg.kind = 'file' and msg.expires_at > now()
       and split_part(msg.payload->>'url', '/storage/v1/object/public/toolbox-files/', 2) = storage.objects.name
       and msg.sender_id::text = (storage.foldername(storage.objects.name))[1]
    )
  );


-- ════════════════════════════════════════════════════════════
-- 9. PERMISSIONS
-- ════════════════════════════════════════════════════════════
-- Exactly what the app uses; row-level security above decides which rows.
-- (Set explicitly so a broad "grant all" elsewhere is narrowed again.)

revoke all on public.toolbox_conversations, public.toolbox_conversation_members,
              public.toolbox_messages, public.toolbox_message_typing,
              public.toolbox_participant_approvals
  from public, anon, authenticated;

grant select on public.toolbox_conversations, public.toolbox_conversation_members to authenticated;
grant select, insert on public.toolbox_messages to authenticated;
grant update (payload) on public.toolbox_messages to authenticated;
grant select on public.toolbox_message_typing to authenticated;

-- Internal functions: never callable from the app.
revoke all on function public.enable_new_user_messaging() from public, anon, authenticated;
revoke all on function public.protect_message_fields() from public, anon, authenticated;

-- The app's functions: signed-in people only.
revoke all on function
  public.search_message_profiles(text, integer),
  public.get_or_create_direct_conversation(uuid),
  public.list_my_conversations(),
  public.list_conversation_participants(uuid),
  public.approve_conversation_participant(uuid),
  public.vote_poll(uuid, int),
  public.set_message_typing(uuid, boolean)
  from public, anon;
grant execute on function
  public.search_message_profiles(text, integer),
  public.get_or_create_direct_conversation(uuid),
  public.list_my_conversations(),
  public.list_conversation_participants(uuid),
  public.approve_conversation_participant(uuid),
  public.vote_poll(uuid, int),
  public.set_message_typing(uuid, boolean)
  to authenticated;

commit;

notify pgrst, 'reload schema';
