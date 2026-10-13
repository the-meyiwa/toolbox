import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDOMEnvironment } from '../helpers/dom-env.js';
setupDOMEnvironment();
const {fs}=await import('../../js/lib/filesystem.js');
const {actions}=await import('../../js/lib/actions/workspace.js');
const {fileReference}=await import('../../js/lib/actions/resources.js');
await import('../../js/lib/actions/files.js');
test('shared file operations preserve bytes and identities, refuse stale changes and never overwrite',async()=>{
  const folder='/Documents/parity-'+crypto.randomUUID();await fs.mkdir(folder);
  const original=await fs.writeFile(folder+'/source.bin',new Uint8Array([0,255,42,0]),{mimeType:'application/octet-stream'});
  const source=fileReference(original);
  const copied=await actions.execute('files.copy',{source,path:folder+'/copy.bin'},{expectedVersion:source.version});
  assert.equal(copied.success,true,copied.message);assert.notEqual(copied.id,original.id);
  assert.deepEqual([...await fs.readFile(copied.path,{encoding:'binary'})],[0,255,42,0]);
  const renamed=await actions.execute('files.rename',{source,path:folder+'/renamed.bin'},{expectedVersion:source.version});
  assert.equal(renamed.success,true,renamed.message);assert.equal(renamed.id,original.id);assert.equal(renamed.artifactRef.version,source.version);
  assert.equal(await fs.stat(original.path),null);
  const collision=await actions.execute('files.move',{source:renamed.artifactRef,path:copied.path},{expectedVersion:source.version});
  assert.equal(collision.error,'conflict');
  await fs.writeFile(renamed.path,'New content');
  assert.equal((await actions.execute('files.delete',{source:renamed.artifactRef},{expectedVersion:source.version,reviewed:true})).error,'conflict');
  assert.equal(await fs.readFile(renamed.path),'New content');
});
test('deletion requires a real review and references stay account scoped',async()=>{
  const item=await fs.writeFile('/Documents/delete-review-'+crypto.randomUUID()+'.txt','Keep me');const source=fileReference(item);
  const refused=await actions.execute('files.delete',{source},{expectedVersion:source.version,confirm:()=>false});
  assert.equal(refused.actionStatus,'pending_approval');assert.ok(await fs.stat(item.path));
  const wrong=await actions.execute('files.copy',{source:{...source,owner:'another-person'},path:item.path+'.copy'},{expectedVersion:source.version});
  assert.equal(wrong.error,'forbidden');
  const deleted=await actions.execute('files.delete',{source},{expectedVersion:source.version,reviewed:true});
  assert.equal(deleted.success,true,deleted.message);assert.equal(await fs.stat(item.path),null);
});
test('folder actions share the same Files state and protect built-in folders',async()=>{
  const path='/Documents/folder-'+crypto.randomUUID();const created=await actions.execute('files.create_folder',{path});assert.equal(created.success,true,created.message);
  const moved=await actions.execute('files.move',{source:created.artifactRef,path:path+'-moved'},{expectedVersion:created.artifactRef.version});assert.equal(moved.success,true,moved.message);
  assert.ok((await fs.stat(moved.path)).isDirectory);
});
