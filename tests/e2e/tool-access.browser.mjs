import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {randomUUID as uuid} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import WebSocket from 'ws';
const base=process.env.MOBILE_BASE_URL||'http://127.0.0.1:3001',port=process.env.MOBILE_CDP_PORT||9237;
const db=await PGlite.create(),owner=uuid(),ada=uuid(),ben=uuid();
await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,created_at timestamptz default now(),last_sign_in_at timestamptz,raw_app_meta_data jsonb default '{}');create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;create table public.profiles(id uuid primary key,email text,username text,display_name text,avatar_url text,profile_picture text);`);
for(const file of ['supporters.sql','admin.sql','tool-access.sql'])await db.exec(await readFile(`supabase/${file}`,'utf8'));
for(const [id,email,name]of [[owner,'meyigbenee@icloud.com','owner'],[ada,'ada@example.test','ada'],[ben,'ben@example.test','ben']]){await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())',[id,email]);await db.query('insert into profiles(id,email,username) values($1,$2,$3)',[id,email,name]);}
await db.exec('create table toolbox_private.trusted_users(user_id uuid primary key references auth.users(id));');await db.query('insert into toolbox_private.trusted_users values($1)',[ben]);
const rpcNames=new Set(['tool_visibility','my_admin_access','admin_overview','admin_list_grants','admin_list_users','admin_list_tool_denials','admin_set_tool_visibility','admin_grant_tool','admin_revoke_tool','admin_list_trusted_users']);
const tableNames=new Set(['admin_list_grants','admin_list_users','admin_list_tool_denials','admin_grant_tool','admin_list_trusted_users']);
const api=createServer(async(req,res)=>{res.setHeader('Access-Control-Allow-Origin',base);res.setHeader('Access-Control-Allow-Headers','Content-Type,Authorization,apikey');if(req.method==='OPTIONS'){res.end();return;}
 try{let raw='';for await(const part of req)raw+=part;const params=JSON.parse(raw||'{}'),name=req.url.slice(1),keys=Object.keys(params);if(!rpcNames.has(name)||!keys.every(k=>/^p_[a-z_]+$/.test(k)))throw Error('Unavailable RPC');
 const who=req.headers.authorization==='Bearer owner-fixture'?owner:req.headers.authorization==='Bearer ada-fixture'?ada:null;
 const result=await db.transaction(async tx=>{await tx.exec(who?'set local role authenticated':'set local role anon');if(who)await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[who]);

 const rows=(await tx.query(`select ${tableNames.has(name)?'* from ':''}public.${name}(${keys.map((k,i)=>`${k} => $${i+1}`).join(',')})${tableNames.has(name)?'':' as data'}`,keys.map(k=>params[k]))).rows;return tableNames.has(name)?rows:rows[0]?.data??null;});
 res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));
 }catch(error){res.statusCode=400;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({message:error.message}));}});
await new Promise(r=>api.listen(0,'127.0.0.1',r));const apiBase=`http://127.0.0.1:${api.address().port}`;
// Trusted listing in production is its existing protected provider-policy RPC.
await db.exec(`create function public.admin_list_trusted_users() returns table(user_id uuid,email text,username text) language plpgsql security definer set search_path='' as $$begin perform toolbox_private.require_owner();return query select u.id,u.email,p.username from toolbox_private.trusted_users t join auth.users u on u.id=t.user_id join public.profiles p on p.id=u.id;end$$;revoke all on function public.admin_list_trusted_users() from public,anon;grant execute on function public.admin_list_trusted_users() to authenticated;`);
const target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json(),ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise(r=>ws.once('open',r));let serial=0;const pending=new Map(),errors=[];
ws.on('message',raw=>{const m=JSON.parse(raw);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);});
const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++serial;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
const wait=async expression=>{for(let n=0;n<100;n++){if(await evaluate(expression))return;await new Promise(r=>setTimeout(r,100));}throw Error('Timed out: '+expression+'\n'+await evaluate('document.body.innerText'));};
const actor=(id,email,token)=>`localStorage.setItem('toolbox_supabase_session',JSON.stringify({id:${JSON.stringify(id)},email:${JSON.stringify(email)},token:${JSON.stringify(token)}}))`;
try{
 await call('Page.enable');await call('Runtime.enable');await call('Page.navigate',{url:base+'/tests/e2e/fixtures/storage-harness.html'});await new Promise(r=>setTimeout(r,500));
 await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
 await evaluate(`(async()=>{${actor(owner,'meyigbenee@icloud.com','owner-fixture')};document.head.insertAdjacentHTML('beforeend','<link rel="stylesheet" href="/css/style.css">');document.body.innerHTML='<main id="fixture"></main>';document.body.style.margin='0';const original=fetch;window.fetch=(input,options)=>window.setupMissing&&String(input).endsWith('/tool_visibility')?Promise.resolve(Response.json({code:'PGRST202'},{status:404})):String(input).includes('/rest/v1/rpc/')?original(${JSON.stringify(apiBase)}+'/'+String(input).split('/').at(-1),options):original(input,options);window.access=await import('/js/lib/admin-access.js');await access.installAdminAccess();window.registry=await import('/js/registry/index.js');window.admin=(await import('/js/tools/toolbox-admin.js')).default;admin.render(document.querySelector('#fixture'));})()`);
 await wait('!!document.querySelector(".adm-stat")');await evaluate('admin.show("private",{first:true})');
 assert.equal(await evaluate('document.querySelectorAll("[data-admin-tool] option").length>100'),true,'all tools can be managed');
 assert.equal(await evaluate('!!document.querySelector("[data-admin-tool] option[value=toolbox-admin]")'),false);
 assert.equal(await evaluate('document.querySelector("[data-form=tool-visibility] select").value'),'private');
 assert.equal(await evaluate('document.querySelectorAll("#adm-tool-people option").length'),3,'verified accounts can be selected');
 const setVisibility=async value=>{await evaluate(`(()=>{const form=document.querySelector('[data-form=tool-visibility]');form.querySelector('select').value=${JSON.stringify(value)};form.requestSubmit();})()`);await wait(`document.querySelector('.adm-tool').dataset.public===${JSON.stringify(String(value==='public'))}&&!document.querySelector('[data-form=tool-visibility] button').disabled`);};
 await setVisibility('public');
 assert.equal((await db.query("select is_public from toolbox_private.tool_visibility where tool_id='study'")).rows[0].is_public,true);
 await evaluate('localStorage.removeItem("toolbox_supabase_session");access.refreshAdminAccess()');
 assert.equal(await evaluate('registry.canUseTool(registry.BY_ID.get("study"))'),true,'published Study is discoverable to guests');
 assert.equal(await evaluate('registry.canUseTool(registry.BY_ID.get("toolbox-admin"))'),false);
 await evaluate(`${actor(owner,'meyigbenee@icloud.com','owner-fixture')};access.refreshAdminAccess()`);
 await setVisibility('private');
 await evaluate(`document.querySelector('.adm-grant[data-tool=study] input').value='@ada';document.querySelector('.adm-grant[data-tool=study]').requestSubmit()`);
 await wait(`!!document.querySelector('.adm-chip[data-user="${ada}"]')`);
 await evaluate(`${actor(ada,'ada@example.test','ada-fixture')};access.refreshAdminAccess()`);assert.equal(await evaluate('registry.canUseTool(registry.BY_ID.get("study"))'),true);
 await evaluate(`${actor(owner,'meyigbenee@icloud.com','owner-fixture')};access.refreshAdminAccess()`);
 await evaluate(`document.querySelector('.adm-chip[data-user="${ada}"] button').click()`);await wait(`!document.querySelector('.adm-chip[data-user="${ada}"]')`);
 await evaluate(`${actor(ada,'ada@example.test','ada-fixture')};access.refreshAdminAccess()`);assert.equal(await evaluate('registry.canUseTool(registry.BY_ID.get("study"))'),false,'revocation reaches the shared gate');
 await evaluate(`${actor(owner,'meyigbenee@icloud.com','owner-fixture')};access.refreshAdminAccess()`);
 await evaluate(`document.querySelector('.adm-chip[data-user="${ben}"] button').click()`);await wait(`!document.querySelector('.adm-chip[data-user="${ben}"]')`);
 await evaluate('admin.show("private",{first:true})');assert.equal(await evaluate(`!!document.querySelector('.adm-chip[data-user="${ben}"]')`),false,'a trusted denial remains removed after reopening');
 await evaluate(`document.querySelector('[data-admin-tool]').value='calculator';document.querySelector('[data-admin-tool]').dispatchEvent(new Event('change',{bubbles:true}))`);
 assert.equal(await evaluate('document.querySelector("[data-form=tool-visibility] select").value'),'public');await setVisibility('private');
 for(const width of [320,390,1024]){await call('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<768});assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true,`access controls fit ${width}`);if(width===320){const shot=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile('/tmp/toolbox-tool-access-mobile.png',Buffer.from(shot.data,'base64'));}}
 await evaluate(`window.setupMissing=true;admin.show('private',{first:true})`);
 assert.equal(await evaluate('!!document.querySelector("[data-act=copy-access-setup]")'),true,'a missing migration has an actionable setup path');
 assert.match(await evaluate('document.querySelector(".adm-note").textContent'),/supabase\/tool-access.sql/);
 await evaluate(`Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.setupSQL=text;}}});document.querySelector('[data-act=copy-access-setup]').click()`);
 await wait('typeof window.setupSQL==="string"');assert.match(await evaluate('window.setupSQL'),/create or replace function public.admin_set_tool_visibility/);
 assert.match(await evaluate('document.querySelector(".adm-access-setup a").href'),/supabase.com\/dashboard\/project\/ssoruyruzbvgyondxlgj\/sql\/new/);
 assert.deepEqual(errors,[]);
 // The production shell must enforce overrides on direct links, and public Study
 // still uses the regular account flow rather than displaying a private-tool error.
 await call('Page.addScriptToEvaluateOnNewDocument',{source:`localStorage.removeItem('toolbox_supabase_session');const fixtureFetch=fetch;window.fetch=(input,options)=>String(input).endsWith('/tool_visibility')?Promise.resolve(Response.json({study:true,calculator:false})):fixtureFetch(input,options);`});
 await call('Page.navigate',{url:base+'/#calculator'});
 await wait('document.querySelector("#account-modal")?.style.display==="flex"');
 assert.equal(await evaluate('document.body.dataset.toolId==="calculator"'),false,'a private ordinary tool cannot be opened by direct URL');
 await evaluate('location.hash="study"');await wait('document.querySelector("#account-modal")?.style.display==="flex"&&location.hash!=="#study"');
 assert.equal(await evaluate('!!document.querySelector(".st-learning")'),false,'a public Study guest is prompted to sign in before private learning loads');
 assert.deepEqual(errors,[]);console.log('PASS: real owner-only tool visibility, all-tool selection, verified people, grants/revocation, trusted denial persistence, guest policy, owner isolation and mobile layouts');
}catch(error){console.error(error);throw error;}finally{await evaluate('admin?.destroy()').catch(()=>{});ws.close();await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(()=>{});api.closeAllConnections();await new Promise(r=>api.close(r));await db.close();}
