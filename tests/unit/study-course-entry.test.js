import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {findCourse,attachCurriculum,curriculumGuidance} from '../../js/lib/study/curriculum-context.js';
import {prepareTeachingTurn,finishTeachingTurn,adaptiveGuidance} from '../../js/lib/study/adaptive-policy.js';
import {restoreTeachingState,updateTeachingState} from '../../js/lib/study/teaching-state.js';
import {parseLessonReply,conversationEvents} from '../../js/lib/study/lesson-chat.js';
const data=JSON.parse(readFileSync(new URL('../../study-content/software-engineering/curriculum.json',import.meta.url)));
const catalog=[{id:'version',courses:data.courses,metadata:data}];
const course=id=>findCourse(catalog,{ref:{version:'version',course:id}});
const text=text=>({type:'text',text});
const q=(text,kind='prediction')=>({type:'question',kind,concept:'mechanism',text});
const mobile=course('bu-sen313'),database=course('bu-csc333'),ml=course('bu-cos325');
function conversation(selectedCourse,context={}){
 const events=[];let n=0;
 const state=()=>attachCurriculum(restoreTeachingState(events,selectedCourse.title),selectedCourse);
 return {events,state,turn(input,blocks,teaching={},selection=false){
  const message={id:`u${++n}`,kind:'user',session_id:'s',body:{text:input,...(selection?{courseSelection:selectedCourse.ref}:{})}};
  const previous=state(),turn=prepareTeachingTurn({state:previous,message,events,course:selectedCourse,context});
  const reply=finishTeachingTurn(parseLessonReply(JSON.stringify({blocks,teaching})),turn);
  const next=updateTeachingState(previous,reply.teaching,message,reply.blocks,{checkpoint:`a${n}`,explanation:turn.priorExplanation,experienceRef:reply.experienceRef});
  next.dialogue={...next.dialogue,anchor:turn.anchor,move:turn.move};
  events.push(message,{id:`a${n}`,session_id:'s',kind:'assistant',body:{text:reply.text,lessonBlocks:reply.blocks,teachingState:next}});
  return {turn,reply,state:next};
 },start(blocks,teaching={}){return this.turn(`Study ${selectedCourse.code}: ${selectedCourse.title}`,blocks,{knowledgeMap:{subject:selectedCourse.title,concepts:[{id:'mechanism',title:'Underlying mechanism',prerequisites:[]},{id:'application',title:'Applications',prerequisites:['mechanism']}]},focus:'mechanism',...teaching},true);}};
}

for(const selected of [mobile,database,ml])test(`${selected.code}: selected course starts a substantive interaction without discovery or mandatory question`,()=>{
 const c=conversation(selected);
 const blocks=[text('Compare a saved result with the process that produced it.'),{type:'table',columns:['Observation','Possible explanation'],rows:[['Same result twice','The process may have remembered an earlier result.']]}];
 const r=c.start(blocks,{introduced:true,addressedOutcomes:[...selected.outcomes.slice(0,1).map(o=>o.id),'invented']});
 assert.equal(r.turn.entry,true);assert.equal(r.turn.move,'establish-starting-point');assert.equal(r.turn.anchor,'u1');
 assert.deepEqual(r.reply.blocks.map(b=>b.type),['text','table']);assert.equal(r.state.pending,null);
 assert.equal(r.state.coverage.mechanism.introduced,true);assert.equal(r.state.coverage.mechanism.understanding,undefined);
 assert.deepEqual(Object.keys(r.state.curriculum.coverage),[...selected.outcomes.slice(0,1).map(o=>o.id)]);
 const next=c.turn('Continue',[text('Now compare a fresh result with the saved one.')],{focus:'application',introduced:true});
 assert.equal(next.turn.move,'resume-thread');assert.equal(next.state.focus,'application');
 const answer=c.turn('The new result differs when the inputs change.',[text('Changing the inputs gives us a way to investigate the process.')]);
 assert.notEqual(answer.turn.move,'discover-experience');assert.equal(answer.state.coverage.mechanism.understanding,undefined);
});

test('beginner, reported web developer, and evidenced developer have distinct entry decisions without promoting claims',()=>{
 const project={source:'study history',id:'project',text:'I build React web applications.',evidence:'previous learner statement'};
 const contexts=[{}, {selected:[project],topic:{terms:['react']}}, {selected:[{...project,demonstratedConcept:'state transitions'}],topic:{terms:['react']}}];
 const replies=contexts.map(context=>conversation(mobile,context).start([text('A screen may retain a result even after the connection is lost.')]));
 assert.deepEqual(replies.map(r=>r.turn.move),['establish-starting-point','bridge-prior-experience','bridge-known-understanding']);
 assert.equal(replies[1].turn.baseline.demonstrated.length,0);
 for(const r of replies)assert.equal(r.state.coverage.mechanism.understanding,undefined);
 const unrelated=conversation(mobile,{selected:[{...project,text:'I built garden beds.'}],topic:{terms:['react','mobile']}}).start([text('A screen can display an earlier result while offline.')]);
 assert.equal(unrelated.turn.move,'establish-starting-point');assert.deepEqual(unrelated.turn.baseline.claims,[]);
});

test('database project context provides a bridge but a wrong answer controls the next teaching decision',()=>{
 const c=conversation(database,{selected:[{source:'mind',id:'p',text:'I built a database app.'}],topic:{terms:['database']}});
 assert.equal(c.start([text('A library corrects a book title while loans must keep pointing to the same book.'),q('How would you keep those connections intact?')]).turn.move,'bridge-prior-experience');
 const wrong='I would copy the title into every loan because descriptions are stable identifiers.';
 let r=c.turn(wrong,[text('Titles can change. A stable reference lets each loan point to the book without copying its title.'),q('How would two books with identical titles affect that arrangement?','transfer')],{focus:'mechanism',introduced:true,observation:{concept:'mechanism',kind:'misconception',quote:wrong}});
 assert.equal(r.reply.responseMove,'correct-misconception');assert.equal(r.state.coverage.mechanism.misconception,true);
 r=c.turn('The two books would need separate identifiers because a shared title cannot distinguish them.',[text('That separates identity from description. Next we can examine references to deleted records.')],{observation:{concept:'mechanism',kind:'reasoned',quote:'separate identifiers because a shared title cannot distinguish them'}});
 assert.equal(r.turn.move,'repair-understanding');assert.equal(r.state.coverage.mechanism.understanding,'reasoned');
 assert.equal(r.state.coverage.mechanism.misconception,false);assert.notEqual(r.state.assistance,'independent');
});

test('ML entry supports investigation, inability receives explanation, and a direct request bypasses further questions',()=>{
 const c=conversation(ml);
 const r=c.start([text('A spam filter learns from messages that people have marked as spam or legitimate.'),q('If it only saw messages from one person, what might happen with someone else’s messages?')],{introduced:true});
 assert.equal(r.turn.move,'establish-starting-point');assert.equal(r.state.pending.kind,'prediction');
 const help=c.turn("I don't know.",[text('It may learn habits of that sender instead of patterns that distinguish spam. Comparing it on messages it has not seen helps reveal that problem.'),q('What happens next?')],{introduced:true,observation:{concept:'mechanism',kind:'misconception',quote:"I don't know."}});
 assert.equal(help.turn.move,'repair-understanding');assert.equal(help.state.pending,null);assert.equal(help.state.coverage.mechanism.misconception,undefined);
 const direct=c.turn('Just explain how we compare those messages.',[text('Keep a separate set of messages out of training. Compare predictions on that set with the known labels.'),q('Can you repeat that?')],{introduced:true});
 assert.equal(direct.turn.move,'explain-on-request');assert.equal(direct.reply.blocks.length,1);assert.equal(direct.state.coverage.mechanism.understanding,undefined);
});

test('advanced reasoning progresses while repeated echoes retain support and unresolved uncertainty',()=>{
 const c=conversation(mobile);c.start([text('An app loses connection after displaying a list.'),q('What determines whether editing the list will still work?')]);
 const reasoning='The interface could update local state because network delivery can be queued separately, but conflicts need resolution later.';
 const r=c.turn(reasoning,[text('Separating local state from delivery makes offline edits possible.'),q('How would edits on two devices challenge that design?','transfer')],{introduced:true,observation:{concept:'mechanism',kind:'reasoned',quote:reasoning}});
 assert.equal(r.reply.responseMove,'deepen-understanding');assert.equal(r.state.coverage.mechanism.understanding,'reasoned');assert.notEqual(r.state.assistance,'independent');
 const echo='Separating local state from delivery makes offline edits possible.';
 for(let i=0;i<3;i++){
  const repeated=c.turn(echo,[text(echo),q('How would you handle the edits?','transfer')],{observation:{concept:'mechanism',kind:'reasoned',quote:echo}});
  assert.notEqual(repeated.state.assistance,'independent');assert.equal(repeated.state.coverage.mechanism.understanding,'recall');
 }
 assert.equal(prepareTeachingTurn({state:c.state(),message:{id:'later',body:{text:'Let us try another case.'}},events:c.events,course:mobile}).move,'check-transfer');
});

test('restoration preserves selected version, pending problem, and response evidence without another course introduction',()=>{
 const c=conversation(database);c.start([text('Two loan records refer to one book.'),q('What should happen to those references when its title changes?')]);
 const before=c.state();
 const returned=c.turn('Resume',[text('We were considering a title change while keeping the loan references intact.'),q('How would you keep the same book connected?')]);
 assert.equal(returned.turn.move,'resume-thread');assert.deepEqual(returned.state.curriculum.ref,database.ref);assert.equal(returned.state.pending.concept,before.pending.concept);
 const input='I would leave the book identifier unchanged because only its description has changed.';
 const r=c.turn(input,[text('That preserves the relationship while allowing the description to change.')],{observation:{concept:'mechanism',kind:'reasoned',quote:input}});
 assert.equal(r.state.coverage.mechanism.understanding,'reasoned');assert.equal(c.state().coverage.mechanism.understanding,'reasoned');
});

test('validation preserves useful model content instead of manufacturing a generic opening',()=>{
 for(const selected of [mobile,database,ml]){
  const c=conversation(selected),block=text('Here is a worked comparison of two observable outcomes.');
  const reply=c.start([block,{type:'code',language:'python',code:'print(2 + 3)'},q('Where would you like to start?','direction')]);
  assert.deepEqual(reply.reply.blocks.map(b=>b.type),['text','code']);assert.equal(reply.state.pending,null);
  assert.throws(()=>conversation(selected).start([{type:'orientation',text:'This course explores several topics.'},q('Where would you like to start?','direction')]),/course intake/);
 }
});

test('a selected course does not override an explicit overview, concrete question, or later subject change',()=>{
 const c=conversation(ml);
 const overview=c.turn('Give me a structured overview',[text('Here is the requested outline.')]);assert.equal(overview.turn.move,'explain-on-request');assert.equal(overview.turn.entry,false);
 const redirect=c.turn('I want to learn biology',[{type:'orientation',text:'Biology explores living things.'},q('What interests you about living things?','direction')]);
 assert.equal(redirect.turn.move,'discover-experience');assert.equal(redirect.turn.entry,false);
 assert.equal(conversation(mobile).turn('Explain mobile operating systems',[text('An operating system manages resources and mediates hardware access.')]).turn.move,'explain-on-request');
});

test('course greeting suppression is session-scoped and leaves stored events untouched',()=>{
 const events=[{id:'s',session_id:'s',kind:'assistant',body:{text:'Old greeting'}},{id:'u',session_id:'s',kind:'user',body:{text:'Study ML',courseSelection:ml.ref}},{id:'other',session_id:'other',kind:'assistant',body:{text:'Other greeting'}}];
 const copy=structuredClone(events);assert.deepEqual(conversationEvents(events).map(e=>e.id),['u','other']);assert.deepEqual(events,copy);
});
