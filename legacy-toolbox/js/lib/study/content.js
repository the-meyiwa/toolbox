// Declarative teaching content. Provider code is display-only; tests use Study's
// existing persisted assessment workflow, never answer keys in a chat transcript.
const short=(value,limit)=>typeof value==='string'?value.trim().slice(0,limit):'';
export function normalizeContent(block){
 if(block.type==='code'&&typeof block.code==='string'&&block.code.trim())return {
  type:'code',title:short(block.title,120),code:block.code.slice(0,8000),
  language:typeof block.language==='string'&&/^[a-z0-9.+#-]{1,32}$/i.test(block.language)?block.language.toLowerCase():'text',
 };
 if(block.type==='assessment'&&short(block.prompt,600))return {type:'assessment',title:short(block.title,120)||'Practice check',prompt:short(block.prompt,600),format:block.format==='written'?'written':'mcq'};
 return null;
}
export function codeMarkdown(block){
 const runs=block.code.match(/`+/g)||[],fence='`'.repeat(Math.max(3,...runs.map(run=>run.length+1)));
 return `${fence}${block.language}\n${block.code}\n${fence}`;
}
export function contentText(block){
 if(block.type==='code')return [block.title,codeMarkdown(block)].filter(Boolean).join('\n');
 if(block.type==='assessment')return `${block.title}\nPractice check (${block.format==='written'?'written':'multiple choice'}): ${block.prompt}`;
 if(block.type==='table')return [block.title,block.columns.join(' | '),...block.rows.map(row=>row.join(' | '))].join('\n');
 return block.description?[block.title,block.description].filter(Boolean).join('\n'):block.text||'';
}
export const CONTENT_INSTRUCTIONS=`
Study renders teaching content as ordered blocks in the conversation. Use a text block for Markdown prose, lists, quotations, inline code, LaTeX mathematics ($...$ or $$...$$) and ordinary formatted material. Use a dedicated code block {"type":"code","title":"Optional short title","language":"python","code":"Exact code, with indentation and newlines"} for a substantial code example. Code is displayed with a language label, horizontal scrolling and a working Copy action; it is NEVER executed by Study. Do not promise to run it or fabricate its output.
When a practice test is requested or would help, use an assessment offer {"type":"assessment","title":"Short test title","format":"mcq|written","prompt":"Concepts and scope to check"}. This renders a Start test card. Actual questions are generated and saved only after the learner presses Start test, through Study's existing assessment workflow. Do not embed answer keys in chat, claim a test has already been created, or mark an informal chat answer as formal test progress. Written responses support explanations and code; their feedback is provisional, not automatically scored. Use the table and visual block types for their intended representations, rather than dumping raw code or JSON into prose. Introduce content when it helps the current learner goal; do not produce a test, code example or illustration just to fill a template.
`;
