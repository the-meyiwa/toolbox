/* ============================================================
   Study ↔ Assistant

   The Assistant can make a quiz inside Study and read the open
   session (files, quizzes, the question on screen). These tools are
   offered to the model only for people who can open Study, a
   private tool (js/lib/ai-provider.js filters them per turn).

   The open Study instance registers itself in `studyBridge`; with
   Study closed, a quiz goes into a new session and Study opens on it.
   ============================================================ */

import { normaliseQuiz } from './quiz.js';
import { BY_ID, canUseTool } from '../../registry/index.js';
import { requireStudyAccess, studyRpc } from './access.js';
import { matchesCourse } from './learning.js';

export const studyBridge = { active: null };
export const OPEN_SESSION_KEY = 'toolbox_study_open_session';

export const STUDY_TOOL_DECLARATIONS = [
  {
    name: 'study_curriculum_search',
    description: 'Search the authorized private Software Engineering curriculum by course code, title, topic or level. Returns verified metadata and lesson IDs, never guesses curriculum citations.',
    parameters: { type: 'object', properties: { query: { type: 'string' }, level: { type: 'integer', enum: [200,300,400] } }, required: ['query'] },
  },
  {
    name: 'study_open_lesson',
    description: 'Open a published lesson in the existing private Study tool. Use exact version and lesson IDs from study_curriculum_search. Does not award mastery or submit an answer.',
    parameters: { type: 'object', properties: { version: { type: 'string' }, lesson: { type: 'string' } }, required: ['version','lesson'] },
  },
  {
    name: 'study_create_quiz',
    description: 'Make a multiple-choice assessment in the current Study learning objective, or a quiz in a practice session (the person\'s private study tool) and show it to them, animated into view. Use when they ask to be quizzed or tested, or for practice questions, while studying. Write the questions yourself: from the open Study session\'s files (read them with study_session_info first), the conversation, or accurate knowledge. 4 choices each, exactly one right.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Short quiz title.' },
        questions: {
          type: 'array',
          description: 'The questions, in order.',
          items: {
            type: 'object',
            properties: {
              q: { type: 'string', description: 'The question.' },
              choices: { type: 'array', items: { type: 'string' }, description: 'Four answer choices.' },
              answer: { type: 'integer', description: 'Index (0-3) of the correct choice.' },
              explanation: { type: 'string', description: 'One or two sentences on why the answer is right.' },
              topic: { type: 'string', description: '2-4 word label for the concept tested.' },
            },
            required: ['q', 'choices', 'answer'],
          },
        },
      },
      required: ['questions'],
    },
  },
  {
    name: 'study_session_info',
    description: 'Read the authorized Study session or curriculum lesson currently open: course, version, official learning outcomes, original lesson, active exercise, recent answers and objective progress; or session files, quizzes and the current question. Prefer guided reasoning during an attempt. Do not invent curriculum citations or treat AI feedback as deterministic grading.',
    parameters: {
      type: 'object',
      properties: { include_text: { type: 'boolean', description: 'Include the context files\' text (default true).' } },
    },
  },
];
export const STUDY_TOOL_NAMES = new Set(STUDY_TOOL_DECLARATIONS.map(d => d.name));

export async function executeStudyTool(name, args = {}) {
  if (!STUDY_TOOL_NAMES.has(name)) return undefined;
  if (!args || typeof args !== 'object' || Array.isArray(args)) return { status: 'error', message: 'Use structured Study arguments.' };
  // Study is private: these do nothing for anyone who cannot open it.
  if (!canUseTool(BY_ID.get('study'))) return { status: 'error', message: 'That tool is not available.' };
  let account;
  try { account = await requireStudyAccess(); }
  catch { return { status: 'error', message: 'Study access could not be verified.' }; }
  if (studyBridge.active && studyBridge.active.accountId !== account) return { status: 'error', message: 'Open Study with the current account.' };
  if (name === 'study_curriculum_search') {
    if (typeof args.query !== 'string' || args.query.length > 200 || (args.level != null && ![200,300,400].includes(args.level))) return { status: 'error', message: 'Use a search string up to 200 characters and a valid academic level.' };
    const catalog = await studyRpc('study_catalog');
    const matches = catalog.flatMap(v => v.courses.filter(c => (!args.level || c.level === args.level) && matchesCourse(c,args.query)).map(c=>({ version:v.id,course:c })));
    return { status:'success', matches:matches.slice(0,20), total:matches.length };
  }
  if (name === 'study_open_lesson') {
    if (typeof args.version !== 'string' || args.version.length>240 || typeof args.lesson !== 'string' || !/^[a-z0-9-]{1,120}$/.test(args.lesson)) return { status:'error', message:'Use exact version and lesson identifiers.' };
    const active=studyBridge.active;
    if (!active) return { status:'error',message:'Open Study first, then open the lesson.' };
    await active.showCurriculum();
    const reader=active.curriculum;
    if (!reader.catalog.some(v=>v.id===args.version)) return {status:'error',message:'Curriculum version unavailable.'};
    reader.versionId=args.version;await reader.loadProgress();await reader.openLesson(args.lesson);
    return {status:'success',shown:true,lesson:args.lesson};
  }
  if (name === 'study_session_info') {
    if (args.include_text != null && typeof args.include_text !== 'boolean') return { status: 'error', message: 'include_text must be a boolean.' };
    const s = studyBridge.active;
    if (!s) return { status: 'success', open: false, message: 'Study is not open. The person can open it from Tools → Private.' };
    return { status: 'success', open: true, ...(await s.describe({ includeText: args.include_text !== false })) };
  }
  if (name === 'study_create_quiz') {
    if (!Array.isArray(args.questions) || args.questions.length > 100) return { status: 'error', message: 'Supply between 1 and 100 questions.' };
    const quiz = normaliseQuiz({ title: args.title, questions: args.questions });
    if (!quiz) return { status: 'error', message: 'No usable questions: each needs q, at least 2 distinct choices and a valid answer index.' };
    if (studyBridge.active?.view === 'objectives' && studyBridge.active.objectives?.data) {
      const manager = studyBridge.active.objectives;
      await manager.rpc('study_assessment_create', { p_session:manager.currentSession, p_id:crypto.randomUUID(), p_title:quiz.title, p_questions:quiz.questions.map((q,i)=>({...q,id:`q${i}`,type:'mcq',topic:q.topic||manager.data.objective.title})) });
      await manager.refresh(); await manager.paint();
      return { status:'success', shown:true, title:quiz.title, questions:quiz.questions.length, message:'The assessment is attached once to the current objective conversation. Wait for explicit submission; do not repeat its questions or evaluate unfinished answers.' };
    }
    if (studyBridge.active) {
      await studyBridge.active.addQuiz(quiz, { from: 'assistant' });
      return { status: 'success', shown: true, title: quiz.title, questions: quiz.questions.length, message: `The quiz "${quiz.title}" (${quiz.questions.length} questions) is now on screen in Study. Do not repeat the questions in your reply; say it is ready.` };
    }
    const { createStudyStore } = await import('./store.js');
    const { getCurrentUser } = await import('../supabase.js');
    const store = createStudyStore(getCurrentUser()?.id || 'local');
    const session = store.blank(quiz.title);
    const now = Date.now();
    session.quizzes.push({ id: store.uid('qz'), title: quiz.title, createdAt: now, prompt: 'Made by the Assistant', questions: quiz.questions.map((q, i) => ({ ...q, id: `q${now.toString(36)}${i}` })), answers: {}, finishedAt: null });
    await store.save(session);
    try { sessionStorage.setItem(OPEN_SESSION_KEY, session.id); } catch { /* ignore */ }
    window.location.hash = '#study';
    return { status: 'success', shown: true, title: quiz.title, questions: quiz.questions.length, message: `Opened Study with the quiz "${quiz.title}". Do not repeat the questions; say it is ready.` };
  }
  return undefined;
}
