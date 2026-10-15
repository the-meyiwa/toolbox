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

async function tap(selector){await evaluate('document.querySelector('+JSON.stringify(selector)+').scrollIntoView({block:"center"})');const r=await evaluate('document.querySelector('+JSON.stringify(selector)+').getBoundingClientRect().toJSON()');await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:r.x+r.width/2,y:r.y+r.height/2,id:0}]});await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await pause(120);}
async function drag(selector,axis,amount){const r=await evaluate('document.querySelector('+JSON.stringify(selector)+').getBoundingClientRect().toJSON()'),x=r.x+r.width*.6,y=r.y+Math.min(20,r.height/2);await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:0}]});for(let i=1;i<=12;i++){await pause(12);await call('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+(axis==='x'?amount*i/12:0),y:y+(axis==='y'?amount*i/12:0),id:0}]});}await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await pause(600);}
try{
 await call('Runtime.enable');await call('Page.enable');await fs.mkdir('.chrome/music-interactions',{recursive:true});
 for(const width of [320,390]){
  await call('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});await call('Emulation.setTouchEmulationEnabled',{enabled:true});
  await call('Page.navigate',{url:base+'/tests/fixtures/music-listening.html'});await wait('window.fixtureReady&&document.querySelector("input[name=q]")');
  await evaluate('window.playTaps=[];const original=window.fixtureMusic.providers.preview.play;window.fixtureMusic.providers.preview.play=(item,options)=>{window.playTaps.push({id:(Array.isArray(item)?item[0]:item).id,gesture:navigator.userActivation.isActive});return original(item,options)};const input=document.querySelector("input[name=q]");input.value="single tap";input.dispatchEvent(new Event("input",{bubbles:true}));');await wait('document.querySelectorAll("[data-play-track]").length>1');
  await tap('[data-play-track="1"]');await wait('window.fixtureMusic.now().item?.id==="fixture-1"&&window.fixtureMusic.now().playing');assert.equal(await evaluate('window.playTaps.length'),1);assert.equal(await evaluate('window.playTaps[0].gesture'),true);
  await tap('[data-play-track="2"]');await wait('window.fixtureMusic.now().item?.id==="fixture-2"&&window.fixtureMusic.now().playing');assert.equal(await evaluate('window.playTaps.length'),2);
  await click('.music-dock-info');await wait('!!document.querySelector(".music-full-player")&&!document.documentElement.dataset.musicPlayerMorph');
  const glow=await evaluate('(()=>{const r=document.querySelector(".music-full-rave");return {base:getComputedStyle(r).transform,a:getComputedStyle(r,"::before").filter,b:getComputedStyle(r,"::after").animationName};})()');assert.equal(glow.base,'none');assert.match(glow.a,/blur/);assert.equal(glow.b,'music-full-glow-b');
  await fs.writeFile('.chrome/music-interactions/glow-'+width+'.png',Buffer.from((await call('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await click('[data-full=close]');await wait('!document.querySelector(".music-full-player")&&!document.documentElement.dataset.musicPlayerMorph');
  await drag('.music-dock-info','x',-70);await wait('document.querySelector(".music-dock-bar").hidden');assert.equal(await evaluate('window.fixtureMusic.now().playing'),false);assert.equal(await evaluate('getComputedStyle(document.querySelector(".mu-mini-container")).display'),'none');
  await tap('[data-play-track="1"]');await wait('!document.querySelector(".music-dock-bar").hidden');await drag('.music-dock-info','y',28);await wait('document.querySelector(".music-dock-bar").hidden');assert.equal(await evaluate('window.fixtureMusic.now().playing'),false);
  console.log('PASS:',width,'first-touch play, subsequent song change, one command per tap, blurred full-screen colors, sideways/downward mini-player dismissal and collapsed footer');
 }
 for(const width of [320,390,1280]){
  await call('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<=768});
  await call('Page.navigate',{url:base+'/tests/fixtures/assistant-messages-polish.html?player=1'});await wait('window.fixtureReady&&document.querySelector(".ast-player-slot .music-dock-bar:not([hidden])")');
  const layout=await evaluate('(()=>{const player=document.querySelector(".ast-player-slot .music-dock-bar"),p=player.getBoundingClientRect(),n=document.querySelector(".ast-top-new").getBoundingClientRect(),buttons=[...player.querySelectorAll(".music-dock-controls button")].filter(b=>b.getClientRects().length);return {p:p.toJSON(),n:n.toJSON(),buttons:buttons.map(b=>b.dataset.act),radius:parseFloat(getComputedStyle(player).borderRadius),overflow:document.documentElement.scrollWidth>innerWidth};})()');
  assert.equal(layout.overflow,false);assert.equal(layout.p.height,layout.n.height);assert.ok(Math.abs(layout.p.y-layout.n.y)<1);assert.ok(layout.p.right<=layout.n.left);assert.deepEqual(layout.buttons,['toggle','next']);assert.ok(layout.radius>layout.p.height/2);
  await fs.writeFile('.chrome/music-interactions/assistant-'+width+'.png',Buffer.from((await call('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await click('.ast-player-slot .music-dock-info');await wait('!!document.querySelector(".music-full-player")&&!document.documentElement.dataset.musicPlayerMorph');
  await click('[data-full=close]');await wait('!document.querySelector(".music-full-player")&&!document.documentElement.dataset.musicPlayerMorph');
  if(width<=768){await drag('.music-dock-info','x',-60);await wait('document.querySelector(".music-dock-bar").hidden');assert.equal(await evaluate('window.fixtureMusic.now().playing'),false);}
  console.log('PASS:',width,'Assistant player matches New chat height and exposes only pause/next');
 }
 assert.deepEqual(errors,[]);
}finally{socket.close();await fetch('http://127.0.0.1:'+port+'/json/close/'+target.id).catch(()=>{});}
