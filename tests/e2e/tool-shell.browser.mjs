import assert from 'node:assert/strict';
import WebSocket from 'ws';
import fs from 'node:fs/promises';
const port = process.env.MOBILE_CDP_PORT || 9237, base = process.env.MOBILE_BASE_URL || 'http://127.0.0.1:3001';
const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise(r=>ws.once('open',r));
let serial=0; const pending=new Map(), errors=[];
ws.on('message',bytes=>{const m=JSON.parse(bytes);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result);}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);});
const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++serial;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(expression) {for(let n=0;n<100;n++){if(await evaluate(expression))return;await pause(100);}throw Error(`Timed out: ${expression}`);}
async function route(id) {await call('Page.navigate',{url:`${base}/#${id}`});await wait(`document.querySelector('#viewport-content')?.getAttribute('aria-busy')==='false'`);await pause(300);}
const visible = selector=>`!!document.querySelector(${JSON.stringify(selector)})?.getClientRects().length`;
try {
  await call('Page.enable'); await call('Runtime.enable');
  // This suite checks the tool shell. Keep the first-run guide from intercepting its keyboard input.
  await call('Page.addScriptToEvaluateOnNewDocument',{source:`try { localStorage.setItem('toolbox_quickstart_startup','off'); } catch {}`});
  await call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  await route('calculator');
  assert.equal(await evaluate(visible('#header-tool-back')),true,'desktop back replaces the brand');
  assert.equal(await evaluate(visible('#logo')),false);
  assert.equal(await evaluate(visible('.viewport-crumbs')),false,'no duplicate back above tool');
  for(const theme of ['light','dark']) {
    await evaluate(`document.documentElement.dataset.theme='${theme}'`);
    const style=await evaluate(`(()=>{const el=document.querySelector('.tool-menu-copy'),s=getComputedStyle(el);return{background:s.backgroundColor,border:s.borderWidth,shadow:s.boxShadow,original:getComputedStyle(document.querySelector('#calc-mode-bar')).display}})()`);
    assert.deepEqual(style,{background:'rgba(0, 0, 0, 0)',border:'0px',shadow:'none',original:'none'});
    await evaluate(`document.querySelector('.tool-menubar [data-mode="programmer"]').click()`);
    await wait(`document.querySelector('#pane-programmer').classList.contains('active')`);
    assert.equal(await evaluate(`document.querySelector('.tool-menubar [data-mode="programmer"]').getAttribute('aria-selected')`),'true');
  }
  await evaluate(`document.querySelector('#header-search-btn').focus();document.querySelector('#header-search-btn').click()`);
  await wait(visible('.pal:not([hidden])'));
  await wait(`document.activeElement===document.querySelector('#pal-input')`);
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await wait(`document.querySelector('.pal').hidden`);
  assert.equal(await evaluate(`document.querySelector('.pal').hidden`),true,'Escape closes the unified search panel');
  assert.equal(await evaluate('location.hash'),'#calculator','Escape closes search without leaving the tool');
  assert.equal(await evaluate(`document.activeElement===document.querySelector('#header-search-btn')`),true);
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('#header-search-btn')).backgroundColor`),'rgba(0, 0, 0, 0)');
  const menus=['math-utility','video-editor','3d-lab','cosmetics-database','compound-database','diseases-database','json-tools'];
  for(const id of menus) {await route(id);await wait(visible('.tool-menubar:not([hidden])'));assert.equal(await evaluate(`getComputedStyle(document.querySelector('.tool-menu-source')).display`),'none',`${id}: local navigation moved out of view`);assert.equal(await evaluate(`document.querySelectorAll('#app-header .tool-menubar').length`),1,`${id}: no stale menu`);}
  await route('code-playground');
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('.cpg-landing')).backgroundColor`),'rgba(0, 0, 0, 0)');
  await evaluate(`document.querySelector('[data-template="blank"]').click()`);
  await wait(visible('.custom-dialog-confirm'));
  await evaluate(`document.querySelector('.custom-dialog-confirm').click()`);
  await wait(visible('.tool-menubar .cpg-menu-trigger'));
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('#cpg-root')).borderWidth`),'0px');
  for(const theme of ['light','dark']) {
    await evaluate(`import('/js/lib/theme.js').then(m=>m.applyTheme('${theme}'))`);await pause(400);
    // Theme changes animate both properties; the background can settle before the text.
    await wait(`(()=>{const b=getComputedStyle(document.querySelector('#cpg-run'));return b.backgroundColor==='${theme==='light'?'rgb(10, 10, 10)':'rgb(250, 250, 250)'}'&&b.color==='${theme==='light'?'rgb(250, 250, 250)':'rgb(10, 10, 10)'}'})()`);
    assert.equal(await evaluate(`document.querySelector('#cpg-root').classList.contains('cpg-mode-${theme}')`),true,'navbar theme updates editor mode');
    const colors=await evaluate(`(()=>{const r=getComputedStyle(document.documentElement),b=getComputedStyle(document.querySelector('#cpg-run')),e=getComputedStyle(document.querySelector('.CodeMirror')),t=getComputedStyle(document.querySelector('.pgt'));return{button:b.backgroundColor,buttonText:b.color,editor:e.backgroundColor,terminal:t.backgroundColor,ink:r.getPropertyValue('--ink').trim(),inverse:r.getPropertyValue('--text-inverse').trim(),surface:r.getPropertyValue('--surface').trim()}})()`);
    const rgb = hex => 'rgb('+hex.slice(1).match(/../g).map(v=>parseInt(v,16)).join(', ')+')';
    assert.equal(colors.button,rgb(colors.ink),'Run uses Toolbox ink');
    assert.equal(colors.buttonText,rgb(colors.inverse),'Run keeps inverse contrast');
    assert.equal(colors.editor,rgb(colors.surface),'editor uses Toolbox panel surface');
    assert.equal(colors.terminal,rgb(colors.surface),'terminal uses Toolbox panel surface');
    await fs.mkdir('.chrome/tool-shell',{recursive:true});
    await fs.writeFile('.chrome/tool-shell/playground-'+theme+'.png',Buffer.from((await call('Page.captureScreenshot',{format:'png'})).data,'base64'));
  }
  await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await pause(400);
  assert.equal(await evaluate(`document.documentElement.scrollWidth<=innerWidth`),true,'integrated playground fits mobile');
  await call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});await pause(400);
  await evaluate(`document.querySelector('.tool-menubar .cpg-menu-item .cpg-menu-trigger').click()`);
  await wait(visible('.tool-menubar .cpg-dropdown-menu:not([hidden])'));
  await evaluate(`[...document.querySelectorAll('.tool-menubar .cpg-menu-trigger')].find(b=>b.textContent.trim()==='View').click()`);
  await wait(visible('.tool-menubar [data-action="palette"]'));
  await evaluate(`document.querySelector('.tool-menubar [data-action="palette"]').click()`);
  await wait(visible('.cpg-palette'));
  await evaluate(`document.querySelector('#cpg-palette-input').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))`);
  await wait(`document.querySelector('#cpg-palette-modal').hidden`);
  for (const marker of ['terminal-one','terminal-two']) {
    await evaluate(`(()=>{const input=document.querySelector('.pgt-input');input.focus();input.value='echo ${marker}';input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));})()`);
    await wait(`document.querySelector('.pgt-screen').textContent.includes('${marker}') && !document.querySelector('.pgt.is-busy')`);
    assert.equal(await evaluate(`document.activeElement===document.querySelector('.pgt-input')`),true,'terminal retains focus after command');
  }
  await route('tech-device-comparisons');
  await wait(`document.querySelectorAll('.dv-start-pair').length===3`);
  await evaluate(`document.querySelector('.dv-start-pair').click()`);
  await wait(`document.querySelectorAll('.dv-hero-card[data-side]').length===2 && document.querySelector('.dv-table')`);
  await route('sort-lines');
  assert.ok(await evaluate(`location.hash.startsWith('#list-tools?')`));
  assert.equal(await evaluate(`document.querySelector('.tool-menubar [data-v="sort"]').getAttribute('aria-checked')`),'true');
  await evaluate(`const input=document.querySelector('#list-tools-in'); input.value=${JSON.stringify('z\na')};input.dispatchEvent(new Event('input',{bubbles:true}));`);
  await wait(`document.querySelector('.kit-pre')?.textContent===${JSON.stringify('a\nz')}`);
  await route('image-compressor');
  assert.equal(await evaluate(`document.body.classList.contains('tool-bare')`),false,'upload-only entry retains its panel');
  await route('word-counter');
  assert.equal(await evaluate(`document.body.classList.contains('tool-bare')`),true,'interactive file-capable tool integrates');
  await route('calculator');
  await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await pause(400);
  assert.equal(await evaluate(visible('#calc-mode-bar')),true,'mobile keeps original switcher');
  assert.equal(await evaluate(visible('.tool-menubar')),false,'mobile has no desktop tool menu');
  assert.equal(await evaluate(`document.documentElement.scrollWidth<=innerWidth`),true);
  await call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});await pause(400);
  assert.equal(await evaluate(visible('.tool-menubar')),true,'desktop restores menu after resize');
  await fs.mkdir('.chrome/tool-shell',{recursive:true});
  await fs.writeFile('.chrome/tool-shell/integrated-menu.png',Buffer.from((await call('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await call('Page.navigate',{url:base+'/#tools'});await wait(visible('#tool-grid'));
  assert.equal(await evaluate(`document.querySelector('.tool-menubar')===null`),true,'normal navbar restored on leaving tool');
  assert.equal(await evaluate(`document.querySelectorAll('#card-assistant,#card-mail').length`),0,'guest catalogue hides signed-in tools');
  await evaluate(`import('/js/lib/settings-ui.js').then(m=>m.openSettings('general'))`);
  await wait(visible('#settings-search-input'));
  await evaluate(`document.querySelector('#settings-search-input').focus()`);
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('.stg-search')).boxShadow`),'none');
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('.stg-search')).borderColor`),'rgba(0, 0, 0, 0)');
  assert.equal(await evaluate(`document.querySelectorAll('.stg-link[data-page="profile"]').length`),0,'duplicate profile navigation removed');
  assert.equal(await evaluate(`[...document.querySelectorAll('.stg-link[data-page="assistant"],.stg-link[data-page="mail"]')].some(el=>el.getClientRects().length)`),false,'guest settings hidden');
  assert.deepEqual(errors,[]);
  console.log('Tool menus, unframed search, dropdown actions, aliases, upload exceptions, guest catalogue and mobile restoration passed.');
} catch(error) {console.error(await evaluate('JSON.stringify({hash:location.hash,palette:[...document.querySelectorAll(".cpg-palette")].map(el=>({id:el.id,parent:el.parentElement.className,html:el.innerHTML.slice(0,300)})),inputs:[...document.querySelectorAll("input")].map(el=>el.id).filter(id=>id.includes("palette"))})'));throw error;} finally {ws.close();await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`);}
