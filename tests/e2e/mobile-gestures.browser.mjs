import WebSocket from 'ws';
import assert from 'node:assert/strict';
const base=process.env.MOBILE_BASE_URL||'http://127.0.0.1:3001';
const port=process.env.MOBILE_CDP_PORT||9237;
const target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json();
const ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise(r=>ws.once('open',r));
let id=0;const pending=new Map();
ws.on('message',b=>{const m=JSON.parse(b);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result);}else if(m.method==='Runtime.exceptionThrown')console.error(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);});
const call=(method,params={})=>new Promise((resolve,reject)=>{const key=++id;pending.set(key,{resolve,reject});ws.send(JSON.stringify({id:key,method,params}));});
const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const touch=(type,x=100,y=40)=>call('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'||type==='touchCancel'?[]:[{x,y,id:0}]});
const failures=[];
const check=async(name,run)=>{try{await run();console.log('PASS: '+name)}catch(e){failures.push(name+': '+e.message);console.error('FAIL: '+name+': '+e.message)}};
async function reset(compact=false){await call('Page.navigate',{url:base+'/tests/fixtures/mobile-gestures.html'+(compact?'?compact=1':'')});for(let i=0;i<60;i++){await pause(100);if(await evaluate('window.ready===true'))return;}throw Error('Fixture did not load');}
async function hold(){await touch('touchStart',65,34);await pause(600);assert.ok(await evaluate('!!document.querySelector("#toolbox-context-menu")'),'hold opens item menu');}
try{
 await call('Page.enable');await call('Runtime.enable');await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
 await call('Emulation.setTouchEmulationEnabled',{enabled:true});
 await call('Emulation.setUserAgentOverride',{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'});
 await check('release scroll does not immediately dismiss held menu',async()=>{await reset();await hold();await touch('touchEnd');await evaluate('document.querySelector("#scroller").dispatchEvent(new Event("scroll"))');assert.ok(await evaluate('!!document.querySelector("#toolbox-context-menu")'));await pause(320);await evaluate('document.querySelector("#scroller").dispatchEvent(new Event("scroll"))');assert.equal(await evaluate('!!document.querySelector("#toolbox-context-menu")'),false,'later background scrolling dismisses');});
 await check('cancelled opener releases menu for deliberate taps',async()=>{await reset();await hold();await touch('touchCancel');await pause(350);await evaluate('document.querySelector("#toolbox-context-menu [role=menuitem]").click()');assert.equal(await evaluate('window.chosen'),1);});
 await check('outside dismissal consumes the touch, its click and label default action',async()=>{
  for(const selector of ['#outside-action','#outside-toggle-label']){
   await reset(true);await hold();await touch('touchEnd');await pause(350);
   const r=await evaluate(`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().toJSON()`),x=r.left+r.width/2,y=r.top+r.height/2;
   assert.equal(await evaluate(`!!document.elementFromPoint(${x},${y})?.closest('.finder-context-menu')`),false,'target is outside the menu: '+JSON.stringify(await evaluate(`({target:${JSON.stringify(selector)},point:[${x},${y}],menu:document.querySelector('#toolbox-context-menu').getBoundingClientRect().toJSON(),text:document.querySelector('#toolbox-context-menu').textContent.slice(0,250)})`)));
   await touch('touchStart',x,y);await touch('touchEnd');await pause(80);
   assert.equal(await evaluate('!!document.querySelector("#toolbox-context-menu")'),false);assert.equal(await evaluate('window.outsideActivated'),0);assert.equal(await evaluate('document.querySelector("#outside-toggle").checked'),false);
   await touch('touchStart',x,y);await touch('touchEnd');await pause(80);
   if(selector==='#outside-action')assert.ok(await evaluate('window.outsideActivated>0'),'the next deliberate tap works immediately');else assert.equal(await evaluate('document.querySelector("#outside-toggle").checked'),true);
  }
 });
 await check('menu items still activate after outside-dismissal safety',async()=>{await reset();await hold();await touch('touchEnd');await pause(350);const r=await evaluate('document.querySelector("#toolbox-context-menu [role=menuitem]").getBoundingClientRect().toJSON()');await touch('touchStart',r.left+40,r.top+r.height/2);await touch('touchEnd');assert.equal(await evaluate('window.chosen'),1);});
 await check('scrolling menu does not navigate the page underneath',async()=>{await reset();await hold();await touch('touchEnd');await pause(350);const r=await evaluate('document.querySelector("#toolbox-context-menu").getBoundingClientRect().toJSON()');const x=r.left+30,y=r.top+60;await touch('touchStart',x,y);await touch('touchMove',x+100,y+10);await touch('touchEnd');assert.equal(await evaluate('window.navigated'),0);assert.ok(await evaluate('!!document.querySelector("#toolbox-context-menu")'));});
 await check('cancelled hold cannot open a menu later',async()=>{await reset();await touch('touchStart',65,34);await pause(100);await touch('touchCancel');await pause(600);assert.equal(await evaluate('!!document.querySelector("#toolbox-context-menu")'),false);});
 await check('ordinary vertical drag still scrolls',async()=>{await reset();await touch('touchStart',150,240);for(let i=0;i<6;i++){await touch('touchMove',150,240-i*22);await pause(25);}await touch('touchEnd');await pause(300);assert.ok(await evaluate('document.querySelector("#scroller").scrollTop>0'));assert.equal(await evaluate('window.navigated'),0);});
 await check('holding reading text selects text and opens only its action bar',async()=>{await reset();const r=await evaluate('document.querySelector("#reading").getBoundingClientRect().toJSON()');await touch('touchStart',r.left+35,r.top+10);await pause(600);assert.ok(await evaluate('[...document.querySelectorAll(".sq-sel-line")].some(el=>getComputedStyle(el).display!=="none")'),'custom text highlight is visible');await touch('touchEnd');await pause(350);assert.ok(await evaluate('!!document.querySelector("#toolbox-context-menu.tb-selection-menu")'));assert.equal(await evaluate('window.navigated'),0);});
 await check('movement before hold yields to scrolling without a text menu',async()=>{await reset();await touch('touchStart',100,160);await touch('touchMove',100,110);await touch('touchEnd');await pause(650);assert.equal(await evaluate('!!document.querySelector("#toolbox-context-menu")'),false);});
 await check('text fields retain native editing and selection',async()=>{await reset();assert.equal(await evaluate('getComputedStyle(document.querySelector("#editor")).userSelect'),'text');await evaluate('document.querySelector("#editor").focus();document.querySelector("#editor").setSelectionRange(0,6)');assert.equal(await evaluate('document.querySelector("#editor").selectionEnd'),6);});
 await check('local and fallback handlers produce one held-item menu',async()=>{await reset();const r=await evaluate('document.querySelector("#local-hold").getBoundingClientRect().toJSON()');await touch('touchStart',r.left+30,r.top+10);await pause(650);await touch('touchEnd');await pause(350);assert.equal(await evaluate('window.localOpened'),1);assert.ok(await evaluate('!!document.querySelector("#toolbox-context-menu:not(.tb-selection-menu)")'));assert.equal(await evaluate('[...document.querySelectorAll(".sq-sel-line")].some(el=>getComputedStyle(el).display!=="none")'),false);});
 await check('switching to a mouse restores native selection and unhandled menus',async()=>{await reset();await evaluate('document.querySelector("#reading").dispatchEvent(new PointerEvent("pointerdown",{pointerType:"mouse",bubbles:true}))');assert.equal(await evaluate('document.documentElement.classList.contains("tb-touch")'),false);assert.equal(await evaluate('document.querySelector("#reading").dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true}))'),true);});
 await check('Files hold survives selecting a previously unselected item',async()=>{
  await call('Page.navigate',{url:base+'/tests/fixtures/mobile-files.html'});
  for(let i=0;i<100;i++){await pause(100);if(await evaluate('window.ready===true'))break;}
  const selector='[data-context-target][data-path="/Home/held-file.txt"]';
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center',behavior:'instant'})`);await pause(200);
  const r=await evaluate(`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().toJSON()`);
  await touch('touchStart',r.left+r.width/2,r.top+r.height/2);await pause(600);await touch('touchEnd');await pause(350);
  assert.ok(await evaluate('!!document.querySelector("#toolbox-context-menu")'),'menu remains open after item selection and release');
  assert.equal(await evaluate(`document.querySelector(${JSON.stringify(selector)}).getAttribute('aria-selected')`),'true');
  assert.equal(await evaluate('!!document.querySelector(".sv-modal")'),false,'the release did not open the file preview');
 });
 if(failures.length)throw Error(failures.join('\n'));
}finally{ws.close();await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`);}
