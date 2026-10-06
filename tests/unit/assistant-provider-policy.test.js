import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {CONCEPTS,conceptExample,musicExampleRequest} from '../../js/lib/music/concepts.js';
import {routeTurn} from '../../js/lib/assistant/lanes.js';
import {isComplexTask} from '../../server-assistant-policy.js';

test('reported music requests render locally with real timing and dynamics',()=>{
  for(const name of ['counterpoint','D major','E minor','F major','accelerando','ostinato','crescendo','major','minor','major third','perfect fifth',...Object.keys(CONCEPTS)]){
    const answer=musicExampleRequest(`gimme an example of ${name}`);
    assert.ok(answer?.events.length,name);
    const route=routeTurn({text:`show me an example of ${name}`});
    assert.equal(route.lane,'instant');assert.ok(route.answer.example);
  }
  assert.deepEqual(conceptExample('D major').events.map(e=>e.note),['D4','E4','F♯4','G4','A4','B4','C♯5','D5']);
  assert.deepEqual(conceptExample('E minor').events.map(e=>e.note),['E4','F♯4','G4','A4','B4','C5','D5','E5']);
  const crescendo=conceptExample('crescendo').events;
  assert.ok(crescendo.at(-1).velocity>crescendo[0].velocity);
  const fast=conceptExample('accelerando').events;
  assert.ok(fast.at(-1).beat-fast.at(-2).beat<fast[1].beat);
  assert.equal(musicExampleRequest('give me an example of a SQL query'),null);
  assert.equal(musicExampleRequest('give me an example of crescendo and delete my files'),null);
});
test('server assesses complexity from the task, not a user-selected mode',()=>{
  assert.equal(isComplexTask({mode:'reasoning',messages:[{role:'user',content:'hello'}]}),false);
  assert.equal(isComplexTask({messages:[{role:'user',content:'Debug this multi-step pipeline and implement a fix'}]}),true);
});
test('database protects trusted management, daily provider limits and shared monthly spending',async()=>{
  const db=await PGlite.create();
  try{
    await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,created_at timestamptz default now(),last_sign_in_at timestamptz,raw_app_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create table public.profiles(id uuid primary key,email text,username text,display_name text,avatar_url text,profile_picture text);
    grant usage on schema auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;`);
    for(const name of ['supporters.sql','admin.sql','assistant-quotas.sql','assistant-provider-policy.sql'])await db.exec(await readFile(new URL('../../supabase/'+name,import.meta.url),'utf8'));
    const owner='00000000-0000-4000-8000-000000000001',regular='00000000-0000-4000-8000-000000000002';
    await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now()),($3,$4,now())',[owner,'meyigbenee@gmail.com',regular,'ada@lovelace.dev']);
    const as=async(id,sql,args=[])=>db.transaction(async tx=>{await tx.exec('set local role authenticated');await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[id]);return (await tx.query(sql,args)).rows;});
    await assert.rejects(as(regular,'select public.admin_set_trusted_user($1,true)',[regular]),/Only the Toolbox owner/);
    await assert.rejects(as(regular,'select public.assistant_reserve_provider($1,$2)',[regular,'openai']),/permission denied/);
    const reserve=async(id,provider)=>db.transaction(async tx=>{await tx.exec('set local role service_role');return (await tx.query('select public.assistant_reserve_provider($1,$2) allowed',[id,provider])).rows[0].allowed;});
    for(let i=0;i<5;i++)assert.equal(await reserve(regular,'openai'),true);
    assert.equal(await reserve(regular,'openai'),false);
    assert.equal(await reserve(regular,'groq'),true);
    for(let i=0;i<5;i++)assert.equal((await as(regular,"select public.assistant_reserve_provider('gemini') allowed"))[0].allowed,true);
    assert.equal((await as(regular,"select public.assistant_reserve_provider('gemini') allowed"))[0].allowed,false);
    await as(owner,'select public.admin_set_trusted_user($1,true)',[regular]);
    assert.equal(await reserve(regular,'openai'),true);
    const [{my_admin_access:access}]=await as(regular,'select public.my_admin_access()');
    assert.equal(access.trusted,true);assert.equal(access.owner,false);
    await assert.rejects(as(regular,'select public.admin_overview()'),/Only the Toolbox owner/);
    await assert.rejects(as(regular,"select public.admin_set_assistant_model('gpt-4.1-nano')"),/Only the Toolbox owner/);
    await as(owner,"select public.admin_set_assistant_model('gpt-4.1-nano')");
    const [{my_assistant_access:settings}]=await as(regular,'select public.my_assistant_access()');assert.equal(settings.model,'gpt-4.1-nano');
    const [{toolbox_assistant_quota:q}]=await as(regular,"select public.toolbox_assistant_quota('summary')");assert.equal(q.isUnlimited,true);
    await as(owner,'select public.admin_set_trusted_user($1,false)',[regular]);
    assert.equal(await reserve(regular,'openai'),false);
    await db.exec('update toolbox_private.assistant_monthly_budget set calls=199');
    assert.equal(await reserve(owner,'openai'),true);assert.equal(await reserve(owner,'openai'),false);
    assert.equal(await reserve(owner,'groq'),true);
  }finally{await db.close();}
});
