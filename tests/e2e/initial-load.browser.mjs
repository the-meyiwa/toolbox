// Production-only route and download checks. Run against Vite preview or a built deployment.
import assert from 'node:assert/strict';
import WebSocket from 'ws';
const base = process.env.MOBILE_BASE_URL || 'http://127.0.0.1:3014';
const port = process.env.MOBILE_CDP_PORT || 9237;
const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise(resolve => socket.once('open', resolve));
let sequence = 0;
const pending = new Map(), errors = [], scripts = [], held = [];
let failureMode = false;
socket.on('message', bytes => {
  const message = JSON.parse(bytes);
  if (message.id) {
    const job = pending.get(message.id); pending.delete(message.id);
    message.error ? job.reject(Error(message.error.message)) : job.resolve(message.result);
  } else if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
  else if (message.method === 'Network.responseReceived' && message.params.type === 'Script') scripts.push(message.params.response.url);
  else if (message.method === 'Fetch.requestPaused') {
    const {requestId,request}=message.params;
    if(failureMode) {
      if(request.url.includes('/version.json')) void call('Fetch.fulfillRequest',{requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'application/json'}],body:Buffer.from(JSON.stringify({build:'fixture-new-release'})).toString('base64')});
      else void call('Fetch.failRequest',{requestId,errorReason:'Failed'});
    } else held.push(requestId);
  }
});
const call = (method, params = {}) => new Promise((resolve, reject) => { const id = ++sequence; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })); });
const evaluate = async expression => {
  const response = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (response.exceptionDetails) throw Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
  return response.result.value;
};
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function wait(expression) { for (let i = 0; i < 200; i++) { if (await evaluate(expression)) return; await pause(100); } throw Error('Timed out: ' + expression); }
try {
  await call('Runtime.enable'); await call('Page.enable'); await call('Network.enable');
  await call('Network.setCacheDisabled', { cacheDisabled: true });
  await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await call('Page.bringToFront'); await call('Page.navigate', { url: base + '/#home' });
  await wait('!!document.querySelector("#home-hero-input") && !!document.querySelector("#app-header")');
  await pause(500);
  await evaluate(`document.querySelector('[data-qs="close"]')?.click()`);
  const eagerEditors = scripts.filter(url => /\/assets\/(?:notes|file-viewer|saved)-[^/]+\.js(?:\?|$)/.test(url));
  assert.deepEqual(eagerEditors, [], 'Home does not download the Files or Notes editor UI');
  console.log('PASS: production Home downloads no Files, file-viewer, or Notes editor chunks');

  failureMode=true;
  await call('Fetch.enable',{patterns:[{urlPattern:'*assets/saved-*.js',requestStage:'Request'},{urlPattern:'*/version.json*',requestStage:'Request'}]});
  await evaluate(`location.hash='saved'`);
  await wait('!!document.querySelector("#saved-view [data-reload-app]")');
  await wait('!!document.querySelector(".tb-update")');
  assert.equal(await evaluate('location.hash'),'#saved','a failed lazy chunk does not automatically reload or discard the route');
  failureMode=false;await call('Fetch.disable');
  await evaluate('document.querySelector("#saved-view [data-reload-app]").click()');
  await wait('!!document.querySelector("#saved-view .sv-status")');
  assert.equal(await evaluate('location.hash'),'#saved','explicit reload recovers the requested Files route');
  console.log('PASS: stale lazy-module failure offers an update and explicit reload recovers Files');
  // Begin a fresh document before holding a module that was cached by the recovery.
  await call('Page.navigate',{url:base+'/?initial-load=slow#home'});await wait(`location.href===${JSON.stringify(base+'/?initial-load=slow#home')} && typeof window.toolboxEvalLoad==='function' && document.body.classList.contains("on-home")`);

  await call('Fetch.enable', { patterns: [{ urlPattern: '*assets/saved-*.js', requestStage: 'Request' }] });
  await evaluate(`location.hash='saved'`);
  await wait('document.querySelector("#saved-view[aria-busy=true]")?.textContent.includes("Opening Files")');
  for (let i = 0; i < 100 && !held.length; i++) await pause(50);
  assert.ok(held.length, 'Files UI module request was held to test a slow connection');
  await evaluate(`location.hash='calculator'`);
  await wait('document.body.dataset.toolId==="calculator" && document.querySelector("#viewport-content[aria-busy=false]")');
  for (const requestId of held.splice(0)) await call('Fetch.continueRequest', { requestId });
  await call('Fetch.disable'); await pause(300);
  assert.deepEqual(await evaluate(`({tool:document.body.dataset.toolId,hidden:document.querySelector('#saved-view').classList.contains('hidden'),empty:document.querySelector('#saved-view').childElementCount===0})`), { tool: 'calculator', hidden: true, empty: true });
  console.log('PASS: a delayed Files import cannot mount after navigating to another tool');

  for (let i = 0; i < 3; i++) {
    await evaluate(`location.hash='saved'`);
    await wait('!!document.querySelector("#saved-view .sv-status") && document.querySelector("#saved-view").getAttribute("aria-busy")==="false"');
    assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth'), false);
    await evaluate(`location.hash='home'`);
    await wait('document.body.classList.contains("on-home") && !document.querySelector("#saved-view .sv")');
  }
  assert.ok(scripts.some(url => /\/assets\/saved-[^/]+\.js/.test(url)));
  assert.deepEqual(errors, []);
  console.log('PASS: Files loads on demand, repeatedly mounts/unmounts, and fits the mobile viewport');
} finally {
  socket.close(); await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`);
}
