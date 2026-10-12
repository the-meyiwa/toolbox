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
  await call('Emulation.setEmulatedMedia', { features: [{name:'prefers-reduced-motion',value:'reduce'}] });
  await call('Page.navigate', {url:base+'/tests/fixtures/admin-transfer-stress.html'});
  await waitFor('window.ready && !!document.querySelector(".adm-stat")');
  for (let i=0;i<3;i++) {
    await evaluate('admin.destroy();mount()'); await waitFor('!!document.querySelector(".adm-stat")');
    await evaluate('admin.show("people",{first:true})'); await waitFor('!!document.querySelector(".adm-person")');
    assert.match(await evaluate('document.querySelector(".adm-panel").textContent'), /person@example.test/);
  }
  await evaluate('holdOverview=true;void admin.show("overview",{first:true})'); await waitFor('releases.length===1');
  await evaluate('admin.destroy();holdOverview=false;mount()'); await waitFor('!!document.querySelector(".adm-stat")');
  const content=await evaluate('document.querySelector(".adm-panel").textContent');
  await evaluate('releases[0]()'); await pause(100);
  assert.equal(await evaluate('document.querySelector(".adm-panel").textContent'),content,'old visit cannot repaint current visit');
  const stats=await evaluate(`(async()=>{
    const ref=document.querySelector('.ml-att').dataset.tbFile;
    const t=transfers.beginTransfer({refId:ref,label:'Uploading',tone:'upload'});
    const ring=document.querySelector('[data-transfer-id="'+t.state.id+'"]');
    let scans=0; const original=Document.prototype.querySelectorAll;
    Document.prototype.querySelectorAll=function(selector){if(selector.includes('data-transfer')||selector.includes('data-path'))scans++;return original.call(this,selector)};
    for(let i=1;i<=500;i++)t.update(i,1000);
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))); const progressScans=scans;
    for(let i=0;i<1000;i++)document.querySelector('#noise').append(document.createElement('span'));
    await new Promise(r=>setTimeout(r,50)); const noiseScans=scans-progressScans;
    const result={progressScans,noiseScans,same:ring===document.querySelector('[data-transfer-id="'+t.state.id+'"]'),rings:document.querySelectorAll('[data-transfer-id="'+t.state.id+'"]').length,value:ring.getAttribute('aria-valuenow'),groups:document.querySelectorAll('.tb-file-action-group').length};
    Document.prototype.querySelectorAll=original;t.complete();return result;
  })()`);
  assert.equal(stats.same,true);assert.equal(stats.rings,1);assert.equal(stats.value,'50');assert.equal(stats.groups,200);
  assert.ok(stats.progressScans<=2,JSON.stringify(stats));assert.equal(stats.noiseScans,0);assert.deepEqual(errors,[]);
  console.log('PASS: Admin revisit, stale responses and transfer stress',stats);
} finally {ws.close();await fetch('http://127.0.0.1:'+port+'/json/close/'+target.id).catch(()=>{});}
