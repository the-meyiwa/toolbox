// Offline, privileged import preparation. Does not send private content to a public service.
import { readFile, writeFile, realpath } from 'node:fs/promises';
import { resolve, dirname, relative } from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { validateCurriculum } from '../js/lib/study/curriculum-schema.js';
const literal = value => `'${String(value).replace(/'/g, "''")}'`;
const json = value => `${literal(JSON.stringify(value))}::jsonb`;
export async function prepareImport(input) {
  const location = await realpath(resolve(input)), base = dirname(location);
  const bundle = JSON.parse(await readFile(location, 'utf8'));
  const lessons = [];
  for (const c of bundle.courses || []) for (const m of c.modules || []) for (const ref of m.lessons || []) {
    if (typeof ref.file !== 'string') throw new Error('Missing lesson file.');
    const path = await realpath(resolve(base, ref.file));
    if (relative(base, path).startsWith('..') || path === base) throw new Error('Lesson path escapes the curriculum directory.');
    lessons.push(JSON.parse(await readFile(path, 'utf8')));
  }
  const errors = validateCurriculum(bundle, lessons);
  if (errors.length) throw new Error(errors.join('\n'));
  const fingerprint = createHash('sha256').update(JSON.stringify({ bundle, lessons })).digest('hex');
  const versionId = `${bundle.id}:${bundle.version}`;
  const meta = { ...bundle, courses: undefined, fingerprint };
  // Immutable releases: identical imports are no-ops. Edited material requires a new version.
  const statements = ['begin;', `do $study_import$ begin\nif exists(select 1 from toolbox_private.study_versions where id=${literal(versionId)} and metadata->>'fingerprint'<>${literal(fingerprint)}) then raise exception 'Curriculum version is immutable; create a new version.'; end if;\nend $study_import$;`,
    `insert into toolbox_private.study_versions(id,curriculum_id,version,metadata,status) values(${literal(versionId)},${literal(bundle.id)},${literal(bundle.version)},${json(meta)},${literal(bundle.status)}) on conflict do nothing;`];
  for (const c of bundle.courses) statements.push(`insert into toolbox_private.study_courses(version_id,id,code,level,semester,title,metadata) values(${literal(versionId)},${literal(c.id)},${literal(c.code)},${c.level},${c.semester},${literal(c.title)},${json(c)}) on conflict do nothing;`);
  for (const l of lessons) statements.push(`insert into toolbox_private.study_lessons(version_id,id,course_id,module_id,title,body,status) values(${literal(versionId)},${literal(l.id)},${literal(l.courseId)},${literal(l.moduleId)},${literal(l.title)},${json(l)},${literal(l.status)}) on conflict do nothing;`);
  statements.push('commit;');
  return { sql: statements.join('\n'), summary: { versionId, courses: bundle.courses.length, modules: bundle.courses.reduce((n,c) => n+c.modules.length,0), lessons: lessons.length, completeCourses: bundle.courses.filter(c => c.contentStatus === 'complete').length, fingerprint } };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [input, output] = process.argv.slice(2);
  if (!input || !output) throw new Error('Usage: node scripts/study-import.mjs study-content/software-engineering/curriculum.json /tmp/study-import.sql');
  const result = await prepareImport(input);
  await writeFile(output, result.sql, { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify(result.summary));
}
