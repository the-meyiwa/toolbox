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
  await fs.mkdir('.chrome/mobile-audit', { recursive: true });
  for (const width of [320, 390, 430, 768, 1280]) {
    await call('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: width <= 768 });
    await call('Emulation.setTouchEmulationEnabled', { enabled: width <= 768 });
    await call('Page.navigate', { url: base + '/tests/fixtures/player-notes-preview.html' });
    await waitFor('!!document.querySelector(".music-dock-bar.is-header-player:not([hidden])")');
    for (const theme of ['light', 'dark']) {
      await evaluate(`document.documentElement.dataset.theme=${JSON.stringify(theme)}`);
      await pause(450);
      await evaluate('document.querySelector(".music-dock-reveal").click()'); await pause(300);
      const geometry = await evaluate(`(()=>{
        const player=document.querySelector('.music-dock-bar'), controls=player.querySelector('.music-dock-controls');
        const p=player.getBoundingClientRect(), c=controls.getBoundingClientRect(), style=getComputedStyle(player);
        return {top:c.top-p.top-parseFloat(style.borderTopWidth),bottom:p.bottom-c.bottom-parseFloat(style.borderBottomWidth),right:p.right-c.right-parseFloat(style.borderRightWidth),
          page:document.documentElement.scrollWidth, buttons:[...controls.querySelectorAll('button')].filter(b=>b.getClientRects().length).map(b=>({act:b.dataset.act,width:b.offsetWidth,height:b.offsetHeight})),
          nestedRadius:parseFloat(getComputedStyle(controls).borderRadius),outerRadius:parseFloat(style.borderRadius)};
      })()`);
      assert.ok(Math.abs(geometry.top - geometry.bottom) < 1, JSON.stringify(geometry));
      assert.ok(Math.abs(geometry.top - geometry.right) < 1, JSON.stringify(geometry));
      assert.ok(geometry.nestedRadius < geometry.outerRadius);
      assert.ok(geometry.page <= width, `${width}px player overflow`);
      if (width <= 768) {
        assert.deepEqual(geometry.buttons.map(b => b.act), width <= 380 ? ['favorite', 'toggle', 'more'] : ['favorite', 'toggle', 'next', 'more']);
        assert.ok(geometry.buttons.every(b => b.width >= 44 && b.height >= 44));
        assert.equal(geometry.outerRadius,20);
      }
      const before=await evaluate('document.querySelector(".music-dock-favorite").getAttribute("aria-pressed")');
      await evaluate('document.querySelector(".music-dock-favorite").click()');await pause(30);
      assert.equal(await evaluate('document.querySelector(".music-dock-favorite").getAttribute("aria-pressed")'),String(before!=='true'),'favorites use the shared library action');
      const screenshot = await call('Page.captureScreenshot', { format: 'png' });
      await fs.writeFile(`.chrome/mobile-audit/player-spacing-${theme}-${width}.png`, Buffer.from(screenshot.data, 'base64'));
    }
    if (width <= 768) {
      await click('.music-dock-controls [data-act="toggle"]');
      assert.equal(await evaluate('document.querySelector(".music-dock-main").getAttribute("aria-label")'), 'Play');
      await click('.music-dock-more');
      await waitFor('!!document.querySelector("#toolbox-context-menu")');
      assert.match(await evaluate('document.querySelector("#toolbox-context-menu").textContent'), /Previous track/);
      await click('#toolbox-context-menu [aria-label="Stop and close"]');
      assert.equal(await evaluate('document.querySelector(".music-dock-bar").hidden'), true, 'overflow stop action works');
    }
  }
  console.log('PASS: balanced player insets, nested radii, 44px phone targets, playback and overflow actions at 320/390/430/768/1280px in light/dark');

  await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await call('Page.navigate', { url: base + '/#calculator' });
  await waitFor('!!document.querySelector(".calc-mode-bar")');
  await evaluate('document.querySelector(".qs-x")?.click()'); await pause(350);
  await click('.calc-mode-btn[data-mode="scientific"]');
  const scroll = await evaluate(`(()=>{const bar=document.querySelector('.calc-mode-bar'), body=document.querySelector('.calc-views-container');body.scrollTop=body.scrollHeight;return {barHeight:bar.clientHeight,barScroll:bar.scrollHeight,scroll:body.scrollTop,overflow:getComputedStyle(body).overflowY}})()`);
  assert.ok(scroll.barScroll <= scroll.barHeight + 1, JSON.stringify(scroll));
  assert.ok(scroll.scroll > 0, 'Scientific content can scroll independently');

  // A controlled VisualViewport exercises the keyboard layout path without
  // claiming Chromium emulation reproduces the physical iOS keyboard.
  await evaluate(`window.testViewport=Object.assign(new EventTarget(),{height:400,width:390,offsetTop:0,offsetLeft:0,scale:1});Object.defineProperty(window,'visualViewport',{configurable:true,value:window.testViewport});window.testField=document.createElement('input');document.body.appendChild(window.testField);window.testField.focus();window.dispatchEvent(new Event('resize'))`);
  await pause(150);
  assert.equal(await evaluate('document.documentElement.style.getPropertyValue("--app-height")'), '400px');
  assert.equal(await evaluate('document.querySelector("#main").getBoundingClientRect().height'), 400);
  await evaluate('window.testViewport.scale=2;window.dispatchEvent(new Event("resize"))'); await pause(100);
  assert.equal(await evaluate('document.documentElement.style.getPropertyValue("--app-height")'), '', 'pinch zoom does not resize the document');
  await evaluate('window.testField.remove();delete window.visualViewport;window.dispatchEvent(new Event("resize"))'); await pause(100);
  assert.equal(await evaluate('document.documentElement.classList.contains("tb-keyboard-open")'), false);
  console.log('PASS: independent Calculator scrolling, keyboard viewport resize/recovery, and pinch-zoom preservation');

  await evaluate(`(async()=>{const {installMobileShortcutHints}=await import('/js/lib/mobile-shortcut-hints.js');window.stopHints=installMobileShortcutHints();const b=document.createElement('button');b.id='hint-test';b.title='Run (Ctrl+Enter)';document.body.appendChild(b)})()`); await pause(100);
  assert.equal(await evaluate('document.querySelector("#hint-test").title'), 'Run');
  await evaluate('document.querySelector("#hint-test").title="Run latest"'); await pause(100);
  await call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 844, deviceScaleFactor: 1, mobile: false }); await pause(150);
  assert.equal(await evaluate('document.querySelector("#hint-test").title'), 'Run latest', 'desktop restoration cannot resurrect a stale label');
  await evaluate('window.stopHints()');
  console.log('PASS: dynamic shortcut hints preserve the newest action label across resizing');
  await evaluate(`const pane=document.createElement('section');pane.id='narrow-workspace';pane.className='beside-body';pane.style.width='320px';pane.innerHTML='<div class="tool-split"><div>Input</div><div>Result</div></div>';document.body.appendChild(pane)`);
  assert.equal(await evaluate('getComputedStyle(document.querySelector("#narrow-workspace .tool-split")).gridTemplateColumns.split(" ").length'), 1, 'a narrow workspace stacks even on a wide desktop');
  await evaluate('document.querySelector("#narrow-workspace").remove()');
  console.log('PASS: shared split panes respond to container width on desktop');
  await evaluate(`const pane=document.createElement('section');pane.id='fixed-workspace';pane.className='beside-body';pane.style.width='320px';pane.innerHTML='<div id="fixed-menu-probe" style="position:fixed;top:0;left:0;width:100px;height:100px"></div>';document.body.appendChild(pane)`);
  assert.equal(await evaluate('document.querySelector("#fixed-menu-probe").getBoundingClientRect().top'), 0, 'workspace responsiveness must not re-anchor fixed overlays');
  await evaluate('document.querySelector("#fixed-workspace").remove()');

  // Mount the real dock inside the complete app header; the simpler Notes
  // fixture intentionally does not contain every account/header action.
  await evaluate(`(async()=>{const {mountMusicDock}=await import('/js/lib/music/dock.js');const {setToolSetting}=await import('/js/lib/tool-settings.js');setToolSetting('music','playerPlacement','header');let listener;const state={provider:'fixture',playing:false,item:{title:'A long song title in the complete Toolbox header',artist:'Local fixture'},position:0,duration:1000};mountMusicDock({setDockHost(){},providers:{},onChange(fn){listener=fn;fn(state)},control:async()=>{},reset(){listener({})}})})()`);
  for (const width of [320, 390, 768]) {
    await call('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: true }); await pause(300);
    await evaluate('document.querySelector(".music-dock-reveal").click()'); await pause(300);
    const fit = await evaluate(`(()=>{const p=document.querySelector('.music-dock-bar').getBoundingClientRect();return{title:document.querySelector('.music-dock-text').getBoundingClientRect().width,player:p.toJSON(),headerButtons:[...document.querySelectorAll('#app-header button')].filter(b=>b.getClientRects().length).map(b=>({id:b.id,act:b.dataset.act,width:b.getBoundingClientRect().width})),inside:[...document.querySelectorAll('.music-dock-controls button')].filter(b=>b.getClientRects().length).every(b=>{const r=b.getBoundingClientRect();return r.left>=p.left&&r.right<=p.right}),width:document.documentElement.scrollWidth}})()`);
    assert.ok(fit.inside && fit.width <= width, JSON.stringify(fit));
    assert.ok(fit.title >= 56, 'the complete header preserves useful song-title space: ' + JSON.stringify(fit));
  }
  await evaluate(`(()=>{const nav=document.querySelector('#mobile-nav');nav.style.setProperty('display','flex','important');})()`);
  await evaluate(`import('/js/lib/tool-settings.js').then(m=>m.setToolSetting('music','playerPlacement','floating'))`);await pause(350);
  const floating=await evaluate(`(()=>{const d=document.querySelector('.music-dock').getBoundingClientRect(),n=document.querySelector('#mobile-nav').getBoundingClientRect();return {height:d.height,gap:n.top-d.bottom}})()`);
  assert.ok(Math.abs(floating.height-52)<1 && Math.abs(floating.gap-8)<1,JSON.stringify(floating));
  console.log('PASS: matching 52px mobile player height and 8px gap above the actual bottom navigation');
  console.log('PASS: player actions and useful title space fit the complete app header');
  assert.deepEqual(errors, []);
} finally { ws.close(); await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(() => {}); }
