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
await call('Page.enable');await call('Runtime.enable');
await fs.mkdir('.chrome/player-motion',{recursive:true});
for(const width of [320,390,1280]) {
 await call('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<=768});
 await call('Emulation.setTouchEmulationEnabled',{enabled:width<=768});
 await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
 await call('Page.navigate',{url:base+'/tests/fixtures/player-notes-preview.html'});
 await waitFor('!!document.querySelector(".music-dock-bar.is-header-player:not([hidden])")');await pause(200);
 const samples=await evaluate('new Promise(resolve=>{const c=document.querySelector(".music-dock-controls");getComputedStyle(c).opacity;document.querySelector(".music-dock-reveal").click();const samples=[];const start=performance.now();const frame=()=>{samples.push({time:performance.now()-start,opacity:Number(getComputedStyle(c).opacity)});if(performance.now()-start<500)requestAnimationFrame(frame);else resolve(samples)};requestAnimationFrame(frame)})');
 assert.ok(samples.some(s=>s.opacity>0.05&&s.opacity<0.9),'controls visibly fade through intermediate opacity');
 assert.ok(samples[0].opacity<.2&&samples.at(-1).opacity>.99,JSON.stringify(samples));
 await evaluate('document.querySelector(".music-dock-main").click()');await pause(100);
 await evaluate('window.title=document.querySelector("[data-title]");window.title.style.setProperty("--music-played-text","#fff");window.title.style.setProperty("--music-title-fill","100%")');await pause(1900);
 await evaluate('window.title.style.setProperty("--music-played-text","#111")');await pause(200);
 const middle=await evaluate('getComputedStyle(window.title).getPropertyValue("--music-played-text")');
 const channels=middle.match(/[\d.]+/g)?.map(Number)||[];
 assert.ok(channels[0]>17&&channels[0]<255,'title shade interpolates: '+middle);
 await pause(1700);assert.match(await evaluate('getComputedStyle(window.title).getPropertyValue("--music-played-text")'),/17/);
 await evaluate('document.querySelector(".music-dock-info").click()');await pause(400);
 const geometry=await evaluate('(()=>{const b=document.querySelector(".music-dock-bar").getBoundingClientRect(),p=document.querySelector(".music-dock-progress").getBoundingClientRect(),s=document.querySelector(".music-dock-seek input").getBoundingClientRect();return{bar:b.toJSON(),progress:p.toJSON(),seek:s.toJSON(),overflow:document.documentElement.scrollWidth>innerWidth}})()');
 assert.ok(geometry.seek.height>15&&!geometry.overflow);assert.ok(Math.abs(geometry.bar.height-geometry.progress.height)<=2.1,'artwork field extends across expanded seek space');
 const x=geometry.bar.left+geometry.bar.width*.75,y=geometry.seek.top+geometry.seek.height/2;
 if(width<=768) assert.ok(geometry.bar.height>=71&&geometry.bar.height<=73&&geometry.bar.top>=0,'compact phone seek extends downward while controls retain their header position');
 assert.equal(await evaluate(`document.elementFromPoint(${x},${y})?.matches('.music-dock-seek input')`),true,'the expanded space receives seeking touches');
 await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:0}]});
 assert.ok(await evaluate('(()=>{const p=document.querySelector("[data-progress]").getBoundingClientRect(),b=document.querySelector(".music-dock-progress").getBoundingClientRect();return Math.abs(p.width/b.width-.75)<.01})()'),'artwork progress follows the seek point without lag');
 await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 await waitFor('document.querySelector("#result").textContent==="Seeked to 135 seconds"');
 const before=await evaluate('Number(document.querySelector(".music-dock-seek input").value)');
 await call('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight'});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowRight',code:'ArrowRight'});await pause(100);
 assert.ok(await evaluate('Number(document.querySelector(".music-dock-seek input").value)')>before,'keyboard seeking remains available');
 const cancelBefore=await evaluate('({value:Number(document.querySelector(".music-dock-seek input").value),output:document.querySelector("#result").textContent})');
 await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:geometry.bar.left+geometry.bar.width*.2,y,id:1}]});await call('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});await pause(150);
 assert.ok(Math.abs(await evaluate('Number(document.querySelector(".music-dock-seek input").value)')-cancelBefore.value)<.15,'cancelled drag restores the displayed position');
 assert.equal(await evaluate('document.querySelector("#result").textContent'),cancelBefore.output,'cancelled drag does not send a seek');
 await evaluate('document.querySelector(".music-dock-seek input").blur()');
 const shot=await call('Page.captureScreenshot',{format:'png'});await fs.writeFile('.chrome/player-motion/seek-'+width+'.png',Buffer.from(shot.data,'base64'));
}
await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
await call('Page.navigate',{url:base+'/tests/fixtures/player-notes-preview.html'});await waitFor('!!document.querySelector(".music-dock-bar.is-header-player:not([hidden])")');await pause(200);
await evaluate('document.querySelector(".music-dock-reveal").click()');
assert.equal(await evaluate('getComputedStyle(document.querySelector(".music-dock-controls")).opacity'),'1');
assert.equal(await evaluate('document.querySelector(".music-dock-controls").getAnimations().length'),0,'reduced motion skips fade');
assert.ok(await evaluate('getComputedStyle(document.querySelector("[data-title]")).transitionDuration.split(",").every(v=>parseFloat(v)<=.001)'),'reduced motion disables visible title transitions');
assert.deepEqual(errors,[]);console.log('PASS: control fade frames, interpolated title shade, extended artwork seeking, real pointer/keyboard seeking, cancellation and reduced motion at 320/390/1280px');
} finally {ws.close();await fetch('http://127.0.0.1:'+port+'/json/close/'+target.id).catch(()=>{});}
