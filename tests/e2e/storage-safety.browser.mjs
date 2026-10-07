import WebSocket from 'ws';
import assert from 'node:assert/strict';
const port = process.env.MOBILE_CDP_PORT || 9237;
const base = process.env.MOBILE_BASE_URL || 'http://127.0.0.1:3001';
const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise(r => ws.once('open', r));
let id = 0; const pending = new Map();
ws.on('message', bytes => { const m = JSON.parse(bytes); if (m.id) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } });
const call = (method, params = {}) => new Promise((resolve, reject) => { const key = ++id; pending.set(key, { resolve, reject }); ws.send(JSON.stringify({ id: key, method, params })); });
const evaluate = async expression => { const r = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
try {
  await call('Page.enable'); await call('Page.navigate', { url: base }); await new Promise(r => setTimeout(r, 1500));
  const result = await evaluate(`(async () => {
    const { createDraftSession } = await import('/js/lib/video-editor/storage.js');
    const account = id => id ? localStorage.setItem('toolbox_supabase_session', JSON.stringify({ id, token: 'isolated-test' })) : localStorage.removeItem('toolbox_supabase_session');
    const name = value => value?.project?.name;
    const snapshot = name => ({ project: { name, clips: [] }, assets: [new Blob(['source'], { type: 'video/mp4' })] });
    const suffix = crypto.randomUUID();
    await new Promise((resolve, reject) => {
      const open = indexedDB.open('toolbox-video-editor');
      open.onupgradeneeded = () => open.result.createObjectStore('draft');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const connection = open.result, tx = connection.transaction('draft', 'readwrite');
        tx.objectStore('draft').put(snapshot('unclaimed legacy draft'), 'current');
        tx.oncomplete = () => { connection.close(); resolve(); };
        tx.onerror = () => { connection.close(); reject(tx.error); };
      };
    });
    account('account-a-' + suffix);
    const a = createDraftSession(), competing = createDraftSession();
    const legacyNotClaimed = (await Promise.all([a.draft('get'), competing.draft('get')])).every(value => value === undefined);
    const saves = await Promise.allSettled([a.draft('put', snapshot('winner-a')), competing.draft('put', snapshot('winner-b'))]);
    const atomic = saves.filter(r => r.status === 'fulfilled').length === 1 && saves.find(r => r.status === 'rejected').reason.code === 'DRAFT_CONFLICT';
    const active = saves[0].status === 'fulfilled' ? a : competing;
    await Promise.all([active.draft('put', snapshot('queued-1')), active.draft('put', snapshot('queued-2'))]);
    const queueSafe = name(await createDraftSession().draft('get')) === 'queued-2';
    const beforeFailure = name(await createDraftSession().draft('get'));
    let cloneFailure = false;
    try { await active.draft('put', { project: { name: 'invalid', callback() {} } }); } catch { cloneFailure = true; }
    const rollback = cloneFailure && name(await createDraftSession().draft('get')) === beforeFailure;
    account('account-b-' + suffix);
    let accountBlocked = false; try { await active.draft('put', snapshot('leak')); } catch (error) { accountBlocked = error.code === 'DRAFT_ACCOUNT_CHANGED'; }
    await active.preserveOnAccountChange(snapshot('unsaved-account-a'));
    const b = createDraftSession(); const bEmpty = await b.draft('get') === undefined;
    await b.draft('put', snapshot('account-b'));
    account(null); const anonymousEmpty = await createDraftSession().draft('get') === undefined;
    account('account-a-' + suffix); const recovered = name(await createDraftSession().draft('get')) === 'unsaved-account-a';
    account('account-b-' + suffix); const bIntact = name(await createDraftSession().draft('get')) === 'account-b';
    account(null);
    return { legacyNotClaimed, atomic, queueSafe, rollback, accountBlocked, bEmpty, anonymousEmpty, recovered, bIntact };
  })()`);
  for (const [check, passed] of Object.entries(result)) assert.equal(passed, true, check);
  console.log('Storage safety:', JSON.stringify(result));
} finally { ws.close(); await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`); }
