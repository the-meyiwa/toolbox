-- Study: private curriculum and evidence-based learning progress.
-- Prerequisites: admin.sql and workspace.sql. Safe to rerun. No existing work is deleted.
begin;
create or replace function public.study_has_access()
returns boolean language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from auth.users where id=auth.uid() and email_confirmed_at is not null) then return false;end if;
 if to_regprocedure('toolbox_private.can_open_tool(text,boolean)') is not null then return toolbox_private.can_open_tool('study',false);end if;
 return toolbox_private.is_admin_owner() or exists(select 1 from toolbox_private.admin_tool_grants where user_id=auth.uid() and tool_id='study');
end$$;
revoke all on function public.study_has_access() from public,anon;
grant execute on function public.study_has_access() to authenticated;

create or replace function toolbox_private.require_study()
returns void language plpgsql security definer set search_path='' as $$
begin
  perform set_config('response.headers','[{"Cache-Control":"private, no-store"},{"Vary":"Authorization"}]',true);
  if not public.study_has_access() then raise exception 'Study access is required.' using errcode='42501'; end if;
end $$;
revoke all on function toolbox_private.require_study() from public,anon,authenticated;
create or replace function public.study_access()
returns jsonb language plpgsql security definer set search_path='' as $$
begin perform toolbox_private.require_study(); return jsonb_build_object('authorized',true); end $$;

create table if not exists toolbox_private.study_versions (
  id text primary key, curriculum_id text not null, version text not null,
  metadata jsonb not null check(jsonb_typeof(metadata)='object'),
  status text not null check(status in ('draft','validated','published','needs_review')),
  unique(curriculum_id,version)
);
alter table toolbox_private.study_versions add column if not exists created_at timestamptz not null default now();
create table if not exists toolbox_private.study_courses (
  version_id text not null references toolbox_private.study_versions(id),
  id text not null, code text not null, level integer not null check(level in (200,300,400)),
  semester integer check(semester in (1,2)), title text not null,
  metadata jsonb not null, primary key(version_id,id)
);
create index if not exists study_course_lookup on toolbox_private.study_courses(version_id,level,semester);
create table if not exists toolbox_private.study_lessons (
  version_id text not null, id text not null, course_id text not null, module_id text not null,
  title text not null, body jsonb not null check(jsonb_typeof(body)='object'),
  status text not null check(status in ('draft','validated','published','needs_review')),
  primary key(version_id,id),
  foreign key(version_id,course_id) references toolbox_private.study_courses(version_id,id)
);
create index if not exists study_lesson_course on toolbox_private.study_lessons(version_id,course_id,module_id);
create table if not exists toolbox_private.study_started_courses (
  user_id uuid not null references auth.users(id) on delete cascade,
  version_id text not null, course_id text not null,
  started_at timestamptz not null default now(), last_at timestamptz not null default now(),
  primary key(user_id,version_id,course_id),
  foreign key(version_id,course_id) references toolbox_private.study_courses(version_id,id)
);
create table if not exists toolbox_private.study_attempts (
  id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade,
  version_id text not null, lesson_id text not null, question_id text not null,
  response jsonb not null, correct boolean, method text not null check(method in ('deterministic','ungraded')),
  feedback jsonb not null, at timestamptz not null default clock_timestamp(),
  foreign key(version_id,lesson_id) references toolbox_private.study_lessons(version_id,id)
);
create index if not exists study_attempt_user on toolbox_private.study_attempts(user_id,version_id,lesson_id,question_id,at desc);
create table if not exists toolbox_private.study_positions (
  user_id uuid not null references auth.users(id) on delete cascade,
  version_id text not null, course_id text not null, lesson_id text not null, section_id text not null,
  at timestamptz not null default now(), primary key(user_id,version_id),
  foreign key(version_id,lesson_id) references toolbox_private.study_lessons(version_id,id),
  foreign key(version_id,course_id) references toolbox_private.study_courses(version_id,id)
);
alter table toolbox_private.study_versions enable row level security;
alter table toolbox_private.study_courses enable row level security;
alter table toolbox_private.study_lessons enable row level security;
alter table toolbox_private.study_attempts enable row level security;
alter table toolbox_private.study_positions enable row level security;
alter table toolbox_private.study_started_courses enable row level security;
revoke all on toolbox_private.study_versions,toolbox_private.study_courses,toolbox_private.study_lessons,toolbox_private.study_attempts,toolbox_private.study_positions,toolbox_private.study_started_courses from public,anon,authenticated;
drop policy if exists study_own_attempts on toolbox_private.study_attempts;
create policy study_own_attempts on toolbox_private.study_attempts for select to authenticated using(user_id=auth.uid() and public.study_has_access());
drop policy if exists study_own_position on toolbox_private.study_positions;
create policy study_own_position on toolbox_private.study_positions for select to authenticated using(user_id=auth.uid() and public.study_has_access());
drop policy if exists study_own_courses on toolbox_private.study_started_courses;
create policy study_own_courses on toolbox_private.study_started_courses for select to authenticated using(user_id=auth.uid() and public.study_has_access());

create or replace function public.study_start(p_version text,p_course text)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform toolbox_private.require_study();
  if not exists(select 1 from toolbox_private.study_courses c join toolbox_private.study_versions v on v.id=c.version_id
    where c.version_id=p_version and c.id=p_course and v.status in ('published','needs_review')) then raise exception 'Course not available.' using errcode='P0002'; end if;
  insert into toolbox_private.study_started_courses(user_id,version_id,course_id) values(auth.uid(),p_version,p_course)
    on conflict(user_id,version_id,course_id) do update set last_at=now();
end $$;

-- All content is served through these checked RPCs; no public object URLs or static assets.
create or replace function public.study_catalog()
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform toolbox_private.require_study();
  return coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'metadata',v.metadata,'status',v.status,'courses',
    coalesce((select jsonb_agg(c.metadata order by c.level,c.semester,c.code) from toolbox_private.study_courses c where c.version_id=v.id),'[]'::jsonb)) order by v.created_at,v.id)
    from toolbox_private.study_versions v where v.status in ('validated','published','needs_review')),'[]'::jsonb);
end $$;

create or replace function public.study_lesson(p_version text,p_lesson text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare l toolbox_private.study_lessons;
begin
  perform toolbox_private.require_study();
  select x.* into l from toolbox_private.study_lessons x join toolbox_private.study_versions v on v.id=x.version_id
    where x.version_id=p_version and x.id=p_lesson and x.status='published' and v.status in ('published','needs_review');
  if l.id is null then raise exception 'This lesson is not published.' using errcode='P0002'; end if;
  return (l.body-'questions') || jsonb_build_object('questions',coalesce((select jsonb_agg(q-'answer'-'accepted'-'feedback'-'rubric') from jsonb_array_elements(l.body->'questions') q),'[]'::jsonb));
end $$;

create or replace function public.study_answer(p_version text,p_lesson text,p_question text,p_response jsonb,p_attempt uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare q jsonb; a toolbox_private.study_attempts; ok boolean; grading text; normalized_response text;
begin
  perform toolbox_private.require_study();
  if p_attempt is null or p_response is null or octet_length(p_response::text)>16000 then raise exception 'Invalid attempt.' using errcode='22023'; end if;
  select * into a from toolbox_private.study_attempts where id=p_attempt;
  if a.id is not null then
    if a.user_id<>auth.uid() or a.version_id<>p_version or a.lesson_id<>p_lesson or a.question_id<>p_question or a.response<>p_response then raise exception 'Attempt conflict.' using errcode='22023'; end if;
    return a.feedback;
  end if;
  select question into q from toolbox_private.study_lessons l join toolbox_private.study_versions v on v.id=l.version_id,
    lateral jsonb_array_elements(l.body->'questions') question
    where l.version_id=p_version and l.id=p_lesson and l.status='published' and v.status in ('published','needs_review') and question->>'id'=p_question;
  if q is null then raise exception 'Question not found.' using errcode='P0002'; end if;
  if q->>'type'='mcq' then
    if jsonb_typeof(p_response)<>'number' or (p_response#>>'{}') !~ '^\d+$' or (p_response#>>'{}')::numeric>=jsonb_array_length(q->'choices') then raise exception 'Choose an answer.' using errcode='22023'; end if;
    ok := p_response=q->'answer'; grading := 'deterministic';
  elsif q->>'type' in ('exact','reasoning') then
    if jsonb_typeof(p_response)<>'string' or length(p_response#>>'{}')>8000 or btrim(p_response#>>'{}')='' then raise exception 'Enter an answer.' using errcode='22023'; end if;
    normalized_response := lower(btrim(p_response#>>'{}'));
    if q->>'type'='exact' then
      ok := exists(select 1 from jsonb_array_elements_text(q->'accepted') x where lower(btrim(x))=normalized_response); grading:='deterministic';
    else ok:=null; grading:='ungraded'; end if;
  else raise exception 'Unsupported assessment.' using errcode='22023'; end if;
  a.feedback := jsonb_build_object('id',p_attempt,'correct',ok,'method',grading,'feedback',q->>'feedback','rubric',q->'rubric');
  insert into toolbox_private.study_attempts(id,user_id,version_id,lesson_id,question_id,response,correct,method,feedback)
    values(p_attempt,auth.uid(),p_version,p_lesson,p_question,p_response,ok,grading,a.feedback)
    on conflict do nothing;
  -- A concurrent retry must refer to precisely the same immutable attempt.
  select * into a from toolbox_private.study_attempts where id=p_attempt;
  if a.user_id<>auth.uid() or a.version_id<>p_version or a.lesson_id<>p_lesson or a.question_id<>p_question or a.response<>p_response then raise exception 'Attempt conflict.' using errcode='22023'; end if;
  return a.feedback;
end $$;

-- Reuse the same questions and grading at module and course scope; do not duplicate attempts.
create or replace function public.study_review(p_version text,p_course text,p_module text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform toolbox_private.require_study();
  return coalesce((select jsonb_agg(jsonb_build_object('lessonId',l.id,'question',q-'answer'-'accepted'-'feedback'-'rubric') order by l.id,q->>'id')
    from toolbox_private.study_lessons l join toolbox_private.study_versions v on v.id=l.version_id,
      lateral jsonb_array_elements(l.body->'questions') q
    where l.version_id=p_version and l.course_id=p_course and (p_module is null or l.module_id=p_module)
      and l.status='published' and v.status in ('published','needs_review')),'[]'::jsonb);
end $$;

create or replace function public.study_progress(p_version text)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform toolbox_private.require_study();
  return jsonb_build_object('courses',coalesce((select jsonb_agg(to_jsonb(c)-'user_id') from toolbox_private.study_started_courses c where c.user_id=auth.uid() and c.version_id=p_version),'[]'::jsonb),'attempts',coalesce((select jsonb_agg(to_jsonb(a) order by a.at,a.id) from (
    select distinct on (lesson_id,question_id) id,lesson_id as "lessonId",question_id as "questionId",response,correct,method,feedback,at
    from toolbox_private.study_attempts where user_id=auth.uid() and version_id=p_version order by lesson_id,question_id,at desc,id desc
  ) a),'[]'::jsonb),'position',(select to_jsonb(p)-'user_id' from toolbox_private.study_positions p where p.user_id=auth.uid() and p.version_id=p_version));
end $$;

create or replace function public.study_position(p_version text,p_lesson text,p_section text)
returns void language plpgsql security definer set search_path='' as $$
declare c text;
begin
  perform toolbox_private.require_study();
  select l.course_id into c from toolbox_private.study_lessons l join toolbox_private.study_versions v on v.id=l.version_id and v.status in ('published','needs_review') where l.version_id=p_version and l.id=p_lesson and l.status='published'
    and exists(select 1 from jsonb_array_elements(l.body->'sections') s where s->>'id'=p_section);
  if c is null then raise exception 'Position not found.' using errcode='22023'; end if;
  insert into toolbox_private.study_positions(user_id,version_id,course_id,lesson_id,section_id) values(auth.uid(),p_version,c,p_lesson,p_section)
    on conflict(user_id,version_id) do update set course_id=excluded.course_id,lesson_id=excluded.lesson_id,section_id=excluded.section_id,at=now();
end $$;
revoke all on function public.study_access(),public.study_start(text,text),public.study_catalog(),public.study_lesson(text,text),public.study_review(text,text,text),public.study_answer(text,text,text,jsonb,uuid),public.study_progress(text),public.study_position(text,text,text) from public,anon;
grant execute on function public.study_access(),public.study_start(text,text),public.study_catalog(),public.study_lesson(text,text),public.study_review(text,text,text),public.study_answer(text,text,text,jsonb,uuid),public.study_progress(text),public.study_position(text,text,text) to authenticated;

-- Also protect the existing Study session metadata after a grant is revoked.
-- Restrictive policy composes with workspace_read, including after workspace.sql is rerun.
drop policy if exists study_workspace_access on public.workspace_items;
create policy study_workspace_access on public.workspace_items as restrictive for all to authenticated
  using(namespace<>'study' or public.study_has_access()) with check(namespace<>'study' or public.study_has_access());
-- SECURITY DEFINER save_workspace_item bypasses RLS: guard its writes with a trigger too.
create or replace function toolbox_private.guard_study_workspace()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.namespace='study' then perform toolbox_private.require_study(); end if;
  return new;
end $$;
revoke all on function toolbox_private.guard_study_workspace() from public,anon,authenticated;
drop trigger if exists study_workspace_guard on public.workspace_items;
create trigger study_workspace_guard before insert or update on public.workspace_items for each row execute function toolbox_private.guard_study_workspace();
commit;
