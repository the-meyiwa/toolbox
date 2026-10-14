import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import WebSocket from 'ws';
const base=process.env.MOBILE_BASE_URL||'http://127.0.0.1:3006',port=process.env.MOBILE_CDP_PORT||9238;
const target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json();
const socket=new WebSocket(target.webSocketDebuggerUrl);await new Promise(resolve=>socket.once('open',resolve));
let sequence=0;const pending=new Map(),errors=[];
socket.on('message',bytes=>{const m=JSON.parse(bytes);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);});
const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}));});
const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function wait(expression){for(let i=0;i<150;i++){if(await evaluate(expression))return;await pause(60);}throw Error('Timed out: '+expression);}
async function click(selector){await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center'})`);const r=await evaluate(`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().toJSON()`);await call('Input.dispatchMouseEvent',{type:'mousePressed',x:r.x+r.width/2,y:r.y+r.height/2,button:'left',clickCount:1});await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:r.x+r.width/2,y:r.y+r.height/2,button:'left',clickCount:1});await pause(100);}
const field=(selector,value)=>evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
async function menu(label){await wait('!!document.querySelector("#toolbox-context-menu")');await evaluate(`[...document.querySelectorAll('#toolbox-context-menu [role=menuitem]')].find(b=>b.textContent.trim()===${JSON.stringify(label)}).click()`);await pause(220);}
async function create(label){
 if(await evaluate('document.querySelector(".nt").dataset.layout==="1"&&document.querySelector(".nt").dataset.pane==="editor"'))await click('[data-act=to-list]');
 if(await evaluate('innerWidth<600')){const r=await evaluate('document.querySelector(".nt-list-bar [data-act=new]").getBoundingClientRect().toJSON()');await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:r.x+r.width/2,y:r.y+r.height/2,id:0}]});await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await wait('!!document.querySelector("#toolbox-context-menu")');}else await click('.nt-list-bar [data-act=new]');
 await menu(label);await wait('document.querySelector(".nt-item.is-active")?.dataset.id===window.notebookFixture.readNotes()[0]?.id');
}
async function fit(){assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true);assert.equal(await evaluate(`([...document.querySelectorAll('.nt-page input,.nt-page select,.nt-reminder-main')].filter(e=>e.getClientRects().length).every(e=>e.getBoundingClientRect().right<=innerWidth+1))`),true);}
try{
 await call('Runtime.enable');await call('Page.enable');await call('Page.bringToFront');await fs.mkdir('.chrome/notebook',{recursive:true});
 for(const width of [320,390,1280])for(const theme of ['dark','light']){
  await call('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<600});await call('Page.navigate',{url:`${base}/tests/fixtures/notebook.html?theme=${theme}`});await wait('!!window.notebookFixture');
  assert.equal(await evaluate('window.notebookFixture.readNotes().length'),0,'empty Notebook creates no sample content');await fit();
  await create('Note');assert.equal(await evaluate('document.querySelector(".nt-body").textContent.trim()'), '');
  await field('[data-el=title]','Keep this note');await evaluate(`document.querySelector('.nt-body').focus()`);await call('Input.insertText',{text:'Original writing survives'});await pause(550);
  await create('Checklist');await field('[data-el=title]','Release checklist');await evaluate(`const li=document.querySelector('.nt-body li');li.focus();const r=document.createRange();r.selectNodeContents(li);r.collapse(true);getSelection().removeAllRanges();getSelection().addRange(r);document.querySelector('.nt-body').focus()`);await call('Input.insertText',{text:'Review the spacing'});await pause(550);
  await click('[data-act=insert]');await menu('Progress Bar');await wait('!!document.querySelector("[data-notebook-progress]")');await fit();
  await field('[data-progress-field=mode]','manual');await field('[data-progress-field=value]','42');await field('[data-progress-field=display]','ring');await pause(550);
  assert.equal(await evaluate(`window.notebookFixture.readNotes().find(n=>n.kind==='checklist').body.includes('"value":42')`),true);assert.equal(await evaluate(`document.querySelector('.nt-item.is-active .nt-progress').getAttribute('aria-valuenow')`),'42');
  await evaluate(`const source=document.querySelector('[data-notebook-progress]').dataset.notebookProgress;window.roundtripBefore=window.notebookFixture.readNotes().find(n=>n.kind==='checklist').body;window.notebookFixture.notebook.destroy();window.notebookFixture.notebook.render(document.querySelector('main'))`);await wait('!!document.querySelector("[data-notebook-progress]")');assert.equal(await evaluate(`window.notebookFixture.readNotes().find(n=>n.kind==='checklist').body===window.roundtripBefore`),true);assert.equal(await evaluate(`JSON.parse(document.querySelector('[data-notebook-progress]').dataset.notebookProgress).value`),42);
  await create('Reminder list');await field('[data-el=title]','Practice plan');await field('[data-task-field=text]','Practice piano');await click('[data-task-options]');await field('[data-task-field=due]','2026-10-14T09:00');await field('[data-task-field=priority]','high');await click('[data-task-field=flagged]');await click('[data-task-add]');await field('[data-task-id]:last-child [data-task-field=text]','Read the score');await pause(550);await fit();
  await click('[data-task-id]:first-child [data-task-field=completed]');await pause(550);assert.equal(await evaluate(`document.querySelector('.nt-item.is-active .nt-progress').getAttribute('aria-valuenow')`),'50');assert.equal(await evaluate('window.notebookFixture.loadReminders().length'),0,'completed reminder cancels its alert');
  if(width===390&&theme==='dark'){await call('Page.captureScreenshot',{format:'png'}).then(s=>fs.writeFile('.chrome/notebook/reminder-list-390.png',Buffer.from(s.data,'base64')));}
  await create('Reminder');await field('[data-task-field=text]','Call the teacher');await pause(550);await create('Journal entry');await field('[data-journal-field=date]','2026-10-13');await field('[data-journal-field=mood]','Good');await click('[data-journal-prompt]');await menu('What am I grateful for today?');await pause(550);await fit();
  const records=await evaluate('window.notebookFixture.readNotes()');assert.equal(records.length,5);assert.ok(records.some(n=>n.body.includes('Original writing survives')));assert.ok(records.some(n=>n.reminders?.some(t=>t.text==='Call the teacher')),'untitled reminders survive switching items');assert.ok(records.some(n=>n.kind==='journal'&&n.journal.date==='2026-10-13'&&n.journal.mood==='Good'&&n.body.includes('grateful')));
  if(width===390&&theme==='dark'){await call('Page.captureScreenshot',{format:'png'}).then(s=>fs.writeFile('.chrome/notebook/journal-390.png',Buffer.from(s.data,'base64')));}
  console.log(`PASS Notebook ${width}px ${theme}: creation, blank notes, progress round trip, reminder completion and journal persistence`);
 }
 assert.deepEqual(errors,[]);
}finally{socket.close();await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`);}
