import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {randomUUID as uuid} from 'node:crypto';
const sql=name=>readFile(`supabase/${name}`,'utf8');
async function database(){
 const db=await PGlite.create();
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,created_at timestamptz default now(),last_sign_in_at timestamptz,raw_app_meta_data jsonb default '{}');
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;
 create table public.profiles(id uuid primary key,email text,username text,display_name text,avatar_url text,profile_picture text);`);
 for(const f of ['supporters.sql','admin.sql','workspace.sql','study-curriculum.sql','study-learning.sql','tool-access.sql'])await db.exec(await sql(f));
 return db;
}
async function as(db,who,query,args=[]){return db.transaction(async tx=>{await tx.exec(who?'set local role authenticated':'set local role anon');if(who)await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[who]);return (await tx.query(query,args)).rows;});}
async function add(db,email,verified=true){const id=uuid();await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,$3)',[id,email,verified?new Date():null]);await db.query('insert into profiles(id,email,username) values($1,$2,$3)',[id,email,email.split('@')[0]]);return id;}
test('owner publishing, private grants, revocation and Study isolation are authoritative',async()=>{
 const db=await database();try{
 const owner=await add(db,'meyigbenee@icloud.com'),ada=await add(db,'ada@example.test'),other=await add(db,'other@example.test'),pending=await add(db,'pending@example.test',false);
 assert.deepEqual((await as(db,null,'select tool_visibility() as policy'))[0].policy,{});
 await assert.rejects(as(db,ada,"select admin_set_tool_visibility('study',true)"),/Only the Toolbox owner/);
 await assert.rejects(as(db,null,"select admin_set_tool_visibility('study',true)"),/permission denied/);
 for(const tool of ['toolbox-admin','../study',''])await assert.rejects(as(db,owner,'select admin_set_tool_visibility($1,true)',[tool]),/Choose a tool/);
 await assert.rejects(as(db,owner,"select admin_set_tool_visibility('study',null)"),/Choose a tool/);
 await assert.rejects(as(db,ada,'select study_context_read()'),/Study access/);
 await as(db,owner,"select admin_set_tool_visibility('study',true)");
 assert.deepEqual((await as(db,null,'select tool_visibility() as policy'))[0].policy,{study:true});
 assert.equal((await as(db,ada,'select study_access() as access'))[0].access.authorized,true);
 await assert.rejects(as(db,pending,'select study_access()'),/Study access/);
 await assert.rejects(as(db,null,'select study_access()'),/permission denied/);
 const objective=uuid();await as(db,ada,'select study_objective_save($1,$2)',[objective,'My private lesson']);
 await assert.rejects(as(db,other,'select study_objective_read($1)',[objective]),/unavailable|not found/i);
 await as(db,owner,"select admin_grant_tool('study','@ada')");
 await as(db,owner,"select admin_set_tool_visibility('study',false)");
 assert.equal((await as(db,ada,'select study_access() as access'))[0].access.authorized,true);
 await assert.rejects(as(db,other,'select study_access()'),/Study access/);
 await as(db,owner,'select admin_revoke_tool($1,$2)',['study',ada]);
 await assert.rejects(as(db,ada,'select study_context_read()'),/Study access/);
 await as(db,owner,"select admin_grant_tool('study','ada@example.test')");
 assert.equal((await as(db,ada,'select study_access() as access'))[0].access.authorized,true);
 assert.equal((await as(db,ada,'select study_objective_read($1) as lesson',[objective]))[0].lesson.objective.title,'My private lesson','access changes preserve saved work');
 for(const table of ['tool_visibility','tool_access_denials'])await assert.rejects(as(db,ada,`select * from toolbox_private.${table}`),/permission denied/);
 await assert.rejects(as(db,ada,'select admin_list_tool_denials()'),/Only the Toolbox owner/);
 await as(db,owner,"select admin_set_tool_visibility('calculator',false)");
 assert.equal((await as(db,null,'select tool_visibility() as policy'))[0].policy.calculator,false,'an originally public tool may be made private');
 }finally{await db.close();}
});
test('trusted overrides, current-user snapshots and migration reruns preserve the policy',async()=>{
 const db=await database();try{
 const owner=await add(db,'meyigbenee@icloud.com'),ada=await add(db,'ada@example.test'),other=await add(db,'other@example.test');
 await db.exec('create table toolbox_private.trusted_users(user_id uuid primary key references auth.users(id));');
 await db.query('insert into toolbox_private.trusted_users values($1)',[ada]);
 assert.equal((await as(db,ada,'select study_access() as access'))[0].access.authorized,true);
 await as(db,owner,'select admin_revoke_tool($1,$2)',['study',ada]);
 await assert.rejects(as(db,ada,'select study_access()'),/Study access/);
 assert.deepEqual((await as(db,ada,'select my_admin_access() as access'))[0].access.deniedTools,['study']);
 assert.deepEqual((await as(db,other,'select my_admin_access() as access'))[0].access.deniedTools,[],'personal exceptions never leak across accounts');
 await assert.rejects(as(db,owner,'select admin_revoke_tool($1,$2)',['study',owner]),/Owner access/);
 await assert.rejects(as(db,owner,'select admin_revoke_tool($1,$2)',['toolbox-admin',ada]),/cannot be shared/);
 await as(db,owner,"select admin_set_tool_visibility('study',true)");
 assert.equal((await as(db,ada,'select study_access() as access'))[0].access.authorized,true,'public is available even when a private grant was removed');
 await as(db,owner,"select admin_set_tool_visibility('study',false)");
 for(const f of ['tool-access.sql','admin.sql','assistant-quotas.sql','assistant-provider-policy.sql','study-curriculum.sql','tool-access.sql'])await db.exec(await sql(f));
 await assert.rejects(as(db,ada,'select study_access()'),/Study access/);
 assert.deepEqual((await as(db,ada,'select my_admin_access() as access'))[0].access.deniedTools,['study']);
 await as(db,owner,"select admin_grant_tool('study','ada@example.test')");
 assert.deepEqual((await as(db,ada,'select my_admin_access() as access'))[0].access.deniedTools,[]);
 assert.equal((await as(db,ada,'select study_access() as access'))[0].access.authorized,true);
 }finally{await db.close();}
});
