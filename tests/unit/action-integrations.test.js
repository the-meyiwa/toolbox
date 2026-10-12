import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDOMEnvironment } from '../helpers/dom-env.js';
setupDOMEnvironment();
const { actions } = await import('../../js/lib/actions/workspace.js');
await import('../../js/lib/actions/integrations.js');
const { capabilityCatalog } = await import('../../js/lib/actions/catalog.js');
const { fs } = await import('../../js/lib/filesystem.js');
const { readResource } = await import('../../js/lib/actions/resources.js');

test('catalog discovers native tools and distinguishes executable modes from opening an interface', async () => {
  const result = capabilityCatalog({query:'count words'});
  assert.ok(result.tools.some(tool => tool.id === 'word-counter'));
  const inspect = await actions.execute('toolbox.describe', {tool_id:'word-counter'});
  assert.equal(inspect.execution, 'headless'); assert.ok(inspect.description.modes.length);
  const unavailable = await actions.execute('toolbox.describe', {tool_id:'not-a-tool'});
  assert.equal(unavailable.error, 'forbidden');
});
test('dependent CSV analysis uses the selected file, correctly parses quoting and honors the metric column', async () => {
  await fs.writeFile('/Documents/integration.csv', 'name,other,score\n"Ada, A",100,2\nBen,200,4');
  const plan = {id:'integration-analysis',steps:[
    { action:'files.list', input:{path:'/Documents'} },
  ]};
  const listing = await actions.runTask(plan);
  const source = listing.results[0].files.find(file => file.name === 'integration.csv').artifactRef;
  const result = await actions.execute('data.analyze', {source,metricColumn:'score'});
  assert.equal(result.verification.passed, true);
  assert.deepEqual(result.labels, ['Ada, A','Ben']); assert.deepEqual(result.datasets[0].data,[2,4]);
  assert.equal(result.numericStats.score.median, 3);
  assert.equal((await actions.execute('data.analyze', {})).success, false);
  assert.equal((await actions.execute('data.analyze', {source,metricColumn:'missing'})).success, false);
});
test('document previews chain to native tools and save only through an explicit save action', async () => {
  const task = {id:'document-preview-chain',steps:[
    {action:'documents.create',input:{format:'txt',filename:'Integration preview',content:'Words worth keeping.'}},
    {action:'toolbox.run',input:{tool_id:'word-counter',sources:[{$ref:{step:0,path:'artifactRef'}}]}},
  ]};
  const result = await actions.runTask(task);
  assert.equal(result.status, 'succeeded', JSON.stringify(result.results));
  assert.equal(await fs.stat('/Documents/Integration preview.txt'), null);
  assert.equal((await readResource(result.results[0].artifactRef)).blob.size > 0, true);
  const saved = await actions.execute('files.save_preview', {source:result.results[0].artifactRef,path:'/Documents/Integration preview.txt'});
  assert.equal(saved.verification.passed, true); assert.equal(await fs.readFile(saved.path),'Words worth keeping.\n');
  assert.equal(fs.readFileSync(saved.path), 'Words worth keeping.\n', 'Files must preview saved text blobs instead of treating them as empty');
  assert.equal((await actions.execute('files.save_preview',{source:result.results[0].artifactRef,path:saved.path})).error,'conflict');
});
test('references reject stale files and previews belonging to another account', async () => {
  const created = await actions.execute('files.create',{path:'/Documents/versioned.txt',content:'First'});
  await fs.writeFile(created.path,'Second');
  assert.equal((await actions.execute('files.read',{source:created.artifactRef})).error,'conflict');
  const preview = await actions.execute('documents.create',{format:'txt',content:'Private draft'});
  localStorage.setItem('toolbox_supabase_session',JSON.stringify({id:'other',token:'fixture'}));
  assert.equal((await actions.execute('files.save_preview',{source:preview.artifactRef,path:'/Documents/private.txt'})).error,'forbidden');
  assert.equal(await fs.stat('/Documents/private.txt'),null);
  localStorage.removeItem('toolbox_supabase_session');
});
test('invalid task references stop at partial completion without inventing a value', async () => {
  const task = await actions.runTask({id:'bad-dependency',steps:[
    {action:'documents.create',input:{format:'txt',content:'Ready'}},
    {action:'files.save_preview',input:{path:'/Documents/never.txt',source:{$ref:{step:2,path:'artifactRef'}}}},
  ]});
  assert.equal(task.status,'partial'); assert.equal(task.results[1].error,'invalid_dependency'); assert.equal(await fs.stat('/Documents/never.txt'),null);
});
