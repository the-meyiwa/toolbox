import type { AppCategory, AppPermission, FileAssociation } from '@runtime/manifest';
import { TOOLS, type LegacyToolMeta } from '../../../legacy-toolbox/js/registry/tools.js';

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
const EXCLUDED_LEGACY_TOOL_IDS = new Set<string>(['assistant', 'chess', 'sudoku']);

/** Standalone hardcoded game app IDs removed from Toolbox (Chess now lives as a Developer Plugin). */
export const REMOVED_HARDCODED_GAME_APP_IDS = new Set<string>([
  'dev.madselkie.chess',
  'dev.madselkie.sudoku',
]);

/** Full-bleed workspace suites that render their own full-height edge-to-edge UI. */
const FULL_BLEED_TOOL_IDS = new Set<string>([
  'study',
  'container-planner',
  'notes',
  'mail',
  'video-editor',
  'calendar',
  'messaging',
  'scribe',
  'ledger',
  'podium',
  'pdf-editor',
  'code-playground',
  'code-tutor',
  'interactive-map',
  'music',
  '3d-lab',
  'automobile-guide',
  'anatomy-explorer',
  'architecture-editor',
  'books-library',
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

export function resolveLegacyToolAppId(legacyId: string): string | undefined {
  return LEGACY_BY_ID.get(legacyId)?.appId;
}
