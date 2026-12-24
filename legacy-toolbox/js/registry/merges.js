/* Consolidations are restricted to a tool's primary category. Old URLs,
 * discovery terms and artifact capabilities remain usable. */
export const TOOL_MERGES = {
  'document-analyzer': { target: 'word-counter', options: { wpm: 225 } },
  'sort-lines': { target: 'list-tools', options: { mode: 'sort', trim: false, skipEmpty: false } },
  'remove-duplicates': { target: 'list-tools', options: { mode: 'unique', trim: false, skipEmpty: false, caseSensitive: true, comparisonTrim: true } },
  'json-formatter': { target: 'json-tools', options: { mode: 'format' } },
  'csv-to-json': { target: 'data-converter', options: { mode: 'csv' } },
  'net-reverse-dns': { target: 'net-dns-lookup', options: { type: 'PTR' } },
};
export function consolidateTools(tools) {
  for (const [id, { target }] of Object.entries(TOOL_MERGES)) {
    const from = tools.find(t => t.id === id), into = tools.find(t => t.id === target);
    if (!from || !into || from.category !== into.category) throw new Error(`Invalid same-category merge: ${id}`);
    for (const key of ['keywords', 'synonyms', 'intents', 'accepts', 'produces', 'related']) into[key] = [...new Set([...(into[key] || []), ...(from[key] || []), ...(key === 'synonyms' ? [from.name] : [])])];
    tools.splice(tools.indexOf(from), 1);
  }
  for (const t of tools) t.related = [...new Set((t.related || []).map(id => TOOL_MERGES[id]?.target || id))].filter(id => id !== t.id);
  const descriptions = {
    'list-tools': 'Sort, de-duplicate, count, clean, shuffle, group and reshape lists',
    'json-tools': 'Format, minify, validate and compare JSON, sort keys, generate types and flatten',
    'data-converter': 'Convert JSON, CSV, TSV, YAML and XML, with dedicated CSV-to-JSON import',
    'net-dns-lookup': 'Query DNS records and reverse IPv4 or IPv6 addresses with PTR lookup',
    'word-counter': 'Count text or files, estimate reading time and find the most used words',
  };
  for (const [id, description] of Object.entries(descriptions)) tools.find(t => t.id === id).description = description;
  const counter = tools.find(t => t.id === 'word-counter'); counter.produces = [...new Set([...(counter.produces || []), 'markdown'])];
  return tools;
}
