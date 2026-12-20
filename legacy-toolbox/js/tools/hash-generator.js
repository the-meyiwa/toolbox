/* ============================================================
   Hash & Security Digest Hub — text digests (SHA-1/256/384/512),
   local file checksum verification, and bcrypt hashing/verification.
   ============================================================ */

import { makeTabShell } from '../lib/kit/tab-shell.js';
import textHashPanel from '../lib/panels/security/text-hash-panel.js';
import fileHashPanel from '../lib/panels/security/file-hash-panel.js';
import bcryptPanel from '../lib/panels/security/bcrypt-panel.js';

export default makeTabShell({
  id: 'hash-generator',
  label: 'Hash & Security Digest',
  tabs: [
    { id: 'text', label: 'Text Hash', module: textHashPanel },
    { id: 'file', label: 'File Checksum', module: fileHashPanel },
    { id: 'bcrypt', label: 'Bcrypt', module: bcryptPanel },
  ],
  aliasModes: {
    file: { tab: 'file' },
    bcrypt: { tab: 'bcrypt', mode: 'hash' },
    'bcrypt-hash': { tab: 'bcrypt', mode: 'hash' },
    'bcrypt-verify': { tab: 'bcrypt', mode: 'verify' },
  },
  pickTab(a) {
    if (!a) return null;
    if (a.text && /^\$2[aby]\$/.test(a.text.trim())) return 'bcrypt';
    if (a.blob && a.kind !== 'text') return 'file';
    return 'text';
  },
});
