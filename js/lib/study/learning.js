const quizScore = q => {
  const ids = (q.questions || []).map(question => question.id);
  const answered = ids.filter(id => q.answers?.[id]);
  return { answered: answered.length, right: answered.filter(id => q.answers[id].correct).length };
};
export const sessionScore = (s) => {
  let a = 0, r = 0;
  for (const qz of s.quizzes || []) { const sc = quizScore(qz); a += sc.answered; r += sc.right; }
  for (const t of [...(s.live?.archived || []), ...(s.live?.turns || [])]) if (t.role === 'grade' && t.correct != null) { a++; if (t.correct) r++; }
  return { answered: a, right: r };
};

export function priorStudyContext(allowed, sessions, currentId) {
  if (allowed !== true) return '';
  return JSON.stringify(sessions.filter(s => s.id !== currentId).slice(0, 12).map(s => ({ objective: s.title, ...sessionScore(s) }))).slice(0, 6000);
}
