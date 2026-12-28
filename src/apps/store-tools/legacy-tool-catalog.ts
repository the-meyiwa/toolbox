import type { AppCategory, AppPermission, FileAssociation } from '@runtime/manifest';
import { TOOLS, type LegacyToolMeta } from '../../../legacy-toolbox/js/registry/tools.js';
import { CONTEXTUAL_CONVERTERS } from '../../../legacy-toolbox/js/registry/contextual.js';
import { DESKTOP_AUTHORING, interfaceAvailable } from '../../../legacy-toolbox/js/registry/mobile.js';
import { BARE_TOOL_IDS, FILL_TOOL_IDS, WIDE_TOOL_IDS } from '../../../legacy-toolbox/js/registry/layout.js';
import { resolveRoute } from '../../../legacy-toolbox/js/registry/index.js';
import { canUseAdminTool, toolVisibilityDecision } from '../../../legacy-toolbox/js/lib/admin-access.js';
import { getCurrentUser } from '../../../legacy-toolbox/js/lib/supabase.js';

/** Preserves all previously published dev.madselkie.* app IDs while mapping every remaining tool cleanly. */
const LEGACY_ID_TO_APP_ID_OVERRIDES: Record<string, string> = {
  'container-planner': 'dev.madselkie.container-builder',
  'tech-device-comparisons': 'dev.madselkie.device-comparisons',
  'color-converter': 'dev.madselkie.color-workbench',
  'hash-generator': 'dev.madselkie.hash-encoder',
  timer: 'dev.madselkie.focus-timer',
  'word-counter': 'dev.madselkie.word-studio',
};

const NAME_OVERRIDES: Record<string, { name?: string; shortName?: string }> = {
  'container-planner': { name: 'Container Builder', shortName: 'Containers' },
  'tech-device-comparisons': { name: 'Device Comparisons', shortName: 'Devices' },
  notes: { name: 'Notes', shortName: 'Notes' },
  mail: { name: 'Mail', shortName: 'Mail' },
  calculator: { name: 'Calculator Pro Suite', shortName: 'Calc Pro' },
  'color-converter': { name: 'Color Workbench', shortName: 'Colors' },
  'hash-generator': { name: 'Hash, Checksum & Bcrypt', shortName: 'Hash' },
  timer: { name: 'Timer & Stopwatch', shortName: 'Timer' },
  'word-counter': { name: 'Word & Text Studio', shortName: 'Words' },
};

/** Legacy tools superseded by Rebirth system apps or retired as standalone hardcoded games. */
const EXCLUDED_LEGACY_TOOL_IDS = new Set<string>(['assistant', 'code-playground', 'chess', 'sudoku']);

/** Standalone hardcoded game app IDs removed from Toolbox (Chess now lives as a Developer Plugin). */
export const REMOVED_HARDCODED_GAME_APP_IDS = new Set<string>([
  'dev.madselkie.chess',
  'dev.madselkie.sudoku',
]);

/** Full-bleed workspace suites that render their own full-height edge-to-edge UI. */
const FULL_BLEED_TOOL_IDS = new Set<string>([
  ...BARE_TOOL_IDS,
  'scribe',
  'ledger',
  'podium',
  'pdf-editor',
  'architecture-editor',
  'toolbox-admin',
]);

/** Per-tool legacy CSS files loaded alongside kit.css + rebirth-bridge.css. */
const TOOL_CSS_MAP: Record<string, string[]> = {
  study: ['study.css'],
  'container-planner': ['container-builder.css'],
  notes: ['notes.css'],
  mail: ['mail.css'],
  mind: ['mind.css'],
  'tech-device-comparisons': ['devices.css'],
  'video-editor': ['video-editor.css'],
  calculator: ['calculator.css'],
  'code-playground': ['code-playground.css'],
  'code-tutor': ['code-tutor.css', 'code-playground.css'],
  scribe: ['docs.css'],
  ledger: ['docs.css'],
  podium: ['docs.css'],
  'books-library': ['books-library.css'],
  'math-utility': ['math.css'],
  'invoice-generator': ['invoicing.css'],
  'concrete-estimator': ['construction.css'],
  'anatomy-explorer': ['vehicle-injuries.css'],
  'cosmetics-database': ['cosmetics.css'],
  'legal-workbench': ['legal.css'],
  music: ['music.css', 'music-full-player.css'],
  'composition-studio': ['music-workbench.css'],
  'audio-analysis': ['music-workbench.css'],
  metronome: ['music-workbench.css'],
  tuner: ['music-workbench.css'],
  'music-theory-library': ['music-library.css'],
  automations: ['automations.css'],
  'interactive-map': ['maps.css'],
  calendar: ['calendar.css'],
  messaging: ['messaging.css'],
  '3d-lab': ['lab3d.css'],
  'automobile-guide': ['automobile-viewer.css', 'vehicle-controls.css', 'vehicle-injuries.css'],
  'toolbox-admin': ['admin.css', 'admin-subscribers.css'],
  'image-to-pdf': ['pdf.css'],
  'pdf-editor': ['pdf.css'],
  'pdf-merge': ['pdf.css'],
  'pdf-split': ['pdf.css'],
  'pdf-to-image': ['pdf.css'],
  'pdf-ocr': ['pdf.css'],
  'pdf-compare': ['pdf.css'],
  'pdf-nup': ['pdf.css'],
  'pdf-page-tools': ['pdf.css'],
  'pdf-colour': ['pdf.css'],
  'pdf-crop': ['pdf.css'],
  'pdf-tables': ['pdf.css'],
  'pdf-protect': ['pdf.css'],
  'pdf-repair': ['pdf.css'],
  'pdf-workflow': ['pdf.css'],
};

const FILE_ASSOCIATIONS_MAP: Record<string, FileAssociation[]> = {
  scribe: [{ extensions: ['.docx', '.odt', '.rtf', '.html'], role: 'editor' }],
  ledger: [{ extensions: ['.xlsx', '.xls', '.ods', '.tsv'], role: 'editor' }],
  podium: [{ extensions: ['.pptx', '.odp'], role: 'editor' }],
  'pdf-editor': [{ extensions: ['.pdf'], role: 'editor' }],
  'video-editor': [{ extensions: ['.mp4', '.webm', '.mov', '.mkv'], role: 'editor' }],
  'audio-editor': [{ extensions: ['.mp3', '.wav', '.ogg', '.m4a', '.flac'], role: 'editor' }],
  'image-compressor': [{ extensions: ['.png', '.jpg', '.jpeg', '.webp'], role: 'viewer' }],
  'file-decompressor': [{ extensions: ['.zip', '.tar', '.gz', '.tgz'], role: 'viewer' }],
};

function mapLegacyCategory(tool: LegacyToolMeta): AppCategory {
  if (tool.id === 'mail' || tool.id === 'messaging') return 'communication';
  if (tool.id === 'code-tutor' || tool.id === 'browser') return 'development';
  if (tool.id === '3d-lab' || tool.id === 'automobile-guide' || tool.id === 'anatomy-explorer') {
    return 'media';
  }
  switch (tool.category) {
    case 'developer':
    case 'networking':
      return 'development';
    case 'images-files':
    case 'pdf':
      return 'files';
    case 'media':
    case 'music':
    case 'design':
    case 'modeling':
      return 'media';
    case 'text':
    case 'business':
    case 'law':
    case 'reference':
    case 'private':
      return 'productivity';
    case 'numbers':
    case 'security':
    case 'science':
    case 'everyday':
    default:
      return tool.id === 'calendar' ? 'productivity' : 'utilities';
  }
}

function deriveShortName(name: string, id: string): string {
  const override = NAME_OVERRIDES[id]?.shortName;
  if (override) return override;
  if (name.length <= 16) return name;
  const firstPart = name.split(/[,&(:—-]/)[0]?.trim();
  if (firstPart && firstPart.length >= 3 && firstPart.length <= 18) return firstPart;
  return name.slice(0, 18).trim();
}

function deriveWindowBounds(tool: LegacyToolMeta): {
  defaultWidth: number;
  defaultHeight: number;
  minWidth: number;
  minHeight: number;
} {
  if (FULL_BLEED_TOOL_IDS.has(tool.id) || tool.standalone) {
    return { defaultWidth: 1060, defaultHeight: 680, minWidth: 640, minHeight: 440 };
  }
  if (tool.category === 'pdf' || tool.category === 'media' || tool.category === 'music') {
    return { defaultWidth: 920, defaultHeight: 620, minWidth: 560, minHeight: 400 };
  }
  return { defaultWidth: 840, defaultHeight: 580, minWidth: 480, minHeight: 340 };
}

function derivePermissions(tool: LegacyToolMeta): AppPermission[] {
  const perms = new Set<AppPermission>(['storage', 'clipboard:write']);
  if (
    tool.offline === false ||
    tool.account ||
    tool.admin ||
    tool.id === 'mail' ||
    tool.id === 'messaging' ||
    tool.id === 'mind' ||
    tool.id === 'notes' ||
    tool.id === 'tech-device-comparisons' ||
    tool.id === 'file-drop' ||
    tool.id === 'automations'
  ) {
    perms.add('network');
  }
  if (
    tool.id === 'mail' ||
    tool.id === 'messaging' ||
    tool.id === 'calendar' ||
    tool.id === 'timer' ||
    tool.id === 'automations'
  ) {
    perms.add('notifications');
  }
  if (FILE_ASSOCIATIONS_MAP[tool.id]) {
    perms.add('fs:read');
  }
  return [...perms];
}

export interface RebirthLegacyToolDef {
  legacyId: string;
  appId: string;
  name: string;
  shortName: string;
  description: string;
  category: AppCategory;
  svgIcon: string;
  fullBleed: boolean;
  bare: boolean;
  wide: boolean;
  fill: boolean;
  hidden: boolean;
  admin: boolean;
  contextual: boolean;
  desktopOnly: boolean;
  hideSignedOut: boolean;
  related: string[];
  permissions: AppPermission[];
  window: {
    defaultWidth: number;
    defaultHeight: number;
    minWidth: number;
    minHeight: number;
  };
  fileAssociations?: FileAssociation[];
  cssFiles: string[];
  needsMaplibreCss?: boolean;
}

export function getRebirthAppIdForLegacyTool(legacyId: string): string {
  return LEGACY_ID_TO_APP_ID_OVERRIDES[legacyId] || `dev.madselkie.${legacyId}`;
}

export const LEGACY_TOOL_DEFINITIONS: RebirthLegacyToolDef[] = TOOLS.filter(
  (t) => !EXCLUDED_LEGACY_TOOL_IDS.has(t.id),
).map((tool) => {
  const appId = getRebirthAppIdForLegacyTool(tool.id);
  const name = NAME_OVERRIDES[tool.id]?.name || tool.name;
  const shortName = deriveShortName(name, tool.id);
  // Read base `hidden` flag safely without triggering the runtime getter override if already installed
  const desc = Object.getOwnPropertyDescriptor(tool, 'hidden');
  const isBaseHidden = desc && 'value' in desc ? Boolean(desc.value) : Boolean(tool.hidden && !tool.admin);
  return {
    legacyId: tool.id,
    appId,
    name,
    shortName,
    description: tool.description,
    category: mapLegacyCategory(tool),
    svgIcon:
      tool.icon ||
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="4" y="4" width="16" height="16" rx="2"/></svg>',
    fullBleed: FULL_BLEED_TOOL_IDS.has(tool.id),
    bare: BARE_TOOL_IDS.has(tool.id),
    wide: WIDE_TOOL_IDS.has(tool.id),
    fill: FILL_TOOL_IDS.has(tool.id),
    hidden: isBaseHidden,
    admin: Boolean(tool.admin),
    contextual: CONTEXTUAL_CONVERTERS.has(tool.id),
    desktopOnly: DESKTOP_AUTHORING.has(tool.id),
    hideSignedOut: Boolean(tool.hideSignedOut),
    related: Array.isArray(tool.related) ? tool.related.filter((r) => !EXCLUDED_LEGACY_TOOL_IDS.has(r)) : [],
    permissions: derivePermissions(tool),
    window: deriveWindowBounds(tool),
    fileAssociations: FILE_ASSOCIATIONS_MAP[tool.id],
    cssFiles: TOOL_CSS_MAP[tool.id] || [],
    needsMaplibreCss: tool.id === 'interactive-map',
  };
});

const LEGACY_BY_ID = new Map<string, RebirthLegacyToolDef>(
  LEGACY_TOOL_DEFINITIONS.map((def) => [def.legacyId, def]),
);
const LEGACY_BY_APP_ID = new Map<string, RebirthLegacyToolDef>(
  LEGACY_TOOL_DEFINITIONS.map((def) => [def.appId, def]),
);

export function getLegacyToolDefById(legacyId: string): RebirthLegacyToolDef | undefined {
  return LEGACY_BY_ID.get(legacyId);
}

export function getLegacyToolDefByAppId(appId: string): RebirthLegacyToolDef | undefined {
  return LEGACY_BY_APP_ID.get(appId);
}

/**
 * Resolves a legacy tool slug (including 60+ merged/aliased slugs from `merges.js`
 * like `json-formatter`, `case-digest`, `beat-maker`) into its canonical Rebirth appId,
 * legacyId, and preserved preset query string.
 */
export function resolveLegacyToolRoute(rawSlugWithQuery: string): {
  appId: string;
  legacyId: string;
  query: string;
  redirected: boolean;
} | null {
  const resolved = resolveRoute(rawSlugWithQuery);
  if (!resolved.id) return null;
  if (resolved.id === 'assistant') {
    return {
      appId: 'com.toolbox.assistant',
      legacyId: 'assistant',
      query: resolved.query,
      redirected: resolved.redirected,
    };
  }
  if (resolved.id === 'code-playground') {
    return {
      appId: 'com.toolbox.code',
      legacyId: 'code-playground',
      query: resolved.query,
      redirected: resolved.redirected,
    };
  }
  const def = LEGACY_BY_ID.get(resolved.id);
  if (!def) return null;
  return {
    appId: def.appId,
    legacyId: def.legacyId,
    query: resolved.query,
    redirected: resolved.redirected,
  };
}

export function resolveLegacyToolAppId(legacyId: string): string | undefined {
  const direct = LEGACY_BY_ID.get(legacyId);
  if (direct) return direct.appId;
  return resolveLegacyToolRoute(legacyId)?.appId;
}

/**
 * Mirrors main's `canUseTool`: enforces admin/private gates, signed-out gates,
 * and mobile desktop-authoring gates.
 */
export function canAccessLegacyTool(
  legacyIdOrAppId: string,
  opts?: { mobile?: boolean; signedIn?: boolean },
): boolean {
  const def = LEGACY_BY_ID.get(legacyIdOrAppId) ?? LEGACY_BY_APP_ID.get(legacyIdOrAppId);
  if (!def) return true; // Non-legacy Rebirth native apps remain accessible
  if (opts?.mobile !== undefined ? !interfaceAvailable(def.legacyId, opts.mobile) : !interfaceAvailable(def.legacyId)) {
    return false;
  }
  const isSignedIn = opts?.signedIn !== undefined ? opts.signedIn : Boolean(getCurrentUser());
  if (def.hideSignedOut && !isSignedIn) return false;
  const override = def.legacyId === 'toolbox-admin' ? undefined : toolVisibilityDecision(def.legacyId);
  if (typeof override === 'boolean') return override;
  if (def.admin) return canUseAdminTool(def.legacyId);
  return true;
}

/**
 * Mirrors main's `listedTool(tool)` + `canUseTool(tool)`:
 * - Excludes the 30 `hidden: true` inline-viewer tools (PDF/image/video/audio utilities & browser)
 *   from general Tools/Store browsing (they stay inside File Viewer & Assistant).
 * - Excludes the 8 `CONTEXTUAL_CONVERTERS` from general browsing (still callable via search/interop).
 * - Enforces private/admin tool gating and mobile phone gating.
 */
export function isLegacyToolListedInDirectory(
  legacyIdOrAppId: string,
  opts?: { mobile?: boolean; signedIn?: boolean; includeContextual?: boolean },
): boolean {
  const def = LEGACY_BY_ID.get(legacyIdOrAppId) ?? LEGACY_BY_APP_ID.get(legacyIdOrAppId);
  if (!def) return true;
  if (def.hidden) return false;
  if (!opts?.includeContextual && def.contextual) return false;
  return canAccessLegacyTool(def.legacyId, opts);
}
