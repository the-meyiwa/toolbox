import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {randomUUID as uuid} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import WebSocket from 'ws';
import {prepareImport} from '../../scripts/study-import.mjs';
const base=process.env.MOBILE_BASE_URL||'http://127.0.0.1:3001',port=process.env.MOBILE_CDP_PORT||9237;
const user=uuid();const db=await PGlite.create();
await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,created_at timestamptz default now(),last_sign_in_at timestamptz,raw_app_meta_data jsonb default '{}');create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;create table public.profiles(id uuid primary key,email text,username text,display_name text,avatar_url text,profile_picture text);`);
for(const f of ['supporters.sql','admin.sql','workspace.sql','study-curriculum.sql','study-learning.sql'])await db.exec(await readFile(`supabase/${f}`,'utf8'));
const curriculum=await prepareImport('study-content/software-engineering/curriculum.json');await db.exec(curriculum.sql);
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
 if(url.includes('/rest/v1/rpc/')){window.rpcCalls=(window.rpcCalls||[]);window.rpcCalls.push(url.split('/').at(-1));if(!window.allowed)return Response.json({message:'Study access denied'},{status:403});return original(window.rpcBase+'/'+url.split('/').at(-1),options);}
 if(url.includes('/api/assistant/v2/study-image')){if(options.method==='POST'){window.imageCalls=(window.imageCalls||0)+1;return Response.json({image:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII='});}return Response.json({available:window.imageAvailable===true});}
 if(url.includes('/api/assistant/v2/chat')){window.modelCalls++;window.prompts.push(JSON.parse(options.body));if(window.holdModel)await new Promise((resolve,reject)=>{window.releaseModel=()=>{window.holdModel=false;resolve();};options.signal?.addEventListener('abort',()=>reject(new DOMException('Stopped','AbortError')),{once:true});});if(window.failModel)return Response.json({error:'Unavailable test model'},{status:400});
 if(window.dropNextReply){window.dropNextReply=false;return new Response('data: '+JSON.stringify({choices:[{delta:{content:'An interrupted reply'}}]})+'\\n\\n',{headers:{'Content-Type':'text/event-stream'}});}
 const last=JSON.parse(options.body).messages.at(-1).content;
 const text=window.lessonReply||(/write|quiz|questions/i.test(last)?JSON.stringify({title:'Normalization check',questions:[{q:'Which property defines a key?',choices:['It uniquely identifies a row','It is a title'],answer:0,explanation:'A key distinguishes rows.',topic:'Database keys'}]}):'Let’s connect normalization to your database project. A dependency constrains what can vary. What does the key determine?');
 return new Response('data: '+JSON.stringify({choices:[{delta:{content:text},finish_reason:'stop'}]})+'\\n\\ndata: [DONE]\\n\\n',{headers:{'Content-Type':'text/event-stream'}});}
 if(url.includes('/api/assistant/'))return Response.json({});return original(input,options);
 };
 const {default:Study}=await import('/js/tools/study.js');window.study=Object.create(Study);await window.study.render(document.querySelector('#study-fixture'));
 })()`);
 await wait(`!!document.querySelector('[data-learning="consent-yes"]')`);
 await click('consent-yes');await wait('!!document.querySelector("[data-learning-form=message]") && !window.study.objectives.busy');
 assert.equal(await evaluate('document.querySelector(".st-learning-prose").textContent.trim()'),'What would you like to learn?');
 assert.equal(await evaluate('getComputedStyle(document.querySelector(".st-modes")).display'),'none','practice tabs are hidden on lesson entry');
 // Seed the existing lesson lifecycle tests through the same protected RPCs.
 await evaluate(`(async()=>{const {studyRpc}=await import('/js/lib/study/access.js');const oid=crypto.randomUUID();await studyRpc('study_objective_save',{p_id:oid,p_title:'Database normalization',p_outcomes:['Explain database keys']});await window.study.objectives.open(oid);})()`);
 await wait('!!document.querySelector("[data-learning-form=message]") && !window.study.objectives.busy');
 assert.equal(await evaluate('document.querySelectorAll("[data-message-id]").length'),1);
 await evaluate('window.objectiveId=window.study.objectives.data.objective.id;window.sessionId=window.study.objectives.currentSession;window.study.objectives.open(window.objectiveId)');
 assert.equal(await evaluate('document.querySelectorAll("[data-message-id]").length'),1,'opening not duplicated');
 assert.equal(await evaluate('!!document.querySelector("[data-context-suggestion]")'),false,'no repeated context prompts in the lesson');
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
 await click('lesson-materials');await wait('!window.study.objectives.busy');await click('material-images');await wait('!!document.querySelector("[data-learning=discuss-image]")');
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

 // Real mobile lesson flow: no form, the opening is the first message being answered.
 await click('new-lesson');await wait('!window.study.objectives.busy && !window.study.objectives.data');
 assert.equal(await evaluate('!!document.querySelector("[data-learning=consent-yes]")'),false,'consent acknowledged once');
 assert.equal(await evaluate('document.querySelectorAll("[data-message-id]").length'),1);
 const illustrated={blocks:[{type:'text',text:'Think about your favourite meal. Taste and smell make different contributions to its flavour.'},{type:'illustration',title:'Taste and smell work together',description:'Food reaches taste receptors on the tongue. Its aroma also reaches smell receptors in the nose.',svg:'<svg viewBox="0 0 640 400"><script>window.badDrawing=true</script><image href="https://invalid.example/leak"/><rect x="40" y="80" width="220" height="180" rx="20" fill="#eee" stroke="#111"/><text x="65" y="160" fill="#111" font-size="26">Taste receptors</text><path d="M270 170 H360" stroke="#111" stroke-width="4"/><text x="380" y="170" fill="#111" font-size="26">Brain</text></svg>'},{type:'table',title:'What you notice',columns:['Sense','Clue'],rows:[['Taste','Sweet or sour'],['Smell','The aroma of a meal']]},{type:'question',text:'Which do you notice first?',choices:['The smell','The taste']}]};
 await evaluate(`window.lessonReply=${JSON.stringify(JSON.stringify(illustrated))}`);
 await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
 await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
 await evaluate(`document.querySelector('[data-learning=reply-to]').click()`);await wait('!document.querySelector("[data-reply-preview]").hidden');
 await evaluate(`document.querySelector('[name=message]').value='I want to learn biology';document.querySelector('[name=message]').dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('[data-learning-form=message]').requestSubmit()`);
 await wait('!window.study.objectives.busy');
 assert.equal(await evaluate('!!document.querySelector(".st-lesson-drawing svg")'),false,'broad subject cannot immediately become an illustrated lecture');
 await evaluate(`document.querySelector('[name=message]').value='When I eat rice I notice its aroma first, maybe because the food releases something into the air.';document.querySelector('[data-learning-form=message]').requestSubmit()`);
 await wait('!window.study.objectives.busy && !!document.querySelector(".st-lesson-drawing svg")');
 assert.equal(await evaluate('document.querySelectorAll(".st-lesson-drawing script,.st-lesson-drawing image").length'),0,'drawings cannot execute or load external content');
 assert.equal(await evaluate('window.badDrawing===true'),false);
 assert.equal(await evaluate('document.querySelector(".st-lesson-quote").textContent.includes("What would you like to learn?")'),true);
 assert.equal(await evaluate('window.study.objectives.data.objective.title'),'I want to learn biology');
 assert.equal(await evaluate('document.querySelectorAll(".st-lesson-table td").length'),4);
 assert.equal(await evaluate('document.querySelectorAll("[data-learning=answer-choice]").length'),2);
 assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
 assert.equal(await evaluate('Math.abs(document.querySelector(".st-lesson-composer").getBoundingClientRect().bottom-innerHeight)<=2'),true,'composer reaches the mobile page bottom');
 assert.equal(await evaluate('[...document.querySelectorAll(".st-lesson-reply")].every(b=>getComputedStyle(b).opacity==="0" && getComputedStyle(b).position==="absolute")'),true,'reply buttons are contextual and take no space');
 await click('expand-visual');assert.equal(await evaluate('!!document.querySelector("dialog[open] .st-lesson-drawing")'),true);await evaluate(`document.querySelector('[data-visual-action=close]').click()`);
 // Native touch input, rather than calling a gesture helper, exercises swipe-to-reply.
 const point=await evaluate(`(()=>{const p=[...document.querySelectorAll('[data-assistant-message] .st-learning-prose > p')].at(-1);p.scrollIntoView({block:'center'});const r=p.getBoundingClientRect();return {x:r.x+18,y:r.y+12};})()`);
 await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:point.x,y:point.y}]});
 for(const dx of [18,38,65,85])await call('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:point.x+dx,y:point.y+2}]});
 await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 await wait('!document.querySelector("[data-reply-preview]").hidden');
 assert.equal(await evaluate('document.activeElement.name'),'message','swipe focuses composer');
 assert.equal(await evaluate('document.querySelector("[data-reply-preview]").textContent.includes("favourite meal")'),true);
 await click('cancel-reply');await wait('!window.study.objectives.busy');
 const vertical=await evaluate(`(()=>{const p=[...document.querySelectorAll('[data-assistant-message] .st-learning-prose > p')].at(-1);p.scrollIntoView({block:'center'});const r=p.getBoundingClientRect();return {x:r.x+20,y:r.y+12};})()`);
 await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[vertical]});
 await call('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:vertical.x+3,y:vertical.y+70}]});
 await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 assert.equal(await evaluate('document.querySelector("[data-reply-preview]").hidden'),true,'ordinary vertical scrolling does not select a reply');
 await evaluate(`(()=>{const button=[...document.querySelectorAll('[data-learning=reply-to]')].at(-1);button.click();})()`);await wait('!window.study.objectives.busy');
 await evaluate(`document.querySelector('[name=message]').value='How does smell contribute?';document.querySelector('[data-learning-form=message]').requestSubmit()`);await wait('!window.study.objectives.busy');
 assert.equal(await evaluate('JSON.stringify(window.prompts.at(-1)).includes("Replying to Toolbox:")'),true,'quoted assistant response reaches model');
 const lessonId=await evaluate('window.study.objectives.data.objective.id');
 await evaluate(`window.study.objectives.open(${JSON.stringify(lessonId)})`);
 assert.equal(await evaluate('document.querySelectorAll(".st-lesson-quote").length'),2,'reply references persist after reopening');
 const image=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile('/tmp/toolbox-study-lesson-mobile.png',Buffer.from(image.data,'base64'));
 await click('list');await wait('!!document.querySelector(".st-lesson-history[open]") && !window.study.objectives.busy');
 assert.match(await evaluate('document.querySelector(".st-lesson-history").textContent'),/Learning session/);await click('close-dialog');await wait('!window.study.objectives.busy');
 // Declining former context is durable, while the current-session conversation still works.
 await click('context-settings');await wait('!!document.querySelector("[name=former-context]")');
 await evaluate(`document.querySelector('[name=former-context]').checked=false;document.querySelector('[data-learning-form=settings]').requestSubmit()`);await wait('!window.study.objectives.busy && !!document.querySelector("[name=message]")');
 await click('new-session');await wait('!window.study.objectives.busy');
 await evaluate(`document.querySelector('[name=message]').value='Explain how eyes focus';document.querySelector('[data-learning-form=message]').requestSubmit()`);await wait('!window.study.objectives.busy');
 assert.equal(await evaluate('JSON.stringify(window.prompts.at(-1)).includes("How does smell contribute?")'),false,'earlier session messages excluded after declining');
 assert.equal(await evaluate('window.study.objectives.context.settings.formerContext'),false);
 assert.equal(await evaluate('window.study.objectives.context.selected.some(c=>["mind","memories","external import"].includes(c.source))'),false);
 for(const width of [320,390]){await call('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true,`lesson chat fits ${width}`);}

 // Match the production shell's flex chain, including the shorter keyboard viewport.
 await evaluate(`(()=>{const content=document.querySelector('#study-fixture');content.id='viewport-content';const app=document.createElement('div');app.id='app';app.innerHTML='<main id="main"><section id="tool-viewport"><header class="viewport-header"><h1>Study</h1></header></section></main>';app.querySelector('#tool-viewport').append(content);document.body.append(app);document.body.classList.add('in-tool','tool-bare','tool-fill','tool-fit-screen');document.body.dataset.toolId='study';})()`);
 assert.equal(await evaluate('Math.abs(document.querySelector(".st-lesson-composer").getBoundingClientRect().bottom-innerHeight)<=2'),true,'composer reaches the production shell bottom');
 await evaluate('document.documentElement.style.setProperty("--app-height","420px");document.documentElement.classList.add("tb-keyboard-open")');
 assert.equal(await evaluate('Math.abs(document.querySelector(".st-lesson-composer").getBoundingClientRect().bottom-420)<=2'),true,'composer follows keyboard-sized workspace');
 await evaluate('document.documentElement.style.removeProperty("--app-height");document.documentElement.classList.remove("tb-keyboard-open")');
 // Reopening the manager preserves the one-time choice across a fresh tool render.
 await evaluate('window.study.showObjectives()');await wait('!window.study.objectives.busy && !!document.querySelector("[name=message]")');
 assert.equal(await evaluate('!!document.querySelector("[data-learning=consent-yes]")'),false);

 // Acceptance: a broad subject begins in life, waits, changes route and fades support from actual answers.
 await click('new-lesson');await wait('!window.study.objectives.busy && !window.study.objectives.data');
 const teachingTurn=async(text,reply)=>{await evaluate(`window.lessonReply=${JSON.stringify(JSON.stringify(reply))};window.beforeTeachingCalls=window.modelCalls;document.querySelector('[name=message]').value=${JSON.stringify(text)};document.querySelector('[data-learning-form=message]').requestSubmit()`);await wait('!window.study.objectives.busy && window.modelCalls===window.beforeTeachingCalls+1');};
 await teachingTurn('I want to learn biology',{blocks:[{type:'orientation',text:'Biology explores living things: people, other animals, plants, and the ways they live.'},{type:'question',text:'What would you like to explore about your body, animals, plants, or other living things?',kind:'direction',concept:'observations'},{type:'text',text:'DO NOT SHOW THIS AUTOMATIC ANSWER.'}],teaching:{focus:'observations'}});
 assert.equal(await evaluate('document.querySelector(".st-learning-thread").textContent.includes("DO NOT SHOW")'),false,'nothing proceeds beyond the question');
 assert.match(await evaluate('window.study.objectives.data.events.at(-1).body.text'),/Biology explores living things/,'broad subject first gets a familiar overview and learner-directed question');
 const callsAfterQuestion=await evaluate('window.modelCalls');await new Promise(r=>setTimeout(r,200));assert.equal(await evaluate('window.modelCalls'),callsAfterQuestion,'the tutor waits for the learner');
 assert.equal(await evaluate('!!document.querySelector("[data-study-visual]")'),false,'no obligatory starting diagram');
 await teachingTurn('Actually, I watch films all the time. Could we start with eyes?',{blocks:[{type:'text',text:'Yes. Think about a scene looking sharp or blurry. The cornea and lens focus light onto the retina; retinal cells turn light into neural signals.'},{type:'anatomy',subject:'eye-section',title:'Inside the eye',description:'Inspect where light is focused and where it is detected.'},{type:'question',text:'What do you notice when you look from a near object to a far one?',kind:'experience',concept:'vision'}],teaching:{focus:'vision',introduced:true}});
 assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.teachingState.focus'),'vision','learner changes the teaching route');
 assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.teachingState.map.id'),'biology-v1');
 assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.teachingState.dialogue.anchor!==null'),true,'learner’s actual interest anchors the conversation');
 await teachingTurn('Maybe a blurry film means light is spreading rather than meeting at one point.',{blocks:[{type:'text',text:'That is a useful hunch. We can inspect where light is focused and where it is detected.'},{type:'anatomy',subject:'eye-section',title:'Inside the eye',description:'Light is focused onto the retina, where it is detected.'},{type:'question',text:'How would you distinguish the focusing part from the detecting part?',kind:'understanding',concept:'vision'}],teaching:{focus:'vision',introduced:true}});
 await evaluate(`document.querySelector('[data-part-id="retina"]').click()`);
 assert.match(await evaluate('document.querySelector("[data-part-description]").textContent'),/photoreceptors/);
 assert.equal(await evaluate('!!document.querySelector("[data-part=retina].is-selected")'),true);
 await evaluate(`document.querySelector('[data-representation=anatomy]').scrollIntoView({block:'start'})`);
 const anatomyScreen=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile('/tmp/toolbox-study-eye-mobile.png',Buffer.from(anatomyScreen.data,'base64'));

 await evaluate(`document.querySelector('[name=message]').value='A draft question about this eye';document.querySelector('[name=message]').dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('[data-learning=expand-visual]').click()`);
 await wait('!!document.querySelector(".st-visual-surface[open]")');
 await evaluate(`document.querySelector('[data-visual-action=zoom-in]').click()`);
 assert.equal(await evaluate('document.querySelector("dialog .st-lesson-drawing").style.width'),'150%');
 await evaluate(`document.querySelector('[data-visual-action=ask]').click()`);
 assert.equal(await evaluate('document.querySelector("[name=message]").value'),'A draft question about this eye','conversation draft survives expanded view');
 assert.equal(await evaluate('document.activeElement.name'),'message');
 await teachingTurn('Okay, I understand',{blocks:[{type:'question',text:'In your own words, what do the lens and retina each do?',kind:'understanding',concept:'vision'}],teaching:{focus:'vision',observation:{concept:'vision',kind:'reasoned',quote:'Okay, I understand'}}});
 assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.teachingState.coverage.vision.understanding'),undefined,'agreement is not understanding');
 await teachingTurn('The lens sends a finished picture to the brain and the retina just focuses it.',{blocks:[{type:'text',text:'The focusing and sensing roles are the other way around. The cornea and lens bend light; retinal cells detect light and produce neural signals.'},{type:'question',text:'How would you now describe what happens at the retina?',kind:'understanding',concept:'vision'}],teaching:{focus:'vision',observation:{concept:'vision',kind:'misconception',quote:'The lens sends a finished picture to the brain'}}});
 assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.teachingState.coverage.vision.understanding'),'misconception');
 await teachingTurn('The lens bends light and the retina converts light into neural signals.',{blocks:[{type:'text',text:'That distinguishes the two roles. Now try using it in a new situation.'},{type:'question',text:'If light converges behind the retina, what would the image be like at the retina, and why?',kind:'transfer',concept:'vision'}],teaching:{focus:'vision',observation:{concept:'vision',kind:'reasoned',quote:'The lens bends light and the retina converts light into neural signals.'}}});
 assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.teachingState.assistance'),'guided','a copied correction does not clear a misconception');
 await teachingTurn('If the image forms behind the retina, each point is still spread out at the retina, so it looks blurred.',{blocks:[{type:'text',text:'You applied the distinction to a different position.'},{type:'question',text:'A camera detector is moved away from its focus. What happens to fine details, and why?',kind:'transfer',concept:'vision'}],teaching:{focus:'vision',observation:{concept:'vision',kind:'reasoned',quote:'If the image forms behind the retina'}}});
 assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.teachingState.assistance'),'supported','one transfer is provisional, not durable understanding');
 await teachingTurn('Each point of light covers a larger patch on the camera detector, so nearby edges overlap and become difficult to distinguish.',{blocks:[{type:'text',text:'You applied the same focusing principle to the camera detector.'}],teaching:{focus:'vision',observation:{concept:'vision',kind:'reasoned',quote:'nearby edges overlap and become difficult to distinguish'}}});
 assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.teachingState.assistance'),'independent','assistance fades after substantive transfer');
 assert.equal(await evaluate('window.study.objectives.data.assessments.length'),0,'informal reasoning never fabricates formal assessment evidence');
 const biologyLesson=await evaluate('window.study.objectives.data.objective.id');await evaluate(`window.study.objectives.open(${JSON.stringify(biologyLesson)})`);
 assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.teachingState.assistance'),'independent','teaching state survives reopening');
 const frame='<svg viewBox="0 0 640 300"><ellipse cx="320" cy="150" rx="18" ry="100" fill="#dce9ed" stroke="#456"/><text x="40" y="45" font-size="24">Ideal lens</text></svg>';
 await teachingTurn('Can I explore a lens model and compare a graph?',{blocks:[{type:'text',text:'These are idealized model distances, not measurements of a human eye.'},{type:'simulation',model:'lens-focus',title:'Explore focusing',description:'Vary object distance and focal length in an ideal thin lens.'},{type:'process',title:'Two focusing states',description:'A user-controlled comparison of two lens states.',frames:[{label:'First state',description:'A curved ideal lens.',svg:frame},{label:'Second state',description:'A comparison state; real accommodation changes lens curvature.',svg:frame}]},{type:'chart',title:'Illustrative focus positions',description:'Compare two computed image distances.',xLabel:'Object distance (model units)',yLabel:'Image distance (model units)',dataNote:'Illustrative thin-lens values for focal length 20.',series:[{label:'Image position',points:[[60,30],[100,25],[140,23.333]]}]}],teaching:{focus:'vision'}});
 await evaluate(`document.querySelector('[data-representation=simulation] [data-learning=expand-visual]').click()`);await wait('!!document.querySelector("dialog [data-object]")');
 await evaluate(`document.querySelector('dialog [data-focus]').value='25';document.querySelector('dialog [data-focus]').dispatchEvent(new Event('input',{bubbles:true}))`);
 assert.match(await evaluate('document.querySelector("dialog [data-result]").textContent'),/behind the screen/);
 await evaluate(`document.querySelector('dialog [data-visual-action=close]').click()`);
 await evaluate(`document.querySelector('[data-process-step]').value='1';document.querySelector('[data-process-step]').dispatchEvent(new Event('input',{bubbles:true}))`);
 assert.match(await evaluate('document.querySelector("[data-process-label]").textContent'),/2\/2/);
 await evaluate(`document.querySelector('[data-representation=chart]').scrollIntoView({block:'center'})`);await wait('!!document.querySelector(".mx-plot-canvas")');
 assert.equal(await evaluate('document.querySelector(".mx-plot-canvas").width>0'),true,'shared chart engine renders');
 assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true,'visuals remain within the mobile screen');


 // Spatial models use the existing shared Three.js viewer only after an explicit open.
 await teachingTurn('Can I inspect a water molecule in 3D?',{blocks:[{type:'model3d',model:'water',title:'Water molecule geometry',description:'Inspect the bent ball-and-stick geometry; the displayed atom radii are not to scale.'}],teaching:{focus:'molecules'}});
 assert.equal(await evaluate('!!document.querySelector(".st-visual-3d canvas")'),false,'3D stays unloaded in the chat');
 await evaluate(`document.querySelector('[data-representation=model3d] [data-learning=expand-visual]').click()`);await wait('!!document.querySelector("dialog .st-visual-3d canvas")');
 assert.equal(await evaluate('document.querySelector("dialog .st-visual-3d canvas").width>0'),true);
 await evaluate('window.lessonCanvas=document.querySelector("dialog .st-visual-3d canvas");document.querySelector("dialog [data-visual-action=close]").click()');
 await wait('!window.lessonCanvas.isConnected');
 // A configured raster service uses the existing private material store; reopening never regenerates it.
 await teachingTurn('Can I have an educational image for this example?',{blocks:[{type:'generated-image',title:'Educational image',description:'An unverified AI-generated educational image, not a diagnostic reference.',prompt:'A simple educational illustration of cells with readable labels.'}]});
 await evaluate(`window.imageAvailable=true;document.querySelector('[data-visual-action=generate-image]').click()`);await wait('!!document.querySelector(".st-generated-lesson-image")');
 assert.equal(await evaluate('window.imageCalls'),1);
 const imageLesson=await evaluate('window.study.objectives.data.objective.id');await evaluate(`window.study.objectives.open(${JSON.stringify(imageLesson)})`);await wait('!!document.querySelector(".st-generated-lesson-image")');
 assert.equal(await evaluate('window.imageCalls'),1,'cached private image is reused instead of another paid generation');
 // Audit all reachable Study surfaces, menus and dialogs in a narrow viewport.
 const capture=async name=>{await new Promise(r=>setTimeout(r,500));assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true,`${name} has no page overflow`);assert.equal(await evaluate(`(()=>{const r=document.querySelector('.st-main').getBoundingClientRect(),p=document.querySelector('.st').getBoundingClientRect();return r.x>=p.x-1&&r.right<=p.right+1;})()`),true,`${name} main column stays inside its workspace`);const shot=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(`/tmp/study-polish-${name}.png`,Buffer.from(shot.data,'base64'));};
 await call('Emulation.setDeviceMetricsOverride',{width:320,height:844,deviceScaleFactor:1,mobile:true});
 await click('new-lesson');await wait('!window.study.objectives.busy');
 await evaluate(`document.documentElement.dataset.theme='dark'`);await new Promise(r=>setTimeout(r,300));await capture('entry-dark');
 assert.equal(await evaluate(`(()=>{const r=document.querySelector('[data-learning=attach-material]').getBoundingClientRect();return r.width===44&&r.height===44;})()`),true,'attachment control is an exact rounded square from entry');
 assert.equal(await evaluate(`document.querySelector('[data-learning=reply-to]').textContent.trim()`),'','reply is an icon only');
 await click('attach-material');assert.equal(await evaluate('document.querySelector(".st-attach-menu").hidden'),false);await capture('attach-menu');
 await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});assert.equal(await evaluate('document.querySelector(".st-attach-menu").hidden'),true);
 await evaluate(`(async()=>{const {fs}=await import('/js/lib/filesystem.js');await fs.writeFile('/Documents/experience.txt','I noticed a longer shadow when the sun was low.',{mimeType:'text/plain'});})()`);
 await click('files-picker');await wait('!!document.querySelector("[data-learning=pick-material]")');await capture('file-picker');
 await evaluate(`(()=>{const search=document.querySelector('.st-files-dialog input');search.value='no-such-file';search.dispatchEvent(new Event('input',{bubbles:true}));})()`);
 assert.match(await evaluate('document.querySelector("[data-material-results]").textContent'),/No files match/);
 await evaluate(`(()=>{const search=document.querySelector('.st-files-dialog input');search.value='experience';search.dispatchEvent(new Event('input',{bubbles:true}));})()`);await click('pick-material');await wait('!window.study.objectives.busy && !document.querySelector(".st-files-dialog")');
 assert.equal(await evaluate('window.study.objectives.materialSession.files.length'),1,'can attach from Files before first message');
 await writeFile('/tmp/study-device-proof.txt','I watched the shadow change through the afternoon.');
 await call('Page.setInterceptFileChooserDialog',{enabled:true});await click('attach-material');await click('upload-device');
 const dom=await call('DOM.getDocument'),inputNode=await call('DOM.querySelector',{nodeId:dom.root.nodeId,selector:'.st-lesson-composer input[data-material-files]'});
 await call('DOM.setFileInputFiles',{nodeId:inputNode.nodeId,files:['/tmp/study-device-proof.txt']});await wait('!window.study.objectives.busy && window.study.objectives.materialSession.files.length===2');
 await evaluate(`document.querySelectorAll('.st-lesson-files [data-learning=remove-material]')[1].click()`);await wait('!window.study.objectives.busy && window.study.objectives.materialSession.files.length===1');
 await call('Page.setInterceptFileChooserDialog',{enabled:false});
 await evaluate(`window.rpcCalls=[];window.beforeRecoveryCalls=window.modelCalls;window.dropNextReply=true;window.lessonReply=JSON.stringify({blocks:[{type:'question',kind:'experience',text:'When do you notice your shadow changing?'}]});document.querySelector('[name=message]').value='I want to learn physics';document.querySelector('[data-learning-form=message]').requestSubmit()`);await wait('!window.study.objectives.busy && window.modelCalls===window.beforeRecoveryCalls+2');
 assert.equal(await evaluate('window.study.objectives.data.events.filter(e=>e.kind==="user").length'),1,'automatic stream recovery keeps exactly one learner message');
 assert.equal(await evaluate('window.study.objectives.data.events.filter(e=>e.reply_to).length'),1,'automatic stream recovery commits one complete reply');
 assert.equal(await evaluate('window.study.objectives.materialSession.files.length'),1,'entry attachments survive lesson creation');
 assert.ok(await evaluate('window.rpcCalls.length<=12'),'new lesson avoids redundant access/read round trips');
 await teachingTurn('I want to know how my movement works',{blocks:[{type:'text',text:'Think about reaching for a cup. Your brain can plan that movement and send signals through nerves that activate muscles in your arm. Some movements, such as reflexes, happen without conscious planning.'},{type:'question',kind:'prediction',text:'When you reach for a cup, what tells you whether your hand has reached it?'}]});
 assert.match(await evaluate('window.study.objectives.data.events.at(-1).body.text'),/brain can plan/,'specific goal receives a grounded explanation rather than another intake question');
 await evaluate(`document.querySelector('.st-lesson-menu').open=true`);await capture('lesson-options');
 await click('lesson-materials');await wait('!window.study.objectives.busy');await capture('materials');await click('back');await wait('!window.study.objectives.busy');
 await click('lesson-progress');await wait('!window.study.objectives.busy');await capture('lesson-progress');await click('back');await wait('!window.study.objectives.busy');
 await click('lesson-practice');await wait('!window.study.objectives.busy');await capture('practice-check');await click('back');await wait('!window.study.objectives.busy');
 await click('edit');await wait('!!document.querySelector("[data-learning-form=edit]") && !window.study.objectives.busy');await capture('edit');await click('back');await wait('!window.study.objectives.busy');
 await click('context-settings');await wait('!!document.querySelector("[data-learning-form=settings]") && !window.study.objectives.busy');await capture('personalization');await click('back');await wait('!window.study.objectives.busy');
 await click('import');await wait('!!document.querySelector("[data-import-text]") && !window.study.objectives.busy');await capture('import');
 await evaluate(`document.querySelector('[data-import-text]').value='## Knowledge\\n- I have used shadows to estimate the time.'`);await click('preview');await wait('!!document.querySelector("[data-import-entry]") && !window.study.objectives.busy');await capture('import-review');await click('back');await wait('!window.study.objectives.busy');
 await click('list');await wait('!!document.querySelector(".st-lesson-history[open]") && !window.study.objectives.busy');await capture('history');await click('open');await wait('!window.study.objectives.busy && !document.querySelector(".st-lesson-history")');
 await evaluate(`document.querySelector('[data-act=drawer]').click()`);await wait('window.study.el.dataset.drawer==="open"');await capture('navigation');assert.equal(await evaluate('document.querySelector(".st-main").inert'),true);
 await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});assert.equal(await evaluate('window.study.el.dataset.drawer'),'closed');assert.equal(await evaluate('document.querySelector(".st-main").inert'),false);
 await evaluate('window.study.showProgress({first:true})');await capture('progress');
 await evaluate(`window.study.openSession(window.study.store.blank('Practice review'),{first:true})`);await capture('practice');
 await evaluate(`document.querySelector('[data-act=composer-files-menu]').click()`);await wait('!!document.querySelector(".st-composer-attach .st-pop:not([hidden])")');await capture('practice-attachments');
 await evaluate(`document.querySelector('[data-mode=live]').click()`);await wait('window.study.session.mode==="live"');await capture('assistant-quiz');
 await evaluate(`document.querySelector('[data-mode=notes]').click()`);await wait('window.study.session.mode==="notes"');await capture('notes-empty');
 await evaluate(`window.study.addFiles([new File(['# Shadows\\nI noticed a longer shadow late in the afternoon.'], 'shadow-notes.md',{type:'text/markdown'})])`);await wait('!!document.querySelector(".st-reader p")');await capture('notes-reader');
 await evaluate(`document.querySelector('[data-act=note-explain-menu]').click()`);await wait('!!document.querySelector(".finder-context-menu")');await capture('notes-explain-menu');await evaluate(`(async()=>{const {closeContextMenu}=await import('/js/lib/context-menu.js');closeContextMenu({instant:true});document.querySelector('[data-act=insights-open]').click();})()`);await wait('document.querySelector(".st-notes").classList.contains("has-insights")');await capture('notes-insights');await evaluate(`document.querySelector('[data-act=insights-close]').click()`);
 await evaluate(`window.study.showObjectives()`);await wait('!window.study.objectives.busy');
 await evaluate(`document.documentElement.dataset.theme='light'`);await call('Emulation.setDeviceMetricsOverride',{width:1024,height:900,deviceScaleFactor:1,mobile:false});await capture('entry-desktop');

 // The main add button is an accessible choice of two existing session workflows.
 const rootClick=act=>evaluate(`document.querySelector('[data-act="${act}"]').click()`);
 await rootClick('create-menu');await wait('!document.querySelector(".st-create-menu").hidden');
 assert.deepEqual(await evaluate('[...document.querySelectorAll(".st-create-menu strong")].map(x=>x.textContent)'),['Learning Session','study session']);
 assert.equal(await evaluate('document.activeElement.dataset.act'),'new-lesson');
 await call('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowDown',code:'ArrowDown'});
 assert.equal(await evaluate('document.activeElement.dataset.act'),'new');
 await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});
 assert.equal(await evaluate('document.activeElement.dataset.act'),'create-menu');
 assert.equal(await evaluate('document.querySelector(".st-create-menu").hidden'),true);
 await rootClick('create-menu');await wait('!document.querySelector(".st-create-menu").hidden');await rootClick('new');await wait('window.study.view==="session"');
 assert.equal(await evaluate('window.study.session.title'),'Study session');
 assert.equal(await evaluate('getComputedStyle(document.querySelector(".st-modes")).display'),'flex','practice modes appear only after opening a study session');
 assert.equal(await evaluate('!!document.querySelector(".st-composer")'),true);
 await call('Emulation.setDeviceMetricsOverride',{width:320,height:844,deviceScaleFactor:1,mobile:true});
 await rootClick('drawer');await rootClick('create-menu');await wait('!document.querySelector(".st-create-menu").hidden');await capture('session-menu');
 assert.equal(await evaluate('(()=>{const r=document.querySelector(".st-create-menu").getBoundingClientRect();return r.left>=0&&r.right<=innerWidth;})()'),true);
 await rootClick('new-lesson');await wait('window.study.view==="objectives" && !window.study.objectives.busy && !!document.querySelector("[name=message]")');
 assert.equal(await evaluate('document.querySelector(".st-learning-prose").textContent.trim()'),'What would you like to learn?');
 assert.equal(await evaluate('getComputedStyle(document.querySelector(".st-modes")).display'),'none','practice tabs are hidden on lesson entry');
 assert.equal(await evaluate('!!document.querySelector("[data-learning=consent-yes]")'),false);

 // A slow first turn has visible activity at the reply position, then clean cancellation/retry.
 await evaluate(`window.holdModel=true;window.releaseModel=null;document.querySelector('[name=message]').value='Show me Python code that loops over two numbers and offer a practice check';document.querySelector('[data-learning-form=message]').requestSubmit()`);
 await wait('!!window.releaseModel && !!document.querySelector("[data-lesson-activity] .ast-glyph")');
 assert.match(await evaluate('document.querySelector("[data-lesson-activity]").textContent'),/Thinking/);
 assert.equal(await evaluate('document.querySelector("[data-learning-stop]").hidden'),false);
 assert.equal(await evaluate('document.querySelector(".st-lesson-recovery").hidden'),true,'retry is hidden while preparing a reply');
 assert.equal(await evaluate('window.study.objectives.data.events.some(e=>e.body.text.includes("Thinking…"))'),false,'activity is not saved as learning content');
 await capture('thinking');
 await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
 assert.equal(await evaluate('getComputedStyle(document.querySelector("[data-lesson-activity] .ast-glyph-ring")).display'),'none');
 await call('Emulation.setEmulatedMedia',{features:[]});
 await evaluate('document.querySelector("[data-learning-stop]").click()');
 await wait('!window.study.objectives.busy');
 assert.equal(await evaluate('!!document.querySelector("[data-lesson-activity]")'),false,'Stop removes activity');
 assert.match(await evaluate('document.querySelector("[data-learning-status]").textContent'),/Reply stopped/);
 assert.equal(await evaluate('!!document.querySelector("[data-learning=resume-reply]")'),true);

 const sampleCode='for n in range(2):\n    print("<script>bad()</script>", n)';
 const richReply={blocks:[{type:'text',text:'A loop repeats an action. Here is a short example.'},{type:'code',title:'Repeat a print',language:'python',code:sampleCode},{type:'assessment',title:'Try a loop prediction',format:'mcq',prompt:'Predict a short Python loop’s output'}]};
 await evaluate(`window.holdModel=false;window.lessonReply=${JSON.stringify(JSON.stringify(richReply))};window.beforeContentCalls=window.modelCalls`);
 await click('resume-reply');await wait('!window.study.objectives.busy && !!document.querySelector(".st-test-offer")');
 assert.equal(await evaluate('window.modelCalls'),await evaluate('window.beforeContentCalls+1'));
 assert.equal(await evaluate('!!document.querySelector("[data-lesson-activity]")'),false,'completion removes activity');
 assert.equal(await evaluate('document.querySelector(".st-lesson-code pre code").textContent.trimEnd()'),sampleCode.replaceAll('\\n','\n'));
 assert.equal(await evaluate('document.querySelectorAll(".st-lesson-code script").length'),0);
 await evaluate(`Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.copiedStudyCode=text;}}});document.querySelector('.st-lesson-code [data-md-copy]').click()`);
 await wait('typeof window.copiedStudyCode==="string"');assert.equal(await evaluate('window.copiedStudyCode.trimEnd()'),sampleCode.replaceAll('\\n','\n'));
 assert.equal(await evaluate('window.study.objectives.data.assessments.length'),0,'an offer alone does not generate a test');
 await capture('rich-code');
 const quiz={title:'Python prediction',questions:[{q:'Predict the output:\n\n```python\nfor n in range(2):\n    print(n)\n```',choices:['0 then 1','1 then 2'],answer:0,topic:'Python loops',explanation:'range starts at zero and excludes its endpoint.'}]};
 await evaluate(`window.lessonReply=${JSON.stringify(JSON.stringify(quiz))};window.holdModel=true;window.releaseModel=null;window.beforeTestCalls=window.modelCalls`);
 await click('start-test');await wait('!!window.releaseModel && !!document.querySelector("[data-lesson-activity]")');
 assert.match(await evaluate('document.querySelector("[data-lesson-activity]").textContent'),/Preparing a practice check/);
 await evaluate('window.releaseModel()');await wait('!window.study.objectives.busy && !!document.querySelector("[data-assessment-id]")');
 assert.equal(await evaluate('window.study.objectives.data.assessments.length'),1);
 assert.equal(await evaluate('window.study.objectives.data.assessments[0].questions[0].answer'),undefined,'saved answer key is not in the unsubmitted test');
 assert.equal(await evaluate('!!document.querySelector(".st-assessment-prompt pre code")'),true,'question code renders as code');
 assert.equal(await evaluate('!!document.querySelector("[data-lesson-activity]")'),false);
 await capture('inline-test');
 await click('start-test');await wait('!window.study.objectives.busy');
 assert.equal(await evaluate('window.modelCalls'),await evaluate('window.beforeTestCalls+1'),'View test reopens the saved test without generating again');
 const offerLesson=await evaluate('window.study.objectives.data.objective.id');
 await evaluate(`window.study.objectives.open(${JSON.stringify(offerLesson)})`);
 assert.equal(await evaluate('document.querySelector("[data-learning=start-test]").textContent'),'View test','offer identity survives reopening');
 assert.equal(await evaluate('window.study.objectives.data.assessments.length'),1);
 await evaluate(`window.failModel=true;document.querySelector('[name=message]').value='Explain this Python loop again';document.querySelector('[data-learning-form=message]').requestSubmit()`);
 await wait('!window.study.objectives.busy && document.querySelector("[data-learning-status]").textContent.includes("Unavailable test model")');
 assert.equal(await evaluate('!!document.querySelector("[data-lesson-activity]")'),false,'failure removes activity and leaves a retry');
 assert.equal(await evaluate('!!document.querySelector("[data-learning=resume-reply]")'),true);
 await evaluate('window.failModel=false');
 // Real protected-catalog handoff keeps the opening chat simple and binds actual outcomes.
 const openCourse=async(courseId='bu-sen313',reply={blocks:[{type:'text',text:'An app can show a saved screen even when its network connection is lost.'}]})=>{
  await evaluate(`window.lessonReply=${JSON.stringify(JSON.stringify(reply))};window.beforeCourseCalls=window.modelCalls;window.rpcCalls=[]`);
  await evaluate(`window.study.showCurriculum()`);await wait('!!document.querySelector("[data-study-filter=level]")');
  await evaluate(`(()=>{const level=document.querySelector('[data-study-filter=level]');level.value='300';level.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('[data-study=course][data-value='+${JSON.stringify(courseId)}+']').click()})()`);
  await wait('!!document.querySelector("[data-study=learn-adaptively]")');
  await evaluate(`document.querySelector('[data-study=learn-adaptively]').click()`);await wait('window.study.view==="objectives" && !window.study.objectives.busy');
  assert.equal(await evaluate('window.modelCalls'),await evaluate('window.beforeCourseCalls+1'),'course selection generates exactly one opening without another learner message');
  assert.equal(await evaluate('window.study.objectives.data.events.filter(e=>e.kind==="user").length'),1);
  assert.equal(await evaluate('window.study.objectives.data.events.find(e=>e.kind==="user").body.courseSelection.course'),courseId);
  assert.doesNotMatch(await evaluate('document.querySelector(".st-learning-thread").textContent'),/What would you like to learn/);
 };
 const mobileMap={subject:'Mobile Application Development',concepts:[{id:'state',title:'Local state and network delivery',prerequisites:[]}]};
 const mobileProbe={type:'question',kind:'prediction',concept:'state',text:'What would determine whether you can still edit a saved list after the connection is lost?'};
 await openCourse('bu-sen313',{blocks:[{type:'text',text:'An app may keep showing a saved list after its connection drops.'},mobileProbe],teaching:{knowledgeMap:mobileMap,focus:'state',introduced:true,addressedOutcomes:['bu-sen313-o1']}});
 assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.strategy'),'establish-starting-point');
 assert.equal(await evaluate('document.querySelectorAll("[data-learning=answer-choice]").length'),0,'no compulsory topic selection buttons');
 assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.teachingState.curriculum.outcomeIds.length'),6);
 assert.equal(await evaluate('window.study.objectives.data.objective.outcomes.length'),6);
 assert.equal(await evaluate('window.rpcCalls.includes("study_objectives")'),false,'declined former context does not read other lessons');
 assert.match(await evaluate('JSON.stringify(window.prompts.at(-1))'),/Mobile Application Development/);
 await teachingTurn("I don't know what allows that.",{blocks:[{type:'text',text:'A saved list is stored on the device. Editing it locally and sending the change to a server are separate operations.'},mobileProbe],teaching:{focus:'state',introduced:true}});
 assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.strategy'),'repair-understanding');
 assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.teachingState.pending'),null);
 await teachingTurn('Just explain what happens when the connection returns.',{blocks:[{type:'text',text:'The app can send queued edits. If another device changed the same item, the application needs a rule for resolving the conflict.'},mobileProbe],teaching:{focus:'state',introduced:true}});
 assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.strategy'),'explain-on-request');
 assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.teachingState.pending'),null);
 await evaluate(`window.mobileObjective=window.study.objectives.data.objective.id;window.study.objectives.open(window.mobileObjective)`);
 assert.equal(await evaluate('window.study.objectives.course.ref.course'),'bu-sen313','selected curriculum survives reopening');
 // A prior project is retrieved as a claim, never silently promoted to mastery.
 await evaluate(`(async()=>{const {studyRpc}=await import('/js/lib/study/access.js');const settings=await studyRpc('study_context_read');await studyRpc('study_context_settings',{p_data:{...settings.settings,formerContext:true}});const objective=crypto.randomUUID(),session=crypto.randomUUID();await studyRpc('study_objective_save',{p_id:objective,p_title:'React and Redux web development'});await studyRpc('study_session_begin',{p_objective:objective,p_session:session});await studyRpc('study_message',{p_session:session,p_id:crypto.randomUUID(),p_role:'user',p_body:{text:'I build React websites and maintain a Redux project.'}});})()`);
 await openCourse('bu-sen313',{blocks:[{type:'text',text:'Your React work offers a useful comparison: changing local screen state and sending a request are separate operations.'},mobileProbe],teaching:{knowledgeMap:mobileMap,focus:'state',introduced:true}});
 assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.strategy'),'bridge-prior-experience');
 assert.equal(await evaluate('window.study.objectives.context.selected.some(c=>c.source==="study history" && c.text.includes("React websites"))'),true);
 assert.equal(await evaluate('Object.values(window.study.objectives.data.events.at(-1).body.teachingState.coverage).some(c=>c.understanding==="reasoned")'),false);
 const advancedMobile='I would queue edits locally because delivery is separate from screen state, then reconcile conflicts when the connection returns.';
 await teachingTurn(advancedMobile,{blocks:[{type:'text',text:'Separating local state from network delivery makes offline edits possible.'},{...mobileProbe,text:'How could simultaneous edits on two offline devices conflict?',kind:'transfer'}],teaching:{focus:'state',observation:{concept:'state',kind:'reasoned',quote:advancedMobile}}});
 assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.responseMove'),'deepen-understanding');
 const echo='Separating local state from network delivery makes offline edits possible.';
 for(let i=0;i<3;i++){
  await teachingTurn(echo,{blocks:[{type:'text',text:echo},{...mobileProbe,text:'How would you merge different edits to the same item?',kind:'transfer'}],teaching:{focus:'state',observation:{concept:'state',kind:'reasoned',quote:echo}}});
  assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.teachingState.coverage.state.understanding'),'recall');
  assert.notEqual(await evaluate('window.study.objectives.data.events.at(-1).body.teachingState.assistance'),'independent');
 }
 console.log('PASS: protected course-to-chat handoff, actual syllabus binding/reopen, consent-aware prior project retrieval, different starting moves and one request per teaching turn');
 // The same protected database course and same probe must support contrasting learner evidence.
 await evaluate(`(async()=>{const {studyRpc}=await import('/js/lib/study/access.js');const saved=await studyRpc('study_context_read');await studyRpc('study_context_settings',{p_data:{...saved.settings,formerContext:false}})})()`);
 const diagnosticMap={subject:'Database design',concepts:[{id:'identity',title:'Identity and descriptions',prerequisites:[]}]};
 const diagnosticQuestion={type:'question',kind:'understanding',concept:'identity',text:'How would you link borrowing records to a book so its title can change?',diagnostic:{target:'identity',task:'solve',reveals:'Stable identity versus mutable descriptions.',accessible:'Only the supplied book, title change and borrowing records.',alternatives:['Copy titles: investigate redundant updates.','Stable reference: investigate relationship integrity.']}};
 const diagnosticCases=[
  {input:"I don't know how to link the records.",kind:'reasoned',expected:null,feedback:'Start with one book record and one loan record. A stable reference connects them even when the title changes.'},
  {input:"I'm not sure, but I would keep the borrowing records together because then I could find them.",kind:'partial',expected:'partial',feedback:'Keeping loans together helps retrieval. The missing link is identifying the same book when its title changes.'},
  {input:'I would copy the title into every loan because the title itself should be the connection.',kind:'misconception',expected:'misconception',feedback:'A copied title can fall out of sync. Keep the title with the book and use a stable identifier to connect each loan.'},
  {input:'I would assign an immutable book identifier and reference it from loans so a title edit changes one record and an integrity constraint prevents missing links.',kind:'reasoned',expected:'reasoned',feedback:'You separated stable identity from the description. We can now examine concurrent edits and integrity constraints.'},
 ];
 for(const sample of diagnosticCases){
  await openCourse('bu-csc333',{blocks:[{type:'orientation',text:'A library corrects a book title. Existing borrowing records must still point to the same book.'},diagnosticQuestion],teaching:{knowledgeMap:diagnosticMap,focus:'identity'}});
  assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.teachingState.pending.diagnostic.task'),'solve');
  assert.doesNotMatch(await evaluate('document.querySelector(".st-learning-thread").textContent'),/investigate redundant updates|Stable identity versus mutable/);
  await teachingTurn(sample.input,{blocks:[{type:'text',text:sample.feedback}],teaching:{focus:'identity',introduced:true,observation:{concept:'identity',kind:sample.kind,quote:sample.input}}});
  assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.teachingState.coverage.identity.understanding||null'),sample.expected);
  assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.text'),sample.feedback);
  await evaluate('window.study.objectives.open(window.study.objectives.data.objective.id)');
  assert.equal(await evaluate('window.study.objectives.course.ref.course'),'bu-csc333');
  assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.teachingState.coverage.identity.understanding||null'),sample.expected,'diagnostic evidence survives real database reopening');
  await teachingTurn('Continue',{blocks:[{type:'text',text:sample.feedback}]});
  assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.strategy'),'resume-thread');
  assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.teachingState.coverage.identity.understanding||null'),sample.expected);
  assert.equal(await evaluate('window.study.objectives.course.outlineAvailable'),false,'database catalog has no detailed outline; none is invented');
 }
 console.log('PASS: same database-course probe, contrasting unknown/partial/incorrect/advanced reasoning, hidden question intent, one generation per turn and persisted evidence');

 const mlMap={subject:'Introduction to Machine Learning',concepts:[{id:'generalization',title:'Learning from examples and generalizing',prerequisites:[]}]};
 const mlQuestion={type:'question',kind:'prediction',concept:'generalization',text:'If the filter only learned from one sender’s messages, what might change with messages from other people?'};
 const mlOpening={blocks:[{type:'text',text:'A spam filter can learn from messages people have labelled as spam or legitimate.'},mlQuestion],teaching:{knowledgeMap:mlMap,focus:'generalization',introduced:true,addressedOutcomes:['bu-cos325-o1']}};
 await openCourse('bu-cos325',mlOpening);
 assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.strategy'),'establish-starting-point');
 assert.equal(await evaluate('window.study.objectives.data.objective.outcomes.length'),5);
 const mlWrong='It would always be correct because it already memorized the messages it was given.';
 await teachingTurn(mlWrong,{blocks:[{type:'text',text:'Memorizing those messages does not ensure correct predictions on new ones. A filter may learn a sender’s writing habits instead of patterns related to spam.'},{...mlQuestion,text:'How could we check its predictions on messages it has not seen?',kind:'application'}],teaching:{focus:'generalization',observation:{concept:'generalization',kind:'misconception',quote:mlWrong}}});
 assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.responseMove'),'correct-misconception');
 await teachingTurn('Stop asking questions. Explain the comparison.',{blocks:[{type:'text',text:'Set aside labelled messages before training. Comparing predictions with their labels tests performance on examples the filter could not memorize during training.'},mlQuestion],teaching:{focus:'generalization',introduced:true}});
 assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.teachingState.pending'),null);
 assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.teachingState.coverage.generalization.misconception'),true);
 const mlLesson=await evaluate('window.study.objectives.data.objective.id'),callsBeforeTopics=await evaluate('window.modelCalls');
 await click('course-topics');await wait('!!document.querySelector("[data-learning=course-topic]") && !window.study.objectives.busy');
 assert.equal(await evaluate('document.querySelectorAll("[data-learning=course-topic]").length'),5);
 assert.equal(await evaluate('window.modelCalls'),callsBeforeTopics,'optional navigation has no model cost');
 for(const width of [320,390,1024]){
  await call('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<768});
  assert.equal(await evaluate('(()=>{const d=document.querySelector(".st-course-topics");return d.scrollWidth<=d.clientWidth})()'),true,'course objectives fit '+width);
  assert.equal(await evaluate('[...document.querySelectorAll("[data-learning=course-topic]")].every(b=>b.scrollHeight<=b.clientHeight && b.getBoundingClientRect().height>=44)'),true,'objectives wrap without clipping');
 }

 await evaluate(`window.lessonReply=${JSON.stringify(JSON.stringify({blocks:[{type:'text',text:'Comparing performance across datasets helps expose problems in the data used for training.'}]}))};document.querySelector('[data-learning=course-topic]').click()`);
 await wait('!window.study.objectives.busy && !document.querySelector("dialog[open]")');
 assert.equal(await evaluate('window.modelCalls'),callsBeforeTopics+1);
 assert.equal(await evaluate('window.study.objectives.data.objective.id'),mlLesson,'topic navigation stays in the same lesson');
 assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.strategy'),'explain-on-request');
 // A failed first generation retains the action and protected version across a fresh manager.
 await evaluate('window.failModel=true');await openCourse('bu-cos325',mlOpening);
 const interrupted=await evaluate('window.study.objectives.data.objective.id');
 assert.equal(await evaluate('!!document.querySelector("[data-learning=resume-reply]")'),true);
 await evaluate(`(async()=>{window.failModel=false;await window.study.showObjectives();await window.study.objectives.open(${JSON.stringify(interrupted)})})()`);
 assert.equal(await evaluate('window.study.objectives.course.ref.course'),'bu-cos325');
 const retryCount=await evaluate('window.modelCalls');await click('resume-reply');await wait('!window.study.objectives.busy && !document.querySelector("[data-learning=resume-reply]")');
 assert.equal(await evaluate('window.modelCalls'),retryCount+1);
 assert.equal(await evaluate('window.study.objectives.data.events.filter(e=>e.kind==="user").length'),1);
 await teachingTurn('Resume',{blocks:[{type:'text',text:'We were considering whether examples from one sender prepare the filter for messages from other people.'},mlQuestion]});
 assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.strategy'),'resume-thread');
 assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.teachingState.pending.concept'),'generalization');
 const beforeConsent=await evaluate('window.modelCalls');
 await evaluate(`(async()=>{window.selectedCourseRef=window.study.objectives.course.ref;const {studyRpc}=await import('/js/lib/study/access.js');const c=await studyRpc('study_context_read');await studyRpc('study_context_settings',{p_data:{...c.settings,consentAcknowledged:false}});await window.study.showObjectives({courseRef:window.selectedCourseRef});})()`);
 assert.equal(await evaluate('!!document.querySelector("[data-learning=consent-no]")'),true);
 assert.equal(await evaluate('window.modelCalls'),beforeConsent,'course selection waits for the existing first-use consent choice');
 await click('consent-no');await wait('!window.study.objectives.busy && !!window.study.objectives.data');
 assert.equal(await evaluate('window.modelCalls'),beforeConsent+1);
 assert.equal(await evaluate('window.study.objectives.course.ref.course'),'bu-cos325','course selection survives the consent screen');
 assert.equal(await evaluate('window.study.objectives.context.settings.formerContext'),false);
 const beforeNewChat=await evaluate('window.modelCalls'),oldSession=await evaluate('window.study.objectives.currentSession');
 await click('new-session');await wait('!window.study.objectives.busy');
 assert.notEqual(await evaluate('window.study.objectives.currentSession'),oldSession);
 assert.equal(await evaluate('window.modelCalls'),beforeNewChat,'opening a separate blank chat does not silently generate another lesson');
 assert.equal(await evaluate('document.querySelectorAll("[data-message-id]").length'),1,'a new blank chat retains its initial invitation');
 const currentDescription=await evaluate('window.study.objectives.describe()');
 assert.equal(currentDescription.recentMessages.length,1,'declined former context excludes the previous chat from Assistant context');
 console.log('PASS: immediate ML teaching, misconception-specific feedback, frustration, optional objectives without intake, failed course-entry retry and interrupted-session continuity');

 // A prerequisite bridge persists through the same protected event RPCs. Its
 // method evidence is tied to the actual checkpoint, not an imported preference.
 const optimizationMap={subject:'Optimization',concepts:[{id:'derivatives',title:'Derivatives',prerequisites:[]},{id:'gradient',title:'Gradient descent',prerequisites:['derivatives']}]};
 await teachingTurn('Explain gradient descent',{blocks:[{type:'text',text:'A parameter update should reduce the prediction error.'}],teaching:{knowledgeMap:optimizationMap,focus:'gradient',method:'direct-explanation',introduced:true}});
 await teachingTurn("I don't understand derivatives",{blocks:[{type:'text',text:'A derivative describes how one quantity changes locally as another changes.'}],teaching:{focus:'derivatives',method:'visual-demonstration',introduced:true,bridge:{target:'gradient',prerequisite:'derivatives'}}});
 const bridgeObjective=await evaluate('window.study.objectives.data.objective.id');
 await evaluate(`window.study.objectives.open(${JSON.stringify(bridgeObjective)})`);
 assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.teachingState.bridge.target'),'gradient');
 await teachingTurn('Try a practice question',{blocks:[{type:'question',kind:'prediction',concept:'derivatives',text:'A curve falls as its input increases. What sign does its slope have?'}],teaching:{focus:'derivatives',method:'guided-problem'}});
 const slopeAnswer='The slope would be negative because the output becomes smaller as the input increases.';
 await teachingTurn(slopeAnswer,{blocks:[{type:'text',text:'That connects the slope sign to the local change.'}],teaching:{focus:'derivatives',method:'direct-explanation',observation:{concept:'derivatives',kind:'reasoned',quote:slopeAnswer}}});
 assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.teachingState.coverage.derivatives.evidence.at(-1).method'),'guided-problem');
 await evaluate(`window.study.objectives.open(${JSON.stringify(bridgeObjective)})`);
 await teachingTurn('Continue',{blocks:[{type:'text',text:'For gradient descent, use the local slope to choose a direction that reduces the loss.'}],teaching:{focus:'gradient',method:'worked-example'}});
 assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.strategy'),'return-to-goal');
 assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.teachingState.bridge'),null);
 assert.equal(await evaluate('JSON.stringify(window.prompts.at(-1)).includes("methodHistory")'),true);
 await teachingTurn('Try a different approach',{blocks:[{type:'text',text:'Compare two nearby parameter values and their losses before choosing a direction.'}],teaching:{focus:'gradient',method:'comparison'}});
 assert.equal(await evaluate('window.study.objectives.data.events.at(-1).body.strategy'),'change-approach');
 console.log('PASS: persisted prerequisite bridge, resumed target, checkpoint-linked method evidence and adaptive method change');

 await evaluate('window.allowed=false');assert.equal(await evaluate('(async()=>{try{await window.study.objectives.describe();return false;}catch{return true;}})()'),true);
 assert.deepEqual(errors,[]);
 console.log('PASS: real database objective/session continuity, import review/upload/consent, personalized model request, material references, assessment identity/submission, failure recovery, revoked access and mobile layouts');
}finally{await evaluate('window.study?.destroy()').catch(()=>{});ws.close();await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(()=>{});await new Promise(r=>api.close(r));await db.close();}
