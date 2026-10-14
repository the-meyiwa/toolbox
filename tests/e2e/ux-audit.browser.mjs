import assert from 'node:assert/strict';
import WebSocket from 'ws';
import fs from 'node:fs/promises';
const port = process.env.MOBILE_CDP_PORT || 9237, base = process.env.MOBILE_BASE_URL || 'http://127.0.0.1:3001';
const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise(resolve => socket.once('open', resolve));
let sequence = 0;
const pending = new Map(), errors = [];
socket.on('message', bytes => {
  const message = JSON.parse(bytes);
  if (message.id) { const job = pending.get(message.id); pending.delete(message.id); message.error ? job.reject(Error(message.error.message)) : job.resolve(message.result); }
  else if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
});
const call = (method, params = {}) => new Promise((resolve, reject) => { const id = ++sequence; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })); });
const evaluate = async expression => { const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true }); if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text); return result.result.value; };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function wait(expression) { for (let i = 0; i < 180; i++) { if (await evaluate(expression)) return; await pause(80); } throw Error('Timed out: ' + expression); }
async function click(selector, touch = false, count = 1) {
  await wait(`!!document.querySelector(${JSON.stringify(selector)})`);
  await wait(`(()=>{let el=document.querySelector(${JSON.stringify(selector)});while(el){if(el.getAnimations().some(a=>a.playState==='running'&&a.effect?.getTiming().iterations!==Infinity))return false;el=el.parentElement;}return true;})()`);
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center',behavior:'instant'})`);
  const r = await evaluate(`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().toJSON()`), x = r.x + r.width / 2, y = r.y + r.height / 2;
  if (touch) { await call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 0 }] }); await call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); }
  else { await call('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: count }); await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: count }); }
}
async function enter() { await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }); await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }); }
async function navigate(path, ready) { await call('Page.navigate', { url: base + path }); await wait(`location.href===${JSON.stringify(base+path)} && (${ready})`); }
async function size(width, height = 844) { await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width <= 768 }); }
try {
  await call('Runtime.enable'); await call('Page.enable');
  for (const width of [320, 390, 768, 1280]) {
    await size(width);
    await navigate('/tests/fixtures/music-listening.html?theme=dark&library=1', 'window.fixtureReady');
    await click('#fixture-play'); await click('.music-dock-info');
    await wait('!!document.querySelector(".music-full-player") && !document.documentElement.dataset.musicPlayerMorph');
    const geometry = await evaluate(`(()=>{const selectors=['header','.music-full-stage','.music-full-title','.music-full-seek','.music-full-controls','.music-full-options'];const boxes=selectors.map(s=>document.querySelector('.music-full-content '+s).getBoundingClientRect());return {gaps:boxes.slice(1).map((r,i)=>r.top-boxes[i].bottom),overflow:document.documentElement.scrollWidth>innerWidth,ink:getComputedStyle(document.querySelector('[data-full=playlist]')).color};})()`);
    assert.ok(geometry.gaps.every(gap => gap >= 19.5), JSON.stringify({ width, geometry })); assert.equal(geometry.overflow, false); assert.equal(geometry.ink, 'rgb(250, 250, 250)');
    await click('[data-full=close]'); await wait('!document.querySelector(".music-full-player")');
    await navigate('/tests/fixtures/mobile-files.html', 'window.ready');
    for (const layout of ['split', 'grid', 'list']) {
      await click(`[data-layout="${layout}"].sv-layout-btn`);
      const item = '[data-context-target][data-path="/Home/held-file.txt"]';
      await click(item);
      if (width <= 768) { await wait('!!document.querySelector(".fv")'); assert.equal(await evaluate('!!document.querySelector("#sv-quicklook-modal")'), false); }
      else { assert.equal(await evaluate('!!document.querySelector(".fv")'), false); await click(item, false, 2); await wait('!!document.querySelector(".fv")'); }
      await click('[data-fv=close]'); await wait('!document.querySelector(".fv") && !history.state?.tbOverlay');
    }
    if (width <= 768) {
      await click('[data-context-target][data-path="/Home/held-file.txt"]', true); await wait('!!document.querySelector(".fv")');
      await click('[data-fv=close]'); await wait('!document.querySelector(".fv")');
      const auditFolder=`/Home/UX audit folder ${width}-${Date.now()}`;
      await evaluate(`window.fixtureFS.mkdir(${JSON.stringify(auditFolder)})`);
      await wait(`!!document.querySelector(${JSON.stringify(`[data-context-target][data-path="${auditFolder}"]`)})`);
      await click(`[data-context-target][data-path="${auditFolder}"]`);
      await wait(`!!document.querySelector(${JSON.stringify(`[data-nav-path="${auditFolder}"].is-current`)})`);
    }
    console.log(`PASS: ${width}px spaced player, glass contrast, Files open behavior in all three views and folder navigation`);
  }

  await size(390);
  await navigate('/tests/fixtures/mobile-files.html', 'window.ready');
  await evaluate(`(async()=>{const {showDialog}=await import('/js/lib/dialog.js');window.answer='pending';showDialog({type:'confirm',title:'Audit cancel',message:'Disposable keyboard check',destructive:true}).then(result=>window.answer=result);})()`);
  assert.equal(await evaluate('document.activeElement.classList.contains("custom-dialog-cancel")'), true); await enter(); await wait('window.answer!=="pending"'); assert.equal(await evaluate('window.answer'), false);
  await evaluate(`(async()=>{const {showDialog}=await import('/js/lib/dialog.js');window.answer='pending';showDialog({type:'prompt',title:'First',message:'First field'}).then(result=>window.answer=result);showDialog({type:'prompt',title:'Second',message:'Second field'});})()`);
  await pause(200); assert.equal(await evaluate('document.activeElement.closest(".custom-dialog-window").querySelector("h3").textContent'), 'Second');
  await evaluate(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true,cancelable:true}))`); assert.equal(await evaluate('document.querySelectorAll(".custom-dialog-window").length'), 1);
  await size(390, 360); await pause(150);
  const fit = await evaluate('document.querySelector(".custom-dialog-window").getBoundingClientRect().toJSON()'); assert.ok(fit.top >= 0 && fit.bottom <= 360, JSON.stringify(fit));
  await click('.custom-dialog-cancel'); await wait('!document.querySelector(".custom-dialog-window")'); await size(390);
  console.log('PASS: Cancel owns Enter, composing input does not submit, replacing dialogs preserves focus, keyboard-sized viewport fits');

  await evaluate(`(async()=>{const {openFileViewer}=await import('/js/lib/file-viewer.js');const first={name:'first.txt',text:'first',type:'text/plain'},last={name:'last.txt',text:'last',type:'text/plain'};await Promise.all([openFileViewer(first),openFileViewer(last)]);})()`);
  await pause(170); assert.equal(await evaluate('document.querySelectorAll(".fv").length'), 1); assert.equal(await evaluate('document.documentElement.classList.contains("fv-open")'), true); assert.ok(await evaluate('document.querySelector(".fv").textContent.includes("last.txt")'));
  await click('[data-fv=close]'); await wait('!document.querySelector(".fv")');
  console.log('PASS: rapid file opening keeps one viewer with the latest file and correct scrolling/focus ownership');

  await evaluate(`(async()=>{const root=document.createElement('section');root.id='output-audit';root.innerHTML='<div class="tool-output">\\n  <span>Result</span>\\n </div><div class="unrelated"></div>';document.body.append(root);const {observeToolOutputs}=await import('/js/lib/output-cleanup.js');window.outputWatch=observeToolOutputs(root);window.wholeScans=0;const scan=root.querySelectorAll.bind(root);root.querySelectorAll=selector=>{if(selector==='.tool-output')window.wholeScans++;return scan(selector);};root.querySelector('.unrelated').textContent='Clock changed';})()`);
  await pause(80); assert.equal(await evaluate('window.wholeScans'), 0);
  await evaluate(`document.querySelector('#output-audit .tool-output').innerHTML=${JSON.stringify('\n   Updated result\n  ')}`); await pause(80); assert.equal(await evaluate('document.querySelector("#output-audit .tool-output").textContent'), 'Updated result'); await evaluate('window.outputWatch.disconnect();document.querySelector("#output-audit").remove()');
  console.log('PASS: unrelated updates cause zero whole-tool output scans; actual output whitespace still cleans');

  await evaluate(`(async()=>{const {openPalette}=await import('/js/lib/palette.js');openPalette('text');})()`);
  await wait('document.querySelectorAll(".pal-row").length>=8'); await pause(300);
  const scrolled = await evaluate(`(()=>{const list=document.querySelector('.pal-list');list.scrollTop=120;return list.scrollTop;})()`);
  assert.ok(scrolled > 0);
  await evaluate(`(()=>{const list=document.querySelector('.pal-list'),box=list.getBoundingClientRect(),row=[...list.querySelectorAll('.pal-row')].find(el=>{const r=el.getBoundingClientRect();return r.top<box.top&&r.bottom>box.top;})||list.querySelectorAll('.pal-row')[3];row.dispatchEvent(new MouseEvent('mousemove',{bubbles:true}));document.querySelector('#pal-input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true,cancelable:true}));})()`);
  assert.equal(await evaluate('document.querySelector(".pal-list").scrollTop'), scrolled);
  assert.equal(await evaluate('document.querySelector(".pal").hidden'), false);
  await click('.pal-close');
  console.log('PASS: search pointer selection preserves reading position and composing Enter does not navigate');

  await call('Page.addScriptToEvaluateOnNewDocument', { source: `const interval=window.setInterval;window.setInterval=(fn,ms,...args)=>{if(String(fn).includes('refreshConversations')&&String(fn).includes('refreshMessages'))window.refreshPoll=fn;return interval(fn,ms,...args);};window.fixtureHidden=false;Object.defineProperty(document,'hidden',{configurable:true,get:()=>window.fixtureHidden});` });
  await navigate('/tests/fixtures/assistant-messages-polish.html?human=1', 'window.fixtureReady');
  await wait('!!window.refreshPoll && window.fixtureMessageReads.length>=1 && document.querySelector(".msx").classList.contains("has-chat")');
  await pause(100); await click('#msx-back');
  const readBase = await evaluate('window.fixtureMessageReads.length');
  await evaluate(`window.fixtureHoldMessageReads=true;window.fixtureHumanMessages.push({id:'audit-first',conversation_id:'fixture-human-chat',sender_id:'fixture-recipient',body:'First chat result',kind:'text',payload:{},created_at:new Date().toISOString()},{id:'audit-second',conversation_id:'fixture-second-chat',sender_id:'fixture-other',body:'Second chat result',kind:'text',payload:{},created_at:new Date().toISOString()});`);
  await click('[data-conversation=fixture-human-chat]'); await wait('window.fixtureMessageReleases.length===1');
  await evaluate('window.refreshPoll();window.refreshPoll();window.refreshPoll()'); await pause(100);
  assert.equal(await evaluate('window.fixtureMessageReads.length'), readBase + 1);
  await evaluate(`window.fixtureHidden=true;document.dispatchEvent(new Event('visibilitychange'));window.refreshPoll()`); await pause(80); assert.equal(await evaluate('window.fixtureMessageReads.length'), readBase + 1);
  await evaluate(`window.fixtureHidden=false;document.dispatchEvent(new Event('visibilitychange'));document.querySelector('.msx-back').click()`);
  await click('[data-conversation=fixture-second-chat]'); await wait('window.fixtureMessageReleases.length===2');
  await evaluate('window.fixtureMessageReleases.find(r=>r.id==="fixture-human-chat").resolve()'); await pause(100); assert.equal(await evaluate('document.querySelector("#msx-stream").textContent.includes("First chat result")'), false);
  await evaluate('window.fixtureMessageReleases.find(r=>r.id==="fixture-second-chat").resolve()'); await wait('document.querySelector("#msx-stream").textContent.includes("Second chat result")');
  console.log('PASS: Messages coalesces slow reads, skips hidden polling and rejects former-chat responses');

  await call('Page.addScriptToEvaluateOnNewDocument', { source: `window.workbenchFrames=0;const original=requestAnimationFrame;window.requestAnimationFrame=fn=>{if(new Error().stack.includes('/music/workbench.js'))window.workbenchFrames++;return original(fn);};` });
  await navigate('/tests/fixtures/music-subsystem.html?case=ux-audit#beat-maker', 'window.fixtureReady');
  const idle = await evaluate('window.workbenchFrames'); await pause(500); assert.equal(await evaluate('window.workbenchFrames'), idle);
  await click('[data-action=play]'); await pause(250); assert.ok(await evaluate('window.workbenchFrames') > idle);
  await click('[data-action=pause]'); await pause(100); const paused = await evaluate('window.workbenchFrames'); await pause(350); assert.equal(await evaluate('window.workbenchFrames'), paused); assert.equal(await evaluate('window.fixtureTool.persist'), false);
  console.log('PASS: Music editor schedules zero visual frames while stopped or paused; playback still animates');
  assert.deepEqual(errors, []);
} catch (error) {
  await fs.mkdir('.chrome/ux-audit', { recursive: true });
  const screenshot = await call('Page.captureScreenshot');
  await fs.writeFile('.chrome/ux-audit/failure.png', Buffer.from(screenshot.data, 'base64'));
  console.error('AUDIT FAILURE STATE', await evaluate('({url:location.href,active:document.activeElement?.outerHTML,body:document.body.innerHTML.slice(-12000)})'));
  throw error;
} finally { socket.close(); await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`); }
