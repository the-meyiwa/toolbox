import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDOMEnvironment } from '../helpers/dom-env.js';
setupDOMEnvironment();
const { contextualPrompts } = await import('../../js/lib/playground/ide-assistant.js');
test('empty workspace stays with Lets build; selections and errors take precedence over file prompts', () => {
  assert.deepEqual(contextualPrompts({}), ["Let's build"]);
  assert.ok(contextualPrompts({ activeFile: 'src/main.swift' }).every(p => p.includes('main.swift')));
  assert.ok(contextualPrompts({ activeFile: 'main.swift', problems: [{}] })[0].includes('errors'));
  assert.ok(contextualPrompts({ activeFile: 'main.swift', problems: [{}], selection: 'print(1)' })[0].includes('selection'));
});
