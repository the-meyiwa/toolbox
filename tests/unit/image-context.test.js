import test from 'node:test';
import assert from 'node:assert/strict';
import { flowchartNodes, imageContextResult } from '../../js/lib/image-context-schema.js';
import { recognizeImage } from '../../server-image-context.js';
import { generateCode } from '../../js/lib/flowchart.js';
import { listedTool } from '../../js/registry/contextual.js';

test('structured recognition rejects ambiguity, unsafe node shapes and excessive nesting',()=>{
  assert.deepEqual(imageContextResult({kind:'flowchart',confidence:.6,nodes:[]}),{kind:'other'});
  assert.throws(()=>flowchartNodes([{kind:'execute',text:'do anything'}]),/node/);
  assert.throws(()=>flowchartNodes([{kind:'assign',name:{unexpected:true}}]),/label/);
  assert.throws(()=>flowchartNodes(Array.from({length:201},()=>({kind:'comment',text:'x'}))),/node/);
  let tree=[{kind:'output',expr:'"hello"'}];for(let i=0;i<14;i++)tree=[{kind:'while',cond:'true',body:tree}];
  assert.throws(()=>flowchartNodes(tree),/structure/);
});
test('recognized branches become code using the existing generator',()=>{
  const result=imageContextResult({kind:'flowchart',confidence:.95,nodes:[{kind:'input',name:'age'},{kind:'if',cond:'age >= 18',then:[{kind:'output',expr:'"Adult"'}],else:[{kind:'output',expr:'"Minor"'}]}]});
  const code=generateCode(result.nodes,'python');assert.match(code,/if age >= 18:/);assert.match(code,/print\("Adult"\)/);assert.match(code,/else:/);
});
test('image recognition pins the zero-cost route and never accepts a caller model or fetch URL',async()=>{
  const previous=process.env.OPENROUTER_API_KEY;process.env.OPENROUTER_API_KEY='test-only';
  try {
    const seen=[];const result=await recognizeImage('data:image/png;base64,AA==',{fetchImpl:async(url,init)=>{
      const body=JSON.parse(init.body);seen.push(body);assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');
      return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify({kind:'flowchart',confidence:1,nodes:[{kind:'output',expr:'"Done"'}]})}}]}));
    }});
    assert.equal(seen[0].model,'openrouter/free');assert.equal(result.kind,'flowchart');
    await assert.rejects(recognizeImage('https://internal.invalid/picture'),/PNG/);
    await assert.rejects(recognizeImage('data:image/png;base64,AA==',{fetchImpl:async()=>new Response('',{status:429})}),/unavailable/);
    await assert.rejects(recognizeImage('data:image/png;base64,AA==',{fetchImpl:async()=>new Response(JSON.stringify({choices:[{finish_reason:'length',message:{content:'{}'}}]}))}),/completely/);
  } finally {if(previous===undefined)delete process.env.OPENROUTER_API_KEY;else process.env.OPENROUTER_API_KEY=previous;}
});
test('converters leave browsing without disabling contextual access',()=>{
  assert.equal(listedTool({id:'data-converter',hidden:false}),false);
  assert.equal(listedTool({id:'flowchart',hidden:false}),false);
  assert.equal(listedTool({id:'notes',hidden:false}),true);
  assert.equal(listedTool({id:'notes',hidden:true}),false);
});
