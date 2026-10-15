import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { usageUnits,reserveUnits,createCreditSession,meteredResponse } from '../../server-assistant-credits.js';
test('Credit pricing weights input/output/caching and the selected model without adding reasoning twice',()=>{
  assert.equal(usageUnits('openai','gpt-6-luna',{prompt_tokens:1000,completion_tokens:1000}),600000);
  assert.equal(usageUnits('openai','gpt-6.1-sol',{prompt_tokens:1000,completion_tokens:1000}),12000000);
  assert.equal(usageUnits('openai','gpt-6-luna',{prompt_tokens:1000,prompt_tokens_details:{cached_tokens:500},completion_tokens:1000,completion_tokens_details:{reasoning_tokens:800}}),555000);
  assert.equal(usageUnits('openai','gpt-6-luna',null),null);
  assert.equal(usageUnits('openai','gpt-6-luna',{prompt_tokens:-1,completion_tokens:2}),null);
  assert.ok(reserveUnits('openai','gpt-6-luna',{messages:[{role:'user',content:'Hello'}],max_completion_tokens:1000})>500000);
});
test('Credits: shared, atomic reservations and server-only exactly-once settlement',async t=>{
  const db=await PGlite.create();t.after(()=>db.close());
  await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create schema toolbox_private;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
    create function toolbox_private.is_admin_owner() returns boolean language sql security definer as $$select exists(select 1 from auth.users where id=auth.uid() and email='meyigbenee@gmail.com' and email_confirmed_at is not null)$$;`);
  const migration=await readFile(new URL('../../supabase/assistant-credits.sql',import.meta.url),'utf8');await db.exec(migration);await db.exec(migration);
  const user=randomUUID(),owner=randomUUID();await db.query("insert into auth.users values($1,'reader@gmail.com',now()),($2,'meyigbenee@gmail.com',now())",[user,owner]);
  const rpc=(name,args,role='service_role',actor=user)=>db.transaction(async tx=>{await tx.exec('set local role '+role);await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[actor]);return(await tx.query(`select public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) as value`,args)).rows[0].value;});
  const reserve=(id,amount,actor=user,provider='openai')=>rpc('assistant_credit_reserve',[id,actor,provider,'gpt-6-luna',amount,provider==='openai'?amount:0]);
  await t.test('clients cannot mint, settle, or inspect another account’s ledger',async()=>{
    await assert.rejects(rpc('assistant_credit_reserve',[randomUUID(),user,'openai','gpt-6-luna',1,1],'authenticated'));
    await assert.rejects(rpc('assistant_credit_settle',[randomUUID(),0,false],'authenticated'));
    assert.equal((await rpc('assistant_credit_summary',[],'authenticated')).creditsLimit,60000);
    assert.equal((await rpc('assistant_credit_summary',[],'authenticated',owner)).isUnlimited,true);
  });
  await t.test('concurrent attempts cannot overspend a user; duplicate retries reserve only once',async()=>{
    const ids=[randomUUID(),randomUUID(),randomUUID()];const values=await Promise.all(ids.map(id=>reserve(id,50000000)));
    assert.equal(values.filter(v=>v.allowed).length,2);assert.equal(values[2].code,'credits_exhausted');
    assert.equal((await reserve(ids[0],50000000)).allowed,true);
    assert.equal((await rpc('assistant_credit_summary',[],'authenticated')).creditsReserved,50000);
    await rpc('assistant_credit_settle',[ids[0],600000,false]);await rpc('assistant_credit_settle',[ids[0],600000,false]);
    const summary=await rpc('assistant_credit_summary',[],'authenticated');assert.equal(summary.creditsUsed,300);assert.equal(summary.creditsReserved,25000);
    await rpc('assistant_credit_settle',[ids[1],0,false]);
  });
  await t.test('the global guard applies to owners too, while a free provider remains available',async()=>{
    await db.exec("update toolbox_private.assistant_credit_budgets set spent=9499999900,held=0");
    const blocked=await reserve(randomUUID(),200,owner);assert.equal(blocked.code,'platform_budget_exhausted');
    assert.equal((await reserve(randomUUID(),200,user,'gemini')).allowed,true);
  });
  await t.test('a streamed usage report replaces the hold once; a disconnected attempt retains a conservative charge',async()=>{
    const env={SUPABASE_URL:'https://credits.test',SUPABASE_SERVICE_ROLE_KEY:'server-only'};
    const calls=[];const session=createCreditSession({id:user},{},{env,fetcher:async(url,options)=>{const body=JSON.parse(options.body);calls.push(body);return Response.json(url.endsWith('_reserve')?{allowed:true,id:body.p_id}:true);}});
    const receipt=await session.reserve('openai','gpt-6-luna',{messages:[{role:'user',content:'hello'}],max_completion_tokens:1000});
    const text='data: {"choices":[{"delta":{"content":"Answer"}}]}\n\ndata: {"usage":{"prompt_tokens":100,"completion_tokens":40}}\n\ndata: [DONE]\n\n';
    const bytes=new TextEncoder().encode(text),res=meteredResponse(new Response(new ReadableStream({start(c){c.enqueue(bytes.slice(0,83));c.enqueue(bytes.slice(83));c.close();}})),receipt);
    assert.equal(await res.text(),text);assert.equal(calls.at(-1).p_units,30000);assert.equal(calls.at(-1).p_estimated,false);
    await receipt.settle(null);assert.equal(calls.filter(c=>'p_estimated' in c).length,1);
    const second=await session.reserve('openai','gpt-6-luna',{messages:[],max_completion_tokens:100});const response=meteredResponse(new Response(new ReadableStream({start(c){c.enqueue(new TextEncoder().encode('data: {"choices":[]}\n\n'));}})),second);await response.body.cancel();assert.equal(calls.at(-1).p_estimated,true);assert.ok(calls.at(-1).p_units>0);
  });
});
