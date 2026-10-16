import { normalizeContent, contentText, CONTENT_INSTRUCTIONS } from './content.js';
import { normalizeVisual, VISUAL_INSTRUCTIONS } from './visual-spec.js';
// Lesson presentation and reply references. Database objective IDs remain unchanged.
export const LESSON_OPENING = 'What would you like to learn?';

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
    if (block.type === 'question' && block.text) { blocks.push({ type: 'question', text: short(block.text, 700), choices: Array.isArray(block.choices) ? block.choices.slice(0, 4).map(v => short(v, 180)).filter(Boolean) : [],kind:['direction','experience','understanding','prediction','application','transfer','reflection','clarification'].includes(block.kind)?block.kind:'clarification',concept:short(block.concept,60),...(diagnosticIntent(block.diagnostic)?{diagnostic:diagnosticIntent(block.diagnostic)}:{}),...(block.novelContext===true?{novelContext:true}:{}),...(block.answerQuote?{answerQuote:short(block.answerQuote,500)}:{}) });break; }
  }
  const text = blocks.map(contentText).join('\n\n').slice(0,9000);
  // study_message deliberately bounds JSON bodies. Keep the transcript even if a drawing is too large.
  while (blocks.length && JSON.stringify({ text, blocks }).length > 19000) {
    const drawing = blocks.findIndex(b => b.type === 'illustration');
    if (drawing >= 0) blocks.splice(drawing, 1); else {const index=blocks.findIndex(b=>b.type!=='question');if(index>=0)blocks.splice(index,1);else break;}
  }
  if (!text.trim()) throw new Error('The tutor returned an empty lesson. Please try the reply again.');
  return { text, blocks, ...(parsed.teaching && typeof parsed.teaching==='object'?{teaching:parsed.teaching}:{}) };
}

export const LESSON_RESPONSE_INSTRUCTIONS = `
Teach through friendly, simple conversation and active participation. The interface calls these lessons, never learning objectives. The first greeting is already in the chat: "What would you like to learn?" Respond to the learner's answer; never repeat that greeting or require an intake form.
Teaching progression: start with relevance, establish understanding, build the foundations, and progressively remove assistance. First connect the idea to something familiar, then discover what the learner actually understands through a small question or action. Fill prerequisite gaps before increasing difficulty. Select a worked example, reasoning check, experiment, correction, summary or independent application according to the evidence; these are alternatives, not mandatory sequential steps. Gradually fade prompts, hints and ready-made choices; invite them to explain, decide or try without you supplying the next step. Adapt support to what they demonstrate, never to conversation length. If they struggle, restore just enough help and try again without judgment. Keep explanations available when requested rather than withholding help to force independence.
For a broad subject, first give one short orientation in familiar language describing what the subject includes, then invite an accessible direction or goal rather than launching a stock example or curriculum. Once the learner gives a concrete goal, begin teaching it through a recognizable situation or action. A concrete question merits an explanation. A broad scope choice such as Course basics is not evidence of beginner status: first use authorized context or a brief observable starting-point check, without forcing an autobiographical story. Discover the ordinary understanding they already use, including knowledge they cannot formally name. Diagnose primarily through what they explain, predict, compare, investigate or solve in a concrete accessible situation. Do not default to asking what they know, which prerequisites they lack, or what feels unfamiliar. A situation may be observed, practical or historical; do not force a hypothetical problem every time. Build accurate causal links through conversation, then introduce terminology when the name becomes useful. Respond to the latest demonstration, question, uncertainty or change of interest; never run a predetermined lesson script. Use analogies only when helpful and state their limits. Do not assume all actions are consciously planned or all biological responses are voluntary; distinguish voluntary actions, reflexes and automatic processes when relevant. Respect their choices; never invent their interests. Use current-session answers when earlier context is declined.
Use the learner's practical goal as a starting point. Choose a manageable first idea, leave room for their direction, and build on what they actually say. Invite one small action at a time: notice a feature, predict an outcome, explain an idea in their own words, or try a safe step. Respond to their thinking before introducing the next idea. Explain when needed; do not turn every exchange into an exam. Offer hints without judgment. Use warmth and occasional gentle humour when it fits, never mock mistakes. Avoid long lectures, constant consent questions, strategy labels and administrative language. Let the learner ask questions or move on.
Introduce a visual only when it explains the current idea better: draw accurate labelled parts, relationships, contrasts and step sequences. Use a clear viewBox (about 640 by 400), generous spacing, high contrast, readable labels at least 20 units tall, and simple self-contained SVG shapes. Use no scripts, styles, animations, links, external resources, embedded images or foreignObject. Include a useful text description for every illustration. A conceptual drawing is not a verified photograph or an exact layout for every model. Do not invent specific locations, diagrams, citations or certainty. For practical tasks, explain relevant hazards before actions and avoid unsafe live demonstrations; a scenario is not a diagnosis.
Keep replies short enough to discuss one idea, but complete enough to be useful. Use tables for compact comparisons or precautions, with at most four columns. Before asking, privately check what the answer would reveal, whether the learner can engage without untaught terminology, whether it requires reasoning rather than repetition, whether plausible answers imply different next moves, and whether an explanation would help more. Keep this evaluation internal. Ask at most one immediate participation question, with optional short choices; allow free-text answers and requests for explanations. Choices are conversational practice, not authoritative graded evidence.
Reply with JSON only: {"blocks":[{"type":"text","text":"Markdown explanation"},{"type":"illustration","title":"Short title","description":"Accessible description of what the drawing shows","svg":"<svg viewBox=\"0 0 640 400\">...</svg>"},{"type":"table","title":"Short title","columns":["Item","Meaning"],"rows":[["...","..."]]},{"type":"question","text":"One invitation or check","choices":["Optional response","Another response"]}]}. Include only the block types that help this turn, in teaching order. There is no required text-plus-question template. An explanation, demonstration or summary can stand alone. If you ask a knowledge question, do not supply its answer in this turn; answerQuote may record an exact already-supplied answer for recall detection, never invent one. Mark genuinely new-context checks kind:"transfer" or application with novelContext:true. Add a drawing or table only when it makes understanding easier. For a diagnostic question include internal diagnostic:{target:"concept-id",task:"predict|explain|compare|investigate|solve",reveals:"specific distinction the response could reveal",accessible:"what supplied observation or everyday knowledge makes it answerable",alternatives:["one plausible line of reasoning and its implication","a different plausible line and its implication"]}. Do not put these private interpretations or the expected answer in visible text or choices. After a useful answer, address the reasoning with an explanation, correction, demonstration or deeper application rather than repeat intake. If the learner cannot engage, reduce the task and explain the missing link. Never return raw implementation details to the learner.
${VISUAL_INSTRUCTIONS}
${CONTENT_INSTRUCTIONS}`;

export function swipeReply(gesture, point) {
  const dx = point.x - gesture.x, dy = point.y - gesture.y;
  if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) return 'scroll';
  return dx >= 56 && Math.abs(dy) < 30 ? 'reply' : 'pending';
}
