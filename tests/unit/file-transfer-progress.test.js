import test from 'node:test';
import assert from 'node:assert/strict';
import { beginTransfer, pendingFiles, ringMarkup, responseBlob } from '../../js/lib/file-transfer.js';

test('pending file icons reserve names before bytes arrive, with actual progress and terminal states', () => {
  const file = { path: '/Home/progress-test.pdf', parentPath: '/Home', storage: 'offline', name: 'progress-test.pdf' };
  const transfer = beginTransfer({ path: file.path, file, pending: true, tone: 'download', label: 'Downloading' });
  assert.ok(pendingFiles('/Home', 'offline').includes(file));
  assert.equal(pendingFiles('/Online', 'online').length, 0);
  assert.match(ringMarkup(transfer.state), /data-indeterminate="true"/);
  transfer.update(25, 100);
  assert.match(ringMarkup(transfer.state), /aria-valuenow="25"/);
  assert.match(ringMarkup(transfer.state), /title="Downloading · 25% · 25 B of 100 B"/);
  assert.doesNotMatch(ringMarkup(transfer.state), />25%|>25 B/);
  assert.match(ringMarkup(transfer.state), /data-tone="download"/);
  transfer.processing('Saving');
  assert.match(ringMarkup(transfer.state), /data-indeterminate="true"/);
  transfer.complete();
  assert.equal(pendingFiles('/Home', 'offline').includes(file), false);
  assert.match(ringMarkup(transfer.state), /data-state="done"/);
});

test('streaming downloads report received bytes and preserve exact contents', async () => {
  const updates = [];
  const response = new Response(new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array([0, 1])); controller.enqueue(new Uint8Array([254, 255, 2])); controller.close(); } }), { headers: { 'Content-Length': '5', 'Content-Type': 'application/test' } });
  const blob = await responseBlob(response, (loaded, total) => updates.push([loaded, total]));
  assert.deepEqual(updates, [[2, 5], [5, 5]]);
  assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), new Uint8Array([0, 1, 254, 255, 2]));
  assert.equal(blob.type, 'application/test');
});

test('unknown download size stays indeterminate and failed downloads do not complete', async () => {
  const updates = [];
  await responseBlob(new Response('abc'), (loaded, total) => updates.push([loaded, total]));
  assert.deepEqual(updates, [[3, 0]]);
  await assert.rejects(responseBlob(new Response('', { status: 403 }), () => {}), /403/);
  const transfer = beginTransfer({ tone: 'upload' });
  transfer.fail();
  assert.match(ringMarkup(transfer.state), /Transfer failed/);
  assert.match(ringMarkup(transfer.state), /data-state="error"/);
});
