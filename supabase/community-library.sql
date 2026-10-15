-- Curated avatars and Books Library. Additive, idempotent migration.
-- Requires the existing profiles/admin schema. No credentials or service-role key in clients.
begin;
create schema if not exists toolbox_private;
grant usage on schema toolbox_private to authenticated;

create or replace function toolbox_private.is_avatar_manager()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from auth.users where id = auth.uid() and email_confirmed_at is not null
    and lower(email) in ('meyigbenee@gmail.com','meyigbenee@icloud.com'));
$$;
revoke all on function toolbox_private.is_avatar_manager() from public;
grant execute on function toolbox_private.is_avatar_manager() to authenticated;

create table if not exists public.curated_avatars (
  id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade,
  created_by uuid not null references auth.users(id), object_path text not null unique,
  public_url text not null, name text not null check(length(name) between 1 and 80),
  caption text not null default '' check(length(caption) <= 500),
  created_at timestamptz not null default now(), revoked_at timestamptz
);
create index if not exists curated_avatars_user on public.curated_avatars(user_id, created_at desc) where revoked_at is null;
alter table public.curated_avatars enable row level security;
revoke all on public.curated_avatars from anon, authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('toolbox-avatars','toolbox-avatars',true,1048576,array['image/png','image/webp']) on conflict(id) do nothing;
-- Avatar artwork is public identity material. Assignment libraries remain private.
do $$ begin
  if not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='curated_avatar_manager_upload') then
    create policy curated_avatar_manager_upload on storage.objects for insert to authenticated with check
      (bucket_id='toolbox-avatars' and toolbox_private.is_avatar_manager() and (storage.foldername(name))[1]=auth.uid()::text);
  end if;
  if not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='curated_avatar_manager_read') then
    create policy curated_avatar_manager_read on storage.objects for select to authenticated using
      (bucket_id='toolbox-avatars' and toolbox_private.is_avatar_manager());
  end if;
  if not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='curated_avatar_manager_remove') then
    create policy curated_avatar_manager_remove on storage.objects for delete to authenticated using
      (bucket_id='toolbox-avatars' and toolbox_private.is_avatar_manager() and (storage.foldername(name))[1]=auth.uid()::text);
  end if;
  -- Existing permissive policies on other buckets must never grant avatar writes.
  if not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='curated_avatar_boundary') then
    create policy curated_avatar_boundary on storage.objects as restrictive for all to authenticated
      using(bucket_id<>'toolbox-avatars' or toolbox_private.is_avatar_manager())
      with check(bucket_id<>'toolbox-avatars' or (toolbox_private.is_avatar_manager() and (storage.foldername(name))[1]=auth.uid()::text));
  end if;
end $$;

create or replace function public.list_assigned_avatars(p_user_id uuid default auth.uid())
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or (p_user_id is distinct from auth.uid() and not toolbox_private.is_avatar_manager()) then raise exception 'Avatar library access denied.' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id','assigned:'||a.id,'asset_id',a.id,'name',a.name,'caption',a.caption,'src',a.public_url) order by a.created_at desc)
    from public.curated_avatars a where a.user_id=p_user_id and a.revoked_at is null),'[]'::jsonb);
end $$;

create or replace function public.assign_user_avatar(p_id uuid,p_user_id uuid,p_object_path text,p_name text,p_caption text,p_public_url text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not toolbox_private.is_avatar_manager() then raise exception 'Only the two avatar-manager accounts can assign avatars.' using errcode='42501'; end if;
  perform 1 from auth.users where id=p_user_id for update;
  if (select count(*) from public.curated_avatars where user_id=p_user_id and revoked_at is null)>=100 then raise exception 'This person already has 100 assigned avatars. Remove an assignment first.'; end if;
  if p_object_path !~ ('^'||auth.uid()::text||'/'||p_id::text||'\.(webp|png)$') or
    p_public_url !~ '^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/toolbox-avatars/' or
    right(p_public_url,length(p_object_path)+1) <> '/'||p_object_path or
    not exists(select 1 from storage.objects where bucket_id='toolbox-avatars' and name=p_object_path) then raise exception 'Upload a valid avatar first.'; end if;
  insert into public.curated_avatars(id,user_id,created_by,object_path,name,caption,public_url)
    values(p_id,p_user_id,auth.uid(),p_object_path,trim(p_name),coalesce(trim(p_caption),''),p_public_url);
  return jsonb_build_object('id',p_id,'assigned',true);
end $$;

create or replace function public.update_assigned_avatar(p_id uuid,p_caption text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not toolbox_private.is_avatar_manager() then raise exception 'Avatar management access denied.' using errcode='42501'; end if;
  update public.curated_avatars set caption=coalesce(trim(p_caption),'') where id=p_id and revoked_at is null;
  if not found then raise exception 'Avatar not found.'; end if;
end $$;

create or replace function toolbox_private.valid_profile_avatar()
returns trigger language plpgsql security definer set search_path = '' as $$
declare a public.curated_avatars;
  presets constant text[] := array['Lara.jpg','Tanya.jpg','adalovelace.jpg','beethoven.jpg','burnaboy.jpg','cr7.jpg','davido.jpg','donald.jpg','elon.jpg','ezio.jpg','khabylame.jpg','kratos.jpg','messi.jpg','miakhalifa.jpg','mrbeast.jpg','scorpion.jpg','tinubu.jpg','triborg.jpg','v.jpg','amelie(fitgirl).jpg','billybutcher.jpg','colsanders.jpg','drlisasu.jpg','homelander.jpg','jensen.jpg','lebron.jpg','monalisa.jpg','silverhand.jpg','tiabillinger.jpg','timcook.jpg'];
begin
  if new.profile_picture like 'assigned:%' then
    select * into a from public.curated_avatars where 'assigned:'||id=new.profile_picture and user_id=new.id and revoked_at is null;
    if not found then raise exception 'Choose a default or an avatar assigned to you.' using errcode='42501'; end if;
    new.avatar_url=a.public_url;
  elsif new.profile_picture=any(presets) then
    new.avatar_url='/profile-pictures/small/'||regexp_replace(new.profile_picture,'\.jpg$','.webp');
  else
    new.profile_picture='default'; new.avatar_url=null;
  end if;
  return new;
end $$;
do $$ begin if not exists(select 1 from pg_trigger where tgname='validate_curated_profile_avatar') then
  create trigger validate_curated_profile_avatar before insert or update of profile_picture,avatar_url on public.profiles
    for each row execute function toolbox_private.valid_profile_avatar();
end if; end $$;

create or replace function public.select_profile_avatar(p_avatar text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.profiles;
begin
  if auth.uid() is null then raise exception 'Sign in to choose an avatar.' using errcode='42501'; end if;
  insert into public.profiles(id,email) select id,email from auth.users where id=auth.uid() on conflict(id) do nothing;
  update public.profiles set profile_picture=coalesce(p_avatar,'default'),avatar_url=null,updated_at=now() where id=auth.uid() returning * into p;
  if not found then raise exception 'Your profile is not ready. Reopen account settings and try again.'; end if;
  return jsonb_build_object('profile_picture',p.profile_picture,'avatar_url',p.avatar_url);
end $$;

create or replace function public.revoke_assigned_avatar(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not toolbox_private.is_avatar_manager() then raise exception 'Avatar management access denied.' using errcode='42501'; end if;
  update public.curated_avatars set revoked_at=now() where id=p_id and revoked_at is null;
  update public.profiles set profile_picture='default',avatar_url=null,updated_at=now() where profile_picture='assigned:'||p_id;
end $$;

create table if not exists public.library_books (
  id uuid primary key default gen_random_uuid(), author_id uuid not null references auth.users(id) on delete cascade,
  title text not null check(length(trim(title)) between 1 and 160), summary text not null default '' check(length(summary)<=3000), genre text not null default '' check(length(genre)<=80),
  revision integer not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), published_at timestamptz, hidden_at timestamptz, hidden_reason text,
  search tsvector generated always as (to_tsvector('simple',title||' '||summary||' '||genre)) stored
);
create table if not exists public.library_chapters (
  id uuid primary key default gen_random_uuid(), book_id uuid not null references public.library_books(id) on delete cascade,
  position integer not null check(position>0), title text not null check(length(trim(title)) between 1 and 160), body text not null default '' check(length(body)<=300000),
  revision integer not null default 1, published_title text, published_body text, published_at timestamptz, hidden_at timestamptz, hidden_reason text,
  updated_at timestamptz not null default now(), unique(book_id,position),
  search tsvector generated always as (to_tsvector('simple',coalesce(published_title,'')||' '||coalesce(published_body,''))) stored
);
create index if not exists library_books_search on public.library_books using gin(search);
create index if not exists library_chapters_search on public.library_chapters using gin(search);
create index if not exists library_books_author on public.library_books(author_id,updated_at desc);
create index if not exists library_books_published on public.library_books(published_at desc,id) where hidden_at is null;
alter table public.library_books enable row level security;
alter table public.library_chapters enable row level security;
-- Reads go through bounded RPCs that never include another author's drafts.
revoke all on public.library_books,public.library_chapters from anon,authenticated;

create or replace function toolbox_private.library_author(p_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id',p_id,'name',coalesce(nullif(p.display_name,''),nullif(p.username,''),'Author'),'username',p.username,'profile_picture',coalesce(p.profile_picture,'default'),'avatar_url',p.avatar_url)
  from (select p_id as id) u left join public.profiles p on p.id=u.id;
$$;
revoke all on function toolbox_private.library_author(uuid) from public,anon,authenticated;

create or replace function public.list_library_books(p_query text default '',p_mine boolean default false,p_offset integer default 0,p_limit integer default 24)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if p_mine and auth.uid() is null then raise exception 'Sign in to see your books.' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(item) from (select jsonb_build_object('id',b.id,'title',b.title,'summary',b.summary,'genre',b.genre,'author',toolbox_private.library_author(b.author_id),'revision',b.revision,'hidden',b.hidden_at is not null,'published_at',b.published_at,'updated_at',b.updated_at,
    'chapters',(select count(*) from public.library_chapters c where c.book_id=b.id and (p_mine or c.published_at is not null and c.hidden_at is null))) as item
    from public.library_books b where (case when p_mine then b.author_id=auth.uid() else b.hidden_at is null and exists(select 1 from public.library_chapters c where c.book_id=b.id and c.published_at is not null and c.hidden_at is null) end)
    and (trim(p_query)='' or b.search@@plainto_tsquery('simple',left(p_query,200)) or exists(select 1 from public.profiles p where p.id=b.author_id and (p.display_name ilike '%'||left(p_query,200)||'%' or p.username ilike '%'||left(p_query,200)||'%'))
      or exists(select 1 from public.library_chapters c where c.book_id=b.id and c.published_at is not null and c.hidden_at is null and c.search@@plainto_tsquery('simple',left(p_query,200))))
    order by b.updated_at desc,b.id limit greatest(1,least(p_limit,40)) offset greatest(0,least(p_offset,10000))) rows),'[]'::jsonb);
end $$;

create or replace function public.get_library_book(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare b public.library_books; mine boolean; moderate boolean;
begin
  select * into b from public.library_books where id=p_id;
  mine := b.author_id=auth.uid(); moderate := toolbox_private.is_admin_owner();
  if b.id is null or not coalesce(mine,false) and not moderate and (b.hidden_at is not null or not exists(select 1 from public.library_chapters where book_id=b.id and published_at is not null and hidden_at is null)) then raise exception 'This book is unavailable.' using errcode='42501'; end if;
  return jsonb_build_object('id',b.id,'title',b.title,'summary',b.summary,'genre',b.genre,'revision',b.revision,'mine',coalesce(mine,false),'hidden',b.hidden_at is not null,'hidden_reason',b.hidden_reason,'author',toolbox_private.library_author(b.author_id),
    'chapters',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'position',c.position,'title',case when mine then c.title else c.published_title end,'revision',case when mine then c.revision else null end,'published',c.published_at is not null,'hidden',c.hidden_at is not null) order by c.position)
    from public.library_chapters c where c.book_id=b.id and (mine or moderate or c.published_at is not null and c.hidden_at is null)),'[]'::jsonb));
end $$;

create or replace function public.get_library_chapter(p_id uuid,p_edit boolean default false)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare b public.library_books; c public.library_chapters;
begin
  select * into c from public.library_chapters where id=p_id;
  select * into b from public.library_books where id=c.book_id;
  if c.id is null or (p_edit and b.author_id is distinct from auth.uid()) or
    (not p_edit and not toolbox_private.is_admin_owner() and (b.hidden_at is not null or c.hidden_at is not null or c.published_at is null)) then raise exception 'This chapter is unavailable.' using errcode='42501'; end if;
  return jsonb_build_object('id',c.id,'book_id',b.id,'title',case when p_edit then c.title else c.published_title end,'body',case when p_edit then c.body else c.published_body end,'revision',case when p_edit then c.revision else null end,'position',c.position,'published',c.published_at is not null);
end $$;

create or replace function public.save_library_book(p_id uuid,p_title text,p_summary text default '',p_genre text default '',p_revision integer default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare b public.library_books;
begin
  if auth.uid() is null then raise exception 'Sign in to write a book.' using errcode='42501'; end if;
  if p_id is null then
    insert into public.library_books(author_id,title,summary,genre) values(auth.uid(),trim(p_title),coalesce(p_summary,''),coalesce(p_genre,'')) returning * into b;
  else
    update public.library_books set title=trim(p_title),summary=coalesce(p_summary,''),genre=coalesce(p_genre,''),revision=revision+1,updated_at=now()
      where id=p_id and author_id=auth.uid() and revision=p_revision returning * into b;
    if not found then raise exception 'This book changed or is not yours. Reopen it before saving.' using errcode='40001'; end if;
  end if;
  return jsonb_build_object('id',b.id,'revision',b.revision);
end $$;

create or replace function public.save_library_chapter(p_book uuid,p_id uuid,p_title text,p_body text,p_revision integer default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare b public.library_books; c public.library_chapters;
begin
  select * into b from public.library_books where id=p_book and author_id=auth.uid() for update;
  if not found then raise exception 'Only the author can edit this book.' using errcode='42501'; end if;
  if p_id is null then
    insert into public.library_chapters(book_id,position,title,body) values(p_book,(select coalesce(max(position),0)+1 from public.library_chapters where book_id=p_book),trim(p_title),coalesce(p_body,'')) returning * into c;
  else
    update public.library_chapters set title=trim(p_title),body=coalesce(p_body,''),revision=revision+1,updated_at=now()
      where id=p_id and book_id=p_book and revision=p_revision returning * into c;
    if not found then raise exception 'This chapter changed on another device. Your draft is kept; reopen the saved version before retrying.' using errcode='40001'; end if;
  end if;
  update public.library_books set updated_at=now() where id=p_book;
  return jsonb_build_object('id',c.id,'revision',c.revision,'position',c.position);
end $$;

create or replace function public.publish_library_chapter(p_id uuid,p_revision integer,p_publish boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.library_chapters;
begin
  update public.library_chapters x set published_title=case when p_publish then title else null end,
    published_body=case when p_publish then body else null end,published_at=case when p_publish then now() else null end
    where x.id=p_id and x.revision=p_revision and exists(select 1 from public.library_books b where b.id=x.book_id and b.author_id=auth.uid()) returning * into c;
  if not found then raise exception 'Save the latest version of your own chapter before publishing.' using errcode='40001'; end if;
  if p_publish and length(trim(c.body))=0 then raise exception 'Write the chapter before publishing.'; end if;
  update public.library_books set published_at=coalesce(published_at,c.published_at),updated_at=now() where id=c.book_id;
  return jsonb_build_object('id',c.id,'published',p_publish);
end $$;

create table if not exists public.library_reports (
  id uuid primary key default gen_random_uuid(), book_id uuid not null references public.library_books(id) on delete cascade,
  reporter_id uuid not null references auth.users(id) on delete cascade, reason text not null check(length(trim(reason)) between 1 and 1000),
  created_at timestamptz not null default now(), resolved_at timestamptz
);
alter table public.library_reports enable row level security;
revoke all on public.library_reports from anon,authenticated;
create or replace function public.report_library_book(p_book uuid,p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in to report a book.' using errcode='42501'; end if;
  if not exists(select 1 from public.library_books where id=p_book and published_at is not null and hidden_at is null) then raise exception 'Book unavailable.'; end if;
  if (select count(*) from public.library_reports where reporter_id=auth.uid() and created_at>now()-interval '1 day')>=10 then raise exception 'Report limit reached for today.'; end if;
  insert into public.library_reports(book_id,reporter_id,reason) values(p_book,auth.uid(),trim(p_reason));
end $$;
create or replace function public.list_library_reports()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform toolbox_private.require_owner();
  return coalesce((select jsonb_agg(row_to_json(r)) from (select r.id,r.book_id,r.reason,r.created_at,b.title,b.hidden_at from public.library_reports r join public.library_books b on b.id=r.book_id where r.resolved_at is null or b.hidden_at is not null order by r.created_at desc limit 100) r),'[]'::jsonb);
end $$;
create or replace function public.moderate_library_book(p_book uuid,p_hidden boolean,p_reason text default '')
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform toolbox_private.require_owner();
  update public.library_books set hidden_at=case when p_hidden then now() else null end,hidden_reason=left(p_reason,1000) where id=p_book;
  if not found then raise exception 'Book not found.'; end if;
  update public.library_reports set resolved_at=now() where book_id=p_book and resolved_at is null;
end $$;

-- Explicit privileges: no RPC inherits public EXECUTE by accident.
revoke all on function public.list_assigned_avatars(uuid),public.assign_user_avatar(uuid,uuid,text,text,text,text),public.update_assigned_avatar(uuid,text),public.revoke_assigned_avatar(uuid),public.select_profile_avatar(text),public.list_library_books(text,boolean,integer,integer),public.get_library_book(uuid),public.get_library_chapter(uuid,boolean),public.save_library_book(uuid,text,text,text,integer),public.save_library_chapter(uuid,uuid,text,text,integer),public.publish_library_chapter(uuid,integer,boolean),public.report_library_book(uuid,text),public.list_library_reports(),public.moderate_library_book(uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.list_assigned_avatars(uuid),public.assign_user_avatar(uuid,uuid,text,text,text,text),public.update_assigned_avatar(uuid,text),public.revoke_assigned_avatar(uuid),public.select_profile_avatar(text),public.save_library_book(uuid,text,text,text,integer),public.save_library_chapter(uuid,uuid,text,text,integer),public.publish_library_chapter(uuid,integer,boolean),public.report_library_book(uuid,text),public.list_library_reports(),public.moderate_library_book(uuid,boolean,text) to authenticated;
grant execute on function public.list_library_books(text,boolean,integer,integer),public.get_library_book(uuid),public.get_library_chapter(uuid,boolean) to anon,authenticated;
revoke all on function toolbox_private.valid_profile_avatar(),toolbox_private.library_author(uuid) from public,anon,authenticated;
notify pgrst, 'reload schema';
commit;
