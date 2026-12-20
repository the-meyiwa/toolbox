import type { AppPermission } from '@runtime/manifest';

export interface SdkMethodDoc {
  signature: string;
  permission?: AppPermission;
  description: string;
  example: string;
}

export interface SdkNamespaceDoc {
  namespace: string;
  summary: string;
  methods: SdkMethodDoc[];
}

export const SDK_DOCS: SdkNamespaceDoc[] = [
  {
    namespace: 'Toolbox.app',
    summary: 'Read-only identity and launch metadata for the running application instance.',
    methods: [
      {
        signature: 'Toolbox.app.{ id, name, version, instanceId, launchArgs }',
        description: 'Inspect manifest metadata and any arguments passed when opening a file or launching the app.',
        example: 'const openedFile = Toolbox.app.launchArgs?.filePath;',
      },
      {
        signature: 'Toolbox.assets[filename]: string',
        description: 'Read bundled extra project files (JSON, text, SVG, templates) packaged alongside your app.',
        example: "const cfg = JSON.parse(Toolbox.assets['config.json'] || '{}');",
      },
    ],
  },
  {
    namespace: 'Toolbox.lifecycle',
    summary: 'Coordinate initialization, suspension, resume, and async graceful close hooks.',
    methods: [
      {
        signature: 'Toolbox.lifecycle.ready(): void',
        description: 'Signals the host runtime that the application finished initializing.',
        example: 'Toolbox.lifecycle.ready();',
      },
      {
        signature: 'Toolbox.lifecycle.onSuspend(cb): () => void',
        description: 'Subscribe to suspend events triggered by the environment.',
        example: 'const off = Toolbox.lifecycle.onSuspend(() => pauseTimers());',
      },
      {
        signature: 'Toolbox.lifecycle.onResume(cb): () => void',
        description: 'Subscribe to resume events when the application returns to active state.',
        example: 'const off = Toolbox.lifecycle.onResume(() => syncState());',
      },
      {
        signature: 'Toolbox.lifecycle.onBeforeClose(cb): () => void',
        description: 'Run synchronous or async cleanup before the window closes (awaited up to 1.2s).',
        example: "Toolbox.lifecycle.onBeforeClose(async () => { await Toolbox.storage.set('draft', draft); });",
      },
    ],
  },
  {
    namespace: 'Toolbox.storage',
    summary: 'Isolated persistent key-value store strictly partitioned to your application ID.',
    methods: [
      {
        signature: 'Toolbox.storage.get<T>(key): Promise<T | null>',
        permission: 'storage',
        description: 'Read a JSON-serializable value from your private partition.',
        example: "const cfg = await Toolbox.storage.get('config');",
      },
      {
        signature: 'Toolbox.storage.set(key, value): Promise<void>',
        permission: 'storage',
        description: 'Persist a JSON-serializable value in your private partition (5 MB quota).',
        example: "await Toolbox.storage.set('config', { compact: true });",
      },
      {
        signature: 'Toolbox.storage.remove(key): Promise<void>',
        permission: 'storage',
        description: 'Delete a single key from your app partition.',
        example: "await Toolbox.storage.remove('draft');",
      },
      {
        signature: 'Toolbox.storage.keys(): Promise<string[]>',
        permission: 'storage',
        description: 'List all keys stored in this application partition.',
        example: 'const keys = await Toolbox.storage.keys();',
      },
      {
        signature: 'Toolbox.storage.clear(): Promise<void>',
        permission: 'storage',
        description: 'Clear all stored entries for this application.',
        example: 'await Toolbox.storage.clear();',
      },
      {
        signature: 'Toolbox.storage.usage(): Promise<AppStorageUsage>',
        permission: 'storage',
        description: 'Inspect current bytes used and quota limit for your partition.',
        example: 'const { usedBytes, quotaBytes } = await Toolbox.storage.usage();',
      },
    ],
  },
  {
    namespace: 'Toolbox.fs',
    summary: 'Virtual filesystem API: `/apps/<appId>/data` works with `storage`, while `/home` requires `fs:read`/`fs:write`.',
    methods: [
      {
        signature: 'Toolbox.fs.stat(path) / exists(path) / readdir(path)',
        permission: 'fs:read',
        description: 'Inspect metadata, existence, and directory contents in VFS.',
        example: "const files = await Toolbox.fs.readdir('/home/Documents');",
      },
      {
        signature: 'Toolbox.fs.readText(path) / readFile(path)',
        permission: 'fs:read',
        description: 'Read UTF-8 text or raw Uint8Array bytes from VFS.',
        example: "const md = await Toolbox.fs.readText('/home/Documents/Welcome.md');",
      },
      {
        signature: 'Toolbox.fs.mkdir(path, { recursive? }) / writeFile(path, data, mimeType?)',
        permission: 'fs:write',
        description: 'Create directories and write text or binary files in VFS.',
        example: "await Toolbox.fs.writeFile('/home/Documents/out.txt', 'Done');",
      },
      {
        signature: 'Toolbox.fs.rename(fromPath, toPath) / delete(path, { recursive? })',
        permission: 'fs:write',
        description: 'Rename/move or remove files and directories.',
        example: "await Toolbox.fs.rename('/home/Documents/a.txt', '/home/Documents/b.txt');",
      },
    ],
  },
  {
    namespace: 'Toolbox.window',
    summary: 'Control window metadata, bounds, and lifecycle through the host WindowManager.',
    methods: [
      {
        signature: 'Toolbox.window.setTitle(title): Promise<void>',
        permission: 'window:manage',
        description: 'Update the title shown in the centered window titlebar.',
        example: "await Toolbox.window.setTitle('Project · Ready');",
      },
      {
        signature: 'Toolbox.window.setBadge(badge?): Promise<void>',
        permission: 'window:manage',
        description: 'Set or clear a short badge label.',
        example: "await Toolbox.window.setBadge('3');",
      },
      {
        signature: 'Toolbox.window.requestAttention() / close() / getBounds()',
        permission: 'window:manage',
        description: 'Request user attention, close the window, or inspect current window bounds.',
        example: 'const bounds = await Toolbox.window.getBounds();',
      },
    ],
  },
  {
    namespace: 'Toolbox.menus',
    summary: 'Register application menus displayed in the desktop TopBar when your window is focused.',
    methods: [
      {
        signature: 'Toolbox.menus.setMenus(sections) / onAction(cb)',
        description: 'Publish top-bar menu sections and listen for menu item clicks.',
        example: "await Toolbox.menus.setMenus([{ id: 'file', label: 'File', items: [{ id: 'new', label: 'New' }] }]);",
      },
    ],
  },
  {
    namespace: 'Toolbox.worker',
    summary: 'Run your bundled `worker.js` script inside an isolated null-origin sandbox with no network access.',
    methods: [
      {
        signature: 'Toolbox.worker.run<T>(payload?, { timeoutMs? }): Promise<T>',
        description: 'Invoke the default function exported by `worker.js` with structured-clone payload.',
        example: 'const res = await Toolbox.worker.run({ items: [1, 2, 3] });',
      },
    ],
  },
  {
    namespace: 'Toolbox.dialogs',
    summary: 'Prompt or confirm actions safely from inside a sandboxed iframe.',
    methods: [
      {
        signature: 'Toolbox.dialogs.alert(msg) / confirm(msg) / prompt(msg, defaultVal?)',
        description: 'Display host-mediated alert, confirmation, or text prompt dialogs.',
        example: "const ok = await Toolbox.dialogs.confirm('Delete item?');",
      },
    ],
  },
  {
    namespace: 'Toolbox.theme',
    summary: 'React to light/dark theme switches automatically alongside injected `--tb-*` CSS variables.',
    methods: [
      {
        signature: 'Toolbox.theme.get() / onChange(cb)',
        description: 'Read current theme ("light" | "dark") and subscribe to changes.',
        example: 'Toolbox.theme.onChange((theme) => console.log(theme));',
      },
    ],
  },
  {
    namespace: 'Toolbox.notifications',
    summary: 'Deliver structured alerts to the Toolbox Notification Center.',
    methods: [
      {
        signature: 'Toolbox.notifications.send({ title, body?, level? }): Promise<void>',
        permission: 'notifications',
        description: 'Display a toast notification and record it in Notification Center history.',
        example: "await Toolbox.notifications.send({ title: 'Build finished' });",
      },
    ],
  },
  {
    namespace: 'Toolbox.clipboard',
    summary: 'Permission-gated text clipboard integration.',
    methods: [
      {
        signature: 'Toolbox.clipboard.readText() / writeText(text)',
        permission: 'clipboard:read',
        description: 'Read or write plain text via the OS clipboard.',
        example: "await Toolbox.clipboard.writeText('copied value');",
      },
    ],
  },
  {
    namespace: 'Toolbox.intents',
    summary: 'Inter-application communication with dynamic handler registration.',
    methods: [
      {
        signature: 'Toolbox.intents.onHandle(action, handler): () => void',
        permission: 'intents:receive',
        description: 'Dynamically register an action handler callable by other apps.',
        example: "Toolbox.intents.onHandle('format', (txt) => String(txt).trim());",
      },
      {
        signature: 'Toolbox.intents.dispatch(action, payload?, targetAppId?) / listHandlers(action)',
        permission: 'intents:send',
        description: 'Invoke a registered intent handler or discover available handlers.',
        example: "await Toolbox.intents.dispatch('inspect-json', { ok: true });",
      },
    ],
  },
  {
    namespace: 'Toolbox.net',
    summary: 'HTTPS network access strictly locked to manifest-declared origins (no redirects, 2 MB cap, 25s timeout).',
    methods: [
      {
        signature: 'Toolbox.net.fetch(url, init?): Promise<NetFetchResult>',
        permission: 'network',
        description: 'Perform a credential-free HTTPS request (`GET`/`POST`/`PUT`/`PATCH`/`DELETE`/`HEAD`) to an allowlisted origin.',
        example: "const res = await Toolbox.net.fetch('https://api.example.com/status');",
      },
    ],
  },
  {
    namespace: 'Toolbox.log',
    summary: 'Structured logging captured in Developer Studio Console and System Monitor.',
    methods: [
      {
        signature: 'Toolbox.log.info(msg, detail?) / warn(msg, detail?) / error(msg, detail?)',
        description: 'Emit structured logs visible in the Developer Studio Console.',
        example: "Toolbox.log.info('Loaded items', { count: 4 });",
      },
    ],
  },
];
