import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prepareTeachingTurn, finishTeachingTurn, adaptiveGuidance } from '../../js/lib/study/adaptive-policy.js';
import { restoreTeachingState, updateTeachingState, BIOLOGY_MAP } from '../../js/lib/study/teaching-state.js';
import { parseLessonReply } from '../../js/lib/study/lesson-chat.js';
import { findCourse, attachCurriculum, curriculumGuidance } from '../../js/lib/study/curriculum-context.js';
import { rankContext } from '../../js/lib/study/context.js';
const message=(text,id='u')=>({id,kind:'user',session_id:'session',body:{text}});
const generated=(blocks,teaching={})=>parseLessonReply(JSON.stringify({blocks,teaching}));
const text=t=>({type:'text',text:t});
const question=(t,kind='understanding',concept='vision')=>({type:'question',text:t,kind,concept});
function chat(subject='biology',context={selected:[],learner:[]}){
 const events=[];let count=0;
 return {events,state:()=>restoreTeachingState(events,subject),turn(input,blocks,teaching={}){
  const user=message(input,`u${++count}`),state=restoreTeachingState(events,subject),turn=prepareTeachingTurn({state,message:user,events,context});
  const reply=finishTeachingTurn(generated(blocks,teaching),turn),id=`a${count}`;
  const next=updateTeachingState(state,reply.teaching,user,reply.blocks,{checkpoint:id,explanation:turn.priorExplanation,experienceRef:reply.experienceRef});next.dialogue={...next.dialogue,anchor:turn.anchor,move:turn.move};
  events.push(user,{id,kind:'assistant',session_id:'session',body:{text:reply.text,lessonBlocks:reply.blocks,teachingState:next}});
  return {turn,reply,state:next};
 }};
}
const catalogData=JSON.parse(readFileSync(new URL('../../study-content/software-engineering/curriculum.json',import.meta.url)));
const catalog=[{id:'published-version',metadata:catalogData,courses:catalogData.courses}];
const mobile=findCourse(catalog,{text:'BU-SEN 313: Mobile Application Development'});

test('course basics preserves teaching content and removes an already-answered definition check',()=>{
 const state=attachCurriculum(restoreTeachingState([]),mobile);
 const turn=prepareTeachingTurn({state,message:message('Course basics'),context:{selected:[]}});
 assert.equal(turn.move,'establish-starting-point');assert.equal(turn.allowPreview,false);
 const explained=finishTeachingTurn(generated([text('Android is an operating system. iOS is another. Native apps run on one platform.'),question('What is Android?')],{introduced:true}),turn);
 assert.equal(explained.blocks.length,1);assert.equal(explained.blocks[0].type,'text');
 const reply=finishTeachingTurn(generated([{type:'orientation',text:'An app loses its connection while you are using it.'},{...question('What would you expect to keep working, and why?','prediction'),concept:''}],{introduced:true}),turn);
 assert.equal(reply.blocks.at(-1).kind,'prediction');assert.doesNotMatch(reply.text,/Android|iOS|native/);assert.equal(reply.teaching.observation,undefined);
});
test('scenario 2: an experienced web developer gets a bridge from recorded work without being assumed competent in mobile',()=>{
 const selected=rankContext([{id:'project',source:'mind',text:'I build React websites and maintain a Redux project.',evidence:'recorded statement'}],mobile.contents);
 assert.equal(selected.length,1,'real outline terms retrieve related web experience');
 const turn=prepareTeachingTurn({state:attachCurriculum(restoreTeachingState([]),mobile),message:message('Course basics'),context:{selected}});
 assert.equal(turn.move,'bridge-prior-experience');assert.equal(turn.baseline.demonstrated.length,0);assert.equal(turn.baseline.claims[0].id,'project');
 const q=question('What changes when the same screen must keep working without a connection?','prediction','state');
 const reply=finishTeachingTurn(generated([{type:'orientation',text:'You have worked with React; we can use that as a starting point.'},q]),turn);
 assert.equal(reply.blocks.at(-1).text,q.text);assert.match(adaptiveGuidance(turn),/not proof of conceptual knowledge/);
});
test('scenario 3: human movement uses the learner’s specific curiosity and permits a causal explanation without a forced question',()=>{
 const c=chat();c.turn('I want to learn biology',[{type:'orientation',text:'Biology explores living things.'},question('What interests you about living things?','direction','observations')]);
 const explanation='When you reach for a cup, signals from the brain travel along nerves and activate muscles. Senses help adjust the reach; reflexes need not start as conscious decisions.';
 const result=c.turn('I want to know how my movement works',[text(explanation)],{focus:'movement',introduced:true});
 assert.equal(result.turn.move,'explain-on-request');assert.equal(result.reply.blocks.length,1);assert.equal(result.state.coverage.movement.introduced,true);assert.equal(result.state.coverage.movement.understanding,undefined);
 assert.equal(c.state().map,BIOLOGY_MAP);
});
test('scenario 4: confident errors persist through copied corrections and support a different corrective move',()=>{
 const c=chat();c.turn('How do eyes work?',[question('What do the focusing and detecting parts each do?')],{focus:'vision'});
 let r=c.turn('Actually the lens sends a completed picture to the brain; the retina only focuses it.',[text('The lens bends light and the retina converts light into neural signals.'),question('How would you describe the role of the retina?')],{focus:'vision',observation:{concept:'vision',kind:'misconception',quote:'the lens sends a completed picture to the brain'}});
 assert.equal(r.state.coverage.vision.misconception,true);
 r=c.turn('The lens bends light and the retina converts light into neural signals.',[text('Let us inspect light reaching a detecting surface.')],{focus:'vision',observation:{concept:'vision',kind:'reasoned',quote:'The lens bends light and the retina converts light into neural signals.'}});
 assert.equal(r.turn.move,'repair-understanding');assert.equal(r.state.coverage.vision.understanding,'recall');assert.equal(r.state.coverage.vision.misconception,true);assert.equal(r.state.assistance,'guided');
});
test('scenario 5: demonstrated understanding of an introductory concept survives restoration and avoids resetting to beginner',()=>{
 const c=chat();c.turn('Explain focusing',[question('Why might an object look blurry?')],{focus:'vision'});
 c.turn('I think rays from one point must meet together, because spreading them mixes separate details.',[text('You have connected sharpness to where rays meet.'),question('Predict the result when a detector sits before those rays meet.','transfer')],{focus:'vision',observation:{concept:'vision',kind:'reasoned',quote:'rays from one point must meet together'}});
 const r=c.turn('The detector catches separate spread-out patches, so neighbouring details overlap and lose their edges.',[text('You used the principle in a different configuration.')],{focus:'vision',observation:{concept:'vision',kind:'reasoned',quote:'neighbouring details overlap and lose their edges'}});
 assert.equal(r.state.assistance,'independent');assert.equal(c.state().assistance,'independent');
 const next=prepareTeachingTurn({state:c.state(),message:message('Course basics'),events:c.events,context:{selected:[]}});
 assert.equal(next.move,'bridge-known-understanding');assert.equal(next.baseline.demonstrated[0].concept,'vision');
});
test('scenario 6: repeated correct recall and reworded copies cannot establish transfer or fade assistance',()=>{
 const c=chat(),answer='The lens bends light and the retina converts light into neural signals.';
 c.turn('Explain eyesight',[text(answer),question('What happens to light at the retina?')],{focus:'vision',introduced:true});
 for(let n=0;n<3;n++){
  const r=c.turn(answer,[text(answer),question('What happens to light at the retina?')],{focus:'vision',observation:{concept:'vision',kind:'reasoned',quote:answer}});
  assert.equal(r.state.coverage.vision.understanding,'recall');assert.notEqual(r.state.assistance,'independent');
 }
 assert.equal(prepareTeachingTurn({state:c.state(),message:message(answer),events:c.events}).move,'check-transfer');
});
test('scenario 7: returning to an interrupted session restores pending concept and does not restart intake',()=>{
 const c=chat();c.turn('How does focusing work?',[text('Compare a sharp image with a blurry one.'),question('What would you change to sharpen it?','prediction')],{focus:'vision',introduced:true});
 const before=structuredClone(c.state());
 const r=c.turn('Continue',[text('We were comparing sharpness. Try varying where the light meets.'),question('What would you change to sharpen it?','prediction')]);
 assert.equal(r.turn.move,'resume-thread');assert.equal(r.state.focus,before.focus);assert.equal(r.state.pending.concept,'vision');assert.equal(r.state.coverage.vision.understanding,undefined);assert.doesNotMatch(r.reply.text,/What would you like to learn/);
});
test('agreement, unsupported quotes, fabricated references and legacy snapshots do not become established understanding',()=>{
 const c=chat();c.turn('Explain vision',[question('How does light become a signal?')],{focus:'vision'});
 let r=c.turn('Okay, I understand',[text('Here is another view.')],{focus:'vision',observation:{concept:'vision',kind:'reasoned',quote:'Okay, I understand'}});
 assert.equal(r.state.coverage.vision.understanding,undefined);
 const forged={map:{id:'biology-v1'},focus:'vision',coverage:{vision:{introduced:true,understanding:'reasoned',evidence:[{message:'missing',checkpoint:'missing',kind:'reasoned'}]}},assistance:'independent'};
 for(const version of [undefined,2]){
  const state=restoreTeachingState([{id:'a',kind:'assistant',body:{teachingState:{...forged,version}}}]);
  assert.equal(state.coverage.vision.understanding,undefined);assert.equal(state.assistance,'guided');
 }
});
test('same question and repeated answer fingerprints never count as distinct independent checks',()=>{
 const s={...restoreTeachingState([],'biology'),pending:{kind:'transfer',concept:'vision',prompt:'same'}};
 let r=updateTeachingState(s,{focus:'vision',observation:{concept:'vision',kind:'reasoned',quote:'Separate points converge and remain distinguishable.'}},message('Separate points converge and remain distinguishable.','one'),[question('Same check','transfer')]);
 r=updateTeachingState({...r,map:BIOLOGY_MAP,pending:{kind:'transfer',concept:'vision',prompt:'same'}},{focus:'vision',observation:{concept:'vision',kind:'reasoned',quote:'Separate rays make points clear rather than mixed.'}},message('Separate rays make points clear rather than mixed.','two'),[]);
 assert.notEqual(r.assistance,'independent');
});
test('verified coverage is separate from proposed maps, cannot acquire invented official outcomes, and survives interruption',()=>{
 assert.equal(mobile.outcomes.length,6);assert.equal(mobile.prerequisites,null);assert.equal(mobile.provenance.page,35);
 const state=attachCurriculum(restoreTeachingState([]),mobile);
 const r=updateTeachingState(state,{introduced:true,addressedOutcomes:['bu-sen313-o1','invented-syllabus']},message('I am exploring mobile apps'),[text('A short observable explanation.')]);
 assert.deepEqual(Object.keys(r.curriculum.coverage),['bu-sen313-o1']);assert.equal(r.curriculum.coverage['bu-sen313-o1'].addressed,true);assert.equal(r.curriculum.coverage['bu-sen313-o1'].mastered,undefined);
 assert.deepEqual(attachCurriculum(r,mobile).curriculum,r.curriculum);
 assert.equal(findCourse(catalog,{ref:{version:'missing-version',course:'bu-sen313'}}),null);assert.equal(findCourse(catalog,{text:'BU-SEN3130'}),null);
 assert.match(curriculumGuidance(null),/without inventing course-specific requirements/);
});
test('output guard removes already-answered definition checks and allows useful explanations with no question',()=>{
 const turn=prepareTeachingTurn({state:restoreTeachingState([]),message:message('Explain Android')});
 let r=finishTeachingTurn(generated([text('Android is an operating system.'),question('What is Android?')]),turn);
 assert.equal(r.blocks.length,1);assert.equal(r.blocks[0].type,'text');
 r=finishTeachingTurn(generated([text('A detector responds to light.'),{...question('What does it respond to?'),answerQuote:'A detector responds to light.'}]),turn);
 assert.equal(r.blocks.length,1);
});
test('entry policy generalizes across subjects and consent leaves absent background unassumed',()=>{
 for(const subject of ['mathematics','architecture','physics','history','software engineering','biology']){
  const c=chat(subject);const r=c.turn(`I want to learn ${subject}`,[text('Premature technical lecture.'),question('Do you know the technical definition?')]);
  assert.equal(r.reply.blocks[0].kind,'direction');assert.equal(r.turn.baseline.claims.length,0);assert.equal(r.turn.baseline.demonstrated.length,0);
 }
});

test('claimed familiarity is respected as a request for depth, but cannot establish understanding',()=>{
 const c=chat();c.turn('Explain eyesight',[question('How do these parts work together?')],{focus:'vision'});
 const r=c.turn('I already know this',[text('We can explore what changes when the focus moves.')],{focus:'vision',observation:{concept:'vision',kind:'reasoned',quote:'I already know this'}});
 assert.equal(r.turn.move,'extend-understanding');assert.equal(r.state.coverage.vision.understanding,undefined);
});
test('an unresolved misconception survives more than the bounded number of recent recall entries',()=>{
 const c=chat(),answer='The lens bends light and the retina converts light into neural signals.';
 c.turn('Explain eyesight',[question('How does the retina work?')],{focus:'vision'});
 c.turn('The retina focuses light while the lens produces a finished picture.',[text(answer),question('How does the retina work?')],{focus:'vision',observation:{concept:'vision',kind:'misconception',quote:'The retina focuses light'}});
 for(let i=0;i<7;i++)c.turn(answer,[text(answer),question('How does the retina work?')],{focus:'vision',observation:{concept:'vision',kind:'reasoned',quote:answer}});
 assert.equal(c.state().coverage.vision.misconception,true);assert.equal(c.state().coverage.vision.evidence.length,5);assert.equal(c.state().assistance,'guided');
});
test('question-only runs cause consolidation instead of an endless intake, while explicit requests and topic changes remain available',()=>{
 const c=chat();c.turn('Explain vision',[question('What do you notice?','experience')],{focus:'vision'});
 c.turn('I see blurred shapes sometimes',[question('What changes when you move?','prediction')]);
 c.turn('Shapes become sharper when I move back',[text('We can connect that observation to where light meets.')]);
 const r=c.turn('The light might meet somewhere else',[text('Let us connect those observations to where light meets.')]);
 assert.equal(c.events.at(-3).body.teachingState.dialogue.move,'consolidate-understanding');
 const state={...c.state(),coverage:{vision:{misconception:true}},focus:'vision'};
 for(const text of ['Give a full solution','Show me the answer']){
  const turn=prepareTeachingTurn({state,message:message(text),events:c.events});
  assert.equal(turn.move,'explain-on-request');assert.equal(finishTeachingTurn(generated([{type:'text',text:'A requested explanation.'}]),turn).blocks[0].type,'text');
 }
 assert.equal(prepareTeachingTurn({state,message:message('Switch to history'),events:c.events}).move,'discover-experience');
});

test('a new misconception resets the evidence needed to fade help, even after earlier successful reasoning',()=>{
 const entry={evidence:[{message:'one',kind:'reasoned',prompt:'p1',fingerprint:'a',novelContext:true},{message:'wrong',kind:'misconception',prompt:'p2',fingerprint:'b'}],misconception:true};
 const previous={...restoreTeachingState([],'biology'),focus:'vision',coverage:{vision:entry},pending:{kind:'transfer',concept:'vision',novelContext:true,prompt:'p3'}};
 const r=updateTeachingState(previous,{focus:'vision',observation:{concept:'vision',kind:'reasoned',quote:'Separate details overlap because each light point covers a patch.'}},message('Separate details overlap because each light point covers a patch.'),[]);
 assert.equal(r.coverage.vision.misconception,false);assert.equal(r.assistance,'supported','old reasoning before the error cannot combine with a single new application to establish independence');
});
test('long-running coverage stays within the saved event budget without discarding unresolved concepts',()=>{
 const map={subject:'A broad subject',concepts:Array.from({length:24},(_,i)=>({id:'concept-'+i,title:'A required concept '+i,prerequisites:[]}))};
 const evidence=Array.from({length:5},(_,i)=>({message:'user-'+('a'.repeat(36))+i,checkpoint:'assistant-'+('b'.repeat(36))+i,kind:i===0?'misconception':'recall',check:'understanding',prompt:'abcd1234',fingerprint:'1234abcd',novelContext:false}));
 const coverage=Object.fromEntries(map.concepts.map(c=>[c.id,{introduced:true,misconception:true,evidence:structuredClone(evidence)}]));
 const r=updateTeachingState({map,focus:'concept-23',coverage},null,message('Okay'),[]);
 assert.ok(JSON.stringify(r).length<15000);assert.equal(Object.keys(r.coverage).length,24);
 assert.ok(Object.values(r.coverage).every(c=>c.introduced&&c.misconception&&c.evidence.some(e=>e.kind==='misconception')));
 assert.equal(r.assistance,'guided');
});
test('asking about a concept cannot itself mark it introduced, and explicit confusion restores support',()=>{
 const previous={...restoreTeachingState([],'biology'),focus:'vision'};
 const next=updateTeachingState(previous,{focus:'vision',introduced:true},message('How does vision work?'),[question('What do you see?','experience')]);
 assert.equal(next.coverage.vision.introduced,false);
 const turn=prepareTeachingTurn({state:previous,message:message("I don't understand")});assert.equal(turn.move,'repair-understanding');
});
