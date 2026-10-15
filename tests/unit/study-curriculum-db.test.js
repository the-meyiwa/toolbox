import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { gradeQuestion } from '../../js/lib/study/learning.js';
const owner=randomUUID(),learner=randomUUID(),other=randomUUID(),fake=randomUUID();
async function as(db,id,sql,args=[]) {return db.transaction(async tx=>{await tx.exec(id?'set local role authenticated':'set local role anon');if(id)await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[id]);return (await tx.query(sql,args)).rows;});}
const question={id:'q-one',type:'mcq',prompt:'Which contract prevents a negative balance?',choices:['A constructor name','A non-negative balance invariant'],answer:1,feedback:'An invariant must hold after every public operation.',objectiveIds:['c-o1']};
const exact={id:'q-two',type:'exact',prompt:'2 + 3?',accepted:['5'],feedback:'Addition gives 5.',objectiveIds:['c-o1']};
const reasoning={id:'q-three',type:'reasoning',prompt:'Justify the trade-off.',feedback:'Compare the evidence with the rubric.',rubric:['State an assumption','Consider a counterexample'],objectiveIds:['c-o1']};
async function database() {
 const db=await PGlite.create();
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,created_at timestamptz default now(),last_sign_in_at timestamptz,raw_app_meta_data jsonb default '{}');
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;
 create table public.profiles(id uuid primary key,email text,username text,display_name text,avatar_url text,profile_picture text);`);
 for(const f of ['supporters.sql','admin.sql','workspace.sql','study-curriculum.sql'])await db.exec(await readFile(`supabase/${f}`,'utf8'));
 for(const [id,email,confirmed] of [[owner,'meyigbenee@icloud.com',true],[learner,'learner@example.test',true],[other,'other@example.test',true],[fake,'meyigbenee@gmail.com',false]])await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,$3)',[id,email,confirmed?new Date():null]);
 await db.exec(`insert into toolbox_private.study_versions(id,curriculum_id,version,metadata,status) values('v1','c','v1','{}','published');insert into toolbox_private.study_courses values('v1','c','C',200,1,'A test course','{}');`);
 await db.query("insert into toolbox_private.study_lessons values('v1','l','c','m','Test lesson',$1,'published')",[{id:'l',courseId:'c',sections:[{id:'concept',title:'Concept',body:'Private learning content'}],questions:[question,exact,reasoning]}]);
 return db;
}
test('Study RPCs fail closed for anonymous, ordinary, unverified-owner and revoked users; owner grant/revoke stays authoritative',async()=>{
 const db=await database();try{
  for(const id of [null,learner,other,fake])for(const [sql,args] of [['select study_access()',[]],['select study_catalog()',[]],['select study_start($1,$2)',['v1','c']],['select study_review($1,$2,null)',['v1','c']],['select study_lesson($1,$2)',['v1','l']],['select study_progress($1)',['v1']],['select study_position($1,$2,$3)',['v1','l','concept']],['select study_answer($1,$2,$3,$4,$5)',['v1','l','q-one','1',randomUUID()]]])await assert.rejects(as(db,id,sql,args),/permission denied|Study access/);
  assert.equal((await as(db,owner,'select study_access() as a'))[0].a.authorized,true);
  await as(db,owner,"select admin_grant_tool('study','learner@example.test')");
  assert.equal((await as(db,learner,'select study_access() as a'))[0].a.authorized,true);
  assert.equal((await as(db,learner,"select study_lesson('v1','l') as l"))[0].l.sections[0].body,'Private learning content');
  await as(db,owner,"select admin_revoke_tool('study',$1)",[learner]);
  await assert.rejects(as(db,learner,"select study_lesson('v1','l')"),/Study access/);
  assert.equal((await as(db,owner,'select study_access() as a'))[0].a.authorized,true);
  await assert.rejects(as(db,owner,'select * from toolbox_private.study_lessons'),/permission denied/);
 }finally{await db.close();}
});
test('answers are graded in the database, retries are idempotent, progress is isolated and old versions survive',async()=>{
 const db=await database();try{
  await as(db,owner,"select admin_grant_tool('study','learner@example.test')");
  const l=(await as(db,learner,"select study_lesson('v1','l') as l"))[0].l;
  assert.equal(l.questions[0].answer,undefined);assert.equal(l.questions[1].accepted,undefined);assert.equal(l.questions[2].rubric,undefined);
  const id=randomUUID();const submit=()=>as(db,learner,"select study_answer('v1','l','q-one','1',$1) as a",[id]);
  assert.deepEqual((await submit())[0].a,(await submit())[0].a);
  await assert.rejects(as(db,learner,"select study_answer('v1','l','q-one','0',$1)",[id]),/Attempt conflict/);
  await assert.rejects(as(db,owner,"select study_answer('v1','l','q-one','1',$1)",[id]),/Attempt conflict/);
  for(const [q,response]of [[question,0],[question,1],[exact,' 5 '],[exact,'6'],[reasoning,'Because consistency matters.']]){
   const value=(await as(db,learner,"select study_answer('v1','l',$1,$2::jsonb,$3) as a",[q.id,JSON.stringify(response),randomUUID()]))[0].a;
   assert.equal(value.correct,gradeQuestion(q,response).correct);
  }
  assert.equal((await as(db,learner,"select study_progress('v1') as p"))[0].p.attempts.length,3);
  assert.equal((await as(db,owner,"select study_progress('v1') as p"))[0].p.attempts.length,0);
  await as(db,learner,"select study_start('v1','c')");
  await as(db,learner,"select study_start('v1','c')");
  assert.equal((await as(db,learner,"select study_progress('v1') as p"))[0].p.courses.length,1);
  assert.equal((await as(db,owner,"select study_progress('v1') as p"))[0].p.courses.length,0);
  await as(db,learner,"select study_position('v1','l','concept')");
  assert.equal((await as(db,learner,"select study_progress('v1') as p"))[0].p.position.section_id,'concept');
  await assert.rejects(as(db,learner,"select study_position('v1','l','missing')"),/Position not found/);
  await db.exec("insert into toolbox_private.study_versions(id,curriculum_id,version,metadata,status) values('v2','c','v2','{}','published')");
  assert.equal((await as(db,learner,"select study_progress('v1') as p"))[0].p.attempts.length,3);
  assert.equal((await as(db,learner,"select study_progress('v2') as p"))[0].p.attempts.length,0);
  await db.exec(await readFile('supabase/study-curriculum.sql','utf8'));
  assert.equal((await db.query('select count(*)::int n from toolbox_private.study_attempts')).rows[0].n,6);
 }finally{await db.close();}
});
test('existing Study snapshots obey revocation without restricting other workspace namespaces',async()=>{
 const db=await database();try{
  const save=(who,namespace,id)=>as(db,who,'select save_workspace_item($1,$2,$3,$4,0,false)',[namespace,id,'Title',`/api/storage/objects/toolbox-work/${who}/${namespace}/${id}.json`]);
  await assert.rejects(save(learner,'study','s'),/Study access/);
  await save(learner,'tool','t');
  await as(db,owner,"select admin_grant_tool('study','learner@example.test')");await save(learner,'study','s');
  assert.equal((await as(db,learner,'select * from workspace_items')).length,2);
  await as(db,owner,"select admin_revoke_tool('study',$1)",[learner]);
  assert.equal((await as(db,learner,'select * from workspace_items')).length,1);
  await assert.rejects(save(learner,'study','another'),/Study access/);
 }finally{await db.close();}
});

test('the real curriculum imports twice without duplication and a changed release is rejected',async()=>{
 const {prepareImport}=await import('../../scripts/study-import.mjs');const result=await prepareImport('study-content/software-engineering/curriculum.json');
 const db=await database();try{
  await db.exec(result.sql);await db.exec(result.sql);
  assert.equal((await db.query('select count(*)::int n from toolbox_private.study_courses where version_id=$1',[result.summary.versionId])).rows[0].n,57);
  assert.equal((await db.query('select count(*)::int n from toolbox_private.study_lessons where version_id=$1',[result.summary.versionId])).rows[0].n,result.summary.lessons);
  const bundle=JSON.parse(await readFile('study-content/software-engineering/curriculum.json','utf8'));
  for(const course of bundle.courses)for(const module of course.modules)for(const ref of module.lessons){
    const lesson=JSON.parse(await readFile('study-content/software-engineering/'+ref.file,'utf8'));
    const visible=(await as(db,owner,'select study_lesson($1,$2) as l',[result.summary.versionId,lesson.id]))[0].l;
    assert.equal(visible.id,lesson.id);assert.equal(visible.questions.length,lesson.questions.length);
    for(const q of lesson.questions){
      const response=q.type==='mcq'?q.answer:q.type==='exact'?q.accepted[0]:'An explicit written attempt with stated assumptions.';
      const graded=(await as(db,owner,'select study_answer($1,$2,$3,$4::jsonb,$5) as a',[result.summary.versionId,lesson.id,q.id,JSON.stringify(response),randomUUID()]))[0].a;
      assert.equal(graded.correct,q.type==='reasoning'?null:true);
    }
  }
  const review=(await as(db,owner,'select study_review($1,$2,null) as r',[result.summary.versionId,'cos201']))[0].r;
  assert.equal(review.length,3);assert.ok(review.every(r=>r.question.answer===undefined&&r.question.accepted===undefined));
  const catalog=(await as(db,owner,'select study_catalog() as c'))[0].c;assert.equal(catalog.find(v=>v.id===result.summary.versionId).courses.length,57);
  await assert.rejects(db.exec(result.sql.replaceAll(result.summary.fingerprint,'0'.repeat(64))),/immutable/);await db.exec('rollback');
  await db.exec(await readFile('supabase/workspace.sql','utf8'));
  assert.equal((await as(db,owner,'select study_access() as a'))[0].a.authorized,true);
 }finally{await db.close();}
});
