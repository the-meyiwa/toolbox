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
await call('Page.enable');await call('Runtime.enable');
await call('Page.addScriptToEvaluateOnNewDocument',{source:'try { localStorage.setItem("toolbox_quickstart_startup","off"); } catch {}'});
await call('Emulation.setDeviceMetricsOverride',{width:1280,height:844,deviceScaleFactor:1,mobile:false});
await call('Page.navigate',{url:base+'/#home'});await waitFor('!!document.querySelector(".home-footer")');
await evaluate('import("/js/app.js").then(()=>true)');
await evaluate('document.querySelector("[aria-label=\\"Close the guide\\"]")?.click()');
assert.equal(await evaluate('!!document.querySelector("#home-assistant-banner")'),false);
assert.equal(await evaluate('document.querySelector(".home-footer").hidden'),true);
assert.equal(await evaluate('!!document.querySelector("#desktop-nav-links a[href=\\"#about\\"]")'),false);
assert.equal(await evaluate('getComputedStyle(document.querySelector("#header-about-link")).display'),'none');
await evaluate(`localStorage.setItem('toolbox_activities_v1:anon',JSON.stringify(['calculator','notes','word-counter','calendar','music','json-formatter'].map((toolId,i)=>({toolId,title:toolId,route:'#'+toolId,at:Date.now()-i*1000,device:'This device'}))));window.dispatchEvent(new Event('toolbox:usagechange'));`);
await waitFor('document.querySelectorAll("#home-continuations a").length===4');
assert.deepEqual(await evaluate('[...document.querySelectorAll("#home-continuations a")].map(el=>el.dataset.tool)'),['calculator','notes','word-counter','calendar'],'Continue working shows just the four most recent tools');
await call('Input.dispatchKeyEvent',{type:'keyDown',key:'End',code:'End',windowsVirtualKeyCode:35});
await waitFor('!document.querySelector(".home-footer").hidden');
await call('Input.dispatchKeyEvent',{type:'keyUp',key:'End',code:'End',windowsVirtualKeyCode:35});
await evaluate('location.hash="#tools"');await waitFor('document.body.classList.contains("on-tools") || document.querySelector("#home-view").classList.contains("hidden")');
await evaluate('location.hash="#home"');await waitFor('!document.querySelector("#home-view").classList.contains("hidden")');
assert.equal(await evaluate('document.querySelector(".home-footer").hidden'),true,'returning home hides the footer until another downward scroll');
await call('Input.dispatchMouseEvent',{type:'mouseWheel',x:500,y:400,deltaX:0,deltaY:180});
await waitFor('!document.querySelector(".home-footer").hidden');
for(const width of [320,390,768]) {
 await call('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});
 await call('Emulation.setTouchEmulationEnabled',{enabled:true});
 await call('Page.navigate',{url:base+'/#tools'});await waitFor('!!document.querySelector(".tool-card")');
 assert.equal(await evaluate('!!document.querySelector(".tool-card[href=\\"#video-editor\\"]")'),false);
 assert.equal(await evaluate('!!document.querySelector(".tool-card[href=\\"#uml-diagram\\"]")'),false);
 assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
}
await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
await call('Page.navigate',{url:base+'/tests/fixtures/mobile-ecosystem.html'});await waitFor('window.fixtureReady===true');
await pause(300);
assert.equal(await evaluate('document.querySelectorAll("[data-file-actions]").length'),4);
assert.equal(await evaluate('document.querySelector("#cpg-root").dataset.mobView'),'assistant');
assert.equal(await evaluate('getComputedStyle(document.querySelector(".cpg-editor-col")).display'),'none');
assert.notEqual(await evaluate('getComputedStyle(document.querySelector("#cpg-assistant-panel")).display'),'none');
await evaluate('document.querySelector("[data-file-actions]").scrollIntoView({block:"start"})');await pause(150);
await click('[data-file-actions]');await waitFor('!!document.querySelector("#toolbox-context-menu")');
assert.equal(await evaluate('document.querySelectorAll("#toolbox-context-menu").length'),1);
assert.ok(await evaluate('document.querySelector("#toolbox-context-menu").textContent.includes("Get info")'));
await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await pause(400);
await evaluate('document.querySelector(".ml-att").scrollIntoView({block:"start"})');await pause(150);
const r=await evaluate('document.querySelector(".ml-att").getBoundingClientRect().toJSON()');
await evaluate('window.touchLog=[];for(const type of ["touchstart","touchmove","touchend","contextmenu","scroll"])document.addEventListener(type,e=>window.touchLog.push({type,target:e.target.tagName,file:e.target.closest?.("[data-tb-file]")?.dataset.tbFile,handled:e.toolboxPressHandled}),true)');
assert.ok(await evaluate(`document.elementFromPoint(${r.left+15},${r.top+15})?.closest('[data-tb-file]')`),'hold target is the attachment');
await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:r.left+15,y:r.top+15,id:0}]});await pause(600);
await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await pause(300);
assert.equal(await evaluate('document.querySelectorAll("#toolbox-context-menu").length'),1,'held attachment opens one stable menu: '+JSON.stringify(await evaluate('window.touchLog')));
const onlineQueued=await evaluate('(async()=>{const {setToolSetting}=await import("/js/lib/tool-settings.js");const store=await import("/js/lib/playground/store.js");const ws=(await store.listWorkspaces())[0];setToolSetting("code-playground","workspaceStorage","online");try {await store.putWorkspace(ws);const db=await new Promise((resolve,reject)=>{const r=indexedDB.open("toolbox_workspace_sync",1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});const rows=await new Promise((resolve,reject)=>{const r=db.transaction("outbox").objectStore("outbox").getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});db.close();return rows.some(r=>r.explicit&&r.id.startsWith("playground:")&&r.value.files.files["README.md"]==="Fixture")}finally{setToolSetting("code-playground","workspaceStorage","offline")}})()');
assert.equal(onlineQueued,true,'Online workspace selection queues a complete snapshot without changing global storage preferences');
await call('Page.navigate',{url:base+'/tests/fixtures/player-notes-preview.html'});await waitFor('!!document.querySelector(".nt")');
assert.ok(await evaluate('[...document.querySelector(".nt").querySelectorAll("*")].every(el=>getComputedStyle(el).animationName==="none")'));
assert.ok(await evaluate('[...document.querySelector(".nt").querySelectorAll("button")].some(el=>parseFloat(getComputedStyle(el).transitionDuration)>=.4)'));
await call('Page.navigate',{url:base+'/#word-counter'});await waitFor('document.body?.dataset.toolId==="word-counter" && !!document.querySelector("#viewport-content textarea")');
const received=await evaluate('(async()=>{const {openIn}=await import("/js/lib/interop.js");return openIn("text-transformer",{kind:"text",name:"transfer.txt",text:"carry this exact text",from:"word-counter"})})()');
assert.equal(received.accepted,true);
assert.equal(await evaluate('document.querySelector("#viewport-content textarea").value'),'carry this exact text');
assert.deepEqual(errors,[]);console.log('PASS: mobile catalog, assistant-only Playground, attachment menus, Notes motion and home/footer behavior');
} finally { ws.close();await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(()=>{}); }
