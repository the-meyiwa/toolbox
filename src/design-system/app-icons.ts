export type CustomIconFamily = 'system' | 'application';

export type SystemIconId =
  | 'files'
  | 'settings'
  | 'launcher'
  | 'store'
  | 'notifications'
  | 'workspaces';

export type ApplicationIconId =
  | 'terminal'
  | 'browser'
  | 'assistant'
  | 'learn'
  | 'developer-studio'
  | 'loom';

export type CustomIconId = SystemIconId | ApplicationIconId;

export interface CustomIconDescriptor {
  readonly id: CustomIconId;
  readonly family: CustomIconFamily;
  readonly label: string;
  readonly src: string;
  readonly appIds: readonly string[];
}

/**
 * Authoritative registry for Toolbox System Icons (graphite, brushed silver,
 * smoked glass, and restrained Toolbox slate-blue).
 */
export const SYSTEM_ICON_REGISTRY: Readonly<Record<SystemIconId, CustomIconDescriptor>> =
  Object.freeze({
    files: Object.freeze({
      id: 'files',
      family: 'system',
      label: 'Files',
      src: '/app-icons/system/files.svg',
      appIds: ['com.toolbox.files'],
    }),
    settings: Object.freeze({
      id: 'settings',
      family: 'system',
      label: 'Settings',
      src: '/app-icons/system/settings.svg',
      appIds: ['com.toolbox.settings'],
    }),
    launcher: Object.freeze({
      id: 'launcher',
      family: 'system',
      label: 'App Launcher',
      src: '/app-icons/system/launcher.svg',
      appIds: [],
    }),
    store: Object.freeze({
      id: 'store',
      family: 'system',
      label: 'Store',
      src: '/app-icons/system/store.svg',
      appIds: ['com.toolbox.apps'],
    }),
    notifications: Object.freeze({
      id: 'notifications',
      family: 'system',
      label: 'Notifications',
      src: '/app-icons/system/notifications.svg',
      appIds: [],
    }),
    workspaces: Object.freeze({
      id: 'workspaces',
      family: 'system',
      label: 'Workspaces',
      src: '/app-icons/system/workspaces.svg',
      appIds: [],
    }),
  });

/**
 * Authoritative registry for Toolbox Application Icons (individual richer palettes
 * and materials sharing the master 128×128 squircle geometry and lighting).
 */
export const APPLICATION_ICON_REGISTRY: Readonly<Record<ApplicationIconId, CustomIconDescriptor>> =
  Object.freeze({
    terminal: Object.freeze({
      id: 'terminal',
      family: 'application',
      label: 'Terminal',
      src: '/app-icons/apps/terminal.svg',
      appIds: ['com.toolbox.terminal'],
    }),
    browser: Object.freeze({
      id: 'browser',
      family: 'application',
      label: 'Browser',
      src: '/app-icons/apps/browser.svg',
      appIds: ['dev.madselkie.browser'],
    }),
    assistant: Object.freeze({
      id: 'assistant',
      family: 'application',
      label: 'Assistant',
      src: '/app-icons/apps/assistant.svg',
      appIds: ['com.toolbox.assistant'],
    }),
    learn: Object.freeze({
      id: 'learn',
      family: 'application',
      label: 'Learn',
      src: '/app-icons/apps/learn.svg',
      appIds: ['dev.madselkie.study'],
    }),
    'developer-studio': Object.freeze({
      id: 'developer-studio',
      family: 'application',
      label: 'Developer Studio',
      src: '/app-icons/apps/developer-studio.svg',
      appIds: ['com.toolbox.studio'],
    }),
    loom: Object.freeze({
      id: 'loom',
      family: 'application',
      label: 'Loom',
      src: '/app-icons/apps/loom.svg',
      appIds: [],
    }),
  });

const BY_CUSTOM_ID = new Map<CustomIconId, CustomIconDescriptor>([
  ...(Object.values(SYSTEM_ICON_REGISTRY).map((d) => [d.id, d] as const)),
  ...(Object.values(APPLICATION_ICON_REGISTRY).map((d) => [d.id, d] as const)),
]);

const BY_APP_ID = new Map<string, CustomIconDescriptor>();
for (const entry of [
  ...Object.values(SYSTEM_ICON_REGISTRY),
  ...Object.values(APPLICATION_ICON_REGISTRY),
]) {
  for (const appId of entry.appIds) {
    BY_APP_ID.set(appId, entry);
  }
}

/**
 * Resolves a custom skeuomorphic icon strictly by explicit `customId` or authoritative `appId`.
 * Returns `undefined` for unmigrated built-in Store tools and all third-party applications
 * so their existing manifest icon (`builtin` or `svg`) renders unmodified.
 */
export function resolveCustomIcon(opts: {
  appId?: string;
  customId?: CustomIconId;
}): CustomIconDescriptor | undefined {
  if (opts.customId) {
    return BY_CUSTOM_ID.get(opts.customId);
  }
  if (opts.appId) {
    return BY_APP_ID.get(opts.appId);
  }
  return undefined;
}
