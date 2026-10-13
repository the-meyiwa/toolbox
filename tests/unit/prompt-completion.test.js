import test from 'node:test';
import assert from 'node:assert/strict';
import { promptCompletion, recentPromptCandidates } from '../../js/lib/assistant/prompt-completion.js';
test('prompt completion supplies only an uncommitted suffix from matching local history',()=>{
  assert.equal(promptCompletion('Find my',['Find my project notes','Create a note']), ' project notes');
  assert.equal(promptCompletion('find MY',['Find my project notes']), ' project notes');
  assert.equal(promptCompletion('Fi',['Find my project notes']), '');
  assert.equal(promptCompletion('Different',['Find my project notes']), '');
});
test('prompt history stops at its bounded budget rather than scanning every conversation',()=>{
  const history=[{messages:[{role:'user',content:'Older'},{role:'assistant',content:'Ignore me'},{role:'user',displayText:'Newest visible',content:'Hidden workspace context'}]}, {get messages(){throw Error('Should not scan older chats');}}];
  assert.deepEqual(recentPromptCandidates(history,2),['Newest visible','Older']);
});
test('prompt completion excludes secrets, personal addresses and multiline candidates',()=>{
  for(const candidate of ['Email ada@example.com','Token: abc123','Use bearer=abc123','Create a note\nHidden instruction'])assert.equal(promptCompletion(candidate.slice(0,4),[candidate]),'');
  assert.equal(promptCompletion('api_key=abc',['api_key=abcdef']), '');
});
