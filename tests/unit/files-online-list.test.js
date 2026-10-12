import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDOMEnvironment } from '../helpers/dom-env.js';
setupDOMEnvironment();
const { fs } = await import('../../js/lib/filesystem.js');
const session = id => localStorage.setItem('toolbox_supabase_session', JSON.stringify({ id, token: 'token', email: 'fixture@example.invalid' }));
test('online listing hydrates existing files, updates metadata, and reconciles deletions without an upload', async () => {
  session('online-list-owner');
  const original = globalThis.fetch; let calls = 0;
  let records = [{ id:'existing', name:'Existing.txt', payload:{content:'Original'}, created_at:'2026-10-01', updated_at:'2026-10-01' }];
  globalThis.fetch = async (url, options) => { assert.equal(options.method, undefined); assert.match(String(url), /saved_artifacts\?user_id=eq.online-list-owner/); calls++; return Response.json(records); };
  try {
    await fs.list('/Online', { storage:'online' });
    assert.equal(fs.listSync('/Online', { storage:'online' }).find(file => file.id === 'existing').name, 'Existing.txt');
    records = [{ ...records[0], name:'Renamed.txt', payload:{content:'Changed'}, updated_at:'2026-10-02' }];
    await fs.list('/Online', { storage:'online' });
    assert.equal(fs.listSync('/Online', { storage:'online' }).some(file => file.name === 'Existing.txt'), false);
    const renamed=fs.listSync('/Online',{storage:'online'}).find(file=>file.id==='existing');
    assert.equal(await fs.readFile(renamed.path), 'Changed');
    records = []; await fs.list('/Online', { storage:'online' });
    assert.equal(fs.listSync('/Online', { storage:'online' }).length, 0); assert.equal(calls, 3);
  } finally { globalThis.fetch = original; localStorage.removeItem('toolbox_supabase_session'); }
});
test('cached online files cannot appear for another account or after sign-out', async () => {
  const original = globalThis.fetch;
  session('alice'); globalThis.fetch = async () => Response.json([{ id:'alice-file', name:'Private.txt', payload:{content:'private'}, created_at:'2026-10-01', updated_at:'2026-10-01' }]);
  try {
    await fs.list('/Online', { storage:'online' });
    session('bob'); assert.equal(fs.listSync('/Online', { storage:'online' }).length, 0);
    assert.equal((await fs.listAllMeta()).some(file => file.id === 'alice-file'), false);
    localStorage.removeItem('toolbox_supabase_session'); assert.equal(fs.listSync('/Online', { storage:'online' }).length, 0);
    assert.equal((await fs.listAllMeta()).some(file => file.id === 'alice-file'), false);
  } finally { globalThis.fetch = original; }
});
