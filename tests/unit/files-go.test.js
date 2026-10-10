/* Files > Go to Folder: typed paths, letter case, completion. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveGoPath, findPath, goCompletions, commonStart } from '../../js/lib/files-go.js';

const tree = {
  '/': [{ name: 'Home', path: '/Home', isDirectory: true }, { name: 'Documents', path: '/Documents', isDirectory: true }, { name: 'Online', path: '/Online', isDirectory: true }],
  '/Home': [{ name: 'Notes', path: '/Home/Notes', isDirectory: true }, { name: 'notes.txt', path: '/Home/notes.txt', isDirectory: false }, { name: '.hidden', path: '/Home/.hidden', isDirectory: false }],
  '/Home/Notes': [{ name: 'Draft.md', path: '/Home/Notes/Draft.md', isDirectory: false }],
  '/Documents': [{ name: 'Taxes 2026', path: '/Documents/Taxes 2026', isDirectory: true }, { name: 'Tax form.pdf', path: '/Documents/Tax form.pdf', isDirectory: false }],
  '/Documents/Taxes 2026': [],
  '/Online': [],
};
const listDir = (p) => tree[p] || [];

test('Paths resolve like a Mac: ~, absolute, relative, . and ..', () => {
  assert.equal(resolveGoPath('~'), '/Home');
  assert.equal(resolveGoPath('~/Notes/'), '/Home/Notes');
  assert.equal(resolveGoPath('/Documents//Taxes 2026/'), '/Documents/Taxes 2026');
  assert.equal(resolveGoPath('Notes', { cwd: '/Home' }), '/Home/Notes');
  assert.equal(resolveGoPath('../Documents', { cwd: '/Home' }), '/Documents');
  assert.equal(resolveGoPath('./x/../y', { cwd: '/Home' }), '/Home/y');
  assert.equal(resolveGoPath('"/Documents"'), '/Documents');
  assert.equal(resolveGoPath('   '), null);
});

test('Finding ignores letter case and only lets the last part be a file', () => {
  assert.equal(findPath('/home/notes', listDir)?.path, '/Home/Notes');
  assert.equal(findPath('/HOME/notes.txt', listDir)?.path, '/Home/notes.txt');
  assert.equal(findPath('/Home/Notes/Draft.md', listDir)?.isDirectory, false);
  assert.equal(findPath('/Home/notes.txt/more', listDir), null);
  assert.equal(findPath('/Nowhere', listDir), null);
});

test('Completions list what matches, folders first, hiding dot files', () => {
  assert.deepEqual(goCompletions('~/n', { listDir }).map((m) => m.text), ['~/Notes/', '~/notes.txt']);
  assert.deepEqual(goCompletions('/doc', { listDir }).map((m) => m.text), ['/Documents/']);
  assert.deepEqual(goCompletions('/Documents/tax', { listDir }).map((m) => m.text), ['/Documents/Taxes 2026/', '/Documents/Tax form.pdf']);
  assert.deepEqual(goCompletions('No', { cwd: '/Home', listDir }).map((m) => m.text), ['Notes/', 'notes.txt']);
  assert.deepEqual(goCompletions('/Missing/x', { listDir }), []);
  assert.equal(goCompletions('~/', { listDir }).some((m) => m.name.startsWith('.')), false);
});

test('Tab fills in what every match shares', () => {
  assert.equal(commonStart(goCompletions('/Documents/T', { listDir })), '/Documents/Tax');
  assert.equal(commonStart([]), '');
});

test('Windows separators and invalid paths are handled', () => {
  assert.equal(resolveGoPath('..\\..\\Documents', { cwd: '/Home/Work' }), '/Documents');
  assert.equal(resolveGoPath('/Home\0bad'), null);
});
