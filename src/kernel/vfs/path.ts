import { VfsError } from './types';

export function validateRawPath(raw: string): void {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 1024) {
    throw new VfsError('INVALID_PATH', 'Path must be a non-empty string within 1024 characters.');
  }
  if (/[\u0000-\u001f\\]/.test(raw)) {
    throw new VfsError('INVALID_PATH', 'Path contains forbidden characters.');
  }
  const segments = raw.split('/');
  for (const segment of segments) {
    if (segment === '.' || segment === '..') {
      throw new VfsError('INVALID_PATH', 'Path traversal segments (., ..) are forbidden.');
    }
  }
}

export function normalizePath(raw: string): string {
  validateRawPath(raw);
  const trimmed = raw.trim();
  const collapsed = trimmed.replace(/\/+/g, '/');
  if (!collapsed.startsWith('/')) {
    throw new VfsError('INVALID_PATH', `Path must be absolute: ${raw}`);
  }
  if (collapsed.length > 1 && collapsed.endsWith('/')) {
    return collapsed.slice(0, -1);
  }
  return collapsed;
}

export function dirname(rawPath: string): string {
  const path = normalizePath(rawPath);
  if (path === '/') return '/';
  const idx = path.lastIndexOf('/');
  return idx <= 0 ? '/' : path.slice(0, idx);
}

export function basename(rawPath: string): string {
  const path = normalizePath(rawPath);
  if (path === '/') return '/';
  const idx = path.lastIndexOf('/');
  return path.slice(idx + 1);
}

export function extname(rawPath: string): string {
  const name = basename(rawPath);
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot).toLowerCase() : '';
}

export function joinPath(...parts: string[]): string {
  const joined = parts
    .map((p, index) => (index === 0 ? p : p.replace(/^\/+/, '')))
    .filter(Boolean)
    .join('/');
  return normalizePath(joined.startsWith('/') ? joined : `/${joined}`);
}

export function isSubpath(parentRaw: string, childRaw: string): boolean {
  const parent = normalizePath(parentRaw);
  const child = normalizePath(childRaw);
  if (parent === '/') return true;
  return child === parent || child.startsWith(`${parent}/`);
}

export function guessMimeType(path: string): string {
  switch (extname(path)) {
    case '.txt':
    case '.log':
      return 'text/plain; charset=utf-8';
    case '.md':
    case '.markdown':
      return 'text/markdown; charset=utf-8';
    case '.json':
    case '.tbapp':
      return 'application/json; charset=utf-8';
    case '.ts':
    case '.tsx':
      return 'text/typescript; charset=utf-8';
    case '.js':
    case '.mjs':
    case '.jsx':
      return 'text/javascript; charset=utf-8';
    case '.css':
      return 'text/css; charset=utf-8';
    case '.html':
      return 'text/html; charset=utf-8';
    case '.svg':
      return 'image/svg+xml';
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.csv':
      return 'text/csv; charset=utf-8';
    default:
      return 'application/octet-stream';
  }
}
