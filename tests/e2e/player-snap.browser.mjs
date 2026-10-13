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
  await call('Page.enable');await call('Runtime.enable');await call('Emulation.setDeviceMetricsOverride',{width:1280,height:844,deviceScaleFactor:1,mobile:false});
  await call('Page.navigate',{url:base+'/tests/fixtures/player-notes-preview.html'});await waitFor('!!document.querySelector(".music-dock-bar")');
  await evaluate('(async()=>{const {setToolSetting}=await import("/js/lib/tool-settings.js");setToolSetting("music","playerPlacement","floating")})()');await pause(300);
  const start=await evaluate('document.querySelector(".music-dock-info").getBoundingClientRect().toJSON()');
  await call('Input.dispatchMouseEvent',{type:'mousePressed',x:start.left+40,y:start.top+20,button:'left',clickCount:1});
  await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:400,y:280,button:'left',buttons:1});await pause(20);
  const before=await evaluate('document.querySelector(".music-dock").getBoundingClientRect().toJSON()');
  await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:400,y:280,button:'left',clickCount:1});
  const released=await evaluate('(()=>{const d=document.querySelector(".music-dock");return{rect:d.getBoundingClientRect().toJSON(),animations:d.getAnimations().map(a=>a.effect.getTiming().duration)}})()');
  assert.ok(released.animations.includes(360),'release animates to the corner');
  assert.ok(Math.abs(released.rect.left-before.left)<150,'release starts near the dragged position');
  await pause(450);const corner=await evaluate('document.querySelector(".music-dock").getBoundingClientRect().toJSON()');assert.ok(corner.left<=9&&corner.top<=80,'settles in the nearest corner');
  await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await call('Input.dispatchMouseEvent',{type:'mousePressed',x:corner.left+40,y:corner.top+20,button:'left',clickCount:1});await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:850,y:450,buttons:1});await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:850,y:450,button:'left',clickCount:1});
  assert.equal(await evaluate('document.querySelector(".music-dock").getAnimations().some(a=>a.effect.getTiming().duration===360)'),false,'reduced motion settles immediately');
  for(const width of [320,390,768]) {
    await call('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});
    await evaluate('(async()=>{const {setToolSetting}=await import("/js/lib/tool-settings.js");setToolSetting("music","playerPlacement","header")})()');await pause(150);await evaluate('document.querySelector(".music-dock-reveal").click()');await pause(100);
    const gutter=await evaluate('(()=>{const b=document.querySelector(".music-dock-bar").getBoundingClientRect(),c=document.querySelector(".music-dock-controls").getBoundingClientRect(),t=document.querySelector(".music-dock-text").getBoundingClientRect();return{top:c.top-b.top,bottom:b.bottom-c.bottom,right:b.right-c.right,titleLeft:t.left-b.left}})()');
    assert.ok(Math.abs(gutter.top-gutter.bottom)<1&&Math.abs(gutter.top-gutter.right)<1,JSON.stringify(gutter));assert.ok(gutter.titleLeft>=15&&gutter.titleLeft<=17,JSON.stringify(gutter));
    assert.equal(await evaluate('[...document.querySelectorAll(".nt [placeholder], .nt [data-placeholder]")].some(e=>e.getAttribute("placeholder")||e.getAttribute("data-placeholder"))'),false,'Notes has no default placeholder text');
  }
  assert.deepEqual(errors,[]);console.log('PASS: real drag glides to the corner, reduced motion, equal phone control gutters and no Notes placeholders');
}finally{ws.close();await fetch('http://127.0.0.1:'+port+'/json/close/'+target.id).catch(()=>{});}
