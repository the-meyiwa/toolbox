import test from 'node:test';
import assert from 'node:assert/strict';
import { scheduleToolCalls } from '../../js/lib/assistant/tool-scheduler.js';
import { medicalContext } from '../../js/lib/assistant/medical-context.js';
import { selectGroups } from '../../js/lib/assistant/tool-groups.js';
import { EXPANDED_SHAPES } from '../../js/lib/lab3d/shape-expansion.js';
import { buildShapeGeometry } from '../../js/lib/lab3d/shapes.js';
import { normalizeItem, buildScene, serialize } from '../../js/lib/lab3d/scene.js';
import { create3dObject } from '../../js/lib/lab3d/assistant-tools.js';
import { executeAssistantTool } from '../../js/lib/assistant-tools.js';
import { searchDiseases, DISEASES_CORE_DATABASE } from '../../js/lib/diseases-data.js';
import { anatomyService } from '../../js/lib/anatomy-data.js';

test('scheduler bounds lookup concurrency and puts writes behind barriers', async () => {
  let active=0, max=0; const events=[];
  const names=['lookup_compound','anatomy_lookup','search_diseases','lookup_element','browse_web','save_file','read_document'];
  const results=await scheduleToolCalls(names.map((name,i)=>({function:{name},i})), async call=>{
    events.push(`start${call.i}`); max=Math.max(max,++active);
    await new Promise(resolve=>setTimeout(resolve,3));
    active--; events.push(`end${call.i}`); return call.i;
  });
  assert.equal(max,4); assert.deepEqual(results,[0,1,2,3,4,5,6]);
  assert.ok(events.indexOf('start5')>events.indexOf('end4'));
  assert.ok(events.indexOf('start6')>events.indexOf('end5'));
});
test('scheduler does not start pending operations after cancellation', async()=>{
  const controller=new AbortController(); let count=0;
  const results=await scheduleToolCalls(['save_file','save_file'].map(name=>({function:{name}})),async()=>{count++; controller.abort(); return {status:'success'};},controller.signal);
  assert.equal(count,1); assert.equal(results[1].status,'error');
});
test('medical retrieval keeps independent evidence and explicit gaps', async()=>{
  const result=await medicalContext({structures:['femur','femur'],conditions:['fracture'],compounds:['missing']},{
    anatomyLookup:async()=>({status:'success',details:[{name:'femur'}]}),
    searchDiseases:()=>[{name:'fracture'}],lookupCompound:async()=>{throw new Error('offline');},
  });
  assert.equal(result.evidence.length,3); assert.equal(result.status,'success');
  assert.deepEqual(result.gaps,['compound: missing']); assert.ok(result.limitations.length>=4);
});
test('clinical and procedure questions load the evidence tools',()=>{
  for(const content of ['How do hospitals intubate a patient?', 'femur fracture treatment', 'car accident injuries', 'wound care', 'sepsis']) {
    assert.ok(selectGroups({history:[{role:'user',content}]}).has('science'),content);
  }
});
test('disease search does not reject a clinical query because it contains sugar',async()=>{
  const result=await executeAssistantTool('search_diseases',{query:'blood sugar diabetes'});
  assert.equal(result.status,'success');
  assert.ok(result.diseases.some(d=>/diabetes/i.test(d.name)));
});
test('disease searches never invent chapter entities or random diagnostic codes',()=>{
  const known=new Set(Object.values(DISEASES_CORE_DATABASE).map(d=>d.icd11));
  for(const query of ['neoplasms','injury','immune','respiratory','diabetes','blood','sleep-wake']) {
    const first=searchDiseases(query); assert.deepEqual(first,searchDiseases(query));
    assert.ok(first.every(d=>known.has(d.icd11)),query);
  }
  assert.deepEqual(searchDiseases('neoplasms'),[]);
});
test('missing anatomy details do not invent nerve or blood supply',()=>{
  const unknown=anatomyService.getDetail('unrecorded test structure','nervous');
  assert.equal(unknown.innervation,null); assert.equal(unknown.bloodSupply,null);
  assert.match(unknown.clinicalNotes,/unavailable/);
});
test('expanded shapes remain finite at both parameter extremes and malformed inputs',()=>{
  for(const shape of EXPANDED_SHAPES) for(const which of ['min','max','invalid']) {
    const params=Object.fromEntries(Object.entries(shape.params).map(([k,v])=>[k,which==='invalid'?'not-a-number':v[which]]));
    const g=buildShapeGeometry(shape.id,params);
    assert.ok(g.attributes.position.count>0,shape.id);
    for(const n of g.attributes.position.array) assert.ok(Number.isFinite(n),`${shape.id}/${which}`);
    assert.ok(g.boundingSphere.radius>0,shape.id); g.dispose();
  }
});
test('custom mesh rejects invalid vertices without reindexing faces',()=>{
  assert.ok(normalizeItem({type:'custom',vertices:[[0,0,0],[NaN,0,0],[1,0,0],[0,1,0]],faces:[[0,1,2]]}).error);
});
test('assistant builds a composed outdoor pavilion scene and round-trips transforms',async()=>{
  const items=[{shape:'cube',name:'Foundation',params:{width:4,height:0.1,depth:4},at:[0,0,0],material:'concrete'},
    ...[-1.7,1.7].flatMap(x=>[-1.7,1.7].map(z=>({shape:'cylinder',name:'Column',params:{radius:0.1,height:2.5},at:[x,0.1,z],material:'wood'}))),
    {shape:'pyramid-frustum',name:'Roof',params:{radius:3,top:0.1,height:1},at:[0,2.6,0],rotate:[0,45,0],material:'metal'},
    {model:'dining-table',name:'Table',at:[0,0.1,0]},
    {model:'dining-chair',name:'Chair',at:[0,0.1,1.1],rotate:[0,180,0]}];
  const result=await create3dObject({title:'Garden pavilion',environment:'outdoor',items});
  assert.equal(result.status,'success'); assert.equal(result.spec.environment,'outdoor');
  assert.equal(result.objects.length,8); assert.deepEqual(result.warnings,[]);
  const built=await buildScene(result.spec);
  assert.equal(built.objects.length,8); assert.deepEqual(built.warnings,[]);
  assert.equal(built.objects[5].position.y,2.6);
  assert.equal(built.objects[7].rotation.y,Math.PI);
  const saved=serialize(built.objects,{title:result.spec.title,environment:result.spec.environment});
  assert.deepEqual(saved.items[5].at,[0,2.6,0]);
  assert.deepEqual(saved.items[7].rotate,[0,180,0]);
  built.root.traverse(o=>{if(o.isMesh){o.geometry.dispose(); for(const m of [].concat(o.material))m.dispose();}});
});
