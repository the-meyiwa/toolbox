import test from 'node:test';
import assert from 'node:assert/strict';
import { validateImagePosition } from '../../js/lib/chess/image-position.js';
import { START_FEN } from '../../js/lib/chess/engine.js';
import { executeExtraTool } from '../../js/lib/assistant/extra-tools.js';

const reading = { orientation: 'white-bottom', turn_known: true, uncertain_squares: [], castling_known: true, en_passant_known: true };
const check = (fen = START_FEN, changes = {}) => validateImagePosition({ fen, image_position: { ...reading, ...changes } }, { hasImage: true });

test('Screenshot analysis stops before any engine call when transcription metadata is missing', async () => {
  const result = await executeExtraTool('chess_analyze', { fen: START_FEN }, { hasImage: true });
  assert.equal(result.needsClarification, true);
  assert.equal(result.evaluation, undefined);
});
test('Unknown turn, orientation and individual pieces are not guessed', () => {
  for (const changes of [{ turn_known: false }, { orientation: 'unknown' }, { uncertain_squares: ['f3: bishop or pawn'] }]) {
    assert.equal(check(START_FEN, changes).needsClarification, true);
  }
});
test('Historical rights must be evidenced or explicitly disabled', () => {
  assert.equal(check(START_FEN, { castling_known: false }).needsClarification, true);
  const result = check(START_FEN.replace('KQkq', '-'), { castling_known: false, en_passant_known: false });
  assert.equal(result.assumptions.length, 3);
  assert.equal(check('4k3/8/8/8/8/8/8/4K3 w K - 0 1').needsClarification, true);
  assert.equal(check('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1', { en_passant_known: false }).needsClarification, true);
});
test('Impossible image readings are rejected instead of silently normalised', () => {
  for (const fen of ['4k3/8/8/8/8/8/8/P3K3 w - - 0 1', '4k3/8/8/8/8/P7/PPPPPPPP/4K3 w - - 0 1', '8/8/8/8/8/8/8/4K3 w - - 0 1']) {
    assert.equal(check(fen).needsClarification, true);
  }
});
test('Flipped boards are accepted and text PGN/FEN workflows remain available', () => {
  assert.ok(check(START_FEN, { orientation: 'black-bottom' }).assumptions);
  assert.equal(validateImagePosition({ fen: START_FEN }), null);
  assert.equal(validateImagePosition({ pgn: '1. e4 e5' }, { hasImage: true }), null);
});
test('Confirmed screenshot checkmate returns the reconstructed board without invoking a worker', async () => {
  const result = await executeExtraTool('chess_analyze', {
    fen: '7k/6Q1/5K2/8/8/8/8/8 b - - 0 1', image_position: reading,
  }, { hasImage: true });
  assert.equal(result.gameOver, true);
  assert.equal(result.reason, 'checkmate');
  assert.equal(result.turn, 'black');
  assert.equal(result.renderer, 'chess-board');
});
