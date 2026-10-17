import { teachingMethod, prerequisitePath, conceptEstimate } from './progression.js';

// The map is a coverage aid, not a fixed lesson order or a claim of mastery.
const concept=(id,title,prerequisites=[],essential=true)=>({id,title,prerequisites,essential});
export const BIOLOGY_MAP={id:'biology-v1',subject:'Biology',concepts:[
 concept('observations','Everyday observations',[],false),concept('cells','Cells as living units',['observations']),
 concept('molecules','Molecules and biological structures',['cells']),concept('membranes','Membranes and movement',['molecules']),
 concept('signals','Receptors and cell signalling',['cells','membranes']),concept('taste','Taste, smell and perception',['signals'],false),
 concept('vision','Light, eyes and perception',['signals'],false),concept('neurons','Nerves and communication',['signals']),
 concept('muscles','Muscles and force',['energy']),concept('movement','Voluntary movement and sensory feedback',['neurons','muscles'],false),concept('enzymes','Enzymes and chemical reactions',['molecules']),
 concept('nutrition','Digestion and nutrient absorption',['enzymes','membranes']),concept('energy','Cellular respiration and energy transfer',['molecules','enzymes']),
 concept('homeostasis','Homeostasis and feedback',['signals','energy']),concept('dna','DNA, genes and proteins',['molecules']),
 concept('inheritance','Cell division and inheritance',['dna']),concept('evolution','Variation, selection and evolution',['inheritance']),
 concept('ecology','Organisms, ecosystems and matter cycles',['energy','evolution']),
],sources:['https://openstax.org/details/books/biology-2e']};
const validId=v=>typeof v==='string'&&/^[a-z][a-z0-9-]{0,59}$/.test(v);
export function normalizeKnowledgeMap(raw){
 if(!raw||!Array.isArray(raw.concepts)||!raw.concepts.length||raw.concepts.length>24||JSON.stringify(raw).length>5000)return null;
 if(raw.concepts.some(c=>!c||typeof c!=='object'))return null;
 const concepts=raw.concepts.map(c=>({id:c.id,title:String(c.title||'').trim().slice(0,100),prerequisites:Array.isArray(c.prerequisites)?[...new Set(c.prerequisites)]:[],essential:c.essential!==false}));
 const ids=new Set(concepts.map(c=>c.id));
 if(ids.size!==concepts.length||concepts.some(c=>!validId(c.id)||!c.title||c.prerequisites.some(p=>!ids.has(p)||p===c.id)))return null;
 const visited=new Set(),active=new Set();
 const visit=id=>{if(active.has(id))return false;if(visited.has(id))return true;active.add(id);if(!concepts.find(c=>c.id===id).prerequisites.every(visit))return false;active.delete(id);visited.add(id);return true;};
 if(!concepts.every(c=>visit(c.id)))return null;
 return {id:'lesson-map',origin:'Tutor-proposed coverage aid; not a verified curriculum',subject:String(raw.subject||'Current subject').slice(0,100),concepts};
}
export const fingerprint=text=>[...String(text).toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')].reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,0).toString(36);
const checkKinds=['understanding','prediction','application','reflection','transfer'];
const words=text=>String(text).toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
// This is a conservative cue check, not a semantic correctness grader.
export function repeatsExplanation(answer,explanation){
 const a=words(answer),b=words(explanation);if(a.length<4||b.length<4)return false;
 const prose=b.join(' ');let copied=0;
 for(let i=0;i<a.length-3;i++)if(prose.includes(a.slice(i,i+4).join(' ')))copied+=1;
 return copied/Math.max(1,a.length-3)>.55;
}
function cuedRecall(answer,explanation,pending){
 if(!['understanding','reflection'].includes(pending?.kind)||!explanation)return false;
 // Close paraphrases of just-explained facts remain recall. Reasoning in a genuinely
 // new situation is evaluated through a separate checkpoint, never this overlap score.
 const stop=new Set('the a an is are was were be to of and or in into it its that this as at for with from'.split(' '));
 const terms=t=>new Set(words(t).filter(w=>w.length>2&&!stop.has(w)).map(w=>w.slice(0,5)));
 const a=terms(answer),b=terms(explanation);
 return a.size>=3&&[...a].filter(w=>b.has(w)).length/a.size>=.6;
}
function pendingQuestion(blocks,focus,checkpoint=null){
 const q=blocks?.find(b=>b.type==='question');
 return q?{kind:q.kind||'clarification',concept:q.concept||focus,checkpoint,prompt:fingerprint(q.text),novelContext:q.kind==='transfer'||q.novelContext===true,...(q.diagnostic?{diagnostic:{target:q.diagnostic.target,task:q.diagnostic.task}}:{})}:null;
}
export function teachingState(events,subject=''){
 const latest=[...events].reverse().find(e=>e.kind==='assistant'&&e.body?.teachingState);
 const previous=latest?.body.teachingState;
 const map=previous?.map?.id==='biology-v1'?BIOLOGY_MAP:normalizeKnowledgeMap(previous?.map)||(/\bbiolog|\blife science/i.test(subject)?BIOLOGY_MAP:null);
 const ids=new Set(map?.concepts.map(c=>c.id)||[]),coverage={};
 // Old snapshots retain exposure, but unsupported legacy mastery is never promoted.
 for(const [id,raw] of Object.entries(previous?.coverage||{})){
  if(!ids.has(id)||!raw||typeof raw!=='object')continue;
  const evidence=(Array.isArray(raw.evidence)?raw.evidence:[]).filter(e=>{
   if(!e||typeof e!=='object')return false;
   const userIndex=events.findIndex(m=>m.id===e.message&&m.kind==='user');
   const checkIndex=events.findIndex(m=>m.id===e.checkpoint&&m.kind==='assistant');
   const q=checkIndex>=0?events[checkIndex].body?.lessonBlocks?.find(b=>b.type==='question'):null;
   return previous.version===2&&userIndex<events.indexOf(latest)&&userIndex>checkIndex&&checkIndex>=0&&q&&[...checkKinds,'direction','experience'].includes(q.kind)&&q.kind===e.check&&fingerprint(q.text)===e.prompt&&(e.novelContext!==true||q.kind==='transfer'||q.novelContext===true)&&(!q.concept||q.concept===id)&&typeof e.fingerprint==='string'&&['reasoned','partial','misconception','recall'].includes(e.kind);
  }).map(e=>{
   const answer=events.find(m=>m.id===e.message&&m.kind==='user');
   const checkpoint=events.find(m=>m.id===e.checkpoint&&m.kind==='assistant');
   const method=teachingMethod(checkpoint?.body.teachingState?.instruction?.method);
   // Dates come from persisted events, never a generated snapshot or import.
   const at=Number.isFinite(Date.parse(answer?.at))?new Date(answer.at).toISOString():null;
   return {...e,at,method};
  }).slice(-5);
  coverage[id]={visited:raw.visited===true,introduced:raw.introduced===true,evidence,helpMessage:raw.helpMessage,needsHelp:evidence.at(-1)?.kind==='partial'||raw.needsHelp===true&&events.some(e=>e.kind==='user'&&e.id===raw.helpMessage)};
  const helpIndex=events.findIndex(e=>e.kind==='user'&&e.id===raw.helpMessage),helpCheckpoint=events.findIndex(e=>e.kind==='assistant'&&e.id===raw.helpCheckpoint);
  if(coverage[id].needsHelp&&helpCheckpoint>=0&&helpIndex>helpCheckpoint&&needsLearningHelp(events[helpIndex].body?.text)&&events[helpCheckpoint].body.teachingState?.focus===id){
   coverage[id].helpCheckpoint=raw.helpCheckpoint;
   coverage[id].helpMethod=teachingMethod(events[helpCheckpoint].body.teachingState?.instruction?.method);
  }
  if(evidence.length){coverage[id].understanding=evidence.at(-1).kind;coverage[id].provisional=true;coverage[id].misconception=evidence.some(e=>e.kind==='misconception')&&!evidence.some(e=>e.kind==='reasoned'&&e.novelContext===true&&evidence.indexOf(e)>evidence.map(x=>x.kind).lastIndexOf('misconception'));}
 }
 const focus=ids.has(previous?.focus)?previous.focus:null;
 const pending=latest?.body.lessonBlocks?pendingQuestion(latest.body.lessonBlocks,focus,latest.id):previous?.pending?{kind:previous.pending.kind,concept:previous.pending.concept}:null;
 const assistance=supportLevel(coverage[focus],previous?.assistance==='guided');
 const method=teachingMethod(previous?.instruction?.method);
 const instruction=method?{method,concept:focus,checkpoint:latest.id}:null;
 const savedBridge=previous?.bridge;
 const bridge=savedBridge&&prerequisitePath(map,savedBridge.target,savedBridge.prerequisite)&&
  events.some(e=>e.id===savedBridge.message&&e.kind==='user')&&[savedBridge.target,savedBridge.prerequisite].includes(focus)
  ?{target:savedBridge.target,prerequisite:savedBridge.prerequisite,message:savedBridge.message}:null;
 return {version:2,map,focus,coverage,assistance,pending,instruction,bridge,dialogue:previous?.dialogue||null,curriculum:previous?.curriculum||null,contextRefs:latest?.body.contextRefs||[]};
}
function boundedEvidence(evidence){
 const lastWrong=evidence.map(e=>e.kind).lastIndexOf('misconception');
 const unresolved=lastWrong>=0&&!evidence.some((e,i)=>i>lastWrong&&e.kind==='reasoned'&&e.novelContext===true);
 const recent=evidence.slice(-5);
 return unresolved&&!recent.includes(evidence[lastWrong])?[evidence[lastWrong],...evidence.slice(-4)]:recent;
}
function supportLevel(entry,needsHelp=false){
 if(needsHelp||entry?.needsHelp||entry?.misconception)return 'guided';
 const evidence=entry?.evidence||[],lastWrong=evidence.map(e=>e.kind).lastIndexOf('misconception');
 const reasoned=evidence.filter((e,i)=>i>lastWrong&&e.kind==='reasoned');
 const distinct=new Set(reasoned.map(e=>e.fingerprint)).size>=2&&new Set(reasoned.map(e=>e.prompt||e.message)).size>=2;
 return distinct&&reasoned.some(e=>e.novelContext===true)?'independent':reasoned.length?'supported':'guided';
}
export function isAcknowledgment(text){
 const words=String(text).toLowerCase().replace(/[^a-z\s]/g,'').trim().replace(/\s+/g,' ');
 const simple=/^(?:(?:yes|yeah|yep|no|nope|ok|okay|sure|right|agree|agreed|thanks|thankyou|gotit|iagree|iunderstand|makessense|thatmakessense|soundsgood|thatsclear|nowiunderstand))+$/i.test(words.replace(/\s/g,''));
 const receipt=/^(?:i (?:think|guess) |i feel like )?(?:i understand|i get it|it makes sense|that makes sense|got it)(?: (?:it|now|that|this|all|stuff|much|better|thanks|thank you|a bit|completely|perfectly))*$/.test(words);
 return simple||receipt;
}

export const needsLearningHelp=text=>/\b(?:not sure|don['’]t (?:know|understand)|do not (?:know|understand)|confused|no idea|(?:a )?hint)\b/i.test(text);

// Generation and persistence share this evidence boundary. A model interpretation
// remains provisional; only its grounding and eligibility are checked here.
export function interpretLearnerObservation(previous,observed,message,{map=previous.map,explanation=''}={}){
 const text=String(message.body?.text||''),quote=String(observed?.quote||'').trim();
 const ids=new Set(map?.concepts?.map(c=>c.id)||[]);
 const redirects=/^(?:continue\b|resume\b|move on\b|skip\b|stop asking\b|instead|can |could |please |what |why |how |which |i want |i'd like |let's |teach me |explain )/i.test(text.trim());
 const reasoning=/\b(?:because|so that|i think|i guess|maybe|therefore|due to|would|rather than)\b/i.test(text)&&text.length>=30;
 const spontaneous=['direction','experience'].includes(previous.pending?.kind)&&reasoning;
 const selfReport=/^i (?:already |really |definitely )?(?:know|understand|am familiar|have experience|have built|have studied)\b/i.test(text)&&!/\b(?:because|therefore|so that|if .+ then)\b/i.test(text);
 if(!observed||selfReport||redirects||text.includes('?')||isAcknowledgment(text)||quote.length<12||!text.includes(quote)||!ids.has(observed.concept)||!['partial','misconception','reasoned'].includes(observed.kind))return null;
 if(previous.pending?.concept&&previous.pending.concept!==observed.concept)return null;
 if(!checkKinds.includes(previous.pending?.kind)&&!spontaneous)return null;
 // "I don't know" establishes a need for support, not a diagnosis of a misconception.
 // A hesitant substantive attempt can still expose partial understanding.
 if(needsLearningHelp(text)&&!(reasoning&&observed.kind==='partial'&&words(quote).length>=5&&/\b(?:because|so that|i think|i guess|maybe|therefore|due to|would|rather than)\b/i.test(quote)))return null;
 const kind=observed.kind==='reasoned'&&(repeatsExplanation(text,explanation)||cuedRecall(text,explanation,previous.pending))?'recall':observed.kind;
 return {concept:observed.concept,kind,quote};
}

export function updateTeachingState(previous,proposal,message,blocks,{checkpoint=null,explanation='',experienceRef=null,decision=null}={}){
 const text=String(message.body?.text||''),replacement=normalizeKnowledgeMap(proposal?.knowledgeMap);
 const requestedSubject=replacement&&text.toLowerCase().includes(replacement.subject.toLowerCase())&&/\b(?:learn|study|teach|understand)\b/i.test(text);
 const changed=!!replacement&&(/\b(instead|rather|switch|change)\b/i.test(text)||requestedSubject&&replacement.subject.toLowerCase()!==previous.map?.subject?.toLowerCase());
 const map=changed?replacement:previous.map||replacement;
 const ids=new Set(map?.concepts.map(c=>c.id)||[]),coverage=structuredClone(changed?{}:previous.coverage||{});
 let focus=ids.has(proposal?.focus)?proposal.focus:ids.has(previous.focus)?previous.focus:null;
 const explained=proposal?.introduced===true&&blocks.some(b=>b.type!=='question'&&b.purpose!=='orientation');
 if(focus)coverage[focus]={...coverage[focus],visited:true,introduced:coverage[focus]?.introduced===true||explained};
 const needsHelp=needsLearningHelp(text);
 const helpConcept=previous.pending?.concept||previous.focus;
 if(needsHelp&&ids.has(helpConcept))coverage[helpConcept]={...coverage[helpConcept],needsHelp:true,helpMessage:message.id,helpCheckpoint:previous.pending?.checkpoint||previous.instruction?.checkpoint||null,helpMethod:teachingMethod(previous.instruction?.method)};
 const observed=changed?null:interpretLearnerObservation(previous,proposal?.observation,message,{map,explanation});
 if(observed){
  const old=coverage[observed.concept]||{},evidence=[...(old.evidence||[]).filter(e=>e.message!==message.id),{message:message.id,kind:observed.kind,check:previous.pending.kind,checkpoint:previous.pending.checkpoint||null,prompt:previous.pending.prompt||null,novelContext:observed.kind==='reasoned'&&previous.pending.novelContext===true,fingerprint:fingerprint(observed.quote),at:Number.isFinite(Date.parse(message.at))?new Date(message.at).toISOString():null,method:teachingMethod(previous.instruction?.method)}];
  const retained=boundedEvidence(evidence);
  const lastWrong=evidence.map(e=>e.kind).lastIndexOf('misconception');
  const misconception=observed.kind==='misconception'||(old.misconception===true||lastWrong>=0)&&!evidence.some((e,i)=>i>lastWrong&&e.kind==='reasoned'&&e.novelContext);
  coverage[observed.concept]={...old,understanding:observed.kind,evidence:retained,provisional:true,needsHelp:observed.kind==='partial',misconception};
 }
 const curriculum=previous.curriculum?{...previous.curriculum,coverage:{...previous.curriculum.coverage}}:null;
 if(curriculum)for(const id of (Array.isArray(proposal?.addressedOutcomes)?proposal.addressedOutcomes:[]))if(curriculum.outcomeIds.includes(id)&&explained)curriculum.coverage[id]={addressed:true};
 let bridge=changed?null:previous.bridge||null;
 const offered=proposal?.bridge;
 const prerequisite=map?.concepts.find(c=>c.id===offered?.prerequisite);
 // A brief bridge requires a known dependency AND relevant learner evidence or
 // an explicit request. Unknown prerequisites alone never force remediation.
 const explicitPrerequisite=prerequisite&&[prerequisite.id.replaceAll('-',' '),prerequisite.title].some(label=>text.toLowerCase().includes(label.toLowerCase()));
 const gap=coverage[offered?.prerequisite];
 if(!changed&&offered?.target===previous.focus&&focus===offered.prerequisite&&prerequisitePath(map,offered.target,offered.prerequisite)&&
   (gap?.needsHelp||gap?.misconception||explicitPrerequisite&&(needsHelp||/\b(?:explain|teach|show|learn)\b/i.test(text))))bridge={target:offered.target,prerequisite:offered.prerequisite,message:message.id};
 if(bridge&&(decision==='return-to-goal'||focus===bridge.target)){
  focus=bridge.target;bridge=null;
 }
 if(bridge&&![bridge.target,bridge.prerequisite].includes(focus))bridge=null;
 const method=teachingMethod(proposal?.method);
 const next={version:2,map:map?.id==='biology-v1'?{id:map.id}:map,focus,coverage,pending:pendingQuestion(blocks,focus,checkpoint),curriculum,bridge,instruction:method?{method,concept:focus,checkpoint}:null,dialogue:{...previous.dialogue,experiences:[...(previous.dialogue?.experiences||[]),...(experienceRef?[experienceRef]:[])].slice(-3)}};
 compactEvidence(next);
 return {...next,assistance:supportLevel(coverage[focus],needsHelp)};
}
// Keep the active state below the existing event-body budget. Older turn snapshots
// remain in the transcript; uncertainty is preferable to retaining oversized claims.
function compactEvidence(state){
 while(JSON.stringify(state).length>14000){
  const candidates=Object.entries(state.coverage).filter(([,c])=>c.evidence?.length>1).sort(([a],[b])=>Number(a===state.focus)-Number(b===state.focus));
  if(!candidates.length)break;
  const entry=candidates[0][1],lastWrong=entry.evidence.map(e=>e.kind).lastIndexOf('misconception');
  const protectedEvidence=entry.misconception?entry.evidence[lastWrong]:null;
  let remove=entry.evidence.findIndex((e,i)=>e!==protectedEvidence&&i<entry.evidence.length-1);
  if(remove<0)remove=entry.evidence.findIndex(e=>e!==protectedEvidence);
  if(remove<0)break;
  entry.evidence.splice(remove,1);
  entry.understanding=entry.evidence.at(-1).kind;
 }
}
export function restoreTeachingState(events,subject){return teachingState(events,subject);}
export function teachingGuidance(state,message){
 const gaps=[];const nodes=state.map?.concepts||[],seen=new Set();
 const walk=id=>{if(seen.has(id))return;seen.add(id);const node=nodes.find(c=>c.id===id);for(const p of node?.prerequisites||[]){if(state.coverage[p]?.understanding!=='reasoned')gaps.push(p);walk(p);}};if(state.focus)walk(state.focus);
 return `\n<teaching-state>${JSON.stringify({...state,pending:state.pending?{kind:state.pending.kind,concept:state.pending.concept,novelContext:state.pending.novelContext,diagnostic:state.pending.diagnostic}:null,estimates:Object.fromEntries(Object.entries(state.coverage||{}).map(([id,entry])=>[id,conceptEstimate(entry)])),foundationGaps:[...new Set(gaps)],remainingEssential:nodes.filter(c=>c.essential&&state.coverage[c.id]?.understanding!=='reasoned').map(c=>c.id),currentReplyIsAcknowledgment:isAcknowledgment(message.body.text)})}</teaching-state>
Wait after a meaningful question. Never supply the learner's answer or continue teaching past that question in the same turn. There is no automatic next lesson: the next user reply determines your response. If a question is pending, respond to what they actually said, including uncertainty, a question back, refusal or a new interest. An interest/experience question is not a knowledge check. Agreement, enthusiasm and saying "I understand" provide no demonstrated understanding.
The knowledge map is coverage, not a prescribed order. Follow a better entry point or abandon your initial route when their answer suggests one. Bridge missing prerequisites in plain language as they become necessary; do not pretend foundations are known. Record only concepts actually introduced. Inferred understanding is provisional, never formal mastery. To infer partial understanding, a misconception or reasoned understanding, cite a literal excerpt from THIS learner message responding to a prior understanding/prediction/application/transfer question. A confident mistake is still a misconception. Repeating a just-provided answer counts only as recall, not durable understanding. Resolve misconceptions through reasoning in a new context. For genuine transfer use a question with kind:"transfer", or kind:"application" and novelContext:true only when the situation changes and the answer was not supplied. Do not fabricate novelty. Maintain unresolved misconceptions and avoid claiming they disappeared after a copied correction. Do not infer from your own explanation, a click on a diagram, interests, yes/no agreement, or time spent. Fade assistance only after substantive responses; restore it if needed.
For a new subject without a map, propose a compact knowledgeMap of core concepts with prerequisite IDs, including essential foundations. Do not announce a formal curriculum or claim an entire subject is complete while essential concepts lack evidence. A learner may narrow their goal; keep other branches recorded as not yet explored rather than forcing every topic into this chat. If they explicitly change subject, propose a new map for it; earlier subject snapshots remain in lesson history. For biology, respect the supplied map and its scientific boundaries: taste and smell contribute differently to flavour; flavour does not reveal all nutrients, and digestion is not caused by tasting. The cornea and lens focus light; the retina converts light to neural signals, and the brain interprets them. There is no exclusive tongue taste-zone map.
`;
}
