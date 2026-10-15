import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import WebSocket from 'ws';
const base=process.env.MOBILE_BASE_URL||'http://127.0.0.1:3006',port=process.env.MOBILE_CDP_PORT||9238;
const target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json();
const socket=new WebSocket(target.webSocketDebuggerUrl);await new Promise(resolve=>socket.once('open',resolve));
let sequence=0;const pending=new Map(),errors=[],downloads=[];
socket.on('message',bytes=>{const m=JSON.parse(bytes);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);}else if(m.method==='Browser.downloadProgress'&&m.params.state==='completed')downloads.push(m.params);else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);});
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
async function openReview(mode,width){
 if(width<=768)await click('[data-fv='+mode+'-image]');
 else{await click('.fv-menubar [data-menu="1"]');await wait('!!document.querySelector("#toolbox-context-menu")');await click('#toolbox-context-menu [aria-label="'+(mode==='annotate'?'Annotate image':'Comment on image')+'"]');}
}
async function uploadImage(){return evaluate('(async()=>{const c=document.createElement("canvas");c.width=900;c.height=600;const x=c.getContext("2d");x.fillStyle="#f2f0e9";x.fillRect(0,0,900,600);x.fillStyle="#202020";x.font="40px sans-serif";x.fillText("Toolbox image preview",60,100);const blob=await new Promise(r=>c.toBlob(r,"image/png"));const dt=new DataTransfer();dt.items.add(new File([blob],"preview-check.png",{type:"image/png"}));const input=document.querySelector(".ast-file-input");input.files=dt.files;input.dispatchEvent(new Event("change",{bubbles:true}));return blob.size;})()');}
try{
 await call('Page.enable');await call('Runtime.enable');await fs.mkdir('.chrome/attachment-review',{recursive:true});
 await call('Page.setDownloadBehavior',{behavior:'allow',downloadPath:path.resolve('.chrome/attachment-review')});
 await call('Log.enable');
 await call('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:path.resolve('.chrome/attachment-review'),eventsEnabled:true});
 for(const width of [320,390,1280]){
  await call('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<=768});
  await call('Page.navigate',{url:base+'/tests/fixtures/assistant-messages-polish.html'});await wait('window.fixtureReady&&document.querySelector(".ast-file-input")');
  await uploadImage();await wait('document.querySelector(".ast-files .ast-file[data-tb-file]")');
  await click('.ast-files .ast-file');await wait('document.querySelector(".fv-image")?.naturalWidth>0');
  await openReview('annotate',width);await wait('document.querySelector(".ir-picture svg")');
  await wait('document.querySelector(".ir-picture img")?.naturalWidth>0 && !document.querySelector(".fv-side").getAnimations().some(a=>a.playState==="running")');
  const r=await evaluate('document.querySelector(".ir-picture svg").getBoundingClientRect().toJSON()');
  console.log('Drawing bounds',width,JSON.stringify(r));
  const x=r.x+r.width*.2,y=r.y+r.height*.5;
  await call('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',clickCount:1});
  for(let i=1;i<=8;i++)await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:x+r.width*.6*i/8,y,button:'left',buttons:1});
  await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:x+r.width*.6,y,button:'left',clickCount:1});
  await wait('document.querySelector(".ir-picture polyline")');
  await evaluate('(()=>{const t=document.querySelector(".ir-comments textarea");t.value="A detail to revisit";t.dispatchEvent(new Event("input",{bubbles:true}));})()');
  await click('.ir-comments button[type=submit]');assert.ok(await evaluate('document.querySelector(".ir-comments ol").textContent.includes("A detail to revisit")'));
  await click('[data-ir=export]');await wait('document.querySelector(".fv-results strong")?.textContent.includes("Result")');
  assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
  await fs.writeFile('.chrome/attachment-review/review-'+width+'.png',Buffer.from((await call('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await click('[data-fv=panel-close]');await click('[data-fv=close]');await wait('!document.querySelector(".fv")');
  await evaluate('(()=>{const t=document.querySelector(".ast-input");t.value="What is in this image?";t.dispatchEvent(new Event("input",{bubbles:true}));window.sentAt=performance.now();})()');
  await click('.ast-send');await wait('window.fixtureRequests.length>0');
  const first=await evaluate('({ms:performance.now()-window.sentAt,request:window.fixtureRequests[0]})');
  assert.equal(first.request.mode,'quick');assert.ok(first.request.messages.some(m=>Array.isArray(m.content)&&m.content.some(p=>p.type==='image_url')),'the first request contains the pixels');
  await wait('document.querySelector(".ast-turn-user .ast-file[data-tb-file]")');
  await click('.ast-turn-user .ast-file');await wait('document.querySelector(".fv-image")?.naturalWidth>0');await openReview('comment',width);await wait('document.querySelector(".ir-comments ol")?.textContent.includes("A detail to revisit")');
  assert.ok(await evaluate('document.querySelectorAll(".ir-picture polyline").length===1'),'marks survive sending the attachment');
  await click('[data-fv=close]');await wait('!document.querySelector(".fv")');
  // The same surface handles draft Mail and Messages attachment chips.
  await evaluate('window.attachmentClicks=[];document.addEventListener("click",e=>attachmentClicks.push({prevented:e.defaultPrevented,target:e.target.outerHTML?.slice(0,350)}))');
  for(const kind of ['ml-att','msx-file']){
   await evaluate(`(async()=>{const {markFile,fileRefOf}=window.fixtureSurface;const ref=fileRefOf(document.querySelector('.ast-turn-user .ast-file'));const chip=document.createElement('button');chip.className=${JSON.stringify(kind)};chip.textContent='Preview attachment';chip.style.cssText='position:fixed;top:64px;left:16px;z-index:1000';markFile(chip,{...ref,key:'review-'+${JSON.stringify(kind)}});document.body.append(chip);})()`);
   await click('.'+kind+'[data-tb-file]');await wait('document.querySelector(".fv-image")?.naturalWidth>0');assert.equal(await evaluate('document.querySelectorAll(".fv").length'),1);
   await click('[data-fv=close]');await wait('!document.querySelector(".fv")');
  }
  console.log('PASS:',width,'attachment preview, markup, comments, download, first-call image and sent attachment persistence; local dispatch',Math.round(first.ms),'ms');
 }
 assert.deepEqual(errors,[]);assert.equal(downloads.length,3,'each marked image download completed');
 const files=await fs.readdir('.chrome/attachment-review');assert.ok(files.some(n=>n.endsWith('-marked.png')),'the marked image was actually downloaded');
}catch(error){await fs.writeFile('.chrome/attachment-review/failure.png',Buffer.from((await call('Page.captureScreenshot',{format:'png'})).data,'base64'));console.log('Errors',JSON.stringify(errors),'Clicks',await evaluate('window.attachmentClicks'));console.log('Failure DOM',await evaluate('document.querySelector(".ir")?.outerHTML?.slice(0,2400)'));throw error;}finally{socket.close();await fetch('http://127.0.0.1:'+port+'/json/close/'+target.id).catch(()=>{});}
