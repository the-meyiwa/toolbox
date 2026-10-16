import test from 'node:test';
import assert from 'node:assert/strict';
import { BIOLOGY_MAP, normalizeKnowledgeMap, restoreTeachingState, updateTeachingState, teachingGuidance, isAcknowledgment } from '../../js/lib/study/teaching-state.js';
import { parseLessonReply } from '../../js/lib/study/lesson-chat.js';
import { normalizeVisual } from '../../js/lib/study/visual-spec.js';
import { lensResult, diffusionStep } from '../../js/lib/study/visual-simulations.js';

test('a meaningful learner question ends the rendered turn, including malformed question-in-text replies',()=>{
 const r=parseLessonReply(JSON.stringify({blocks:[{type:'text',text:'Think about a meal you enjoy.'},{type:'question',text:'Which meal?',kind:'experience'},{type:'text',text:'Your favourite meal is rice. Here is the answer.'}]}));
 assert.equal(r.blocks.length,2);assert.doesNotMatch(r.text,/rice/);
 const malformed=parseLessonReply(JSON.stringify({blocks:[{type:'text',text:'What do you notice? Here is what you notice.'},{type:'anatomy',subject:'taste-bud',description:'A diagram'}]}));
 const code=parseLessonReply(JSON.stringify({blocks:[{type:'text',text:'The expression `x ? y : z` selects a value.'}]}));assert.equal(code.blocks[0].type,'text');
 assert.equal(malformed.blocks.at(-1).type,'question');assert.doesNotMatch(malformed.text,/Here is/);
});
test('knowledge maps validate references and cycles, retain foundations and allow a new entry route',()=>{
 assert.equal(normalizeKnowledgeMap({concepts:[{id:'a',title:'A',prerequisites:['b']},{id:'b',title:'B',prerequisites:['a']}]}),null);
 assert.equal(normalizeKnowledgeMap({concepts:[{id:'a',title:'A',prerequisites:['missing']}]}),null);
 const state=restoreTeachingState([],'I want to learn biology');assert.equal(state.map.id,'biology-v1');
 const next=updateTeachingState(state,{focus:'vision'},{id:'m',body:{text:'Actually I watch films; can we start with eyes?'}},[{type:'question',kind:'experience',text:'What do you notice?'}]);
 assert.equal(next.focus,'vision');assert.equal(next.coverage.cells,undefined);assert.ok(BIOLOGY_MAP.concepts.find(c=>c.id==='signals').prerequisites.includes('cells'));
 assert.match(teachingGuidance({...next,map:BIOLOGY_MAP},{body:{text:'Tell me'}}),/foundationGaps.*signals/);
});
test('interests and agreement cannot become inferred understanding even if the model claims they do',()=>{
 let state={...restoreTeachingState([],'biology'),focus:'taste',pending:{kind:'experience',concept:'taste'}};
 const proposal={focus:'taste',observation:{concept:'taste',kind:'reasoned',quote:'I love eating pasta'}};
 let next=updateTeachingState(state,proposal,{id:'a',body:{text:'I love eating pasta'}},[]);assert.equal(next.coverage.taste.understanding,undefined);
 state={...state,pending:{kind:'understanding',concept:'taste'}};
 for(const text of ['Yes','Okay, I understand','yeah, that makes sense!','I think I understand that stuff now']){assert.equal(isAcknowledgment(text),true);next=updateTeachingState(state,{...proposal,observation:{...proposal.observation,quote:text}},{id:'b',body:{text}},[]);assert.equal(next.coverage.taste.understanding,undefined);}
});
test('only literal substantive answers support provisional understanding, with assistance faded after transfer',()=>{
 let state={...restoreTeachingState([],'biology'),focus:'vision',pending:{kind:'understanding',concept:'vision'}};
 const text='The lens bends light and the retina converts light to neural signals.';
 let next=updateTeachingState(state,{focus:'vision',observation:{concept:'vision',kind:'reasoned',quote:'The lens bends light'}},{id:'a',body:{text}},[{type:'question',kind:'application',concept:'vision',text:'Apply that to blur.'}]);
 assert.equal(next.assistance,'supported');assert.equal(next.coverage.vision.provisional,true);
 state={...next,map:BIOLOGY_MAP};
 next=updateTeachingState(state,{focus:'vision',observation:{concept:'vision',kind:'reasoned',quote:'If the image forms behind the retina'}},{id:'b',body:{text:'If the image forms behind the retina, points are blurred at the retina.'}},[]);
 assert.equal(next.assistance,'independent');assert.equal(next.coverage.vision.mastered,undefined);
 const invalid=updateTeachingState(state,{focus:'vision',observation:{concept:'vision',kind:'reasoned',quote:'Invented learner answer'}},{id:'c',body:{text:'Not what I said'}},[]);assert.equal(invalid.assistance,'supported');
});
test('maps and provisional state survive a stored turn without depending on a forced course order',()=>{
 const snapshot={map:{id:'biology-v1'},focus:'vision',coverage:{vision:{visited:true}},assistance:'supported',pending:{kind:'application',concept:'vision',text:'Try it'}};
 const restored=restoreTeachingState([{kind:'assistant',body:{teachingState:JSON.parse(JSON.stringify(snapshot))}}],'biology');
 assert.equal(restored.map,BIOLOGY_MAP);assert.equal(restored.focus,'vision');assert.equal(restored.pending.kind,'application');
});
test('visual schemas accept only supported models and bounded finite data without executable formulas',()=>{
 assert.equal(normalizeVisual({type:'simulation',model:'eval',description:'Bad'}),null);
 assert.equal(normalizeVisual({type:'model3d',model:'eye-from-guess',description:'Bad'}),null);
 assert.equal(normalizeVisual({type:'anatomy',subject:'eye-section',description:'Inspect'}).subject,'eye-section');
 const chart=normalizeVisual({type:'chart',description:'Data',series:[{points:[[0,1],[1,Infinity],['2',3],[2,4]]}]});assert.deepEqual(chart.series[0].pts,[[0,1],[2,4]]);
 assert.equal(normalizeVisual({type:'chart',description:'Bad data',series:[null,{points:'invalid'}]}),null);
});
test('thin-lens simulation obeys its stated equation and random particles remain in their container',()=>{
 assert.equal(lensResult(100,20).imageDistance,25);assert.equal(lensResult(100,20).position,'on the screen');
 assert.equal(lensResult(100,25).position,'behind the screen');assert.throws(()=>lensResult(20,25));
 const particles=diffusionStep([{x:.99,y:.01}],.3,()=>1);assert.ok(particles[0].x<=.98&&particles[0].y<=.96);
});

test('teaching guidance never reintroduces a historical question excerpt through its state metadata',()=>{
 const state={...restoreTeachingState([],'biology'),pending:{kind:'understanding',concept:'vision',text:'PRIVATE_SOURCE_EXCERPT'}};
 assert.doesNotMatch(teachingGuidance(state,{body:{text:'Please clarify'}}),/PRIVATE_SOURCE_EXCERPT/);
});
