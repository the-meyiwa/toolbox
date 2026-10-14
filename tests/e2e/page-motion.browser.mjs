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
const field=(selector,value)=>evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
async function menu(label){await wait('!!document.querySelector("#toolbox-context-menu")');await evaluate(`[...document.querySelectorAll('#toolbox-context-menu [role=menuitem]')].find(b=>b.textContent.trim()===${JSON.stringify(label)}).click()`);await pause(220);}
async function create(label){if(await evaluate('document.querySelector(".nt").dataset.layout==="1"&&document.querySelector(".nt").dataset.pane==="editor"'))await click('[data-act=to-list]');await click('.nt-list-bar [data-act=new]');await menu(label);}
async function fit(){assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true);assert.equal(await evaluate(`([...document.querySelectorAll('.nt-page input,.nt-page select,.nt-reminder-main')].filter(e=>e.getClientRects().length).every(e=>e.getBoundingClientRect().right<=innerWidth+1))`),true);}
try{
 await call('Runtime.enable');await call('Page.enable');await call('Page.bringToFront');
 await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await call('Page.navigate',{url:base+'/#home'});await wait('!!document.querySelector("#home-hero-input")');await pause(700);await evaluate('document.querySelector("[data-qs=close]")?.click()');
 for(const route of ['tools','calculator','notes','saved','home']){
  await evaluate('location.hash='+JSON.stringify(route));
  const selector=route==='calculator'||route==='notes'?'#tool-viewport':route==='saved'?'#saved-view':route==='home'?'#home-view':'#tools-view';
  await wait('!!document.querySelector('+JSON.stringify(selector+'[data-mobile-entering=true]')+')');
  await pause(150);const during=await evaluate('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');return {opacity:Number(getComputedStyle(e).opacity),active:e.getAnimations().some(a=>a.playState==="running"),width:document.documentElement.scrollWidth};})()');assert.equal(during.active,true,'opening still moves after its first frames: '+route);assert.ok(during.opacity>0&&during.opacity<1,'real intermediate opacity for '+route);
  await wait('!document.querySelector('+JSON.stringify(selector)+').dataset.mobileEntering');assert.equal(await evaluate('getComputedStyle(document.querySelector('+JSON.stringify(selector)+')).opacity'),'1');assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true);console.log('PASS mobile page '+route+': visible intermediate frames and completed final layout');
 }
 await evaluate('location.hash="calculator"');await wait('document.body.dataset.toolId==="calculator"');await wait('document.querySelector("#viewport-content").getAttribute("aria-busy")==="false"');await pause(500);
 await evaluate('location.hash="notes";setTimeout(()=>location.hash="calculator",70)');await wait('document.body.dataset.toolId==="calculator"&&document.querySelector("#viewport-content").getAttribute("aria-busy")==="false"');await pause(650);assert.equal(await evaluate('document.body.dataset.toolId'),'calculator');assert.equal(await evaluate('document.querySelectorAll(".tool-opening-surface,.page-ghost").length'),0);
 await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});await evaluate('location.hash="saved"');await wait('!!document.querySelector("#saved-view .sv-status")');assert.equal(await evaluate('!!document.querySelector("[data-mobile-entering=true]")'),false,'reduced motion has no page entrance');
 await call('Emulation.setEmulatedMedia',{features:[]});await call('Emulation.setDeviceMetricsOverride',{width:1280,height:844,deviceScaleFactor:1,mobile:false});await evaluate('location.hash="tools"');await pause(650);assert.equal(await evaluate('!!document.querySelector("#tools-view[data-mobile-entering]")'),false,'desktop has no mobile page movement');assert.deepEqual(errors,[]);
 console.log('PASS rapid tool navigation, reduced motion, desktop restraint and no leftover transition layers');
}finally{socket.close();await fetch('http://127.0.0.1:'+port+'/json/close/'+target.id);}
