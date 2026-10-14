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
  await call('Emulation.setDeviceMetricsOverride',{width:1280,height:844,deviceScaleFactor:1,mobile:false});
  await call('Page.navigate',{url:base+'/tests/fixtures/online-search.html'}); await waitFor('window.ready');
  await evaluate('document.querySelector("[data-storage=online]").click()');
  assert.match(await evaluate('document.querySelector(".sv-body").textContent'),/Loading online files/);
  await waitFor('document.querySelector(".sv-body").textContent.includes("Existing online document")');
  assert.equal(await evaluate('window.requests.length'),1,'entry fetches without uploading');
  await evaluate('window.dispatchEvent(new CustomEvent("toolbox:authchange"))');await pause(350);
  assert.equal(await evaluate('window.requests.length'),1,'same-account refresh does not repeat listing');
  await evaluate('document.querySelector("#search").click()');await waitFor('document.activeElement.id==="pal-input"');
  for(const text of ['ca','lc','ulator']) {
    await call('Input.insertText',{text});await evaluate('window.dispatchEvent(new CustomEvent("toolbox:authchange"))');await pause(200);
    assert.equal(await evaluate('document.activeElement.id'),'pal-input');assert.equal(await evaluate('document.querySelector(".pal").hidden'),false);
  }
  assert.equal(await evaluate('document.querySelector("#pal-input").value'),'calculator');
  await evaluate('setOwner("files-fixture-bob")');await pause(300);
  assert.equal(await evaluate('document.querySelector(".pal").hidden'),true,'account change dismisses search');
  await waitFor('document.querySelector(".sv-body").textContent.includes("Bob online document")');
  assert.doesNotMatch(await evaluate('document.querySelector(".sv-body").textContent'),/Existing online document/);
  await evaluate('setOwner(null)');await pause(100);
  assert.equal(await evaluate('document.querySelector("[data-storage=offline]").getAttribute("aria-pressed")'),'true');
  await evaluate('setOwner("files-fixture-new");window.failListing=true;document.querySelector("[data-storage=online]").click()');
  await waitFor('!!document.querySelector("[data-act=reload-online]")');
  const attempts=await evaluate('window.requests.length');await pause(500);assert.equal(await evaluate('window.requests.length'),attempts,'failed listing does not loop');
  await evaluate('window.failListing=false;document.querySelector("[data-act=reload-online]").click()');
  await waitFor('document.querySelector(".sv-body").textContent.includes("Bob online document")');
  assert.equal(await evaluate('window.requests.every(r=>r.method==="GET")'),true,'listing never uploads');
  await evaluate('window.holdListing=true;setOwner("files-fixture-old");setOwner("files-fixture-current")');await waitFor('window.releases.length===2');
  await evaluate('window.holdListing=false;window.releases[1]()');await pause(200);await evaluate('window.releases[0]()');await pause(200);
  assert.equal(await evaluate('document.querySelector("[data-storage=online]").getAttribute("aria-pressed")'),'true');
  console.log('PASS: online entry without upload, retry, account races and uninterrupted desktop typing');
  for(const width of [320,390,768,1280]) {
    await call('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<=768});await call('Emulation.setTouchEmulationEnabled',{enabled:width<=768});
    await call('Page.navigate',{url:base+'/tests/fixtures/player-notes-preview.html'});await waitFor('!!document.querySelector(".music-dock-bar.is-header-player:not([hidden])")');await pause(250);
    assert.equal(await evaluate('document.querySelector(".music-dock-controls").inert'),true,'header controls hidden initially');
    const titleWidth=await evaluate('document.querySelector(".music-dock-info").getBoundingClientRect().width');
    if(width<=768) assert.ok(await evaluate('document.querySelector(".music-dock-info").getBoundingClientRect().height')>=44,'left-side title target fills the player height');
    const gutters=await evaluate('(()=>{const p=document.querySelector(".music-dock-bar").getBoundingClientRect(),h=document.querySelector("#app-header").getBoundingClientRect();return{top:p.top-h.top,bottom:h.bottom-p.bottom}})()');
    assert.ok(gutters.top>=(width<=768?3:4)&&Math.abs(gutters.top-gutters.bottom)<=1.1,JSON.stringify(gutters));
    await click('.music-dock-reveal');assert.equal(await evaluate('document.querySelector(".music-dock-controls").inert'),false);
    assert.equal(await evaluate('document.querySelector(".music-dock-bar").classList.contains("is-seeking")'),false);
    assert.ok(await evaluate('document.querySelector(".music-dock-info").getBoundingClientRect().width')<titleWidth);
    const leftTap=await evaluate('document.querySelector(".music-dock-bar").getBoundingClientRect().toJSON()');
    await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:leftTap.left+leftTap.width/4,y:leftTap.top+10,id:0}]});
    await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await pause(350);assert.equal(await evaluate('document.querySelector(".music-dock-seek").inert'),false);
    await evaluate('document.querySelector(".music-dock-seek input").value="42";document.querySelector(".music-dock-seek input").dispatchEvent(new Event("change"))');await waitFor('document.querySelector("#result").textContent==="Seeked to 42 seconds"');
    await evaluate('document.querySelector("[aria-label=Title]").focus()');await pause(8300);
    assert.equal(await evaluate('document.querySelector(".music-dock-controls").inert'),true,'eight seconds idle hides controls');
    await waitFor('document.querySelector(".music-dock-info").getBoundingClientRect().width>='+String(titleWidth-1));
    await evaluate('(async()=>{const {setToolSetting}=await import("/js/lib/tool-settings.js");setToolSetting("music","playerPlacement","floating")})()');await pause(350);
    assert.equal(await evaluate('document.querySelector(".music-dock-bar").classList.contains("is-header-player")'),false);assert.equal(await evaluate('document.querySelector(".music-dock-controls").inert'),false);
    assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
    if(width<=768) {
      const fit=await evaluate('(()=>{const d=document.querySelector(".music-dock").getBoundingClientRect();return{bottom:innerHeight-d.bottom,inside:[...document.querySelectorAll(".music-dock-controls button")].filter(b=>b.getClientRects().length).every(b=>{const r=b.getBoundingClientRect();return r.left>=d.left&&r.right<=d.right&&r.width>=44&&r.height>=44}),title:document.querySelector(".music-dock-info").getBoundingClientRect().width}})()');
      assert.ok(fit.bottom>=7&&fit.bottom<=9&&fit.inside&&fit.title>=100,JSON.stringify(fit));
      assert.ok(await evaluate('document.querySelector(".music-dock-bar").getBoundingClientRect().height')<=52,'floating phone player remains a compact single row');
    }
    await pause(8300);assert.equal(await evaluate('document.querySelector(".music-dock-controls").inert'),false,'floating controls stay visible');
    await evaluate('(async()=>{const {setToolSetting}=await import("/js/lib/tool-settings.js");setToolSetting("music","playerPlacement","header")})()');await pause(150);
    assert.equal(await evaluate('document.querySelector(".music-dock-controls").inert'),true,'return to header starts collapsed');
    if(width===390) {
      await click('.music-dock-reveal');const held=await evaluate('document.querySelector(".music-dock-info").getBoundingClientRect().toJSON()');await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:held.left+held.width/3,y:held.top+held.height/2,id:0}]});await pause(600);await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await pause(8300);
      assert.equal(await evaluate('!!document.querySelector("#toolbox-context-menu")'),true);
      assert.equal(await evaluate('document.querySelector(".music-dock-controls").inert'),false,'idle cannot hide an open menu anchor');
      await evaluate('(async()=>{const {closeContextMenu}=await import("/js/lib/context-menu.js");closeContextMenu()})()');
    }
  }
  await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await call('Page.navigate',{url:base+'/#notes'});await waitFor('!!document.querySelector(".nt")');
  await evaluate('document.querySelector(".qs-x")?.click()');await pause(200);
  await evaluate('(async()=>{const {mountMusicDock}=await import("/js/lib/music/dock.js");const {setToolSetting}=await import("/js/lib/tool-settings.js");setToolSetting("music","playerPlacement","floating");mountMusicDock({setDockHost(){},providers:{},onChange(fn){fn({provider:"fixture",playing:false,item:{title:"A song in Toolbox",artist:"Local test"},position:1000,duration:100000})},control:async()=>{},reset(){}})})()');await pause(400);
  assert.equal(await evaluate('(()=>{const d=document.querySelector(".music-dock").getBoundingClientRect();return [...document.querySelectorAll(".nt button")].filter(b=>b.getClientRects().length).every(b=>b.getBoundingClientRect().bottom<d.top)})()'),true,'floating player clears real Notes actions');
  await evaluate('window.testViewport=Object.assign(new EventTarget(),{height:400,width:390,offsetTop:0,offsetLeft:0,scale:1});Object.defineProperty(window,"visualViewport",{configurable:true,value:window.testViewport});window.field=document.createElement("input");document.body.appendChild(window.field);window.field.focus();window.dispatchEvent(new Event("resize"))');await pause(200);
  assert.equal(await evaluate('document.querySelector(".music-dock").getBoundingClientRect().bottom<=400'),true,'floating player clears the keyboard viewport');
  await evaluate('window.field.remove();delete window.visualViewport;window.dispatchEvent(new Event("resize"));(async()=>{const {setToolSetting}=await import("/js/lib/tool-settings.js");setToolSetting("music","playerPlacement","header")})()');
  console.log('PASS: centered header, left/right actions, phone seeking, idle/menu controls, title space, floating and keyboard clearance');assert.deepEqual(errors,[]);
} finally { ws.close();await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(()=>{}); }
