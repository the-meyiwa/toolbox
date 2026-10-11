import test from 'node:test';
import assert from 'node:assert/strict';
import { codeStrings, codeStringHtml } from '../../js/lib/code-strings.js';
import { artworkPalette, paletteText } from '../../js/lib/music/artwork-colors.js';
import { smartHtml } from '../../js/lib/messaging/smart-text.js';
test('opaque codes retain exact case and punctuation across inline and message rendering', () => {
  const text = 'Codes: anosijfoai-fjpjepi and JAkdkJdpajOnd.';
  assert.deepEqual(codeStrings(text).map(m => m.text), ['anosijfoai-fjpjepi','JAkdkJdpajOnd']);
  assert.match(codeStringHtml(text), /<code[^>]*>JAkdkJdpajOnd<\/code>\./);
  assert.match(smartHtml(text), /tb-code-string/);
  assert.equal(codeStrings('October 26, 2007 ordinary writing user-interface background-position https://example.com/JAkdkJdpajOnd').length,0);
  assert.ok(!codeStringHtml('<script>alert(1)</script>').includes('<script>'));
});
test('artwork palette uses image pixels and selects contrast or a glass fallback', () => {
  assert.deepEqual(artworkPalette(new Uint8Array([200,20,60,255,200,20,60,255,20,80,180,255])), [[200,20,60],[20,80,180]]);
  assert.equal(paletteText([[255,255,255]]).color,'#111');
  assert.equal(paletteText([[0,0,0]]).color,'#fff');
  assert.equal(paletteText([[0,0,0],[255,255,255]]).glass,true);
});
