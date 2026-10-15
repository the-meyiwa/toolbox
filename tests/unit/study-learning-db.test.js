import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {randomUUID as uuid} from 'node:crypto';
const owner=uuid(),user=uuid(),other=uuid();
async function database(){const db=await PGlite.create();await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,created_at timestamptz default now(),last_sign_in_at timestamptz,raw_app_meta_data jsonb default '{}');create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;create table public.profiles(id uuid primary key,email text,username text,display_name text,avatar_url text,profile_picture text);`);
for(const f of ['supporters.sql','admin.sql','workspace.sql','study-curriculum.sql','study-learning.sql'])await db.exec(await readFile(`supabase/${f}`,'utf8'));
for(const [id,email]of [[owner,'meyigbenee@icloud.com'],[user,'learner@example.test'],[other,'other@example.test']])await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())',[id,email]);return db;}
async function as(db,who,sql,args=[]){return db.transaction(async t=>{await t.exec(who?'set local role authenticated':'set local role anon');if(who)await t.query("select set_config('request.jwt.claim.sub',$1,true)",[who]);return (await t.query(sql,args)).rows;});}
const create=(db,who,id=uuid(),legacy=null)=>as(db,who,'select study_objective_save($1,$2,$3,$4,$5) as id',[id,'Database normalization','Explain functional dependencies','active',legacy]);
const read=(db,who,id)=>as(db,who,'select study_objective_read($1) as d',[id]).then(r=>r[0].d);
const entry=()=>({id:uuid(),objective_id:null,category:'knowledge',statement:'Reported difficulty with functional dependencies in 2024.',source_app:'Example AI',observed_at:'2024',evidence:'explicit',uncertainty:'Historical, present ability unknown',sensitive:false,sensitive_authorized:false});
const questions=[{id:'q1',type:'mcq',q:'Which is a functional dependency?',topic:'Dependencies',choices:['X determines Y','A table name'],answer:0,explanation:'A dependency constrains tuples with the same determinant.'},{id:'q2',type:'written',q:'Explain a counterexample.',topic:'Dependencies',rubric:['State determinant','Give two tuples']}];
test('all learning/context endpoints deny anonymous, ungranted and revoked accounts',async()=>{const db=await database();try{
 for(const who of [null,user,other]){
 for(const [sql,args]of [['select study_objectives()',[]],['select study_context_read()',[]],['select study_context_import($1)',[JSON.stringify([entry()])]],['select study_objective_read($1)',[uuid()]],['select study_session_begin($1,$2)',[uuid(),uuid()]],['select study_message($1,$2,$3,$4)',[uuid(),uuid(),'user','{"text":"Hello"}']],['select study_assessment_submit($1)',[uuid()]]])await assert.rejects(as(db,who,sql,args),/permission denied|Study access/);
 }
 await as(db,owner,"select admin_grant_tool('study','learner@example.test')");await create(db,user);
 await as(db,owner,'select admin_revoke_tool($1,$2)',['study',user]);await assert.rejects(as(db,user,'select study_objectives()'),/Study access/);
 assert.deepEqual((await as(db,owner,'select study_context_read() as c'))[0].c.entries,[]);
 for(const table of ['study_objectives','study_tutor_sessions','study_learning_events','study_reply_claims','study_assessments','study_imported_context','study_context_settings'])await assert.rejects(as(db,owner,`select * from toolbox_private.${table}`),/permission denied/);
}finally{await db.close();}});
test('objective migration, session initialization, messages and assessment evaluation are durable and idempotent',async()=>{const db=await database();try{
 const oid=(await create(db,owner,uuid(),'legacy-session'))[0].id;assert.equal((await create(db,owner,uuid(),'legacy-session'))[0].id,oid);
 const sid=uuid();await as(db,owner,'select study_session_begin($1,$2)',[oid,sid]);await as(db,owner,'select study_session_begin($1,$2)',[oid,sid]);
 assert.equal((await read(db,owner,oid)).events.length,1);
 const mid=uuid();for(let i=0;i<2;i++)await as(db,owner,'select study_message($1,$2,$3,$4)',[sid,mid,'user',JSON.stringify({text:'I know keys but not dependencies.'})]);
 const claim=uuid();assert.equal((await as(db,owner,'select study_reply_claim($1,$2) as claimed',[mid,claim]))[0].claimed,true);assert.equal((await as(db,owner,'select study_reply_claim($1,$2) as claimed',[mid,uuid()]))[0].claimed,false);await as(db,owner,'select study_reply_claim($1,$2,true)',[mid,claim]);assert.equal((await as(db,owner,'select study_reply_claim($1,$2) as claimed',[mid,uuid()]))[0].claimed,true);
 await db.query("update toolbox_private.study_reply_claims set lease_until=now()-interval '1 second' where user_id=$1 and message_id=$2",[owner,mid]);assert.equal((await as(db,owner,'select study_reply_claim($1,$2) as claimed',[mid,uuid()]))[0].claimed,true,'expired crash leases are recoverable');
 const reply=uuid();for(let i=0;i<2;i++)await as(db,owner,'select study_message($1,$2,$3,$4,$5)',[sid,reply,'assistant',JSON.stringify({text:'What does a key determine?',strategy:'diagnostic'}),mid]);
 assert.equal((await read(db,owner,oid)).events.length,3);
 const aid=uuid();for(let i=0;i<2;i++)await as(db,owner,'select study_assessment_create($1,$2,$3,$4)',[sid,aid,'Check',JSON.stringify(questions)]);
 await assert.rejects(as(db,owner,'select study_session_begin($1,$2)',[oid,uuid()]),/Finish the active assessment/);
 let d=await read(db,owner,oid);assert.equal(d.events.filter(e=>e.kind==='assessment').length,1);assert.equal(d.assessments[0].questions[0].answer,undefined);assert.equal(d.assessments[0].questions[1].rubric,undefined);
 await as(db,owner,'select study_assessment_answer($1,$2,$3)',[aid,'q1','1']);await as(db,owner,'select study_assessment_answer($1,$2,$3)',[aid,'q1','0']);await as(db,owner,'select study_assessment_answer($1,$2,$3)',[aid,'q2','"Two rows with same X but different Y disprove X -> Y."']);
 d=await read(db,owner,oid);assert.equal(d.assessments[0].state,'in_progress');assert.equal(d.assessments[0].results.length,0);assert.equal(d.assessments[0].answers.q1,0);
 await as(db,owner,'select study_assessment_submit($1)',[aid]);const before=(await read(db,owner,oid)).assessments[0];await as(db,owner,'select study_assessment_submit($1)',[aid]);assert.deepEqual((await read(db,owner,oid)).assessments[0],before);
 assert.equal(before.results[0].correct,true);assert.equal(before.results[1].correct,null);assert.equal(before.results[1].method,'ungraded');
 await assert.rejects(as(db,owner,'select study_assessment_answer($1,$2,$3)',[aid,'q1','1']),/not accepting/);
 await as(db,owner,'select study_assessment_review($1)',[aid]);assert.equal((await read(db,owner,oid)).assessments[0].state,'reviewed');
 await as(db,owner,'select study_session_begin($1,$2)',[oid,uuid()]);assert.equal((await read(db,owner,oid)).sessions.length,2);
 await db.exec(await readFile('supabase/study-learning.sql','utf8'));assert.equal((await read(db,owner,oid)).assessments[0].state,'reviewed');
}finally{await db.close();}});
test('import scope, atomic replacement, consent and account isolation survive reads and deletion',async()=>{const db=await database();try{
 await as(db,owner,"select admin_grant_tool('study','learner@example.test')");const oid=(await create(db,owner))[0].id;
 const e={...entry(),objective_id:oid};await as(db,owner,'select study_context_import($1)',[JSON.stringify([e])]);await as(db,owner,'select study_context_import($1)',[JSON.stringify([e])]);
 let c=(await as(db,owner,'select study_context_read() as c'))[0].c;assert.equal(c.entries.length,1);assert.equal(c.entries[0].evidence,'explicit');assert.equal(c.entries[0].sensitive_authorized,false);
 assert.equal((await as(db,user,'select study_context_read() as c'))[0].c.entries.length,0);
 await assert.rejects(as(db,user,'select study_objective_read($1)',[oid]),/Objective unavailable/);
 await assert.rejects(as(db,user,'select study_context_import($1)',[JSON.stringify([{...entry(),objective_id:oid}])]),/Objective unavailable/);
 await assert.rejects(as(db,owner,'select study_context_import($1,$2)',[JSON.stringify([{...entry(),evidence:'certain'}]),[e.id]]),/Invalid reviewed entry/);
 assert.equal((await as(db,owner,'select study_context_read() as c'))[0].c.entries.length,1);
 await as(db,user,'select study_context_import($1,$2)',['[]',[e.id]]);assert.equal((await as(db,owner,'select study_context_read() as c'))[0].c.entries.length,1);
 await as(db,owner,'select study_context_import($1,$2)',['[]',[e.id]]);assert.equal((await as(db,owner,'select study_context_read() as c'))[0].c.entries.length,0);
 await assert.rejects(as(db,owner,'select study_context_settings($1)',['{"mind":true}']),/Invalid context/);
 const settings={mind:true,memories:false,notebookIds:['n1'],calendarIds:[],imports:false,dismissed:true};await as(db,owner,'select study_context_settings($1)',[JSON.stringify(settings)]);assert.deepEqual((await as(db,owner,'select study_context_read() as c'))[0].c.settings,settings);
}finally{await db.close();}});
