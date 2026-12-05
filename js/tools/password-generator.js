/* ============================================================
   Password & UUID Generator — strong cryptographic passwords
   plus UUID v4 generation.
   ============================================================ */

import { makeTabShell } from '../lib/kit/tab-shell.js';
import passwordPanel from '../lib/panels/security/password-panel.js';
import uuidPanel from '../lib/panels/security/uuid-panel.js';

export default makeTabShell({
  id: 'password-generator',
  label: 'Password & UUID',
  tabs: [
    { id: 'password', label: 'Passwords', module: passwordPanel },
    { id: 'uuid', label: 'UUIDs', module: uuidPanel },
  ],
  aliasModes: {
    generate: { tab: 'uuid', mode: 'v4' },
    uuid: { tab: 'uuid', mode: 'v4' },
  },
});
