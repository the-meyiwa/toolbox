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

let mediaBytes, mediaReads = 0;
socket.on('message', async bytes => {
 const m=JSON.parse(bytes);if(m.method!=='Fetch.requestPaused')return;
 const {requestId,request}=m.params;
 try {
  if(!mediaBytes){await call('Fetch.continueRequest',{requestId});return;}
  mediaReads++;
  const range=request.headers.Range||request.headers.range,match=/bytes=(\d+)-(\d*)/.exec(range||'');
  const start=match?Number(match[1]):0,end=match&&match[2]?Math.min(mediaBytes.length-1,Number(match[2])):mediaBytes.length-1;
  const chunk=mediaBytes.subarray(start,end+1);
  await call('Fetch.fulfillRequest',{requestId,responseCode:match?206:200,responseHeaders:[{name:'Content-Type',value:'video/webm'},{name:'Content-Length',value:String(chunk.length)},{name:'Accept-Ranges',value:'bytes'},...(match?[{name:'Content-Range',value:`bytes ${start}-${end}/${mediaBytes.length}`}]:[])],body:chunk.toString('base64')});
 }catch(error){errors.push(error.message);}
});
try {
 await call('Page.enable');await call('Runtime.enable');
 for(const width of [390,1280]){
  await call('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<800});
  await call('Page.navigate',{url:base+'/tests/fixtures/assistant-messages-polish.html'});await wait('window.fixtureReady');
  await evaluate(`(async()=>{
   const original=window.fetch;window.mailCalls={status:0,folders:0,messages:0};
   window.fetch=async(url,options)=>{
    const path=new URL(String(url),location.href).pathname;
    if(!path.startsWith('/api/mail/'))return original(url,options);
    const kind=path.split('/').pop();window.mailCalls[kind]++;
    await new Promise(r=>setTimeout(r,80));
    const session=JSON.parse(localStorage.getItem('toolbox_supabase_session'));session.token+='-renewed';localStorage.setItem('toolbox_supabase_session',JSON.stringify(session));window.dispatchEvent(new CustomEvent('toolbox:authchange'));
    if(kind==='status')return Response.json({accounts:[{id:'mailbox',provider:'google',email:'preview@example.test'}]});
    if(kind==='folders')return Response.json({folders:[{id:'INBOX',name:'Inbox',role:'inbox',unread:1}]});
    return Response.json({messages:[{id:'welcome',from:{name:'Preview sender',email:'sender@example.test'},subject:'Your inbox stayed mounted',snippet:'A local Mail lifecycle check.',date:Date.now(),unread:true}]});
   };
   const {default:mail}=await import('/js/tools/mail.js');window.fixtureMail=mail;document.body.dataset.toolId='mail';mail.render(document.querySelector('#viewport-content'));
  })()`);
  await wait('document.querySelectorAll(".ml-row").length===1');
  assert.equal(await evaluate('window.mailCalls.status'),1);
  await evaluate('window.firstMailbox=document.querySelector(".ml");for(let i=0;i<6;i++)document.querySelector("[data-act=refresh]").click()');
  await wait('window.mailCalls.messages===2&&!window.fixtureMail.refreshPromise');
  assert.equal(await evaluate('window.firstMailbox===document.querySelector(".ml")'),true);
  assert.equal(await evaluate('window.mailCalls.status'),1);
  assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
  await fs.mkdir('.chrome/mail-media',{recursive:true});await fs.writeFile('.chrome/mail-media/mail-'+width+'.png',Buffer.from((await call('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await evaluate('window.fixtureMail.destroy();localStorage.removeItem("toolbox_supabase_session");window.dispatchEvent(new CustomEvent("toolbox:authchange"))');
  console.log('PASS:',width,'Mail startup and repeated refresh retain the inbox through token renewals');
 }
 await call('Page.navigate',{url:base+'/tests/fixtures/assistant-messages-polish.html'});await wait('window.fixtureReady');
 const encoded=await evaluate(`(async()=>{
  const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;
  const stream=canvas.captureStream(10),recorder=new MediaRecorder(stream,{mimeType:'video/webm'}),chunks=[];
  recorder.ondataavailable=e=>chunks.push(e.data);const stopped=new Promise(r=>recorder.onstop=r);recorder.start();
  for(let i=0;i<12;i++){canvas.getContext('2d').fillStyle=i%2?'#382947':'#346e73';canvas.getContext('2d').fillRect(0,0,320,180);await new Promise(r=>setTimeout(r,90));}
  recorder.stop();await stopped;stream.getTracks().forEach(t=>t.stop());canvas.width=canvas.height=0;
  return await new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.readAsDataURL(new Blob(chunks,{type:'video/webm'}));});
 })()`);
 mediaBytes=Buffer.from(encoded,'base64');await call('Fetch.enable',{patterns:[{urlPattern:'*/api/storage/objects/*',requestStage:'Request'}]});
 await evaluate(`(async()=>{
  const original=window.fetch;window.signRequests=0;window.wholeVideoReads=0;
  window.fetch=(url,options)=>String(url).startsWith('/api/storage/objects/')&&options?.method==='POST'?Promise.resolve(Response.json({url:location.origin+String(url).split('?')[0]+'?signature=fixture'+(++window.signRequests)})):original(url,options);
  const {openFileViewer}=await import('/js/lib/file-viewer.js');
  await openFileViewer({name:'Private clip.webm',storage:'online',storageUrl:'/api/storage/objects/toolbox-files/'+window.fixtureOwner+'/clip.webm',type:'video/webm',size:96000000,load:()=>{window.wholeVideoReads++;throw Error('Preview must stream rather than download the complete video');}});
 })()`);
 await wait('document.querySelector(".fv video")?.videoWidth===320');
 await evaluate('document.querySelector(".fv video").muted=true;document.querySelector(".fv video").play()');
 assert.equal(await evaluate('window.wholeVideoReads'),0);assert.ok(mediaReads>0);
 assert.equal(await evaluate('document.querySelector(".fv video").paused'),false);
 assert.equal(await evaluate('window.signRequests'),1);
 await click('[data-fv=close]');await wait('!document.querySelector(".fv")');
 assert.deepEqual(errors,[]);console.log('PASS: private online video starts in the shared viewer without any whole-body JavaScript read');
} finally {socket.close();await fetch('http://127.0.0.1:'+port+'/json/close/'+target.id).catch(()=>{});}
