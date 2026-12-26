import {
  T_ANY_VALUE,
  T_BOOL,
  T_BYTES,
  T_INT,
  T_LOOM_ERROR,
  T_TEXT,
  T_VOID,
  tList,
  tMap,
  tOption,
  tResult,
  type ChoiceType,
  type ModuleExportEntry,
  type ModuleSignature,
  type RecordType,
  type Type,
} from '../lang-core/types';
import { T_SUBSCRIPTION, T_UI_NODE } from '../lang-stdlib/ui-signatures';

function tbFn(
  modulePath: string,
  memberName: string,
  params: Type[],
  ret: Type,
  opts: { isAsync?: boolean; minParams?: number; permission?: string } = {},
): ModuleExportEntry {
  return {
    kind: 'fn',
    isPublic: true,
    requiredPermission: opts.permission,
    modulePath,
    memberName,
    type: {
      kind: 'fn',
      params,
      minParams: opts.minParams,
      ret,
      isAsync: opts.isAsync ?? false,
      requiredPermission: opts.permission,
      modulePath,
      memberName,
    },
  };
}

export { T_UI_NODE };

export const T_STORAGE_USAGE: RecordType = {
  kind: 'record',
  moduleId: 'toolbox/storage',
  name: 'StorageUsage',
  fields: {
    app_id: T_TEXT,
    key_count: T_INT,
    bytes_used: T_INT,
    max_keys: T_INT,
    max_bytes: T_INT,
  },
  requiredFields: ['app_id', 'key_count', 'bytes_used', 'max_keys', 'max_bytes'],
};

export const T_WINDOW_BOUNDS: RecordType = {
  kind: 'record',
  moduleId: 'toolbox/window',
  name: 'WindowBounds',
  fields: { x: T_INT, y: T_INT, width: T_INT, height: T_INT },
  requiredFields: ['x', 'y', 'width', 'height'],
};

export const T_FILE_STAT: RecordType = {
  kind: 'record',
  moduleId: 'toolbox/fs',
  name: 'FileStat',
  fields: {
    path: T_TEXT,
    name: T_TEXT,
    kind: T_TEXT,
    size: T_INT,
    modified_at: T_INT,
  },
  requiredFields: ['path', 'name', 'kind', 'size', 'modified_at'],
};

export const T_DIR_ENTRY: RecordType = {
  kind: 'record',
  moduleId: 'toolbox/fs',
  name: 'DirEntry',
  fields: {
    path: T_TEXT,
    name: T_TEXT,
    kind: T_TEXT,
    size: T_INT,
  },
  requiredFields: ['path', 'name', 'kind', 'size'],
};

export const T_HTTP_RESPONSE: RecordType = {
  kind: 'record',
  moduleId: 'toolbox/net',
  name: 'HttpResponse',
  fields: {
    status: T_INT,
    ok: T_BOOL,
    headers: tMap(T_TEXT, T_TEXT),
    body: T_TEXT,
  },
  requiredFields: ['status', 'ok', 'headers', 'body'],
};

export const T_MENU_ITEM: RecordType = {
  kind: 'record',
  moduleId: 'toolbox/menus',
  name: 'MenuItem',
  fields: {
    id: T_TEXT,
    label: T_TEXT,
    shortcut: tOption(T_TEXT),
    disabled: T_BOOL,
  },
  requiredFields: ['id', 'label'],
};

export const T_MENU_SECTION: RecordType = {
  kind: 'record',
  moduleId: 'toolbox/menus',
  name: 'MenuSection',
  fields: {
    id: T_TEXT,
    label: T_TEXT,
    items: tList(T_MENU_ITEM),
  },
  requiredFields: ['id', 'label', 'items'],
};

export const T_INTENT_HANDLER_INFO: RecordType = {
  kind: 'record',
  moduleId: 'toolbox/intents',
  name: 'IntentHandlerInfo',
  fields: {
    app_id: T_TEXT,
    app_name: T_TEXT,
  },
  requiredFields: ['app_id', 'app_name'],
};

export const T_THEME: ChoiceType = {
  kind: 'choice',
  moduleId: 'toolbox/theme',
  name: 'Theme',
  variants: {
    Light: { name: 'Light', fields: [] },
    Dark: { name: 'Dark', fields: [] },
  },
};

export const TOOLBOX_SIGNATURES: Record<string, ModuleSignature> = {
  'toolbox/app': {
    path: 'toolbox/app',
    exports: {
      id: tbFn('toolbox/app', 'id', [], T_TEXT),
      name: tbFn('toolbox/app', 'name', [], T_TEXT),
      version: tbFn('toolbox/app', 'version', [], T_TEXT),
      launch_args: tbFn('toolbox/app', 'launch_args', [], tMap(T_TEXT, T_ANY_VALUE)),
      asset: tbFn('toolbox/app', 'asset', [T_TEXT], tOption(T_TEXT)),
    },
  },
  'toolbox/lifecycle': {
    path: 'toolbox/lifecycle',
    exports: {
      Subscription: { kind: 'record', isPublic: true, type: T_SUBSCRIPTION },
      on_suspend: tbFn(
        'toolbox/lifecycle',
        'on_suspend',
        [{ kind: 'fn', params: [], ret: T_VOID, isAsync: false }],
        T_SUBSCRIPTION,
      ),
      on_resume: tbFn(
        'toolbox/lifecycle',
        'on_resume',
        [{ kind: 'fn', params: [], ret: T_VOID, isAsync: false }],
        T_SUBSCRIPTION,
      ),
      on_before_close: tbFn(
        'toolbox/lifecycle',
        'on_before_close',
        [{ kind: 'fn', params: [], ret: T_VOID, isAsync: false }],
        T_SUBSCRIPTION,
      ),
    },
  },
  'toolbox/storage': {
    path: 'toolbox/storage',
    exports: {
      StorageUsage: { kind: 'record', isPublic: true, type: T_STORAGE_USAGE },
      get: tbFn('toolbox/storage', 'get', [T_TEXT], tResult(tOption(T_ANY_VALUE), T_LOOM_ERROR), {
        isAsync: true,
        permission: 'storage',
      }),
      set: tbFn('toolbox/storage', 'set', [T_TEXT, T_ANY_VALUE], tResult(T_VOID, T_LOOM_ERROR), {
        isAsync: true,
        permission: 'storage',
      }),
      remove: tbFn('toolbox/storage', 'remove', [T_TEXT], tResult(T_VOID, T_LOOM_ERROR), {
        isAsync: true,
        permission: 'storage',
      }),
      keys: tbFn('toolbox/storage', 'keys', [], tResult(tList(T_TEXT), T_LOOM_ERROR), {
        isAsync: true,
        permission: 'storage',
      }),
      clear: tbFn('toolbox/storage', 'clear', [], tResult(T_VOID, T_LOOM_ERROR), {
        isAsync: true,
        permission: 'storage',
      }),
      usage: tbFn('toolbox/storage', 'usage', [], tResult(T_STORAGE_USAGE, T_LOOM_ERROR), {
        isAsync: true,
        permission: 'storage',
      }),
    },
  },
  'toolbox/notifications': {
    path: 'toolbox/notifications',
    exports: {
      send: tbFn(
        'toolbox/notifications',
        'send',
        [T_TEXT, T_TEXT, T_TEXT],
        tResult(T_BOOL, T_LOOM_ERROR),
        { isAsync: true, minParams: 1, permission: 'notifications' },
      ),
    },
  },
  'toolbox/window': {
    path: 'toolbox/window',
    exports: {
      WindowBounds: { kind: 'record', isPublic: true, type: T_WINDOW_BOUNDS },
      set_title: tbFn('toolbox/window', 'set_title', [T_TEXT], tResult(T_VOID, T_LOOM_ERROR), {
        isAsync: true,
        permission: 'window:manage',
      }),
      set_badge: tbFn('toolbox/window', 'set_badge', [tOption(T_TEXT)], tResult(T_VOID, T_LOOM_ERROR), {
        isAsync: true,
        permission: 'window:manage',
      }),
      clear_badge: tbFn('toolbox/window', 'clear_badge', [], tResult(T_VOID, T_LOOM_ERROR), {
        isAsync: true,
        permission: 'window:manage',
      }),
      request_attention: tbFn('toolbox/window', 'request_attention', [], tResult(T_VOID, T_LOOM_ERROR), {
        isAsync: true,
        permission: 'window:manage',
      }),
      close: tbFn('toolbox/window', 'close', [], tResult(T_VOID, T_LOOM_ERROR), {
        isAsync: true,
        permission: 'window:manage',
      }),
      get_bounds: tbFn('toolbox/window', 'get_bounds', [], tResult(T_WINDOW_BOUNDS, T_LOOM_ERROR), {
        isAsync: true,
      }),
    },
  },
  'toolbox/menus': {
    path: 'toolbox/menus',
    exports: {
      MenuItem: { kind: 'record', isPublic: true, type: T_MENU_ITEM },
      MenuSection: { kind: 'record', isPublic: true, type: T_MENU_SECTION },
      set_menus: tbFn('toolbox/menus', 'set_menus', [tList(T_MENU_SECTION)], tResult(T_VOID, T_LOOM_ERROR), {
        isAsync: true,
      }),
      on_action: tbFn(
        'toolbox/menus',
        'on_action',
        [{ kind: 'fn', params: [T_TEXT], ret: T_VOID, isAsync: false }],
        T_SUBSCRIPTION,
      ),
    },
  },
  'toolbox/clipboard': {
    path: 'toolbox/clipboard',
    exports: {
      read_text: tbFn('toolbox/clipboard', 'read_text', [], tResult(T_TEXT, T_LOOM_ERROR), {
        isAsync: true,
        permission: 'clipboard:read',
      }),
      write_text: tbFn('toolbox/clipboard', 'write_text', [T_TEXT], tResult(T_VOID, T_LOOM_ERROR), {
        isAsync: true,
        permission: 'clipboard:write',
      }),
      // Backwards-compatible Phase 1 aliases
      read: tbFn('toolbox/clipboard', 'read', [], tResult(T_TEXT, T_LOOM_ERROR), {
        isAsync: true,
        permission: 'clipboard:read',
      }),
      write: tbFn('toolbox/clipboard', 'write', [T_TEXT], tResult(T_VOID, T_LOOM_ERROR), {
        isAsync: true,
        permission: 'clipboard:write',
      }),
    },
  },
  'toolbox/fs': {
    path: 'toolbox/fs',
    exports: {
      FileStat: { kind: 'record', isPublic: true, type: T_FILE_STAT },
      DirEntry: { kind: 'record', isPublic: true, type: T_DIR_ENTRY },
      stat: tbFn('toolbox/fs', 'stat', [T_TEXT], tResult(T_FILE_STAT, T_LOOM_ERROR), {
        isAsync: true,
        permission: 'fs:read',
      }),
      exists: tbFn('toolbox/fs', 'exists', [T_TEXT], tResult(T_BOOL, T_LOOM_ERROR), {
        isAsync: true,
        permission: 'fs:read',
      }),
      read_text: tbFn('toolbox/fs', 'read_text', [T_TEXT], tResult(T_TEXT, T_LOOM_ERROR), {
        isAsync: true,
        permission: 'fs:read',
      }),
      read_file: tbFn('toolbox/fs', 'read_file', [T_TEXT], tResult(T_BYTES, T_LOOM_ERROR), {
        isAsync: true,
        permission: 'fs:read',
      }),
      write_text: tbFn('toolbox/fs', 'write_text', [T_TEXT, T_TEXT], tResult(T_VOID, T_LOOM_ERROR), {
        isAsync: true,
        permission: 'fs:write',
      }),
      write_file: tbFn(
        'toolbox/fs',
        'write_file',
        [T_TEXT, T_ANY_VALUE, T_TEXT],
        tResult(T_VOID, T_LOOM_ERROR),
        { isAsync: true, minParams: 2, permission: 'fs:write' },
      ),
      readdir: tbFn('toolbox/fs', 'readdir', [T_TEXT], tResult(tList(T_DIR_ENTRY), T_LOOM_ERROR), {
        isAsync: true,
        permission: 'fs:read',
      }),
      mkdir: tbFn('toolbox/fs', 'mkdir', [T_TEXT, T_BOOL], tResult(T_VOID, T_LOOM_ERROR), {
        isAsync: true,
        minParams: 1,
        permission: 'fs:write',
      }),
      rename: tbFn('toolbox/fs', 'rename', [T_TEXT, T_TEXT], tResult(T_VOID, T_LOOM_ERROR), {
        isAsync: true,
        permission: 'fs:write',
      }),
      delete_entry: tbFn('toolbox/fs', 'delete_entry', [T_TEXT, T_BOOL], tResult(T_VOID, T_LOOM_ERROR), {
        isAsync: true,
        minParams: 1,
        permission: 'fs:write',
      }),
      remove: tbFn('toolbox/fs', 'remove', [T_TEXT], tResult(T_VOID, T_LOOM_ERROR), {
        isAsync: true,
        permission: 'fs:write',
      }),
    },
  },
  'toolbox/net': {
    path: 'toolbox/net',
    exports: {
      HttpResponse: { kind: 'record', isPublic: true, type: T_HTTP_RESPONSE },
      get: tbFn('toolbox/net', 'get', [T_TEXT, tMap(T_TEXT, T_TEXT)], tResult(T_HTTP_RESPONSE, T_LOOM_ERROR), {
        isAsync: true,
        minParams: 1,
        permission: 'network',
      }),
      get_json: tbFn('toolbox/net', 'get_json', [T_TEXT, tMap(T_TEXT, T_TEXT)], tResult(T_ANY_VALUE, T_LOOM_ERROR), {
        isAsync: true,
        minParams: 1,
        permission: 'network',
      }),
      post: tbFn(
        'toolbox/net',
        'post',
        [T_TEXT, T_TEXT, tMap(T_TEXT, T_TEXT)],
        tResult(T_HTTP_RESPONSE, T_LOOM_ERROR),
        { isAsync: true, minParams: 2, permission: 'network' },
      ),
      post_json: tbFn(
        'toolbox/net',
        'post_json',
        [T_TEXT, T_ANY_VALUE, tMap(T_TEXT, T_TEXT)],
        tResult(T_HTTP_RESPONSE, T_LOOM_ERROR),
        { isAsync: true, minParams: 2, permission: 'network' },
      ),
      request: tbFn(
        'toolbox/net',
        'request',
        [T_TEXT, T_TEXT, tMap(T_TEXT, T_TEXT), T_TEXT],
        tResult(T_HTTP_RESPONSE, T_LOOM_ERROR),
        { isAsync: true, minParams: 2, permission: 'network' },
      ),
    },
  },
  'toolbox/intents': {
    path: 'toolbox/intents',
    exports: {
      IntentHandlerInfo: { kind: 'record', isPublic: true, type: T_INTENT_HANDLER_INFO },
      dispatch: tbFn(
        'toolbox/intents',
        'dispatch',
        [T_TEXT, T_ANY_VALUE, T_TEXT],
        tResult(T_ANY_VALUE, T_LOOM_ERROR),
        { isAsync: true, minParams: 1, permission: 'intents:send' },
      ),
      list_handlers: tbFn(
        'toolbox/intents',
        'list_handlers',
        [T_TEXT],
        tResult(tList(T_INTENT_HANDLER_INFO), T_LOOM_ERROR),
        { isAsync: true, permission: 'intents:send' },
      ),
      on_handle: tbFn(
        'toolbox/intents',
        'on_handle',
        [T_TEXT, { kind: 'fn', params: [T_ANY_VALUE], ret: T_ANY_VALUE, isAsync: true }],
        T_SUBSCRIPTION,
        { permission: 'intents:receive' },
      ),
    },
  },
  'toolbox/theme': {
    path: 'toolbox/theme',
    exports: {
      Theme: { kind: 'choice', isPublic: true, type: T_THEME },
      current: tbFn('toolbox/theme', 'current', [], T_THEME),
      on_change: tbFn(
        'toolbox/theme',
        'on_change',
        [{ kind: 'fn', params: [T_THEME], ret: T_VOID, isAsync: false }],
        T_SUBSCRIPTION,
      ),
    },
  },
  'toolbox/dialogs': {
    path: 'toolbox/dialogs',
    exports: {
      alert: tbFn('toolbox/dialogs', 'alert', [T_TEXT, T_TEXT], T_VOID, { isAsync: true, minParams: 1 }),
      confirm: tbFn('toolbox/dialogs', 'confirm', [T_TEXT, T_TEXT], T_BOOL, { isAsync: true, minParams: 1 }),
      prompt: tbFn('toolbox/dialogs', 'prompt', [T_TEXT, T_TEXT, T_TEXT], tOption(T_TEXT), {
        isAsync: true,
        minParams: 1,
      }),
    },
  },
  'toolbox/log': {
    path: 'toolbox/log',
    exports: {
      info: tbFn('toolbox/log', 'info', [T_TEXT, T_ANY_VALUE], T_VOID, { minParams: 1 }),
      warn: tbFn('toolbox/log', 'warn', [T_TEXT, T_ANY_VALUE], T_VOID, { minParams: 1 }),
      error: tbFn('toolbox/log', 'error', [T_TEXT, T_ANY_VALUE], T_VOID, { minParams: 1 }),
    },
  },
  'toolbox/ui': {
    path: 'toolbox/ui',
    exports: {
      UiNode: { kind: 'record', isPublic: true, type: T_UI_NODE },
      column: tbFn('toolbox/ui', 'column', [tList(T_UI_NODE)], T_UI_NODE),
      row: tbFn('toolbox/ui', 'row', [tList(T_UI_NODE)], T_UI_NODE),
      heading: tbFn('toolbox/ui', 'heading', [T_TEXT], T_UI_NODE),
      text: tbFn('toolbox/ui', 'text', [T_TEXT], T_UI_NODE),
      card: tbFn('toolbox/ui', 'card', [tList(T_UI_NODE)], T_UI_NODE),
      badge: tbFn('toolbox/ui', 'badge', [T_TEXT], T_UI_NODE),
      button: tbFn(
        'toolbox/ui',
        'button',
        [T_TEXT, { kind: 'fn', params: [], ret: T_VOID, isAsync: false }],
        T_UI_NODE,
      ),
      mount: tbFn('toolbox/ui', 'mount', [T_UI_NODE], T_VOID),
    },
  },
};

export function getToolboxModuleSignatures(): Map<string, ModuleSignature> {
  return new Map(Object.entries(TOOLBOX_SIGNATURES));
}
