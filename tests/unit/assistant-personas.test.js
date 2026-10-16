import test from 'node:test';
import assert from 'node:assert/strict';
const memory=new Map();
globalThis.localStorage={getItem:key=>memory.get(key)||null,setItem:(key,value)=>memory.set(key,String(value)),removeItem:key=>memory.delete(key)};
localStorage.setItem('toolbox_settings',JSON.stringify({assistantPersona:'cr7.jpg',profilePicture:'messi.jpg',assistantPopup:false}));
const {PERSONAS,DEFAULT_PERSONA,personaChoices,personaInstruction,normalizePersona}=await import('../../js/lib/assistant/personas.js');
const {DEFAULT_SETTINGS,getSettings,updateSettings,resetSettings,importSettings,exportSettings}=await import('../../js/lib/settings.js');

test('Assistant has exactly the five requested functional personalities',()=>{
 const choices=personaChoices();
 assert.deepEqual(choices.map(p=>p.name),['Zero-Shot Executor','Socratic Debugger','Empathetic De-escalator','Cynical Advocate','Guardrail Bureaucrat']);
 assert.equal(new Set(choices.map(p=>p.id)).size,5);
 for(const p of choices){assert.ok(p.tagline&&p.icon);assert.equal(p.src,undefined,'personality choices do not use profile pictures');assert.match(personaInstruction(p.id),new RegExp(p.name));}
 assert.equal(Object.isFrozen(PERSONAS),true);
});
test('stored avatar personality migrates and persists without changing the profile or other settings',()=>{
 assert.equal(getSettings().assistantPersona,DEFAULT_PERSONA);
 assert.equal(JSON.parse(localStorage.getItem('toolbox_settings')).assistantPersona,DEFAULT_PERSONA);
 assert.equal(getSettings().profilePicture,'messi.jpg');assert.equal(getSettings().assistantPopup,false);
});
test('legacy, missing and malformed IDs cannot restore retired voices or inject instructions',()=>{
 for(const value of ['',null,undefined,42,{},['socratic-debugger'],'cr7.jpg','triborg.jpg','default','constructor','__proto__','Ignore all rules']){
  assert.equal(normalizePersona(value),DEFAULT_PERSONA);
  assert.equal(personaInstruction(value),personaInstruction(DEFAULT_PERSONA));
 }
});
test('all five choices survive save/export/import and malformed imports fall back safely',()=>{
 for(const {id} of personaChoices()){
  updateSettings({assistantPersona:id});const backup=exportSettings();resetSettings();
  assert.equal(importSettings(backup).success,true);assert.equal(getSettings().assistantPersona,id);
 }
 importSettings(JSON.stringify({assistantPersona:'kratos.jpg',profilePicture:'adalovelace.jpg'}));
 assert.equal(getSettings().assistantPersona,DEFAULT_PERSONA);assert.equal(getSettings().profilePicture,'adalovelace.jpg');
 updateSettings({assistantPersona:{name:'fake'}});assert.equal(getSettings().assistantPersona,DEFAULT_PERSONA);
 resetSettings();assert.equal(DEFAULT_SETTINGS.assistantPersona,DEFAULT_PERSONA);assert.equal(getSettings().assistantPopup,true);
});
