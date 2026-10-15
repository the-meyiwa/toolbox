import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { prepareImport } from '../../scripts/study-import.mjs';
import { validateCurriculum } from '../../js/lib/study/curriculum-schema.js';
import { gradeQuestion,objectiveProgress,traceActivity,matchesCourse } from '../../js/lib/study/learning.js';
const bundle=JSON.parse(await readFile('study-content/software-engineering/curriculum.json','utf8'));
const lessons=await Promise.all(bundle.courses.flatMap(c=>c.modules.flatMap(m=>m.lessons.map(async l=>JSON.parse(await readFile(`study-content/software-engineering/${l.file}`,'utf8'))))));
test('institutional placements are explicit, source-versioned, and preserve national discrepancies and direct-entry variants',()=>{
 assert.equal(bundle.courses.length,57);assert.equal(bundle.nationalCourses.length,27);
 assert.equal(bundle.applicability.confirmed,false);assert.equal(bundle.applicability.requestedCohort,'2025/2026 onward');
 assert.equal(bundle.sources[0].sha256,'7d7d00df1e9b858f4340d9e3c6366146dd70d8d97ed0578c1d0a8a865f888b8c');
 for(const [level,count,credits]of [[200,19,[19,17]],[300,19,[21,20]],[400,17,[18,19]]]){
  const rows=bundle.courses.filter(c=>c.level===level&&c.pathways.includes('utme'));assert.equal(rows.length,count);
  assert.deepEqual([1,2].map(s=>rows.filter(c=>c.semester===s).reduce((n,c)=>n+c.credits,0)),credits);
 }
 const get=code=>bundle.courses.find(c=>c.code===code);
 assert.equal(matchesCourse(get('BU-CSC333'),'BU-CSC 333'),true);
 assert.equal(matchesCourse(get('BU-COS325'),'BUCSC325'),true);
 assert.equal(matchesCourse(get('CSC301'),'300 level'),true);
 assert.equal(get('IFT212').credits,2);assert.equal(get('IFT212').descriptionRecord.credits,3);
 assert.equal(get('BU-SEN303').credits,2);assert.equal(get('BU-SEN303').descriptionRecord.credits,3);
 assert.equal(get('BU-CSC333').descriptionRecord,null);assert.match(get('BU-CSC333').relatedDescriptionRecords[0].code,/COS/);
 assert.equal(get('SEN350').semester,2);assert.equal(get('SEN350').credits,6);assert.equal(get('SEN350').descriptionRecord,null);
 assert.ok(bundle.nationalCourses.some(c=>c.code==='SEN299'&&c.level===200&&c.credits===3));
 assert.ok(bundle.nationalCourses.some(c=>c.code==='SEN497'&&c.level===400&&c.credits===3));
 assert.ok(bundle.nationalCourses.every(c=>c.semester===null));
 assert.equal(get('COS101').level,200);assert.deepEqual(get('COS101').pathways,['direct-entry']);
 assert.equal(get('COS201').alternatePlacements[0].level,300);
 assert.ok(bundle.courses.every(c=>c.prerequisites===null));
 assert.deepEqual(validateCurriculum(bundle,lessons),[]);
});
test('missing data, thin lessons, duplicate imports and false completeness cannot pass validation',()=>{
 const invalid=structuredClone(bundle);invalid.courses[0].provenance=null;invalid.courses.push(invalid.courses[1]);
 assert.ok(validateCurriculum(invalid,lessons).some(e=>e.includes('provenance')));
 assert.ok(validateCurriculum(invalid,lessons).some(e=>e.includes('duplicate')));
 const thin=structuredClone(lessons);thin[0].sections=[{id:'x',title:'X',body:'An AI summary.'}];
 assert.ok(validateCurriculum(bundle,thin).some(e=>e.includes('substantive')||e.includes('too thin')));
 const fakeComplete=structuredClone(bundle);fakeComplete.courses[0].contentStatus='complete';
 assert.ok(validateCurriculum(fakeComplete,lessons).some(e=>e.includes('incomplete objective coverage')));
 assert.equal(bundle.courses.filter(c=>c.contentStatus==='complete').length,0,'Foundation coverage is not a complete degree course.');
});
test('import preparation is deterministic, idempotent and rejects edits to immutable versions',async()=>{
 const one=await prepareImport('study-content/software-engineering/curriculum.json');
 const two=await prepareImport('study-content/software-engineering/curriculum.json');
 assert.equal(one.sql,two.sql);assert.equal(one.summary.lessons,lessons.length);assert.match(one.sql,/Curriculum version is immutable/);assert.match(one.sql,/on conflict do nothing/);
});
test('deterministic grading, ungraded reasoning and objective mastery handle retries and review without rewarding opens',()=>{
 const questions=[{id:'a',objectiveIds:['one']},{id:'b',objectiveIds:['one']},{id:'essay',objectiveIds:['one']}];
 const now=Date.parse('2026-10-15T12:00:00Z');
 assert.equal(objectiveProgress(questions,[],now)[0].estimate,null);
 const attempts=[{id:'1',questionId:'a',correct:true,at:'2026-10-01T12:00:00Z'},{id:'2',questionId:'a',correct:true,at:'2026-10-02T12:00:00Z'},{id:'3',questionId:'essay',correct:null,at:'2026-10-03T12:00:00Z'}];
 assert.equal(objectiveProgress(questions,attempts,now)[0].mastered,false);
 attempts.push({id:'4',questionId:'b',correct:true,at:'2026-10-04T12:00:00Z'});
 let state=objectiveProgress(questions,attempts,now)[0];assert.equal(state.mastered,true);assert.equal(state.due,true);assert.equal(state.tested,2);
 attempts.push({id:'5',questionId:'b',correct:false,at:'2026-10-14T12:00:00Z'});
 state=objectiveProgress(questions,attempts,now)[0];assert.equal(state.mastered,false);assert.equal(state.correct,1);
 for(const l of lessons)for(const q of l.questions){const response=q.type==='mcq'?q.answer:q.type==='exact'?q.accepted[0]:'A justified response.';const result=gradeQuestion(q,response);assert.equal(result.correct,q.type==='reasoning'?null:true);}
 const trace=lessons.flatMap(l=>l.activities).find(a=>a.type==='trace');assert.deepEqual(traceActivity(trace,999),trace.steps.at(-1));assert.deepEqual(traceActivity(trace,-1),trace.steps[0]);
});
