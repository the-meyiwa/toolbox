import test from 'node:test';
import assert from 'node:assert/strict';
import {setupDOMEnvironment} from '../helpers/dom-env.js';
setupDOMEnvironment();
const {assistantChatJobs,askAssistantInChat}=await import('../../js/lib/messaging/chat-assistant.js');
test('private Assistant jobs are shared across remounts but scoped to the account',()=>{
  const alice=assistantChatJobs('alice'),bob=assistantChatJobs('bob');const controller=new AbortController();alice.set('toolbox-assistant',controller);
  assert.equal(assistantChatJobs('alice').get('toolbox-assistant'),controller);assert.equal(bob.has('toolbox-assistant'),false);alice.clear();
});
test('a stale Messages caller cannot process attachments or open a model request for a new account',async()=>{
  localStorage.setItem('toolbox_supabase_session',JSON.stringify({id:'bob',token:'test-only',email:'bob@example.invalid'}));
  const before=globalThis.fetch;let requests=0;globalThis.fetch=()=>{requests++;throw Error('Must not send');};
  try{await assert.rejects(askAssistantInChat({askerId:'alice',names:new Map(),question:'Read my attachment',messages:[{id:'private-file',kind:'file',payload:{url:'https://example.invalid/private'}}]}),error=>error.name==='AbortError');assert.equal(requests,0);}
  finally{globalThis.fetch=before;localStorage.removeItem('toolbox_supabase_session');}
});
