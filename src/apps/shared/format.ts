import type { IconName } from '@design/icons';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatTimestamp(ms: number): string {
  try {
    return new Date(ms).toLocaleString([], {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return String(ms);
  }
}

export function formatDurationMs(ms: number): string {
  const secs = Math.max(0, Math.floor(ms / 1000));
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  const remS = secs % 60;
  if (mins < 60) return `${mins}m ${remS}s`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m`;
}

export function iconForVfsNode(name: string, kind: 'file' | 'directory'): IconName {
  if (kind === 'directory') return 'folder';
  const dot = name.lastIndexOf('.');
  const ext = dot >= 0 ? name.slice(dot).toLowerCase() : '';
  if (
    ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.json', '.css', '.html', '.svg', '.yaml', '.yml'].includes(
      ext,
    )
  ) {
    return 'code';
  }
  if (['.md', '.markdown', '.txt', '.log', '.csv'].includes(ext)) {
    return 'text';
  }
  if (ext === '.tbapp') return 'apps';
  return 'file';
}

export function downloadTextFile(filename: string, content: string, mime = 'application/json'): void {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') return;
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function detectLanguage(pathOrName: string): string {
  const dot = pathOrName.lastIndexOf('.');
  const ext = dot >= 0 ? pathOrName.slice(dot).toLowerCase() : '';
  switch (ext) {
    case '.ts':
    case '.tsx':
      return 'TypeScript';
    case '.js':
    case '.jsx':
    case '.mjs':
      return 'JavaScript';
    case '.json':
      return 'JSON';
    case '.css':
      return 'CSS';
    case '.html':
      return 'HTML';
    case '.svg':
      return 'SVG';
    case '.md':
    case '.markdown':
      return 'Markdown';
    case '.yaml':
    case '.yml':
      return 'YAML';
    case '.txt':
      return 'Plain Text';
    default:
      return 'Text';
  }
}
