// Instructional estimates, not grades or fixed learner traits. Dates and evidence
// reach this module only through the existing authorized transcript restoration.
export const TEACHING_METHODS = Object.freeze([
  'direct-explanation', 'worked-example', 'comparison', 'counterexample',
  'analogy', 'visual-demonstration', 'guided-problem', 'independent-application',
  'retrieval-practice',
]);
export const teachingMethod = value => TEACHING_METHODS.includes(value) ? value : null;
const DAY = 86400000;
const time = value => value == null ? NaN : Date.parse(value);

/** A concept can have several dependencies. Unknown is not the same as deficient. */
export function prerequisitePath(map, target, prerequisite) {
  if (!target || target === prerequisite) return null;
  const nodes = new Map((map?.concepts || []).map(node => [node.id, node]));
  const visit = (id, seen = new Set()) => {
    if (seen.has(id) || !nodes.has(id)) return null;
    if (id === prerequisite) return [id];
    const next = new Set([...seen, id]);
    for (const parent of nodes.get(id).prerequisites || []) {
      const path = visit(parent, next);
      if (path) return [id, ...path];
    }
    return null;
  };
  return visit(target);
}

export function conceptEstimate(entry = {}, now = Date.now()) {
  const evidence = entry.evidence || [];
  const latest = evidence.at(-1);
  const wrong = evidence.findLastIndex(item => item.kind === 'misconception');
  const reasoned = evidence.filter((item, index) => index > wrong && item.kind === 'reasoned');
  const distinct = new Set(reasoned.map(item => item.prompt || item.checkpoint)).size;
  // A repeated question or copied answer cannot establish retention. The one-day
  // threshold is an explicit scheduling heuristic, not a scientific mastery cutoff.
  const retained = reasoned.find((item, index) => reasoned.slice(0, index).some(prior =>
    time(item.at) - time(prior.at) >= DAY && item.prompt !== prior.prompt &&
    item.fingerprint !== prior.fingerprint));
  const transfer = reasoned.some(item => item.novelContext);
  const state = entry.misconception || entry.needsHelp || ['partial', 'misconception'].includes(latest?.kind)
    ? 'partial-understanding'
    : retained ? 'retention-demonstrated'
    : transfer ? 'applied-in-new-context'
    : reasoned.length ? 'understanding-in-familiar-context'
    : latest?.kind === 'recall' ? 'some-familiarity'
    : 'not-assessed';
  const lastAt = latest?.at || null;
  const lastSuccess = reasoned.at(-1)?.at;
  const reviewAt = Number.isFinite(time(lastSuccess)) ? new Date(time(lastSuccess) + (retained ? 7 : 1) * DAY).toISOString() : null;
  return {
    state, confidence: distinct >= 2 ? 'corroborated-in-these-checks' : 'limited-evidence',
    lastAt, reviewAt, reviewDue: !!reviewAt && now >= time(reviewAt),
    uncertainty: 'Provisional interpretation of these responses; no general mastery or ability claim.',
  };
}

export function methodEvidence(entry = {}) {
  const methods = new Map();
  for (const item of entry.evidence || []) {
    const method = teachingMethod(item.method);
    if (!method) continue;
    const row = methods.get(method) || { method, reasoned: 0, difficulty: 0, recall: 0 };
    if (item.kind === 'reasoned') row.reasoned++;
    else if (item.kind === 'recall') row.recall++;
    else row.difficulty++;
    methods.set(method, row);
  }
  const helpMethod = teachingMethod(entry.helpMethod);
  if (entry.needsHelp && helpMethod) {
    const row = methods.get(helpMethod) || { method: helpMethod, reasoned: 0, difficulty: 0, recall: 0 };
    row.supportRequests = 1; // A request for help is not an incorrect answer.
    methods.set(helpMethod, row);
  }
  return [...methods.values()];
}

/** Select an alternative, never a permanent "learning style". */
export function progressionDecision(state, message, { now = Date.now() } = {}) {
  const text = String(message.body?.text || '');
  const entry = state.coverage?.[state.focus] || {};
  const history = methodEvidence(entry);
  const previousMethod = teachingMethod(state.instruction?.method);
  const changeRequested = /\b(?:explain (?:it )?differently|different (?:way|example|approach)|another (?:way|example)|still (?:confused|don['’]t understand)|not helping|doesn['’]t help)\b/i.test(text);
  const difficult = new Set(history.filter(row => (row.difficulty || row.supportRequests) && !row.reasoned).map(row => row.method));
  if (changeRequested && previousMethod) difficult.add(previousMethod);
  const suggestedMethod = ['worked-example', 'comparison', 'visual-demonstration', 'counterexample', 'direct-explanation']
    .find(method => method !== previousMethod && !difficult.has(method)) || 'direct-explanation';
  return {
    concept: state.focus, estimate: conceptEstimate(entry, now), methodHistory: history,
    changeRequested, suggestedMethod,
    bridge: state.bridge || null,
    uncertainty: 'Method outcomes are associations with subsequent responses, not proof of effectiveness.',
  };
}
