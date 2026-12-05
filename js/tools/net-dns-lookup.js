/* ============================================================
   Network & DNS Diagnostics — DNS lookup (including PTR reverse DNS),
   WHOIS & domain availability, IP geolocation lookup, and subnet calculator.
   ============================================================ */

import { makeTabShell } from '../lib/kit/tab-shell.js';
import dnsPanel from '../lib/panels/network/dns-panel.js';
import whoisPanel from '../lib/panels/network/whois-panel.js';
import ipPanel from '../lib/panels/network/ip-panel.js';
import subnetPanel from '../lib/panels/network/subnet-panel.js';

export default makeTabShell({
  id: 'net-dns-lookup',
  label: 'DNS & Network',
  tabs: [
    { id: 'dns', label: 'DNS', module: dnsPanel },
    { id: 'whois', label: 'WHOIS & Domain', module: whoisPanel },
    { id: 'ip', label: 'IP Lookup', module: ipPanel },
    { id: 'subnet', label: 'Subnet', module: subnetPanel },
  ],
  aliasModes: {
    ptr: { tab: 'dns' },
    reverse: { tab: 'dns' },
    whois: { tab: 'whois' },
    availability: { tab: 'whois' },
    ip: { tab: 'ip' },
    subnet: { tab: 'subnet' },
  },
  pickTab(a) {
    const t = a?.text?.trim();
    if (!t) return null;
    if (/^\d{1,3}(\.\d{1,3}){3}\/\d{1,2}$/.test(t) || /^[0-9a-f:]+\/\d{1,3}$/i.test(t)) return 'subnet';
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(t)) return 'ip';
    return null;
  },
});
