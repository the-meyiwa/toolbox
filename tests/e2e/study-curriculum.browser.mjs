import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import WebSocket from 'ws';
const base=process.env.MOBILE_BASE_URL||'http://127.0.0.1:3001',port=process.env.MOBILE_CDP_PORT||9237;
const bundle=JSON.parse(await readFile('study-content/software-engineering/curriculum.json','utf8'));
const course=bundle.courses.find(c=>c.code==='COS201');
const lesson=JSON.parse(await readFile(`study-content/software-engineering/${course.modules[0].lessons[0].file}`,'utf8'));
const publicLesson={...lesson,questions:lesson.questions.map(({answer,accepted,feedback,rubric,...q})=>q)};
const mathCourse=bundle.courses.find(c=>c.code==='MTH201');
const mathFull=JSON.parse(await readFile(`study-content/software-engineering/${mathCourse.modules[0].lessons[0].file}`,'utf8'));
const mathLesson={...mathFull,questions:mathFull.questions.map(({answer,accepted,feedback,rubric,...q})=>q)};
const catalog=[{id:'fixture-version',metadata:{...bundle,courses:undefined},status:'needs_review',courses:bundle.courses}];
const target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json();
const ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise(r=>ws.once('open',r));
let seq=0;const pending=new Map();ws.on('message',raw=>{const m=JSON.parse(raw);if(m.id){const job=pending.get(m.id);pending.delete(m.id);m.error?job.reject(Error(m.error.message)):job.resolve(m.result);}});
const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
const wait=async expr=>{for(let i=0;i<150;i++){if(await evaluate(expr))return;await new Promise(r=>setTimeout(r,100));}throw Error('Timed out: '+expr);};
try {
 await call('Page.enable');await call('Page.navigate',{url:base+'/tests/e2e/fixtures/storage-harness.html'});await new Promise(r=>setTimeout(r,800));
 await evaluate(`window.fixture=${JSON.stringify({catalog,lesson:publicLesson,mathLesson,question:lesson.questions[0]})}`);
 await evaluate(`(async()=>{
  document.head.insertAdjacentHTML('beforeend','<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/css/style.css"><link rel="stylesheet" href="/css/study.css">');
  document.body.innerHTML='<div id="study-fixture"></div>';
  document.body.style.margin='0';
  localStorage.setItem('toolbox_supabase_session',JSON.stringify({id:'study-fixture-user',email:'learner@actual.dev',token:'fixture.session.token'}));
  localStorage.setItem('toolbox_storage_mode','local');
  window.allowed=true;window.attempts=[];window.position=null;
  const realFetch=window.fetch;
  window.fetch=async(input,options={})=>{
   const url=String(input),name=url.split('/rpc/')[1];
   if(!name)return realFetch(input,options);
   if(!window.allowed)return Response.json({message:'Study access is required.'},{status:403});
   const p=JSON.parse(options.body||'{}');
   if(name==='study_access')return Response.json({authorized:true});
   if(name==='study_catalog')return Response.json(window.fixture.catalog);
   if(name==='study_progress')return Response.json({attempts:window.attempts,position:window.position});
   if(name==='study_lesson')return Response.json(p.p_lesson===window.fixture.mathLesson.id?window.fixture.mathLesson:window.fixture.lesson);
   if(name==='study_position'){window.position={lesson_id:p.p_lesson,section_id:p.p_section};return new Response(null,{status:204});}
   if(name==='study_answer'){
    const correct=p.p_response===window.fixture.question.answer;
    window.attempts.push({id:p.p_attempt,questionId:p.p_question,lessonId:p.p_lesson,correct,at:new Date().toISOString(),response:p.p_response,feedback:{feedback:window.fixture.question.feedback}});
    return Response.json({correct,method:'deterministic',feedback:window.fixture.question.feedback});
   }
   if(name==='study_review')return Response.json(window.fixture.lesson.questions.map(question=>({lessonId:window.fixture.lesson.id,question})));
   return Response.json({});
  };
  const {default:Study}=await import('/js/tools/study.js');window.study=Object.create(Study);
  await window.study.render(document.querySelector('#study-fixture'));
  await window.study.showCurriculum();
 })()`);
 await wait('!!document.querySelector("[data-study-results]")');
 for(const width of [320,390,1024]){
  await call('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<768});
  assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true,`catalog fits ${width}`);
 }
 await evaluate(`document.querySelector('[data-study="course"][data-value="cos201"]').click()`);
 await wait(`!!document.querySelector('[data-study="lesson"]')`);
 await evaluate(`document.querySelector('[data-study="lesson"]').click()`);
 await wait('!!document.querySelector("[data-code]")');
 await evaluate(`document.querySelector('[data-study="run"]').click()`);
 await wait(`document.querySelector('[data-code-output]').textContent.includes('Execution finished')`);
 assert.match(await evaluate(`document.querySelector('[data-code-output]').textContent`),/13/);
 await evaluate(`document.querySelector('input[type="radio"][value="1"]').checked=true;document.querySelector('[data-study-question]').requestSubmit()`);
 await wait(`document.querySelector('[data-feedback]').textContent.includes('Correct.')`);
 await evaluate(`document.querySelector('[data-study="position"]').click()`);
 await wait(`window.position?.section_id==='background'`);
 for(const width of [320,390,1024]){
  await call('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<768});
  assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true,`reader fits ${width}`);
 }
 await evaluate(`(async()=>{await window.study.showCurriculum();document.querySelector('[data-study="resume"]').click()})()`);
 await wait('!!document.querySelector("[data-code]")');
 assert.equal(await evaluate('window.attempts.length'),1);
 assert.equal(await evaluate(`document.querySelector('.st-curr-reader').textContent.includes('Review your last attempt')`),true);
 await evaluate(`window.study.curriculum.openLesson(window.fixture.mathLesson.id)`);
 await wait('!!document.querySelector("[data-study=plot]")');
 await evaluate(`document.querySelector('[data-study=plot]').click()`);
 await wait(`!!document.querySelector('[data-plot] canvas') && document.querySelector('[data-plot-values]').textContent.includes('x=3:')`);
 assert.match(await evaluate(`document.querySelector('[data-plot-values]').textContent`),/x=3: x\^2 = 9/);
 console.log('PASS: existing math engine renders the editable function and tangent comparison');
 // Cached UI hints deliberately allow Study; the actual RPC denial must still stop tools/context.
 const privateChecks=await evaluate(`(async()=>{
   const {setToolGate,BY_ID}=await import('/js/registry/index.js');setToolGate(()=>true);
   const {executeStudyTool}=await import('/js/lib/study/assistant.js');
   const {setContextSource,collectContext}=await import('/js/lib/assistant-context.js');
   setContextSource(()=>({page:'tool',tool:BY_ID.get('study'),instance:window.study,root:document.querySelector('#study-fixture')}));
   const authorized=await executeStudyTool('study_session_info',{});
   if(authorized.status!=='success'||authorized.view!=='curriculum')throw Error('Authorized context unavailable');
   const matches=await executeStudyTool('study_curriculum_search',{query:'COS201',level:200});
   if(matches.total!==1)throw Error('Authorized curriculum search failed');
   const opened=await executeStudyTool('study_open_lesson',{version:'fixture-version',lesson:window.fixture.lesson.id});
   if(!opened.shown)throw Error('Authorized lesson opening failed');
   document.querySelector('[data-study="course"][data-value="cos201"]').click();
   await new Promise(r=>setTimeout(r,100));
   document.querySelector('[data-study="review-course"]').click();
   await new Promise(r=>setTimeout(r,100));
   if(document.querySelectorAll('[data-study-question]').length!==3)throw Error('Course review failed');
   const quiz=await executeStudyTool('study_create_quiz',{title:'Existing session workflow',questions:[{q:'2 + 2?',choices:['3','4'],answer:1,explanation:'Two pairs give four.',topic:'Arithmetic'}]});
   if(quiz.status!=='success'||window.study.view!=='session')throw Error('Existing quiz workflow failed');
   const session=await window.study.store.get(window.study.session.id);
   if(session.quizzes.length!==1)throw Error('Existing session was not persisted');
   const note=await window.study.store.addFile(window.study.session,{name:'original.txt',type:'text/plain',size:40,text:'An object has identity, state and behaviour.'});
   if(!(await window.study.store.readFile(note.id)).text.includes('identity'))throw Error('Existing note persistence failed');
   window.allowed=false;
   const denied=await executeStudyTool('study_session_info',{}),context=await collectContext();
   return {denied:denied.status,context};
 })()`);
 assert.equal(privateChecks.denied,'error');assert.equal(privateChecks.context,null);
 await evaluate(`window.study.onStudyVisibility()`); // visibility may be hidden; explicitly simulate account change as well.
 await evaluate(`localStorage.setItem('toolbox_supabase_session',JSON.stringify({id:'another-user',token:'another.session.token'}));window.dispatchEvent(new CustomEvent('toolbox:authchange'))`);
 await wait(`document.querySelector('#study-fixture').textContent.includes('Study is locked')`);
 assert.equal(await evaluate(`document.querySelector('#study-fixture').textContent.includes('Variables, state')`),false);
 console.log('PASS: authorized reader, executable example, assessment, resume, 320/390/1024 layouts, revoked assistant/context, account isolation');
 // The protected source directory must not be readable even on the development server.
 for(const path of ['/study-content/software-engineering/curriculum.json','/study-content/software-engineering/authoring.mjs','/scripts/study-build-lessons.mjs','/scripts/study-extract.py']) {
  const response=await fetch(base+path);assert.equal(response.status,403,path);
 }
 console.log('PASS: private curriculum files are denied by Vite');
} finally {await evaluate('window.study?.destroy()').catch(()=>{});ws.close();await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`);}
