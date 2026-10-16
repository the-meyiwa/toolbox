// Shared by Assistant illustrations and Study lesson drawings.
export function sanitizeSvg(svg) {
  let s = String(svg || '').trim();
  const start = s.indexOf('<svg');
  const end = s.lastIndexOf('</svg>');
  if (start < 0 || end < 0) throw new Error('The drawing must be SVG markup starting with <svg and ending with </svg>.');
  s = s.slice(start, end + 6);
  s = s.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|xlink:href)\s*=\s*("|')\s*(javascript:|https?:|data:text)[^"']*\2/gi, '');
  if (!/viewBox=/i.test(s)) {
    const w = /\swidth="(\d+(?:\.\d+)?)/.exec(s)?.[1] || 400, h = /\sheight="(\d+(?:\.\d+)?)/.exec(s)?.[1] || 300;
    s = s.replace('<svg', `<svg viewBox="0 0 ${w} ${h}"`);
  }
  return s;
}
