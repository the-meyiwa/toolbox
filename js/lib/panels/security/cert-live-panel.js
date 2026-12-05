/* ============================================================
   Live TLS/SSL Certificate Inspector — queries a domain's active
   certificate chain and renders structured details with kv().
   ============================================================ */

import { kv, badge, code } from '../../kit/render.js';
import { esc } from '../../kit/form.js';

function cleanHost(raw) {
  return String(raw || '').trim().replace(/^https?:\/\//i, '').split(/[/?#]/)[0].replace(/:\d+$/, '');
}

function fmtName(val) {
  if (!val) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'object') {
    return Object.entries(val)
      .filter(([, v]) => v != null && v !== '')
      .map(([k, v]) => `${k}=${Array.isArray(v) ? v.join(', ') : v}`)
      .join(', ');
  }
  return String(val);
}

export default {
  render(container, { artifact } = {}) {
    container.innerHTML = `
      <div class="tool-content">
        <div class="tool-section">
          <div style="display:flex; gap:12px;">
            <input type="text" id="s-input" class="tool-input" placeholder="example.com" style="flex:1;" aria-label="Domain or URL">
            <button type="button" id="s-btn" class="btn btn-primary">Inspect Certificate</button>
          </div>
          <div id="s-res" style="margin-top:16px;"></div>
        </div>
      </div>
    `;

    const btn = container.querySelector('#s-btn');
    const input = container.querySelector('#s-input');
    const res = container.querySelector('#s-res');

    const inspectDomain = async () => {
      const domain = cleanHost(input.value);
      if (!domain) return;
      res.innerHTML = `<p class="kit-meta">Inspecting certificate for <strong>${esc(domain)}</strong>…</p>`;
      try {
        const req = await fetch(`https://networkcalc.com/api/security/certificate/${encodeURIComponent(domain)}`);
        const data = await req.json();
        const cert = data?.certificate;
        if (!cert || typeof cert !== 'object') {
          res.innerHTML = `<p class="kit-error">No live certificate details were returned for ${esc(domain)}.</p>`;
          return;
        }
        const validTo = cert.valid_to || cert.validTo || cert.notAfter || '';
        const expDate = validTo ? new Date(validTo) : null;
        const daysLeft = expDate && !Number.isNaN(expDate.getTime())
          ? Math.round((expDate.getTime() - Date.now()) / 86400000)
          : null;
        const statusBadge = daysLeft == null
          ? badge('Retrieved', 'ok')
          : daysLeft < 0
            ? badge(`Expired ${-daysLeft} days ago`, 'bad')
            : daysLeft <= 21
              ? badge(`Expiring in ${daysLeft} days`, 'warn')
              : badge(`Valid · ${daysLeft} days left`, 'ok');

        const raw = cert.raw || cert;
        const altNames = raw.subjectaltname || cert.alt_names || cert.sans || cert.san;
        const rows = [
          ['Status', statusBadge],
          ['Host', esc(domain)],
          ['Subject', fmtName(cert.subject || raw.subject)],
          ['Issuer', fmtName(cert.issuer || raw.issuer)],
          ['Issued / Valid from', cert.valid_from || raw.valid_from || ''],
          ['Expires / Valid to', validTo],
          ['SAN / Alt names', Array.isArray(altNames) ? altNames.join(', ') : (altNames || '')],
          ['Serial number', cert.serial_number || raw.serialNumber || cert.serial ? code(String(cert.serial_number || raw.serialNumber || cert.serial)) : ''],
          ['Fingerprint (SHA-256)', cert.fingerprint256 || raw.fingerprint256 ? code(String(cert.fingerprint256 || raw.fingerprint256)) : ''],
          ['Fingerprint (SHA-1)', cert.fingerprint || raw.fingerprint ? code(String(cert.fingerprint || raw.fingerprint)) : ''],
          ['Algorithm', cert.signature_algorithm || raw.sigalg || ''],
        ].filter(([, v]) => v !== '' && v != null);

        res.innerHTML = kv(rows);
      } catch {
        res.innerHTML = '<p class="kit-error">Could not retrieve the live certificate. Check the hostname and connection and try again.</p>';
      }
    };

    btn.addEventListener('click', inspectDomain);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') inspectDomain(); });

    if (artifact?.text) {
      const host = cleanHost(artifact.text.split('\n')[0]);
      if (host && !host.startsWith('-----BEGIN')) {
        input.value = host;
        inspectDomain();
      }
    }

    this._read = () => res.textContent || '';
  },
  getArtifact() { return this._read ? { kind: 'text', text: this._read() } : null; },
  destroy() { this._read = null; },
};
