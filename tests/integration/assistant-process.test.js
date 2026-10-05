import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDOMEnvironment } from '../helpers/dom-env.js';
setupDOMEnvironment();
// The lightweight DOM helper has no HTMLTemplateElement.content implementation.
const createElement=document.createElement.bind(document);
document.createElement=tag=>{const el=createElement(tag);if(tag==='template')el.content=el;return el;};
const { default: assistant } = await import('../../js/tools/assistant.js');
const { updateSettings } = await import('../../js/lib/settings.js');

test('replayed process details collapse together while final text stays outside', async t => {
  localStorage.setItem('toolbox_supabase_session',JSON.stringify({id:'process-test',token:'test-only'}));
  updateSettings({assistantOpenTo:'last'});
  const messages=[{id:'a',role:'assistant',status:'done',content:'Finished answer.',toolResults:[{status:'success',type:'text',message:'Lookup complete.'}],segments:[
    {k:'think',text:'Inspecting evidence.',ms:10},
    {k:'text',text:'Interim narration.',process:true},
    {k:'tools',runs:[{id:'tool1',name:'anatomy_lookup',args:{query:'femur'},status:'done',r:0,ms:15}]},
    {k:'text',text:'Finished answer.'},
  ]}];
  localStorage.setItem('toolbox_assistant_conversations_v1_process-test',JSON.stringify({activeId:'c',conversations:[{id:'c',title:'Test',messages,updatedAt:1,createdAt:1}]}));
  const host=document.createElement('div'); document.body.appendChild(host);
  t.after(()=>{assistant.destroy();host.remove();localStorage.removeItem('toolbox_supabase_session');});
  assistant.render(host,{tool:{id:'assistant',name:'Assistant'}});
  for(let i=0;i<30&&!host.querySelector('.ast-process');i++) await new Promise(r=>setTimeout(r,10));
  const details=host.querySelector('.ast-process'); assert.ok(details);
  assert.equal(details.tagName,'DETAILS'); assert.equal(details.hasAttribute('open'),false);
  assert.ok(details.querySelector('.ast-think'));
  assert.ok(details.querySelector('.ast-steps'));
  assert.match(details.textContent,/Interim narration/);
  assert.doesNotMatch(details.textContent,/Finished answer/);
  assert.match(host.querySelector('.ast-flow').textContent,/Finished answer/);
});
