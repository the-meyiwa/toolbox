import { createStore } from '@kernel/store';

export type FolderVisualState = 'closed' | 'open' | 'selected' | 'hovered' | 'dragged' | 'drop-target';

export type FolderColorId =
  | 'slate'
  | 'graphite'
  | 'emerald'
  | 'teal'
  | 'amber'
  | 'violet'
  | 'terracotta'
  | 'rose';

export type FolderGlyphId =
  | 'none'
  | 'desktop'
  | 'documents'
  | 'downloads'
  | 'images'
  | 'projects'
  | 'music'
  | 'videos'
  | 'applications'
  | 'archives'
  | 'shared'
  | 'screenshots'
  | 'backups'
  | 'trash'
  | 'home'
  | 'cloud'
  | 'terminal';

export interface CustomFolderIconConfig {
  glyph?: FolderGlyphId;
  color?: FolderColorId;
  customImageDataUrl?: string;
}

export interface FolderColorPalette {
  id: FolderColorId;
  label: string;
  front: string;
  back: string;
  rim: string;
  glyph: string;
}

export const FOLDER_COLORS: readonly FolderColorPalette[] = [
  { id: 'slate', label: 'Slate Blue', front: '#4C7FE8', back: '#3660B8', rim: '#7DA7FA', glyph: '#FFFFFF' },
  { id: 'graphite', label: 'Graphite', front: '#647082', back: '#495261', rim: '#8E99AA', glyph: '#FFFFFF' },
  { id: 'emerald', label: 'Emerald', front: '#2E9464', back: '#21704B', rim: '#58BA8B', glyph: '#FFFFFF' },
  { id: 'teal', label: 'Teal', front: '#1E88A8', back: '#15657E', rim: '#4DB1CF', glyph: '#FFFFFF' },
  { id: 'amber', label: 'Amber', front: '#C68924', back: '#9A6816', rim: '#E2AC4F', glyph: '#FFFFFF' },
  { id: 'violet', label: 'Violet', front: '#755EC9', back: '#5743A1', rim: '#9C88E3', glyph: '#FFFFFF' },
  { id: 'terracotta', label: 'Terracotta', front: '#C26447', back: '#964932', rim: '#DE8B71', glyph: '#FFFFFF' },
  { id: 'rose', label: 'Rose', front: '#BE4F7B', back: '#91385B', rim: '#DA7BA0', glyph: '#FFFFFF' },
] as const;

const COLOR_MAP = new Map<FolderColorId, FolderColorPalette>(
  FOLDER_COLORS.map((c) => [c.id, c]),
);

export const FOLDER_GLYPH_OPTIONS: ReadonlyArray<{ id: FolderGlyphId; label: string }> = [
  { id: 'none', label: 'Default' },
  { id: 'desktop', label: 'Desktop' },
  { id: 'documents', label: 'Documents' },
  { id: 'downloads', label: 'Downloads' },
  { id: 'images', label: 'Images' },
  { id: 'projects', label: 'Projects' },
  { id: 'music', label: 'Music' },
  { id: 'videos', label: 'Videos' },
  { id: 'applications', label: 'Applications' },
  { id: 'archives', label: 'Archives' },
  { id: 'shared', label: 'Shared' },
  { id: 'screenshots', label: 'Screenshots' },
  { id: 'backups', label: 'Backups' },
  { id: 'home', label: 'Home' },
  { id: 'cloud', label: 'Online' },
  { id: 'terminal', label: 'Terminal' },
];

const GLYPH_PATHS: Record<Exclude<FolderGlyphId, 'none'>, string> = {
  desktop:
    '<rect x="10.2" y="14.2" width="11.6" height="7.6" rx="1.2"/><path d="M13.6 24h4.8M16 21.8V24"/>',
  documents:
    '<path d="M11.4 15.6h9.2M11.4 18.8h9.2M11.4 22h5.8"/>',
  downloads:
    '<path d="M16 14v7.4M12.8 18.4 16 21.6l3.2-3.2M11.2 23.6h9.6"/>',
  images:
    '<rect x="10.4" y="14.2" width="11.2" height="9.2" rx="1.3"/><circle cx="13.6" cy="17.2" r="1.05" fill="currentColor" stroke="none"/><path d="m11 22.8 3.2-3.2 2.3 2.3 1.7-1.7 2.6 2.6"/>',
  projects:
    '<path d="m13.4 15.6-3.2 3.3 3.2 3.3M18.6 15.6l3.2 3.3-3.2 3.3M16.8 14.8l-1.6 8.2"/>',
  music:
    '<path d="M14.4 22.2v-7.4l6.2-1.3v7.4"/><circle cx="13" cy="22.2" r="1.4"/><circle cx="19.2" cy="20.9" r="1.4"/>',
  videos:
    '<rect x="10.2" y="14.4" width="11.6" height="8.8" rx="1.3"/><path d="M14.6 16.8v4l3.6-2z" fill="currentColor" stroke="none"/>',
  applications:
    '<rect x="10.8" y="14.4" width="4.1" height="4.1" rx=".9"/><rect x="17.1" y="14.4" width="4.1" height="4.1" rx=".9"/><rect x="10.8" y="19.9" width="4.1" height="4.1" rx=".9"/><rect x="17.1" y="19.9" width="4.1" height="4.1" rx=".9"/>',
  archives:
    '<path d="M10.8 14.4h10.4v2H10.8z"/><path d="M11.4 16.4h9.2v6.2a1 1 0 0 1-1 1h-7.2a1 1 0 0 1-1-1z"/><path d="M14.4 19.4h3.2"/>',
  shared:
    '<circle cx="12.4" cy="18.8" r="1.5"/><circle cx="19.4" cy="15.8" r="1.5"/><circle cx="19.4" cy="21.8" r="1.5"/><path d="m13.8 18.1 4.2-1.7M13.8 19.5l4.2 1.7"/>',
  screenshots:
    '<path d="M11 16.6v-2.2h2.2M18.8 14.4H21v2.2M11 21v2.2h2.2M18.8 23.2H21V21"/><circle cx="16" cy="18.8" r="1.6"/>',
  backups:
    '<path d="M12.4 18.8a3.8 3.8 0 1 0 1.1-2.7l-1.5 1.4"/><path d="M12 15.2v2.3h2.3M16 17v2.1l1.5 1"/>',
  trash:
    '<path d="M11.4 15.6h9.2M14.2 15.6v-1.2h3.6v1.2M12.4 15.6l.6 7.4a1 1 0 0 0 1 .9h4a1 1 0 0 0 1-.9l.6-7.4"/>',
  home:
    '<path d="M11.4 19.4 16 15.2l4.6 4.2v4.2h-9.2z"/><path d="M14.6 23.6v-2.6h2.8v2.6"/>',
  cloud:
    '<path d="M12.8 22.6h6.6a2.4 2.4 0 0 0 .3-4.8 3.4 3.4 0 0 0-6.5-.9 2.2 2.2 0 0 0-.4 5.7z"/>',
  terminal:
    '<path d="m11.4 16.2 3 2.6-3 2.6M16 21.8h4.6"/>',
};

const SYSTEM_FOLDER_MATCHERS: ReadonlyArray<[RegExp, FolderGlyphId, FolderColorId?]> = [
  [/^(desktop)$/i, 'desktop'],
  [/^(documents?|docs|papers)$/i, 'documents'],
  [/^(downloads?)$/i, 'downloads'],
  [/^(screenshots?)$/i, 'screenshots'],
  [/^(images?|pictures?|photos?)$/i, 'images'],
  [/^(projects?|code|src|source|dev|repos?)$/i, 'projects'],
  [/^(music|audio|sounds?|podcasts?)$/i, 'music'],
  [/^(videos?|movies?|clips?)$/i, 'videos'],
  [/^(applications?|apps)$/i, 'applications'],
  [/^(archives?)$/i, 'archives'],
  [/^(backups?)$/i, 'backups'],
  [/^(shared|public|team)$/i, 'shared'],
  [/^(\.?trash|bin)$/i, 'trash', 'graphite'],
  [/^(home)$/i, 'home'],
  [/^(online|cloud)$/i, 'cloud', 'teal'],
  [/^(linux)$/i, 'terminal', 'graphite'],
];

const STORAGE_KEY = 'toolbox.v2.folder_icons';
const MAX_CUSTOM_ICON_DATA_URL_LEN = 180_000;

export function normalizeFolderPathKey(path: string): string {
  const trimmed = String(path || '').trim();
  if (!trimmed) return '';
  if (trimmed === '/' || trimmed === 'linux:/') return trimmed;
  return trimmed.replace(/\/+$/, '');
}

function isSafeImageDataUrl(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  if (val.length === 0 || val.length > MAX_CUSTOM_ICON_DATA_URL_LEN) return false;
  return /^data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/i.test(val);
}

function loadCustomFolderIcons(): Record<string, CustomFolderIconConfig> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, CustomFolderIconConfig> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      const key = normalizeFolderPathKey(k);
      if (!key || !v || typeof v !== 'object') continue;
      const rec = v as Record<string, unknown>;
      const cfg: CustomFolderIconConfig = {};
      if (typeof rec.glyph === 'string' && (rec.glyph === 'none' || rec.glyph in GLYPH_PATHS)) {
        cfg.glyph = rec.glyph as FolderGlyphId;
      }
      if (typeof rec.color === 'string' && COLOR_MAP.has(rec.color as FolderColorId)) {
        cfg.color = rec.color as FolderColorId;
      }
      if (isSafeImageDataUrl(rec.customImageDataUrl)) {
        cfg.customImageDataUrl = rec.customImageDataUrl;
      }
      if (cfg.glyph || cfg.color || cfg.customImageDataUrl) {
        out[key] = cfg;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function saveCustomFolderIcons(map: Record<string, CustomFolderIconConfig>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* ignore storage quota errors */
  }
}

export const folderIconsStore = createStore<Record<string, CustomFolderIconConfig>>(
  loadCustomFolderIcons(),
);

export function getCustomFolderIcon(path?: string): CustomFolderIconConfig | undefined {
  if (!path) return undefined;
  const key = normalizeFolderPathKey(path);
  return key ? folderIconsStore.getState()[key] : undefined;
}

export function setCustomFolderIcon(path: string, config: CustomFolderIconConfig): void {
  const key = normalizeFolderPathKey(path);
  if (!key) return;
  const sanitized: CustomFolderIconConfig = {
    ...(config.glyph ? { glyph: config.glyph } : {}),
    ...(config.color && COLOR_MAP.has(config.color) ? { color: config.color } : {}),
    ...(config.customImageDataUrl && isSafeImageDataUrl(config.customImageDataUrl)
      ? { customImageDataUrl: config.customImageDataUrl }
      : {}),
  };
  const next = { ...folderIconsStore.getState(), [key]: sanitized };
  folderIconsStore.setState(next);
  saveCustomFolderIcons(next);
}

export function resetCustomFolderIcon(path: string): void {
  const key = normalizeFolderPathKey(path);
  if (!key) return;
  const prev = folderIconsStore.getState();
  if (!(key in prev)) return;
  const { [key]: _removed, ...rest } = prev;
  folderIconsStore.setState(rest);
  saveCustomFolderIcons(rest);
}

export function detectSystemFolderPreset(name: string, path?: string): {
  glyph: FolderGlyphId;
  color: FolderColorId;
} {
  const candidate = String(name || path || '')
    .split('/')
    .filter(Boolean)
    .pop() || '';
  for (const [re, glyph, color] of SYSTEM_FOLDER_MATCHERS) {
    if (re.test(candidate)) {
      return { glyph, color: color ?? 'slate' };
    }
  }
  return { glyph: 'none', color: 'slate' };
}

export function renderFolderIconSvg(opts: {
  name: string;
  path?: string;
  size?: number;
  state?: FolderVisualState;
  override?: CustomFolderIconConfig;
}): string {
  const size = Number(opts.size) || 20;
  const state = opts.state || 'closed';
  const custom = opts.override ?? getCustomFolderIcon(opts.path);
  const preset = detectSystemFolderPreset(opts.name, opts.path);

  const colorId: FolderColorId = custom?.color ?? preset.color;
  const palette = COLOR_MAP.get(colorId) || FOLDER_COLORS[0]!;
  const glyphId: FolderGlyphId = custom?.glyph ?? preset.glyph;
  const glyphMarkup = glyphId !== 'none' ? GLYPH_PATHS[glyphId] : '';

  const isOpen = state === 'open' || state === 'drop-target';
  const isSelected = state === 'selected';
  const glyphStroke = size < 20 ? 1.85 : size < 32 ? 1.6 : 1.45;

  // Back folder shell with clean architectural tab
  const backPath =
    'M3 8.2A2.4 2.4 0 0 1 5.4 5.8h6.1c.68 0 1.32.3 1.76.82l1.62 1.88c.24.28.6.44.97.44h10.75A2.4 2.4 0 0 1 29 11.34v13.26A2.4 2.4 0 0 1 26.6 27H5.4A2.4 2.4 0 0 1 3 24.6z';

  // Inner document slip (subtle depth cue, slightly lifted when open/drop-target)
  const slipY = isOpen ? 9.6 : 10.6;
  const slip = `<rect x="5.4" y="${slipY}" width="21.2" height="4.2" rx="1.1" fill="#FFFFFF" fill-opacity="${isOpen ? '.34' : '.18'}"/>`;

  // Front flap geometry: closed vs slightly pitched open
  const frontPath = isOpen
    ? 'M2.2 14.4a2.2 2.2 0 0 1 2.18-2.48h23.24a2.2 2.2 0 0 1 2.18 2.48l-1.15 10.4A2.4 2.4 0 0 1 26.26 27H5.74a2.4 2.4 0 0 1-2.39-2.2z'
    : 'M3 13a2.3 2.3 0 0 1 2.3-2.3h21.4A2.3 2.3 0 0 1 29 13v11.6A2.4 2.4 0 0 1 26.6 27H5.4A2.4 2.4 0 0 1 3 24.6z';

  const topRim = isOpen
    ? '<path d="M4.6 12.7h22.8" stroke="#FFFFFF" stroke-opacity=".35" stroke-width="1" stroke-linecap="round"/>'
    : '<path d="M5 11.4h22" stroke="#FFFFFF" stroke-opacity=".3" stroke-width="1" stroke-linecap="round"/>';

  const selectionOutline = isSelected
    ? `<path d="${frontPath}" fill="none" stroke="${palette.rim}" stroke-width="1.35"/>`
    : '';

  const glyphGroup =
    glyphMarkup && size >= 15
      ? `<g stroke="${palette.glyph}" stroke-opacity=".92" stroke-width="${glyphStroke}" stroke-linecap="round" stroke-linejoin="round" color="${palette.glyph}" transform="${isOpen ? 'translate(0 .8)' : 'translate(0 .2)'}">${glyphMarkup}</g>`
      : '';

  return (
    `<svg width="${size}" height="${size}" viewBox="0 0 32 32" fill="none" class="file-icon file-icon-folder file-icon-folder--${state}" aria-hidden="true">` +
    `<path d="${backPath}" fill="${palette.back}"/>` +
    slip +
    `<path d="${frontPath}" fill="${palette.front}"/>` +
    topRim +
    selectionOutline +
    glyphGroup +
    '</svg>'
  );
}
