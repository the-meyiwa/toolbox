import type { ComponentType } from 'react';
import type { ToolboxSDK } from '@sdk/types';
import { validateAppManifest, type AppManifest } from './manifest';

export type NativeAppComponent = ComponentType<{ sdk: ToolboxSDK }>;
export type NativeAppLoader = () => Promise<{ default: NativeAppComponent }>;

const NATIVE_LOADERS = new Map<string, NativeAppLoader>();

export function registerNativeApp(appId: string, loader: NativeAppLoader): void {
  NATIVE_LOADERS.set(appId, loader);
}

export function getNativeAppLoader(appId: string): NativeAppLoader | undefined {
  return NATIVE_LOADERS.get(appId);
}

const TOOLBOX_DEV = {
  id: 'toolbox',
  name: 'Toolbox System',
  verified: true,
};

const RAW_SYSTEM_MANIFESTS = [
  {
    schemaVersion: 1,
    id: 'com.toolbox.files',
    name: 'File Manager',
    shortName: 'Files',
    version: '2.0.0',
    description: 'Browse, organize, inspect, import, and export files across the virtual filesystem.',
    class: 'system',
    category: 'files',
    developer: TOOLBOX_DEV,
    icon: { kind: 'builtin', name: 'folder' },
    runtime: { mode: 'native', entry: '@apps/file-manager', minSdkVersion: '1.0.0' },
    window: { defaultWidth: 840, defaultHeight: 540, minWidth: 520, minHeight: 360, resizable: true, maximizable: true, singleton: false },
    permissions: ['fs:read', 'fs:write', 'clipboard:write', 'notifications', 'intents:send', 'intents:receive', 'window:manage'],
    aliases: ['finder', 'explorer', 'folders', 'storage'],
    capabilities: [
      { id: 'files.manage', name: 'File Management', description: 'Browse, organize, inspect, import, and export files and folders.' },
    ],
    commands: [
      { id: 'files.open-home', label: 'Open Home Folder', description: 'Browse your home directory in File Manager', intentAction: 'open-directory' },
    ],
    fileAssociations: [{ extensions: ['.tbapp'], role: 'viewer' }],
    intents: { handles: [{ action: 'open-directory', description: 'Open directory path in File Manager' }] },
  },
  {
    schemaVersion: 1,
    id: 'com.toolbox.terminal',
    name: 'Terminal',
    shortName: 'Terminal',
    version: '2.0.0',
    description: 'Command interpreter for virtual filesystem operations, processes, and application control.',
    class: 'system',
    category: 'development',
    developer: TOOLBOX_DEV,
    icon: { kind: 'builtin', name: 'terminal' },
    runtime: { mode: 'native', entry: '@apps/terminal', minSdkVersion: '1.0.0' },
    window: { defaultWidth: 740, defaultHeight: 460, minWidth: 420, minHeight: 280, resizable: true, maximizable: true, singleton: false },
    permissions: ['fs:read', 'fs:write', 'clipboard:write', 'intents:send', 'system:processes'],
    aliases: ['shell', 'console', 'cli', 'bash'],
    capabilities: [
      { id: 'shell.execute', name: 'Command Shell', description: 'Execute workspace filesystem and process commands.' },
    ],
  },
  {
    schemaVersion: 1,
    id: 'com.toolbox.code',
    name: 'Code Editor',
    shortName: 'Code',
    version: '2.0.0',
    description: 'Full browser IDE with IntelliSense, integrated terminal, live preview, Git, and Toolbox filesystem support.',
    class: 'system',
    category: 'development',
    developer: TOOLBOX_DEV,
    icon: { kind: 'builtin', name: 'code' },
    runtime: { mode: 'native', entry: '@apps/code-editor', minSdkVersion: '1.0.0' },
    window: { defaultWidth: 1060, defaultHeight: 680, minWidth: 540, minHeight: 360, resizable: true, maximizable: true, singleton: false },
    permissions: ['fs:read', 'fs:write', 'clipboard:read', 'clipboard:write', 'notifications', 'intents:receive', 'window:manage'],
    aliases: ['ide', 'source', 'editor', 'playground', 'code-playground'],
    capabilities: [
      { id: 'code.edit', name: 'Code Editing', description: 'Edit, run, and preview source code files with syntax highlighting and terminal support.', inputTypes: ['.ts', '.tsx', '.js', '.jsx', '.py', '.json', '.css', '.html'] },
    ],
    commands: [
      { id: 'code.new-file', label: 'New Code File', description: 'Open Code Editor to create a source file' },
    ],
    fileAssociations: [
      { extensions: ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.py', '.c', '.cpp', '.java', '.sql', '.php', '.lua', '.json', '.css', '.html', '.svg', '.yaml', '.yml'], role: 'editor' },
    ],
    intents: { handles: [{ action: 'open-file', description: 'Open source file in Code Editor' }] },
  },
  {
    schemaVersion: 1,
    id: 'com.toolbox.text',
    name: 'Text Editor',
    shortName: 'Text',
    version: '2.0.0',
    description: 'Clean document and Markdown editor with live outline and word statistics.',
    class: 'system',
    category: 'productivity',
    developer: TOOLBOX_DEV,
    icon: { kind: 'builtin', name: 'text' },
    runtime: { mode: 'native', entry: '@apps/text-editor', minSdkVersion: '1.0.0' },
    window: { defaultWidth: 720, defaultHeight: 520, minWidth: 420, minHeight: 300, resizable: true, maximizable: true, singleton: false },
    permissions: ['fs:read', 'fs:write', 'clipboard:read', 'clipboard:write', 'notifications', 'intents:receive', 'window:manage'],
    aliases: ['notes', 'markdown', 'writer', 'notepad'],
    capabilities: [
      { id: 'document.edit', name: 'Document Editing', description: 'Write and edit plain text and Markdown documents.', inputTypes: ['.md', '.txt', '.csv'] },
    ],
    commands: [
      { id: 'text.new-doc', label: 'New Text Document', description: 'Create a new document in Text Editor' },
    ],
    fileAssociations: [{ extensions: ['.md', '.markdown', '.txt', '.log', '.csv'], role: 'editor' }],
    intents: { handles: [{ action: 'open-file', description: 'Open text document in Text Editor' }] },
  },
  {
    schemaVersion: 1,
    id: 'com.toolbox.calculator',
    name: 'Calculator',
    shortName: 'Calculator',
    version: '2.0.0',
    description: 'Precision expression evaluator, scientific math, and programmer bit modes.',
    class: 'system',
    category: 'utilities',
    developer: TOOLBOX_DEV,
    icon: { kind: 'builtin', name: 'calculator' },
    runtime: { mode: 'native', entry: '@apps/calculator', minSdkVersion: '1.0.0' },
    window: { defaultWidth: 390, defaultHeight: 520, minWidth: 320, minHeight: 420, resizable: true, maximizable: true, singleton: false },
    permissions: ['storage', 'clipboard:write', 'intents:receive'],
    aliases: ['calc', 'math', 'scientific'],
    capabilities: [
      { id: 'math.evaluate', name: 'Mathematical Computation', description: 'Evaluate arithmetic, scientific, and programmer expressions.' },
    ],
    commands: [
      { id: 'calc.open', label: 'Evaluate Expression', description: 'Open Calculator to compute expressions', intentAction: 'calculate' },
    ],
    intents: { handles: [{ action: 'calculate', description: 'Evaluate a mathematical expression' }] },
  },
  {
    schemaVersion: 1,
    id: 'com.toolbox.apps',
    name: 'Tools Manager',
    shortName: 'Tools',
    version: '2.0.0',
    description: 'Manage installed System, Community, and Private tools, permissions, Store catalog, and updates.',
    class: 'system',
    category: 'system',
    developer: TOOLBOX_DEV,
    icon: { kind: 'builtin', name: 'apps' },
    runtime: { mode: 'native', entry: '@apps/app-manager', minSdkVersion: '1.0.0' },
    window: { defaultWidth: 840, defaultHeight: 560, minWidth: 540, minHeight: 360, resizable: true, maximizable: true, singleton: true },
    permissions: ['system:apps', 'fs:read', 'notifications', 'window:manage', 'intents:receive'],
    aliases: ['store', 'catalog', 'packages', 'plugins'],
    capabilities: [
      { id: 'apps.manage', name: 'Application Management', description: 'Install, uninstall, inspect, and configure Toolbox tools and engines.' },
    ],
    commands: [
      { id: 'apps.open-store', label: 'Open Tools Store', description: 'Browse available Toolbox applications', intentAction: 'open-store' },
    ],
    intents: {
      handles: [
        { action: 'inspect-app', description: 'Inspect an installed tool in Tools Manager' },
        { action: 'open-store', description: 'Open the Toolbox Store catalog in Tools Manager' },
      ],
    },
  },
  {
    schemaVersion: 1,
    id: 'com.toolbox.studio',
    name: 'Developer Studio',
    shortName: 'Dev Studio',
    version: '2.0.0',
    description: 'Create, edit, preview, debug, package, and publish Toolbox applications.',
    class: 'system',
    category: 'development',
    developer: TOOLBOX_DEV,
    icon: { kind: 'builtin', name: 'studio' },
    runtime: { mode: 'native', entry: '@apps/developer-studio', minSdkVersion: '1.0.0' },
    window: { defaultWidth: 980, defaultHeight: 640, minWidth: 640, minHeight: 440, resizable: true, maximizable: true, singleton: true },
    permissions: ['system:apps', 'fs:read', 'fs:write', 'storage', 'notifications', 'clipboard:write'],
    aliases: ['studio', 'sdk', 'builder', 'ide'],
    capabilities: [
      { id: 'apps.develop', name: 'Application Development', description: 'Build, preview, validate, and package Toolbox applications.' },
    ],
  },
  {
    schemaVersion: 1,
    id: 'com.toolbox.environments',
    name: 'Development Environments',
    shortName: 'Environments',
    version: '2.0.0',
    description: 'Create, start, stop, and inspect isolated Linux development environments.',
    class: 'system',
    category: 'development',
    developer: TOOLBOX_DEV,
    icon: { kind: 'builtin', name: 'hardDrive' },
    runtime: { mode: 'native', entry: '@apps/environments', minSdkVersion: '1.0.0' },
    window: { defaultWidth: 820, defaultHeight: 560, minWidth: 520, minHeight: 380, resizable: true, maximizable: true, singleton: true },
    permissions: ['system:processes', 'notifications', 'system:apps'],
  },
  {
    schemaVersion: 1,
    id: 'com.toolbox.monitor',
    name: 'System Monitor',
    shortName: 'Monitor',
    version: '2.0.0',
    description: 'Inspect running application processes, RPC throughput, logs, and storage partitions.',
    class: 'system',
    category: 'system',
    developer: TOOLBOX_DEV,
    icon: { kind: 'builtin', name: 'monitor' },
    runtime: { mode: 'native', entry: '@apps/system-monitor', minSdkVersion: '1.0.0' },
    window: { defaultWidth: 780, defaultHeight: 500, minWidth: 500, minHeight: 340, resizable: true, maximizable: true, singleton: true },
    permissions: ['system:processes', 'system:apps', 'window:manage'],
  },
  {
    schemaVersion: 1,
    id: 'com.toolbox.assistant',
    name: 'Assistant',
    shortName: 'Assistant',
    version: '2.0.0',
    description: 'AI desktop assistant with streaming responses, tool calling, workspace awareness, and permission-checked actions.',
    class: 'system',
    category: 'assistant',
    developer: TOOLBOX_DEV,
    icon: { kind: 'builtin', name: 'assistant' },
    runtime: { mode: 'native', entry: '@apps/assistant', minSdkVersion: '1.0.0' },
    window: { defaultWidth: 840, defaultHeight: 620, minWidth: 400, minHeight: 420, resizable: true, maximizable: true, singleton: false },
    permissions: ['fs:read', 'fs:write', 'intents:send', 'intents:receive', 'notifications', 'storage', 'system:apps', 'system:processes'],
    aliases: ['ai', 'chat', 'copilot'],
    capabilities: [
      { id: 'ai.assist', name: 'Intelligent Assistance', description: 'Orchestrate Toolbox apps, files, and workflows conversationally.' },
    ],
    commands: [
      { id: 'assistant.ask', label: 'Ask Assistant', description: 'Start a conversation with Toolbox Assistant', intentAction: 'ask-assistant' },
    ],
    intents: { handles: [{ action: 'ask-assistant', description: 'Send a prompt to the Assistant system app' }] },
  },
  {
    schemaVersion: 1,
    id: 'com.toolbox.settings',
    name: 'Settings',
    shortName: 'Settings',
    version: '2.0.0',
    description: 'Configure appearance, workspaces, app permissions, storage, and developer accounts.',
    class: 'system',
    category: 'system',
    developer: TOOLBOX_DEV,
    icon: { kind: 'builtin', name: 'settings' },
    runtime: { mode: 'native', entry: '@apps/settings', minSdkVersion: '1.0.0' },
    window: { defaultWidth: 800, defaultHeight: 560, minWidth: 520, minHeight: 380, resizable: true, maximizable: true, singleton: true },
    permissions: ['system:settings', 'system:apps', 'notifications'],
    aliases: ['preferences', 'config', 'theme'],
    capabilities: [
      { id: 'system.configure', name: 'System Preferences', description: 'Configure appearance, desktop, shortcuts, permissions, and account settings.' },
    ],
  },
  {
    schemaVersion: 1,
    id: 'com.toolbox.about',
    name: 'About Toolbox',
    shortName: 'About',
    version: '2.0.0',
    description: 'Version and identity information for Toolbox.',
    class: 'system',
    category: 'system',
    developer: TOOLBOX_DEV,
    icon: { kind: 'builtin', name: 'info' },
    runtime: { mode: 'native', entry: '@apps/about', minSdkVersion: '1.0.0' },
    window: { defaultWidth: 308, defaultHeight: 396, minWidth: 308, minHeight: 396, resizable: false, maximizable: false, singleton: true },
    permissions: [],
  },
] as const;

export const SYSTEM_APP_MANIFESTS: AppManifest[] = RAW_SYSTEM_MANIFESTS.map((raw) =>
  validateAppManifest(raw, { allowSystem: true }),
);
