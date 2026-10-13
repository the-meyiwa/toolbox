import WebSocket from 'ws';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const base = process.env.MOBILE_BASE_URL || 'http://127.0.0.1:3001';
const port = process.env.MOBILE_CDP_PORT || 9237;
const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise(resolve => ws.once('open', resolve));
let id = 0;
const pending = new Map(), errors = [];
ws.on('message', bytes => {
  const message = JSON.parse(bytes);
  if (message.id) {
    const p = pending.get(message.id); pending.delete(message.id);
    message.error ? p.reject(new Error(message.error.message)) : p.resolve(message.result);
  } else if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
});
const call = (method, params = {}) => new Promise((resolve, reject) => {
  const key = ++id; pending.set(key, { resolve, reject }); ws.send(JSON.stringify({ id: key, method, params }));
});
const evaluate = async expression => {
  const result = await call('Runtime.evaluate', { expression: `{${expression}}`, returnByValue: true, awaitPromise: true, userGesture: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
};
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const waitFor = async expression => {
  for (let i = 0; i < 100; i++) { if (await evaluate(expression)) return; await pause(100); }
  throw new Error('Timed out: ' + expression);
};
const click = async selector => {
  const r = await evaluate(`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().toJSON()`);
  await call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r.left + r.width / 2, y: r.top + r.height / 2, id: 0 }] });
  await call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await pause(350);
};
try {
  await call('Page.enable'); await call('Runtime.enable');
  await call('Page.navigate',{url:base+'/tests/fixtures/file-processing-preview.html'});await waitFor('window.ready');
  const metadata=await evaluate(`(async()=>{
    const file=await fs.writeFile('/Documents/search-proof.txt','Hidden searchable phrase cobalt marmalade',{mimeType:'text/plain'});
    const ref={...file,type:'text/plain',version:file.contentVersion};
    const result=await processing.processFile(ref);
    const found=await fs.search('cobalt marmalade');
    const saved=await fs.stat(file.path);const bytes=await fs.readFile(file.path,{encoding:'utf-8'});
    await fs.writeFile(file.path,'Replacement bytes',{mimeType:'text/plain'});
    const refused=await fs.attachProcessedMetadata(file.path,{text:'Stale extract'},{owner:'processing-fixture',version:file.contentVersion});
    return{methods:result.methods,hash:result.hash,found:found.some(f=>f.id===file.id),saved:!!saved.processedMetadata,bytes,refused,replacement:await fs.readFile(file.path,{encoding:'utf-8'})};
  })()`);
  assert.ok(metadata.hash.length===64&&metadata.found&&metadata.saved);assert.match(metadata.bytes,/cobalt marmalade/);assert.equal(metadata.refused,false);assert.equal(metadata.replacement,'Replacement bytes');
  const conversion=await evaluate(`(async()=>{
    const source=await resources.previewReference({name:'logic.json',kind:'json',text:JSON.stringify({nodes:[{kind:'output',expr:'"Done"'}]}),from:'file-processing'});
    const result=await actions.execute('images.flowchart_to_code',{source,language:'python'});
    if(!result.success)throw new Error(result.message);
    const code=await resources.readResource(result.artifactRef);
    const again=await actions.execute('images.flowchart_to_code',{source,language:'javascript'});
    return{code:await code.blob.text(),second:again.success,requests:visionRequests.length};
  })()`);
  assert.match(conversion.code,/print\("Done"\)/);assert.equal(conversion.second,true);assert.equal(conversion.requests,0,'structured flowchart conversion needs no AI');
  const attachments=await evaluate(`(async()=>{
    await processing.processFile({key:'mail:proof',name:'attachment.txt',type:'text/plain',from:'mail',blob:new Blob(['Unique orchid receipt'],{type:'text/plain'})});
    const current=await processing.searchProcessedAttachments('orchid');
    localStorage.setItem('toolbox_supabase_session',JSON.stringify({id:'other-fixture',token:'fixture'}));
    const other=await processing.searchProcessedAttachments('orchid');
    localStorage.setItem('toolbox_supabase_session',JSON.stringify({id:'processing-fixture',token:'fixture'}));
    return{current:current.length,other:other.length};
  })()`);assert.equal(attachments.current,1);assert.equal(attachments.other,0);
  console.log('PASS: metadata, exact byte preservation, stale revision rejection, zero-AI flowchart conversion and account-scoped attachment search');
  const image=await evaluate(`(async()=>{
    const canvas=document.createElement('canvas');canvas.width=500;canvas.height=300;const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,500,300);ctx.fillStyle='black';ctx.font='36px Arial';ctx.fillText('Start',40,60);ctx.fillText('Input age',40,145);ctx.fillText('End',40,235);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));const ref={key:'ocr-proof',name:'flow.png',type:'image/png',blob,from:'file-processing'};
    const first=await processing.processFile(ref,{forceVision:true});const second=await processing.processFile(ref,{forceVision:true});
    return{text:first.text,methods:first.methods,width:first.width,height:first.height,kind:first.imageContext?.kind,requests:visionRequests.length,same:first===second};
  })()`);
  assert.ok(image.methods.includes('local-ocr'),JSON.stringify(image));assert.match(image.text,/Start/i);assert.equal(image.kind,'flowchart');assert.equal(image.width,500);assert.equal(image.height,300);assert.equal(image.requests,1);assert.equal(image.same,true);
  console.log('PASS: real local OCR, image dimensions, free vision request and cached reuse');
  assert.deepEqual(errors,[]);
}finally{ws.close();await fetch('http://127.0.0.1:'+port+'/json/close/'+target.id).catch(()=>{});}
