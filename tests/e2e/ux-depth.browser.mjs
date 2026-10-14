import assert from 'node:assert/strict';
import WebSocket from 'ws';
import fs from 'node:fs/promises';
const port=process.env.MOBILE_CDP_PORT||9237,base=process.env.MOBILE_BASE_URL||'http://127.0.0.1:3001';
const target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json(),socket=new WebSocket(target.webSocketDebuggerUrl);
await new Promise(resolve=>socket.once('open',resolve));
let sequence=0;const pending=new Map(),errors=[];
socket.on('message',bytes=>{const message=JSON.parse(bytes);if(message.id){const job=pending.get(message.id);pending.delete(message.id);message.error?job.reject(Error(message.error.message)):job.resolve(message.result);}else if(message.method==='Runtime.exceptionThrown')errors.push(message.params.exceptionDetails.exception?.description||message.params.exceptionDetails.text);});
const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}));});
const evaluate=async expression=>{const result=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);return result.result.value;};
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function wait(expression){for(let i=0;i<240;i++){if(await evaluate(expression))return;await pause(100);}throw Error('Timed out: '+expression);}
async function navigate(path){await call('Page.navigate',{url:base+path});await wait('window.ready===true');}
try{
 await call('Runtime.enable');await call('Page.enable');await call('Page.bringToFront');
 await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
 let baseline;
 if(process.env.DEPTH_BASELINE){await navigate('/tests/fixtures/large-files-audit.html?baseline=1');baseline=await evaluate('({lists:window.measureFiles(),stats:window.measureStats(),early:window.initResolvedTooSoon})');assert.equal(baseline.early,true);}
 await navigate('/tests/fixtures/large-files-audit.html');
 assert.equal(await evaluate('window.initResolvedTooSoon'),false,'a second initialization waits for metadata hydration');
 const current=await evaluate('({lists:window.measureFiles(),stats:window.measureStats()})');assert.equal(current.lists.total,12000);assert.equal(current.stats.total,300);
 if(baseline){assert.ok(current.lists.elapsed<baseline.lists.elapsed*.5,JSON.stringify({baseline,current}));assert.ok(current.stats.elapsed<baseline.stats.elapsed*.5,JSON.stringify({baseline,current}));}
 console.log('LARGE FILES BENCHMARK',JSON.stringify({baseline,current}));
 await evaluate(`(async()=>{const f=window.fixtureFS;await f.writeFile('/Home/Collection 0/cache-check.txt','Original');await f.rename('/Home/Collection 0/cache-check.txt','renamed-check.txt');})()`);
 assert.equal(await evaluate('window.fixtureFS.statSync("/Home/Collection 0/cache-check.txt")'),null);assert.equal(await evaluate('window.fixtureFS.readFileSync("/Home/Collection 0/renamed-check.txt")'),'Original');
 assert.equal(await evaluate('window.fixtureFS.listSync("/Home/Collection 0").length'),101);
 await evaluate(`const item=window.fixtureFS.statSync('/Home/Collection 0/renamed-check.txt');item.name='Must not mutate index';`);assert.equal(await evaluate('window.fixtureFS.statSync("/Home/Collection 0/renamed-check.txt").name'),'renamed-check.txt');
 await evaluate(`localStorage.setItem('toolbox_supabase_session',JSON.stringify({id:'other-owner',token:'fixture'}))`);assert.equal(await evaluate('window.fixtureFS.listSync("/Home/Collection 0").length'),0);assert.equal(await evaluate('window.fixtureFS.statSync("/Home/Collection 0/renamed-check.txt")'),null);await evaluate('localStorage.removeItem("toolbox_supabase_session")');
 await evaluate(`const rows=JSON.parse(localStorage.getItem('toolbox.fs.index.v1'));rows.push({path:'/Home/Collection 0/other-tab.txt',name:'other-tab.txt',parentPath:'/Home/Collection 0',isDirectory:false,fileOwner:'anonymous',storage:'offline',size:0});localStorage.setItem('toolbox.fs.index.v1',JSON.stringify(rows));`);assert.ok(await evaluate('!!window.fixtureFS.statSync("/Home/Collection 0/other-tab.txt")'));
 assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth'),false);
 console.log('PASS: 3,000-file directory reads, shared initialization, cache mutation protection, rename and account/fallback-index invalidation');

 await evaluate(`(async()=>{const db=await new Promise((resolve,reject)=>{const request=indexedDB.open('toolbox_filesystem_db_v1',1);request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});await new Promise((resolve,reject)=>{const tx=db.transaction(['files','metadata'],'readwrite');const record={id:'refresh-check',path:'/Home/refreshed.txt',parentPath:'/Home',name:'refreshed.txt',fileOwner:'anonymous',storage:'offline',isDirectory:false,size:5,mimeType:'text/plain',content:'Fresh',updatedAt:42};const {content,...meta}=record;tx.objectStore('files').put(record);tx.objectStore('metadata').put(meta);tx.objectStore('files').delete('/Home/Collection 0/Sample 1.txt');tx.objectStore('metadata').delete('/Home/Collection 0/Sample 1.txt');tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});db.close();})()`);
 assert.equal(await evaluate('window.fixtureFS.statSync("/Home/refreshed.txt")'),null);
 await evaluate('window.refreshCalls=0;const originalRefresh=window.fixtureFS.refresh.bind(window.fixtureFS);window.fixtureFS.refresh=(...args)=>{window.refreshCalls++;return originalRefresh(...args);};document.querySelector("[data-act=refresh-files]").click()');
 await wait('!!document.querySelector("[data-context-target][data-path=\\"/Home/refreshed.txt\\"]") && !document.querySelector("[data-act=refresh-files]").disabled');
 assert.equal(await evaluate('window.refreshCalls'),1,'the button uses the authoritative filesystem instance');
 assert.equal(await evaluate('window.fixtureFS.statSync("/Home/Collection 0/Sample 1.txt")'),null);
 assert.equal(await evaluate('window.fixtureFS.readFile("/Home/refreshed.txt")'),'Fresh');
 assert.equal(await evaluate('document.querySelector("[data-nav-path=\\"/Home\\"]").getAttribute("aria-current")'),'page');
 await evaluate('(async()=>{await Promise.all([window.fixtureFS.refresh(),window.fixtureFS.writeFile("/Home/while-refreshing.txt","Saved")]);})()');
 assert.equal(await evaluate('window.fixtureFS.readFile("/Home/while-refreshing.txt")'),'Saved');
 assert.ok(await evaluate('!!window.fixtureFS.statSync("/Home/while-refreshing.txt")'));
 console.log('PASS: Files refresh reads externally added/deleted IndexedDB records, keeps the current folder, and preserves concurrent writes');

 await evaluate(`window.onlineReads=0;window.onlineRows=[{id:'online-refresh-test',name:'Before refresh.txt',payload:{content:'Online content'},created_at:'2026-10-01',updated_at:'2026-10-01'}];window.beforeOnlineFetch=window.fetch;window.fetch=(url,options)=>String(url).includes('/saved_artifacts?')?new Promise(resolve=>{window.onlineReads++;window.resolveOnline=()=>resolve(Response.json(window.onlineRows));}):new URL(url,location.href).origin===location.origin?window.beforeOnlineFetch(url,options):Promise.resolve(Response.json({}));localStorage.setItem('toolbox_supabase_session',JSON.stringify({id:'online-refresh-owner',token:'fixture'}));document.querySelector('[data-storage=online]').click();`);
 await wait('window.onlineReads===1');assert.equal(await evaluate('document.querySelector("[data-act=refresh-files]").disabled'),true);
 assert.equal(await evaluate('document.querySelector(".sv-empty-icon").textContent.includes("undefined")'),false);
 assert.ok(await evaluate('!!document.querySelector(".sv-empty-icon svg")'));
 await evaluate('window.resolveOnline()');await wait('!!document.querySelector("[data-context-target][data-path*=\\"Before%20refresh\\"]") || document.querySelector(".sv-items,.sv-explorer,.sv-window")?.textContent.includes("Before refresh.txt")');
 await wait('!document.querySelector("[data-act=refresh-files]").disabled');
 await evaluate(`window.onlineRows=[{id:'online-refresh-test',name:'After refresh.txt',payload:{content:'Changed online content'},created_at:'2026-10-01',updated_at:'2026-10-02'}];const button=document.querySelector('[data-act=refresh-files]');button.click();button.click();`);
 await wait('window.onlineReads===2');assert.equal(await evaluate('document.querySelector("[data-act=refresh-files]").disabled'),true);
 await evaluate('window.resolveOnline()');await wait('document.querySelector(".sv-window")?.textContent.includes("After refresh.txt") && !document.querySelector("[data-act=refresh-files]").disabled');
 assert.equal(await evaluate('window.onlineReads'),2);assert.equal(await evaluate('document.querySelector(".sv-window").textContent.includes("Before refresh.txt")'),false);
 await evaluate('window.fetch=window.beforeOnlineFetch;localStorage.removeItem("toolbox_supabase_session");window.dispatchEvent(new Event("toolbox:authchange"))');
 console.log('PASS: Online Files refresh fetches updated account records without an upload and coalesces repeated presses');

 await call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
 await evaluate(`(async()=>{window.unmountFiles();const header=document.createElement('header');header.id='app-header';header.innerHTML='<div id="header-actions"></div>';document.body.prepend(header);const root=document.querySelector('#main');root.innerHTML='<nav role="tablist"><button aria-selected="true" id="source-one">One</button><button aria-selected="false" id="source-two">Two</button></nav><output id="unrelated-output"></output>';const source=root.querySelector('nav');source.addEventListener('click',e=>{source.querySelectorAll('button').forEach(button=>button.setAttribute('aria-selected',String(button===e.target)));});window.menuReads=0;const getter=Object.getOwnPropertyDescriptor(Element.prototype,'outerHTML').get;Object.defineProperty(source,'outerHTML',{get(){window.menuReads++;return getter.call(this);}});const {mountToolMenubar}=await import('/js/lib/tool-menubar.js');window.closeMenu=mountToolMenubar(root,{id:'fixture',name:'Fixture'});})()`);
 await pause(200);await evaluate('window.menuReads=0;document.querySelector("#unrelated-output").textContent="Clock updated"');await pause(100);assert.equal(await evaluate('window.menuReads'),0);
 await evaluate('document.querySelector(".tool-menu-copy #desktop-tool-menu-2").click()');await pause(100);assert.equal(await evaluate('document.querySelector("#source-two").getAttribute("aria-selected")'),'true');assert.ok(await evaluate('window.menuReads')>0);await evaluate('window.closeMenu();document.querySelector("#app-header").remove()');
 console.log('PASS: desktop toolbar ignores unrelated output changes and still forwards/mirrors selected commands');

 await evaluate(`(async()=>{const {installPreviewBlend}=await import('/js/lib/file-preview-blend.js');installPreviewBlend();window.realFetch=window.fetch;window.fetch=(url,options={})=>String(url).includes('depth-delayed-pdf')?new Promise((_resolve,reject)=>{window.previewSignal=options.signal;options.signal.addEventListener('abort',()=>{window.previewAborted=true;reject(new DOMException('Cancelled','AbortError'));},{once:true});}):window.realFetch(url,options);const host=document.createElement('div');host.className='sv-pdf';host.dataset.pdfSrc='/depth-delayed-pdf';document.body.append(host);window.delayedHost=host;})()`);
 await wait('!!window.previewSignal');await evaluate('window.delayedHost.remove()');await wait('window.previewAborted===true');await evaluate('window.fetch=window.realFetch');
 console.log('PASS: removing a preview aborts its pending PDF download');
 await evaluate(`(async()=>{const {loadPdfLib}=await import('/js/lib/pdf/core.js');const {PDFDocument}=await loadPdfLib(),doc=await PDFDocument.create();for(let i=0;i<12;i++){const page=doc.addPage([400,550]);page.drawText('Preview page '+(i+1),{x:30,y:500,size:18});}window.pdfBytes=await doc.save();window.pdfURL=URL.createObjectURL(new Blob([window.pdfBytes],{type:'application/pdf'}));const host=document.createElement('div');host.className='sv-pdf';host.dataset.pdfSrc=window.pdfURL;Object.assign(host.style,{position:'fixed',inset:'0',zIndex:'9000',overflow:'auto'});document.body.append(host);window.pdfHost=host;})()`);
 await wait('!!window.pdfHost.querySelector("canvas")');await evaluate('window.closedCanvas=window.pdfHost.querySelector("canvas");window.pdfHost.remove()');await wait('window.closedCanvas.width===0 && window.closedCanvas.height===0');await evaluate('URL.revokeObjectURL(window.pdfURL)');
 console.log('PASS: real multi-page PDF paints, then releases its page pixels when closed');
 const documents=await evaluate(`(async()=>{const {openPdfJs}=await import('/js/lib/pdf/pdfjs-loader.js');const [first,second]=await Promise.all([openPdfJs(window.pdfBytes),openPdfJs(window.pdfBytes)]);const compatible=typeof first.doc.destroy==='function';await Promise.all([first.doc.destroy(),first.destroy()]);const remaining=(await second.doc.getPage(1)).getViewport({scale:1}).width;await second.destroy();let rejected=false;try{await openPdfJs(new Uint8Array([1,2,3]));}catch{rejected=true;}const third=await openPdfJs(window.pdfBytes);const reopened=third.doc.numPages;await third.doc.destroy();return {compatible,remaining,rejected,reopened};})()`);
 assert.deepEqual(documents,{compatible:true,remaining:400,rejected:true,reopened:12});
 console.log('PASS: PDF cleanup is idempotent, preserves another open document, and allows reopening after an invalid PDF');
 assert.deepEqual(errors,[]);
}catch(error){await fs.mkdir('.chrome/ux-depth',{recursive:true});const capture=await call('Page.captureScreenshot');await fs.writeFile('.chrome/ux-depth/failure.png',Buffer.from(capture.data,'base64'));console.error(await evaluate('({url:location.href,body:document.body?.innerHTML.slice(-3500)})'));throw error;}
finally{socket.close();await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`);}
