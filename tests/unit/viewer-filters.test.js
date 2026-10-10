/* Colour filters: the saved pixels match the CSS filter shown on screen. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyPixels, cssFilter, filterOps, isIdentity, DEFAULT_STATE } from '../../js/lib/viewer-filters.js';

const px = (r, g, b, state) => [...applyPixels(new Uint8ClampedArray([r, g, b, 255]), state)].slice(0, 3);

test('The CSS shown and the pixels saved come from the same list', () => {
  const s = { ...DEFAULT_STATE, preset: 'sepia', contrast: 140 };
  assert.equal(cssFilter(s), 'sepia(0.85) contrast(1.4)');
  assert.deepEqual(filterOps(s), [['sepia', 0.85], ['contrast', 1.4]]);
  // Chromium renders sepia(0.85) contrast(1.4) of rgb(218, 39, 119) as rgb(159, 103, 88).
  assert.deepEqual(px(218, 39, 119, s), [159, 103, 88]);
});

test('Greyscale, invert and the identity', () => {
  const [r, g, b] = px(200, 100, 50, { ...DEFAULT_STATE, preset: 'grey' });
  assert.ok(r === g && g === b);
  assert.deepEqual(px(10, 20, 30, { ...DEFAULT_STATE, preset: 'invert' }), [245, 235, 225]);
  assert.ok(isIdentity(DEFAULT_STATE));
  assert.equal(cssFilter(DEFAULT_STATE), 'none');
  assert.deepEqual(px(1, 2, 3, DEFAULT_STATE), [1, 2, 3]);
});
