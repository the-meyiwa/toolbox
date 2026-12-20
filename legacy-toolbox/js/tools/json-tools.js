/* ============================================================
   Data & Format Hub — JSON, JSONPath, Format Conversion
   (JSON/CSV/TSV/YAML/XML), CSV Operations, XML/XPath, and SQL.
   ============================================================ */

import { makeTabShell } from '../lib/kit/tab-shell.js';
import jsonPanel from '../lib/panels/data/json-panel.js';
import convertPanel from '../lib/panels/data/convert-panel.js';
import csvPanel from '../lib/panels/data/csv-panel.js';
import xmlPanel from '../lib/panels/data/xml-panel.js';
import sqlPanel from '../lib/panels/data/sql-panel.js';

const JSON_MODES = new Set(['format', 'minify', 'validate', 'compare', 'sort', 'types', 'flatten', 'string', 'jsonpath']);
const CONVERT_MODES = new Set(['convert', 'csv']);
const CSV_MODES = new Set(['sort', 'filter', 'dedupe', 'columns', 'transpose', 'check', 'stats', 'delimiter']);
const XML_MODES = new Set(['format', 'minify', 'validate', 'xpath', 'json']);

export default makeTabShell({
  id: 'json-tools',
  label: 'Data & Formats',
  tabs: [
    { id: 'json', label: 'JSON', module: jsonPanel },
    { id: 'convert', label: 'Convert', module: convertPanel },
    { id: 'csv', label: 'CSV', module: csvPanel },
    { id: 'xml', label: 'XML', module: xmlPanel, modePrefix: 'xml-' },
    { id: 'sql', label: 'SQL', module: sqlPanel },
  ],
  aliasModes: {
    jsonpath: { tab: 'json', mode: 'jsonpath' },
    'csv-to-json': { tab: 'convert', mode: 'csv' },
    xml: { tab: 'xml', mode: 'format' },
    sql: { tab: 'sql' },
  },
  pickTab(a) {
    if (!a) return null;
    if (a.kind === 'csv') return 'csv';
    if (a.kind === 'yaml') return 'convert';
    if (a.kind === 'sql') return 'sql';
    if (a.kind === 'json') return 'json';
    if (a.kind === 'text' && /^\s*</.test(a.text || '')) return 'xml';
    return null;
  },
  describe() {
    const j = jsonPanel.describe();
    const conv = convertPanel.describe();
    const csv = csvPanel.describe();
    const xml = xmlPanel.describe();
    const sql = sqlPanel.describe();
    return {
      kind: 'text',
      execution: 'local',
      input: 'JSON / CSV / YAML / XML / SQL',
      modes: [
        ...j.modes,
        ...conv.modes.map((m) => ({ ...m, label: `Convert: ${m.label}` })),
        ...csv.modes.map((m) => ({ ...m, label: `CSV: ${m.label}` })),
        ...xml.modes.map((m) => ({ ...m, id: `xml-${m.id}`, label: `XML: ${m.label}` })),
        ...(sql.modes || []).map((m) => ({ ...m, id: 'sql', label: 'SQL: Format' })),
      ],
    };
  },
  runHeadless(input, options = {}) {
    const opts = { ...(options || {}) };
    const tab = opts.tab;
    const mode = opts.mode;
    delete opts.tab;

    if (tab) {
      if (tab === 'json') {
        if (opts.mode === 'json') delete opts.mode;
        return jsonPanel.runHeadless(input, opts);
      }
      if (tab === 'convert') return convertPanel.runHeadless(input, opts);
      if (tab === 'csv') return csvPanel.runHeadless(input, opts);
      if (tab === 'xml') {
        if (opts.mode?.startsWith('xml-')) opts.mode = opts.mode.slice(4);
        if (opts.mode === 'xml') delete opts.mode;
        return xmlPanel.runHeadless(input, opts);
      }
      if (tab === 'sql') {
        if (mode && mode !== 'sql' && mode !== 'run') throw new Error('Choose a supported mode.');
        delete opts.mode;
        return sqlPanel.runHeadless(input, opts);
      }
      throw new Error('Choose a supported mode.');
    }

    if (mode?.startsWith('xml-') || (!mode && opts.xpath !== undefined) || mode === 'xml') {
      const inner = mode?.startsWith('xml-') ? mode.slice(4) : (opts.xpath !== undefined ? 'xpath' : 'format');
      if (!XML_MODES.has(inner)) throw new Error('Choose a supported mode.');
      return xmlPanel.runHeadless(input, { ...opts, mode: inner });
    }

    if (mode === 'sql' || (!mode && (opts.dialect !== undefined || opts.keywordCase !== undefined))) {
      delete opts.mode;
      return sqlPanel.runHeadless(input, opts);
    }

    if (CONVERT_MODES.has(mode) || (!mode && (opts.to !== undefined || opts.from !== undefined))) {
      return convertPanel.runHeadless(input, { ...opts, mode: mode || 'convert' });
    }

    if (
      (CSV_MODES.has(mode) && mode !== 'sort') ||
      (mode === 'sort' && (opts.col !== undefined || opts.delimiter !== undefined || opts.header !== undefined))
    ) {
      return csvPanel.runHeadless(input, opts);
    }

    if (!mode || mode === 'json' || JSON_MODES.has(mode)) {
      if (mode === 'json') delete opts.mode;
      return jsonPanel.runHeadless(input, opts);
    }

    throw new Error('Choose a supported mode.');
  },
});
