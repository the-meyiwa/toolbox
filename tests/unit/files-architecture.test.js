import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDOMEnvironment } from '../helpers/dom-env.js';
setupDOMEnvironment();
globalThis.DOMParser=(await import('@xmldom/xmldom')).DOMParser;
const { fs } = await import('../../js/lib/filesystem.js');
const { actions } = await import('../../js/lib/actions/workspace.js');
await import('../../js/lib/actions/integrations.js');
const { fileReference, readResource, previewReference, savePreviewToFiles } = await import('../../js/lib/actions/resources.js');
const { clearRecent, recoverRecentDraft } = await import('../../js/lib/recent.js');
const { extractFileText } = await import('../../js/lib/file-text.js');
const session=id=>localStorage.setItem('toolbox_supabase_session',JSON.stringify({id,token:'fixture'}));

test('stable file references survive rename and never read a replacement at the old path',async()=>{
  const original=await fs.writeFile('/Documents/original.txt','Original');
  const ref=fileReference(original);
  await fs.rename(original.path,'renamed.txt');
  await fs.writeFile(original.path,'Different file');
  assert.equal(await (await readResource(ref)).blob.text(),'Original');
  const update=await actions.execute('files.update',{source:ref,content:'Edited'},{expectedVersion:ref.version});
  assert.equal(update.success,true,JSON.stringify(update));
  assert.equal(await fs.readFile('/Documents/renamed.txt'),'Edited');
  assert.equal((await actions.execute('files.read',{source:ref})).error,'conflict');
});
test('new local files enforce their actual owner across listing, reads and writes',async()=>{
  session('owner-a'); const item=await fs.writeFile('/Documents/private-owner.txt','Private'); const ref=fileReference(item);
  session('owner-b');
  assert.equal(await fs.stat(item.path),null);
  assert.equal(fs.statSync(item.path),null);
  assert.equal(fs.readFileSync(item.path),null);
  assert.equal((await fs.listAllMeta()).some(row=>row.id===item.id),false);
  await assert.rejects(()=>fs.readFile(item.path));
  await assert.rejects(()=>fs.writeFile(item.path,'Overwrite'));
  assert.equal((await actions.execute('files.read',{source:ref})).error,'forbidden');
  session('owner-a'); assert.equal(await fs.readFile(item.path),'Private'); localStorage.removeItem('toolbox_supabase_session');
});
test('retained previews survive loss of memory, enforce ownership, and expire explicitly',async()=>{
  const ref=await previewReference({name:'recoverable.txt',blob:new Blob(['Retain me'],{type:'text/plain'})});
  clearRecent(); assert.equal(await (await readResource(ref)).blob.text(),'Retain me');
  session('another-owner'); assert.equal(await recoverRecentDraft(ref.id),null); localStorage.removeItem('toolbox_supabase_session');
  const key=`toolbox_recent_draft_v1:${ref.id}`,draft=JSON.parse(localStorage.getItem(key)); draft.expiresAt=Date.now()-1;localStorage.setItem(key,JSON.stringify(draft));
  assert.equal(await recoverRecentDraft(ref.id),null);
  assert.equal((await actions.execute('files.save_preview',{source:ref,path:'/Documents/expired.txt'})).error,'not_found');
});
test('an account change during a byte read refuses the write before persistence',async()=>{
  session('race-owner');
  class SwitchingBlob extends Blob {async arrayBuffer(){session('other-owner');return super.arrayBuffer();}}
  try {
    await assert.rejects(()=>fs.writeFile('/Documents/account-race.txt',new SwitchingBlob(['Private'],{type:'text/plain'})),/account changed/);
    session('race-owner');assert.equal(await fs.stat('/Documents/account-race.txt'),null);
  } finally {localStorage.removeItem('toolbox_supabase_session');}
});
test('large text extraction marks truncation and provides location and continuation',async()=>{
  const item={name:'text.txt',kind:'text',blob:new Blob(['First line\nSecond line\nThird line'],{type:'text/plain'})};
  const first=await extractFileText(item,{limit:11});
  assert.equal(first.truncated,true);assert.equal(first.nextOffset,11);assert.equal(first.sections[0].location.line,1);
  const next=await extractFileText(item,{offset:first.nextOffset,limit:100});
  assert.match(next.text,/Second line/);assert.equal(next.nextOffset,null);
});
test('real document and spreadsheet parsers expose content and sheet/row locations',async()=>{
  const document=await actions.execute('documents.create',{format:'docx',filename:'Readable',content:'A real document paragraph.'});
  assert.equal(document.success,true,JSON.stringify(document));
  const read=await actions.execute('files.read',{source:document.artifactRef});
  assert.equal(read.success,true,JSON.stringify(read));
  assert.match(read.text,/real document paragraph/);assert.ok(read.textRef);assert.equal(read.truncated,false);
  const {writeWorkbook,sheetFromRows}=await import('../../js/lib/docs/sheets.js');
  const blob=await writeWorkbook({sheets:[sheetFromRows([['name','score'],['Ada',2]],'Results'),sheetFromRows([['Other']],'Other')]},'xlsx');
  const source={name:'results.xlsx',blob,kind:'xlsx'};
  const inspect=await extractFileText(source); assert.equal(inspect.needsSelection,true);assert.equal(inspect.sheets.length,2);
  const selected=await extractFileText(source,{sheet:'Results',row:2,rowCount:1});
  assert.equal(selected.sections[0].location.row,2);assert.equal(selected.sections[0].location.sheet,'Results');assert.match(selected.text,/Ada,2/);
});
test('online files with identical names retain separate IDs and account-specific paths',async()=>{
  session('online-owner');const original=globalThis.fetch;
  globalThis.fetch=async()=>Response.json([{id:'one',name:'same.txt',payload:{content:'One'},updated_at:'2026-10-11'}, {id:'two',name:'same.txt',payload:{content:'Two'},updated_at:'2026-10-11'}]);
  try {const listed=await fs.list('/Online',{storage:'online'});assert.equal(new Set(listed.map(row=>row.path)).size,2);assert.equal(await (await readResource(fileReference(listed[0]))).blob.text(),'One');}
  finally {globalThis.fetch=original;localStorage.removeItem('toolbox_supabase_session');}
});
test('conflicting cloud saves preserve local bytes, clean rejected uploads, and refuse automatic overwrite',async()=>{
  session('sync-owner');const original=globalThis.fetch;let cleanup=0,expected;
  globalThis.fetch=async(url,init={})=>{
    if(String(url).includes('/rpc/save_online_file')) {expected=JSON.parse(init.body).p_expected_updated_at;return new Response('{}',{status:409});}
    if(init.method==='DELETE') cleanup++;
    return Response.json({});
  };
  try {
    await assert.rejects(()=>fs.writeFile('/Online/conflicted.txt','Local draft',{storage:'online'}),/changed on another device/);
    const pending=(await fs.listAllMeta()).find(row=>row.name==='conflicted.txt');
    assert.equal(pending.syncStatus,'conflict');assert.equal(expected,null);assert.equal(cleanup,1);
    assert.equal(await fs.readFile(pending.path),'Local draft');
    await assert.rejects(()=>fs.retryOnline(pending.path),/Review/);
  } finally {globalThis.fetch=original;localStorage.removeItem('toolbox_supabase_session');}
});
test('an uncertain network failure retains its upload and retry uses the same preview identity',async()=>{
  session('retry-owner');const original=globalThis.fetch;let fail=true,cleanup=0,ids=[];
  let remote=[];
  globalThis.fetch=async(url,init={})=>{
    if(String(url).includes('/saved_artifacts?')) return Response.json(remote);
    if(String(url).includes('/rpc/save_online_file')) {
      const body=JSON.parse(init.body);ids.push(body.p_id);if(fail) throw new TypeError('Network failed');
      const saved={id:body.p_id,name:body.p_name,storage_url:body.p_storage_url,payload:body.p_payload,updated_at:'2026-10-11T00:00:00Z'};remote=[saved];return Response.json(saved);
    }
    if(init.method==='DELETE') cleanup++;
    return Response.json({});
  };
  try {
    const ref=await previewReference({name:'retry.txt',text:'Recover online',kind:'text'});
    await assert.rejects(()=>savePreviewToFiles(ref,'retry.txt',{storage:'online'}));
    assert.equal(cleanup,0);fail=false;
    const saved=await savePreviewToFiles(ref,'retry.txt',{storage:'online'});
    assert.equal(saved.verification.passed,true);assert.equal(new Set(ids).size,1);assert.equal(ids.length,2);
  } finally {globalThis.fetch=original;localStorage.removeItem('toolbox_supabase_session');}
});
