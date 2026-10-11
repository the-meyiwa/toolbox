import WebSocket from 'ws';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const port = process.env.MOBILE_CDP_PORT || 9237;
const base = process.env.MOBILE_BASE_URL || 'http://127.0.0.1:3001';
const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise(resolve => socket.once('open', resolve));
let counter = 0; const pending = new Map(), errors = [];
socket.on('message', bytes => { const message = JSON.parse(bytes); if (message.id) { const p = pending.get(message.id); pending.delete(message.id); message.error ? p.reject(new Error(message.error.message)) : p.resolve(message.result); } else if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text); });
const call = (method, params = {}) => new Promise((resolve, reject) => { const id = ++counter; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })); });
const evaluate = async expression => { const r = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const waitFor = async expression => { for (let i = 0; i < 200; i++) { if (await evaluate(expression)) return; await delay(50); } throw new Error(`Timed out: ${expression}`); };
const submit = async text => evaluate(`document.querySelector('.ast-input').value=${JSON.stringify(text)};document.querySelector('.ast-input').dispatchEvent(new Event('input'));document.querySelector('.ast-composer').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));`);
try {
  await call('Runtime.enable'); await call('Page.enable');
  await call('Emulation.setDeviceMetricsOverride', { width:1280,height:800,deviceScaleFactor:1,mobile:false });
  await call('Page.navigate',{url:base+'/tests/fixtures/notes-player.html'});
  await waitFor('!!document.querySelector(".nt-body details") && !!document.querySelector(".music-dock-bar").style.getPropertyValue("--music-art-0")');
  await evaluate('document.querySelector("#roundtrip").click()');
  assert.equal(await evaluate('document.querySelector("#result").textContent'),'Round trip passed');
  assert.equal(await evaluate('document.querySelectorAll(".nt-body code.tb-code-string").length'),2);
  assert.equal(await evaluate('(()=>{const p=document.querySelector(".music-dock-bar").getBoundingClientRect(),s=document.querySelector("#header-search-btn").getBoundingClientRect();return p.right<=s.left&&Math.abs(p.top+p.height/2-s.top-s.height/2)<2})()'),true,'player sits immediately before Search');
  assert.ok(await evaluate('parseFloat(getComputedStyle(document.querySelector(".music-dock-progress")).height)>30'),'progress fills the player height');
  await evaluate('document.querySelector(".nt-body").focus();const r=document.createRange();r.selectNodeContents(document.querySelector(".nt-body"));r.collapse(false);getSelection().removeAllRanges();getSelection().addRange(r)');
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'k',code:'KeyK',modifiers:2});
  assert.equal(await evaluate('document.querySelector(".nt-assistant-query").dataset.placeholder'),'What can I do for you?');
  assert.equal(await evaluate('document.querySelector(".nt-assistant-tag").closest(".nt-body")!==null'),true);
  for(const width of [320,390,768]) {
    await call('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true}); await delay(200);
    assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true,width+'px overflow');
  }
  assert.deepEqual(errors,[]);
  console.log('Notes codes, toggle round trip, inline Assistant, player placement/fill and phone fit passed.');
} finally { socket.close(); await fetch('http://127.0.0.1:'+port+'/json/close/'+target.id).catch(()=>{}); }
