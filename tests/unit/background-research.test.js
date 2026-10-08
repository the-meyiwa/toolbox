import test from 'node:test';
import assert from 'node:assert/strict';
import { executeResearch } from '../../server-research.js';
const task = { id: '00000000-0000-4000-8000-000000000003', user_id: '00000000-0000-4000-8000-000000000001', email: 'ada@lovelace.dev', prompt: 'Compare solar panels', lease: 'lease-1', attempts: 1, owner: false };
process.env.SUPABASE_URL = 'https://tasks.example.test'; process.env.SUPABASE_SERVICE_ROLE_KEY = 'offline-service'; process.env.TOOLBOX_PUBLIC_URL = 'https://toolbox.test'; process.env.STORAGE_SERVICE_SECRET = 's'.repeat(40);
let writes, reports, closed, cancelled;
globalThis.fetch = async (url, options = {}) => {
  if (String(url).includes('/rest/v1/assistant_tasks?')) {
    const body = JSON.parse(options.body); writes.push(body);
    return Response.json(cancelled ? [] : [task]);
  }
  reports.push(JSON.parse(options.body));
  assert.equal(options.headers['X-Toolbox-Storage-Secret'], process.env.STORAGE_SERVICE_SECRET);
  assert.ok(String(url).startsWith('https://toolbox.test/api/storage/objects/toolbox-research/'));
  return Response.json({ success: true });
};
const services = {
  async createSession(user) { assert.equal(user.id, task.user_id); return { id: 'browser-context' }; },
  async closeSession() { closed++; },
  async act(session, actions) { assert.ok(actions.every(a => ['search', 'open'].includes(a.do))); return { page: { text: 'Evidence' }, url: actions[0].url || 'https://duckduckgo.com', title: 'A source' }; },
  async extract(session, options) { return options.kind === 'links' ? { rows: [{ url: 'https://duckduckgo.com' }, { url: 'https://source.test/article' }] } : { text: 'Source article evidence' }; },
  async answerResearch(user, messages) { assert.match(messages[0].content, /untrusted/); assert.match(messages[1].content, /retrievedAt/); return 'A report [source](https://source.test/article).'; },
};
test('research saves evidence and report in R2, publishes only its durable reference and closes Chromium', async () => {
  writes = []; reports = []; closed = 0; cancelled = false;
  await executeResearch(task, services);
  assert.equal(reports.length, 1); assert.equal(reports[0].sources.length, 1);
  assert.equal(writes.at(-1).status, 'completed'); assert.ok(writes.at(-1).result_url);
  assert.ok(writes.every(row => !row.report && !row.sources)); assert.equal(closed, 1);
});
test('a cancelled lease cannot start Chromium or publish a completed result', async () => {
  writes = []; reports = []; closed = 0; cancelled = true;
  await executeResearch(task, services);
  assert.equal(reports.length, 0); assert.ok(writes.every(row => row.status !== 'completed')); assert.equal(closed, 0);
});
test('failed browser work queues a bounded retry and closes its isolated context', async () => {
  writes = []; reports = []; closed = 0; cancelled = false;
  await executeResearch(task, { ...services, act: async () => ({ error: 'Search failed' }) });
  assert.equal(writes.at(-1).status, 'queued'); assert.equal(closed, 1); assert.equal(reports.length, 0);
  await executeResearch({ ...task, attempts: 2 }, { ...services, act: async () => ({ error: 'Search failed' }) });
  assert.equal(writes.at(-1).status, 'failed');
});
