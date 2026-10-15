import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {randomUUID as uuid} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import WebSocket from 'ws';
const base=process.env.MOBILE_BASE_URL||'http://127.0.0.1:3001',port=process.env.MOBILE_CDP_PORT||9237;
const user=uuid();const db=await PGlite.create();
await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,created_at timestamptz default now(),last_sign_in_at timestamptz,raw_app_meta_data jsonb default '{}');create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;create table public.profiles(id uuid primary key,email text,username text,display_name text,avatar_url text,profile_picture text);`);
for(const f of ['supporters.sql','admin.sql','workspace.sql','study-curriculum.sql','study-learning.sql'])await db.exec(await readFile(`supabase/${f}`,'utf8'));
await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())',[user,'meyigbenee@icloud.com']);
const api=createServer(async(req,res)=>{res.setHeader('Access-Control-Allow-Origin',base);res.setHeader('Access-Control-Allow-Headers','Content-Type,Authorization,apikey');if(req.method==='OPTIONS'){res.end();return;}
 try{let raw='';for await(const c of req)raw+=c;const p=JSON.parse(raw||'{}'),name=req.url.slice(1);if(!/^study_[a-z_]+$/.test(name))throw Error('Unavailable');
 const keys=Object.keys(p);if(!keys.every(k=>/^p_[a-z_]+$/.test(k)))throw Error('Invalid arguments');
 const rows=await db.transaction(async t=>{await t.exec('set local role authenticated');await t.query("select set_config('request.jwt.claim.sub',$1,true)",[user]);return(await t.query(`select public.${name}(${keys.map((k,i)=>`${k} => $${i+1}`).join(',')}) as data`,keys.map(k=>Array.isArray(p[k])&&k!=='p_replace'||p[k]&&typeof p[k]==='object'&&!Array.isArray(p[k])?JSON.stringify(p[k]):p[k]))).rows;});
 res.setHeader('Content-Type','application/json');res.end(JSON.stringify(rows[0].data??null));
 }catch(e){res.statusCode=400;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({message:e.message}));}
});await new Promise(r=>api.listen(0,'127.0.0.1',r));const apiBase=`http://127.0.0.1:${api.address().port}`;
const target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json();const ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise(r=>ws.once('open',r));
let seq=0;const jobs=new Map(),errors=[];ws.on('message',raw=>{const m=JSON.parse(raw);if(m.id){const job=jobs.get(m.id);jobs.delete(m.id);m.error?job.reject(Error(m.error.message)):job.resolve(m.result);}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);});
const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;jobs.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
const wait=async expr=>{for(let i=0;i<150;i++){if(await evaluate(expr))return;await new Promise(r=>setTimeout(r,100));}throw Error('Timed out: '+expr+'\n'+await evaluate('document.body.innerText'));};
const click=act=>evaluate(`document.querySelector('[data-learning="${act}"]').click()`);
try{
 await call('Page.enable');await call('Runtime.enable');await call('Page.navigate',{url:base+'/tests/e2e/fixtures/storage-harness.html'});await new Promise(r=>setTimeout(r,500));
 await evaluate(`window.rpcBase=${JSON.stringify(apiBase)};window.testUser=${JSON.stringify(user)}`);
 await evaluate(`(async()=>{
 document.head.insertAdjacentHTML('beforeend','<link rel="stylesheet" href="/css/style.css"><link rel="stylesheet" href="/css/study.css">');document.body.innerHTML='<div id="study-fixture"></div>';document.body.style.margin='0';
 localStorage.setItem('toolbox_supabase_session',JSON.stringify({id:window.testUser,email:'learner@actual.dev',token:'fixture.session.token'}));localStorage.setItem('toolbox_storage_mode','local');
 const original=fetch;window.prompts=[];window.modelCalls=0;window.failModel=false;window.allowed=true;
 window.fetch=async(input,options={})=>{const url=String(input);
 if(url.includes('/rest/v1/rpc/')){if(!window.allowed)return Response.json({message:'Study access denied'},{status:403});return original(window.rpcBase+'/'+url.split('/').at(-1),options);}
 if(url.includes('/api/assistant/v2/chat')){window.modelCalls++;window.prompts.push(JSON.parse(options.body));if(window.failModel)return Response.json({error:'Unavailable test model'},{status:400});
 const last=JSON.parse(options.body).messages.at(-1).content;
 const text=/write|quiz|questions/i.test(last)?JSON.stringify({title:'Normalization check',questions:[{q:'Which property defines a key?',choices:['It uniquely identifies a row','It is a title'],answer:0,explanation:'A key distinguishes rows.',topic:'Database keys'}]}):'Let’s connect normalization to your database project. A dependency constrains what can vary. What does the key determine?';
 return new Response('data: '+JSON.stringify({choices:[{delta:{content:text},finish_reason:'stop'}]})+'\\n\\ndata: [DONE]\\n\\n',{headers:{'Content-Type':'text/event-stream'}});}
 if(url.includes('/api/assistant/'))return Response.json({});return original(input,options);
 };
 const {default:Study}=await import('/js/tools/study.js');window.study=Object.create(Study);await window.study.render(document.querySelector('#study-fixture'));
 })()`);
 await wait(`!!document.querySelector('[data-learning-form="objective"]')`);
 await evaluate(`document.querySelector('[name=title]').value='Database normalization';document.querySelector('[name=outcomes]').value='Explain database keys';document.querySelector('[data-learning-form="objective"]').requestSubmit()`);
 await wait('!!document.querySelector("[data-learning-form=message]") && !window.study.objectives.busy');
 assert.equal(await evaluate('document.querySelectorAll("[data-message-id]").length'),1);
 await evaluate('window.objectiveId=window.study.objectives.data.objective.id;window.sessionId=window.study.objectives.currentSession;window.study.objectives.open(window.objectiveId)');
 assert.equal(await evaluate('document.querySelectorAll("[data-message-id]").length'),1,'opening not duplicated');
 await click('dismiss-import');await wait('!document.querySelector("[data-context-suggestion]") && !window.study.objectives.busy');
 await click('import');await wait('!!document.querySelector("[data-export-prompt]")');
 assert.match(await evaluate('document.querySelector("[data-export-prompt]").value'),/EXCLUDE health/);
 await evaluate(`document.querySelector('[data-export-category][value="projects"]').checked=false;document.querySelector('[data-export-category][value="projects"]').dispatchEvent(new Event('change',{bubbles:true}))`);
 assert.doesNotMatch(await evaluate('document.querySelector("[data-export-prompt]").value.split("Requested categories:")[1].split(".\\n")[0]'),/Projects and practical work/);
 const external={sourceApplication:'External Chat',limitations:'Only conversation history',entries:[{category:'projects',statement:'I built a database project using relational tables',evidence:'explicit',observedAt:'2026-10',uncertainty:'User reported project, not verified'},{category:'sensitive',statement:'Reported ADHD affecting study routines',evidence:'explicit'}]};
 await evaluate(`document.querySelector('[data-import-text]').value=${JSON.stringify(JSON.stringify(external))}`);await click('preview');await wait('!!document.querySelector("[data-import-review]")');
 assert.equal(await evaluate('document.querySelectorAll("[data-import-entry] input[name=include]:checked").length'),1,'sensitive excluded by default');
 assert.equal((await db.query('select count(*)::int n from toolbox_private.study_imported_context')).rows[0].n,0,'draft not persisted');
 await evaluate(`document.querySelector('[data-import-entry="0"] [name=statement]').value='I built a database normalization project using relational tables'`);
 await click('approve-import');await wait('!!document.querySelector("[data-learning-form=message]") && !window.study.objectives.busy');
 assert.equal((await db.query('select count(*)::int n from toolbox_private.study_imported_context')).rows[0].n,1);
 assert.equal(await evaluate('window.study.objectives.context.selected.some(c=>c.sourceApp==="External Chat")'),true);
 // A supported upload is extracted by the actual shared document reader.
 await click('import');await wait('!!document.querySelector("[data-import-file]")');
 await evaluate(`(()=>{const input=document.querySelector('[data-import-file]'),dt=new DataTransfer();dt.items.add(new File(['## Knowledge\\n- Previously discussed database normalization'], 'context.md',{type:'text/markdown'}));input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
 await wait('document.querySelector("[data-import-text]").value.includes("Previously discussed")');await click('back');await wait('!!document.querySelector("[data-learning-form=message]") && !window.study.objectives.busy');
 await evaluate(`document.querySelector('[name=message]').value='Explain database normalization';document.querySelector('[data-learning-form=message]').requestSubmit()`);
 await wait('window.modelCalls===1 && !window.study.objectives.busy');
 assert.equal(await evaluate('document.querySelector("[data-learning-status]").textContent'),'', 'tutor succeeded');
 assert.equal(await evaluate('JSON.stringify(window.prompts.at(-1)).includes("UNVERIFIED external claim")'),true,'real model request includes approved attributed context');
 assert.equal(await evaluate('JSON.stringify(window.prompts.at(-1)).includes("ADHD")'),false,'sensitive draft absent');
 assert.equal(await evaluate('document.querySelectorAll("[data-message-id]").length'),3);
 // Native context is selective and rechecks consent and source deletion on each turn.
 await evaluate(`(async()=>{
 const {withMindWrite,upsertMindEntity}=await import('/js/lib/mind-store.js');await withMindWrite(()=>{window.nativeEntity=upsertMindEntity({type:'Project',name:'Database normalization prototype',content:'My database project uses table dependencies.'});upsertMindEntity({type:'Memory',name:'Worked database examples',content:'Reported that worked database normalization examples helped.',properties:{origin:'assistant'}});upsertMindEntity({type:'Note',name:'Private medical context',content:'Medical treatment and database study.',properties:{sensitive:true}});});
 localStorage.setItem('toolbox_notes_v1',JSON.stringify([{id:'own-note',title:'Database normalization notes',body:'I studied table keys and dependencies.'},{id:'unselected-note',title:'Unselected private database note',body:'This must not be retrieved.'}]));
 const next=new Date(Date.now()+20*60000),pad=n=>String(n).padStart(2,'0');localStorage.setItem('toolbox_calendar_events_v1',JSON.stringify([{id:'selected-event',title:'Private commitment',date:next.getFullYear()+'-'+pad(next.getMonth()+1)+'-'+pad(next.getDate()),startTime:pad(next.getHours())+':'+pad(next.getMinutes()),category:'work',isAllDay:false,recurrence:'none'}]));
 const {studyRpc}=await import('/js/lib/study/access.js'),c=await studyRpc('study_context_read');await studyRpc('study_context_settings',{p_data:{...c.settings,mind:true,memories:true,notebookIds:['own-note'],calendarIds:['selected-event']}});
 window.nativeContext=await window.study.objectives.retrieve('database normalization');
 })()`);
 assert.equal(await evaluate('window.nativeContext.selected.some(c=>c.source==="mind")'),true);
 assert.equal(await evaluate('window.nativeContext.selected.some(c=>c.source==="memories")'),true);
 assert.equal(await evaluate('window.nativeContext.selected.some(c=>c.source==="notebook")'),true);
 assert.equal(await evaluate('JSON.stringify(window.nativeContext.selected).includes("medical")'),false);
 assert.equal(await evaluate('JSON.stringify(window.nativeContext.selected).includes("unselected-note")'),false);
 assert.equal(await evaluate('window.nativeContext.calendar.minutesUntilSelectedCommitment<=20'),true);
 await evaluate(`(async()=>{const {studyRpc}=await import('/js/lib/study/access.js'),c=await studyRpc('study_context_read');await studyRpc('study_context_settings',{p_data:{...c.settings,mind:false,memories:false,notebookIds:[],calendarIds:[]}});window.nativeContext=await window.study.objectives.retrieve('database normalization');})()`);
 assert.equal(await evaluate('window.nativeContext.selected.some(c=>["mind","memories","notebook"].includes(c.source))'),false);
 assert.equal(await evaluate('window.nativeContext.calendar'),null);
 // Materials survive reopening and include actual page attribution in retrieval.
 await evaluate(`(async()=>{await window.study.objectives.addMaterials([new File(['[Page 4]\\nDatabase normalization removes update anomalies using functional dependencies.'], 'notes.txt',{type:'text/plain'})]);await window.study.objectives.open(window.objectiveId);})()`);
 assert.equal(await evaluate('window.study.objectives.materialSession.files.length'),1);
 assert.equal(await evaluate('window.study.objectives.context.materials[0].locator'),'Page 4');
 // Use real assessment RPCs to isolate deterministic lifecycle from model content quality.
 await evaluate(`(async()=>{const {studyRpc}=await import('/js/lib/study/access.js');window.assessmentId=crypto.randomUUID();await studyRpc('study_assessment_create',{p_session:window.sessionId,p_id:window.assessmentId,p_title:'Keys',p_questions:[{id:'q',q:'What does a key do?',type:'mcq',topic:'Database keys',choices:['Identify rows','Add colour'],answer:0,explanation:'A key identifies rows uniquely.'}]});await window.study.objectives.refresh();await window.study.objectives.paint();})()`);
 assert.equal(await evaluate('document.querySelectorAll("[data-assessment-id]").length'),1);
 await evaluate(`document.querySelector('[data-question=q][value="0"]').checked=true;document.querySelector('[data-question=q][value="0"]').dispatchEvent(new Event('change',{bubbles:true}))`);
 await wait('window.study.objectives.data.assessments[0].answers.q===0');
 await evaluate('window.study.objectives.answerQueue');await evaluate('window.study.objectives.open(window.objectiveId)');
 assert.equal(await evaluate('document.querySelector("[data-question=q][value=\\"0\\"]").checked'),true);
 assert.equal(await evaluate('document.querySelectorAll("[data-message-id]").length'),3,'no greeting while assessment active');
 await click('submit-assessment');await wait('window.study.objectives.data.assessments[0].state==="evaluated" && !window.study.objectives.busy');
 const count=(await db.query('select count(*)::int n from toolbox_private.study_learning_events')).rows[0].n;
 await evaluate(`(async()=>{const {studyRpc}=await import('/js/lib/study/access.js');await studyRpc('study_assessment_submit',{p_id:window.assessmentId});window.savedAssessmentNode=document.querySelector('[data-assessment-id]');await window.study.objectives.refresh();await window.study.objectives.paint();})()`);
 assert.equal((await db.query('select count(*)::int n from toolbox_private.study_learning_events')).rows[0].n,count,'submission feedback not duplicated');
 assert.equal(await evaluate('window.savedAssessmentNode===document.querySelector("[data-assessment-id]")'),true,'assessment DOM retained');
 assert.equal(await evaluate('document.querySelectorAll("[data-assessment-id]").length'),1);
 assert.match(await evaluate('document.querySelector(".st-learning-thread").innerText'),/Would you like to explore/);
 for(const width of [320,390,1024]){await call('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<768});assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true,`objective fits ${width}`);}
 // Explicitly selected images use the existing multimodal assistant path.
 await evaluate(`(async()=>{const canvas=document.createElement('canvas');canvas.width=100;canvas.height=60;const ctx=canvas.getContext('2d');ctx.fillStyle='#2463eb';ctx.fillRect(10,10,60,30);const blob=await new Promise(r=>canvas.toBlob(r,'image/png'));await window.study.objectives.addMaterials([new File([blob],'schema.png',{type:'image/png'})]);})()`);
 await click('material-images');await wait('!!document.querySelector("[data-learning=discuss-image]")');
 const screenshot=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile('/tmp/toolbox-study-image-review.png',Buffer.from(screenshot.data,'base64'));
 await click('discuss-image');await wait('window.modelCalls===2 && !window.study.objectives.busy');
 assert.equal(await evaluate('JSON.stringify(window.prompts.at(-1)).includes("data:image/png;base64")'),true,'image reaches the multimodal model request');
 await click('context-settings');await wait('!!document.querySelector("[data-learning=remove-import]")');await click('remove-import');await wait('!document.querySelector("[data-learning=remove-import]") && !window.study.objectives.busy');await click('back');await wait('!!document.querySelector("[data-learning-form=message]") && !window.study.objectives.busy');
 assert.equal(await evaluate('window.study.objectives.context.selected.some(c=>c.source==="external import")'),false);
 await evaluate('window.failModel=true');
 await evaluate(`document.querySelector('[name=message]').value='Please explain this concept';document.querySelector('[data-learning-form=message]').requestSubmit()`);await wait('document.querySelector("[data-learning-status]").textContent.includes("Unavailable test model") && !window.study.objectives.busy');
 assert.equal(await evaluate('!!document.querySelector("[data-learning=resume-reply]")'),true,'failed assistant does not lose user message');
 const userMessagesBeforeRetry=await evaluate('document.querySelectorAll(".st-learning-message.is-user").length');
 await evaluate('window.failModel=false');await click('resume-reply');await wait('!window.study.objectives.busy && !document.querySelector("[data-learning=resume-reply]")');
 assert.equal(await evaluate('document.querySelectorAll(".st-learning-message.is-user").length'),userMessagesBeforeRetry,'retry does not append another user message');
 await evaluate('window.allowed=false');assert.equal(await evaluate('(async()=>{try{await window.study.objectives.describe();return false;}catch{return true;}})()'),true);
 assert.deepEqual(errors,[]);
 console.log('PASS: real database objective/session continuity, import review/upload/consent, personalized model request, material references, assessment identity/submission, failure recovery, revoked access and mobile layouts');
}finally{await evaluate('window.study?.destroy()').catch(()=>{});ws.close();await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(()=>{});await new Promise(r=>api.close(r));await db.close();}
