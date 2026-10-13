const kinds = new Set(['declare','assign','input','output','if','while','for','comment']);
const fields = ['name','dataType','expr','cond','from','to','step','text'];
export function flowchartNodes(value) {
  let count = 0;
  const walk = (nodes, depth) => {
    if (!Array.isArray(nodes) || depth > 12) throw new Error('Unsupported flowchart structure.');
    return nodes.map(node => {
      if (++count > 200 || !node || !kinds.has(node.kind)) throw new Error('Unsupported flowchart node.');
      const clean = { kind: node.kind, id: `n${count}` };
      for (const field of fields) {
        if (node[field] != null && (typeof node[field] !== 'string' || node[field].length > 1000)) throw new Error('Invalid flowchart label.');
        clean[field] = node[field] || '';
      }
      if (clean.dataType && !['Integer','Real','String','Boolean'].includes(clean.dataType)) throw new Error('Invalid variable type.');
      clean.dataType ||= 'Integer';
      const required = {declare:['name'],assign:['name','expr'],input:['name'],output:['expr'],if:['cond'],while:['cond'],for:['name','from','to','step'],comment:['text']}[node.kind];
      if(required.some(field=>!clean[field].trim()))throw new Error('The flowchart has an unreadable or missing label.');
      if (node.kind === 'if') { clean.then = walk(node.then || [], depth + 1); clean.else = walk(node.else || [], depth + 1); }
      if (['while','for'].includes(node.kind)) clean.body = walk(node.body || [], depth + 1);
      return clean;
    });
  };
  const result = walk(value, 0);
  if (!count) throw new Error('The flowchart is empty.');
  return result;
}
export function imageContextResult(value) {
  if (value?.kind !== 'flowchart' || !Number.isFinite(value.confidence) || value.confidence < .8) return { kind: 'other' };
  return { kind: 'flowchart', confidence: Math.min(1, value.confidence), nodes: flowchartNodes(value.nodes) };
}
