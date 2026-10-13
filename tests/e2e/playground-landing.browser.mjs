import assert from 'node:assert/strict';
import WebSocket from 'ws';
import fs from 'node:fs/promises';
const port=process.env.MOBILE_CDP_PORT||9237,base=process.env.MOBILE_BASE_URL||'http://127.0.0.1:3001';
const target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json();
const ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise(resolve=>ws.once('open',resolve));
let serial=0;const pending=new Map(),errors=[];
ws.on('message',bytes=>{const m=JSON.parse(bytes);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);});
const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++serial;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function wait(expression){for(let n=0;n<120;n++){if(await evaluate(expression))return;await pause(100);}throw Error('Timed out: '+expression);}
async function click(selector){const r=await evaluate(`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().toJSON()`);assert.ok(r.width>0&&r.height>0&&r.y+r.height/2<await evaluate('innerHeight'));await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:r.x+r.width/2,y:r.y+r.height/2,id:0}]});await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
async function preview(state,theme='light'){await call('Page.navigate',{url:`${base}/tests/fixtures/playground-landing.html?state=${state}&theme=${theme}`});await wait('window.fixtureReady===true');}
try{
 await call('Page.enable');await call('Runtime.enable');await call('Emulation.setTouchEmulationEnabled',{enabled:true});await fs.mkdir('.chrome/playground-landing',{recursive:true});
 for(const width of [320,390,768]){
  await call('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});
  for(const theme of ['light','dark','yosemite','yosemite-night']){
   await preview('recent',theme);
   const fit=await evaluate(`(()=>{const root=document.querySelector('.cpg-mobile-landing'),r=root.getBoundingClientRect(),primary=document.querySelector('[data-mobile-start]'),s=getComputedStyle(primary),p=primary.getBoundingClientRect();return{overflow:document.documentElement.scrollWidth>innerWidth,title:getComputedStyle(root.querySelector('h1')).display,primary:{height:p.height,background:s.backgroundColor,color:s.color,radius:parseFloat(s.borderRadius)},insets:[p.x-r.x,r.right-p.right],rows:[...document.querySelectorAll('[data-mobile-workspace]')].map(el=>{const b=el.getBoundingClientRect(),badge=el.querySelector('.cpg-tpl-badge').getBoundingClientRect(),end=el.querySelector('.cpg-mobile-row-end').getBoundingClientRect();return{height:b.height,left:badge.x-b.x,right:b.right-end.right,iconOffset:Math.abs(b.y+b.height/2-end.y-end.height/2),inside:end.right<=b.right}})}})()`);
   assert.equal(fit.overflow,false,JSON.stringify({width,theme,fit}));assert.equal(fit.title,'none');assert.ok(fit.primary.height>=48);assert.notEqual(fit.primary.background,'rgba(0, 0, 0, 0)');assert.notEqual(fit.primary.background,fit.primary.color);assert.ok(fit.primary.radius>=14);assert.ok(Math.abs(fit.insets[0]-fit.insets[1])<.6);assert.equal(fit.rows.length,2);for(const row of fit.rows){assert.ok(row.height>=76&&row.inside);assert.ok(Math.abs(row.left-row.right)<.6&&row.iconOffset<.6,JSON.stringify(row));}
   assert.equal(await evaluate('document.querySelectorAll("[data-template]").length'),0,'phone landing remains assistant-only');
   if(width===390&&['light','dark'].includes(theme))await fs.writeFile(`.chrome/playground-landing/mobile-${theme}.png`,Buffer.from((await call('Page.captureScreenshot',{format:'png'})).data,'base64'));
  }
  await click('[data-mobile-workspace]');await wait('document.querySelector("#cpg-root")?.dataset.mobView==="assistant"');assert.equal(await evaluate('getComputedStyle(document.querySelector(".cpg-editor-col")).display'),'none');assert.notEqual(await evaluate('getComputedStyle(document.querySelector("#cpg-assistant-panel")).display'),'none');
  await preview('empty');assert.ok(await evaluate('document.querySelector(".cpg-mobile-empty").textContent.includes("No workspaces yet")'));await click('[data-mobile-start]');await wait('!!document.querySelector("#cpg-assistant-panel")');assert.equal(await evaluate('document.querySelector("#cpg-root").dataset.mobView'),'assistant');
  await preview('guest');assert.equal(await evaluate('!!document.querySelector(".cpg-mobile-workspaces")'),false);await click('[data-mobile-start]');await wait('!!document.querySelector("#account-modal")');
  await preview('guest-workspace');assert.ok(await evaluate('document.querySelector(".cpg-mobile-signin").textContent.includes("Continue with Assistant")'));await click('[data-cpg-workspaces]');await wait('!!document.querySelector(".cpg-mobile-landing")');
  await evaluate(`localStorage.setItem('toolbox_supabase_session',JSON.stringify({id:'new-preview-account',token:'fixture-only'}));window.dispatchEvent(new Event('toolbox:authchange'))`);await wait('!!document.querySelector(".cpg-mobile-workspaces")');
  await evaluate(`localStorage.removeItem('toolbox_supabase_session');window.dispatchEvent(new Event('toolbox:authchange'))`);await wait('!document.querySelector(".cpg-mobile-workspaces") && document.querySelector("[data-mobile-start]").textContent.includes("Sign in")');
  console.log(`PASS: ${width}px landing spacing, four themes, recent/empty/sign-in states, account refresh and assistant-only entry`);
 }
 await call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});await preview('empty');assert.ok(await evaluate('document.querySelectorAll("[data-template]").length>0'));assert.equal(await evaluate('!!document.querySelector(".cpg-mobile-landing")'),false);assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
 assert.deepEqual(errors,[]);console.log('PASS: desktop template landing preserved');
}catch(error){console.error(await evaluate('document.body.innerText.slice(-1500)'),errors);await fs.writeFile('.chrome/playground-landing/failure.png',Buffer.from((await call('Page.captureScreenshot',{format:'png'})).data,'base64'));throw error;}finally{ws.close();await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(()=>{});}
