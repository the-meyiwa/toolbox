// Pure learning rules. Opening a lesson contributes no mastery evidence.
export function matchesCourse(course, query = '') {
  const text = String(query).trim().toLowerCase();
  if (!text) return true;
  const compact = text.replace(/[^a-z0-9]/g, '');
  const codes = [course.code, ...(course.searchAliases || [])];
  if (compact && codes.some(code => code.toLowerCase().replace(/[^a-z0-9]/g, '').includes(compact))) return true;
  return `${course.title} ${course.level} Level ${course.descriptionRecord?.contents || ''} ${(course.modules || []).map(m=>m.title).join(' ')}`.toLowerCase().includes(text);
}

export function gradeQuestion(question, response) {
  if (question.type === 'mcq') {
    if (!Number.isInteger(response) || response < 0 || response >= question.choices.length) throw new Error('Choose an answer.');
    return { correct: response === question.answer, method: 'deterministic', feedback: question.feedback };
  }
  if (question.type === 'exact') {
    if (typeof response !== 'string' || !response.trim() || response.length > 8000) throw new Error('Enter a short answer.');
    return { correct: question.accepted.some(a => a.trim().toLowerCase() === response.trim().toLowerCase()), method: 'deterministic', feedback: question.feedback };
  }
  if (question.type !== 'reasoning' || typeof response !== 'string' || !response.trim() || response.length > 8000) throw new Error('Enter your reasoning.');
  return { correct: null, method: 'ungraded', feedback: question.feedback, rubric: question.rubric };
}

export function objectiveProgress(questions, attempts, now = Date.now()) {
  const byQuestion = new Map();
  for (const attempt of [...attempts].sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id))) byQuestion.set(attempt.questionId, attempt);
  const objectives = new Map();
  for (const q of questions) for (const id of q.objectiveIds) {
    const row = objectives.get(id) || { id, tested: 0, correct: 0, lastAt: null, reviewAt: null };
    const a = byQuestion.get(q.id);
    if (a?.correct != null) {
      row.tested++; if (a.correct) row.correct++;
      const at = Date.parse(a.at);
      row.lastAt = Math.max(row.lastAt || 0, at);
      const due = at + (a.correct ? 7 : 1) * 86400000;
      row.reviewAt = Math.min(row.reviewAt ?? Infinity, due);
    }
    objectives.set(id, row);
  }
  return [...objectives.values()].map(r => ({ ...r, estimate: r.tested ? r.correct / r.tested : null, mastered: r.tested >= 2 && r.correct / r.tested >= .8, due: r.reviewAt != null && r.reviewAt <= now }));
}

export function traceActivity(activity, step = 0) {
  if (activity.type !== 'trace' || !Array.isArray(activity.steps) || !activity.steps.length || !Number.isFinite(step)) throw new Error('No trace is available.');
  return activity.steps[Math.max(0, Math.min(activity.steps.length - 1, Math.floor(step)))];
}
