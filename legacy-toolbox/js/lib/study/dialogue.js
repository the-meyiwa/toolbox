import { contentText } from './content.js';
import { isAcknowledgment } from './teaching-state.js';

const explicitHelp = /^(?:(?:please|can you|could you|would you)\s+)?(?:explain|define|what|how|why|show me|give me|tell me|solve|derive|prove)\b/i;
const topicRequest = /^(?:i (?:want|would like|would love|need)(?: to)? (?:learn|study|understand)|(?:switch|change) (?:subject )?to|teach me|let(?:'s| us) (?:learn|study)|(?:learn|study)\b)/i;
const uncertainty = /\b(?:not sure|don['’]t (?:know|understand)|do not (?:know|understand)|no idea|confused|need (?:a )?hint)\b/i;
const livedExperience = /\b(?:when i|i (?:eat|ate|watch|watched|use|used|cook|cooked|drive|drove|play|played|work|worked|notice|noticed|see|saw|feel|felt|tried)|my (?:car|phone|food|job|work|home|family)|at (?:home|work|school))\b/i;
const termQuiz = /\b(?:define|definition of|heard of|familiar with|know (?:what|the meaning|about)|what (?:is|are) (?:a |an |the )?\w+(?:\s+\w+)?\s*\?)/i;

/** Select a conversational move BEFORE generation, from the current learner turn.
 * An experience is a reference to a learner message, not a duplicated private excerpt.
 * Content remains in the account-owned transcript and obeys its context permissions.
 */
export function dialogueTurn(state, message, events=[]) {
  const text=String(message.body?.text||'').trim();
  const acknowledgment=isAcknowledgment(text),needsHelp=uncertainty.test(text);
  const goalRequest=topicRequest.test(text)||/^i (?:want|would like|need) to know\b/i.test(text);
  const focusedGoal=goalRequest&&/\b(?:how|why|what happens|work(?:s|ing)?|happen(?:s|ing)?)\b/i.test(text);
  const explanation=(focusedGoal||explicitHelp.test(text)||/^(?:can|could|would|may) (?:i|we|you)\b/i.test(text))&&(!topicRequest.test(text)||focusedGoal);
  const currentEvents=events.filter(e=>e.session_id===message.session_id);
  const previousAnchor=state.dialogue?.anchor;
  const anchorValid=previousAnchor&&currentEvents.some(e=>e.id===previousAnchor&&e.kind==='user');
  const reasoning=/\b(?:because|so that|i think|i guess|maybe|therefore|due to|would|rather than|if .+ then)\b/i.test(text)&&text.length>=30;
  const concrete=(!topicRequest.test(text)&&livedExperience.test(text))||['direction','experience'].includes(state.pending?.kind)&&!!text&&!acknowledgment&&!needsHelp&&!/\b(?:instead|switch|new subject)\b/i.test(text)&&!text.includes('?');
  const anchor=concrete||explanation?message.id:anchorValid?previousAnchor:null;
  const redirected=topicRequest.test(text)&&!concrete&&!explanation;
  const demonstrated=(['understanding','prediction','application','transfer','reflection'].includes(state.pending?.kind)||concrete&&reasoning)&&!acknowledgment&&(!needsHelp||reasoning)&&!redirected&&!explanation;
  const alreadyExploring=!!anchor&&(state.dialogue?.move==='respond-to-reasoning'||state.dialogue?.move==='continue-learning'||state.coverage?.[state.focus]?.introduced===true);
  const move=explanation?'explain-on-request':needsHelp?'restore-support':acknowledgment?'acknowledge':demonstrated?'respond-to-reasoning':redirected||!anchor?'discover-experience':alreadyExploring?'continue-learning':'reason-from-experience';
  return {move,anchor:redirected?null:anchor,demonstrated,acknowledgment,needsHelp,
    assistance:state.assistance||'guided',priorQuestion:state.pending?.kind||null};
}

/** The model chooses the experience and content; the turn boundary is deterministic.
 * Entry cannot become a lecture, vocabulary quiz, obligatory diagram or curriculum dump.
 * Agreement cannot advance coverage; asking for an explanation remains welcome.
 */
export function enforceDialogue(lesson,turn) {
  let blocks=lesson.blocks;
  if(turn.move==='discover-experience'){
    const offered=blocks.find(b=>b.type==='question'&&b.kind==='direction'&&!termQuiz.test(b.text));
    const question=offered||{type:'question',kind:'direction',text:'Which part interests you most, or what would you like to understand?',choices:[]};
    const orientation=blocks.find(b=>b.type==='text'&&b.purpose==='orientation');
    blocks=[...(orientation?[{...orientation,text:orientation.text.slice(0,450)}]:[]),question];
  }

  const teaching={...lesson.teaching};
  if(turn.move==='discover-experience')delete teaching.focus;
  if(turn.move==='discover-experience')teaching.introduced=false;
  if(turn.move==='discover-experience'||turn.acknowledgment)delete teaching.observation;
  if(!turn.demonstrated)delete teaching.observation;
  const text=blocks.length?blocks.map(contentText).filter(Boolean).join('\n\n').slice(0,9000):lesson.text;
  return {...lesson,blocks,text,teaching};
}

export function dialogueGuidance(turn) {
  const actions={
    'discover-experience':'The subject is still broad: first return one short orientation block {type:"orientation",text:"One or two sentences in familiar language about what the subject encompasses"}, then a question block with kind:"direction" inviting the learner to choose an interest or goal. Offer a few recognizable areas without choosing for them. Do not pick an arbitrary stock lesson, quiz technical vocabulary, define the subject or dump a curriculum. Wait for their direction.',
    'reason-from-experience':'Build from the experience or goal they just shared. Explain the first idea clearly using a familiar everyday anchor (such as flowers, birds, recipes, or vehicles), and always end with one concrete follow-up question (for example, what they notice about that everyday thing, or what would happen next in the example). A concrete goal is enough to begin teaching: do not insist on an autobiographical story. Use their ordinary understanding to introduce the mechanism, then name concepts when the name is useful. Do not convert the exchange into a vocabulary quiz.',
    'continue-learning':'Respond to the current contribution, request or observation within the established experience. Provide a clear explanation, demonstration or example and always end with one concrete follow-up question to keep the conversation moving forward; do not restart an intake sequence or advance by a script. Preserve unresolved foundations.',
    'respond-to-reasoning':'Address their actual reasoning: name what follows from it, gently resolve what does not, build the next needed foundation, and end with one concrete follow-up question. Introduce a term when it names something they have already reasoned about. Choose the next move from their demonstration; abandon your previous route if needed.',
    'acknowledge':'Agreement is not evidence of understanding. Acknowledge naturally, explain or demonstrate the next concrete step, and end with one concrete follow-up question based on the current example. Keep unresolved foundations available and do not infer mastery.',
    'restore-support':'Recognize their uncertainty. Return to an observable part of the shared situation, or offer a concrete everyday example (like flowers, birds, or a familiar object) if there is none. Provide just enough help, and end with a simple, concrete follow-up question they can answer from everyday life without technical vocabulary.',
    'explain-on-request':'They supplied a specific goal or question: start teaching it now. Begin with a recognizable action or everyday anchor within that goal, build one accurate causal link at a time, and end with one concrete follow-up question (unless noQuestions is true). Introduce terminology only when it names a mechanism already made understandable. Preserve appropriate depth.',
  };
  return `\n<dialogue-move>${JSON.stringify(turn)}</dialogue-move>\n${actions[turn.move]}\nThis move is a conversational constraint, not a fixed lesson step. Preserve the knowledge map and prerequisites; approach foundations through what the learner actually notices and reasons. A familiar analogy is optional and is never evidence of understanding. Write blocks before teaching metadata, and put type before text in each block.`;
}
