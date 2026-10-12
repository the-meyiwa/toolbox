import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDOMEnvironment } from '../helpers/dom-env.js';
setupDOMEnvironment();
const {updateSettings}=await import('../../js/lib/settings.js');
const usage=await import('../../js/lib/personalization.js');
const mobile=await import('../../js/registry/mobile.js');
const transfers=await import('../../js/lib/artifacts.js');
const snapshots=await import('../../js/lib/workspace-snapshot.js');
test('learning distinguishes completion, decays, obeys pause, and isolates accounts',()=>{
  localStorage.clear(); updateSettings({usageLearning:true});
  usage.recordUsage('tool_viewed',{toolId:'word-counter'});
  usage.recordUsage('tool_completed',{toolId:'calculator'});
  assert.ok(usage.usageScore('calculator')>usage.usageScore('word-counter'));
  assert.equal(usage.decayedScore({score:20,at:1},1+30*86400000),10);
  updateSettings({usageLearning:false}); usage.recordUsage('tool_completed',{toolId:'word-counter'}); assert.equal(usage.usageScore('calculator'),0);
  updateSettings({usageLearning:true}); assert.ok(usage.usageScore('word-counter')<2);
  localStorage.setItem('toolbox_supabase_session',JSON.stringify({id:'other',token:'fixture'})); assert.equal(usage.usageScore('calculator'),0);
  localStorage.removeItem('toolbox_supabase_session');usage.dismissSuggestion('calculator');assert.equal(usage.suggestedTools([{id:'calculator'}]).length,0);
  usage.clearLearning();assert.equal(usage.usageScore('word-counter'),0);
});
test('search learning refuses secrets and keeps a bounded recent list',()=>{
  for(let i=0;i<20;i++)usage.recordUsage('search_performed',{query:`convert ${i}`});
  usage.recordUsage('search_performed',{query:'password=private'});
  usage.recordUsage('search_performed',{query:'private@example.com'});
  assert.equal(usage.recentSearches().length,12);assert.equal(usage.recentSearches()[0],'convert 19');
});
test('phone capability policy preserves universal tools and assistant-only playground',()=>{
  assert.equal(mobile.mobileInterface('code-playground'),'assistant');
  assert.equal(mobile.interfaceAvailable('video-editor',true),false);
  assert.equal(mobile.interfaceAvailable('video-editor',false),true);
  assert.equal(mobile.interfaceAvailable('video-trimmer',true),true);
});
test('targeted transfers reject replacement and resolve only on destination acceptance',async()=>{
  const first=transfers.transferHandoff('one',{name:'one.txt',text:'first'});const rejected=assert.rejects(first,/replaced/);
  const second=transfers.transferHandoff('two',{name:'two.txt',text:'second'});
  assert.equal(transfers.takeHandoff('one'),null);
  const item=transfers.takeHandoff('two');assert.equal(item.text,'second');transfers.acknowledgeHandoff(item);
  assert.deepEqual(await second,{accepted:true,toolId:'two'});await rejected;
});
test('workspace snapshot round trip preserves binary files and git objects',async()=>{
  const original={files:{'asset.bin':Uint8Array.of(0,128,255)},object:Uint8Array.of(1,2)};
  const decoded=snapshots.decodeSnapshot(JSON.parse(JSON.stringify(await snapshots.encodeSnapshot(original))));
  assert.deepEqual(decoded,original);
});
test('interface acceptance can call domain actions without blocking the write queue',async()=>{
  const {createActionRuntime}=await import('../../js/lib/actions/runtime.js');
  let locks=0;
  const runtime=createActionRuntime({lock:async(_owner,run)=>{locks++;return run();}});
  runtime.register({name:'read',domain:'test',description:'Read',inputSchema:{type:'object'},effects:['reads:test'],execute:()=>({value:1}),verify:()=>({passed:true})});
  runtime.register({name:'open',domain:'test',description:'Open',inputSchema:{type:'object'},effects:['opens:interface'],concurrent:true,execute:async()=>{const read=await runtime.execute('read',{});return {accepted:read.success};},verify:(_input,out)=>({passed:out.accepted})});
  const result=await runtime.execute('open',{});
  assert.equal(result.success,true);assert.equal(locks,1);
});
test('workspace ownership protects files and deletion across account changes',async()=>{
  const store=await import('../../js/lib/playground/store.js');
  localStorage.setItem('toolbox_supabase_session',JSON.stringify({id:'workspace-a',token:'fixture'}));
  await store.putWorkspace({id:'owned-workspace',name:'Private workspace'});
  await store.replaceFiles('owned-workspace',{files:{'private.txt':'private'},dirs:[]});
  localStorage.setItem('toolbox_supabase_session',JSON.stringify({id:'workspace-b',token:'fixture'}));
  assert.equal(await store.getWorkspace('owned-workspace'),null);
  await assert.rejects(store.loadFiles('owned-workspace'),/another account/);
  await assert.rejects(store.deleteWorkspace('owned-workspace'),/another account/);
  await assert.rejects(store.putWorkspace({id:'owned-workspace',name:'Overwrite'}),/another account/);
  localStorage.setItem('toolbox_supabase_session',JSON.stringify({id:'workspace-a',token:'fixture'}));
  assert.equal((await store.loadFiles('owned-workspace')).files['private.txt'],'private');
  localStorage.removeItem('toolbox_supabase_session');
});
