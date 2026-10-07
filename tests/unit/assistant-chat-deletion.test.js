import test from 'node:test';
import assert from 'node:assert/strict';
import {setupDOMEnvironment} from '../helpers/dom-env.js';
setupDOMEnvironment();
const {ConversationStore} = await import('../../js/lib/assistant/conversations.js');

test('deleted conversation rejects late reply writes while other conversations remain writable', async () => {
  const store = await new ConversationStore().load();
  try {
    const deleted = store.create();
    const messages = [{id:'user-message',role:'user',content:'Pending reply',timestamp:Date.now()}];
    store.put(deleted,messages);
    store.remove(deleted.id);
    store.put(deleted,[...messages,{id:'late-reply',role:'assistant',content:'Late result',status:'stopped'}]);
    assert.ok(!store.conversations.some(c=>c.id===deleted.id));
    const saved = JSON.parse(localStorage.getItem(store.key));
    assert.ok(saved.deleted.includes(deleted.id));
    assert.ok(!saved.conversations.some(c=>c.id===deleted.id));
    const retained = store.create();
    store.put(retained,messages);
    assert.equal(store.conversations.find(c=>c.id===retained.id).messages[0].content,'Pending reply');
  } finally { clearTimeout(store.syncTimer); }
});
