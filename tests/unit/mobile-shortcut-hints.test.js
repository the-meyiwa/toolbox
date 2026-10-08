import test from 'node:test';
import assert from 'node:assert/strict';
import { withoutShortcutHint } from '../../js/lib/mobile-shortcut-hints.js';
test('mobile hints preserve action labels and ordinary parentheses', () => {
  assert.equal(withoutShortcutHint('Source control (Ctrl+Shift+G)'), 'Source control');
  assert.equal(withoutShortcutHint('Run (Cmd+Enter)'), 'Run');
  assert.equal(withoutShortcutHint('Close (Esc)'), 'Close');
  assert.equal(withoutShortcutHint('Run (F5)'), 'Run');
  assert.equal(withoutShortcutHint('Help (optional)'), 'Help (optional)');
  assert.equal(withoutShortcutHint('Go to file Ctrl+P'), 'Go to file');
});
