import { requireStudyAccess, studyRpc } from './access.js';
import { objectiveProgress, traceActivity, matchesCourse } from './learning.js';
import { studyBridge } from './assistant.js';
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const button = (label, action, value = '') => `<button type="button" class="st-btn" data-study="${action}" data-value="${esc(value)}">${esc(label)}</button>`;
const safeUrl = value => { try { const u = new URL(value); return u.protocol === 'https:' ? esc(u.href) : ''; } catch { return ''; } };

export class CurriculumReader {
  constructor(host, owner) {
    this.host = host; this.owner = owner; this.level = '200'; this.semester = ''; this.pathway = 'utme'; this.query = ''; this.generation = 0; this.traceSteps = new Map();
    this.events = new AbortController();
    host.addEventListener('click', e => { const b = e.target.closest('[data-study]'); if (b) void this.action(b).catch(error => this.error(error)); }, { signal: this.events.signal });
    host.addEventListener('change', e => {
      if (!e.target.matches('[data-study-filter]')) return;
      const key = e.target.dataset.studyFilter;
      if (key === 'versionId') { this.versionId = e.target.value; this.courseId = null; this.lesson = null; this.review = null; void this.loadProgress().then(() => this.paint()).catch(error => this.error(error)); }
      else { this[key] = e.target.value; this.paint(); }
    }, { signal: this.events.signal });
    host.addEventListener('input', e => {
      if (e.target.matches('textarea')) this.exercise = { lessonId: this.lesson?.id, questionId: e.target.closest('[data-study-question]')?.dataset.studyQuestion || null, activityId: e.target.closest('[data-activity]')?.dataset.activity || null, response: e.target.value.slice(0,8000) };
      if (!e.target.matches('[data-study-search]')) return;
      this.query = e.target.value;
      // Update only the results to retain focus and selection while typing.
      const list = host.querySelector('[data-study-results]'); if (list) list.innerHTML = this.courseCards();
    }, { signal: this.events.signal });
    host.addEventListener('submit', e => { if (e.target.matches('[data-study-question]')) { e.preventDefault(); void this.answer(e.target).catch(error => this.error(error)); } }, { signal: this.events.signal });
  }
  current() { return this.catalog?.find(v => v.id === this.versionId); }
  placements() {
    return (this.current()?.courses || []).flatMap(c => c.pathways.includes(this.pathway) ? [c] : (c.alternatePlacements || []).filter(p=>p.pathway===this.pathway).map(p=>({...c,level:p.level,semester:p.semester,provenance:{...c.provenance,page:p.page,section:'Direct-entry table'}})));
  }
  course() { return this.placements().find(c => c.id === this.courseId) || this.current()?.courses.find(c=>c.id===this.courseId); }
  valid() { return !this.dead && !this.owner.dead && this.owner.view === 'curriculum'; }
  async start() {
    this.host.innerHTML = '<p class="st-panel" role="status">Loading curriculum…</p>';
    this.catalog = await studyRpc('study_catalog');
    if (!this.valid()) return;
    if (!this.current()) this.versionId = this.catalog?.at(-1)?.id;
    await this.loadProgress();
    if (this.valid()) this.paint();
  }
  async loadProgress() { this.progress = this.versionId ? await studyRpc('study_progress', { p_version: this.versionId }) : { attempts: [] }; }
  error(error) {
    if (!this.valid()) return;
    let node = this.host.querySelector('[data-study-error]');
    if (!node) { node = document.createElement('p'); node.setAttribute('data-study-error',''); node.setAttribute('role','alert'); node.className='st-panel'; this.host.prepend(node); }
    node.textContent = error.message || 'Study is temporarily unavailable. Your saved work is preserved.';
  }
  state(course = this.course()) {
    const questions = (course?.modules || []).flatMap(m => m.lessons.flatMap(l => l.questions || []));
    return objectiveProgress(questions, this.progress?.attempts || []);
  }
  complete(ref) { const states = this.state(); return ref.objectiveIds?.length > 0 && ref.objectiveIds.every(id => states.find(s => s.id === id)?.mastered); }
  courseCards() {
    const courses = this.placements().filter(c => (this.query.trim() || String(c.level) === this.level) && (!this.semester || String(c.semester) === this.semester) && matchesCourse(c,this.query));
    return courses.length ? courses.map(c => `<article class="st-panel st-course-card"><p class="st-muted">${esc(c.code)} · Semester ${c.semester} · ${c.credits} credit${c.credits === 1 ? '' : 's'}</p><h3>${esc(c.title)}</h3><p>${c.contentStatus === 'complete' ? 'Documented outcomes covered' : c.modules.length ? 'Partial learning coverage' : 'Learning material needs review'}</p>${button('Open course','course',c.id)}</article>`).join('') : '<p class="st-panel" role="status">No matching courses in this selection.</p>';
  }
  paint() {
    if (!this.valid()) return;
    this.clearPlots();
    const version = this.current(), course = this.course();
    if (!version) { this.host.innerHTML = '<section class="st-panel"><h2>Software Engineering</h2><p>No validated curriculum has been installed yet. Your existing Study sessions remain available.</p></section>'; return; }
    const header = `<nav class="st-curr-crumbs" aria-label="Curriculum">${button('Software Engineering','catalog')}${course ? `<span>/ ${course.level}L · Semester ${course.semester}</span>${button(course.code,'course',course.id)}` : ''}</nav>`;
    if (!course) {
      this.host.innerHTML = `${header}<header class="st-panel"><h2>Software Engineering</h2><p>Learn, practise, and revisit concepts across 200–400 Level.</p><p class="st-muted">Target cohort: ${esc(version.metadata.applicability.requestedCohort)}. ${version.metadata.applicability.confirmed ? 'Applicability confirmed.' : 'The bulletin’s applicability to this cohort still needs confirmation.'}</p></header><div class="st-curr-filters"><label>Version<select data-study-filter="versionId">${this.catalog.map(v=>`<option value="${esc(v.id)}" ${v.id===this.versionId?'selected':''}>${esc(v.metadata.version)}</option>`).join('')}</select></label><label>Level<select data-study-filter="level">${[200,300,400].map(l=>`<option ${String(l)===this.level?'selected':''}>${l}</option>`).join('')}</select></label><label>Semester<select data-study-filter="semester"><option value="">Both</option>${[1,2].map(s=>`<option ${String(s)===this.semester?'selected':''}>${s}</option>`).join('')}</select></label><label>Entry<select data-study-filter="pathway"><option value="utme" ${this.pathway==='utme'?'selected':''}>UTME</option><option value="direct-entry" ${this.pathway==='direct-entry'?'selected':''}>Direct entry</option></select></label><label class="st-curr-search">Find a course<input type="search" data-study-search value="${esc(this.query)}" placeholder="Code, name, topic, level"></label></div>${this.progress?.position ? button('Resume last position','resume') : ''}<div class="st-curr-courses" data-study-results>${this.courseCards()}</div>`;
      return;
    }
    const objectives = [...(course.descriptionRecord?.learningOutcomes || []).map((text,i)=>({id:`${course.id}-o${i+1}`,text,origin:'official'})), ...(course.supplementaryObjectives||[])], states = this.state();
    const modules = course.modules.map(m => `<details class="st-panel" open><summary>${esc(m.title)} · ${m.lessons.filter(l=>this.complete(l)).length}/${m.lessons.length} lessons with mastery evidence</summary>${button('Review module','review-module',m.id)}<ol class="st-curr-lessons">${m.lessons.map(l=>`<li>${button(`${this.complete(l)?'Reviewed: ':''}${l.title}`,'lesson',l.id)}</li>`).join('')}</ol></details>`).join('');
    const provenance = `<details class="st-panel"><summary>Curriculum sources and discrepancies</summary><p>Verified curriculum metadata is separate from Toolbox’s original explanations. Official prerequisites: ${course.prerequisites == null ? 'not documented in this source' : esc(course.prerequisites)}.</p><p>Course-table classification: ${esc(course.classification || 'not stated')}.</p>${version.metadata.sources.map(s=>`<p><a href="${safeUrl(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.institution)}</a> · ${esc(s.edition || 'Edition not stated')} · SHA-256 ${esc(s.sha256.slice(0,12))}…</p>`).join('')}<p>Institutional placement: page ${course.provenance.page}.</p>${course.discrepancies.map(d=>`<p>${esc(d)}</p>`).join('')}${course.relatedDescriptionRecords?.length?'<p>Related description records have a different course code. Their equivalence is unconfirmed.</p>':''}</details>`;
    const outcomes = `<details class="st-panel"><summary>Learning objectives and review</summary>${objectives.length ? `<ol>${objectives.map((o,i)=>{const s=states.find(s=>s.id===o.id);return `<li>${esc(o.text)}${o.origin==='original'?' (Toolbox supplementary objective)':''} <span class="st-muted">${s?.mastered?'Mastery evidence':s?.tested?`${s.correct}/${s.tested} distinct checks correct`:'Not assessed'}${s?.due?' · Review due':''}</span></li>`;}).join('')}</ol>` : '<p>The linked bulletin does not provide a matching detailed outcome record. No official outcomes have been invented.</p>'}<p class="st-muted">Mastery is a limited estimate: at least two distinct deterministic checks per objective, with 80% correct on the latest attempts. Written assignments remain ungraded until reviewed.</p></details>`;
    this.host.innerHTML = `${header}<header class="st-panel"><h2>${esc(course.code)} · ${esc(course.title)}</h2><p>${course.contentStatus==='complete'?'Documented outcomes covered.':course.modules.length?'Partial learning coverage; the full course is not yet complete.':'Learning coverage is awaiting review.'}</p></header>${button('Learn this course','learn-adaptively',course.id)}${this.review ? this.reviewHtml() : this.lesson ? this.lessonHtml() : `${course.modules.length?button('Review course','review-course',course.id):''}${outcomes}${modules || '<p class="st-panel" role="status">No published lessons yet. This course is listed because its identity is verified, not because its learning material is complete.</p>'}${provenance}`}`;
    if (this.lesson) this.paintTraces();
  }
  lessonHtml() {
    const l = this.lesson;
    return `<article class="st-curr-reader"><header class="st-panel"><h3>${esc(l.title)}</h3><p class="st-muted">${l.origin==='original'?'Original Toolbox explanation':l.origin==='ai_supplement'?'AI-generated supplement':'User-created learning material'} · ${esc(l.coverageNote || 'Foundation lesson; not a substitute for the full course.')}</p><div class="st-curr-actions">${button('Explain this concept','ask','explain')}${button('Explain differently','ask','different')}${button('Guide me through a problem','ask','guide')}${button('Show a full worked solution','ask','solution')}</div></header>${l.sections.map(s=>`<section class="st-panel" data-section="${esc(s.id)}"><h4>${esc(s.title)}</h4><p class="st-curr-prose">${esc(s.body)}</p>${button('Resume here next time','position',s.id)}</section>`).join('')}<section class="st-panel"><h4>Worked examples</h4>${l.workedExamples.map(ex=>`<h5>${esc(ex.title)}</h5><p class="st-curr-prose">${esc(ex.explanation)}</p>${ex.code?`<pre><code>${esc(ex.code)}</code></pre>`:''}`).join('')}</section><section class="st-panel"><h4>Common misconceptions</h4><ul>${l.misconceptions.map(m=>`<li>${esc(m)}</li>`).join('')}</ul></section>${l.activities.map(a=>`<section class="st-panel" data-activity="${esc(a.id)}"><h4>${esc(a.title)}</h4><p>${esc(a.prompt)}</p>${a.type==='trace'?`<div data-trace-state></div><div class="st-curr-actions">${button('Previous step','trace-back',a.id)}${button('Next step','trace-next',a.id)}</div>`:a.type==='plot'?`<label>Function of x<input data-plot-expression maxlength="300" value="${esc(a.expression)}"></label>${button('Draw graph','plot',a.id)}<div data-plot></div><pre data-plot-values role="status">Draw the graph to compare numerical values.</pre>`:a.type==='tool'?button('Open in UML Diagram','handoff',a.id):a.type==='code'?`<label>Editable ${esc(a.language)} example<textarea data-code spellcheck="false">${esc(a.code)}</textarea></label><div class="st-curr-actions">${button('Run example','run',a.id)}${button('Stop','stop')}</div><pre role="status" data-code-output>Run locally to see the result. Python and SQL load their existing runtimes on first use.</pre>`:`<label>Your reasoning<textarea data-practice maxlength="8000"></textarea></label><details><summary>Review criteria</summary><p>${esc(a.rubric || 'State your assumptions, show the steps, consider a counterexample, and justify your conclusion.')}</p></details>`}</section>`).join('')}<section class="st-panel"><h4>Check your understanding</h4><p>Retries are allowed. A new answer replaces the mastery evidence for that check; it does not add duplicate evidence.</p>${l.questions.map(q=>`<form data-study-question="${esc(q.id)}"><fieldset><legend>${esc(q.prompt)}</legend>${q.type==='mcq'?q.choices.map((choice,i)=>`<label class="st-curr-choice"><input type="radio" name="answer" value="${i}" required> ${esc(choice)}</label>`).join(''):`<label>Your answer<textarea name="answer" required maxlength="8000"></textarea></label>`}<button class="st-btn" type="submit">${q.type==='reasoning'?'Compare with rubric':'Check answer'}</button><p role="status" data-feedback></p>${this.previousAttempt(q)}</fieldset></form>`).join('')}</section><section class="st-panel"><h4>Related concepts</h4>${(l.relatedCourses || []).filter(id=>this.current().courses.some(c=>c.id===id)).map(id=>button(this.current().courses.find(c=>c.id===id).code,'course',id)).join('') || '<p>Use the course search to find related topics.</p>'}<h4>References</h4>${(l.references||[]).map(r=>`<p><a href="${safeUrl(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.title)}</a></p>`).join('')}</section></article>`;
  }
  reviewHtml() {
    return `<section class="st-panel"><h3>Review published learning material</h3><p>This reuses the lesson checks and their objective mappings. It covers published material only, not every requirement of an incomplete course. Written responses use a review rubric and remain ungraded.</p>${this.review.length?this.review.map(({question:q})=>`<form data-study-question="${esc(q.id)}"><fieldset><legend>${esc(q.prompt)}</legend>${q.type==='mcq'?q.choices.map((c,i)=>`<label class="st-curr-choice"><input type="radio" name="answer" value="${i}" required>${esc(c)}</label>`).join(''):`<label>Your answer<textarea name="answer" required maxlength="8000"></textarea></label>`}<button type="submit" class="st-btn">${q.type==='reasoning'?'Compare with rubric':'Check answer'}</button><p role="status" data-feedback></p>${this.previousAttempt(q)}</fieldset></form>`).join(''):'<p>No published checks in this selection.</p>'}</section>`;
  }
  previousAttempt(question) {
    const attempt=this.progress?.attempts?.find(a=>a.questionId===question.id);
    if(!attempt)return '';
    const response=question.type==='mcq'?question.choices[attempt.response]:attempt.response;
    return `<details><summary>Review your last attempt</summary><p>Your answer: ${esc(response)}</p><p>${attempt.correct===null?'Ungraded written response.':attempt.correct?'Correct.':'Not yet.'} ${esc(attempt.feedback?.feedback || '')}</p></details>`;
  }
  paintTraces() {
    for (const a of this.lesson.activities.filter(a=>a.type==='trace')) {
      const step=this.traceSteps.get(a.id)||0, current=traceActivity(a,step);
      const section=[...this.host.querySelectorAll('[data-activity]')].find(n=>n.dataset.activity===a.id);
      if (!section) continue;
      section.querySelector('[data-trace-state]').innerHTML=`<p>Step ${step+1}/${a.steps.length}: ${esc(current.title)}</p><pre>${esc(JSON.stringify(current.state,null,2))}</pre><p>${esc(current.explanation)}</p>`;
      section.querySelector('[data-study="trace-back"]').disabled=step===0;
      section.querySelector('[data-study="trace-next"]').disabled=step===a.steps.length-1;
    }
  }
  async openLesson(id) {
    const generation = ++this.generation;
    const lesson = await studyRpc('study_lesson',{p_version:this.versionId,p_lesson:id});
    if (!this.valid() || generation !== this.generation) return;
    await studyRpc('study_start',{p_version:this.versionId,p_course:lesson.courseId});
    if (!this.valid() || generation !== this.generation) return;
    this.stopCode(); this.review=null;this.lesson=lesson; this.courseId=lesson.courseId; this.paint(); this.host.scrollTop=0;
  }
  async action(b) {
    await requireStudyAccess();
    if (!this.valid()) return;
    const value=b.dataset.value;
    switch(b.dataset.study) {
      case 'catalog': this.generation++;this.stopCode();this.courseId=null;this.lesson=null;this.review=null;this.paint();return;
      case 'course': await studyRpc('study_start',{p_version:this.versionId,p_course:value});if(!this.valid())return;this.generation++;this.stopCode();this.courseId=value;this.lesson=null;this.review=null;this.paint();this.host.scrollTop=0;return;
      case 'learn-adaptively': await this.owner.showObjectives({courseRef:{version:this.versionId,course:this.courseId}});return;
      case 'lesson': await this.openLesson(value);return;
      case 'resume': {
        const p=this.progress.position;await this.openLesson(p.lesson_id);
        [...this.host.querySelectorAll('[data-section]')].find(s=>s.dataset.section===p.section_id)?.scrollIntoView({block:'start'});return;
      }
      case 'position': await studyRpc('study_position',{p_version:this.versionId,p_lesson:this.lesson.id,p_section:value});await this.loadProgress();b.textContent='Position saved';return;
      case 'trace-next': case 'trace-back': {
        const a=this.lesson.activities.find(a=>a.id===value); if (!a) return;
        this.traceSteps.set(value, Math.max(0,Math.min(a.steps.length-1,(this.traceSteps.get(value)||0)+(b.dataset.study==='trace-next'?1:-1))));this.paintTraces();return;
      }
      case 'review-module': case 'review-course': {
        const generation=++this.generation;
        const rows=await studyRpc('study_review',{p_version:this.versionId,p_course:this.courseId,p_module:b.dataset.study==='review-module'?value:null});
        if (!this.valid()||generation!==this.generation)return;
        this.stopCode();this.lesson=null;this.review=rows;this.paint();this.host.scrollTop=0;return;
      }
      case 'plot': await this.plot(b);return;
      case 'handoff': {
        const a=this.lesson.activities.find(a=>a.id===value);
        if (!a || a.tool!=='uml-diagram' || a.kind!=='uml')throw Error('Unsupported learning tool.');
        await studyRpc('study_position',{p_version:this.versionId,p_lesson:this.lesson.id,p_section:this.progress?.position?.lesson_id===this.lesson.id?this.progress.position.section_id:this.lesson.sections[0].id});
        const { transferIntoTool }=await import('../interop.js');
        await transferIntoTool(a.tool,{name:'study-model.uml',kind:a.kind,text:a.text,from:'study'});return;
      }
      case 'run': await this.runCode(b);return;
      case 'stop': this.stopCode();return;
      case 'ask': {
        const prompts={explain:'Explain the current concept, connecting it to its learning objectives.',different:'Explain the current concept using a different example and a plain-language analogy.',guide:'Ask me one useful question about the current exercise, then guide my reasoning without revealing the solution.',solution:'I explicitly request a full worked explanation and solution for the current exercise.'};
        const { openAssistant }=await import('../assistant-popup.js');
        await openAssistant({ prompt: prompts[value] || prompts.guide, context: await this.assistantContext(), send: true });return;
      }
    }
  }
  async answer(form) {
    const version=this.versionId, generation=this.generation;
    const reviewItem=this.review?.find(r=>r.question.id===form.dataset.studyQuestion);
    const q=reviewItem?.question||this.lesson?.questions.find(q=>q.id===form.dataset.studyQuestion);
    const lesson=reviewItem?.lessonId||this.lesson?.id;
    const feedback=form.querySelector('[data-feedback]'), submit=form.querySelector('button[type="submit"]');
    const input=q.type==='mcq'?form.querySelector('input:checked'):form.querySelector('textarea');
    if (!input) return;
    const response=q.type==='mcq'?Number(input.value):input.value;
    // Keep the UUID for an unchanged retry after a lost response.
    const key=JSON.stringify(response);if (form.dataset.attemptValue!==key) { form.dataset.attemptValue=key;form.dataset.attempt=crypto.randomUUID(); }
    submit.disabled=true;
    try {
      const result=await studyRpc('study_answer',{p_version:version,p_lesson:lesson,p_question:q.id,p_response:response,p_attempt:form.dataset.attempt});
      if (!this.valid() || generation!==this.generation) return;
      feedback.textContent=`${result.correct===null?'Written response is ungraded.':result.correct?'Correct.':'Not yet.'} ${result.feedback}${result.rubric?` Review: ${result.rubric.join(' ')}`:''}`;
      await this.loadProgress();
    } finally { submit.disabled=false; }
  }
  clearPlots() { for(const cleanup of this.plotCleanups?.values()||[])cleanup();this.plotCleanups=new Map(); }
  async plot(button) {
    const section=button.closest('[data-activity]'),a=this.lesson.activities.find(a=>a.id===button.dataset.value);
    const expression=section.querySelector('[data-plot-expression]').value;
    if(expression.length>300)throw Error('Use a shorter expression.');
    const [{parse,compileReal},{mountPlot}]=await Promise.all([import('../mathx/expr.js'),import('../mathx/plot-view.js')]);
    if(!this.valid())return;
    const f=compileReal(parse(expression));const items=[{name:expression,f}];
    if(a.compare)items.push({name:a.compare,f:compileReal(parse(a.compare))});
    this.plotCleanups?.get(a.id)?.();this.plotCleanups||=new Map();
    this.plotCleanups.set(a.id,mountPlot(section.querySelector('[data-plot]'),{type:'fn',items,x:[0,6]}));
    section.querySelector('[data-plot-values]').textContent=[2.9,3,3.1,4].map(x=>`x=${x}: ${items.map(item=>item.name+' = '+item.f(x)).join('; ')}`).join('\n');
  }
  stopCode() { clearTimeout(this.codeTimer);this.worker?.terminate();this.worker=null; }
  async runCode(button) {
    const section=button.closest('[data-activity]'),activity=this.lesson.activities.find(a=>a.id===button.dataset.value),output=section.querySelector('[data-code-output]');
    this.stopCode(); output.textContent='Starting runtime…';
    try {
      const { makeWorker }=await import('../code-runtimes.js');
      if (!this.valid()) return;
      const worker=makeWorker(activity.language);this.worker=worker;
      let text=''; const append=value=>{text=(text+value+'\n').slice(-24000);output.textContent=text;};
      worker.onmessage=e=>{if(this.worker!==worker)return;if(e.data.type==='out'||e.data.type==='status')append(e.data.text);if(e.data.type==='done'){append('Execution finished. This is practice, not automatic mastery grading.');this.stopCode();}};
      worker.onerror=()=>{append('The runtime could not execute this example. Review the worked steps or retry when its dependencies are available.');this.stopCode();};
      this.codeTimer=setTimeout(()=>{append('Execution stopped after 30 seconds. Reduce the input or inspect a possible loop.');this.stopCode();},30000);
      worker.postMessage({code:section.querySelector('[data-code]').value});
    } catch {output.textContent='This runtime is unavailable. Use the worked example and explain each step in writing; no mastery has been awarded.';}
  }
  async describe() {
    await requireStudyAccess();
    const c=this.course(),l=this.lesson;
    return {view:'curriculum',version:this.versionId,course:c?{id:c.id,code:c.code,title:c.title,officialOutcomes:c.descriptionRecord?.learningOutcomes||[],provenance:c.provenance,discrepancies:c.discrepancies}:null,lesson:l?{id:l.id,title:l.title,origin:l.origin,objectiveIds:l.objectiveIds,sections:l.sections,examples:l.workedExamples,activities:l.activities.map(a=>({id:a.id,title:a.title,prompt:a.prompt}))}:null,currentExercise:this.exercise?.lessonId===l?.id?this.exercise:null,progress:this.state(),recentAnswers:(this.progress?.attempts||[]).filter(a=>!l||a.lessonId===l.id).slice(-10),guidance:'Use guided reasoning while an exercise is in progress. Provide a complete solution when explicitly requested. Supplementary explanations are not official curriculum text. Never invent curriculum citations or grade subjective answers as certain.'};
  }
  async assistantContext() {const d=await this.describe();return {toolId:'study',label:d.course?`Study · ${d.course.code}`:'Study · Software Engineering',summary:'Private Software Engineering learning context. '+d.guidance,text:JSON.stringify(d)};}
  destroy() {this.dead=true;this.generation++;this.events.abort();this.stopCode();this.clearPlots();this.exercise=null;this.catalog=null;this.lesson=null;this.review=null;this.progress=null;}
}
export const CurriculumUI = {
  lockStudy() {
    this.destroy();this.sessions=[];this.session=null;
    this.root.innerHTML='<section class="st-panel" role="status"><h2>Study is locked</h2><p>Access could not be verified. Reopen Study with an authorized account.</p></section>';
    if (studyBridge.active===this)studyBridge.active=null;
  },
  async showCurriculum() {
    await requireStudyAccess(); if(this.dead)return;
    this.abort?.abort(); this.objectives?.destroy(); this.curriculum?.destroy();this.view='curriculum';this.el.dataset.view='curriculum';this.el.querySelector('.st-modes').hidden=true;this.closeDrawer();
    this.topTitle.innerHTML='<h2 class="st-h">Software Engineering</h2>';
    this.viewEl.innerHTML='<div class="st-curriculum" tabindex="-1"></div>';
    this.curriculum=new CurriculumReader(this.viewEl.firstElementChild,this);
    try {await this.curriculum.start();}catch(error){this.curriculum.error(error);}
  },
};
