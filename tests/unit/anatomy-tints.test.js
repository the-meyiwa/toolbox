import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tintFor, shadeFor } from '../../js/lib/anatomy-tints.js';

test('vessels take the colour of their blood', () => {
  const artery = tintFor({ name: 'left common carotid artery', system: 'cardiovascular' });
  const vein = tintFor({ name: 'inferior vena cava', system: 'cardiovascular' });
  assert.ok(artery && vein && artery !== vein);
  assert.equal(tintFor({ name: 'great cardiac vein', system: 'cardiovascular' }), vein);
});

test('connective tissue and cartilage differ from the system colour', () => {
  assert.ok(tintFor({ name: 'costal cartilage of left first rib', system: 'skeletal' }));
  assert.ok(tintFor({ name: 'bicipital aponeurosis', system: 'muscular' }));
  assert.equal(tintFor({ name: 'left biceps brachii', system: 'muscular' }), null);
  assert.equal(tintFor({ name: 'thing', system: 'unknown' }), null);
});

test('shade is stable and gentle', () => {
  const a = shadeFor({ id: 'FMA12519' });
  assert.equal(a, shadeFor({ id: 'FMA12519' }));
  for (const id of ['a', 'FMA1', 'FMA99999', '']) {
    const s = shadeFor({ id });
    assert.ok(s >= 0.92 && s <= 1.06, `${id}: ${s}`);
  }
});
