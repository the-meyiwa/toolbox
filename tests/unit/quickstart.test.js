/* The quick start: every tool in the catalogue has a full guide, and the worked
   examples only point at tools that exist. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { TOOLS } from '../../js/registry/tools.js';
import { CHAPTERS, EXAMPLES, SHORTCUTS, toolGuide } from '../../js/lib/quickstart/content.js';

test('Every visible tool gets a complete guide', () => {
  const visible = TOOLS.filter((t) => !t.hidden);
  assert.ok(visible.length > 20);
  for (const t of visible) {
    const g = toolGuide(t);
    assert.equal(g.id, t.id);
    assert.ok(g.summary, `${t.id} has a summary`);
    assert.ok(g.steps.length >= 3, `${t.id} has steps`);
    assert.ok(g.demo?.input && g.demo?.output, `${t.id} has a demo`);
  }
});

test('Examples point at real tools and chapters are complete', () => {
  const ids = new Set([...TOOLS.map((t) => t.id), 'files']);   // Files is a page, not a tool
  for (const ex of EXAMPLES) assert.ok(ids.has(ex.tool), `${ex.id} uses ${ex.tool}`);
  assert.ok(CHAPTERS.length >= 6);
  for (const c of CHAPTERS) assert.ok(c.id && c.title, 'chapter has id and title');
  assert.ok(SHORTCUTS.length > 3);
});

test('KoreLearn has a chapter and an outside-service guide; Scribe, Ledger and Podium stay in', () => {
  const kore = TOOLS.find((t) => t.id === 'korelearn');
  const g = toolGuide(kore);
  assert.ok(g.steps.some((s) => /new tab/.test(s)));
  assert.ok(CHAPTERS.some((c) => c.tool === 'korelearn' && c.cta));
  for (const id of ['scribe', 'ledger', 'podium']) assert.ok(!TOOLS.find((t) => t.id === id).hidden, `${id} is listed`);
});
