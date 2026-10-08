import test from 'node:test';
import assert from 'node:assert/strict';
import { TOOL_MERGES, consolidateTools } from '../../js/registry/merges.js';
import { BY_ID, TOOLS, resolveRoute, categorised, canUseTool, toolsAccepting } from '../../js/registry/index.js';
import lists from '../../js/tools/list-tools.js';
import json from '../../js/tools/json-tools.js';
import data from '../../js/tools/data-converter.js';
import { analyzeText } from '../../js/tools/word-counter.js';

test('consolidation retains only canonical tiles and operation-specific old links', () => {
  for (const [id,{target,options}] of Object.entries(TOOL_MERGES)) {
    assert.equal(BY_ID.has(id),false);
    const route = resolveRoute(id); assert.equal(route.id,target); assert.equal(route.redirected,true);
    const params = new URLSearchParams(route.query);
    for(const [key,value] of Object.entries(options))assert.equal(params.get(key),String(value));
    assert.equal(params.get('mergedFrom'),id);
  }
  assert.equal(new URLSearchParams(resolveRoute('sort-lines?mode=shuffle').query).get('mode'),'shuffle');
  assert.throws(() => consolidateTools([{id:'sort-lines',category:'text'},{id:'list-tools',category:'developer'}]), /same-category/);
});
test('list merging preserves whitespace and blanks on legacy operations', async () => {
  assert.equal((await lists.runHeadless('z\n\na\n abc',{...TOOL_MERGES['sort-lines'].options})).text,'\n abc\na\nz');
  assert.equal((await lists.runHeadless(' alpha \nalpha\nAlpha\n\n ',{...TOOL_MERGES['remove-duplicates'].options})).text,' alpha \nAlpha\n');
  assert.equal((await lists.runHeadless('a\n bb \n\n ',{mode:'clean',trim:false,skipEmpty:false})).text,'a\n bb ');
  assert.equal((await lists.runHeadless('a\na\nb',{mode:'unique',which:'once'})).text,'b');
});
test('JSON suite formats, minifies, validates and retains advanced operations', async () => {
  assert.equal((await json.runHeadless('{"a":1}',{mode:'format'})).text,'{\n  "a": 1\n}');
  assert.equal((await json.runHeadless('{ "a": 1 }',{mode:'minify'})).text,'{"a":1}');
  assert.equal((await json.runHeadless('{"a":{"b":2}}',{mode:'validate'})).stats.find(([key])=>key==='keys')[1],2);
  await assert.rejects(json.runHeadless('{bad}',{mode:'validate'}),/not valid/);
  assert.ok(json.describe().modes.some(m=>m.id==='types'));
});
test('CSV import keeps quoted fields and legacy typed values alongside bidirectional conversion', async () => {
  const result = await data.runHeadless('name,active,value\n"A, B",TRUE,0012',{mode:'csv'});
  assert.deepEqual(JSON.parse(result.text),[{name:'A, B',active:true,value:'0012'}]);
  assert.equal((await data.runHeadless('[{"a":1}]',{to:'csv'})).text.trim(),'a\n1');
});
test('text and file analysis retain Unicode keywords and reading speed', () => {
  const result = analyzeText('Café café résumé.\n\nText analysis!',225);
  assert.equal(result.words,5); assert.equal(result.paragraphs,2); assert.deepEqual(result.keywords[0],['café',2]);
  assert.equal(analyzeText('').readMins,0);
});
test('Assistant and Mail disappear for guests and return for a signed-in account', () => {
  const prior = globalThis.localStorage; let session = null;
  globalThis.localStorage = {getItem:key=>key==='toolbox_supabase_session'?session:null};
  try {
    for(const id of ['assistant','mail']) { assert.equal(canUseTool(BY_ID.get(id)),false); assert.equal(BY_ID.get(id).hidden,true); assert.ok(!categorised().flatMap(c=>c.tools).some(t=>t.id===id)); }
    assert.ok(!toolsAccepting('text').some(t=>t.id==='assistant'));
    session = JSON.stringify({id:'offline-owner',email:'owner@example.com',token:'offline-token'});
    for(const id of ['assistant','mail']) { assert.equal(canUseTool(BY_ID.get(id)),true); assert.equal(BY_ID.get(id).hidden,false); }
    assert.equal(TOOLS.find(t=>t.id==='mail').account,true);
  } finally { globalThis.localStorage = prior; }
});
