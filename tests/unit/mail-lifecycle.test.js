import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDOMEnvironment } from '../helpers/dom-env.js';
setupDOMEnvironment();
const { default: mail } = await import('../../js/tools/mail.js');
const { mailApi } = await import('../../js/lib/mail-provider.js');

test('token refresh during Mail startup does not restart or erase the mailbox', async () => {
  localStorage.setItem('toolbox_supabase_session', JSON.stringify({ id: 'same-mail-owner', token: 'first' }));
  let boots = 0;
  const instance = Object.assign(Object.create(mail), {
    boot() { boots++; }, teardownApp() {}, saveDraft() {},
  });
  try {
    instance.render(document.createElement('section'));
    assert.equal(boots, 1);
    localStorage.setItem('toolbox_supabase_session', JSON.stringify({ id: 'same-mail-owner', token: 'renewed' }));
    window.dispatchEvent(new CustomEvent('toolbox:authchange'));
    assert.equal(boots, 1, 'refresh while status is pending stays in the existing boot');
    const state = instance.S = { user: {}, compose: { dirty: true } };
    window.dispatchEvent(new CustomEvent('toolbox:authchange'));
    assert.equal(instance.S, state);
    assert.equal(state.user.token, 'renewed');
    localStorage.setItem('toolbox_supabase_session', JSON.stringify({ id: 'other-mail-owner', token: 'other' }));
    window.dispatchEvent(new CustomEvent('toolbox:authchange'));
    assert.equal(boots, 2, 'a real account switch clears the old mailbox even with a dirty composer');
  } finally { instance.destroy(); localStorage.removeItem('toolbox_supabase_session'); }
});

test('overlapping Mail refreshes share one update and always release the spinner', async () => {
  let release, lists = 0, folders = 0;
  const instance = Object.assign(Object.create(mail), {
    S: {}, root: document.createElement('div'),
    loadFolders() { folders++; },
    loadList() { lists++; return new Promise(resolve => { release = resolve; }); },
  });
  const first = instance.refresh();
  const second = instance.refresh({ silent: true });
  assert.equal(lists, 1); assert.equal(folders, 1);
  release(); await Promise.all([first, second]);
  assert.equal(instance.refreshPromise, null);
});

test('Mail ignores a previous opening that finishes after a newer opening', async () => {
  localStorage.setItem('toolbox_supabase_session', JSON.stringify({ id: 'mail-lifecycle', token: 'fixture' }));
  const realStatus = mailApi.status;
  let finishOld, paints = 0;
  const instance = Object.assign(Object.create(mail), {
    container: document.createElement('section'), teardownApp() {},
    renderConnect() { paints++; this.container.textContent = 'Latest mailbox'; },
    renderFatal() { throw Error('A stale failure must not replace the new mailbox'); },
  });
  try {
    mailApi.status = () => new Promise(resolve => { finishOld = resolve; });
    const first = instance.boot();
    mailApi.status = async () => ({ accounts: [] });
    await instance.boot();
    finishOld({ accounts: [] }); await first;
    assert.equal(paints, 1);
    assert.equal(instance.container.textContent, 'Latest mailbox');
  } finally { mailApi.status = realStatus; localStorage.removeItem('toolbox_supabase_session'); }
});

test('Mail cannot paint an account response after the account changes', async () => {
  localStorage.setItem('toolbox_supabase_session', JSON.stringify({ id: 'old-mail-owner', token: 'fixture' }));
  const realStatus = mailApi.status;
  let finish;
  const instance = Object.assign(Object.create(mail), {
    container: document.createElement('section'), teardownApp() {},
    renderConnect() { throw Error('The former account must not paint'); },
  });
  try {
    mailApi.status = () => new Promise(resolve => { finish = resolve; });
    const job = instance.boot();
    localStorage.setItem('toolbox_supabase_session', JSON.stringify({ id: 'new-mail-owner', token: 'fixture' }));
    finish({ accounts: [] }); await job;
  } finally { mailApi.status = realStatus; localStorage.removeItem('toolbox_supabase_session'); }
});
