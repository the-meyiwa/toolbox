import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { units } from '../study-content/software-engineering/authoring.mjs';
import { followups } from '../study-content/software-engineering/followups.mjs';
import { validateCurriculum } from '../js/lib/study/curriculum-schema.js';
const root = new URL('../study-content/software-engineering/', import.meta.url);
const bundle=JSON.parse(await readFile(new URL('curriculum.json',root),'utf8'));
const refs = {
  javascript:{title:'MDN JavaScript Guide',url:'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide'},
  python:{title:'Python tutorial',url:'https://docs.python.org/3/tutorial/'},
  sql:{title:'SQLite SQL language reference',url:'https://www.sqlite.org/lang.html'},
  ai:{title:'Poole and Mackworth: Artificial Intelligence, Foundations of Computational Agents, third edition',url:'https://artint.info/3e/html/ArtInt3e.html'},
};
for(const c of bundle.courses) {c.modules=[];c.contentStatus='needs_review';delete c.supplementaryObjectives;}
const lessons=[];
for(const u of units) {
 const c=bundle.courses.find(c=>c.code===u.course);
 if(!c)throw Error(`Unknown course ${u.course}`);
 const id=`${c.id}-${u.slug}`, moduleId=`${c.id}-foundations`;
 if(!c.modules.length)c.modules.push({id:moduleId,title:'Foundations and applied reasoning',lessons:[]});
 const indices=u.objectives;
 let objectiveIds=indices.map(i=>`${c.id}-o${i}`);
 if(!objectiveIds.length) {
  const number=(c.supplementaryObjectives||[]).length+1;
  const objective={id:`${c.id}-s${number}`,text:`Explain and apply ${u.title.toLowerCase()}.`,origin:'original'};
  (c.supplementaryObjectives||=[]).push(objective);objectiveIds=[objective.id];
 }
 const followup=followups[u.slug];if(!followup)throw Error(`Missing second check ${u.slug}`);
 const l={id,courseId:c.id,moduleId,title:u.title,status:'published',origin:'original',author:'Toolbox original educational material',coverageNote:'Foundation coverage. This is not a complete course or official institutional lesson.',objectiveIds,
  sections:[{id:'background',title:'Start with the problem',body:u.background},{id:'mechanism',title:'Why it works',body:u.concept},{id:'application',title:'Apply and check the reasoning',body:u.application}],
  workedExamples:[{title:'Work through a concrete case',explanation:u.example,...(u.code?{code:u.code}:{})}],
  misconceptions:[u.misconception],
  activities:[{id:`${id}-practice`,type:'reasoning',title:'Apply it yourself',prompt:u.practice,rubric:'State assumptions, show your intermediate reasoning, test a boundary or counterexample, and connect the result to the stated objective.'}],
  questions:[{id:`${id}-check`,type:'mcq',prompt:u.prompt,choices:u.choices,answer:u.answer,feedback:u.feedback,objectiveIds:[objectiveIds[0]]},
   {id:`${id}-transfer`,type:'exact',prompt:followup[0],accepted:followup[1],feedback:followup[2],objectiveIds:[objectiveIds[0]]},
   {id:`${id}-reason`,type:'reasoning',prompt:u.practice,feedback:'This is an open-ended exercise. Compare your reasoning with the criteria; no deterministic correctness or mastery is awarded for this response.',rubric:['State the relevant assumptions and constraints.','Show the intermediate steps and justify the result.','Test a boundary or alternative and explain what it shows.'],objectiveIds}],
  relatedCourses:[],references:[{title:`Babcock bulletin: ${c.code} table entry, page ${c.provenance.page}`,url:bundle.sources[0].url+`#page=${c.provenance.page}`},...(u.course==='CSC309'?[refs.ai]:u.code?[refs[u.language]]:[])],
 };
 if(u.code)l.activities.unshift({id:`${id}-code`,type:'code',title:'Experiment with the example',prompt:'Predict the output before running. Change one assumption or input, rerun it, and explain any difference.',language:u.language,code:u.code});
 c.modules[0].lessons.push({id,title:l.title,file:`lessons/${id}.json`,objectiveIds,questions:l.questions.map(q=>({id:q.id,objectiveIds:q.objectiveIds}))});
 c.contentStatus='partial';lessons.push(l);
}
const related={COS201:['COS202','CSC301'],COS202:['SEN301','SEN306'],SEN201:['INS204','SEN304'],CSC203:['CSC401','CSC309'],CSC301:['CSC401','CSC309'],CSC308:['IFT212','BU-CSC307'],CSC309:['CSC301','BU-COS325','CSC203'], 'BU-CSC333':['INS204','BU-SEN303'], 'BU-COS325':['CSC309','BU-SEN303'],SEN301:['COS202','SEN410'],SEN304:['SEN306','SEN401'],SEN410:['SEN301','IFT410'],'BU-SEN406':['CSC203','SEN304']};
for(const l of lessons){const c=bundle.courses.find(c=>c.id===l.courseId);l.relatedCourses=(related[c.code]||[]).map(code=>bundle.courses.find(c=>c.code===code)?.id).filter(Boolean);}
const trace=(id,title,prompt,states)=>({id,type:'trace',title,prompt,steps:states.map(([title,state,explanation])=>({title,state,explanation}))});
lessons.find(l=>l.id==='csc309-search-frontiers').activities.unshift(trace('bfs-frontier','Trace a breadth-first frontier','Predict which node is removed next. Edges: S→A,B; A→G; B→G. Children are considered alphabetically.',[
 ['Initial frontier',{frontier:['S'],visited:['S']},'The initial state is discovered and queued.'],['Expand S',{frontier:['A','B'],visited:['S','A','B']},'Append both successors in the stated order.'],['Expand A',{frontier:['B','G'],visited:['S','A','B','G']},'G is appended after B, preserving depth order.'],['Expand B',{frontier:['G'],visited:['S','A','B','G']},'G is already discovered, so it is not added twice.'],['Goal reached',{path:['S','A','G'],frontier:[]},'This is a shortest-edge path under the stated unweighted assumptions.']
]));
lessons.find(l=>l.id==='csc308-scheduling-and-wait').activities.unshift(trace('fcfs-timeline','Trace FCFS scheduling','All jobs arrive at zero. Switching overhead is ignored. Predict each start and finish.',[
 ['Start A',{running:'A',time:0,ready:['B','C']},'A arrived first under the stated tie-breaking order.'],['A completes',{completed:['A'],time:5,running:'B'},'B has waited five units.'],['B completes',{completed:['A','B'],time:7,running:'C'},'C has waited seven units.'],['All complete',{time:8,waiting:[0,5,7],averageWaiting:4},'The individual waiting times sum to twelve.']
]));
lessons.find(l=>l.id==='mth201-derivatives-and-taylor').activities.unshift({id:'tangent-plot',type:'plot',title:'Compare a curve and its local approximation',prompt:'Plot x^2 and its tangent 9+6*(x-3). Zoom near x=3, then move farther away and explain the approximation error.',expression:'x^2',compare:'9+6*(x-3)'});
for(const id of ['sen301-responsibilities-and-uml','ins204-model-the-problem','bu-csc333-entities-and-keys'])lessons.find(l=>l.id===id).activities.push({id:id+'-diagram',type:'tool',tool:'uml-diagram',kind:'uml',title:'Model the relationships',prompt:'Open the existing Toolbox UML Diagram editor. Extend the model with a registration entity, explicit keys and a duplicate-registration rule. Rendering may need its diagram engine on first use; the textual model remains a usable fallback.',text:'classDiagram\n  class Student {\n    +id\n    +name\n  }\n  class Offering {\n    +id\n    +capacity\n  }\n  Student "many" --> "many" Offering : requests registration'});
// Published lessons are substantive; the course completeness flag remains partial.
const materialRecord=JSON.parse(await readFile(new URL('user-materials.json',root),'utf8'));
bundle.userMaterialNotes=materialRecord.notes;
bundle.userMaterialManifestSha256=createHash('sha256').update(JSON.stringify(materialRecord)).digest('hex');
const ml=bundle.courses.find(c=>c.code==='BU-COS325');ml.searchAliases=['BU-CSC325'];
const mlNote='User-supplied class summaries use BU-CSC325; the institutional table uses BU-COS325. The alternate label is searchable but is not an official code correction.';
if(!ml.discrepancies.includes(mlNote))ml.discrepancies.push(mlNote);
const errors=validateCurriculum(bundle,lessons);if(errors.length)throw Error(errors.join('\n'));
await mkdir(new URL('lessons/',root),{recursive:true});
for(const l of lessons)await writeFile(new URL(`lessons/${l.id}.json`,root),JSON.stringify(l,null,2)+'\n');
await writeFile(new URL('curriculum.json',root),JSON.stringify(bundle,null,2)+'\n');
console.log(JSON.stringify({courses:bundle.courses.length,coursesWithFoundations:bundle.courses.filter(c=>c.modules.length).length,lessons:lessons.length,completeCourses:0,contentSha256:createHash('sha256').update(JSON.stringify(lessons)).digest('hex')}));
