import WebSocket from 'ws';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const port = process.env.MOBILE_CDP_PORT || 9237;
const base = process.env.MOBILE_BASE_URL || 'http://127.0.0.1:3001';
const tabs = [];
async function open() {
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  const socket = new WebSocket(target.webSocketDebuggerUrl); await new Promise(resolve => socket.once('open', resolve));
  let id = 0; const pending = new Map();
  socket.on('message', bytes => { const message = JSON.parse(bytes); if (message.id) { const request = pending.get(message.id); pending.delete(message.id); message.error ? request.reject(new Error(message.error.message)) : request.resolve(message.result); } });
  const call = (method, params = {}) => new Promise((resolve, reject) => { const key = ++id; pending.set(key, { resolve, reject }); socket.send(JSON.stringify({ id: key, method, params })); });
  const evaluate = async expression => { const response = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text); return response.result.value; };
  tabs.push({ target, socket });
  await call('Page.enable'); await call('Page.navigate', { url: base + '/tests/e2e/fixtures/storage-harness.html' });
  await new Promise(resolve => setTimeout(resolve, 500));
  return { call, evaluate };
}
try {
  const a = await open(), b = await open();
  const account = 'mind-race-' + crypto.randomUUID();
  await a.evaluate(`localStorage.setItem('toolbox_supabase_session', JSON.stringify({ id: ${JSON.stringify(account)}, token: 'isolated-test' }))`);
  for (const tab of [a, b]) await tab.evaluate(`(async()=>{globalThis.M = await import('/js/lib/mind-store.js');await M.withMindWrite(()=>{});})()`);
  const add = prefix => `(async()=>{for(let i=0;i<40;i++)await M.withMindWrite(()=>{const graph=M.readMind();const until=performance.now()+2;while(performance.now()<until){};graph.entities.push({id:${JSON.stringify(prefix)}+i,type:'Note',name:'Race '+i,status:'active'});M.writeMind(graph);});return true})()`;
  await Promise.all([a.evaluate(add('a')), b.evaluate(add('b'))]);
  assert.equal(await a.evaluate('M.readMind().entities.length'), 80, 'both tabs retain every simultaneous update');
  await a.evaluate(`M.withMindWrite(()=>M.upsertMindEntity({name:'Contested',type:'Note',content:'base'}))`);
  for (const tab of [a, b]) await tab.evaluate(`globalThis.edited=M.readMind();globalThis.entity=edited.entities.find(e=>e.name==='Contested');`);
  const save = content => `(async()=>{entity.content=${JSON.stringify(content)};try{await M.withMindWrite(()=>M.writeMind(edited));return 'saved'}catch(error){return error.code}})()`;
  const results = await Promise.all([a.evaluate(save('first')), b.evaluate(save('second'))]);
  assert.deepEqual(results.sort(), ['MIND_CONFLICT', 'saved']);
  // Read each tab separately: session recovery belongs to the losing tab.
  assert.equal(await a.evaluate('!!M.pendingMindEdit()') || await b.evaluate('!!M.pendingMindEdit()'), true);
  assert.equal(await a.evaluate(`(()=>{try{M.writeMind(M.readMind());return false}catch{return true}})()`), true, 'unlocked callers fail closed');
  assert.equal(await a.evaluate(`(async()=>{const count=M.readMind().entities.length;try{await M.withMindWrite(()=>{M.upsertMindEntity({name:'Rolled back'});throw new Error('stop')})}catch{};return await M.withMindWrite(()=>M.readMind().entities.length===count)})()`), true, 'multi-step mutation rolls back completely');
  await a.call('Page.bringToFront');
  await a.evaluate(`(async()=>{const css=document.createElement('link');css.rel='stylesheet';css.href='/css/style.css';document.head.append(css);await new Promise(r=>{css.onload=r});document.body.innerHTML='<div id="viewport-content"></div>';globalThis.UI=(await import('/js/tools/mind.js')).default;await UI.render(document.querySelector('#viewport-content'));UI.focusId=M.readMind().entities.find(e=>e.name==='Contested').id;await UI.draw('update');M.dismissPendingMindEdit();UI.onConflict();})()`);
  await a.evaluate(`document.querySelector('[name="content"]').value='unsaved UI words';document.querySelector('[name="content"]').dispatchEvent(new Event('input',{bubbles:true}));`);
  await b.evaluate(`M.withMindWrite(()=>{const graph=M.readMind();graph.entities.find(e=>e.name==='Contested').content='newer remote edit';M.writeMind(graph)})`);
  await a.evaluate(`document.querySelector('[data-entity-form]').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));`);
  await new Promise(resolve => setTimeout(resolve, 500));
  assert.equal(await a.evaluate(`document.querySelector('[name="content"]').value`), 'unsaved UI words');
  assert.equal(await a.evaluate(`document.querySelector('.mind-recovery').hidden`), false);
  await fs.mkdir('.chrome/mobile-audit', { recursive: true });
  for (const theme of ['light', 'dark']) {
    await a.call('Emulation.setDeviceMetricsOverride', { width: 320, height: 844, deviceScaleFactor: 1, mobile: true });
    await a.evaluate(`document.documentElement.dataset.theme=${JSON.stringify(theme)}`);
    await new Promise(resolve => setTimeout(resolve, 250));
    assert.equal(await a.evaluate(`(()=>{const r=document.querySelector('.mind-recovery').getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1})()`), true, 'recovery notice fits 320px');
    const { data } = await a.call('Page.captureScreenshot', { format: 'png' }); await fs.writeFile(`.chrome/mobile-audit/mind-recovery-${theme}.png`, Buffer.from(data, 'base64'));
  }
  await a.evaluate(`document.querySelector('[data-action="review-recovery"]').click()`);
  assert.equal(await a.evaluate(`document.querySelector('.custom-dialog-confirm').textContent`), 'Download pending edit');
  await a.evaluate(`document.querySelector('.custom-dialog-cancel').click();UI.destroy()`);
  await a.evaluate('localStorage.removeItem("toolbox_supabase_session")');
  console.log('Mind storage: 80 competing writes retained; conflicts and form words preserved; rollback, recovery dialog and 320px light/dark passed.');
} finally {
  for (const { target, socket } of tabs) { socket.close(); await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`); }
}
