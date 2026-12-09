import { codeMarkdown } from './content.js';
import { normaliseTypedQuestion } from './question-types.js';
import { ANATOMY_VISUALS } from './anatomy-visuals.js';
import createDOMPurify from 'dompurify';
import { renderMarkdown } from '../assistant/markdown.js';
import { sanitizeSvg } from '../svg-sanitize.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let purifier;

export function lessonDrawing(svg, parts = []) {
  try {
    if (!purifier) {
      purifier = createDOMPurify(window);
      purifier.addHook('uponSanitizeAttribute', (_node, attribute) => {
        // Diagrams are entirely local shapes, including SVG presentation attributes.
        if (/url\s*\(/i.test(attribute.attrValue)) attribute.keepAttr = false;
      });
    }
    const clean = purifier.sanitize(sanitizeSvg(svg), {
      USE_PROFILES: { svg: true },
      FORBID_TAGS: ['style', 'script', 'foreignObject', 'image', 'use', 'a', 'animate', 'animateTransform', 'set'],
      FORBID_ATTR: ['style', 'href', 'xlink:href', 'id', 'class'],
      ALLOW_DATA_ATTR: false,
      ADD_ATTR: ['data-part'],
    });
    const template=document.createElement('template');template.innerHTML=clean;
    for(const node of template.content.querySelectorAll('[data-part]'))if(!parts.some(p=>p.id===node.dataset.part))node.removeAttribute('data-part');
    return template.innerHTML;
  } catch { return ''; }
}

export function renderLessonMessage(event, { interactive = true, expanded = false } = {}) {
  const blocks = event.body?.lessonBlocks;
  if (!Array.isArray(blocks) || !blocks.length) return renderMarkdown(event.body?.text || '').html;
  return blocks.map((b, index) => {
    if (b.type === 'text') return renderMarkdown(b.text).html;
    if (b.type === 'code') return `<section class="st-lesson-code" aria-label="${esc(b.title||'Code example')}">${b.title?`<h3>${esc(b.title)}</h3>`:''}${renderMarkdown(codeMarkdown(b)).html}</section>`;
    if (b.type === 'assessment') return `<section class="st-test-offer" aria-label="Practice test"><div><span class="st-lesson-type">${b.format==='written'?'Written answers':'Multiple choice'}</span><h3>${esc(b.title)}</h3><p>${esc(b.prompt)}</p></div><button type="button" class="st-btn" data-learning="start-test" data-id="${esc(event.id)}" data-block="${index}">${b.assessmentId&&event.assessments?.some(a=>a.id===b.assessmentId)?'View test':'Start test'}</button></section>`;
    if (['illustration','anatomy','process','chart','simulation','model3d','generated-image'].includes(b.type)) {
      const spec=visualSpec(b),parts=spec.parts||[];
      const drawing=spec.svg?lessonDrawing(spec.svg,parts):'';
      const expand=expanded?'':`<button type="button" class="st-btn" data-learning="expand-visual" data-id="${esc(event.id)}" data-block="${index}">${['simulation','model3d'].includes(b.type)?'Explore':'Expand and inspect'}</button>`;
      return `<figure class="st-lesson-visual" data-study-visual data-message="${esc(event.id||'')}" data-block="${index}" data-representation="${b.type}"><figcaption><strong>${esc(spec.title||b.title)}</strong></figcaption>
       ${drawing?`<div class="st-visual-zoom"><div class="st-lesson-drawing" role="img" aria-label="${esc(spec.description)}">${drawing}</div></div>`:''}
       <div data-visual-runtime></div><p>${esc(spec.description)}</p>
       ${parts.length?`<details class="st-visual-parts"><summary>Inspect a part</summary><div class="st-lesson-choices">${parts.map(p=>`<button type="button" class="st-btn" data-visual-action="part" data-part-id="${esc(p.id)}">${esc(p.label)}</button>`).join('')}</div><p data-part-description role="status"></p></details>`:''}
       ${spec.source?`<p class="st-visual-source">Source: <a href="${esc(spec.url)}" target="_blank" rel="noopener noreferrer">${esc(spec.source)}</a></p>`:''}
       ${b.type==='chart'?`<p>${esc(b.xLabel)} · ${esc(b.yLabel)}</p><p class="st-muted">${esc(b.dataNote)}</p>`:''}
       ${b.type==='model3d'?`<p class="st-muted">${b.model==='body-system'?'BodyParts3D © DBCLS 2008, CC BY-SA 2.1 Japan. Loads this atlas system on request.':b.model==='water'?'Approximate ball-and-stick H₂O model, bond angle 104.5°. Displayed atom radii are not to scale.':b.model==='unit-cell'?'Illustrative alternating cubic lattice; not a measured crystal structure.':'Geometric model.'}</p>`:''}
       ${b.type==='generated-image'?'<p class="st-muted">AI-generated imagery must be checked for errors; it is not a verified anatomical or diagnostic source.</p>':''}
       <div class="st-visual-controls">${expand}${expanded&&(drawing||b.type==='generated-image')?'<button type="button" class="st-btn" data-visual-action="zoom-out" aria-label="Zoom out">−</button><button type="button" class="st-btn" data-visual-action="zoom-in" aria-label="Zoom in">+</button>':''}</div>
      </figure>`;
    }
    if (b.type === 'table') return `<div class="st-lesson-table" tabindex="0" role="region" aria-label="${esc(b.title || 'Lesson table')}"><table><caption>${esc(b.title)}</caption><thead><tr>${b.columns.map(c => `<th scope="col">${esc(c)}</th>`).join('')}</tr></thead><tbody>${b.rows.map(row => `<tr>${row.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
        if (b.type === 'question') return questionBlock(b, { event, index, interactive });
    return '';
  }).join('');
}

/** A question with a real input: see question-types.js for the shapes. */
function questionBlock(b, { event, index, interactive }) {
  const prompt = renderMarkdown(b.text).html;
  const q = normaliseTypedQuestion(b);
  if (!interactive || !q) {
    return '<div class="st-lesson-question">' + prompt + (interactive && b.choices?.length ? '<div class="st-lesson-choices">' + b.choices.map(choice => '<button type="button" class="st-btn" data-learning="answer-choice" data-id="' + esc(event.id) + '" data-choice="' + esc(choice) + '">' + esc(choice) + '</button>').join('') + '</div>' : '') + '</div>';
  }
  const id = 'q' + index + '-' + String(event.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(-12);
  let fields = '';
  if (q.type === 'multi') {
    fields = '<div class="st-typed-options">' + q.options.map((option, i) => '<label class="st-typed-option"><input type="checkbox" name="option" value="' + i + '"><span>' + esc(option) + '</span></label>').join('') + '</div>';
  } else if (q.type === 'boolean') {
    fields = '<div class="st-typed-options is-row"><label class="st-typed-option"><input type="radio" name="answer" value="true"><span>True</span></label><label class="st-typed-option"><input type="radio" name="answer" value="false"><span>False</span></label></div>';
  } else if (q.type === 'numeric') {
    fields = '<label class="st-typed-field"><input type="number" step="any" name="answer" inputmode="decimal" autocomplete="off" required>' + (q.unit ? '<span class="st-typed-unit">' + esc(q.unit) + '</span>' : '') + '</label>';
  } else if (q.type === 'short') {
    fields = '<label class="st-typed-field"><input type="text" name="answer" maxlength="300" autocomplete="off" required placeholder="In your own words"></label>';
  } else if (q.type === 'ordering') {
    fields = '<ol class="st-typed-order">' + q.options.map((option, i) => '<li><span>' + esc(option) + '</span><input type="number" min="1" max="' + q.options.length + '" step="1" inputmode="numeric" name="order-' + i + '" aria-label="Position of ' + esc(option) + '" required></li>').join('') + '</ol><p class="st-muted">Give each step its position, 1 first.</p>';
  }
  return '<div class="st-lesson-question st-typed-question" data-typed-question="' + esc(JSON.stringify(q)) + '" data-id="' + esc(event.id) + '" data-block="' + index + '">'
    + prompt
    + '<form class="st-typed-form" data-typed-form data-id="' + esc(id) + '">' + fields
    + '<button type="button" class="st-btn is-ink" data-learning="answer-typed" data-id="' + esc(event.id) + '" data-block="' + index + '">' + (q.type === 'boolean' ? 'Answer' : 'Check answer') + '</button>'
    + '<p class="st-typed-feedback" data-typed-feedback role="status"></p></form></div>';
}

export function visualSpec(block) {
 if(block.type==='anatomy')return ANATOMY_VISUALS[block.subject]||block;
 if(block.type==='process')return {...block,svg:block.frames[0].svg};
 return block;
}
