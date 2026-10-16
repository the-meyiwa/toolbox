import test from 'node:test';
import assert from 'node:assert/strict';
import { dialogueTurn, enforceDialogue } from '../../js/lib/study/dialogue.js';
import { restoreTeachingState, updateTeachingState } from '../../js/lib/study/teaching-state.js';
const msg=text=>({id:'current',session_id:'s',kind:'user',body:{text}});
const state=(pending=null)=>({...restoreTeachingState([]),pending});
const generated={text:'A formal definition.',blocks:[{type:'text',text:'A formal definition.'},{type:'anatomy',subject:'animal-cell',description:'Premature diagram'},{type:'question',kind:'understanding',text:'Are you familiar with cellular respiration?'}],teaching:{introduced:true,observation:{kind:'reasoned',quote:'I want to learn'}}};

test('entry constraints work across subjects even when a provider ignores the teaching instructions',()=>{
 for(const subject of ['biology','algebra','car maintenance','economics','poetry','programming']){
  const turn=dialogueTurn(state(),msg(`I want to learn ${subject}`));assert.equal(turn.move,'discover-experience');
  const lesson=enforceDialogue(generated,turn);assert.equal(lesson.blocks.length,1);assert.equal(lesson.blocks[0].kind,'direction');assert.doesNotMatch(lesson.text,/definition|cellular respiration|diagram/);assert.equal(lesson.teaching.introduced,false);assert.equal(lesson.teaching.observation,undefined);
 }
});
test('a concrete learner experience permits an explanation or reasoning question without a fixed sequence',()=>{
 const turn=dialogueTurn(state({kind:'experience'}),msg('I eat rice most evenings.'));
 assert.equal(turn.move,'reason-from-experience');assert.equal(turn.anchor,'current');
 const relevant={text:'The aroma can reach your nose before the food reaches your mouth.',blocks:[{type:'text',text:'The aroma can reach your nose before the food reaches your mouth.'},{type:'question',kind:'prediction',text:'What do you think changes when your nose is blocked?'}]};
 assert.equal(enforceDialogue(relevant,turn).text.includes('aroma'),true);
});
test('a specific goal begins teaching immediately, including movement without named technical knowledge',()=>{
 for(const goal of ['I want to know how my movement works','I want to understand how a car starts','I want to learn why prices rise','I want to learn how programs remember things']){
  const turn=dialogueTurn(state({kind:'experience'}),msg(goal));assert.equal(turn.move,'explain-on-request');assert.equal(turn.anchor,'current');assert.deepEqual(enforceDialogue(generated,turn).blocks,generated.blocks);
 }
});
test('unnamed causal knowledge is recognized without a vocabulary test or a mandatory entry sequence',()=>{
 const learner=msg('When I cover one eye the view shifts, maybe because each eye sees from a different place.');
 const turn=dialogueTurn(state({kind:'experience'}),learner);assert.equal(turn.move,'respond-to-reasoning');assert.equal(turn.demonstrated,true);
 const previous={...restoreTeachingState([],'biology'),pending:{kind:'experience',concept:'vision'}};
 const next=updateTeachingState(previous,{focus:'vision',observation:{concept:'vision',kind:'reasoned',quote:'each eye sees from a different place'}},learner,[]);
 assert.equal(next.coverage.vision.understanding,'reasoned');assert.equal(next.coverage.vision.provisional,true);assert.notEqual(next.assistance,'independent');
});
test('explicit explanations and advanced questions bypass the entry constraint',()=>{
 for(const text of ['Explain why the sky is blue','How does integration by parts work?','Derive the thin-lens equation'])assert.equal(dialogueTurn(state(),msg(text)).move,'explain-on-request');
});
test('agreement cannot advance the lesson; uncertainty restores support',()=>{
 const previous={...state({kind:'understanding'}),dialogue:{anchor:'experience'}};
 const events=[{id:'experience',session_id:'s',kind:'user'}];
 const turn=dialogueTurn(previous,msg('Okay, I understand'),events);assert.equal(turn.move,'acknowledge');assert.equal(turn.demonstrated,false);assert.equal(enforceDialogue(generated,turn).teaching.observation,undefined);
 assert.equal(dialogueTurn(previous,msg("I'm confused"),events).move,'restore-support');
});
test('redirects abandon the earlier route; anchors cannot refer to revoked or earlier-session content',()=>{
 const previous={...state(),dialogue:{anchor:'private'}};
 assert.equal(dialogueTurn(previous,msg('I want to learn poetry instead'),[{id:'private',kind:'user',session_id:'old'}]).anchor,null);
 assert.equal(dialogueTurn(previous,msg('My car sometimes stalls at traffic lights'),[]).anchor,'current');
});
test('valid subject-specific direction questions retain their voice and choices',()=>{
 const question={type:'question',kind:'direction',text:'What would you like to understand about numbers, patterns, or relationships?',choices:['Everyday calculations','Patterns and relationships']};
 const result=enforceDialogue({...generated,blocks:[...generated.blocks,question]},dialogueTurn(state(),msg('Algebra')));assert.deepEqual(result.blocks,[question]);
});

test('broad discovery preserves a brief scope orientation while withholding a model-selected narrow lesson',()=>{
 const turn=dialogueTurn(state(),msg('I want to learn biology'));
 const question={type:'question',kind:'direction',text:'What interests you about your body, plants, animals, or other living things?'};
 const orientation={type:'text',purpose:'orientation',text:'Biology explores living things and how they live.'};
 const lesson=enforceDialogue({blocks:[orientation,...generated.blocks,question],teaching:{focus:'taste',introduced:true}},turn);
 assert.deepEqual(lesson.blocks,[orientation,question]);assert.equal(lesson.teaching.focus,undefined);assert.equal(lesson.teaching.introduced,false);
});

test('learner reasoning is not mistaken for a request merely because it contains the word works',()=>{
 const learner=msg('I think the arm works because signals travel from the brain through nerves.');
 assert.equal(dialogueTurn(state({kind:'understanding'}),learner).move,'respond-to-reasoning');
 assert.equal(dialogueTurn(state({kind:'experience'}),msg('I want to understand my movement')).move,'reason-from-experience');
});

test('a model-selected narrow experience is not accepted as broad topic discovery',()=>{
 const lesson=enforceDialogue({blocks:[{type:'question',kind:'experience',text:'What is your favourite food?'}]},dialogueTurn(state(),msg('Biology')));
 assert.equal(lesson.blocks[0].kind,'direction');assert.doesNotMatch(lesson.text,/food/);
});

test('agreement does not force another question or suppress a useful next explanation',()=>{
 const turn=dialogueTurn(state({kind:'clarification'}),msg('Okay'));
 const explanation={type:'text',text:'As you reach, your senses also report where your hand is.'};
 const result=enforceDialogue({blocks:[explanation],teaching:{introduced:true}},turn);
 assert.deepEqual(result.blocks,[explanation]);assert.equal(result.teaching.observation,undefined);
});
