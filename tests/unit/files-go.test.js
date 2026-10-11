import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveGoPath } from '../../js/lib/files-go.js';
test('Go resolves root, Home, relative paths and parent segments', () => {
  assert.equal(resolveGoPath('/Documents/report.pdf'), '/Documents/report.pdf');
  assert.equal(resolveGoPath('~/Work/../Notes'), '/Home/Notes');
  assert.equal(resolveGoPath('../sibling.txt', '/Home/Work'), '/Home/sibling.txt');
  assert.equal(resolveGoPath('..\\..\\Documents', '/Home/Work'), '/Documents');
  assert.equal(resolveGoPath('../../../../'), '/');
  assert.throws(() => resolveGoPath(''), /Enter/);
});
