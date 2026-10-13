import assert from 'node:assert/strict';
import WebSocket from 'ws';
import fs from 'node:fs/promises';
const port=process.env.MOBILE_CDP_PORT || 9237,base=process.env.MOBILE_BASE_URL || 'http://127.0.0.1:3001';
const target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json();
const ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise(r=>ws.once('open',r));
let serial=0;const pending=new Map(),errors=[];
ws.on('message',bytes=>{const m=JSON.parse(bytes);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);});
const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++serial;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
const evaluate=async expression=>{const result=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);return result.result.value;};
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(expression){for(let n=0;n<160;n++){if(await evaluate(expression))return;await pause(100);}throw Error('Timed out: '+expression);}
async function click(selector){await wait(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)return false;const pane=el.closest('.msx-chat,.msx-side');return !pane?.getAnimations().some(a=>a.playState==='running');})()`);await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');const r=await evaluate(`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().toJSON()`);assert.ok(r.height>0&&r.x+r.width/2<await evaluate('innerWidth')&&r.y+r.height/2<await evaluate('innerHeight'),`${selector} is inside the viewport: ${JSON.stringify(r)}`);await call('Input.dispatchMouseEvent',{type:'mousePressed',x:r.x+r.width/2,y:r.y+r.height/2,button:'left',clickCount:1});await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:r.x+r.width/2,y:r.y+r.height/2,button:'left',clickCount:1});}
async function text(selector,value){await evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});el.focus();el.value=${JSON.stringify(value)};el.dispatchEvent(new Event('input',{bubbles:true}));})()`);}
try{
 await call('Runtime.enable');await call('Page.enable');await fs.mkdir('.chrome/assistant-messages-polish',{recursive:true});
 for(const width of [320,390,768,1280]){
  await call('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<=768});
  await call('Page.navigate',{url:base+'/tests/fixtures/assistant-messages-polish.html'});await wait('window.fixtureReady && !!document.querySelector(".ast-input")');
  for(const theme of ['light','dark']){
   await evaluate(`document.documentElement.dataset.theme='${theme}'`);
   await text('.ast-input','Create a n');await wait('!document.querySelector(".ast-complete").hidden');
   assert.equal(await evaluate('document.querySelector(".ast-input").value'),'Create a n','suggestions never change the prompt until accepted');
   const fit=await evaluate(`(()=>{const boxes=[...document.querySelectorAll('.ast-bar .ast-ib,.ast-bar .ast-send')].filter(b=>b.getClientRects().length).map(b=>{const r=b.getBoundingClientRect(),s=b.querySelector('svg').getBoundingClientRect();return {w:r.width,h:r.height,x:Math.abs(r.x+r.width/2-s.x-s.width/2),y:Math.abs(r.y+r.height/2-s.y-s.height/2)}});return {boxes,overflow:document.documentElement.scrollWidth>innerWidth}})()`);
   assert.equal(fit.overflow,false,JSON.stringify({width,theme,fit}));for(const b of fit.boxes){assert.ok(b.w>=(width<=768?44:40)&&b.h>=(width<=768?44:40));assert.ok(b.x<.6&&b.y<.6,JSON.stringify(b));}
   await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
   assert.equal(await evaluate('document.querySelector(".ast-input").value'),'Create a note about ');
   assert.equal(await evaluate('getComputedStyle(document.querySelector(".ast-input")).outlineWidth'),'0px');
   await pause(950);assert.equal(await evaluate('getComputedStyle(document.querySelector(".ast-composer"),"::after").opacity'),'1');
  }
  await text('.ast-input','Create a n');await evaluate(`import('/js/lib/settings.js').then(m=>m.updateSettings({usageLearning:false}))`);assert.equal(await evaluate('document.querySelector(".ast-prompt-ghost").hidden'),true);
  await evaluate(`import('/js/lib/settings.js').then(m=>m.updateSettings({usageLearning:true}))`);
  await evaluate('window.fixtureSkipBrowserOnce=true');await click('.ast-browser');await text('.ast-input','Find an example page');await click('.ast-send');await wait(`document.querySelector('.ast-thread')?.textContent.includes('Done.') || document.querySelector('.ast')?.textContent.includes('Done.')`);
  const browserRequest=await evaluate('window.fixtureRequests.find(r=>r.tools?.some(t=>t.function.name==="browser_act"))');assert.ok(browserRequest);assert.ok(browserRequest.messages[0].content.includes('explicitly selected Use Browser'));
  assert.ok(await evaluate('window.fixtureRequests.some(r=>r.messages.some(m=>m.role==="tool"&&m.content.includes("verified fixture page")))'),'the browser result feeds back into the same tool loop');
  assert.equal(await evaluate('document.querySelector(".ast").textContent.includes("UNVERIFIED")'),false,'an answer without Chromium is withheld');
  assert.ok(browserRequest.tools.every(t=>!['browse_web','browser_navigate','browser_scrape'].includes(t.function.name)),'selected browser mode excludes lighter fetch tools');
  await click('#show-messages');await wait('!!document.querySelector("#msx-input") && !document.querySelector("#msx-head").hidden');
  await text('#msx-input','Create a file');await click('.msx-send');await wait('!!document.querySelector(".msx-row.is-assistant:not(.is-pending)")');
  const bubbles=await evaluate('[...document.querySelectorAll(".msx-row.is-assistant:not(.is-pending)")].map(el=>el.textContent)');assert.ok(bubbles.some(t=>t.includes('Done.')));assert.ok(bubbles.every(t=>!t.includes('I will perform')),'Messages displays only the final response');
  const files=await evaluate(`import('/js/lib/filesystem.js').then(async({fs})=>(await fs.listAllMeta()).filter(f=>f.name.startsWith('polish-fixture-')&&f.name.endsWith('.txt'))) `);assert.equal(files.length,1,'the Messages Assistant really saved the file');
  assert.equal(await evaluate(`import('/js/lib/filesystem.js').then(({fs})=>fs.readFile(${JSON.stringify(files[0].path)}))`),'Verified file created from Messages.');
  assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
  assert.equal(await evaluate('document.querySelector(".msx").scrollLeft'),0,'early composer focus cannot slide the chat offscreen');
  await evaluate('window.fixtureHold=true');await text('#msx-input','Create a note');await click('.msx-send');await wait('typeof window.fixtureRelease==="function"');
  await click('#show-assistant');await wait('!!document.querySelector(".ast-input")');await evaluate('window.fixtureHold=false;window.fixtureRelease()');
  await wait(`import('/js/lib/messaging/chat-assistant.js').then(async m=>{const {getCurrentUser}=await import('/js/lib/supabase.js');return m.assistantChatJobs(getCurrentUser().id).size===0;})`);
  await click('#show-messages');await wait('document.querySelectorAll(".msx-row.is-assistant:not(.is-pending)").length>=3');
  assert.equal(await evaluate('document.querySelector(".msx-send").disabled'),false,'a completed private task survives leaving and reopening Messages');
  await click('#msx-plus');await wait(`!!document.querySelector('.finder-context-menu')`);const menu=await evaluate(`document.querySelector('.finder-context-menu').textContent`);assert.ok(!menu.includes('Add a person')&&!menu.includes('Poll'),'private Assistant chats have no group-only actions');
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await fs.writeFile(`.chrome/assistant-messages-polish/messages-${width}.png`,Buffer.from((await call('Page.captureScreenshot',{format:'png'})).data,'base64'));
  console.log(`PASS: ${width}px composer geometry, local suggestions, live browser dispatch and silent Messages file action`);
 }
 for(const width of [390,1280]){
  await call('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<=768});
  await call('Page.navigate',{url:base+'/tests/fixtures/assistant-messages-polish.html?human=1'});await wait('window.fixtureReady && !!document.querySelector("#msx-input") && !document.querySelector("#msx-head").hidden');
  await text('#msx-input','A draft that must stay private');await wait('window.fixtureTypingWrites.some(r=>r.is_typing===true)');
  const writes=await evaluate('window.fixtureTypingWrites');assert.ok(writes.every(r=>Object.keys(r).sort().join(',')==='is_typing,target_conversation_id'),'typing publishes only status and conversation ID');
  await wait('window.fixtureTypingWrites.at(-1)?.is_typing===false');
  await text('#msx-input','Send this message');await wait('window.fixtureTypingWrites.at(-1)?.is_typing===true');await click('.msx-send');await wait('document.querySelector(".msx-stream").textContent.includes("Send this message")');assert.equal(await evaluate('window.fixtureTypingWrites.at(-1).is_typing'),false,'sending stops typing');
  await evaluate(`window.fixturePeerTyping=[{conversation_id:'fixture-human-chat',user_id:window.fixtureOwner,expires_at:new Date(Date.now()+6000).toISOString()},{conversation_id:'fixture-human-chat',user_id:'fixture-recipient',expires_at:new Date(Date.now()+3500).toISOString()},{conversation_id:'fixture-human-chat',user_id:'fixture-recipient',expires_at:new Date(Date.now()+3500).toISOString()}]`);
  await wait('!document.querySelector("#msx-typing").hidden');assert.equal(await evaluate('document.querySelector("#msx-typing-label").textContent'),'Tunde is typing…');assert.equal(await evaluate('document.querySelector("#msx-typing").getAttribute("role")'),'status');
  assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true);await fs.writeFile(`.chrome/assistant-messages-polish/typing-${width}.png`,Buffer.from((await call('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await wait('document.querySelector("#msx-typing").hidden');
  await text('#msx-input','Another private draft');await wait('window.fixtureTypingWrites.at(-1)?.is_typing===true');
  if(width<=768)await click('#msx-back');
  await click('[data-conversation="fixture-second-chat"]');await wait('document.querySelector("#msx-who").textContent.includes("Zara")');assert.equal(await evaluate('document.querySelector("#msx-typing").hidden'),true);await wait('window.fixtureTypingWrites.some(r=>r.target_conversation_id==="fixture-human-chat"&&r.is_typing===false)');
  await text('#msx-input','Draft in the second chat');await wait('window.fixtureTypingWrites.some(r=>r.target_conversation_id==="fixture-second-chat"&&r.is_typing===true)');await click('#show-assistant');await wait('!!document.querySelector(".ast-input")');await wait('window.fixtureTypingWrites.at(-1)?.is_typing===false');
  console.log(`PASS: ${width}px recipient typing, private status publishing, idle/send expiry and chat/navigation cleanup`);
 }
 await call('Page.navigate',{url:base+'/tests/fixtures/assistant-messages-polish.html?research=00000000-0000-4000-8000-000000000003'});
 await wait('document.querySelector(".ast")?.textContent.includes("This report completed while Toolbox was closed")');
 assert.equal(await evaluate('window.fixtureRequests.length'),0,'opening a completed report does not spend a model call');
 await click('#show-assistant');await wait('document.querySelector(".ast")?.textContent.includes("This report completed while Toolbox was closed")');
 const storedResearch=await evaluate(`import('/js/lib/assistant/conversations.js').then(async({ConversationStore})=>{const store=new ConversationStore();await store.load();return store.conversations.filter(c=>c.messages.some(m=>m.researchTaskId)).length})`);assert.equal(storedResearch,1,'reopening the report reuses its saved conversation');
 console.log('PASS: background-research report opens directly, reuses its conversation and consumes no model credits');
 assert.deepEqual(errors,[]);
}catch(error){console.error('Fixture state:',await evaluate('JSON.stringify({text:document.body.innerText.slice(-1800),requests:window.fixtureRequests?.length,send:document.querySelector(".msx-send")?.getBoundingClientRect().toJSON()})'));console.error('Page errors:',errors);await fs.writeFile('.chrome/assistant-messages-polish/failure.png',Buffer.from((await call('Page.captureScreenshot',{format:'png'})).data,'base64'));throw error;}finally{ws.close();await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(()=>{});}
