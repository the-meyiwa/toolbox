/* ============================================================
   Study — question shapes other than one-of-four

   The lesson chat used to render every check as a list of buttons.
   That is the right shape for a concept distinction and the wrong
   shape for a quantity, a process, or a term the learner should
   produce rather than recognise.

   This module is pure: it normalises the fields a tutor may send on
   a question block, grades a response deterministically where the
   answer is unambiguous, and turns the response into the text the
   conversation sends. Rendering lives in lesson-visuals.js.

   Types:
     choice    one of several options (the existing buttons)
     multi     any number of options apply
     boolean   a claim is true or false
     numeric   a number, with optional tolerance and unit
     short     a word or phrase the learner writes
     ordering  put the steps of a process in order
   ============================================================ */

export const TYPED_QUESTION_TYPES = ['multi', 'boolean', 'numeric', 'short', 'ordering'];

const norm = (s) => String(s ?? '')
  .toLowerCase()
  .normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9.+-]+/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const clean = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

export function questionType(block) {
  const declared = String(block?.answerType || block?.questionType || '').toLowerCase();
  if (TYPED_QUESTION_TYPES.includes(declared)) return declared;
  if (declared === 'choice' || declared === 'single') return 'choice';
  if (block?.type === 'question') return 'choice';
  return null;
}

/**
 * A renderable, gradeable question. Returns null when the block is not a
 * question or carries no usable typed shape, so callers can fall back to the
 * existing button list.
 */
export function normaliseTypedQuestion(block) {
  if (!block || block.type !== 'question') return null;
  const type = questionType(block);
  if (!TYPED_QUESTION_TYPES.includes(type)) return null;
  const text = clean(block.text, 700);
  if (!text) return null;
  const rawOptions = Array.isArray(block.options) ? block.options : Array.isArray(block.choices) ? block.choices : [];
  const options = rawOptions.map((o) => clean(typeof o === 'object' && o ? o.label ?? o.text ?? o.value : o, 180)).filter(Boolean).slice(0, 8);

  let answer = block.answer;
  if (type === 'boolean') {
    answer = answer === true || /^true$/i.test(String(answer)) ? true : answer === false || /^false$/i.test(String(answer)) ? false : null;
  }
  if (type === 'numeric') {
    const n = typeof answer === 'number' ? answer : Number(String(answer ?? '').replace(/[^0-9.+-]/g, ''));
    answer = Number.isFinite(n) ? n : null;
  }
  if (type === 'ordering') {
    // Either the correct order given as option labels, or as indices into options.
    if (Array.isArray(answer) && answer.every((v) => typeof v === 'number')) answer = answer.slice(0, options.length);
    else if (Array.isArray(answer)) {
      answer = answer.map((v) => options.findIndex((o) => norm(o) === norm(v))).filter((i) => i >= 0);
    } else answer = null;
  }
  if (type === 'multi') {
    if (Array.isArray(answer) && answer.every((v) => typeof v === 'number')) answer = [...new Set(answer)].sort((a, b) => a - b);
    else if (Array.isArray(answer)) answer = [...new Set(answer.map((v) => options.findIndex((o) => norm(o) === norm(v))).filter((i) => i >= 0))].sort((a, b) => a - b);
    else answer = null;
  }
  if (type === 'short') {
    const list = Array.isArray(answer) ? answer : answer == null ? [] : [answer];
    answer = list.map((v) => clean(v, 120)).filter(Boolean);
    if (!answer.length) answer = null;
  }

  const tolerance = Number.isFinite(Number(block.tolerance)) ? Math.abs(Number(block.tolerance)) : 0;
  const alternatives = Array.isArray(block.alternatives) ? block.alternatives.map((v) => clean(v, 120)).filter(Boolean).slice(0, 6) : [];

  return {
    type,
    text,
    options,
    answer: answer ?? null,
    tolerance,
    unit: clean(block.unit, 20),
    alternatives,
    kind: block.kind || 'understanding',
    concept: clean(block.concept, 60),
    ...(block.novelContext === true ? { novelContext: true } : {}),
  };
}

export const gradedQuestion = (q) => !!q && q.answer != null && (q.type === 'ordering' ? q.answer.length > 1 : q.type === 'multi' ? q.answer.length > 0 : true);

const sameSet = (a = [], b = []) => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * Deterministic marking. Returns null when the question cannot be graded
 * (no answer supplied, or a free-text answer with no alternatives), so the
 * tutor's own judgement remains the only reading of it.
 */
export function gradeTypedAnswer(question, response) {
  if (!question || !gradedQuestion(question)) return null;
  const { type, answer } = question;
  if (type === 'multi') {
    const picked = [...new Set((response || []).map(Number).filter((i) => i >= 0 && i < question.options.length))].sort((a, b) => a - b);
    return { correct: sameSet(picked, answer), expected: answer.map((i) => question.options[i]).join('; ') };
  }
  if (type === 'boolean') {
    return { correct: response === answer, expected: answer ? 'True' : 'False' };
  }
  if (type === 'numeric') {
    const n = Number(String(response ?? '').replace(/[^0-9.+-]/g, ''));
    if (!Number.isFinite(n)) return { correct: false, expected: String(answer) + (question.unit ? ' ' + question.unit : '') };
    return { correct: Math.abs(n - answer) <= question.tolerance, expected: String(answer) + (question.unit ? ' ' + question.unit : '') };
  }
  if (type === 'short') {
    const given = norm(response);
    const accepted = [...answer, ...question.alternatives].map(norm);
    const correct = !!given && accepted.some((a) => a === given || (a.length > 4 && (given.includes(a) || a.includes(given))));
    return { correct, expected: answer[0] };
  }
  if (type === 'ordering') {
    const picked = (response || []).map(Number);
    const correct = sameSet(picked, answer);
    return { correct, expected: answer.map((i) => question.options[i]).join(' then ') };
  }
  return null;
}

/** The turn text sent to the tutor. It reads like a person answering, not a form dump. */
export function typedAnswerText(question, response) {
  const { type } = question;
  if (type === 'multi') {
    const picked = (response || []).map(Number).filter((i) => Number.isInteger(i)).sort((a, b) => a - b);
    return picked.length ? 'I picked: ' + picked.map((i) => question.options[i]).join('; ') + '.' : 'I did not pick any of them.';
  }
  if (type === 'boolean') return response === true ? 'True.' : response === false ? 'False.' : 'I am not sure.';
  if (type === 'ordering') {
    const order = (response || []).map(Number).map((i) => question.options[i]).filter(Boolean);
    return order.length ? 'My order: ' + order.join(' then ') + '.' : 'I could not order them.';
  }
  if (type === 'numeric') {
    const raw = String(response ?? '').trim();
    return raw ? raw + (question.unit ? ' ' + question.unit : '') : 'I do not have a number for that.';
  }
  const raw = clean(response, 400);
  return raw || 'I am not sure.';
}

/** The tutor's side of a graded response: a short, honest verdict line. */
export function typedFeedback(question, response) {
  const grade = gradeTypedAnswer(question, response);
  if (!grade) return '';
  return grade.correct ? 'Correct.' : 'Not quite. Expected: ' + grade.expected + '.';
}
