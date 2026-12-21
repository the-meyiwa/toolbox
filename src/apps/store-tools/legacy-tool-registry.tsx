import type { ComponentType } from 'react';
import type { AppMenuSection, ToolboxSDK } from '@sdk/types';
import {
  LEGACY_TOOL_DEFINITIONS,
  resolveLegacyToolAppId,
  type RebirthLegacyToolDef,
} from './legacy-tool-catalog';
import { StoreToolSurface, type LegacyToolModule } from './StoreToolSurface';

export { LEGACY_TOOL_DEFINITIONS, resolveLegacyToolAppId, type RebirthLegacyToolDef };

// Vite code-splits every legacy tool module and stylesheet into lazy chunks automatically.
const LEGACY_TOOL_MODULES = import.meta.glob<
  { default?: LegacyToolModule } & Partial<LegacyToolModule>
>('../../../legacy-toolbox/js/tools/*.js');

const LEGACY_CSS_MODULES = import.meta.glob('../../../legacy-toolbox/css/*.css');

const CUSTOM_TOOL_MENUS: Record<
  string,
  { menus: AppMenuSection[]; onAction: (actionId: string, root: HTMLElement) => void }
> = {
  study: {
    menus: [
      {
        id: 'study',
        label: 'Study',
        items: [
          { id: 'study:new-lesson', label: 'New Learning Session', shortcut: 'Ctrl+N' },
          { id: 'study:new-session', label: 'New Practice Session' },
          { id: 'study:lessons', label: 'Lessons', separator: true },
          { id: 'study:progress', label: 'Progress' },
          { id: 'study:curriculum', label: 'Software Engineering Curriculum' },
        ],
      },
    ],
    onAction(actionId, root) {
      const map: Record<string, string> = {
        'study:new-lesson': '[data-act="new-lesson"]',
        'study:new-session': '[data-act="new"]',
        'study:lessons': '[data-act="objectives"]',
        'study:progress': '[data-act="progress"]',
        'study:curriculum': '[data-act="curriculum"]',
      };
      const sel = map[actionId];
      if (sel) (root.querySelector(sel) as HTMLElement | null)?.click();
    },
  },
  notes: {
    menus: [
      {
        id: 'notes',
        label: 'Notes',
        items: [
          { id: 'notes:new', label: 'New Note', shortcut: 'Ctrl+N' },
          { id: 'notes:search', label: 'Search Notes', shortcut: 'Ctrl+F' },
        ],
      },
    ],
    onAction(actionId, root) {
      if (actionId === 'notes:new') {
        (root.querySelector('[data-act="new"], .nt-new') as HTMLElement | null)?.click();
      } else if (actionId === 'notes:search') {
        (root.querySelector('input[type="search"], .nt-search input') as HTMLElement | null)?.focus();
      }
    },
  },
  mail: {
    menus: [
      {
        id: 'mail',
        label: 'Mail',
        items: [
          { id: 'mail:compose', label: 'Compose Message', shortcut: 'Ctrl+N' },
          { id: 'mail:sync', label: 'Sync Inbox' },
        ],
      },
    ],
    onAction(actionId, root) {
      if (actionId === 'mail:compose') {
        (root.querySelector('[data-act="compose"], .ml-compose-btn') as HTMLElement | null)?.click();
      } else if (actionId === 'mail:sync') {
        (root.querySelector('[data-act="sync"], [data-act="refresh"]') as HTMLElement | null)?.click();
      }
    },
  },
  mind: {
    menus: [
      {
        id: 'mind',
        label: 'Mind',
        items: [
          { id: 'mind:add', label: 'Add Node', shortcut: 'Ctrl+N' },
          { id: 'mind:tidy', label: 'Tidy Graph Layout' },
        ],
      },
    ],
    onAction(actionId, root) {
      if (actionId === 'mind:add') {
        (root.querySelector('[data-act="add"], .mind-add') as HTMLElement | null)?.click();
      } else if (actionId === 'mind:tidy') {
        (root.querySelector('[data-act="tidy"]') as HTMLElement | null)?.click();
      }
    },
  },
  'container-planner': {
    menus: [
      {
        id: 'scene',
        label: 'Scene',
        items: [
          { id: 'cb:quote', label: 'Quotation & Costs' },
          { id: 'cb:reset-view', label: 'Reset 3D Camera' },
        ],
      },
    ],
    onAction(actionId, root) {
      if (actionId === 'cb:quote') {
        (root.querySelector('[data-act="quote"], [data-tab="quote"]') as HTMLElement | null)?.click();
      } else if (actionId === 'cb:reset-view') {
        (root.querySelector('[data-act="reset-view"], [data-act="fit"]') as HTMLElement | null)?.click();
      }
    },
  },
  'video-editor': {
    menus: [
      {
        id: 'timeline',
        label: 'Timeline',
        items: [
          { id: 've:import', label: 'Import Media' },
          { id: 've:export', label: 'Export Video' },
        ],
      },
    ],
    onAction(actionId, root) {
      if (actionId === 've:import') {
        (root.querySelector('[data-act="import"], input[type="file"]') as HTMLElement | null)?.click();
      } else if (actionId === 've:export') {
        (root.querySelector('[data-act="export"]') as HTMLElement | null)?.click();
      }
    },
  },
  'tech-device-comparisons': {
    menus: [
      {
        id: 'devices',
        label: 'Devices',
        items: [
          { id: 'dev:search', label: 'Search Devices', shortcut: 'Ctrl+F' },
          { id: 'dev:clear', label: 'Clear Comparison' },
        ],
      },
    ],
    onAction(actionId, root) {
      if (actionId === 'dev:search') {
        (root.querySelector('input[type="search"], input[type="text"]') as HTMLElement | null)?.focus();
      } else if (actionId === 'dev:clear') {
        (root.querySelector('[data-act="clear"]') as HTMLElement | null)?.click();
      }
    },
  },
  calendar: {
    menus: [
      {
        id: 'calendar',
        label: 'Calendar',
        items: [
          { id: 'cal:new', label: 'New Event', shortcut: 'Ctrl+N' },
          { id: 'cal:today', label: 'Jump to Today' },
        ],
      },
    ],
    onAction(actionId, root) {
      if (actionId === 'cal:new') {
        (root.querySelector('[data-act="new"], [data-act="add-event"]') as HTMLElement | null)?.click();
      } else if (actionId === 'cal:today') {
        (root.querySelector('[data-act="today"]') as HTMLElement | null)?.click();
      }
    },
  },
  scribe: {
    menus: [
      {
        id: 'document',
        label: 'Document',
        items: [
          { id: 'doc:open', label: 'Open Document' },
          { id: 'doc:export', label: 'Export / Download' },
        ],
      },
    ],
    onAction(actionId, root) {
      if (actionId === 'doc:open') {
        (root.querySelector('input[type="file"]') as HTMLElement | null)?.click();
      } else if (actionId === 'doc:export') {
        (root.querySelector('[data-act="export"], [data-act="download"]') as HTMLElement | null)?.click();
      }
    },
  },
};

const LEGACY_DEF_BY_APP_ID = new Map<string, RebirthLegacyToolDef>(
  LEGACY_TOOL_DEFINITIONS.map((def) => [def.appId, def]),
);
const LEGACY_DEF_BY_ID = new Map<string, RebirthLegacyToolDef>(
  LEGACY_TOOL_DEFINITIONS.map((def) => [def.legacyId, def]),
);
const preloadedTools = new Set<string>();

/**
 * Pre-warms a built-in Toolbox tool's JS module and CSS chunks in the background
 * so installing or clicking Open renders instantaneously without a loading flash.
 */
export function preloadLegacyTool(appIdOrLegacyId: string): Promise<void> {
  const def =
    LEGACY_DEF_BY_APP_ID.get(appIdOrLegacyId) ?? LEGACY_DEF_BY_ID.get(appIdOrLegacyId);
  if (!def || preloadedTools.has(def.legacyId)) return Promise.resolve();
  preloadedTools.add(def.legacyId);

  const tasks: Array<Promise<unknown>> = [];
  const modLoader = LEGACY_TOOL_MODULES[`../../../legacy-toolbox/js/tools/${def.legacyId}.js`];
  if (modLoader) tasks.push(modLoader().catch(() => {}));
  for (const file of def.cssFiles) {
    const cssLoader = LEGACY_CSS_MODULES[`../../../legacy-toolbox/css/${file}`];
    if (cssLoader) tasks.push(cssLoader().catch(() => {}));
  }
  if (def.needsMaplibreCss) {
    tasks.push(import('maplibre-gl/dist/maplibre-gl.css').catch(() => {}));
  }
  return Promise.all(tasks).then(() => undefined);
}

export function createLegacyToolNativeComponent(
  def: RebirthLegacyToolDef,
): ComponentType<{ sdk: ToolboxSDK }> {
  const modulePath = `../../../legacy-toolbox/js/tools/${def.legacyId}.js`;
  const loadModule = () => {
    const loader = LEGACY_TOOL_MODULES[modulePath];
    if (!loader) {
      return Promise.reject(new Error(`Legacy tool module "${def.legacyId}" was not found.`));
    }
    return loader();
  };

  const loadStyles: Array<() => Promise<unknown>> = def.cssFiles
    .map((file) => LEGACY_CSS_MODULES[`../../../legacy-toolbox/css/${file}`])
    .filter((fn): fn is () => Promise<unknown> => Boolean(fn));

  if (def.needsMaplibreCss) {
    loadStyles.push(() => import('maplibre-gl/dist/maplibre-gl.css'));
  }

  const customMenu = CUSTOM_TOOL_MENUS[def.legacyId];
  const toolIcon = { kind: 'svg' as const, svg: def.svgIcon };

  return function LegacyRebirthToolApp({ sdk }: { sdk: ToolboxSDK }) {
    return (
      <StoreToolSurface
        sdk={sdk}
        toolId={def.legacyId}
        toolName={def.name}
        toolDescription={def.description}
        toolIcon={toolIcon}
        fullBleed={def.fullBleed}
        loadModule={loadModule}
        loadStyles={loadStyles}
        menus={customMenu?.menus}
        onMenuAction={customMenu?.onAction}
        resolveToolAppId={resolveLegacyToolAppId}
      />
    );
  };
}
