/* ============================================================
   Certificate Inspector — decode PEM/Base64 X.509 certificates
   and inspect live TLS certificates for any host.
   ============================================================ */

import { makeTabShell } from '../lib/kit/tab-shell.js';
import decodePanel from '../lib/panels/security/cert-pem-panel.js';
import livePanel from '../lib/panels/security/cert-live-panel.js';

export default makeTabShell({
  id: 'cert-decoder',
  label: 'Certificate Inspector',
  tabs: [
    { id: 'decode', label: 'Decode PEM', module: decodePanel },
    { id: 'live', label: 'Live SSL Lookup', module: livePanel },
  ],
  aliasModes: {
    pem: { tab: 'decode' },
    ssl: { tab: 'live' },
    live: { tab: 'live' },
  },
  pickTab(a) {
    if (!a?.text) return null;
    if (/-----BEGIN\s+(?:CERTIFICATE|X509|NEW CERTIFICATE REQUEST|CERTIFICATE REQUEST)/i.test(a.text)) return 'decode';
    if (/^(https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}(?:[/:?#].*)?$/i.test(a.text.trim())) return 'live';
    return null;
  },
});
