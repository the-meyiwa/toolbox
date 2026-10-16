import test from 'node:test';
import assert from 'node:assert/strict';
import { LESSON_OPENING, lessonText, quotedMessage, lessonProgress, parseLessonReply, swipeReply } from '../../js/lib/study/lesson-chat.js';
import { tutorHistory } from '../../js/lib/study/context.js';
import { teachingInstructions } from '../../js/lib/study/context-retrieval.js';

test('new and historical lesson openings present the same first question without rewriting events', () => {
  const event={id:'session',session_id:'session',kind:'assistant',body:{text:'Legacy opening'}};
  assert.equal(lessonText(event), LESSON_OPENING);
  assert.equal(event.body.text,'Legacy opening');
  assert.equal(lessonText({...event,id:'another'}),'Legacy opening');
});
test('quote references stay within the lesson session and only target Toolbox responses', () => {
  const events=[{id:'assistant',session_id:'session',kind:'assistant',body:{text:'Explain the terminals.'}},{id:'user',session_id:'session',kind:'user',body:{text:'My reply'}}];
  assert.equal(quotedMessage(events,'session','assistant').text,'Explain the terminals.');
  assert.equal(quotedMessage(events,'other','assistant'),null);
  assert.equal(quotedMessage(events,'session','user'),null);
  assert.equal(quotedMessage(events,'session','missing'),null);
});
test('quoted replies reach the tutor even when the original falls outside the recent history window', () => {
  const events=[{id:'first',session_id:'s',kind:'assistant',body:{text:'An early explanation'}},{id:'last',session_id:'s',kind:'user',body:{text:'Why?',quote:{id:'first',text:'forged excerpt'}}}];
  assert.match(tutorHistory(events,[],{limit:1})[0].content,/An early explanation/);
  assert.doesNotMatch(tutorHistory(events,[],{limit:1})[0].content,/forged/);
  events[0].body.contextRefs=[{source:'mind',id:'revoked'}];
  assert.doesNotMatch(tutorHistory(events,[],{limit:1})[0].content,/An early explanation/);
});
test('lesson progress ignores informal chat choices, drafts and ungraded written responses', () => {
  const data={sessions:[{},{}],assessments:[{state:'in_progress',results:[{correct:true}]},{state:'evaluated',results:[{correct:true},{correct:false},{correct:null}]}]};
  assert.deepEqual(lessonProgress(data),{sessions:2,answered:2,correct:1});
});
test('teaching replies retain ordered drawings, tables and small activities with bounded storage', () => {
  const raw=JSON.stringify({blocks:[{type:'text',text:'Look at these connections.'},{type:'illustration',title:'Battery',description:'Two labelled terminals',svg:'<svg viewBox="0 0 640 400"><text>Positive</text></svg>'},{type:'table',columns:['Check','Reason'],rows:[['Connection','Loose contact']]},{type:'question',text:'Which would you inspect?',choices:['Positive','Negative']}]});
  const result=parseLessonReply(raw);
  assert.deepEqual(result.blocks.map(b=>b.type),['text','illustration','table','question']);
  assert.match(result.text,/Two labelled terminals/);assert.doesNotMatch(result.text,/<svg/);
  assert.ok(JSON.stringify(result).length<26000);
  assert.deepEqual(parseLessonReply('A normal Markdown reply.'),{text:'A normal Markdown reply.',blocks:[]});
  const oversized=parseLessonReply(JSON.stringify({blocks:Array.from({length:8},()=>({type:'text',text:'x'.repeat(3500)}))}));
  assert.ok(JSON.stringify(oversized).length<26000);
  assert.ok(oversized.blocks.length>0);
  assert.throws(()=>parseLessonReply('{"blocks":['),/could not be displayed/);
});
test('mobile reply gesture requires deliberate horizontal movement and preserves vertical scrolling', () => {
  const start={x:20,y:100};
  assert.equal(swipeReply(start,{x:80,y:105}),'reply');
  assert.equal(swipeReply(start,{x:25,y:160}),'scroll');
  assert.equal(swipeReply(start,{x:45,y:102}),'pending');
  assert.equal(swipeReply(start,{x:-50,y:100}),'pending');
});
test('teaching instructions request active participation, readable illustrations and no fabricated progress', () => {
  const prompt=teachingInstructions({title:'Car maintenance',material_mode:'combine'},{selected:[],materials:[],learner:[]});
  assert.match(prompt,/one small action at a time/);
  assert.match(prompt,/recognizable situation or action/);
  assert.match(prompt,/progressively remove assistance/);
  assert.match(prompt,/worked example to a partially guided attempt and then an independent application/);
  assert.match(prompt,/never invent their interests/);
  assert.match(prompt,/at least 20 units/);
  assert.match(prompt,/never learning objectives/);
  assert.match(prompt,/not a diagnosis/);
});

test('structured code preserves indentation, language and code fences through the teaching policy',async()=>{
 const {enforceDialogue}=await import('../../js/lib/study/dialogue.js');
 const code='def choose(x):\n    return x if x else "```"\n';
 const result=parseLessonReply(JSON.stringify({blocks:[{type:'code',language:'PYTHON',title:'A conditional',code},{type:'question',kind:'prediction',text:'What will it return for zero?'}]}));
 assert.equal(result.blocks[0].code,code);assert.equal(result.blocks[0].language,'python');
 assert.match(result.text,/````python/);assert.match(result.text,/    return x/);
 const grounded=enforceDialogue(result,{move:'explain-on-request',demonstrated:false});assert.match(grounded.text,/def choose/);
});
test('assessment offers are bounded declarations without model-supplied answer keys or IDs',()=>{
 const result=parseLessonReply(JSON.stringify({blocks:[{type:'assessment',title:'Code reasoning',format:'written',prompt:'Explain this conditional and suggest an edge case.',assessmentId:'forged',questions:[{answer:'secret'}]}]}));
 assert.equal(result.blocks[0].type,'assessment');assert.equal(result.blocks[0].format,'written');assert.equal(result.blocks[0].questions,undefined);assert.equal(result.blocks[0].assessmentId,undefined);assert.doesNotMatch(result.text,/secret|forged/);
 const bad=parseLessonReply(JSON.stringify({blocks:[{type:'code',language:'html onclick=alert(1)',code:'<script>untrusted()</script>'}]}));assert.equal(bad.blocks[0].language,'text');
});

test('malformed code languages cannot interrupt a teaching reply',()=>{
 for(const language of [123,null,{},['python']]){
  const lesson=parseLessonReply(JSON.stringify({blocks:[{type:'code',language,code:'print(1)'}]}));
  assert.equal(lesson.blocks[0].language,'text');
  assert.equal(lesson.blocks[0].code,'print(1)');
 }
});
