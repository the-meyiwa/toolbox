import WebSocket from 'ws';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const port = process.env.MOBILE_CDP_PORT || 9237, base = process.env.MOBILE_BASE_URL || 'http://127.0.0.1:3001';
const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise(r => ws.once('open', r));
let id = 0; const pending = new Map();
ws.on('message', bytes => { const m = JSON.parse(bytes); if (m.id) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } });
const call = (method, params = {}) => new Promise((resolve, reject) => { const key = ++id; pending.set(key, { resolve, reject }); ws.send(JSON.stringify({ id: key, method, params })); });
const evaluate = async expression => { const r = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const pause = ms => new Promise(r => setTimeout(r, ms));
try {
  await call('Page.enable'); await call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await call('Emulation.setTouchEmulationEnabled', { enabled: false });
  await call('Page.bringToFront');
  await call('Page.navigate', { url: base + '/#tools' }); await pause(1800);
  for (let attempt = 0; attempt < 100; attempt++) { if (await evaluate(`!!document.querySelector('.tools-page .tool-card')`)) break; await pause(100); }
  const checks = [];
  for (const theme of ['light', 'dark']) {
    await evaluate(`document.documentElement.dataset.theme='${theme}'`);
    await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 }); await pause(250);
    await evaluate(`document.querySelector('.tools-page .tool-card').scrollIntoView({block:'center'})`); await pause(1000);
    const before = await evaluate(`(()=>{const e=document.querySelector('.tools-page .tool-card'),r=e.getBoundingClientRect(),s=getComputedStyle(e);return{x:r.x,y:r.y,width:r.width,height:r.height,transform:s.transform,outline:s.outlineColor,transition:s.transitionProperty,icon:getComputedStyle(e.querySelector('.tool-card-icon')).transform}})()`);
    await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: before.x + before.width / 2, y: before.y + before.height / 2 }); await pause(350);
    const after = await evaluate(`(()=>{const e=document.querySelector('.tools-page .tool-card'),r=e.getBoundingClientRect(),s=getComputedStyle(e);return{x:r.x,y:r.y,width:r.width,height:r.height,transform:s.transform,outline:s.outlineColor,icon:getComputedStyle(e.querySelector('.tool-card-icon')).transform}})()`);
    assert.notEqual(after.transform, before.transform, `${theme}: desktop hover pops the tile`);
    assert.equal(after.icon, before.icon, 'icon stays stable');
    const pointer = await evaluate(`({hover:matchMedia('(hover: hover)').matches,fine:matchMedia('(pointer: fine)').matches,hovered:document.querySelector('.tools-page .tool-card').matches(':hover')})`);
    assert.equal(pointer.hover, true, 'desktop hover capability: ' + JSON.stringify(pointer));
    assert.equal(pointer.hovered, true, 'mouse reaches the tile: ' + JSON.stringify(pointer));
    assert.equal(after.outline, before.outline, 'hover has no outline');
    const lean = async (fraction) => {
      await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: before.x + before.width * fraction, y: before.y + before.height * .25 }); await pause(350);
      return evaluate("parseFloat(document.querySelector('.tools-page .tool-card').style.getPropertyValue('--ry'))");
    };
    assert.ok(await lean(.2) < 0, 'left edge tilts left');
    assert.ok(await lean(.8) > 0, 'right edge tilts right');
    await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 }); await pause(300);
    const reset = await evaluate(`(()=>{const m=new DOMMatrix(getComputedStyle(document.querySelector('.tools-page .tool-card')).transform);return Math.abs(m.m11-1)+Math.abs(m.m22-1)+Math.abs(m.m41)+Math.abs(m.m42)+Math.abs(m.m13)+Math.abs(m.m23);})()`);
    assert.ok(reset < .01, 'pointer exit restores tile without residual lift or rotation');
    assert.equal(await evaluate(`document.querySelector('.tools-page .tool-card').style.getPropertyValue('--ry')`), '0deg');
    checks.push(theme);
  }
  await call('Emulation.setEmulatedMedia', { features: [{name:'prefers-reduced-motion',value:'reduce'}] });
  const rect = await evaluate("(()=>{const r=document.querySelector('.tools-page .tool-card').getBoundingClientRect();return {x:r.x+20,y:r.y+20};})()");
  await call('Input.dispatchMouseEvent', { type:'mouseMoved',...rect }); await pause(300);
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.tools-page .tool-card')).transform"), 'none', 'reduced motion disables tilt and pop');
  await evaluate("document.querySelector('.tools-page .tool-card').focus()");
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.tools-page .tool-card')).outlineWidth"), '2px', 'keyboard focus remains visible');
  await fs.mkdir('.chrome/mobile-audit', { recursive: true });
  const shot = await call('Page.captureScreenshot', { format: 'png' }); await fs.writeFile('.chrome/mobile-audit/tile-outlines.png', Buffer.from(shot.data, 'base64'));
  console.log('Pointer tilt, pop, exit reset, reduced motion and keyboard focus:', checks.join(', '));
} finally { ws.close(); await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`); }
