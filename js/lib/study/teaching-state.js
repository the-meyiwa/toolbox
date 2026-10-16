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
export function teachingState(events,subject=''){
 const previous=[...events].reverse().find(e=>e.kind==='assistant'&&e.body?.teachingState)?.body.teachingState;
 const map=previous?.map?.id==='biology-v1'?BIOLOGY_MAP:normalizeKnowledgeMap(previous?.map)||(/\bbiolog|\blife science/i.test(subject)?BIOLOGY_MAP:null);
 return {map,focus:previous?.focus||null,coverage:previous?.coverage||{},assistance:previous?.assistance||'guided',pending:previous?.pending||null,dialogue:previous?.dialogue||null};
}
export function isAcknowledgment(text){
 const words=String(text).toLowerCase().replace(/[^a-z\s]/g,'').trim().replace(/\s+/g,' ');
 const simple=/^(?:(?:yes|yeah|yep|no|nope|ok|okay|sure|right|agree|agreed|thanks|thankyou|gotit|iagree|iunderstand|makessense|thatmakessense|soundsgood|thatsclear|nowiunderstand))+$/i.test(words.replace(/\s/g,''));
 const receipt=/^(?:i (?:think|guess) |i feel like )?(?:i understand|i get it|it makes sense|that makes sense|got it)(?: (?:it|now|that|this|all|stuff|much|better|thanks|thank you|a bit|completely|perfectly))*$/.test(words);
 return simple||receipt;
}

export function updateTeachingState(previous,proposal,message,blocks){
 const replacement=normalizeKnowledgeMap(proposal?.knowledgeMap);
 const requestedSubject=replacement&&String(message.body.text).toLowerCase().includes(replacement.subject.toLowerCase())&&/\b(?:learn|study|teach|understand)\b/i.test(message.body.text);
 const changed=!!replacement&&(/\b(instead|rather|switch|change|actually)\b/i.test(message.body.text)||requestedSubject&&replacement.subject.toLowerCase()!==previous.map?.subject?.toLowerCase());
 const map=changed?replacement:previous.map||replacement;
 const ids=new Set(map?.concepts.map(c=>c.id)||[]),coverage={...(changed?{}:previous.coverage)};
 const focus=ids.has(proposal?.focus)?proposal.focus:ids.has(previous.focus)?previous.focus:null;
 if(focus)coverage[focus]={...coverage[focus],visited:true,introduced:coverage[focus]?.introduced===true||proposal?.introduced===true};
 const observed=proposal?.observation,quote=String(observed?.quote||'').trim();
 const assessmentKinds=['understanding','prediction','application','reflection'];
 const needsHelp=/\b(i (?:do not|don't) know|i(?:'m| am) not sure|i(?:'m| am) confused|no idea|a hint)\b/i.test(message.body.text);
 const redirects=/^(?:actually|instead|can |could |please |what |why |how |which |i want |i'd like |let's |teach me |explain )/i.test(message.body.text.trim());
 const spontaneous=['direction','experience'].includes(previous.pending?.kind)&&/\b(?:because|so that|i think|i guess|maybe|therefore|due to)\b/i.test(message.body.text)&&message.body.text.length>=30;
 const canInfer=!needsHelp&&!redirects&&!message.body.text.includes('?')&&(!previous.pending?.concept||previous.pending.concept===observed?.concept)&&(assessmentKinds.includes(previous.pending?.kind)||spontaneous)&&!isAcknowledgment(message.body.text)&&quote.length>=12&&message.body.text.includes(quote)&&ids.has(observed?.concept)&&['partial','misconception','reasoned'].includes(observed?.kind);
 let assistance=needsHelp?'guided':previous.assistance;
 if(needsHelp&&ids.has(previous.pending?.concept))coverage[previous.pending.concept]={...coverage[previous.pending.concept],needsHelp:true};
 if(canInfer){
  const old=coverage[observed.concept]||{},evidence=[...(old.evidence||[]).filter(e=>e.message!==message.id),{message:message.id,kind:observed.kind,check:previous.pending.kind,fingerprint:[...quote.toLowerCase().replace(/\W/g,'')].reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,0).toString(36)}].slice(-3);
  coverage[observed.concept]={...old,understanding:observed.kind,evidence,provisional:true,needsHelp:false};
  assistance=observed.kind==='misconception'?'guided':observed.kind==='partial'?'supported':new Set(evidence.filter(e=>e.kind==='reasoned').map(e=>e.fingerprint)).size>=2&&evidence.some(e=>e.check==='application')?'independent':'supported';
 }
 const question=blocks.find(b=>b.type==='question');
 return {map:map?.id==='biology-v1'?{id:map.id}:map,focus,coverage,assistance,pending:question?{kind:question.kind||'clarification',concept:ids.has(question.concept)?question.concept:focus}:null};
}
export function restoreTeachingState(events,subject){
 const state=teachingState(events,subject);
 const last=[...events].reverse().find(e=>e.kind==='assistant'&&e.body?.teachingState)?.body.teachingState;
 if(last?.map?.id==='biology-v1')state.map=BIOLOGY_MAP;
 return state;
}
export function teachingGuidance(state,message){
 const gaps=[];const nodes=state.map?.concepts||[],seen=new Set();
 const walk=id=>{if(seen.has(id))return;seen.add(id);const node=nodes.find(c=>c.id===id);for(const p of node?.prerequisites||[]){if(state.coverage[p]?.understanding!=='reasoned')gaps.push(p);walk(p);}};if(state.focus)walk(state.focus);
 return `\n<teaching-state>${JSON.stringify({...state,pending:state.pending?{kind:state.pending.kind,concept:state.pending.concept}:null,foundationGaps:[...new Set(gaps)],remainingEssential:nodes.filter(c=>c.essential&&state.coverage[c.id]?.understanding!=='reasoned').map(c=>c.id),currentReplyIsAcknowledgment:isAcknowledgment(message.body.text)})}</teaching-state>
Wait after a meaningful question. Never supply the learner's answer or continue teaching past that question in the same turn. There is no automatic next lesson: the next user reply determines your response. If a question is pending, respond to what they actually said, including uncertainty, a question back, refusal or a new interest. An interest/experience question is not a knowledge check. Agreement, enthusiasm and saying "I understand" provide no demonstrated understanding.
The knowledge map is coverage, not a prescribed order. Follow a better entry point or abandon your initial route when their answer suggests one. Bridge missing prerequisites in plain language as they become necessary; do not pretend foundations are known. Record only concepts actually introduced. Inferred understanding is provisional, never formal mastery. To infer partial understanding, a misconception or reasoned understanding, cite a literal excerpt from THIS learner message responding to a prior understanding/prediction/application question. Do not infer from your own explanation, a click on a diagram, interests, yes/no agreement, or time spent. Fade assistance only after substantive responses; restore it if needed.
For a new subject without a map, propose a compact knowledgeMap of core concepts with prerequisite IDs, including essential foundations. Do not announce a formal curriculum or claim an entire subject is complete while essential concepts lack evidence. A learner may narrow their goal; keep other branches recorded as not yet explored rather than forcing every topic into this chat. If they explicitly change subject, propose a new map for it; earlier subject snapshots remain in lesson history. For biology, respect the supplied map and its scientific boundaries: taste and smell contribute differently to flavour; flavour does not reveal all nutrients, and digestion is not caused by tasting. The cornea and lens focus light; the retina converts light to neural signals, and the brain interprets them. There is no exclusive tongue taste-zone map.
`;
}
