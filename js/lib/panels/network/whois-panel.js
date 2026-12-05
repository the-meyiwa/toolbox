/* ============================================================
   WHOIS & Domain Availability — checks domain registration status
   and displays registrar/dates/nameservers in a clean kv() layout.
   ============================================================ */

import { kv, badge, code } from '../../kit/render.js';
import { esc } from '../../kit/form.js';

function cleanDomain(raw) {
  return String(raw || '').trim().replace(/^https?:\/\//i, '').split(/[/?#]/)[0].replace(/:\d+$/, '');
}

const WHOIS_FIELDS = [
  ['domain_name', 'Domain'],
  ['registrar', 'Registrar'],
  ['registrar_url', 'Registrar URL'],
  ['creation_date', 'Created'],
  ['created_date', 'Created'],
  ['updated_date', 'Updated'],
  ['registry_expiry_date', 'Expires'],
  ['expiration_date', 'Expires'],
  ['registrar_iana_id', 'IANA ID'],
  ['dnssec', 'DNSSEC'],
];

export default {
  render(container, { artifact } = {}) {
    container.innerHTML = `
      <div class="tool-content">
        <div class="tool-section">
          <div style="display:flex; gap:12px;">
            <input type="text" id="w-input" class="tool-input" placeholder="example.com" style="flex:1;" aria-label="Domain name">
            <button type="button" id="w-btn" class="btn btn-primary">Lookup WHOIS</button>
          </div>
          <div id="w-res" style="margin-top:16px;"></div>
        </div>
      </div>
    `;

    const btn = container.querySelector('#w-btn');
    const input = container.querySelector('#w-input');
    const res = container.querySelector('#w-res');

    const lookup = async () => {
      const domain = cleanDomain(input.value);
      if (!domain) return;
      res.innerHTML = `<p class="kit-meta">Checking WHOIS &amp; registration for <strong>${esc(domain)}</strong>…</p>`;
      try {
        const req = await fetch(`https://networkcalc.com/api/dns/whois/${encodeURIComponent(domain)}`);
        const data = await req.json();
        const whois = data?.whois;
        const registered = data?.status === 'OK' && whois && Object.keys(whois).length > 0 && Boolean(whois.registrar || whois.domain_name);

        if (!registered) {
          res.innerHTML = kv([
            ['Availability', badge('No registration found', 'ok')],
            ['Domain', code(domain)],
            ['Note', `No active registration record returned for ${domain}. It may be available — verify with a registrar before relying on it.`],
          ]);
          return;
        }

        const rows = [
          ['Availability', badge('Registered', 'warn')],
        ];
        const seenLabels = new Set();
        for (const [key, label] of WHOIS_FIELDS) {
          if (seenLabels.has(label) || !whois[key]) continue;
          seenLabels.add(label);
          const val = Array.isArray(whois[key]) ? whois[key].join(', ') : String(whois[key]);
          rows.push([label, val]);
        }
        if (whois.name_servers || whois.nameservers) {
          const ns = whois.name_servers || whois.nameservers;
          rows.push(['Name servers', Array.isArray(ns) ? ns.join(', ') : String(ns)]);
        }
        if (whois.status) {
          const st = Array.isArray(whois.status) ? whois.status.join('\n') : String(whois.status);
          rows.push(['Status', st]);
        }
        res.innerHTML = kv(rows);
      } catch {
        res.innerHTML = '<p class="kit-error">WHOIS lookup could not be completed. Check the domain and connection and try again.</p>';
      }
    };

    btn.addEventListener('click', lookup);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') lookup(); });

    if (artifact?.text) {
      const d = cleanDomain(artifact.text.split('\n')[0]);
      if (d) {
        input.value = d;
        lookup();
      }
    }

    this._read = () => res.textContent || '';
  },
  getArtifact() { return this._read ? { kind: 'text', text: this._read() } : null; },
  destroy() { this._read = null; },
};
