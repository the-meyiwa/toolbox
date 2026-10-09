/* ============================================================
   Assistant ↔ Music: the right tools load for music requests,
   and the library stays closed until the person allows it.
   ============================================================ */

import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDOMEnvironment } from '../helpers/dom-env.js';

setupDOMEnvironment();
const { MUSIC_DECLARATIONS, executeMusicTool } = await import('../../js/lib/assistant/music-tools.js');
const { selectGroups, TOOL_GROUPS } = await import('../../js/lib/assistant/tool-groups.js');
const { isPackTool } = await import('../../js/lib/assistant/tool-packs.js');
const { setToolSetting, resetToolSettings } = await import('../../js/lib/tool-settings.js');
const { resolveId } = await import('../../js/registry/index.js');

const groupsFor = (text) => selectGroups({ history: [{ role: 'user', content: text }] });

test('Music requests load the listening tools', () => {
  for (const text of ['Play Danse Macabre by Saint-Saens', 'play some music', 'pause', 'next song please', 'what\'s playing?', 'play my gym playlist on Spotify', 'put on the album Abbey Road']) {
    assert.ok(groupsFor(text).has('listening'), text);
  }
  assert.ok(!groupsFor('convert 5 km to miles').has('listening'));
  assert.deepEqual(TOOL_GROUPS.listening.tools, MUSIC_DECLARATIONS.map(d => d.name));
  for (const d of MUSIC_DECLARATIONS) assert.ok(isPackTool(d.name), d.name);
  // The theory library keeps its name; no player tool shares a name with another group's tool.
  assert.ok(TOOL_GROUPS.music.tools.includes('music_library'));
  for (const [id, g] of Object.entries(TOOL_GROUPS)) if (id !== 'listening') for (const t of TOOL_GROUPS.listening.tools) assert.ok(!g.tools.includes(t), `${t} also in ${id}`);
});

test('The library is private until allowed, and the card offers to allow it', async () => {
  resetToolSettings('music');
  const closed = await executeMusicTool('music_my_library', { kind: 'playlists' });
  assert.equal(closed.success, false);
  assert.equal(closed.code, 'library_consent');
  assert.equal(closed.renderer, 'music-consent');

  setToolSetting('music', 'assistantPlay', false);
  const off = await executeMusicTool('music_play', { query: 'Danse Macabre' });
  assert.equal(off.code, 'disabled');
  resetToolSettings('music');
});

test('Old Spotify Player links open Music', () => {
  assert.equal(resolveId('spotify').id ?? resolveId('spotify'), 'music');
});
