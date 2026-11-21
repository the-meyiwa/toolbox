/* ============================================================
   Study — what this learner is like to teach

   The lesson already adapts within a conversation. This module
   gives that adaptation a memory. It is the bridge between Study
   and Mind: what the learner reveals about *how* they learn is
   filed in Mind as real kinds (not as one undifferentiated blob),
   and every new lesson starts by reading it back.

   Three kinds carry it:
     Learning preference  what makes an explanation land for them
     Study method         a technique that has worked (or not)
     Learner insight      a pattern noticed across lessons

   Nothing here is a verdict on ability. Observations are evidence
   with a strength, and the tutor is told to test them by teaching,
   not to treat them as facts. No secrets, no guesses from silence.
   ============================================================ */

import { readMind, withMindWrite, relateMindEntities } from '../mind-store.js';
import { fileInMind } from '../mind-organizer.js';

export const LEARNER_KINDS = {
  preference: 'Learning preference',
  method: 'Study method',
  insight: 'Learner insight',
};

export const LEARNER_KIND_NAMES = Object.values(LEARNER_KINDS);

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const today = () => new Date().toISOString().slice(0, 10);

/* ---------------- reading what Mind already knows ---------------- */

/**
 * The learner as Mind describes them: preferences, methods, insights, the
 * subjects in play, and any answer-style notes the Assistant kept.
 * Pure read; safe to call before a teaching turn.
 */
export function readLearnerProfile(graph = readMind()) {
  const live = (graph.entities || []).filter((e) => e.status === 'active');
  const pick = (kind) => live.filter((e) => e.type === kind);
  const entry = (e) => ({
    id: e.id,
    name: e.name,
    content: e.content || '',
    properties: e.properties || {},
    strength: e.confidence ?? 0.5,
    since: e.createdAt || e.updatedAt || null,
  });
  const preferences = pick(LEARNER_KINDS.preference).map(entry);
  const methods = pick(LEARNER_KINDS.method).map(entry);
  const insights = pick(LEARNER_KINDS.insight).map(entry);
  const subjects = live
    .filter((e) => ['Subject', 'Course', 'Skill to learn', 'Skill'].includes(e.type))
    .slice(0, 10)
    .map((e) => ({ name: e.name, kind: e.type, level: e.properties?.level || '', progress: e.properties?.progress || '' }));
  const answerStyle = live
    .filter((e) => e.type === 'Memory' && e.properties?.category === 'style')
    .slice(0, 6)
    .map((e) => e.content || e.name);
  return { preferences, methods, insights, subjects, answerStyle };
}

export const learnerProfileEmpty = (p) =>
  !p || (!p.preferences.length && !p.methods.length && !p.insights.length);

/* ---------------- telling the tutor about them ---------------- */

const line = (e) => {
  const props = e.properties || {};
  const bits = [
    props.mode && 'mode: ' + props.mode,
    props.subject && 'subject: ' + props.subject,
    props.evidence && 'evidence: ' + clip(props.evidence, 160),
    props.workedWell && 'worked well: ' + clip(props.workedWell, 120),
    props.failed && 'did not work: ' + clip(props.failed, 120),
  ].filter(Boolean);
  return '- ' + e.name + (bits.length ? ' (' + bits.join('; ') + ')' : '') + ' [strength ' + Number(e.strength).toFixed(2) + ']';
};

/**
 * The block appended to the teaching instructions. Short on purpose: it
 * competes with the subject matter for the model's attention.
 */
export function learnerProfileGuidance(profile = readLearnerProfile()) {
  const sections = [];
  if (profile.preferences.length) sections.push('How this learner learns best:\n' + profile.preferences.slice(0, 8).map(line).join('\n'));
  if (profile.methods.length) sections.push('Methods already tried:\n' + profile.methods.slice(0, 8).map(line).join('\n'));
  if (profile.insights.length) sections.push('Patterns noticed:\n' + profile.insights.slice(0, 6).map(line).join('\n'));
  if (profile.subjects.length) sections.push('Subjects in play: ' + profile.subjects.map((s) => s.name + (s.level ? ' (' + s.level + ')' : '')).join(', ') + '.');
  if (profile.answerStyle.length) sections.push('Answer style they asked for: ' + profile.answerStyle.join(' '));

  const head = sections.length
    ? '<learner-profile>\nWhat Mind already knows about how this person learns. Treat it as working evidence, not a verdict: use it to choose the shape of the first explanation, then confirm or revise it through what they actually do.\n' + sections.join('\n\n') + '\n</learner-profile>'
    : '<learner-profile>\nMind has no learning profile for this person yet. Do not interview them about it. Teach normally, and make one cheap, concrete choice available when it is genuinely useful: for example "want the mechanism first or a worked example first?". Their answer, and any moment where the explanation visibly lands or does not, is what builds the profile.\n</learner-profile>';

  return head + '\nHow to use it:\n'
    + '- Build a new, unfamiliar topic on what they already know from Mind: their subjects, their projects, their examples. Say where the connection comes from when it matters ("you were working on X, so think of it as..."). Never invent an interest they have not shown.\n'
    + '- Prefer the mode that has worked for them before. If two conflict, pick one and let the result decide.\n'
    + '- When they show friction (lost, too fast, too abstract, "just tell me"), change the representation, not just the wording, and name what you changed.\n'
    + '- Never call this a learning style, never diagnose them, and never repeat private context they did not raise on purpose.';
}

/* ---------------- noticing how they learn ---------------- */

const SIGNALS = [
  { re: /\b(?:simpler|simplify|plain (?:english|language)|layman|dumb it down|too technical|jargon)\b/i, kind: 'Learning preference', name: 'Prefers plain language over jargon', mode: 'plain language', evidence: 'asked for simpler wording' },
  { re: /\b(?:too (?:fast|much|quick)|overwhelm|slow down|one (?:thing|step) at a time|bit by bit)\b/i, kind: 'Learning preference', name: 'Prefers one step at a time', mode: 'small steps', evidence: 'said the pace or the amount was too much' },
  { re: /\b(?:example|show me|demonstrat|walk me through|worked through)\b/i, kind: 'Learning preference', name: 'Learns from worked examples', mode: 'worked examples', evidence: 'asked to see one worked through' },
  { re: /\b(?:diagram|picture|visual|draw it|chart|graph|sketch)\b/i, kind: 'Learning preference', name: 'Prefers diagrams and visuals', mode: 'visual', evidence: 'asked for a picture or diagram' },
  { re: /\b(?:why (?:does|do|is|are)|how does .{0,40} work|mechanism|what causes|the reason)\b/i, kind: 'Learning preference', name: 'Wants causes before rules', mode: 'mechanism-first', evidence: 'asked why it works, not only what to do' },
  { re: /\b(?:analog(?:y|ies)|real[- ]life|like when|in everyday terms)\b/i, kind: 'Learning preference', name: 'Reaches ideas through analogies', mode: 'analogy', evidence: 'asked for an everyday comparison' },
  { re: /\b(?:quiz me|test me|practice questions?|flashcards?|retrieval|self[- ]test)\b/i, kind: 'Study method', name: 'Settles ideas with retrieval practice', mode: 'retrieval', evidence: 'asked to be quizzed rather than re-explained', workedWell: 'being quizzed' },
  { re: /\b(?:code example|in python|in javascript|in typescript|a practical task|try it myself|hands[- ]on)\b/i, kind: 'Learning preference', name: 'Learns by doing rather than reading', mode: 'practical', evidence: 'asked for code or a hands-on task' },
  { re: /\b(?:too basic|already know|skip (?:this|that)|go deeper|more advanced)\b/i, kind: 'Learning preference', name: 'Wants to skip the basics', mode: 'stretch', evidence: 'said the material was below their level' },
  { re: /\b(?:remember (?:that|this)|note that|for next time|next lesson)\b/i, kind: 'Learner insight', name: 'Wants continuity between lessons', mode: 'continuity', evidence: 'asked for something to carry forward' },
];

/** Squeeze a phrase from their message, without quoting private material. */
function evidenceFor(message, re) {
  const m = String(message || '').match(re);
  if (!m) return '';
  const i = Math.max(0, (m.index ?? 0) - 40);
  return clip(String(message).slice(i, (m.index ?? 0) + 120), 160);
}

/**
 * Pure: what this turn says about how they learn. Returns observations ready
 * to file. Only approach talk counts; subject content does not.
 */
export function learningObservations({ message = '', blocks = [], subject = '', profile = null } = {}) {
  const text = String(message || '').trim();
  if (!text || text.length > 4000) return [];
  const seen = new Set(
    profile
      ? [...profile.preferences, ...profile.methods, ...profile.insights].map((e) => norm(e.name))
      : [],
  );
  const out = [];
  for (const s of SIGNALS) {
    if (!s.re.test(text)) continue;
    const key = norm(s.name);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      kind: s.kind,
      name: s.name,
      content: s.name + '. Observed ' + today() + (subject ? ' while studying ' + subject : '') + '. Evidence: "' + (evidenceFor(text, s.re) || s.evidence) + '". Treat as emerging until it holds in another lesson.',
      properties: {
        mode: s.mode,
        ...(subject ? { subject } : {}),
        evidence: evidenceFor(text, s.re) || s.evidence,
        strength: 'emerging',
        since: today(),
        ...(s.workedWell ? { workedWell: s.workedWell } : {}),
      },
    });
    if (out.length >= 3) break;
  }
  // Saying an explanation landed is a real datum: it tells us which representation worked.
  const land = /\b(?:got it|makes sense|that helped|clear now|now i see|that's clearer)\b/i;
  if (!out.length && blocks.some((b) => b?.type === 'question') && land.test(text)) {
    out.push({
      kind: LEARNER_KINDS.insight,
      name: 'Says when an explanation has landed',
      content: 'Says when an explanation has landed, which makes it possible to tell which representation worked.',
      properties: { evidence: evidenceFor(text, land), strength: 'emerging', since: today() },
    });
  }
  return out;
}

/* ---------------- filing it in Mind ---------------- */

/**
 * Chooses the kind and properties, files it in Mind's Learning room, and links
 * it to the subject it came from when that subject exists as a thing.
 * Runs inside one Mind transaction.
 */
export async function rememberLearning({ message = '', blocks = [], subject = '', turnId = '' } = {}) {
  const profile = readLearnerProfile();
  const observations = learningObservations({ message, blocks, subject, profile });
  if (!observations.length) return [];
  const kept = [];
  await withMindWrite(() => {
    for (const o of observations) {
      try {
        const r = fileInMind({
          name: o.name,
          kind: o.kind,
          content: o.content,
          properties: o.properties,
          room: 'Learning',
          memoryType: 'learned',
          confidence: 0.6,
          importance: 0.65,
          source: { kind: 'study', ref: turnId },
        });
        const entity = r.entity;
        if (entity && subject) {
          const graph = readMind();
          const near = graph.entities.find(
            (e) =>
              e.status === 'active' &&
              ['Subject', 'Course', 'Topic'].includes(e.type) &&
              (norm(e.name) === norm(subject) || norm(subject).includes(norm(e.name))),
          );
          if (near) {
            try { relateMindEntities(near.id, entity.id, 'about'); } catch { /* already linked */ }
          }
        }
        kept.push({ id: entity?.id, name: o.name, kind: o.kind, room: r.room });
      } catch { /* one bad observation must not lose the rest */ }
    }
  });
  return kept;
}

/** Small helper for UI: the one-line summary of what was filed. */
export function learningSummary(kept = []) {
  if (!kept.length) return '';
  const names = kept.map((k) => k.name);
  return names.length === 1 ? 'Noted how you learn: ' + names[0] + '.' : 'Noted ' + names.length + ' things about how you learn.';
}
