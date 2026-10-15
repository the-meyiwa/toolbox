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

async function touchDrag(selector, distance, cancel=false){
 const r=await evaluate('document.querySelector('+JSON.stringify(selector)+').getBoundingClientRect().toJSON()');
 const x=r.x+r.width*.5,y=r.y+Math.min(20,r.height/2);
 await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:0}]});
 for(let step=1;step<=8;step++){await pause(20);await call('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+distance*step/8,id:0}]});}
 await pause(120);await call('Input.dispatchTouchEvent',{type:cancel?'touchCancel':'touchEnd',touchPoints:[]});await pause(650);
}
try {
 await call('Page.enable');await call('Runtime.enable');await fs.mkdir('.chrome/community-release',{recursive:true});
 for(const width of [320,390,768,1280]){
  await call('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<800});
  await call('Page.navigate',{url:base+'/tests/fixtures/community-preview.html'});await wait('window.fixtureReady&&document.querySelector("[data-bl=book]")');
  await fs.writeFile('.chrome/community-release/books-'+width+'.png',Buffer.from((await call('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await click('[data-bl=book]');await click('[data-bl=read]');
  assert.ok(await evaluate('document.querySelector(".bl-prose").textContent.includes("The best tools leave room")'));
  assert.equal(await evaluate('document.body.textContent.includes("[object Object]")'),false);
  assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
  await click('[data-bl=back]');await click('[data-bl=edit-chapter]');
  await evaluate('window.editorNode=document.querySelector(".bl-writing");window.editorNode.value="Verified local draft";window.editorNode.dispatchEvent(new Event("input",{bubbles:true}))');
  await click('[data-bl=save]');await wait('document.querySelector(".bl-status").textContent.includes("Draft saved")');
  assert.equal(await evaluate('window.editorNode===document.querySelector(".bl-writing")'),true);
  await click('[data-bl=preview]');assert.ok(await evaluate('document.querySelector("[data-preview]").textContent.includes("Verified local draft")'));
  await click('[data-tool=sudoku]');await wait('document.querySelectorAll(".sdk-cell").length===81&&!document.querySelector(".sudoku").hasAttribute("aria-busy")');
  const mistake=await evaluate('(()=>{const p=JSON.parse(localStorage.getItem("toolbox.sudoku.puzzles.v1"))[0],i=p.givens.findIndex(n=>!n);return {i,n:p.solution[i]%9+1};})()');
  await click('[data-cell="'+mistake.i+'"]');await click('[data-number="'+mistake.n+'"]');
  assert.equal(await evaluate('document.querySelectorAll(".sdk-cell")['+mistake.i+'].getAttribute("aria-invalid")'),'true');
  assert.ok(await evaluate('document.querySelector(".sdk-status").textContent.includes("not correct")'));await click('[data-action=undo]');
  const board=await evaluate('Array.from(document.querySelectorAll(".sdk-cell")).map(c=>c.textContent).join("|")');
  await click('[data-number="1"]');assert.equal(await evaluate('document.querySelector("[data-action=undo]").disabled'),false);await click('[data-action=undo]');
  assert.equal(await evaluate('Array.from(document.querySelectorAll(".sdk-cell")).map(c=>c.textContent).join("|")'),board);
  assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
  await fs.writeFile('.chrome/community-release/sudoku-'+width+'.png',Buffer.from((await call('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await click('[data-tool=avatars]');await wait('document.querySelector("[data-avatar-save]")');
  assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
 }
 for(const [width,height] of [[320,568],[390,667],[844,390]]){
  await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<800});
  await call('Page.navigate',{url:base+'/tests/fixtures/community-preview.html'});await wait('window.fixtureReady');
  const started=Date.now();await click('[data-tool=sudoku]');await wait('!!document.querySelector(".sdk-cell")&&!document.querySelector(".sudoku").hasAttribute("aria-busy")');
  console.log('Sudoku initial open',width,height,Date.now()-started,'ms');
  for(const selector of ['[data-number="9"]','[data-action=hint]','[data-action=restart]','select']){
   await evaluate('document.querySelector('+JSON.stringify(selector)+').scrollIntoView({block:"center"})');
   assert.ok(await evaluate('(()=>{const el=document.querySelector('+JSON.stringify(selector)+'),r=el.getBoundingClientRect(),p=document.querySelector(".sudoku").getBoundingClientRect();return r.width>0&&r.left>=0&&r.right<=innerWidth+1&&r.top>=p.top-1&&r.bottom<=Math.min(p.bottom,innerHeight)+1&&el.scrollWidth<=el.clientWidth+2;})()'),selector+' remains reachable at '+width+'x'+height);
  }
  await click('[data-tool=books-library]');await wait('!!document.querySelector(".bl")');
  await evaluate('window.savedWorker=window.Worker;window.Worker=class{constructor(){throw Error("Cached puzzle must not start a worker")}};window.cachedStart=performance.now()');
  await click('[data-tool=sudoku]');await wait('!!document.querySelector(".sdk-cell")&&!document.querySelector(".sudoku").hasAttribute("aria-busy")');
  assert.equal(await evaluate('document.querySelector(".sdk-status").textContent'),'');
  console.log('Sudoku cached reopen',Math.round(await evaluate('performance.now()-window.cachedStart')),'ms');await evaluate('window.Worker=window.savedWorker');
 }
 const image=await evaluate('(async()=>{const canvas=document.createElement("canvas");canvas.width=4000;canvas.height=2200;const ctx=canvas.getContext("2d");ctx.fillStyle="white";ctx.fillRect(0,0,4000,2200);ctx.fillStyle="black";ctx.font="64px sans-serif";ctx.fillText("Toolbox attachment processing",50,130);const blob=await new Promise(r=>canvas.toBlob(r,"image/png"));canvas.width=canvas.height=0;const {prepareAssistantImage}=await import("/js/lib/assistant/images.js");const start=performance.now();let frames=0,done=false;const frame=()=>{if(!done){frames++;requestAnimationFrame(frame)}};requestAnimationFrame(frame);const result=await prepareAssistantImage(blob);done=true;return {ms:performance.now()-start,frames,size:result.size,width:result.width,height:result.height,thumb:!!result.thumb};})()');
 assert.ok(image.width<=1536&&image.height<=1536&&image.thumb);console.log('Image preparation:',JSON.stringify(image));
 const resources=await evaluate('(async()=>{const {ownElementResource}=await import("/js/lib/element-lifetime.js");let released=0;const parent=document.createElement("div"),child=document.createElement("div");parent.append(child);document.body.append(parent);ownElementResource(child,()=>released++);document.body.append(child);await new Promise(r=>setTimeout(r,0));const moved=released;child.remove();parent.remove();await new Promise(r=>setTimeout(r,0));const {createThumbnailPool}=await import("/js/lib/image-thumbnails.js");const target=document.createElement("div");document.body.append(target);const pool=createThumbnailPool({limit:2,render:async b=>b});for(let i=0;i<6;i++)await pool.load(String(i),()=>new Blob(["preview"]),target);const cached=pool.stats().cached;pool.dispose();await new Promise(r=>setTimeout(r,0));target.remove();return {moved,released,cached,disposed:pool.stats()};})()');
 assert.equal(resources.moved,0);assert.equal(resources.released,1);assert.equal(resources.cached,2);assert.equal(resources.disposed.cached,0);assert.equal(resources.disposed.pending,0);
 console.log('Resources:',JSON.stringify(resources));
 await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
 const viewport=await evaluate('(async()=>{const original=window.visualViewport;const fake=new EventTarget();Object.assign(fake,{height:844,width:innerWidth,scale:1,offsetTop:0,offsetLeft:0});Object.defineProperty(window,"visualViewport",{configurable:true,value:fake});const {installViewportSize}=await import("/js/lib/viewport.js");const off=installViewportSize();const input=document.createElement("input");document.body.append(input);input.focus();fake.height=500;fake.dispatchEvent(new Event("resize"));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const open=document.documentElement.classList.contains("tb-keyboard-open");input.blur();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const blurRetained=document.documentElement.classList.contains("tb-keyboard-open");fake.height=844;fake.dispatchEvent(new Event("resize"));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const closed=!document.documentElement.classList.contains("tb-keyboard-open");fake.scale=2;fake.height=400;input.focus();fake.dispatchEvent(new Event("resize"));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const pinchIgnored=!document.documentElement.classList.contains("tb-keyboard-open");off();input.remove();Object.defineProperty(window,"visualViewport",{configurable:true,value:original});return{open,blurRetained,closed,pinchIgnored};})()');
 assert.deepEqual(viewport,{open:true,blurRetained:true,closed:true,pinchIgnored:true});console.log('Viewport:',JSON.stringify(viewport));
 assert.deepEqual(errors,[]);console.log('PASS: community reader/editor, daily Sudoku, avatar layouts, image worker and resource release at 320/390/768/1280px');
} finally {socket.close();await fetch('http://127.0.0.1:'+port+'/json/close/'+target.id).catch(()=>{});}
