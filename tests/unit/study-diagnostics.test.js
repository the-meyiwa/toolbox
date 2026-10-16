import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prepareTeachingTurn, finishTeachingTurn, adaptiveGuidance } from '../../js/lib/study/adaptive-policy.js';
import { restoreTeachingState, updateTeachingState, interpretLearnerObservation } from '../../js/lib/study/teaching-state.js';
import { parseLessonReply } from '../../js/lib/study/lesson-chat.js';
import { contentText } from '../../js/lib/study/content.js';
import { findCourse, attachCurriculum } from '../../js/lib/study/curriculum-context.js';

const map={subject:'Database design',concepts:[{id:'entities',title:'Distinct things to record',prerequisites:[]},{id:'identity',title:'Identity and mutable descriptions',prerequisites:['entities']},{id:'relationships',title:'Relationships between records',prerequisites:['identity']}]};
const scene='A library corrects a book title in its catalogue. Existing borrowing records must still refer to that same book.';
const probe={type:'question',kind:'understanding',concept:'identity',text:'How would you connect the borrowing records to the book so the title can change safely?',diagnostic:{target:'identity',task:'solve',reveals:'Distinguishes stable identity from editable descriptions.',accessible:'Only the book, title change and borrowing records supplied in the situation.',alternatives:['Copy the title into each loan: investigate duplication and updates.','Give the book a stable reference: investigate relationships and integrity.']}};
const text=t=>({type:'text',text:t});
const user=(value,id)=>({id,kind:'user',session_id:'s',body:{text:value}});
function conversation(context={selected:[],learner:[],topic:{title:'Database design',terms:['database','design','identity']}}){
 const events=[];let count=0;
 return {events,state:()=>restoreTeachingState(events,'Database design'),reply(input,blocks,teaching={}){
  const message=user(input,'u'+(++count)),state=restoreTeachingState(events,'Database design');
  const turn=prepareTeachingTurn({state,message,events,context});
  const proposed=parseLessonReply(JSON.stringify({blocks,teaching}));
  const lesson=finishTeachingTurn(proposed,turn),id='a'+count;
  const next=updateTeachingState(state,lesson.teaching,message,lesson.blocks,{checkpoint:id,explanation:turn.priorExplanation,experienceRef:lesson.experienceRef});
  next.dialogue={...next.dialogue,anchor:turn.anchor,move:turn.move};
  events.push(message,{id,kind:'assistant',session_id:'s',body:{text:lesson.text,lessonBlocks:lesson.blocks,teachingState:next}});
  return {turn,lesson,state:next};
 },begin(){return this.reply('Course basics',[{type:'orientation',text:scene},probe],{knowledgeMap:map,focus:'identity'});}};
}
const answers={
 unsure:"I don't know how to arrange the records.",
 partial:"I'm not sure, but I would keep the borrowing records together because then I could find them later.",
 wrong:'I would copy the title into every borrowing record because the title itself should be the connection.',
 advanced:'I would give each book an immutable identifier and reference it from loans; a title edit changes one record, while an integrity constraint prevents orphaned loans.',
};
const feedback={
 unsure:'Start with one book record and one borrowing record. They need a link that still points to the same book after its title changes.',
 partial:'Keeping borrowing records together helps you find them. It does not yet say which book each loan belongs to when a title changes. A stable book identifier provides that link.',
 wrong:'A copied title can fall out of sync when only some borrowing records are updated. Keep the editable title with the book and connect each loan using a stable identifier.',
 advanced:'Your stable reference separates identity from the editable title and preserves the relationship. The next issue is how concurrent edits interact with the integrity constraint.',
};
function answer(c,key){
 const kind={partial:'partial',wrong:'misconception',advanced:'reasoned',unsure:'reasoned'}[key];
 return c.reply(answers[key],[text(feedback[key])],{focus:'identity',introduced:true,observation:{concept:'identity',kind,quote:answers[key]}});
}

test('relevant project experience creates a reasoning opportunity without asserting implementation details or competence',()=>{
 const context={selected:[{source:'mind',id:'project',title:'Library database project',text:'I built an application for borrowing books.',evidence:'recorded statement'}],topic:{title:'Database design',terms:['database','books']}};
 const c=conversation(context),r=c.reply('Course basics',[{type:'orientation',text:scene},probe],{focus:'identity',knowledgeMap:map,experienceRef:{source:'mind',id:'project'}});
 assert.equal(r.turn.move,'bridge-prior-experience');assert.equal(r.turn.baseline.demonstrated.length,0);
 assert.equal(r.state.pending.diagnostic.task,'solve');assert.equal(r.state.coverage.identity.understanding,undefined);
 assert.deepEqual(r.state.dialogue.experiences,[{source:'mind',id:'project'}]);
 assert.doesNotMatch(r.lesson.text,/what.*know|unfamiliar|SQL|Postgres|Supabase/i);
 assert.match(adaptiveGuidance(r.turn),/do not fabricate the project/);
});
test('beginner unable to answer receives an accessible explanation, not a diagnosed misconception or another interrogation',()=>{
 const c=conversation();c.begin();const r=answer(c,'unsure');
 assert.equal(r.turn.move,'repair-understanding');assert.equal(r.turn.noQuestions,true);assert.equal(r.state.coverage.identity.needsHelp,true);
 assert.equal(r.state.coverage.identity.understanding,undefined);assert.equal(r.state.coverage.identity.misconception,undefined);
 assert.match(r.lesson.text,/one book record/);assert.equal(r.state.pending,null);
});
test('a hesitant partial explanation is retained as partial evidence and the response addresses the missing link',()=>{
 const c=conversation();c.begin();const r=answer(c,'partial');
 assert.equal(r.lesson.responseMove,'clarify-reasoning');assert.equal(r.state.coverage.identity.understanding,'partial');assert.equal(r.state.assistance,'guided');
 assert.match(r.lesson.text,/does not yet say which book/);assert.equal(c.state().coverage.identity.understanding,'partial');
});
test('a confident incorrect reason produces targeted correction and a provisional misconception',()=>{
 const c=conversation();c.begin();const r=answer(c,'wrong');
 assert.equal(r.lesson.responseMove,'correct-misconception');assert.equal(r.state.coverage.identity.misconception,true);
 assert.match(r.lesson.text,/fall out of sync/);assert.equal(r.state.assistance,'guided');assert.equal(c.state().coverage.identity.misconception,true);
});
test('advanced reasoning immediately permits depth without awarding durable independent mastery from one answer',()=>{
 const c=conversation();c.begin();const r=answer(c,'advanced');
 assert.equal(r.lesson.responseMove,'deepen-understanding');assert.equal(r.state.coverage.identity.understanding,'reasoned');assert.equal(r.state.assistance,'supported');
 assert.match(r.lesson.text,/concurrent edits/);assert.doesNotMatch(r.lesson.text,/what do you know|what feels unfamiliar/i);
 const next=c.reply('Course basics',[text('We can examine concurrent updates to those related records.')],{focus:'identity',introduced:true});
 assert.equal(next.turn.move,'bridge-known-understanding');assert.equal(next.lesson.blocks.length,1);assert.equal(next.state.pending,null);
});
test('contrasting answers to the identical probe cause different feedback, learner states and subsequent teaching moves',()=>{
 const outcomes=Object.fromEntries(Object.keys(answers).map(key=>{
  const c=conversation();const start=c.begin();assert.equal(start.lesson.blocks.at(-1).text,probe.text);
  const result=answer(c,key);
  const next=prepareTeachingTurn({state:c.state(),message:user('Course basics','next'),events:c.events});
  return [key,{feedback:result.lesson.text,understanding:result.state.coverage.identity.understanding,response:result.lesson.responseMove,next:next.move}];
 }));
 assert.equal(new Set(Object.values(outcomes).map(v=>v.feedback)).size,4);
 assert.equal(outcomes.unsure.understanding,undefined);assert.equal(outcomes.partial.response,'clarify-reasoning');assert.equal(outcomes.wrong.response,'correct-misconception');
 assert.equal(outcomes.advanced.next,'bridge-known-understanding');assert.equal(outcomes.unsure.next,'establish-starting-point');
});
test('explicit direct explanations and structured overviews bypass diagnostic exercises and do not grade the request',()=>{
 for(const request of ['Just explain identifiers directly','I want a direct explanation','Give me a structured overview of database design']){
  const c=conversation();const r=c.reply(request,[text('Here is the requested explanation: identity stays stable while descriptions can change.'),probe],{knowledgeMap:map,focus:'identity',introduced:true,observation:{concept:'identity',kind:'reasoned',quote:request}});
  assert.equal(r.turn.move,'explain-on-request');assert.equal(r.state.pending,null);assert.equal(r.state.coverage.identity.understanding,undefined);
  assert.match(r.lesson.text,/requested explanation/);
 }
});
test('frustration stops questions even when the provider proposes one, without classifying the complaint as knowledge',()=>{
 const c=conversation();c.begin();
 const r=c.reply('Enough questions, just explain how the records should connect.',[text('The loan can store a stable book identifier. Editing the book title leaves that reference unchanged.'),probe],{focus:'identity',observation:{concept:'identity',kind:'reasoned',quote:'just explain how the records should connect'}});
 assert.equal(r.turn.noQuestions,true);assert.equal(r.state.pending,null);assert.equal(r.state.coverage.identity.understanding,undefined);
 assert.doesNotMatch(r.lesson.text,/\?/);
});
test('unrelated experience is not chosen as a personal bridge or accepted as a used experience reference',()=>{
 const context={selected:[{source:'mind',id:'unrelated',title:'Garden project',text:'I built a raised bed and grow vegetables.',evidence:'recorded statement'}],topic:{title:'Database design',terms:['database','records','relationships']}};
 const c=conversation(context),r=c.reply('Course basics',[{type:'orientation',text:scene},probe],{focus:'identity',knowledgeMap:map,experienceRef:{source:'mind',id:'unrelated'}});
 assert.equal(r.turn.move,'establish-starting-point');assert.deepEqual(r.turn.baseline.claims,[]);assert.equal(r.lesson.experienceRef,null);
 assert.doesNotMatch(adaptiveGuidance(r.turn),/raised bed|vegetables|Garden project/);
});
test('used project references survive restoration and encourage a fresh example rather than repeated name-dropping',()=>{
 const context={selected:[{source:'mind',id:'p',title:'Database project',text:'I built a database application.',evidence:'recorded statement'}],topic:{title:'Database',terms:['database']}};
 const c=conversation(context);c.reply('Course basics',[{type:'orientation',text:scene},probe],{knowledgeMap:map,focus:'identity',experienceRef:{source:'mind',id:'p'}});
 const state=c.state();assert.equal(state.dialogue.experiences[0].id,'p');
 const next=prepareTeachingTurn({state,message:user('Course basics','new'),events:c.events,context});
 assert.equal(next.baseline.claims[0].recentlyUsed,true);assert.equal(next.move,'establish-starting-point');
});
test('the quoted live regression cannot become a diagnostic prompt and unusable output fails locally',()=>{
 const c=conversation();
 const r=c.reply('Course basics',[{type:'orientation',text:'We can start with how records relate to one another.'},{type:'question',kind:'experience',text:'Which part of your experience would you like to build on, and what feels unfamiliar here?'}]);
 assert.equal(r.lesson.blocks.some(b=>b.type==='question'),false);assert.doesNotMatch(r.lesson.text,/unfamiliar/);assert.equal(r.state.pending,null);
 for(const question of ['What do you already know about databases?','How well do you understand records?','What feels unfamiliar?']){
  const turn=prepareTeachingTurn({state:restoreTeachingState([]),message:user('Course basics','u')});
  assert.throws(()=>finishTeachingTurn(parseLessonReply(JSON.stringify({blocks:[{type:'question',kind:'prediction',text:question}]})),turn),/usable explanation or concrete question/);
 }
});
test('question intent is bounded and internal, with no predicted answer in chat text or pending state',()=>{
 const c=conversation(),r=c.begin();
 assert.match(r.lesson.blocks.at(-1).diagnostic.reveals,/stable identity/);
 assert.doesNotMatch(r.lesson.blocks.map(contentText).join('\n'),/investigate duplication|integrity|Distinguishes stable/);
 assert.deepEqual(r.state.pending.diagnostic,{target:'identity',task:'solve'});
 assert.doesNotMatch(JSON.stringify(r.state),/Copy the title|investigate duplication/);
 const malformed={...probe,diagnostic:{...probe.diagnostic,alternatives:['same','same']}};
 assert.equal(parseLessonReply(JSON.stringify({blocks:[malformed]})).blocks[0].diagnostic,undefined);
});
test('grounded same-turn feedback can replace a question-only reply, while forged feedback cannot invent understanding',()=>{
 const c=conversation();c.begin();
 const result=c.reply(answers.wrong,[probe],{focus:'identity',observation:{concept:'identity',kind:'misconception',quote:answers.wrong,explanation:feedback.wrong}});
 assert.equal(result.lesson.blocks[0].text,feedback.wrong);assert.equal(result.state.coverage.identity.misconception,true);
 const state=c.state(),current=user('I prefer to watch the explanation','bad');
 assert.equal(interpretLearnerObservation(state,{concept:'identity',kind:'reasoned',quote:'I invented this correct reasoning'},current),null);
});
test('diagnostic exploration works across subjects without installing a domain opening script',()=>{
 const cases=[
  ['Biology','movement','When you slowly reach for a cup, your hand adjusts as it gets closer.','What information could help you make those small adjustments?','explain'],
  ['Mathematics','patterns','A row of squares uses four sticks for one square and seven for two joined squares.','How many would three joined squares need, and why?','predict'],
  ['Programming','state','You type a word, delete it, and use Undo to bring it back.','What information must the editor retain to restore the word?','investigate'],
  ['History','causation','A petition was followed by a change in factory hours. This sequence alone does not establish a cause.','What other evidence would help distinguish influence from coincidence?','compare'],
 ];
 for(const [subject,concept,situation,prompt,task] of cases){
  const state=restoreTeachingState([]),message=user('Course basics','u');
  const turn=prepareTeachingTurn({state,message,context:{selected:[],topic:{title:subject,terms:[subject.toLowerCase()]}}});
  const proposed=parseLessonReply(JSON.stringify({blocks:[{type:'orientation',text:situation},{...probe,text:prompt,concept,diagnostic:{...probe.diagnostic,target:concept,task}}],teaching:{knowledgeMap:{subject,concepts:[{id:concept,title:concept,prerequisites:[]}]},focus:concept}}));
  const result=finishTeachingTurn(proposed,turn);assert.equal(result.blocks.at(-1).text,prompt);assert.equal(result.blocks[0].text,situation);
 }
});
test('the selected database course still uses its documented outcomes and no invented official prerequisites',()=>{
 const bundle=JSON.parse(readFileSync(new URL('../../study-content/software-engineering/curriculum.json',import.meta.url)));
 const course=findCourse([{id:'v',metadata:bundle,courses:bundle.courses}],{text:'BU-CSC 333'});assert.ok(course);
 const state=attachCurriculum(restoreTeachingState([]),course);
 const turn=prepareTeachingTurn({state,message:user('Course basics','u')});
 assert.equal(turn.move,'establish-starting-point');assert.equal(state.curriculum.outcomeIds.length,course.outcomes.length);
 assert.equal(course.prerequisites,null);
});


test('partial evidence must cite the substantive attempt rather than only the uncertainty in the same message',()=>{
 const c=conversation();c.begin();const state=c.state();
 const message=user("I don't know how to arrange the records, but I would put them together because it helps me find them.",'uncertain');
 assert.equal(interpretLearnerObservation(state,{concept:'identity',kind:'partial',quote:"I don't know how to arrange the records"},message),null);
 assert.equal(interpretLearnerObservation(state,{concept:'identity',kind:'partial',quote:'I would put them together because it helps me find them'},message).kind,'partial');
 const control=user('Continue with the saved lesson please','control');
 assert.equal(interpretLearnerObservation(state,{concept:'identity',kind:'reasoned',quote:control.body.text},control),null);
});


test('removing an abstract follow-up cannot leak it back through the original text fallback',()=>{
 const c=conversation();c.begin();
 assert.throws(()=>c.reply(answers.advanced,[{type:'question',kind:'experience',text:'What do you already know about records?'}]),/usable explanation or concrete question/);
 const standalone=parseLessonReply('An explanatory paragraph can stand on its own.');
 const turn=prepareTeachingTurn({state:restoreTeachingState([]),message:user('Explain the idea','u')});
 assert.equal(finishTeachingTurn(standalone,turn).text,standalone.text,'ordinary prose fallback remains supported');
});
