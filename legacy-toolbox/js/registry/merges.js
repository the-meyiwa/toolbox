/* Consolidations map legacy or absorbed tool IDs to their canonical
 * workspace tool with equivalent preset options, keeping old URLs,
 * discovery terms, and artifact capabilities working. */
export const TOOL_MERGES = {
  // Original consolidations
  'document-analyzer': { target: 'word-counter', options: { wpm: 225 } },
  'sort-lines': { target: 'list-tools', options: { mode: 'sort', trim: false, skipEmpty: false } },
  'remove-duplicates': { target: 'list-tools', options: { mode: 'unique', trim: false, skipEmpty: false, caseSensitive: true, comparisonTrim: true } },
  'json-formatter': { target: 'json-tools', options: { mode: 'format' } },
  'csv-to-json': { target: 'json-tools', options: { tab: 'convert', mode: 'csv' } },
  'net-reverse-dns': { target: 'net-dns-lookup', options: { mode: 'dns', type: 'PTR' } },

  // Text & Writing
  'hidden-characters': { target: 'text-cleaner', options: { mode: 'hidden' } },
  'case-converter': { target: 'text-transformer', options: { mode: 'case' } },
  'slug-generator': { target: 'text-transformer', options: { mode: 'slug' } },
  'text-extractor': { target: 'find-replace', options: { mode: 'extract' } },
  'markdown-preview': { target: 'scribe', options: { mode: 'markdown' } },

  // Developer, Security & Networking
  'html-entity-codec': { target: 'string-escaper', options: { mode: 'escape', target: 'html' } },
  'url-codec': { target: 'string-escaper', options: { mode: 'escape', target: 'url' } },
  'base64-codec': { target: 'string-escaper', options: { mode: 'base64-encode' } },
  'gzip-codec': { target: 'string-escaper', options: { mode: 'gzip-compress' } },
  'jsonpath-tester': { target: 'json-tools', options: { tab: 'json', mode: 'jsonpath' } },
  'data-converter': { target: 'json-tools', options: { tab: 'convert', mode: 'convert' } },
  'csv-tools': { target: 'json-tools', options: { tab: 'csv' } },
  'xml-tools': { target: 'json-tools', options: { tab: 'xml' } },
  'sql-formatter': { target: 'json-tools', options: { tab: 'sql' } },
  'file-hash': { target: 'hash-generator', options: { mode: 'file' }, crossCategory: true },
  'bcrypt-tool': { target: 'hash-generator', options: { mode: 'bcrypt' }, crossCategory: true },
  'uuid-generator': { target: 'password-generator', options: { mode: 'uuid' }, crossCategory: true },
  'net-ssl-viewer': { target: 'cert-decoder', options: { mode: 'live' }, crossCategory: true },
  'net-whois': { target: 'net-dns-lookup', options: { mode: 'whois' } },
  'net-domain-availability': { target: 'net-dns-lookup', options: { mode: 'whois' } },
  'ip-lookup': { target: 'net-dns-lookup', options: { mode: 'ip' } },
  'net-subnet': { target: 'net-dns-lookup', options: { mode: 'subnet' } },

  // Numbers, Engineering & Business
  'business-days': { target: 'date-calculator', options: { mode: 'workdays' } },
  'timestamp-converter': { target: 'date-calculator', options: { mode: 'timestamp' }, crossCategory: true },
  'number-base-converter': { target: 'calculator', options: { mode: 'programmer' }, crossCategory: true },
  'resistor-code': { target: 'ohms-law', options: { mode: 'resistor' } },
  'voltage-drop': { target: 'ohms-law', options: { mode: 'voltage-drop' } },
  'vat-calculator': { target: 'margin-markup', options: { mode: 'vat' } },
  'break-even': { target: 'margin-markup', options: { mode: 'break-even' } },
  'compound-interest': { target: 'amortization-schedule', options: { mode: 'compound' } },
  'npv-irr': { target: 'amortization-schedule', options: { mode: 'npv' } },
  'depreciation-calculator': { target: 'amortization-schedule', options: { mode: 'depreciation' } },
  'cap-table': { target: 'runway-calculator', options: { mode: 'cap-table' } },
  'unit-economics': { target: 'runway-calculator', options: { mode: 'unit-economics' } },
  'salary-converter': { target: 'payroll-cost', options: { mode: 'salary' } },
  'pto-accrual': { target: 'payroll-cost', options: { mode: 'pto' } },
  timesheet: { target: 'invoice-generator', options: { mode: 'timesheet' } },
  'financial-analyzer': { target: 'ledger', options: { template: 'transactions' }, crossCategory: true },
  'email-signature': { target: 'mail', options: { view: 'signature' } },

  // Design, Chemistry, Music, Media & Law
  'color-palette-generator': { target: 'color-converter', options: { mode: 'palette' } },
  'contrast-checker': { target: 'color-converter', options: { mode: 'contrast' } },
  'color-blindness-simulator': { target: 'color-converter', options: { mode: 'blindness' } },
  'stoichiometry-calculator': { target: 'chemical-equation-balancer', options: { mode: 'stoichiometry' } },
  'beat-maker': { target: 'composition-studio', options: { mode: 'beat' } },
  instruments: { target: 'composition-studio', options: { mode: 'instruments' } },
  'chord-finder': { target: 'music-theory-library', options: { tab: 'chords' } },
  'ear-training': { target: 'music-theory-library', options: { tab: 'ear-training' } },
  'tempo-delay': { target: 'metronome', options: { mode: 'delay' } },
  'video-merger': { target: 'video-editor', options: { mode: 'merge' } },
  'add-audio-to-video': { target: 'video-editor', options: { mode: 'add-audio' } },
  'audio-merger': { target: 'audio-analysis', options: { mode: 'merge' }, crossCategory: true },
  'audio-tag-editor': { target: 'audio-analysis', options: { mode: 'tags' } },
  'case-digest': { target: 'legal-workbench', options: { mode: 'digest' } },
  'case-comparator': { target: 'legal-workbench', options: { mode: 'compare' } },
  'legal-document-analyzer': { target: 'legal-workbench', options: { mode: 'contract' } },
  'legal-research': { target: 'legal-workbench', options: { mode: 'research' } },
  'legal-pdf': { target: 'legal-workbench', options: { mode: 'bundle' } },
};

export function consolidateTools(tools) {
  for (const [id, { target, crossCategory }] of Object.entries(TOOL_MERGES)) {
    const from = tools.find((t) => t.id === id);
    const into = tools.find((t) => t.id === target);
    if (!from) continue;
    if (!into || (!crossCategory && from.category !== into.category)) {
      throw new Error(`Invalid same-category merge: ${id}`);
    }
    for (const key of ['keywords', 'synonyms', 'intents', 'accepts', 'produces', 'related']) {
      into[key] = [...new Set([...(into[key] || []), ...(from[key] || []), ...(key === 'synonyms' ? [from.name] : [])])];
    }
    tools.splice(tools.indexOf(from), 1);
  }
  for (const t of tools) {
    t.related = [...new Set((t.related || []).map((id) => TOOL_MERGES[id]?.target || id))].filter((id) => id !== t.id);
  }
  const descriptions = {
    'list-tools': 'Sort, de-duplicate, count, clean, shuffle, group and reshape lists',
    'word-counter': 'Count text or files, estimate reading time and find the most used words',
  };
  for (const [id, description] of Object.entries(descriptions)) {
    const target = tools.find((t) => t.id === id);
    if (target) target.description = description;
  }
  const counter = tools.find((t) => t.id === 'word-counter');
  if (counter) counter.produces = [...new Set([...(counter.produces || []), 'markdown'])];
  return tools;
}
