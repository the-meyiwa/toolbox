// Real touch and keyboard regression cases for the app-wide mobile fixes.
import WebSocket from 'ws';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const port=process.env.MOBILE_CDP_PORT||9237;
const base=process.env.MOBILE_BASE_URL||'http://127.0.0.1:3001';
const target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json();
const ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise(r=>ws.once('open',r));
let id=0;const pending=new Map();
ws.on('message',b=>{const m=JSON.parse(b);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result);}});
const call=(method,params={})=>new Promise((resolve,reject)=>{const key=++id;pending.set(key,{resolve,reject});ws.send(JSON.stringify({id:key,method,params}));});
const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression:`{${expression}}`,returnByValue:true,awaitPromise:true,userGesture:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const touch=async (selector, ratio=.5)=>{
 await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center'})`);await pause(150);
 const r=await evaluate(`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().toJSON()`);
 await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:r.x+r.width*ratio,y:r.y+r.height/2,id:0}]});
 await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await pause(550);
};
const route=async name=>{
 await evaluate(`location.hash=${JSON.stringify(name)}`);await pause(1500);
 const ready = {calendar: '.cal-side', '3d-lab': '.lab-insp'}[name];
 if(ready){
  for(let attempt=0;attempt<100;attempt++){if(await evaluate(`!!document.querySelector(${JSON.stringify(ready)})`))return;await pause(100);}
  await shot(name+'-not-ready');throw new Error(name+' did not mount: '+await evaluate(`location.hash+' '+document.querySelector('#viewport-content')?.textContent.slice(0,400)`));
 }
};
const fits=async selector=>{
 const expression=`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1&&r.width>0})()`;
 for(let i=0;i<30;i++){if(await evaluate(expression))return;await pause(100);}
 await shot('failed-bounds');assert.fail(selector+' does not fit: '+JSON.stringify(await evaluate(`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().toJSON()`)));
};
const shot=async name=>{const {data}=await call('Page.captureScreenshot',{format:'png'});await fs.writeFile(`.chrome/mobile-audit/${name}.png`,Buffer.from(data,'base64'));};
try{
 await fs.mkdir('.chrome/mobile-audit',{recursive:true});await call('Page.enable');
 await call('Emulation.setTouchEmulationEnabled',{enabled:true});
 await call('Emulation.setDeviceMetricsOverride',{width:320,height:640,deviceScaleFactor:1,mobile:true});
 await call('Page.navigate',{url:base+'/#json-formatter'});await pause(1700);
 // A fresh isolated profile opens onboarding; close it through its visible control.
 await evaluate(`document.querySelector('.qs-x')?.click()`);await pause(250);
 for(let attempt=0;attempt<100;attempt++){if(await evaluate(`!!document.querySelector('#viewport-content textarea')`))break;await pause(100);}
 await evaluate(`document.querySelector('#viewport-content textarea').value='{"mobile":true}';document.querySelector('#viewport-content textarea').dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#viewport-content .btn-primary').click()`);
 await touch('.art-actions [data-act="open-in"]');await fits('.art-menu');
 assert.equal(await evaluate(`document.querySelector('.art-menu').hidden`),false);
 await shot('actions-menu-320');
 for(const width of [320,390,768]){
  await call('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});
  for(const theme of ['light','dark','yosemite','yosemite-night']){
   await evaluate(`(async()=>{const {applyTheme}=await import('/js/lib/theme.js');applyTheme(${JSON.stringify(theme)});})()`);
   await route('calendar');
   assert.equal(await evaluate(`document.querySelector('.cal-side').inert`),true);
   await touch('#cal-side-toggle');assert.equal(await evaluate(`document.querySelector('.cal-side').inert`),false);
   await fits('.cal-side');
   await touch('#cal-add-event-btn');
   assert.equal(await evaluate(`document.querySelector('#cal-event-modal').hidden`),false);
   await fits('.cal-sheet');await shot(`calendar-form-${theme}-${width}`);
   await touch('#cal-modal-close-btn');
   await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});
   await pause(350);assert.equal(await evaluate(`location.hash`),'#calendar','Escape closes the drawer before leaving the tool');
   assert.equal(await evaluate(`document.querySelector('.cal-side').inert`),true);
   await route('3d-lab');
   assert.equal(await evaluate(`document.querySelector('.lab-side').inert && document.querySelector('.lab-insp').inert`),true);
   await touch('[data-act="toggle-side"]');assert.equal(await evaluate(`document.querySelector('.lab-side').inert`),false);
   await fits('.lab-side');await shot(`3d-library-${theme}-${width}`);
   await touch('[data-act="close-drawers"]',.98);
   if(!await evaluate(`!!document.querySelector('.lab-side')`)){await shot('drawer-close-failed');throw Error('Drawer close left the tool: '+await evaluate('location.hash'));}
   assert.equal(await evaluate(`document.querySelector('.lab-side').inert`),true);
   await touch('[data-act="toggle-insp"]');assert.equal(await evaluate(`document.querySelector('.lab-insp').inert`),false);
   await fits('.lab-insp');
   await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await pause(500);
   assert.equal(await evaluate('location.hash'),'#3d-lab','Escape closes the inspector before leaving the tool');
   assert.equal(await evaluate(`document.querySelector('.lab-insp').inert`),true);
   assert.equal(await evaluate(`document.activeElement.dataset.act`),'toggle-insp','focus returns to the drawer toggle');
  }
 }
 await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
 await route('3d-lab');await touch('[data-act="toggle-side"]');
 assert.equal(await evaluate(`parseFloat(getComputedStyle(document.querySelector('.lab-side')).transitionDuration)<.01`),true);
 await call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});await pause(650);
 assert.equal(await evaluate(`document.querySelector('.lab-side').inert`),false,'desktop library restored');
 await route('calendar');assert.equal(await evaluate(`document.querySelector('.cal-side').inert`),false,'desktop calendar sidebar restored');
 await evaluate(`location.hash='tools'`);
 console.log('PASS: real touch, wrapped artifact menu, Calendar event form/drawer, 3D drawers, 320/390/768px, light/dark and legacy theme migration, reduced motion, desktop restoration.');
}finally{ws.close();await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`);}
