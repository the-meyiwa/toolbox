// Import-time validation only. No private curriculum is imported by browser bundles.
const identifier = /^[a-z0-9][a-z0-9-]{0,119}$/;
const words = value => String(value || '').trim().split(/\s+/).filter(Boolean).length;
export function validateCurriculum(bundle, lessons = []) {
  const errors = [];
  const check = (ok, message) => { if (!ok) errors.push(message); };
  check(bundle?.schemaVersion === 1 && identifier.test(bundle?.id || '') && identifier.test(bundle?.version || ''), 'Invalid curriculum identity/version.');
  check(Array.isArray(bundle?.courses) && bundle.courses.length > 0, 'No verified course inventory.');
  check(['draft','validated','published','needs_review'].includes(bundle?.status), 'Invalid curriculum publication status.');
  check(bundle?.applicability?.confirmed === false || typeof bundle?.applicability?.evidence === 'string', 'Confirmed cohort requires evidence.');
  const sources = new Map((bundle?.sources || []).map(s => [s.id, s]));
  check(sources.size === bundle?.sources?.length, 'Duplicate source IDs.');
  for (const s of sources.values()) check(/^https:\/\//.test(s.url || '') && /^[a-f0-9]{64}$/.test(s.sha256 || '') && s.status === 'verified', `Source ${s.id}: missing verified URL/checksum.`);
  const courseIds = new Set(), lessonIds = new Set();
  const allLessons = new Map(lessons.map(l => [l.id, l]));
  check(allLessons.size === lessons.length, 'Duplicate lesson IDs.');
  for (const c of bundle?.courses || []) {
    const label = c.code || c.id;
    check(identifier.test(c.id || '') && !courseIds.has(c.id), `${label}: duplicate/invalid course ID.`); courseIds.add(c.id);
    check(typeof c.title === 'string' && c.title.trim() && typeof c.code === 'string' && c.code.trim(), `${label}: missing official identity.`);
    check([200, 300, 400].includes(c.level) && [1, 2].includes(c.semester) && Number.isInteger(c.credits) && c.credits >= 0, `${label}: invalid explicit placement/credits.`);
    check(['core', 'elective', null].includes(c.classification), `${label}: invalid classification.`);
    check(sources.has(c.provenance?.sourceId) && Number.isInteger(c.provenance?.page) && c.provenance.page > 0, `${label}: missing provenance.`);
    check(['code','title','level','semester','credits'].every(f => c.provenance?.verifiedFields?.includes(f)), `${label}: missing verified fields.`);
    const official = (c.descriptionRecord?.learningOutcomes || []).map((_, i) => `${c.id}-o${i + 1}`);
    const outcomes = new Set([...official, ...(c.supplementaryObjectives || []).map(o => o.id)]);
    check((c.supplementaryObjectives || []).every(o => o.origin === 'original' && o.text && identifier.test(o.id)), `${label}: supplementary objectives must be labelled original.`);
    const covered = new Set(), assessed = new Set();
    const moduleIds = new Set();
    for (const m of c.modules || []) {
      check(identifier.test(m.id || '') && !moduleIds.has(m.id) && words(m.title) >= 1, `${label}: invalid module.`); moduleIds.add(m.id);
      for (const ref of m.lessons || []) {
        const l = allLessons.get(ref.id);
        check(!!l && !lessonIds.has(ref.id), `${label}: missing/duplicate lesson ${ref.id}.`); lessonIds.add(ref.id);
        if (!l) continue;
        check(l.courseId === c.id && l.moduleId === m.id && l.status === 'published', `${ref.id}: invalid placement/status.`);
        check(['original', 'ai_supplement', 'user_material'].includes(l.origin) && l.author !== 'NUC' && l.author !== 'Babcock University', `${ref.id}: educational material must not impersonate an official author.`);
        check(l.objectiveIds?.length > 0 && l.objectiveIds.every(id => outcomes.has(id)), `${ref.id}: objectives are not documented for this course.`);
        l.objectiveIds?.forEach(id => covered.add(id));
        check(l.sections?.length >= 3 && l.sections.every(s => identifier.test(s.id || '') && s.title && words(s.body) >= 12), `${ref.id}: substantive sections are required.`);
        check(new Set((l.sections || []).map(s => s.id)).size === l.sections?.length, `${ref.id}: duplicate section IDs.`);
        check(words(l.sections?.map(s => s.body).join(' ')) >= 180, `${ref.id}: explanation is too thin to publish.`);
        check(l.workedExamples?.length > 0 && l.activities?.length > 0 && l.questions?.length >= 2 && l.misconceptions?.length > 0, `${ref.id}: examples, practice, misconceptions and assessment are required.`);
        const qids = new Set();
        for (const q of l.questions || []) {
          check(identifier.test(q.id || '') && !qids.has(q.id), `${ref.id}: invalid/duplicate question ID.`); qids.add(q.id);
          check(q.objectiveIds?.length > 0 && q.objectiveIds.every(id => l.objectiveIds.includes(id)), `${q.id}: invalid objective mapping.`);
          q.objectiveIds?.forEach(id => assessed.add(id));
          check(q.prompt && q.feedback && ['mcq','exact','reasoning'].includes(q.type), `${q.id}: invalid question/feedback.`);
          if (q.type === 'mcq') check(q.choices?.length >= 2 && new Set(q.choices).size === q.choices.length && Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.choices.length, `${q.id}: invalid choices/answer.`);
          if (q.type === 'exact') check(q.accepted?.length > 0 && q.accepted.every(a => typeof a === 'string' && a.trim()), `${q.id}: missing accepted answers.`);
          if (q.type === 'reasoning') check(q.rubric?.length > 0, `${q.id}: missing review rubric.`);
        }
        for (const a of l.activities || []) {
          check(['trace','code','reasoning','plot','tool'].includes(a.type) && a.prompt, `${ref.id}: unsupported activity.`);
          if (a.type === 'trace') check(a.steps?.length > 1 && a.steps.every(s => s.title && s.explanation && s.state != null), `${ref.id}: unusable trace.`);
          if (a.type === 'plot') check(typeof a.expression === 'string' && a.expression.length <= 300, `${ref.id}: invalid plot.`);
          if (a.type === 'tool') check(a.tool === 'uml-diagram' && a.kind === 'uml' && typeof a.text === 'string', `${ref.id}: unsupported handoff.`);
          if (a.type === 'code') check(['javascript','python','sql'].includes(a.language) && typeof a.code === 'string', `${ref.id}: unsupported runtime.`);
        }
      }
    }
    if (c.contentStatus === 'complete') check(outcomes.size > 0 && [...outcomes].every(id => covered.has(id) && assessed.has(id)), `${label}: incomplete objective coverage cannot be called complete.`);
  }
  check([...allLessons.keys()].every(id => lessonIds.has(id)), 'Orphan lesson.');
  return errors;
}
