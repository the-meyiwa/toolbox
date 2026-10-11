/** Toolbox paths: / is the root, ~ is Home, and relative paths start here. */
export function resolveGoPath(value, current = '/Home') {
  let path = String(value || '').trim().replace(/\\/g, '/');
  if (!path || /\0/.test(path)) throw new Error('Enter a file or folder path.');
  if (path === '~' || path.startsWith('~/')) path = `/Home${path.slice(1)}`;
  if (!path.startsWith('/')) path = `${current}/${path}`;
  const parts = [];
  for (const part of path.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') parts.pop(); else parts.push(part);
  }
  return `/${parts.join('/')}`;
}
