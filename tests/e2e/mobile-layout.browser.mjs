// Audit public tool routes in an isolated Chromium instance and the running app.
import WebSocket from 'ws';
import fs from 'node:fs/promises';
const port = process.env.MOBILE_CDP_PORT || 9237;
const base = process.env.MOBILE_BASE_URL || 'http://127.0.0.1:3001';
const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, {method:'PUT'})).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise(r=>ws.once('open',r));
let id=0; const pending=new Map(); const exceptions=[];
ws.on('message',bytes=>{const m=JSON.parse(bytes);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result);}else if(m.method==='Runtime.exceptionThrown')exceptions.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);});
const call=(method,params={})=>new Promise((resolve,reject)=>{const key=++id;pending.set(key,{resolve,reject});ws.send(JSON.stringify({id:key,method,params}));});
const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression:`{${expression}}`,returnByValue:true,awaitPromise:true,userGesture:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const artifacts='.chrome/mobile-audit';await fs.mkdir(artifacts,{recursive:true});
const results=[];
try{
 await call('Runtime.enable');await call('Page.enable');
 await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
 await call('Emulation.setTouchEmulationEnabled',{enabled:true});
 await call('Page.navigate',{url:base});await pause(1500);
 // This is an isolated test profile; previous interaction fixtures must not affect route layout.
 await evaluate('localStorage.clear(); location.reload()');await pause(1500);
 const tools=await evaluate(`(async()=>{const {PUBLIC_TOOLS}=await import('/js/registry/index.js');return PUBLIC_TOOLS.map(t=>t.id)})()`);
 const known=await evaluate(`(async()=>{const {TOOLS}=await import('/js/registry/index.js');return TOOLS.map(t=>t.id)})()`);
 const widths=(process.env.MOBILE_WIDTHS||'320,390').split(',').map(Number);
 const routes=process.env.MOBILE_ROUTES?.split(',')||['home','tools',...tools];
 for(const route of routes)if(!['home','tools','files','about',...known].includes(route))throw new Error('Unknown audit route: '+route);
 for(const width of widths){
  await call('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});
  for(const route of routes){
   const start=exceptions.length;
   await call('Page.bringToFront');
   await evaluate(`location.hash=${JSON.stringify(route)};document.documentElement.dataset.theme='light'`);
   await pause(650);
   for(let i=0;i<30 && await evaluate(`!!document.querySelector('#viewport-content[aria-busy="true"]')`);i++)await pause(100);
   // Some unauthenticated tools request sign-in. Dismiss that overlay before measuring the route.
   const login=await evaluate(`(async()=>{const modal=document.querySelector('#account-modal.is-open');if(!modal)return false;const {closeAccountModal}=await import('/js/views/account-modal.js');closeAccountModal();return true;})()`);
   if(login)await pause(650);
   // Measure settled geometry. Other test tabs must not defer ResizeObserver or entry frames.
   await call('Page.captureScreenshot',{format:'png'});
   await evaluate(`for(const animation of document.getAnimations()){const end=animation.effect?.getComputedTiming().endTime;if(Number.isFinite(end)&&end<3000&&animation.playState==='running'){try{animation.finish()}catch{}}}`);
   await pause(150);
   const report=await evaluate(`(()=>{
    const root=document.body.classList.contains('in-tool')?document.querySelector('#tool-viewport'):document.querySelector('#main');
    const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return !e.closest('[inert]')&&r.width>1&&r.height>1&&s.visibility!=='hidden'&&s.display!=='none'&&s.opacity!=='0';};
    const scrollParent=e=>{for(let p=e.parentElement;p&&p!==root.parentElement;p=p.parentElement){if(p.id!=='viewport-content'&&/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX))return true;}return false;};
    const outside=[...root.querySelectorAll('*')].filter(e=>visible(e)&&!scrollParent(e)).map(e=>{const r=e.getBoundingClientRect();return{tag:e.tagName,cls:e.className?.baseVal??e.className,text:e.textContent.trim().slice(0,60),left:Math.round(r.left),right:Math.round(r.right)}}).filter(r=>r.left< -1||r.right>innerWidth+1).slice(0,15);
    // Transformed, inert drawers and decorative art intentionally extend beyond their clip.
    const clipped=[...root.querySelectorAll('*')].filter(e=>visible(e)&&!['INPUT','TEXTAREA','SVG','svg'].includes(e.tagName)&&e.clientWidth>0&&e.scrollWidth>e.clientWidth+2&&['hidden','clip'].includes(getComputedStyle(e).overflowX)&&getComputedStyle(e).textOverflow!=='ellipsis'&&!e.querySelector('.mtl-hero-art')&&!e.matches('.lab[data-narrow="true"]:not([data-drawer])')).map(e=>({tag:e.tagName,id:e.id,cls:e.className,client:e.clientWidth,scroll:e.scrollWidth})).slice(0,8);
    return{title:document.querySelector('#viewport-title')?.textContent.trim(),pageWidth:document.documentElement.scrollWidth,outside,clipped};
   })()`);
   const errors=exceptions.slice(start); const record={route,width,...report,errors};results.push(record);
   if(report.outside.length||report.clipped.length||errors.length){console.log(JSON.stringify(record));const {data}=await call('Page.captureScreenshot',{format:'png'});await fs.writeFile(`${artifacts}/${route}-${width}.png`,Buffer.from(data,'base64'));}
  }
  console.log(`Audited ${routes.length} routes at ${width}px`);
 }
 await fs.writeFile(`${artifacts}/report.json`,JSON.stringify(results,null,2));
 console.log(`Complete: ${results.length} mobile route checks. Findings saved in ${artifacts}/report.json`);
 if(results.some(r=>r.pageWidth>r.width+1||r.outside.length||r.clipped.length||r.errors.length))process.exitCode=1;
}finally{ws.close();await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`);}
