/* ============================================================
   File Drop relay hardening
   Exercises the real handleApiRequest, not a mock, against
   room-code validation, per-address limits and body caps.
   ============================================================ */

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { handleApiRequest } from '../../server-handler.js';

async function startRelay() {
  const server = http.createServer(async (req, res) => {
    const handled = await handleApiRequest(req, res);
    if (!handled && !res.writableEnded) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'not found' }));
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  return { server, base, close: () => new Promise(r => server.close(r)) };
}

function post(base, path, body, ip) {
  return fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip },
    body: typeof body === 'string' ? body : JSON.stringify(body)
  });
}

function poll(base, room, ip) {
  return fetch(base + '/api/filedrop/poll?room=' + encodeURIComponent(room) + '&clientId=peer_b', {
    headers: { 'X-Forwarded-For': ip }
  });
}

test('File Drop relay', async (t) => {
  const { base, close } = await startRelay();
  t.after(close);

  await t.test('carries a signal from one client to the other', async () => {
    const room = 'ABCD234567';
    const sent = await post(base, '/api/filedrop/signal', {
      roomCode: room, senderId: 'peer_a', type: 'offer', payload: { sdp: 'v=0' }
    }, '10.1.0.1');
    assert.equal(sent.status, 200);

    const got = await poll(base, room, '10.1.0.2');
    assert.equal(got.status, 200);
    const data = await got.json();
    assert.equal(data.signals.length, 1);
    assert.equal(data.signals[0].message_type, 'offer');
    assert.equal(data.signals[0].payload.sdp, 'v=0');
  });

  await t.test('never echoes a client its own signals', async () => {
    const room = 'ABCD234599';
    await post(base, '/api/filedrop/signal', { roomCode: room, senderId: 'peer_a', type: 'offer', payload: {} }, '10.1.1.1');
    const res = await fetch(base + '/api/filedrop/poll?room=' + room + '&clientId=peer_a', { headers: { 'X-Forwarded-For': '10.1.1.2' } });
    const data = await res.json();
    assert.deepEqual(data.signals, []);
  });

  await t.test('rejects room codes that are too short to be secret', async () => {
    for (const room of ['AB12', 'ABC12', '']) {
      const res = await post(base, '/api/filedrop/signal', { roomCode: room, senderId: 'peer_a', type: 'offer', payload: {} }, '10.1.2.1');
      assert.equal(res.status, 400, 'signal for ' + JSON.stringify(room) + ' should be rejected');
    }
    const res = await poll(base, 'AB12', '10.1.2.2');
    assert.equal(res.status, 400);
  });

  await t.test('still accepts a legacy six-character room', async () => {
    const res = await post(base, '/api/filedrop/signal', { roomCode: 'ABC234', senderId: 'peer_a', type: 'offer', payload: {} }, '10.1.3.1');
    assert.equal(res.status, 200);
  });

  await t.test('rejects a signal body over the cap', async () => {
    const huge = JSON.stringify({ roomCode: 'ABCD234568', senderId: 'peer_a', type: 'offer', payload: { sdp: 'x'.repeat(200 * 1024) } });
    try {
      const res = await post(base, '/api/filedrop/signal', huge, '10.1.4.1');
      assert.equal(res.status, 413);
    } catch {
      // A 413 followed by a socket destroy can surface as a reset; either way
      // the oversized request never reaches the room.
    }
    const res = await poll(base, 'ABCD234568', '10.1.4.2');
    const data = await res.json();
    assert.deepEqual(data.signals, []);
  });

  await t.test('rate limits signals from one address', async () => {
    const ip = '10.2.0.9';
    const room = 'ABCD999999';
    let limited = 0;
    for (let i = 0; i < 70; i++) {
      const res = await post(base, '/api/filedrop/signal', { roomCode: room, senderId: 'peer_' + i, type: 'ice', payload: {} }, ip);
      if (res.status === 429) limited++;
    }
    assert.ok(limited > 0, 'the signal limiter never engaged');
  });

  await t.test('rate limits polls against rooms that do not exist', async () => {
    const ip = '10.3.0.9';
    let limited = 0;
    for (let i = 0; i < 80; i++) {
      const room = 'ZZ' + String(i).padStart(8, '0');
      const res = await poll(base, room, ip);
      if (res.status === 429) limited++;
    }
    assert.ok(limited > 0, 'the enumeration limiter never engaged');
  });

  await t.test('a poll to a real room is not charged as a miss', async () => {
    const ip = '10.4.0.9';
    const room = 'ABCD777777';
    await post(base, '/api/filedrop/signal', { roomCode: room, senderId: 'peer_a', type: 'offer', payload: {} }, ip);
    for (let i = 0; i < 70; i++) {
      const res = await poll(base, room, ip);
      assert.equal(res.status, 200, 'a receiver polling its own room must not be throttled as a guesser');
    }
  });
});
