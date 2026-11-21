import { normalizeContent, contentText, CONTENT_INSTRUCTIONS } from './content.js';
import { normalizeVisual, VISUAL_INSTRUCTIONS } from './visual-spec.js';
// Lesson presentation and reply references. Database objective IDs remain unchanged.
export const LESSON_OPENING = 'What would you like to learn?';

// The database seed remains for legacy sessions. A selected-course action supplies
// the goal, so its session must not show or send the generic intake greeting.
export function conversationEvents(events){
 const courseSessions=new Set(events.filter(e=>e.kind==='user'&&e.body?.courseSelection).map(e=>e.session_id));
 return events.filter(e=>!(e.kind==='assistant'&&e.id===e.session_id&&courseSessions.has(e.session_id)));
}

export function lessonText(event) {
  return event.id === event.session_id && event.kind === 'assistant'
    ? LESSON_OPENING : String(event.body?.text || '');
}

export function quotedMessage(events, session, messageId) {
  const message = events.find(e => e.id === messageId && e.session_id === session && e.kind === 'assistant');
  return message ? { id: message.id, text: lessonText(message).slice(0, 600) } : null;
}

export function lessonProgress(data) {
  const results = data.assessments.flatMap(a => ['evaluated', 'reviewed'].includes(a.state) ? a.results : []);
  const checked = results.filter(r => typeof r.correct === 'boolean');
  return { sessions: data.sessions.length, answered: checked.length, correct: checked.filter(r => r.correct).length };
}

const short = (value, limit) => String(value || '').trim().slice(0, limit);

const diagnosticTasks=new Set(['predict','explain','compare','investigate','solve']);
function diagnosticIntent(raw){
 if(!raw||typeof raw!=='object'||!diagnosticTasks.has(raw.task)||!raw.target||!raw.reveals||!raw.accessible||!Array.isArray(raw.alternatives)||raw.alternatives.length<2)return null;
 const alternatives=raw.alternatives.slice(0,3).map(v=>short(v,160)).filter(Boolean);
 if(new Set(alternatives).size<2)return null;
 return {target:short(raw.target,60),task:raw.task,reveals:short(raw.reveals,180),accessible:short(raw.accessible,180),alternatives};
}

function questionIndex(text) {
  const prose=text.replace(/```[\s\S]*?```|`[^`]*`|\[[^\]]*\]\([^)]*\)/g,match=>' '.repeat(match.length));
  return prose.search(/\?(?=\s|$|[”"'])/);
}

/** A model draws only declarative content; no generated code is executed. */
export function parseLessonReply(raw) {
  const source = String(raw || '').trim().slice(0, 64000);
  let parsed;
  try { parsed = JSON.parse(source.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')); } catch { /* Existing Markdown replies remain valid. */ }
  if (!Array.isArray(parsed?.blocks)) {
    if ((parsed && typeof parsed === 'object') || /^\{\s*"/.test(source) || /^```json/i.test(source)) throw new Error('The lesson reply could not be displayed. Please try the reply again.');
    const questionAt=questionIndex(source);
    if(questionAt>=8){const text=source.slice(0,questionAt+1);return {text,blocks:[{type:'question',text,choices:[],kind:'clarification'}]};}
    return { text: source.slice(0, 24000), blocks: [] };
  }
  const blocks = [];
  for (const block of parsed.blocks.slice(0, 8)) {
    if (!block || typeof block !== 'object') continue;
    if (['text','orientation'].includes(block.type) && block.text) {
      const text = short(block.text, 3500);
      // A model must not ask and then answer its own learner question in one turn.
      const questionAt=questionIndex(text);
      if(questionAt>=8){const boundary=Math.max(text.lastIndexOf('\n\n',questionAt),text.lastIndexOf('. ',questionAt));const start=boundary<0?0:boundary+2;const lead=text.slice(0,start).trim();if(lead)blocks.push({type:'text',text:lead});blocks.push({type:'question',text:text.slice(start,questionAt+1),choices:[],kind:'clarification'});break;}
      blocks.push({ type: 'text', text, ...(block.type==='orientation'?{purpose:'orientation'}:{}) });
    }
    if (block.type === 'illustration' && block.svg && block.description) blocks.push({ type: 'illustration', title: short(block.title, 120), description: short(block.description, 700), svg: short(block.svg, 14000),parts:Array.isArray(block.parts)?block.parts.slice(0,12).filter(p=>p&&/^[a-z][a-z0-9-]{0,39}$/.test(p.id)&&p.label&&p.description).map(p=>({id:p.id,label:short(p.label,80),description:short(p.description,700)})):[] });
    if (block.type === 'table' && Array.isArray(block.columns) && Array.isArray(block.rows)) {
      const columns = block.columns.slice(0, 4).map(v => short(v, 100));
      if (columns.length) blocks.push({ type: 'table', title: short(block.title, 120), columns, rows: block.rows.filter(Array.isArray).slice(0, 8).map(row => columns.map((_, i) => short(row[i], 400))) });
    }
    const content=normalizeContent(block);if(content)blocks.push(content);
    const visual=normalizeVisual(block);if(visual)blocks.push(visual);
    if (block.type === 'question' && block.text) {
      const answerType = String(block.answerType || block.questionType || '').toLowerCase();
      const typed = ['multi','boolean','numeric','short','ordering'].includes(answerType) ? {
        answerType,
        ...(Array.isArray(block.options) ? { options: block.options.slice(0, 8).map(v => short(typeof v === 'string' ? v : (v?.label ?? v?.text ?? v?.value ?? ''), 180)).filter(Boolean) } : {}),
        ...(block.answer !== undefined ? { answer: typeof block.answer === 'number' || typeof block.answer === 'boolean' || typeof block.answer === 'string' ? block.answer : Array.isArray(block.answer) ? block.answer.slice(0, 8).map(v => (typeof v === 'number' || typeof v === 'string') ? short(v, 120) : '') : undefined } : {}),
        ...(Number.isFinite(Number(block.tolerance)) ? { tolerance: Math.abs(Number(block.tolerance)) } : {}),
        ...(block.unit ? { unit: short(block.unit, 20) } : {}),
        ...(Array.isArray(block.alternatives) ? { alternatives: block.alternatives.slice(0, 6).map(v => short(v, 120)).filter(Boolean) } : {}),
      } : {};
      blocks.push({ type: 'question', text: short(block.text, 700), choices: Array.isArray(block.choices) ? block.choices.slice(0, 4).map(v => short(v, 180)).filter(Boolean) : [], ...typed, kind:['direction','experience','understanding','prediction','application','transfer','reflection','clarification'].includes(block.kind)?block.kind:'clarification', concept:short(block.concept,60), ...(diagnosticIntent(block.diagnostic)?{diagnostic:diagnosticIntent(block.diagnostic)}:{}), ...(block.novelContext===true?{novelContext:true}:{}), ...(block.answerQuote?{answerQuote:short(block.answerQuote,500)}:{}) });
      break;
    }
  }
  const text = blocks.map(contentText).join('\n\n').slice(0,9000);
  // Bound normalized content without silently dropping explanatory paragraphs.
  const fitted=fitLessonBody({text,lessonBlocks:blocks},{budget:19000});
  if (!text.trim()) throw new Error('The tutor returned an empty lesson. Please try the reply again.');
  return { text, blocks:fitted.lessonBlocks, ...(parsed.teaching && typeof parsed.teaching==='object'?{teaching:parsed.teaching}:{}) };
}

// Preserve the explanation and checkpoint when fitting the existing event limit.
// A large visual can use its accessible description; never delete prose until
// only an unexplained question remains. No provider regeneration is attempted.
export function fitLessonBody(body,{budget=29000}={}){
 const fitted={...body,lessonBlocks:[...body.lessonBlocks]};
 const size=()=>JSON.stringify(fitted).length;
 if(size()<=budget)return fitted;
 const replacements=fitted.lessonBlocks.map((block,index)=>({index,block,replacement:{type:'text',text:contentText(block)}}))
  .filter(({block,replacement})=>!['text','question','assessment'].includes(block.type)&&replacement.text&&JSON.stringify(replacement).length<JSON.stringify(block).length)
  .sort((a,b)=>JSON.stringify(b.block).length-JSON.stringify(a.block).length);
 for(const {index,replacement} of replacements){
  fitted.lessonBlocks[index]=replacement;
  if(size()<=budget)return fitted;
 }
 throw new Error('The tutor reply is too large to save without losing teaching content. Your message is saved; try the reply again.');
}

export const LESSON_RESPONSE_INSTRUCTIONS = `
Teach through friendly, simple conversation and active participation. The interface calls these lessons, never learning objectives. An unbound lesson begins with "What would you like to learn?" A course selection already supplies the goal and starts teaching immediately. Respond to that selection or the learner's answer; never repeat that greeting or require an intake form.
Teaching progression: start with relevance, establish understanding, build the foundations, and progressively remove assistance. Use a familiar connection where helpful and discover understanding through the learner’s contributions. When existing evidence already supports a foundation, build on it. Fill prerequisite gaps before increasing difficulty. Select a worked example, reasoning check, experiment, correction, summary or independent application according to the evidence; these are alternatives, not mandatory sequential steps. Gradually fade prompts, hints and ready-made choices; invite them to explain, decide or try without you supplying the next step. Adapt support to what they demonstrate, never to conversation length. If they struggle, restore just enough help and try again without judgment. Keep explanations available when requested rather than withholding help to force independence.
For an unbound subject with no selected course, begin teaching at once. Do not give an orientation tour, a definition, or a choice of where to start: a person who names a topic has already told you what to teach, and asking them to choose a route delegates the one decision you are there to make. Start from the most elementary true version of it, in the words a curious five year old would use: one concrete thing they have met in ordinary life, one idea, one short turn. Name the technical term only after the idea it names is already understood. Raise the level as they demonstrate they can take it, never before. A concrete question merits an explanation. A selected course or Course basics already expresses the scope, not beginner status. Use authorized evidence and the documented objectives to choose a meaningful starting explanation, demonstration or reasoning opportunity. Do not require another topic choice or a diagnostic question. Discover the ordinary understanding they already use, including knowledge they cannot formally name. Diagnose primarily through what they explain, predict, compare, investigate or solve in a concrete accessible situation. Do not default to asking what they know, which prerequisites they lack, or what feels unfamiliar. A situation may be observed, practical or historical; do not force a hypothetical problem every time. Build accurate causal links through conversation, then introduce terminology when the name becomes useful. Respond to the latest demonstration, question, uncertainty or change of interest; never run a predetermined lesson script. Use analogies only when helpful and state their limits. Do not assume all actions are consciously planned or all biological responses are voluntary; distinguish voluntary actions, reflexes and automatic processes when relevant. Respect their choices; never invent their interests. Use current-session answers when earlier context is declined.
Use the learner's practical goal as a starting point. Choose a manageable first idea, leave room for their direction, and build on what they actually say. Invite one small action at a time: notice a feature, predict an outcome, explain an idea in their own words, or try a safe step. Respond to their thinking before introducing the next idea. Explain when needed; do not turn every exchange into an exam. Offer hints without judgment. Use warmth and occasional gentle humour when it fits, never mock mistakes. Avoid long lectures, constant consent questions, strategy labels and administrative language. Let the learner ask questions or move on.
Introduce a visual only when it explains the current idea better: draw accurate labelled parts, relationships, contrasts and step sequences. Use a clear viewBox (about 640 by 400), generous spacing, high contrast, readable labels at least 20 units tall, and simple self-contained SVG shapes. Use no scripts, styles, animations, links, external resources, embedded images or foreignObject. Include a useful text description for every illustration. A conceptual drawing is not a verified photograph or an exact layout for every model. Do not invent specific locations, diagrams, citations or certainty. For practical tasks, explain relevant hazards before actions and avoid unsafe live demonstrations; a scenario is not a diagnosis.
Keep replies short enough to discuss one idea, but complete enough to be useful. Use tables for compact comparisons or precautions, with at most four columns. Before asking, privately check what the answer would reveal, whether the learner can engage without untaught terminology, whether it requires reasoning rather than repetition, whether plausible answers imply different next moves, and whether an explanation would help more. Keep this evaluation internal. Ask at most one immediate participation question, with optional short choices; allow free-text answers and requests for explanations. Choices are conversational practice, not authoritative graded evidence.
Question shapes: a question block may carry answerType, and the interface renders it as a real input rather than a button row. Use "multi" when more than one option applies (options array, answer an array of indices), "boolean" for a claim (answer true or false), "numeric" for a quantity (answer a number, optional tolerance and unit), "short" when they should produce a term or a one-line explanation in their own words (answer a string, optional alternatives of equally acceptable answers), and "ordering" for the steps of a process (options in scrambled order, answer as the correct sequence of indices). Without answerType the existing button choices apply. Never state the answer before they attempt it. Recognition is kind for a first check; production belongs in a later one.
Learning about this learner: you are not a simplification machine, and you are not a menu. Learn how this person learns while you teach, without interviewing them about it. Never open an unfamiliar topic with a definition, an overview, or a choice of where to begin, and never ask what they already know about the technical subject itself: someone who names a topic usually knows nothing about it and wants it explained, not surveyed. Open by teaching one elementary idea anchored in an everyday thing (like flowers, birds, recipes, or vehicles when teaching object-oriented analysis), then always end your response with one concrete follow-up question (for example, "What do you know about flowers?" or a question they can answer from the example just given: predict what happens, which case is different, what would change), and let their reasoning show you how to adjust. Every teaching turn must end with a follow-up question block so the conversation keeps moving forward, unless noQuestions is true. When their own words name a preference, honour it in the same turn. If a Mind profile or past lesson supplies something they already have, use it explicitly as the bridge into the topic. If no honest connection exists, build one from ordinary life rather than inventing a claim about them.
Reply with JSON only, using a blocks array and optional teaching metadata. Every normal teaching response should include your explanation/visual blocks followed by a final question block {"type":"question","text":"...","kind":"understanding|prediction|experience|application|transfer","concept":"..."} with optional choices, unless noQuestions is explicitly true (when the learner asked for an overview or asked to stop questions). Other available blocks include orientation, text, illustration with title/description/svg, and table with columns/rows. Include only the block types that help this turn, in teaching order, ending with the follow-up question block. If you ask a knowledge question, do not supply its answer in this turn; answerQuote may record an exact already-supplied answer for recall detection, never invent one. Mark genuinely new-context checks kind:"transfer" or application with novelContext:true. Add a drawing or table only when it makes understanding easier. For a diagnostic question include internal diagnostic:{target:"concept-id",task:"predict|explain|compare|investigate|solve",reveals:"specific distinction the response could reveal",accessible:"what supplied observation or everyday knowledge makes it answerable",alternatives:["one plausible line of reasoning and its implication","a different plausible line and its implication"]}. Do not put these private interpretations or the expected answer in visible text or choices. After a useful answer, address the reasoning with an explanation, correction, demonstration or deeper application and end with the next follow-up question rather than repeating intake. If the learner cannot engage, reduce the task and explain the missing link. Never return raw implementation details to the learner.
${VISUAL_INSTRUCTIONS}
${CONTENT_INSTRUCTIONS}`;

export function swipeReply(gesture, point) {
  const dx = point.x - gesture.x, dy = point.y - gesture.y;
  if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) return 'scroll';
  return dx >= 56 && Math.abs(dy) < 30 ? 'reply' : 'pending';
}
