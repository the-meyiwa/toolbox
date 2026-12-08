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
    namespace: 'Toolbox.lifecycle',
    summary: 'Coordinate application initialization, background suspension, resume, and graceful close hooks.',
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
        signature: 'Toolbox.storage.keys(): Promise<string[]>',
        permission: 'storage',
        description: 'List all keys stored in this application partition.',
        example: 'const keys = await Toolbox.storage.keys();',
      },
    ],
  },
  {
    namespace: 'Toolbox.fs',
    summary: 'Virtual filesystem API enforcing /apps/<appId>/data and explicit /home permissions.',
    methods: [
      {
        signature: 'Toolbox.fs.readdir(path): Promise<VfsStat[]>',
        permission: 'fs:read',
        description: 'List directory contents under /home, /tmp, or your private app directory.',
        example: "const files = await Toolbox.fs.readdir('/home/Documents');",
      },
      {
        signature: 'Toolbox.fs.readText(path): Promise<string>',
        permission: 'fs:read',
        description: 'Read UTF-8 text from an accessible VFS path.',
        example: "const md = await Toolbox.fs.readText('/home/Documents/Welcome.md');",
      },
      {
        signature: 'Toolbox.fs.writeFile(path, data, mimeType?): Promise<VfsStat>',
        permission: 'fs:write',
        description: 'Create or update a file in VFS.',
        example: "await Toolbox.fs.writeFile('/home/Documents/out.txt', 'Done');",
      },
    ],
  },
  {
    namespace: 'Toolbox.window',
    summary: 'Control your window metadata and bounds through the host WindowManager.',
    methods: [
      {
        signature: 'Toolbox.window.setTitle(title): Promise<void>',
        permission: 'window:manage',
        description: 'Update the title shown in the window frame.',
        example: "await Toolbox.window.setTitle('Project · Ready');",
      },
      {
        signature: 'Toolbox.window.setBadge(badge?): Promise<void>',
        permission: 'window:manage',
        description: 'Set or clear a short badge label in the titlebar.',
        example: "await Toolbox.window.setBadge('3');",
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
        signature: 'Toolbox.clipboard.readText(): Promise<string>',
        permission: 'clipboard:read',
        description: 'Read plain text from clipboard.',
        example: 'const text = await Toolbox.clipboard.readText();',
      },
      {
        signature: 'Toolbox.clipboard.writeText(text): Promise<void>',
        permission: 'clipboard:write',
        description: 'Copy plain text to the clipboard.',
        example: "await Toolbox.clipboard.writeText('copied value');",
      },
    ],
  },
  {
    namespace: 'Toolbox.intents',
    summary: 'Inter-application communication without tight coupling.',
    methods: [
      {
        signature: 'Toolbox.intents.onHandle(action, handler): () => void',
        permission: 'intents:receive',
        description: 'Register an action handler callable by other apps.',
        example: "Toolbox.intents.onHandle('format', (txt) => String(txt).trim());",
      },
      {
        signature: 'Toolbox.intents.dispatch(action, payload?, targetAppId?): Promise<unknown>',
        permission: 'intents:send',
        description: 'Invoke a registered intent handler in another application.',
        example: "await Toolbox.intents.dispatch('inspect-json', { ok: true });",
      },
    ],
  },
  {
    namespace: 'Toolbox.net',
    summary: 'HTTPS network access restricted strictly to manifest-declared origins.',
    methods: [
      {
        signature: 'Toolbox.net.fetch(url, init?): Promise<NetFetchResult>',
        permission: 'network',
        description: 'Perform a credential-free HTTPS request to an allowlisted origin.',
        example: "const res = await Toolbox.net.fetch('https://api.example.com/status');",
      },
    ],
  },
];
