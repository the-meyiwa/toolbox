import JSZip from 'jszip';
import { basename, dirname, joinPath } from '@kernel/vfs/path';
import type { VfsStat } from '@kernel/vfs/types';
import type { RemoteLinuxEntry } from '@kernel/execution/execution-service';
import { detectFileCategory } from '../../design-system/FileTypeIcon';
import { renderMarkdown } from '../../../legacy-toolbox/js/lib/assistant/markdown.js';
import type {
  FileTypeFilter,
  FilesPreferences,
  FilesViewMode,
  PreviewData,
  SortDir,
  SortKey,
} from './types';

export const STARRED_STORAGE_KEY = 'toolbox.v2.files_starred';
export const RECENT_STORAGE_KEY = 'toolbox.v2.files_recent';
export const PREFS_STORAGE_KEY = 'toolbox.v2.files_prefs';

export const DEFAULT_FILES_PREFS: FilesPreferences = {
  viewMode: 'list',
  sidebarCollapsed: false,
  sidebarWidth: 216,
  showHidden: false,
};

export const isLinuxPath = (p: string): boolean => p.startsWith('linux:/');
export const isOnlineCloudPath = (p: string): boolean =>
  p === '/Online' || p.startsWith('/Online/');
export const toLinuxRel = (p: string): string => p.replace(/^linux:\/?/, '');

export function joinTargetPath(dir: string, name: string): string {
  if (isLinuxPath(dir)) {
    return toLinuxRel(dir) ? `${dir}/${name}` : `linux:/${name}`;
  }
  return joinPath(dir, name);
}

export function parentDirFor(p: string): string {
  if (isLinuxPath(p)) {
    const rel = toLinuxRel(p);
    if (!rel) return 'linux:/';
    const idx = rel.lastIndexOf('/');
    return idx > 0 ? `linux:/${rel.slice(0, idx)}` : 'linux:/';
  }
  if (p === '/Online') return '/Online';
  return dirname(p);
}

export function extOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(i + 1).toLowerCase() : '';
}

export function isImageName(name: string): boolean {
  return /\.(png|jpe?g|webp|gif|svg|bmp|avif|ico)$/i.test(name);
}

export const TEXT_PREVIEW_EXT_RE =
  /\.(md|markdown|txt|json|ts|tsx|js|mjs|cjs|jsx|css|scss|less|html|htm|yaml|yml|csv|tsv|log|py|sh|bash|zsh|sql|toml|xml|rs|go|java|c|cpp|h|hpp|rb|php|swift|kt|dart|ini|cfg|conf|env|graphql|vue|svelte|rtf|loom)$/i;

const KIND_LABELS: Record<string, string> = {
  folder: 'Folder',
  pdf: 'PDF Document',
  spreadsheet: 'Spreadsheet',
  document: 'Document',
  presentation: 'Presentation',
  image: 'Image',
  json: 'JSON',
  code: 'Source Code',
  audio: 'Audio',
  video: 'Video',
  archive: 'Archive',
  markdown: 'Markdown',
  text: 'Plain Text',
  generic: 'File',
};

export function kindLabelOf(item: VfsStat): string {
  if (item.kind === 'directory') return 'Folder';
  const cat = detectFileCategory(item.name, item.mimeType || 'file');
  const ext = extOf(item.name);
  if (cat === 'code' && ext) return `${ext.toUpperCase()} Source`;
  if (cat === 'image' && ext) return `${ext.toUpperCase()} Image`;
  if (cat === 'archive' && ext) return `${ext.toUpperCase()} Archive`;
  return KIND_LABELS[cat] || 'File';
}

export function matchesTypeFilter(item: VfsStat, filter: FileTypeFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'folders') return item.kind === 'directory';
  if (item.kind === 'directory') return false;
  const cat = detectFileCategory(item.name, item.mimeType || 'file');
  if (filter === 'images') return cat === 'image';
  if (filter === 'media') return cat === 'audio' || cat === 'video';
  if (filter === 'code') return cat === 'code' || cat === 'json';
  if (filter === 'archives') return cat === 'archive';
  if (filter === 'documents') {
    return (
      cat === 'pdf' ||
      cat === 'document' ||
      cat === 'spreadsheet' ||
      cat === 'presentation' ||
      cat === 'markdown' ||
      cat === 'text'
    );
  }
  return true;
}

export function folderDisplayName(path: string): string {
  if (path === '/home') return 'Home';
  if (path === '/') return 'Root';
  if (path === '/Online') return 'Online';
  if (path === 'linux:/') return 'Linux';
  if (path === '/home/.Trash') return 'Trash';
  return basename(path) || 'Home';
}

export function formatRelativeDate(ts: number, includeTime = false): string {
  if (!ts) return '—';
  const d = new Date(ts);
  const now = new Date();
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (ts >= startOfToday) return `Today, ${time}`;
  if (ts >= startOfToday - 86_400_000) return `Yesterday, ${time}`;
  const date = d.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
  return includeTime ? `${date}, ${time}` : date;
}

export function sortEntries(
  list: VfsStat[],
  sortKey: SortKey,
  sortDir: SortDir,
): VfsStat[] {
  const mul = sortDir === 'desc' ? -1 : 1;
  return [...list].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
    if (sortKey === 'size') return (a.size - b.size) * mul || a.name.localeCompare(b.name);
    if (sortKey === 'modified') {
      return (a.updatedAt - b.updatedAt) * mul || a.name.localeCompare(b.name);
    }
    if (sortKey === 'type') {
      return kindLabelOf(a).localeCompare(kindLabelOf(b)) * mul || a.name.localeCompare(b.name);
    }
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) * mul;
  });
}

export function mapRemoteEntryToStat(item: RemoteLinuxEntry): VfsStat {
  return {
    path: `linux:/${item.path}`,
    name: item.name,
    parent: parentDirFor(`linux:/${item.path}`),
    kind: item.kind,
    mimeType: item.kind === 'directory' ? 'inode/directory' : 'text/plain',
    size: item.size,
    createdAt: item.updatedAt,
    updatedAt: item.updatedAt,
    revision: 1,
  };
}

export function parseCsvPreview(raw: string, maxRows = 80): string[][] {
  const rows: string[][] = [];
  for (const line of raw.replace(/\r\n/g, '\n').split('\n')) {
    if (!line.trim()) continue;
    const cells: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]!;
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        cells.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    cells.push(cur.trim());
    rows.push(cells);
    if (rows.length >= maxRows) break;
  }
  return rows;
}

export async function buildPreviewFromBytes(
  target: VfsStat,
  bytes: Uint8Array,
): Promise<PreviewData> {
  const ext = extOf(target.name);
  const mime = (target.mimeType || '').toLowerCase();

  if (isImageName(target.name) || mime.startsWith('image/')) {
    const resolvedMime =
      mime && mime.startsWith('image/')
        ? mime
        : ext === 'svg'
          ? 'image/svg+xml'
          : ext === 'png'
            ? 'image/png'
            : ext === 'webp'
              ? 'image/webp'
              : ext === 'gif'
                ? 'image/gif'
                : 'image/jpeg';
    const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
      type: resolvedMime,
    });
    return { kind: 'image', mediaUrl: URL.createObjectURL(blob) };
  }

  if (ext === 'pdf' || mime === 'application/pdf') {
    const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
      type: 'application/pdf',
    });
    return { kind: 'pdf', mediaUrl: URL.createObjectURL(blob) };
  }

  if (mime.startsWith('video/') || /\.(mp4|webm|mov|m4v|ogv)$/i.test(target.name)) {
    const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
      type: mime.startsWith('video/') ? mime : 'video/mp4',
    });
    return { kind: 'video', mediaUrl: URL.createObjectURL(blob) };
  }

  if (mime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac|aac)$/i.test(target.name)) {
    const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
      type: mime.startsWith('audio/') ? mime : 'audio/mpeg',
    });
    return { kind: 'audio', mediaUrl: URL.createObjectURL(blob) };
  }

  if (ext === 'zip' && bytes.byteLength <= 32 * 1024 * 1024) {
    try {
      const zip = await JSZip.loadAsync(bytes);
      const archiveEntries = Object.values(zip.files)
        .slice(0, 120)
        .map((entry) => ({
          name: entry.name,
          size:
            (entry as unknown as { _data?: { uncompressedSize?: number } })._data
              ?.uncompressedSize ?? 0,
          isDir: Boolean(entry.dir),
        }));
      return { kind: 'archive', archiveEntries };
    } catch {
      return { kind: 'unsupported' };
    }
  }

  if (/\.(docx|xlsx|pptx)$/i.test(target.name) && bytes.byteLength <= 20 * 1024 * 1024) {
    try {
      const zip = await JSZip.loadAsync(bytes);
      if (ext === 'docx') {
        const xml = (await zip.file('word/document.xml')?.async('string')) || '';
        const text = xml
          .replace(/<w:tab\/>/g, '\t')
          .replace(/<w:br[^>]*\/>/g, '\n')
          .replace(/<\/w:p>/g, '\n')
          .replace(/<\/w:tc>/g, ' | ')
          .replace(/<\/w:tr>/g, '\n')
          .replace(/<[^>]+>/g, '')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&apos;/g, "'")
          .replace(/\n{3,}/g, '\n\n')
          .trim();
        if (text) return { kind: 'text', text: text.slice(0, 40_000) };
      } else if (ext === 'xlsx') {
        const sharedXml = (await zip.file('xl/sharedStrings.xml')?.async('string')) || '';
        const strings = Array.from(sharedXml.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)).map((m) =>
          (m[1] || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'),
        );
        const sheetXml = (await zip.file('xl/worksheets/sheet1.xml')?.async('string')) || '';
        const rows: string[][] = [];
        for (const rowMatch of sheetXml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
          const rowCells: string[] = [];
          for (const cellMatch of rowMatch[1]!.matchAll(/<c([^>]*)>([\s\S]*?)<\/c>/g)) {
            const attrs = cellMatch[1] || '';
            const body = cellMatch[2] || '';
            const val = body.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? '';
            const inline = body.match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1] ?? '';
            if (inline) rowCells.push(inline);
            else if (/t="s"/.test(attrs)) rowCells.push(strings[Number(val)] ?? val);
            else rowCells.push(val);
          }
          if (rowCells.some((c) => c.trim())) rows.push(rowCells);
          if (rows.length >= 80) break;
        }
        if (rows.length > 0) {
          return {
            kind: 'csv',
            csvRows: rows,
            text: rows.map((r) => r.join(', ')).join('\n'),
          };
        }
      }
    } catch {
      return { kind: 'unsupported' };
    }
  }

  if (
    TEXT_PREVIEW_EXT_RE.test(target.name) ||
    mime.startsWith('text/') ||
    mime.includes('json') ||
    mime.includes('javascript') ||
    mime.includes('xml')
  ) {
    const raw = new TextDecoder('utf-8', { fatal: false }).decode(bytes.slice(0, 128_000));
    if (ext === 'csv' || ext === 'tsv') {
      return { kind: 'csv', csvRows: parseCsvPreview(raw), text: raw };
    }
    if (ext === 'md' || ext === 'markdown') {
      let htmlMarkup = '';
      if (raw.trim()) {
        try {
          const rendered = renderMarkdown(raw) as unknown;
          htmlMarkup =
            typeof rendered === 'string'
              ? rendered
              : rendered && typeof rendered === 'object' && typeof (rendered as { html?: unknown }).html === 'string'
                ? (rendered as { html: string }).html
                : '';
        } catch {
          htmlMarkup = '';
        }
      }
      return { kind: 'markdown', text: raw, htmlMarkup };
    }
    if (ext === 'json') {
      let formattedText = raw;
      try {
        formattedText = JSON.stringify(JSON.parse(raw), null, 2);
      } catch {
        formattedText = raw;
      }
      return { kind: 'json', text: raw, formattedText };
    }
    return { kind: 'text', text: raw };
  }

  return { kind: 'unsupported' };
}

export function loadStarredPaths(): Set<string> {
  if (typeof localStorage === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem(STARRED_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr)
      ? new Set(arr.filter((x): x is string => typeof x === 'string' && x.trim().length > 0))
      : new Set();
  } catch {
    return new Set();
  }
}

export function saveStarredPaths(set: Set<string>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STARRED_STORAGE_KEY, JSON.stringify([...set]));
  } catch {
    /* ignore */
  }
}

export function loadRecentAccessMap(): Record<string, number> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export function recordRecentAccess(path: string): void {
  if (typeof localStorage === 'undefined' || !path) return;
  try {
    const map = loadRecentAccessMap();
    map[path] = Date.now();
    const entries = Object.entries(map)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 60);
    localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    /* ignore */
  }
}

export function loadFilesPreferences(): FilesPreferences {
  if (typeof localStorage === 'undefined') return DEFAULT_FILES_PREFS;
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_FILES_PREFS;
    const obj = JSON.parse(raw) as Partial<FilesPreferences>;
    const viewMode: FilesViewMode =
      obj.viewMode === 'list' || obj.viewMode === 'grid' || obj.viewMode === 'compact'
        ? obj.viewMode
        : 'list';
    const sidebarWidth =
      typeof obj.sidebarWidth === 'number' && obj.sidebarWidth >= 176 && obj.sidebarWidth <= 320
        ? Math.round(obj.sidebarWidth)
        : DEFAULT_FILES_PREFS.sidebarWidth;
    return {
      viewMode,
      sidebarCollapsed: Boolean(obj.sidebarCollapsed),
      sidebarWidth,
      showHidden: Boolean(obj.showHidden),
    };
  } catch {
    return DEFAULT_FILES_PREFS;
  }
}

export function saveFilesPreferences(prefs: FilesPreferences): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    /* ignore */
  }
}

export function validateEntryName(raw: string): string | null {
  const clean = raw.trim();
  if (!clean) return 'Name cannot be empty.';
  if (clean === '.' || clean === '..') return 'Invalid name.';
  if (clean.includes('/') || clean.includes('\\')) return 'Name cannot contain slashes.';
  return null;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}
