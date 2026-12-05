import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDOMEnvironment } from '../helpers/dom-env.js';
setupDOMEnvironment();
const { localTextTask, instantAnswer } = await import('../../js/lib/assistant/instant.js');
const { runTool } = await import('../../js/lib/assistant/extra-tools.js');
const { discoverCapabilities } = await import('../../js/lib/actions/catalog.js');
const { hasFlowchartSignals } = await import('../../js/lib/flowchart-signals.js');
test('explicit literal transformations execute without a provider or DOM mounting', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => { throw Error('No upstream call permitted'); };
  try {
    const source = '🙂 café العربية\n'.repeat(18000);
    const encoded = await runTool({tool_id:'base64-codec',input:source,options:{mode:'encode'}},{headlessOnly:true});
    assert.equal(encoded.status,'success');
    const decoded = await runTool({tool_id:'base64-codec',input:encoded.resultText,options:{mode:'decode'}},{headlessOnly:true});
    assert.equal(decoded.resultText,source);
    const task=localTextTask('format json: {"emoji":"🙂","data":[1,true]}');
    assert.equal(task.localTool.tool_id,'json-tools');
    const result=await runTool(task.localTool,{headlessOnly:true});
    assert.deepEqual(JSON.parse(result.resultText),{emoji:'🙂',data:[1,true]});
    assert.equal(instantAnswer('uppercase: do not delete this file').localTool.input,'do not delete this file');
    for(const input of ['Please edit my last file','uppercase this then email it','format json from my files','count words in my book'])assert.equal(localTextTask(input),null);
  } finally {globalThis.fetch=originalFetch;}
});
test('discovery includes run options without a second model call; interface tools do not fake execution',async()=>{
  const result=await discoverCapabilities({query:'base64'});
  const tool=result.tools.find(t=>t.id==='string-escaper');
  assert.equal(tool.execution,'headless');assert.ok(tool.capabilities.modes.some(m=>m.id==='base64-decode'));
  const before=document.body.childNodes.length;
  const result2=await runTool({tool_id:'timer',input:'20 minutes'},{headlessOnly:true});
  assert.equal(result2.status,'error');assert.equal(document.body.childNodes.length,before);
  const invalid=await runTool({tool_id:'json-tools',input:'{"broken":',options:{mode:'format'}},{headlessOnly:true});
  assert.equal(invalid.status,'error');
  const options=await runTool({tool_id:'url-codec',input:'hello',options:{mode:'shell'}},{headlessOnly:true});
  assert.equal(options.status,'error');
});
test('OCR prose avoids model recognition while flowchart signals and explicit recognition survive',()=>{
  assert.equal(hasFlowchartSignals('Then mix the flour with water. Output from the bakery.'),false);
  assert.equal(hasFlowchartSignals('Start\nInput amount\nOutput total\nEnd'),true);
  assert.equal(hasFlowchartSignals('Start → process'),true);
  assert.equal(hasFlowchartSignals('A flowchart'),true);
});
