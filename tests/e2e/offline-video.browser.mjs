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

try {
 await call('Page.enable');await call('Runtime.enable');await call('Page.navigate',{url:base+'/tests/fixtures/mobile-files.html'});await wait('window.ready');
 const result=await evaluate(`(async()=>{
  const fs=window.fixtureFS;for(const name of ['Screen recording.mov','Recording copy.mov','Recording renamed.mov','Playback.webm']){if(await fs.stat('/Home/'+name))await fs.delete('/Home/'+name);}
  const part=new Uint8Array(1024*1024);part.set([20,26,10,15]);
  const video=new File(Array(96).fill(new Blob([part])), 'Screen recording.mov',{type:'video/quicktime'});
  const original=Blob.prototype.arrayBuffer,readArray=FileReader.prototype.readAsArrayBuffer;
  let fullReads=0;Blob.prototype.arrayBuffer=function(){if(this.size>=video.size)fullReads++;return original.call(this);};FileReader.prototype.readAsArrayBuffer=function(b){if(b.size>=video.size)fullReads++;return readArray.call(this,b);};
  let frames=0,done=false;const frame=()=>{if(!done){frames++;requestAnimationFrame(frame)}};requestAnimationFrame(frame);const start=performance.now();
  try{
   const meta=await fs.writeFile('/Home/Screen recording.mov',video,{mimeType:video.type});
   const saved=await fs.readFile(meta.path,{encoding:'blob'}),copy=await fs.copy(meta.path,'/Home/Recording copy.mov');
   const copied=await fs.readFile(copy.path,{encoding:'blob'});await fs.rename(copy.path,'Recording renamed.mov');
   const listing=await fs.list('/Home');done=true;
   const info={size:saved.size,copied:copied.size,type:saved.type,fullReads,frames,ms:performance.now()-start,metadataHasBytes:listing.some(m=>m.binaryData),mirrorSize:(localStorage.getItem('toolbox.fs.index.v1')||'').length};
   Blob.prototype.arrayBuffer=original;FileReader.prototype.readAsArrayBuffer=readArray;
   info.header=[...new Uint8Array(await saved.slice(0,4).arrayBuffer())];
   return info;
  }finally{done=true;Blob.prototype.arrayBuffer=original;FileReader.prototype.readAsArrayBuffer=readArray;}
 })()`);
 assert.equal(result.size,96*1024*1024);assert.equal(result.copied,result.size);assert.equal(result.fullReads,0);assert.equal(result.metadataHasBytes,false);assert.ok(result.mirrorSize<100000);assert.deepEqual(result.header,[20,26,10,15]);
 console.log('PASS: 96 MB offline video import, read, copy and rename:',JSON.stringify(result));
 const playback=await evaluate(`(async()=>{
  const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;canvas.getContext('2d').fillRect(0,0,320,180);
  const stream=canvas.captureStream(10),recorder=new MediaRecorder(stream,{mimeType:'video/webm'}),chunks=[];
  recorder.ondataavailable=e=>chunks.push(e.data);const stopped=new Promise(r=>recorder.onstop=r);recorder.start();for(let i=0;i<8;i++){canvas.getContext('2d').fillStyle=i%2?'red':'blue';canvas.getContext('2d').fillRect(0,0,320,180);await new Promise(r=>setTimeout(r,80));}recorder.stop();await stopped;stream.getTracks().forEach(t=>t.stop());canvas.width=canvas.height=0;
  const blob=new Blob(chunks,{type:'video/webm'}),meta=await window.fixtureFS.writeFile('/Home/Playback.webm',blob,{mimeType:blob.type});
  const saved=await window.fixtureFS.readFile(meta.path,{encoding:'blob'}),video=document.createElement('video'),url=URL.createObjectURL(saved);video.muted=true;video.playsInline=true;document.body.append(video);
  try{video.src=url;await video.play();return {playing:!video.paused,width:video.videoWidth,size:saved.size};}finally{video.pause();video.removeAttribute('src');video.load();video.remove();URL.revokeObjectURL(url);}
 })()`);
 assert.ok(playback.playing&&playback.width===320&&playback.size>0);console.log('PASS: stored video actually plays',JSON.stringify(playback));
 await evaluate('(async()=>{for(const name of ["Screen recording.mov","Recording copy.mov","Recording renamed.mov","Playback.webm"]){if(await window.fixtureFS.stat("/Home/"+name))await window.fixtureFS.delete("/Home/"+name);}})()');
 assert.deepEqual(errors,[]);
}finally{socket.close();await fetch('http://127.0.0.1:'+port+'/json/close/'+target.id).catch(()=>{});}
