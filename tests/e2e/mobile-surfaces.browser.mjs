import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import WebSocket from 'ws';
const base=process.env.MOBILE_BASE_URL||'http://127.0.0.1:3006',port=process.env.MOBILE_CDP_PORT||9238;
const target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json();
const socket=new WebSocket(target.webSocketDebuggerUrl);await new Promise(resolve=>socket.once('open',resolve));
let sequence=0;const pending=new Map(),errors=[];
socket.on('message',bytes=>{const m=JSON.parse(bytes);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);});
const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}));});
const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function wait(expression){for(let i=0;i<150;i++){if(await evaluate(expression))return;await pause(60);}throw Error('Timed out: '+expression);}
async function click(selector){await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center'})`);const r=await evaluate(`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().toJSON()`);await call('Input.dispatchMouseEvent',{type:'mousePressed',x:r.x+r.width/2,y:r.y+r.height/2,button:'left',clickCount:1});await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:r.x+r.width/2,y:r.y+r.height/2,button:'left',clickCount:1});await pause(100);}

async function touchDrag(selector, distance, cancel=false){
 const r=await evaluate('document.querySelector('+JSON.stringify(selector)+').getBoundingClientRect().toJSON()');
 const x=r.x+r.width*.5,y=r.y+Math.min(20,r.height/2);
 await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:0}]});
 for(let step=1;step<=8;step++){await pause(20);await call('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+distance*step/8,id:0}]});}
 await pause(120);await call('Input.dispatchTouchEvent',{type:cancel?'touchCancel':'touchEnd',touchPoints:[]});await pause(650);
}
try {
 await call('Page.enable');await call('Runtime.enable');await call('Emulation.setTouchEmulationEnabled',{enabled:true});await fs.mkdir('.chrome/mobile-surfaces',{recursive:true});
 for(const width of [320,390,768]){
  await call('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});await call('Page.navigate',{url:base+'/tests/fixtures/floating-player-shell.html'});await wait('window.fixtureReady');await pause(500);
  assert.equal(await evaluate('getComputedStyle(document.querySelector("#main")).paddingBottom'),'0px');
  assert.equal(await evaluate('document.querySelector("#tool-viewport").getBoundingClientRect().bottom'),844);
  assert.equal(await evaluate('document.querySelector(".nt-ed-foot")'),null);
  assert.ok(await evaluate('document.querySelector(".music-dock").getBoundingClientRect().height')<=52);
  if(width<600){await click('.nt-item');await pause(500);await touchDrag('.nt-ed-top',45,true);assert.equal(await evaluate('document.querySelector(".nt").dataset.pane'),'editor');
  await touchDrag('.nt-ed-top',160);assert.equal(await evaluate('document.querySelector(".nt").dataset.pane'),'list');}
  await click('.nt-list-bar [data-act=new]');await pause(350);assert.ok(await evaluate('!!document.querySelector(".tb-sheet-grip")'));
  await touchDrag('.tb-sheet-grip',18);assert.ok(await evaluate('!!document.querySelector("#toolbox-context-menu")'));
  await evaluate('window.swipedMenu=document.querySelector("#toolbox-context-menu");window.swipeFrames=[];const sample=t=>{if(window.swipedMenu.isConnected){const transform=getComputedStyle(window.swipedMenu).transform;window.swipeFrames.push({t,y:transform==="none"?0:new DOMMatrixReadOnly(transform).m42});requestAnimationFrame(sample)}};requestAnimationFrame(sample)');
  if(width===390)await fs.writeFile('.chrome/mobile-surfaces/menu-390.png',Buffer.from((await call('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await touchDrag('.tb-sheet-grip',150);assert.equal(await evaluate('!!document.querySelector("#toolbox-context-menu")'),false);
  assert.equal(await evaluate('window.swipedMenu.isConnected'),false,'dismissed sheet is detached before gesture cleanup can flash it');
  const motion=await evaluate('window.swipeFrames');assert.ok(motion.length>4);assert.ok(motion.every((f,i)=>i===0||f.y>=motion[i-1].y-1),'the sheet moves down without jumping back to its resting position');
  console.log('Menu swipe',width,motion.length,'compositor frames; no reverse movement or reappearance');
  const route=await evaluate('location.hash');
  await evaluate('window.motionTimes=[];window.motionLast=0;const measure=t=>{if(document.documentElement.dataset.musicPlayerMorph){if(window.motionLast)window.motionTimes.push(t-window.motionLast);window.motionLast=t;requestAnimationFrame(measure);}};requestAnimationFrame(measure)');
  await click('.music-dock-info');await wait('!document.documentElement.dataset.musicPlayerMorph&&!!document.querySelector(".music-full-player")');assert.equal(await evaluate('location.hash'),route);
  await touchDrag('.music-full-seek',120);assert.ok(await evaluate('!!document.querySelector(".music-full-player")'),'seek content must not dismiss the player');
  await touchDrag('.music-full-content header',40,true);assert.ok(await evaluate('!!document.querySelector(".music-full-player")'));
  await touchDrag('.music-full-content header',200);assert.equal(await evaluate('!!document.querySelector(".music-full-player")'),false);assert.equal(await evaluate('document.querySelector("#app").inert'),false);
  assert.equal(await evaluate('!!document.querySelector(".music-player-morph-surface")'),false);
  if(width===390){await click('.nt-item');await call('Page.captureScreenshot',{format:'png'}).then(s=>fs.writeFile('.chrome/mobile-surfaces/notebook-floating-390.png',Buffer.from(s.data,'base64')));}
  await evaluate('(async()=>{const {openSettings}=await import("/js/lib/settings-ui.js");openSettings("appearance");})()');await wait('document.querySelector("#settings-modal").classList.contains("is-open")');await pause(500);
  await touchDrag('.stg-head-copy',180);assert.equal(await evaluate('document.querySelector("#settings-modal").classList.contains("is-open")'),false);
  await click('.music-dock-main');await wait('window.fixtureMusic.playing');
  const occupied=await evaluate('getComputedStyle(document.body).getPropertyValue("--mobile-floating-offset").trim()');assert.notEqual(occupied,'0px');
  await touchDrag('.music-dock-info',20,true);assert.equal(await evaluate('document.querySelector(".music-dock").hidden'),false);
  await touchDrag('.music-dock-info',28);await wait('document.querySelector(".music-dock").hidden');
  assert.equal(await evaluate('window.fixtureMusic.playing'),false);assert.ok(await evaluate('window.fixtureMusicCalls.includes("pause")'));
  assert.equal(await evaluate('document.body.classList.contains("has-floating-music")'),false);
  assert.equal(await evaluate('getComputedStyle(document.body).getPropertyValue("--mobile-floating-offset").trim()'),'0px');
  console.log('PASS '+width+'px: full workspace, no counts, cancelled and committed swipes, seek safety, universal player, focus and settings dismissal');
 }

 await call('Page.navigate',{url:base+'/tests/fixtures/music-listening.html?tool-library=1'});await wait('window.fixtureReady&&!!document.querySelector(".mu-track")');
 await evaluate('document.querySelector("[data-section=songs]").click()');await pause(200);
 const reads=await evaluate('window.fixtureLibraryReads');
 await evaluate('window.keptTrack=[...document.querySelectorAll(".mu-track")].find(el=>el.dataset.key==="spotify:track:library-1");window.keptArtwork=window.keptTrack.querySelector("img");window.keptPage=document.querySelector(".mu-page");window.keptMain=document.querySelector(".mu-main");window.keptMain.scrollTop=180;document.querySelector(".mu-library-btn[data-library-track]").click()');await wait('!!document.querySelector(".custom-dialog-confirm")');await click('.custom-dialog-confirm');await pause(400);
 assert.equal(await evaluate('document.querySelector(".mu-page")===window.keptPage&&document.querySelector(".mu-main")===window.keptMain&&[...document.querySelectorAll(".mu-track")].find(el=>el.dataset.key==="spotify:track:library-1")===window.keptTrack&&window.keptArtwork===window.keptTrack.querySelector("img")'),true);
 assert.equal(await evaluate('window.fixtureLibraryReads'),reads);assert.equal(await evaluate('!![...document.querySelectorAll(".mu-track")].find(el=>el.dataset.key==="spotify:track:library-0")'),false);assert.equal(await evaluate('document.querySelector(".mu-main").scrollTop'),180);
 console.log('PASS library removal patches only the affected row, without fetching or replacing artwork, page or scroll state');
 await call('Page.navigate',{url:base+'/tests/fixtures/file-save-continuity.html'});await wait('window.fixtureReady&&!!document.querySelector(".fv-tl")');
 await evaluate('window.keptPages=document.querySelector(".fv-pages");window.keptLine=document.querySelector(".fv-tl");window.keptLine.textContent="Saved title";window.keptLine.dispatchEvent(new Event("input",{bubbles:true}));window.blankFrames=0;window.saveObserver=new MutationObserver(()=>{if(!document.querySelector(".fv-pages"))window.blankFrames++;});window.saveObserver.observe(document.querySelector(".fv-stage"),{childList:true});');
 await evaluate('window.fixtureViewer.save()');assert.equal(await evaluate('document.querySelector(".fv-pages")===window.keptPages&&document.querySelector(".fv-tl")===window.keptLine'),true);assert.equal(await evaluate('window.blankFrames'),0);
 await evaluate('window.keptLine.textContent="Saved again";window.keptLine.dispatchEvent(new Event("input",{bubbles:true}));window.fixtureViewer.save()');
 const pdfText=await evaluate('(async()=>{const {openPdfJs}=await import("/js/lib/pdf/pdfjs-loader.js");const bytes=await window.fixtureFS.readFile("/Home/continuity.pdf",{encoding:"blob"});const {doc}=await openPdfJs(new Uint8Array(await bytes.arrayBuffer()));const texts=[];for(let i=1;i<=doc.numPages;i++)texts.push((await(await doc.getPage(i)).getTextContent()).items.map(x=>x.str).join(" "));await doc.destroy();return texts;})()');
 assert.deepEqual(pdfText,['Saved again','Second page']);assert.equal(await evaluate('window.blankFrames'),0);console.log('PASS two PDF saves preserve page and editable-line nodes and never show a loading/blank frame');
 await call('Emulation.setDeviceMetricsOverride',{width:1280,height:844,deviceScaleFactor:1,mobile:false});await call('Page.navigate',{url:base+'/tests/fixtures/floating-player-shell.html'});await wait('window.fixtureReady');await click('.music-dock-info');await wait('!!document.querySelector(".music-full-player")');assert.equal(await evaluate('!!document.querySelector(".music-player-morph-surface")'),false);await click('[data-full=close]');
 await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});await call('Page.navigate',{url:base+'/tests/fixtures/floating-player-shell.html'});await wait('window.fixtureReady');await click('.music-dock-info');assert.equal(await evaluate('!!document.querySelector(".music-player-morph-surface")'),false);await click('[data-full=close]');await call('Emulation.setEmulatedMedia',{features:[]});
 assert.deepEqual(errors,[]);console.log('PASS desktop and reduced-motion entrances');
}finally{socket.close();await fetch('http://127.0.0.1:'+port+'/json/close/'+target.id);}
