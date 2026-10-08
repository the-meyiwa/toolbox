import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {PGlite} from '@electric-sql/pglite';
import {validSubscription,createPushService} from '../../server-push.js';
const subscription={endpoint:'https://web.push.apple.com/opaque',keys:{p256dh:'A'.repeat(87),auth:'B'.repeat(22)}};

test('Push subscriptions allow real providers and reject SSRF endpoints',()=>{
  assert.deepEqual(validSubscription(subscription),subscription);
  for(const endpoint of ['http://web.push.apple.com/x','https://web.push.apple.com:444/x','https://localhost/x','https://127.0.0.1/x','https://web.push.apple.com.evil.test/x','https://user:pass@web.push.apple.com/x'])assert.equal(validSubscription({...subscription,endpoint}),null);
  assert.equal(validSubscription({...subscription,keys:{}}),null);
});

test('Push dispatcher retries transient errors and removes expired devices',async()=>{
  const writes=[],sent=[];
  const jobs=[{id:'one',subscription_id:'expired',user_id:'owner',attempts:1,subscription,payload:{userId:'forged'}},{id:'two',subscription_id:'retry',user_id:'owner',attempts:2,subscription,payload:{}},{id:'three',subscription_id:'valid',user_id:'owner',attempts:1,subscription,payload:{}}];
  const service=createPushService({env:{SUPABASE_URL:'https://db.example.test',SUPABASE_SERVICE_ROLE_KEY:'offline',VAPID_PUBLIC_KEY:'offline',VAPID_PRIVATE_KEY:'offline',VAPID_SUBJECT:'https://example.test'},now:()=>100000,fetcher:async(url,options)=>{
    if(url.endsWith('/rpc/claim_toolbox_push_jobs'))return Response.json(jobs);
    writes.push({url,method:options.method,body:options.body?JSON.parse(options.body):null});return Response.json([]);
  },send:async(_sub,payload)=>{sent.push(JSON.parse(payload));if(sent.length===1)throw {statusCode:410};if(sent.length===2)throw {statusCode:503};}});
  await service.drain();
  assert.equal(sent[0].userId,'owner');
  assert.ok(writes.some(w=>w.method==='DELETE'&&w.url.includes('expired')));
  assert.ok(writes.some(w=>w.body?.not_before===new Date(160000).toISOString()));
  assert.ok(writes.some(w=>w.body?.sent_at===new Date(100000).toISOString()));
});

test('Durable queue is private, skips senders, leases jobs and rejects transferred devices',async()=>{
  const db=await PGlite.create();
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);
      create table toolbox_conversation_members(conversation_id uuid,user_id uuid);
      create table toolbox_messages(id uuid primary key,conversation_id uuid,sender_id uuid);`);
    await db.exec(await readFile(new URL('../../supabase/web-push.sql',import.meta.url),'utf8'));
    // Rerunning the migration must preserve subscriptions and not duplicate triggers.
    await db.exec(await readFile(new URL('../../supabase/web-push.sql',import.meta.url),'utf8'));
    const sender='00000000-0000-4000-8000-000000000001',recipient='00000000-0000-4000-8000-000000000002',conversation='00000000-0000-4000-8000-000000000003';
    await db.query('insert into auth.users values($1),($2)',[sender,recipient]);
    await db.query('insert into toolbox_conversation_members values($1,$2),($1,$3)',[conversation,sender,recipient]);
    await db.query('insert into toolbox_push_subscriptions(user_id,endpoint,subscription) values($1,$2,$3),($4,$5,$3)',[recipient,'https://web.push.apple.com/recipient',subscription,sender,'https://web.push.apple.com/sender']);
    await db.query('insert into toolbox_messages values($1,$2,$3)',['00000000-0000-4000-8000-000000000004',conversation,sender]);
    assert.equal((await db.query('select * from toolbox_push_jobs')).rows.length,1);
    await assert.rejects(db.transaction(async tx=>{await tx.exec('set local role authenticated');await tx.exec('select * from toolbox_push_subscriptions');}),/permission denied/);
    await assert.rejects(db.transaction(async tx=>{await tx.exec('set local role authenticated');await tx.exec('select * from claim_toolbox_push_jobs()');}),/permission denied/);
    const first=(await db.query('select * from claim_toolbox_push_jobs()')).rows;
    assert.equal(first.length,1);assert.equal(first[0].user_id,recipient);assert.equal(first[0].attempts,1);
    assert.equal((await db.query('select * from claim_toolbox_push_jobs()')).rows.length,0);
    await db.exec("update toolbox_push_jobs set claimed_until=null");
    await db.query('update toolbox_push_subscriptions set user_id=$1 where user_id=$2',[sender,recipient]);
    assert.equal((await db.query('select * from claim_toolbox_push_jobs()')).rows.length,0);
  } finally {await db.close();}
});

test('Service-worker push works with no open page and hides alerts for another account',async()=>{
  const handlers={},alerts=[];let owner={userId:'owner'};
  const context={self:{location:{origin:'https://toolbox.example.test'},addEventListener:(name,fn)=>handlers[name]=fn,registration:{showNotification:async(title,options)=>alerts.push({title,...options})}},caches:{open:async()=>({match:async()=>({json:async()=>owner})})},URL,Map,setTimeout,Response};
  vm.runInNewContext(await readFile(new URL('../../public/pg-sw.js',import.meta.url),'utf8'),context);
  const payload={userId:'owner',title:'Message',body:'Generic alert',link:'#messaging',id:'job'};
  let completed;handlers.push({data:{json:()=>payload},waitUntil:p=>completed=p});await completed;
  assert.equal(alerts[0].title,'Message');assert.equal(alerts[0].data.link,'#messaging');
  owner={userId:'different'};handlers.push({data:{json:()=>payload},waitUntil:p=>completed=p});await completed;
  assert.equal(alerts[1].title,'Toolbox');assert.equal(alerts[1].data.link,'#home');
  assert.ok(handlers.fetch && handlers.message,'playground input bridge stays installed');
});
