import test from 'node:test';import assert from 'node:assert/strict';
import {PATHS} from '../../js/lib/code-tutor/curriculum.js';
import {TEMPLATE_ORDER} from '../../js/lib/playground/templates.js';
import {LANGS} from '../../js/lib/playground/languages.js';
import {workspaceChecks} from '../../js/lib/code-tutor/workspace-runner.js';
test('Tutor covers every Playground template and executable language',()=>{
 for(const key of TEMPLATE_ORDER)assert.ok(PATHS.some(p=>p.template===key),key);
 for(const l of Object.values(LANGS).filter(l=>l.runner==='remote'||['php','sql','lua','ts'].includes(l.runner)))assert.ok(PATHS.some(p=>p.lang===l.id)||['jsx','tsx'].includes(l.id),l.id);
 for(const p of PATHS.filter(p=>p.workspace)){assert.ok(p.file&&p.lang,p.id);for(const s of p.steps){const source=s.tests.map(t=>t.test).filter(t=>t.src);assert.ok(workspaceChecks(source,s.solution,'').every(r=>r.pass),s.id+' solution');assert.ok(workspaceChecks(source,s.seed,'').some(r=>!r.pass),s.id+' seed');}}
});
test('Tutor source and output checks reject incorrect results and invalid execution',()=>{
 const path=PATHS.find(p=>p.template==='node-cli');const step=path.steps[0],tests=step.tests.map(t=>t.test);
 const pass=workspaceChecks(tests,step.solution,'55\n');assert.ok(pass.every(t=>t.pass));
 const fail=workspaceChecks(tests,step.seed,'0\n');assert.ok(fail.some(t=>!t.pass));
 assert.ok(workspaceChecks(tests,step.solution,'55\n',false).every(t=>!t.pass));
});
