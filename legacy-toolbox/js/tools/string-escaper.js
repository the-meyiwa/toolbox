/* ============================================================
   String Escaper & Codec — escape/unescape (JSON, JS, HTML, XML,
   URL, SQL, CSV, regex, Unicode, shell), Base64 UTF-8, and Gzip/Deflate.
   ============================================================ */

import { makeTextTool } from '../lib/kit/text-tool.js';
import { ESCAPES } from '../lib/transforms/text-ops.js';
import { compressBytes, decompressBytes, bytesToBase64, base64ToBytes, bytesToHex, hexToBytes, sniffCompression } from '../lib/transforms/dev-ops.js';

const TARGETS = Object.entries(ESCAPES).map(([k, e]) => [k, e.label]);
const FORMATS = [['gzip', 'Gzip'], ['deflate', 'Zlib (deflate)'], ['deflate-raw', 'Raw deflate']];

const toBase64 = (text) => {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
};

const fromBase64 = (b64) => {
  let normalised = b64.trim().replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  while (normalised.length % 4) normalised += '=';
  const binary = atob(normalised);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
};

const TARGET_FIELD = [{ key: 'target', label: 'Format', type: 'select', options: TARGETS, value: 'json' }];

export default makeTextTool({
  id: 'string-escaper',
  produces: ['text', 'code'],
  sample: 'She said "it\'s <done>" & left.\nPath: C:\\temp\\new — 50% off ✓',
  modes: [
    {
      id: 'escape',
      label: 'Escape',
      fields: TARGET_FIELD,
      run: (i, v) => ESCAPES[v.target].encode(i),
    },
    {
      id: 'unescape',
      label: 'Unescape',
      fields: TARGET_FIELD,
      run: (i, v) => {
        try { return ESCAPES[v.target].decode(i); }
        catch (e) { throw new Error(`Not valid ${ESCAPES[v.target].label}: ${e.message}`); }
      },
    },
    {
      id: 'base64-encode',
      label: 'Base64 Encode',
      run: (i) => {
        const out = toBase64(i);
        return { text: out, stats: [['characters', out.length]] };
      },
    },
    {
      id: 'base64-decode',
      label: 'Base64 Decode',
      run: (i) => {
        try {
          const out = fromBase64(i);
          return { text: out, stats: [['characters', out.length]] };
        } catch {
          throw new Error('That is not valid Base64 text');
        }
      },
    },
    {
      id: 'gzip-compress',
      label: 'Gzip Compress',
      fields: [
        { key: 'format', label: 'Format', type: 'select', options: FORMATS, value: 'gzip' },
        { key: 'encoding', label: 'Output as', type: 'seg', options: [['base64', 'Base64'], ['hex', 'Hex']], value: 'base64' },
      ],
      async run(input, v) {
        const raw = new TextEncoder().encode(input);
        const out = await compressBytes(raw, v.format);
        return {
          text: v.encoding === 'hex' ? bytesToHex(out) : bytesToBase64(out),
          stats: [['bytes in', raw.length], ['bytes out', out.length], ['ratio', `${(raw.length / out.length).toFixed(2)}×`]],
        };
      },
    },
    {
      id: 'gzip-decompress',
      label: 'Gzip Decompress',
      fields: [
        { key: 'format', label: 'Format', type: 'select', options: [['auto', 'Detect'], ...FORMATS], value: 'auto' },
        { key: 'encoding', label: 'Input is', type: 'seg', options: [['auto', 'Detect'], ['base64', 'Base64'], ['hex', 'Hex']], value: 'auto' },
      ],
      async run(input, v) {
        const t = input.trim();
        const enc = v.encoding === 'auto'
          ? (/^(0x)?[0-9a-f\s:]+$/i.test(t) && t.replace(/[\s:]/g, '').length % 2 === 0 ? 'hex' : 'base64')
          : v.encoding;
        let bytes;
        try { bytes = enc === 'hex' ? hexToBytes(t) : base64ToBytes(t); }
        catch { throw new Error(`That is not valid ${enc === 'hex' ? 'hex' : 'Base64'}`); }
        const format = v.format === 'auto' ? sniffCompression(bytes) : v.format;
        let out;
        try { out = await decompressBytes(bytes, format); }
        catch { throw new Error(`This is not ${FORMATS.find(([k]) => k === format)[1]} data`); }
        let text;
        try { text = new TextDecoder('utf-8', { fatal: true }).decode(out); }
        catch { text = `(binary, shown as hex)\n${bytesToHex(out)}`; }
        return { text, stats: [['format', format], ['bytes in', bytes.length], ['bytes out', out.length]] };
      },
    },
  ],
});
