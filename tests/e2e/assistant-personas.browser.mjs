import WebSocket from 'ws';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
const port=process.env.MOBILE_CDP_PORT||9237,base=process.env.MOBILE_BASE_URL||'http://127.0.0.1:3001';
const target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json(),socket=new WebSocket(target.webSocketDebuggerUrl);
await new Promise(resolve=>socket.once('open',resolve));let serial=0;const pending=new Map(),errors=[];
socket.on('message',raw=>{const m=JSON.parse(raw);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);});
const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++serial;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}));});
const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
const wait=async expression=>{for(let n=0;n<150;n++){if(await evaluate(expression))return;await new Promise(r=>setTimeout(r,100));}throw Error('Timed out: '+expression);};
const ids=['zero-shot-executor','socratic-debugger','empathetic-de-escalator','cynical-advocate','guardrail-bureaucrat'];
const names=['Zero-Shot Executor','Socratic Debugger','Empathetic De-escalator','Cynical Advocate','Guardrail Bureaucrat'];
try{
 await call('Page.enable');await call('Runtime.enable');await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
 await call('Page.navigate',{url:base+'/tests/e2e/fixtures/storage-harness.html'});await new Promise(r=>setTimeout(r,500));
 await evaluate(`(async()=>{
 localStorage.setItem('toolbox_supabase_session',JSON.stringify({id:'persona-fixture',token:'fixture-only',email:'persona@example.invalid'}));
 localStorage.setItem('toolbox_settings',JSON.stringify({assistantPersona:'cr7.jpg',profilePicture:'messi.jpg',assistantLearns:false}));
 await new Promise((resolve,reject)=>{const link=document.createElement('link');link.rel='stylesheet';link.href='/css/style.css';link.onload=resolve;link.onerror=reject;document.head.append(link);});document.body.style.margin='0';
 const original=fetch;window.requests=[];
 window.fetch=async(input,options={})=>{const url=String(input);if(url.includes('/api/assistant/v2/chat')){requests.push(JSON.parse(options.body));return new Response('data: '+JSON.stringify({choices:[{delta:{content:'Fixture reply.'},finish_reason:'stop'}]})+'\\n\\ndata: [DONE]\\n\\n',{headers:{'content-type':'text/event-stream'}});}if(url.includes('/api/'))return Response.json({});if(/^https?:/.test(url)&&!url.startsWith(location.origin))return Response.json({},{status:503});return original(input,options);};
 window.preferences=await import('/js/lib/settings.js');window.settingsUI=await import('/js/lib/settings-ui.js');window.engine=await import('/js/lib/ai-provider.js');settingsUI.openSettings('assistant');
 })()`);
 await wait('document.querySelectorAll("[data-persona]").length===5');
 assert.equal(await evaluate('getComputedStyle(document.querySelector(".stg-persona")).display'),'flex','layout checks use loaded production styles');
 assert.equal(await evaluate('["ai-learns","ai-popup","ai-new-tab"].every(id=>!!document.getElementById(id))'),true,'existing Assistant controls remain available');
 assert.deepEqual(await evaluate('[...document.querySelectorAll(".stg-persona-name")].map(x=>x.textContent)'),names);
 assert.equal(await evaluate('preferences.getSettings().assistantPersona'),ids[0]);
 assert.equal(await evaluate('JSON.parse(localStorage.getItem("toolbox_settings")).assistantPersona'),ids[0]);
 assert.equal(await evaluate('preferences.getSettings().profilePicture'),'messi.jpg');
 assert.equal(await evaluate('document.querySelectorAll(".stg-persona img").length'),0,'no avatar-based personality remains');
 await evaluate('document.querySelector("[data-persona=zero-shot-executor]").focus()');
 await call('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowDown',code:'ArrowDown'});
 assert.equal(await evaluate('document.activeElement.dataset.persona'),ids[1]);
 assert.equal(await evaluate('preferences.getSettings().assistantPersona'),ids[1]);
 assert.equal(await evaluate('document.querySelectorAll("[data-persona][aria-checked=true]").length'),1);
 await call('Input.dispatchKeyEvent',{type:'keyDown',key:'End',code:'End'});assert.equal(await evaluate('preferences.getSettings().assistantPersona'),ids[4]);
 await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Home',code:'Home'});assert.equal(await evaluate('preferences.getSettings().assistantPersona'),ids[0]);
 for(const width of [320,390,1024])for(const theme of ['light','dark']){
  await call('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<768});await evaluate(`document.documentElement.dataset.theme=${JSON.stringify(theme)}`);
  assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true,`${width} ${theme} page fits`);
  assert.equal(await evaluate('[...document.querySelectorAll("[data-persona]")].every(x=>x.scrollWidth<=x.clientWidth+1)'),true,`${width} ${theme} descriptions fit`);
  if(width===320){const shot=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(`/tmp/toolbox-personalities-${theme}.png`,Buffer.from(shot.data,'base64'));}
 }
 const run=async(text,options={})=>evaluate(`engine.streamChatCompletion({history:[{role:'user',content:${JSON.stringify(text)}}],...${JSON.stringify(options)}}).then(result=>({lane:result.lane,text:result.text}))`);
 for(let i=0;i<ids.length;i++){
  await evaluate(`document.querySelector('[data-persona="${ids[i]}"]').click()`);
  assert.equal(await evaluate('JSON.parse(localStorage.getItem("toolbox_settings")).assistantPersona'),ids[i]);
  const result=await run('Write a four-line poem about rain.');assert.equal(result.lane,'quick');
  assert.match(await evaluate('requests.at(-1).messages[0].content'),new RegExp('Assistant response style: '+names[i]));
 }
 for(const [text,lane]of [['Hello','light'],['Find welding supply shops in Ikeja','focused'],['Create an itinerary and save it to my calendar and notes','agent'],['Compare the risks and alternatives in detail. '+'Explain the evidence and trade-offs. '.repeat(35),'deep']]){
  const result=await run(text);assert.equal(result.lane,lane,text);
  assert.match(await evaluate('requests.at(-1).messages[0].content'),/Assistant response style: Guardrail Bureaucrat/);
 }
 const before=await evaluate('requests.length');await run('2+2');assert.equal(await evaluate('requests.length'),before,'exact local answers still avoid a model');
 await run('Explain a lesson',{scope:'study',personalContext:false,systemInstruction:'Return the scoped lesson content.',toolDeclarations:[]});
 assert.equal(await evaluate('requests.at(-1).messages[0].content.includes("Assistant response style:")'),false,'scoped teaching retains its own behavior');
 await evaluate('settingsUI.closeSettings();settingsUI.openSettings("assistant")');await wait('document.querySelector("[data-persona=guardrail-bureaucrat]").getAttribute("aria-checked")==="true"');
 assert.deepEqual(errors,[]);console.log('PASS: five functional personalities, retired-value migration, profile preservation, keyboard persistence, 320/390/1024 light/dark, all model lanes, exact local path and scoped teaching isolation');
}finally{await evaluate('settingsUI?.closeSettings()').catch(()=>{});socket.close();await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(()=>{});}
