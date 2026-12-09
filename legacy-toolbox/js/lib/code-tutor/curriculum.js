import {WORKSPACE_COURSES} from './course-workspaces.js';
/* ============================================================
   Code Tutor — the curriculum

   Paths (certifications) → sections → steps. Every step gets an id
   (path/section/n), its number, and a seed: its own, or the previous
   step's solution (projects continue where the last step ended).
   ============================================================ */

import { WEB } from './course-web.js';
import { JS } from './course-js.js';
import { PYTHON } from './course-python.js';
import { JAVA } from './course-java.js';
import { CPP } from './course-cpp.js';
import { SWIFT } from './course-swift.js';

const ACCENT = { web: 'var(--ct-web)', javascript: 'var(--ct-js)', python: 'var(--ct-py)', java: 'var(--ct-java)', cpp: 'var(--ct-cpp)', swift: 'var(--ct-swift)' };
// Every workspace course has its own colour token (css/code-tutor.css): --ct-<id without "stack-">.
const accentOf = (id) => ACCENT[id] || (id.startsWith('stack-') ? `var(--ct-${id.slice(6)}, var(--ct-js))` : 'var(--ct-js)');

export const PATHS = [{...WEB,template:"web"},JS,{...PYTHON,template:"python"},{...JAVA,template:"java"},{...CPP,template:"cpp"},SWIFT,...WORKSPACE_COURSES].map((path) => {
  const sections = path.sections.map((sec) => {
    let prev = null;
    const steps = sec.steps.map((s, i) => {
      const seed = s.seed ?? prev ?? '';
      prev = s.solution;
      return {
        ...s, seed, n: i + 1, id: `${path.id}/${sec.id}/${i + 1}`, path: path.id, section: sec.id,
        // [text, test] pairs, or a source/output check whose message is also its text.
        tests: s.tests.map(x => (Array.isArray(x) ? { text: x[0], test: x[1] } : { text: x.text || x.msg, test: x })),
      };
    });
    return { ...sec, path: path.id, steps };
  });
  return { ...path, accent: accentOf(path.id), sections, steps: sections.flatMap(s => s.steps) };
});

export const PATH_BY_ID = new Map(PATHS.map(p => [p.id, p]));
export const ALL_STEPS = PATHS.flatMap(p => p.steps);
export const STEP_BY_ID = new Map(ALL_STEPS.map(s => [s.id, s]));
export const sectionOf = (step) => PATH_BY_ID.get(step.path)?.sections.find(s => s.id === step.section) || null;

/** The step after this one: next in its section, then the next section of the path. */
export function nextStep(step) {
  const path = PATH_BY_ID.get(step.path);
  const i = path.steps.findIndex(s => s.id === step.id);
  return path.steps[i + 1] || null;
}
export function prevStep(step) {
  const path = PATH_BY_ID.get(step.path);
  const i = path.steps.findIndex(s => s.id === step.id);
  return i > 0 ? path.steps[i - 1] : null;
}

/** A small, safe Markdown subset for lesson text: paragraphs, lists, **bold**, `code` and fenced blocks. */
export function lessonHtml(text) {
  const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inline = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  const out = [];
  const blocks = String(text || '').split(/```/);
  blocks.forEach((chunk, i) => {
    if (i % 2) {
      const nl = chunk.indexOf('\n');
      const lang = nl > 0 ? chunk.slice(0, nl).trim() : '';
      const body = nl >= 0 ? chunk.slice(nl + 1) : chunk;
      out.push(`<pre class="ct-pre"${lang ? ` data-lang="${esc(lang)}"` : ''}><code>${esc(body.replace(/\n$/, ''))}</code></pre>`);
      return;
    }
    for (const para of chunk.split(/\n{2,}/).map(p => p.trim()).filter(Boolean)) {
      const lines = para.split('\n');
      if (lines.every(l => /^- /.test(l))) out.push(`<ul>${lines.map(l => `<li>${inline(l.slice(2))}</li>`).join('')}</ul>`);
      else out.push(`<p>${lines.map(inline).join('<br>')}</p>`);
    }
  });
  return out.join('');
}
