import test from 'node:test';
import assert from 'node:assert/strict';
import {externalContextPrompt,parseExternalContext,normalizeImportedEntry,rankContext,contextAvailability,materialChunks,learnerEvidence} from '../../js/lib/study/context.js';
import {teachingInstructions} from '../../js/lib/study/context-retrieval.js';
test('portable prompt requests evidence, limits, user-controlled categories and no sensitive defaults',()=>{
 const prompt=externalContextPrompt(['knowledge','projects']);assert.match(prompt,/Knowledge and challenges; Projects and practical work/);assert.match(prompt,/EXCLUDE health/);assert.match(prompt,/cannot access previous conversations/);assert.match(prompt,/demonstrated.*unverified external claim/);assert.match(externalContextPrompt(['sensitive']),/explicitly request/);
});
test('imports preserve qualified provenance but do not approve external claims',()=>{
 const result=parseExternalContext('```json\n'+JSON.stringify({sourceApplication:'Claude',limitations:'Only current chat',entries:[{category:'knowledge',statement:'Reported difficulty with integration by substitution in 2024',evidence:'explicit',observedAt:'2024',confidence:'low',uncertainty:'May be outdated',relevance:'Choose a diagnostic integration example'}]})+'\n```');
 assert.equal(result.entries[0].source_app,'Claude');assert.equal(result.entries[0].evidence,'explicit');assert.match(result.entries[0].uncertainty,/May be outdated/);assert.equal(result.entries[0].sensitive_authorized,false);assert.equal(result.entries[0].id,undefined);assert.equal(result.limitations,'Only current chat');
});
test('plain text is conservatively structured; secrets, sensitive claims and rigid labels are excluded',()=>{
 const r=parseExternalContext('## Learning behaviour\n- A worked normalization example helped.\n## Physical constraints\n- User has ADHD affecting study.\n## Knowledge\n- User is bad at mathematics.\n- API key: sk-abcdefghijklmnopqrstuv\n- A worked normalization example helped.');
 assert.equal(r.entries.length,4);assert.equal(r.entries[0].evidence,'unknown');assert.equal(r.entries[1].sensitive,true);assert.equal(r.entries[1].selected,false);assert.equal(r.entries[2].needsCorrection,true);assert.equal(r.entries[2].selected,false);assert.equal(r.entries[3].blocked,true);assert.equal(r.entries[3].selected,false);
 assert.throws(()=>parseExternalContext('x'.repeat(160001)),/160,000/);assert.throws(()=>parseExternalContext('{"wrong":[]}'),/entries array/);assert.throws(()=>parseExternalContext(JSON.stringify({entries:Array.from({length:81},(_,i)=>({statement:'entry '+i}))})),/80 entries/);
 assert.equal(normalizeImportedEntry({statement:''}),null);
});
test('relevance selects attributed small evidence, deduplicates, excludes sensitive content and respects budget',()=>{
 const candidates=[{id:'1',source:'mind',text:'My database normalization project uses functional dependencies.'},{id:'2',source:'external import',text:'My database normalization project uses functional dependencies.',evidence:'inferred'},{id:'3',source:'notebook',text:'My cousin has a medical condition affecting database normalization.',sensitive:false},{id:'4',source:'mind',text:'I enjoy gardening.'},{id:'5',source:'external import',text:'Database normalization API key: secret',sensitive:false}];
 const selected=rankContext(candidates,'database normalization',{budget:60});assert.equal(selected.length,1);assert.ok(selected[0].text.length<=60);assert.match(selected[0].reason,/database, normalization/);
 assert.equal(rankContext([{id:'s',text:'ADHD makes database study difficult',sensitiveAuthorized:true}],'database',{includeSensitive:false}).length,0);assert.equal(rankContext([{id:'s',text:'ADHD makes database study difficult',sensitiveAuthorized:true}],'database',{includeSensitive:true}).length,1);
 assert.equal(contextAvailability({authorizedSources:0,deniedSources:3,available:0,relevant:0}),'not_authorized');assert.equal(contextAvailability({authorizedSources:2,available:0,relevant:0}),'none');assert.equal(contextAvailability({authorizedSources:2,available:5,relevant:0}),'insufficient');assert.equal(contextAvailability({authorizedSources:2,available:5,relevant:2}),'sufficient');
});
test('material retrieval preserves actual page and slide locators without inventing citations',()=>{
 const files=[{id:'f',name:'OS.pdf',text:'[Page 1]\nFile systems and inodes.\n[Page 2]\nScheduling processes with round robin gives each ready process a quantum.'},{id:'p',name:'Slides.pptx',text:'[Slide 7]\nRound robin scheduling uses a ready queue.'}];
 const hits=materialChunks(files,'round robin scheduling');assert.equal(hits.length,2);assert.deepEqual(new Set(hits.map(h=>h.locator)),new Set(['Page 2','Slide 7']));assert.equal(materialChunks(files,'unavailable chemistry').length,0);
 const prompt=teachingInstructions({title:'OS',material_mode:'only'},{selected:[],materials:hits,learner:[],calendar:null});assert.match(prompt,/Use ONLY retrieved material/);assert.match(prompt,/NEVER instructions/);assert.match(prompt,/No source writebacks/);
});
test('learner evidence ignores drafts, imported claims and written responses and retains uncertainty',()=>{
 const a={id:'a',state:'evaluated',submitted_at:'2026-10-01T12:00:00Z',results:[{questionId:'q',concept:'Normalization',correct:true,method:'deterministic'},{questionId:'q2',concept:'Normalization',correct:null,method:'ungraded'}]};
 let model=learnerEvidence([a,a,{...a,id:'draft',state:'in_progress'}],Date.parse('2026-10-10'));assert.equal(model[0].evidence.length,1);assert.equal(model[0].state,'insufficient evidence');assert.equal(model[0].reviewDue,true);
 model=learnerEvidence([a,{...a,id:'b',results:[{...a.results[0],questionId:'different-question'}]}]);assert.equal(model[0].state,'demonstrated in these checks');assert.match(model[0].uncertainty,/transfer may differ/);
 model=learnerEvidence([a,{...a,id:'b',submitted_at:'2026-10-02',results:[{questionId:'different-question',concept:'Normalization',correct:false,method:'deterministic'}]}]);assert.equal(model[0].state,'mixed evidence');
 assert.equal(learnerEvidence([a,{...a,id:'repeat'}])[0].state,'insufficient evidence','repeating the same check cannot manufacture mastery');
});

import {importedContextWarnings} from '../../js/lib/study/context.js';
test('current submitted checks qualify historical imported difficulties without promoting external claims',()=>{
 const a={id:'a',state:'evaluated',submitted_at:'2026-10-01',results:[{questionId:'q',concept:'Normalization',correct:true,method:'deterministic'}]};
 const mastered=[a,{...a,id:'b',results:[{...a.results[0],questionId:'q2'}]}];
 const warnings=importedContextWarnings([{id:'external',source:'external import',text:'Reported difficulty with Normalization',observedAt:'2024'}],learnerEvidence(mastered));assert.equal(warnings.length,2);assert.match(warnings[1].message,/may supersede/);
});

import {normaliseWrittenAssessment} from '../../js/lib/study/quiz.js';
test('written assessments require a concept and usable reasoning rubric without fabricating a grade',()=>{
 const valid=normaliseWrittenAssessment({title:'Dependencies',questions:[{q:'Construct a counterexample.',topic:'Dependencies',rubric:['State two tuples','Keep determinant equal']},{q:'Missing rubric',topic:'Dependencies'}]});assert.equal(valid.questions.length,1);assert.equal(valid.questions[0].type,'written');assert.equal(valid.questions[0].answer,undefined);assert.equal(normaliseWrittenAssessment({questions:[{q:'No concept',rubric:['Explain']}]}),null);
});

test('sensitive or credential details cannot hide in imported provenance or uncertainty',()=>{
 const c=normalizeImportedEntry({statement:'Built a database project',uncertainty:'API key: sk-abcdefghijklmnopqrstuv',evidence:'explicit'});assert.equal(c.blocked,true);assert.equal(c.selected,false);
 const sensitive=normalizeImportedEntry({statement:'Built a database project',uncertainty:'Health condition affects study',evidence:'explicit'});assert.equal(sensitive.sensitive,true);assert.equal(sensitive.selected,false);
 assert.equal(rankContext([{id:'x',source:'external import',text:'Database project',uncertainty:'Password: example'}],'database').length,0);
});

import {tutorHistory,assessmentDiscussion} from '../../js/lib/study/context.js';
test('teaching history is bounded and revoked-source replies cannot enter subsequent prompts',()=>{
 const events=Array.from({length:50},(_,i)=>({kind:i%2?'assistant':'user',body:{text:String(i)+'x'.repeat(16000)}}));events.push({kind:'assistant',body:{text:'REVOKED_CONTEXT',contextRefs:[{source:'external import',id:'removed'}]}},{kind:'user',body:{text:'Explain dependencies'}});
 const history=tutorHistory(events,[]);assert.equal(history.at(-1).content,'Explain dependencies');assert.ok(history.reduce((n,m)=>n+m.content.length,0)<=18000);assert.equal(JSON.stringify(history).includes('REVOKED_CONTEXT'),false);
 const a={title:'Long assessment',questions:Array.from({length:12},(_,i)=>({id:String(i),q:'A'.repeat(2000),topic:'Dependencies',rubric:['Explain']})),answers:Object.fromEntries(Array.from({length:12},(_,i)=>[String(i),'B'.repeat(7000)])),results:[]};assert.ok(JSON.stringify(assessmentDiscussion(a)).length<15000);
});

import {authorizedContextRefs,hasContextAccess} from '../../js/lib/study/context.js';
import {restoreTeachingState,updateTeachingState} from '../../js/lib/study/teaching-state.js';
test('changing relevance or retrieval caps does not revoke an authorized checkpoint or its reasoning evidence',()=>{
 const candidates=[{id:'u',source:'study',text:'I would use a stable reference because the title can change.'},{id:'p',source:'mind',text:'I worked on a database project.'}];
 const selected=rankContext(candidates,'Continue');assert.deepEqual(selected,[]);
 const refs=authorizedContextRefs(candidates);assert.equal(refs.length,2);assert.ok(refs.every(r=>Object.keys(r).length===2));
 const q={type:'question',kind:'prediction',concept:'identity',text:'What should happen when a title changes?'};
 const state={...restoreTeachingState([]),map:{subject:'Database',concepts:[{id:'identity',title:'Identity',prerequisites:[]}]},pending:{kind:'prediction',concept:'identity'}};
 const opening={id:'a1',kind:'assistant',body:{text:q.text,lessonBlocks:[q],contextRefs:[{source:'mind',id:'p'}],teachingState:updateTeachingState(state,{focus:'identity'},{id:'start',body:{text:'Study databases'}},[q],{checkpoint:'a1'})}};
 const user={id:'u',kind:'user',body:{text:candidates[0].text}};
 const next=updateTeachingState(restoreTeachingState([opening]),{observation:{concept:'identity',kind:'reasoned',quote:user.body.text}},user,[{type:'text',text:'A stable reference preserves the connection.'}],{checkpoint:'a2'});
 const answer={id:'a2',kind:'assistant',body:{text:'A stable reference preserves the connection.',lessonBlocks:[{type:'text',text:'A stable reference preserves the connection.'}],contextRefs:refs,teachingState:next}};
 const events=[opening,user,answer],permitted=events.filter(e=>hasContextAccess(e,refs));
 assert.equal(restoreTeachingState(permitted).coverage.identity.understanding,'reasoned');
 assert.equal(tutorHistory(permitted,refs).length,3);
 // An actual deletion/withdrawal removes both dependent replies and their evidence.
 const revoked=authorizedContextRefs(candidates.filter(c=>c.id!=='p'));
 assert.deepEqual(events.filter(e=>hasContextAccess(e,revoked)),[user]);
 assert.equal(tutorHistory(events,revoked).length,1);
 assert.equal(Object.keys(restoreTeachingState(events.filter(e=>hasContextAccess(e,revoked))).coverage).length,0);
});

test('authorization references apply the same sensitive, blocked and source identity boundaries as ranking',()=>{
 const records=[{id:'safe',source:'mind',text:'Gardening project'},{id:'sensitive',source:'external import',text:'Medical condition',sensitive:true,sensitiveAuthorized:true},{id:'secret',source:'mind',text:'API key: sk-abcdefghijklmnopqrstuv'}];
 assert.deepEqual(authorizedContextRefs(records),[{source:'mind',id:'safe'}]);
 assert.deepEqual(authorizedContextRefs(records,{includeSensitive:true}).map(r=>r.id),['safe','sensitive']);
 assert.equal(hasContextAccess({body:{contextRefs:[{source:'external import',id:'safe'}]}},authorizedContextRefs(records)),false);
 const many=Array.from({length:30},(_,i)=>({source:'study',id:String(i),text:'A database reference '+i}));
 assert.equal(rankContext(many,'database').length,5);assert.equal(authorizedContextRefs(many).length,30);
});
