-- Additive, rerunnable. Requires study-curriculum.sql (and its admin prerequisites).
begin;
create table if not exists toolbox_private.study_objectives (
 user_id uuid not null references auth.users(id) on delete cascade,
 id uuid not null, title text not null check(length(title) between 1 and 160),
 description text not null default '', outcomes jsonb not null default '[]',
 status text not null default 'active' check(status in ('active','archived','completed')),
 legacy_id text, material_mode text not null default 'combine' check(material_mode in ('prioritize','combine','only','general')),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 primary key(user_id,id), unique(user_id,legacy_id)
);
create table if not exists toolbox_private.study_tutor_sessions (
 user_id uuid not null, objective_id uuid not null, id uuid not null,
 created_at timestamptz not null default now(), primary key(user_id,id),
 foreign key(user_id,objective_id) references toolbox_private.study_objectives(user_id,id) on delete cascade
);
create table if not exists toolbox_private.study_learning_events (
 user_id uuid not null, session_id uuid not null, id uuid not null,
 kind text not null check(kind in ('user','assistant','assessment')), body jsonb not null,
 reply_to uuid, at timestamptz not null default clock_timestamp(),
 primary key(user_id,id), foreign key(user_id,session_id) references toolbox_private.study_tutor_sessions(user_id,id) on delete cascade,
 unique(user_id,session_id,reply_to)
);
create index if not exists study_events_session on toolbox_private.study_learning_events(user_id,session_id,at);
create table if not exists toolbox_private.study_reply_claims (
 user_id uuid not null, message_id uuid not null, claim uuid not null, lease_until timestamptz not null,
 primary key(user_id,message_id), foreign key(user_id,message_id) references toolbox_private.study_learning_events(user_id,id) on delete cascade
);
create table if not exists toolbox_private.study_assessments (
 user_id uuid not null, session_id uuid not null, id uuid not null,
 title text not null, questions jsonb not null,
 answers jsonb not null default '{}', results jsonb not null default '[]',
 state text not null default 'created' check(state in ('created','in_progress','submitted','evaluated','reviewed')),
 created_at timestamptz not null default now(), submitted_at timestamptz,
 primary key(user_id,id), foreign key(user_id,session_id) references toolbox_private.study_tutor_sessions(user_id,id) on delete cascade
);
create table if not exists toolbox_private.study_context_settings (
 user_id uuid primary key references auth.users(id) on delete cascade,
 data jsonb not null default '{"mind":false,"memories":false,"notebookIds":[],"calendarIds":[],"imports":true,"dismissed":false}'
);
create table if not exists toolbox_private.study_imported_context (
 user_id uuid not null references auth.users(id) on delete cascade, id uuid not null,
 objective_id uuid, category text not null, statement text not null check(length(statement) between 1 and 1500),
 source_app text not null, observed_at text not null default '', evidence text not null check(evidence in ('explicit','demonstrated','inferred','unknown')),
 uncertainty text not null default '', sensitive boolean not null default false,
 sensitive_authorized boolean not null default false, approved_at timestamptz not null default now(),
 primary key(user_id,id), foreign key(user_id,objective_id) references toolbox_private.study_objectives(user_id,id) on delete cascade
);
create index if not exists study_import_scope on toolbox_private.study_imported_context(user_id,objective_id);
-- No public table access. RLS also protects against future direct grants.
do $$declare t text;begin
 foreach t in array array['study_objectives','study_tutor_sessions','study_learning_events','study_reply_claims','study_assessments','study_context_settings','study_imported_context'] loop
 execute format('alter table toolbox_private.%I enable row level security',t);
 execute format('revoke all on toolbox_private.%I from public,anon,authenticated',t);
 execute format('drop policy if exists study_own on toolbox_private.%I',t);
 execute format('create policy study_own on toolbox_private.%I for all to authenticated using(user_id=auth.uid() and public.study_has_access()) with check(user_id=auth.uid() and public.study_has_access())',t);
 end loop;
end$$;

create or replace function public.study_context_read()
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform toolbox_private.require_study();
 return jsonb_build_object('settings',coalesce((select data from toolbox_private.study_context_settings where user_id=auth.uid()),'{"mind":false,"memories":false,"notebookIds":[],"calendarIds":[],"imports":true,"dismissed":false}'::jsonb),
 'entries',coalesce((select jsonb_agg(to_jsonb(e)-'user_id' order by approved_at desc,id) from toolbox_private.study_imported_context e where user_id=auth.uid()),'[]'::jsonb));
end$$;
create or replace function public.study_context_settings(p_data jsonb)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform toolbox_private.require_study();
 if jsonb_typeof(p_data) is distinct from 'object' or length(p_data::text)>12000
 or jsonb_typeof(p_data->'mind') is distinct from 'boolean' or jsonb_typeof(p_data->'memories') is distinct from 'boolean'
 or jsonb_typeof(p_data->'imports') is distinct from 'boolean' or jsonb_typeof(p_data->'dismissed') is distinct from 'boolean'
 or jsonb_typeof(p_data->'notebookIds') is distinct from 'array' or jsonb_typeof(p_data->'calendarIds') is distinct from 'array'
 then raise exception 'Invalid context settings';end if;
 insert into toolbox_private.study_context_settings values(auth.uid(),p_data) on conflict(user_id) do update set data=excluded.data;
end$$;
create or replace function public.study_context_import(p_entries jsonb,p_replace uuid[] default '{}')
returns void language plpgsql security definer set search_path='' as $$
declare e jsonb; objective uuid;begin
 perform toolbox_private.require_study();
 if jsonb_typeof(p_entries) is distinct from 'array' or jsonb_array_length(p_entries)>80 or length(p_entries::text)>160000 then raise exception 'Import up to 80 reviewed entries';end if;
 -- Changes are transactional: invalid replacements leave the old entries untouched.
 delete from toolbox_private.study_imported_context where user_id=auth.uid() and id=any(p_replace);
 for e in select value from jsonb_array_elements(p_entries) loop
 objective=nullif(e->>'objective_id','')::uuid;
 if objective is not null and not exists(select 1 from toolbox_private.study_objectives where user_id=auth.uid() and id=objective) then raise exception 'Objective unavailable';end if;
 if e->>'category' not in ('education','knowledge','projects','recent','environment','practical','learning','sensitive','other')
 or e->>'evidence' not in ('explicit','demonstrated','inferred','unknown')
 or length(coalesce(e->>'statement','')) not between 1 and 1500 or length(coalesce(e->>'source_app','')) not between 1 and 120
 or length(coalesce(e->>'uncertainty',''))>1000 or length(coalesce(e->>'observed_at',''))>100
 then raise exception 'Invalid reviewed entry';end if;
 -- No privilege derives from a claim or its externally supplied confidence.
 insert into toolbox_private.study_imported_context(user_id,id,objective_id,category,statement,source_app,observed_at,evidence,uncertainty,sensitive,sensitive_authorized)
 values(auth.uid(),(e->>'id')::uuid,objective,e->>'category',e->>'statement',e->>'source_app',coalesce(e->>'observed_at',''),e->>'evidence',coalesce(e->>'uncertainty',''),coalesce((e->>'sensitive')::boolean,false),coalesce((e->>'sensitive_authorized')::boolean,false))
 on conflict(user_id,id) do update set objective_id=excluded.objective_id,category=excluded.category,statement=excluded.statement,source_app=excluded.source_app,observed_at=excluded.observed_at,evidence=excluded.evidence,uncertainty=excluded.uncertainty,sensitive=excluded.sensitive,sensitive_authorized=excluded.sensitive_authorized,approved_at=now();
 end loop;
 if (select count(*) from toolbox_private.study_imported_context where user_id=auth.uid())>500 then raise exception 'Remove older context before importing more';end if;
end$$;

create or replace function public.study_objectives()
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform toolbox_private.require_study();
 return coalesce((select jsonb_agg(to_jsonb(o)-'user_id' order by updated_at desc,id) from toolbox_private.study_objectives o where user_id=auth.uid()),'[]'::jsonb);
end$$;
create or replace function public.study_objective_save(p_id uuid,p_title text,p_description text default '',p_status text default 'active',p_legacy text default null,p_mode text default 'combine',p_outcomes jsonb default '[]')
returns uuid language plpgsql security definer set search_path='' as $$
declare saved uuid;begin
 perform toolbox_private.require_study();
 if length(p_description)>8000 or jsonb_typeof(p_outcomes) is distinct from 'array' or length(p_outcomes::text)>8000 then raise exception 'Invalid objective';end if;
 if p_legacy is not null then
 select id into saved from toolbox_private.study_objectives where user_id=auth.uid() and legacy_id=p_legacy;
 if saved is not null then return saved;end if;
 end if;
 insert into toolbox_private.study_objectives(user_id,id,title,description,status,legacy_id,material_mode,outcomes)
 values(auth.uid(),p_id,btrim(p_title),p_description,p_status,p_legacy,p_mode,p_outcomes)
 on conflict(user_id,id) do update set title=excluded.title,description=excluded.description,status=excluded.status,material_mode=excluded.material_mode,outcomes=excluded.outcomes,updated_at=now();
 return p_id;
end$$;
create or replace function public.study_session_begin(p_objective uuid,p_session uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare title text;previous integer;begin
 perform toolbox_private.require_study();
 select o.title into title from toolbox_private.study_objectives o where user_id=auth.uid() and id=p_objective for update;
 if title is null then raise exception 'Objective unavailable';end if;
 if not exists(select 1 from toolbox_private.study_tutor_sessions where user_id=auth.uid() and id=p_session) and exists(select 1 from toolbox_private.study_assessments a join toolbox_private.study_tutor_sessions s on s.user_id=a.user_id and s.id=a.session_id where s.user_id=auth.uid() and s.objective_id=p_objective and a.state in ('created','in_progress','submitted')) then raise exception 'Finish the active assessment before starting another session';end if;
 if exists(select 1 from toolbox_private.study_tutor_sessions where user_id=auth.uid() and id=p_session and objective_id<>p_objective) then raise exception 'Session conflict';end if;
 select count(*) into previous from toolbox_private.study_tutor_sessions where user_id=auth.uid() and objective_id=p_objective and id<>p_session;
 insert into toolbox_private.study_tutor_sessions values(auth.uid(),p_objective,p_session,now()) on conflict do nothing;
 -- Session ID is also its opening event ID; retry and refresh cannot add greetings.
 insert into toolbox_private.study_learning_events(user_id,session_id,id,kind,body)
 values(auth.uid(),p_session,p_session,'assistant',jsonb_build_object('text',case when previous=0 then 'Let’s work on “'||title||'”. What do you already understand about it, and where would you like to begin?' else 'Welcome back to “'||title||'”. Would you like to pick up where we left off, revisit a difficult concept, or try applying it?' end,'strategy','diagnostic')) on conflict do nothing;
 return p_session;
end$$;

create or replace function public.study_objective_read(p_objective uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare output jsonb;begin
 perform toolbox_private.require_study();
 select to_jsonb(o)-'user_id' into output from toolbox_private.study_objectives o where user_id=auth.uid() and id=p_objective;
 if output is null then raise exception 'Objective unavailable';end if;
 return jsonb_build_object('objective',output,
 'sessions',coalesce((select jsonb_agg(to_jsonb(s)-'user_id' order by created_at,id) from toolbox_private.study_tutor_sessions s where user_id=auth.uid() and objective_id=p_objective),'[]'::jsonb),
 'events',coalesce((select jsonb_agg(to_jsonb(e)-'user_id' order by e.at,e.id) from toolbox_private.study_learning_events e join toolbox_private.study_tutor_sessions s on s.user_id=e.user_id and s.id=e.session_id where s.user_id=auth.uid() and s.objective_id=p_objective),'[]'::jsonb),
 'assessments',coalesce((select jsonb_agg((to_jsonb(a)-'user_id'-'questions')||jsonb_build_object('questions',case when a.state in ('created','in_progress') then (select jsonb_agg(q-'answer'-'explanation'-'rubric') from jsonb_array_elements(a.questions) q) else a.questions end) order by a.created_at,a.id) from toolbox_private.study_assessments a join toolbox_private.study_tutor_sessions s on s.user_id=a.user_id and s.id=a.session_id where s.user_id=auth.uid() and s.objective_id=p_objective),'[]'::jsonb));
end$$;
create or replace function public.study_message(p_session uuid,p_id uuid,p_role text,p_body jsonb,p_reply uuid default null)
returns void language plpgsql security definer set search_path='' as $$
declare old toolbox_private.study_learning_events;begin
 perform toolbox_private.require_study();
 perform 1 from toolbox_private.study_tutor_sessions where user_id=auth.uid() and id=p_session for update;
 if not found then raise exception 'Session unavailable';end if;
 if p_role not in ('user','assistant') or length(coalesce(p_body->>'text','')) not between 1 and 24000 or length(p_body::text)>30000 then raise exception 'Invalid message';end if;
 if p_role='assistant' and (p_reply is null or not exists(select 1 from toolbox_private.study_learning_events where user_id=auth.uid() and session_id=p_session and id=p_reply and kind='user')) then raise exception 'Reply requires a user message';end if;
 select * into old from toolbox_private.study_learning_events where user_id=auth.uid() and (id=p_id or (session_id=p_session and reply_to=p_reply));
 if found then
 if p_role='assistant' and old.kind='assistant' and old.session_id=p_session and old.reply_to=p_reply then return;end if;
 if old.session_id<>p_session or old.kind<>p_role or old.body<>p_body then raise exception 'Message already saved; reload the conversation';end if;
 return;
 end if;
 if (select count(*) from toolbox_private.study_learning_events where user_id=auth.uid() and session_id=p_session)>500 then raise exception 'Start another session to continue this objective';end if;
 insert into toolbox_private.study_learning_events values(auth.uid(),p_session,p_id,p_role,p_body,p_reply,clock_timestamp());
 update toolbox_private.study_objectives set updated_at=now() where user_id=auth.uid() and id=(select objective_id from toolbox_private.study_tutor_sessions where user_id=auth.uid() and id=p_session);
end$$;

-- Serialize a model turn across tabs; expired leases allow recovery after a crash.
create or replace function public.study_reply_claim(p_message uuid,p_claim uuid,p_release boolean default false)
returns boolean language plpgsql security definer set search_path='' as $$
declare sid uuid;begin
 perform toolbox_private.require_study();
 select session_id into sid from toolbox_private.study_learning_events where user_id=auth.uid() and id=p_message and kind='user' for update;
 if sid is null then raise exception 'User message unavailable';end if;
 if p_release then delete from toolbox_private.study_reply_claims where user_id=auth.uid() and message_id=p_message and claim=p_claim;return true;end if;
 if exists(select 1 from toolbox_private.study_learning_events where user_id=auth.uid() and session_id=sid and reply_to=p_message) then return false;end if;
 insert into toolbox_private.study_reply_claims values(auth.uid(),p_message,p_claim,clock_timestamp()+interval '5 minutes')
 on conflict(user_id,message_id) do update set claim=excluded.claim,lease_until=excluded.lease_until where toolbox_private.study_reply_claims.lease_until<clock_timestamp() or toolbox_private.study_reply_claims.claim=excluded.claim;
 return found;
end$$;

create or replace function public.study_assessment_create(p_session uuid,p_id uuid,p_title text,p_questions jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare q jsonb;begin
 perform toolbox_private.require_study();
 perform 1 from toolbox_private.study_tutor_sessions where user_id=auth.uid() and id=p_session for update;
 if not found then raise exception 'Session unavailable';end if;
 if exists(select 1 from toolbox_private.study_assessments where user_id=auth.uid() and id=p_id and session_id=p_session) then return;end if;
 if exists(select 1 from toolbox_private.study_assessments where user_id=auth.uid() and session_id=p_session and state in ('created','in_progress','submitted')) then raise exception 'Finish the current assessment first';end if;
 if jsonb_typeof(p_questions) is distinct from 'array' or jsonb_array_length(p_questions) not between 1 and 12 or length(p_questions::text)>48000 or length(p_title)>160 then raise exception 'Invalid assessment';end if;
 for q in select value from jsonb_array_elements(p_questions) loop
 if length(coalesce(q->>'q','')) not between 1 and 2000 or length(coalesce(q->>'topic','')) not between 1 and 200 then raise exception 'Each question needs a prompt and concept';end if;
 if q->>'type'='mcq' then
 if jsonb_typeof(q->'choices') is distinct from 'array' or jsonb_array_length(q->'choices') not between 2 and 6 or jsonb_typeof(q->'answer') is distinct from 'number' or (q->>'answer')::numeric<>trunc((q->>'answer')::numeric) or (q->>'answer')::integer not between 0 and jsonb_array_length(q->'choices')-1 then raise exception 'Invalid choice question';end if;
 elsif q->>'type'<>'written' or q->>'type' is null then raise exception 'Invalid question type';end if;
 end loop;
 if (select count(distinct value->>'id') from jsonb_array_elements(p_questions))<>jsonb_array_length(p_questions) then raise exception 'Question IDs must be distinct';end if;
 insert into toolbox_private.study_assessments(user_id,session_id,id,title,questions) values(auth.uid(),p_session,p_id,p_title,p_questions);
 insert into toolbox_private.study_learning_events values(auth.uid(),p_session,p_id,'assessment',jsonb_build_object('assessmentId',p_id),null,clock_timestamp());
end$$;
create or replace function public.study_assessment_answer(p_id uuid,p_question text,p_answer jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare a toolbox_private.study_assessments;q jsonb;begin
 perform toolbox_private.require_study();
 select * into a from toolbox_private.study_assessments where user_id=auth.uid() and id=p_id for update;
 if not found or a.state not in ('created','in_progress') then raise exception 'Assessment is not accepting answers';end if;
 select value into q from jsonb_array_elements(a.questions) where value->>'id'=p_question;
 if q is null or length(p_answer::text)>8000 or p_answer is null then raise exception 'Invalid answer';end if;
 if q->>'type'='mcq' and (jsonb_typeof(p_answer) is distinct from 'number' or p_answer::text !~ '^[0-5]$' or p_answer::text::integer>=jsonb_array_length(q->'choices')) then raise exception 'Choose a valid option';end if;
 if q->>'type'='written' and jsonb_typeof(p_answer) is distinct from 'string' then raise exception 'Write an answer';end if;
 update toolbox_private.study_assessments set answers=jsonb_set(answers,array[p_question],p_answer),state='in_progress' where user_id=auth.uid() and id=p_id;
end$$;
create or replace function public.study_assessment_submit(p_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare a toolbox_private.study_assessments;q jsonb;r jsonb='[]';gaps text;strengths text;summary text;begin
 perform toolbox_private.require_study();
 select * into a from toolbox_private.study_assessments where user_id=auth.uid() and id=p_id for update;
 if not found then raise exception 'Assessment unavailable';end if;
 if a.state in ('submitted','evaluated','reviewed') then return;end if;
 -- Submission is explicit; unsubmitted answers never create mastery evidence.
 update toolbox_private.study_assessments set state='submitted',submitted_at=clock_timestamp() where user_id=auth.uid() and id=p_id;
 for q in select value from jsonb_array_elements(a.questions) loop
 r=r||jsonb_build_array(jsonb_build_object('questionId',q->>'id','questionKey',md5(jsonb_build_array(q->'q',q->'choices')::text),'concept',q->>'topic','correct',case when q->>'type'='mcq' then coalesce(a.answers->(q->>'id')=q->'answer',false) else null end,'method',case when q->>'type'='mcq' then 'deterministic' else 'ungraded' end,'feedback',case when q->>'type'='mcq' then coalesce(q->>'explanation','Review the selected answer against the concept.') else 'Written response saved. Discuss your reasoning with the tutor; this response has not been objectively graded.' end));
 end loop;
 update toolbox_private.study_assessments set state='evaluated',results=r where user_id=auth.uid() and id=p_id;
 select string_agg(distinct value->>'concept',', ') into gaps from jsonb_array_elements(r) where value->>'correct'='false';
 select string_agg(distinct value->>'concept',', ') into strengths from jsonb_array_elements(r) where value->>'correct'='true';
 summary=case when strengths is not null then 'You answered the choice checks on '||strengths||' correctly. ' else '' end
 ||case when gaps is not null then 'Your answers suggest we should revisit '||gaps||'. A missed question alone does not establish a misconception. ' else 'These checks are limited evidence, not proof of permanent mastery. ' end
 ||case when exists(select 1 from jsonb_array_elements(r) where value->>'method'='ungraded') then 'Written responses are saved and remain ungraded. ' else '' end
 ||'Would you like to explore the reasoning with a different example, or continue with your intended topic?';
 insert into toolbox_private.study_learning_events values(auth.uid(),a.session_id,gen_random_uuid(),'assistant',jsonb_build_object('text',summary,'strategy','assessment feedback'),p_id,clock_timestamp()) on conflict do nothing;
end$$;
create or replace function public.study_assessment_review(p_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform toolbox_private.require_study();
 update toolbox_private.study_assessments set state='reviewed' where user_id=auth.uid() and id=p_id and state='evaluated';
 if not found and not exists(select 1 from toolbox_private.study_assessments where user_id=auth.uid() and id=p_id and state='reviewed') then raise exception 'Submit this assessment before reviewing';end if;
end$$;
-- Function privileges are explicit; all entry points repeat require_study.
do $$declare f regprocedure;begin
 for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=any(array['study_context_read','study_context_settings','study_context_import','study_objectives','study_objective_save','study_session_begin','study_objective_read','study_message','study_reply_claim','study_assessment_create','study_assessment_answer','study_assessment_submit','study_assessment_review']) loop
 execute format('revoke all on function %s from public,anon',f);
 execute format('grant execute on function %s to authenticated',f);
 end loop;
end$$;
commit;
