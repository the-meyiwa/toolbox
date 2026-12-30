import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Button, Dialog, FileTypeIcon, Icon, Input, SelectMenu } from '@design/index';
import { AppIconView } from '@shell/AppIconView';
import type { HostBridge } from '@runtime/bridge/host-bridge';
import { SandboxFrame } from '@runtime/hosts/iframe-host';
import { AppWorkerRunner } from '@runtime/hosts/worker-host';
import {
  ALL_PERMISSIONS,
  MAX_SOURCE_BYTES,
  SYSTEM_ONLY_PERMISSIONS,
  sanitizeAppSvg,
  validateAppManifest,
  validateAppSource,
  type AppCategory,
  type AppClass,
  type AppManifest,
  type AppPermission,
  type AppSourceBundle,
  type InstalledAppRecord,
} from '@runtime/manifest';
import { parseAppPackage, serializeAppPackage } from '@runtime/packaging';
import { PERMISSION_META } from '@runtime/permissions';
import { SDK_DOCS } from '@sdk/docs';
import { SDK_TEMPLATES } from '@sdk/templates';
import type { RuntimeLogRecord, ToolboxSDK } from '@sdk/types';
import { downloadTextFile, formatBytes } from '../shared/format';
import { DeveloperPluginsStoreView } from '../shared/DeveloperPluginsStoreView';
import { useOptionalStore } from '../shared/useExternalStore';
import { CodeMirrorPane } from '../code-editor/CodeMirrorPane';
import { EnvironmentPreviewPanel } from './EnvironmentPreviewPanel';
import { LoomWorkspacePanel } from './LoomWorkspacePanel';
import { ReleasePublishPanel } from './ReleasePublishPanel';
import type { WorkerFactory } from '../../../packages/lang-language-service';
import type { RegistryProvider } from '../../../packages/lang-registry/provider';

type EditorTab =
  | 'html'
  | 'css'
  | 'js'
  | 'worker'
  | 'files'
  | 'manifest'
  | 'plugins'
  | 'env-preview'
  | 'docs'
  | 'publish';
type ConsoleFilter = 'all' | 'info' | 'warn' | 'error';

const DEVELOPER_PERMISSIONS = [...ALL_PERMISSIONS].filter((p) => !SYSTEM_ONLY_PERMISSIONS.has(p));
const STUDIO_CATEGORIES: AppCategory[] = [
  'utilities',
  'productivity',
  'development',
  'files',
  'media',
  'communication',
  'experiments',
];
const STARTER_WORKER_SOURCE = `async (payload) => {\n  const n = Number(payload && payload.value ? payload.value : 0);\n  return { doubled: n * 2, processedAt: new Date().toISOString() };\n}`;

const SVG_ICON_PRESETS: Array<{ label: string; svg: string }> = [
  {
    label: 'Cube',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/></svg>',
  },
  {
    label: 'Spark',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 3l2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4L12 3z"/></svg>',
  },
  {
    label: 'Code',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/></svg>',
  },
  {
    label: 'Chart',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 19h16M7 16v-5M12 16V8M17 16v-9"/></svg>',
  },
];

function bumpSemver(raw: string, part: 'patch' | 'minor' | 'major'): string {
  const m = raw.trim().match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) return '1.0.1';
  const major = Number(m[1]);
  const minor = Number(m[2]);
  const patch = Number(m[3]);
  if (part === 'major') return `${major + 1}.0.0`;
  if (part === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

interface PreviewState {
  manifest: AppManifest;
  source: AppSourceBundle;
  bridge: HostBridge;
  dispose: () => void;
  reloadKey: number;
}

export default function DeveloperStudioApp({
  sdk,
  loomWorkerFactory,
  loomRegistryProvider,
}: {
  sdk: ToolboxSDK;
  loomWorkerFactory?: WorkerFactory;
  loomRegistryProvider?: RegistryProvider;
}) {
  const initialTemplate = SDK_TEMPLATES[0]!;
  const registryState = useOptionalStore(
    sdk.system?.registry?.store,
    {} as Record<string, InstalledAppRecord>,
  );
  const marketplaceState = useOptionalStore(sdk.system?.marketplace?.store, {
    listings: {},
    offline: false,
    lastSyncedAt: null,
    etag: null,
  });
  const authState = useOptionalStore(sdk.system?.auth?.store, {
    status: 'guest' as const,
    configured: false,
    user: null,
    error: null,
  });
  const entitlementsState = useOptionalStore(
    sdk.system?.entitlements?.store,
    sdk.system?.entitlements?.store.getState() ?? {
      user: { accountId: null, authenticated: false, cloudSyncEnabled: false, cloudQuotaBytes: 0 },
      developer: {
        registered: false,
        developerId: null,
        publisherName: null,
        verified: false,
        subscriptionStatus: 'none' as const,
        currentPeriodEnd: null,
      },
      syncedAt: null,
      source: 'local-default' as const,
    },
  );
  const hasDeveloperAccess = useMemo(() => {
    void entitlementsState;
    if (!sdk.system?.entitlements) return true;
    return sdk.system.entitlements.can('dev.studio.local');
  }, [entitlementsState, sdk.system?.entitlements]);

  const [studioMode, setStudioMode] = useState<'web' | 'loom'>(() =>
    sdk.app.launchArgs?.mode === 'loom' ? 'loom' : 'web',
  );
  const [loadedLoomProject, setLoadedLoomProject] = useState<{
    slug: string;
    files: Record<string, string>;
    nonce: number;
  } | null>(null);
  const [loomBundle, setLoomBundle] = useState<{
    manifest: AppManifest;
    source: AppSourceBundle;
    tbappJson?: string;
    totalBytes: number;
  } | null>(null);
  const [loomTestSummary, setLoomTestSummary] = useState<{
    passed: number;
    failed: number;
    total: number;
  } | null>(null);
  const [loomReleaseOpen, setLoomReleaseOpen] = useState(false);
  const [lastExportHash, setLastExportHash] = useState<string | null>(null);

  const [tab, setTab] = useState<EditorTab>('html');
  const [theme, setTheme] = useState<'light' | 'dark'>(() => sdk.theme.get());
  const [selectedTemplateId, setSelectedTemplateId] = useState(initialTemplate.id);

  // Draft manifest fields
  const [appId, setAppId] = useState('dev.local.starter');
  const [appName, setAppName] = useState(initialTemplate.name);
  const [shortName, setShortName] = useState('Starter');
  const [version, setVersion] = useState('1.0.0');
  const [description, setDescription] = useState(initialTemplate.description);
  const [appClass, setAppClass] = useState<Exclude<AppClass, 'system'>>('developer');
  const [category, setCategory] = useState<AppCategory>(initialTemplate.category);
  const [permissions, setPermissions] = useState<AppPermission[]>(initialTemplate.permissions);
  const [networkOriginsText, setNetworkOriginsText] = useState('');
  const [intentsText, setIntentsText] = useState('');
  const [svgIcon, setSvgIcon] = useState(initialTemplate.svgIcon);
  const [defaultWidth, setDefaultWidth] = useState(640);
  const [defaultHeight, setDefaultHeight] = useState(440);
  const [minWidth, setMinWidth] = useState(320);
  const [minHeight, setMinHeight] = useState(220);
  const [resizable, setResizable] = useState(true);
  const [maximizable, setMaximizable] = useState(true);
  const [singleton, setSingleton] = useState(false);
  const [fileAssocExts, setFileAssocExts] = useState('');
  const [fileAssocRole, setFileAssocRole] = useState<'viewer' | 'editor'>('viewer');

  // Source bundle + multi-file assets
  const [html, setHtml] = useState(initialTemplate.source.html);
  const [css, setCss] = useState(initialTemplate.source.css);
  const [js, setJs] = useState(initialTemplate.source.js);
  const [workerJs, setWorkerJs] = useState(initialTemplate.source.workerJs || '');
  const [extraFiles, setExtraFiles] = useState<Record<string, string>>({});
  const [activeExtraFile, setActiveExtraFile] = useState<string | null>(null);
  const [newFileName, setNewFileName] = useState('');
  const [workerPayload, setWorkerPayload] = useState('{"value": 21}');
  const [workerOutput, setWorkerOutput] = useState<string | null>(null);
  const [workerRunning, setWorkerRunning] = useState(false);

  // Preview + console state
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewMeta, setPreviewMeta] = useState<{ title?: string; badge?: string; attention?: boolean }>({});
  const [autoReload, setAutoReload] = useState(false);
  const [consoleFilter, setConsoleFilter] = useState<ConsoleFilter>('all');
  const logs = useOptionalStore(preview?.bridge.logsStore, [] as RuntimeLogRecord[]);

  // Docs search & Project I/O
  const [docsQuery, setDocsQuery] = useState('');
  const [projectSlug, setProjectSlug] = useState('starter-app');
  const [savedProjects, setSavedProjects] = useState<string[]>([]);
  const [loadModalOpen, setLoadModalOpen] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [deleteProjectSlug, setDeleteProjectSlug] = useState<string | null>(null);
  const [changelog, setChangelog] = useState('Initial release');
  const [studioStatus, setStudioStatus] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const developerIdentity = useMemo(() => {
    const user = authState.user;
    if (user?.userId) {
      return {
        id: user.userId.slice(0, 32),
        name: (user.displayName || user.email.split('@')[0] || 'Workspace Developer').slice(0, 48),
      };
    }
    return { id: 'local', name: 'Workspace Developer' };
  }, [authState.user]);

  const safeSvgPreview = useMemo(() => {
    try {
      return sanitizeAppSvg(svgIcon);
    } catch {
      return null;
    }
  }, [svgIcon]);

  const draftValidation = useMemo(() => {
    const networkAllowlist = networkOriginsText
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const parsedAssoc = fileAssocExts
      .split(/[\s,]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
      .map((ext) => (ext.startsWith('.') ? ext : `.${ext}`));

    const parsedIntents = intentsText
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((action) => ({
        action,
        description: `Handled by ${appName.trim() || appId.trim()}`,
      }));

    const cleanWorkerJs = workerJs.trim() ? workerJs : undefined;
    const winDefaultW = Math.max(240, Number(defaultWidth) || 640);
    const winDefaultH = Math.max(180, Number(defaultHeight) || 440);
    const winMinW = Math.max(200, Math.min(winDefaultW, Number(minWidth) || 320));
    const winMinH = Math.max(150, Math.min(winDefaultH, Number(minHeight) || 220));

    const candidate = {
      schemaVersion: 1,
      id: appId.trim(),
      name: appName.trim(),
      shortName: shortName.trim() || appName.trim(),
      version: version.trim(),
      description: description.trim(),
      class: appClass,
      category,
      developer: developerIdentity,
      icon: { kind: 'svg', svg: svgIcon },
      runtime: {
        mode: 'sandbox-iframe',
        entry: 'index.html',
        workerEntry: cleanWorkerJs ? 'worker.js' : undefined,
        minSdkVersion: '1.0.0',
      },
      window: {
        defaultWidth: winDefaultW,
        defaultHeight: winDefaultH,
        minWidth: winMinW,
        minHeight: winMinH,
        resizable,
        maximizable,
        singleton,
      },
      permissions,
      networkAllowlist: permissions.includes('network') ? networkAllowlist : undefined,
      fileAssociations:
        parsedAssoc.length > 0 ? [{ extensions: parsedAssoc, role: fileAssocRole }] : undefined,
      intents: parsedIntents.length > 0 ? { handles: parsedIntents } : undefined,
    };

    try {
      if (candidate.id.startsWith('com.toolbox.')) {
        throw new Error('Built-in "com.toolbox.*" identifiers are reserved for System Applications.');
      }
      const manifest = validateAppManifest(candidate, { allowSystem: false });
      const source = validateAppSource({
        html,
        css,
        js,
        workerJs: cleanWorkerJs,
        files: Object.keys(extraFiles).length > 0 ? extraFiles : undefined,
      });
      const extraBytes = Object.values(source.files || {}).reduce(
        (sum, content) => sum + new TextEncoder().encode(content).byteLength,
        0,
      );
      const totalBytes =
        new TextEncoder().encode(`${source.html}${source.css}${source.js}${source.workerJs || ''}`)
          .byteLength + extraBytes;
      return { ok: true as const, manifest, source, totalBytes };
    } catch (err) {
      const extraBytes = Object.values(extraFiles).reduce(
        (sum, content) => sum + new TextEncoder().encode(content).byteLength,
        0,
      );
      const rawBytes =
        new TextEncoder().encode(`${html}${css}${js}${workerJs}`).byteLength + extraBytes;
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : 'Invalid application draft.',
        totalBytes: rawBytes,
      };
    }
  }, [
    appClass,
    appId,
    appName,
    category,
    css,
    defaultHeight,
    defaultWidth,
    description,
    developerIdentity,
    extraFiles,
    fileAssocExts,
    fileAssocRole,
    html,
    intentsText,
    js,
    maximizable,
    minHeight,
    minWidth,
    networkOriginsText,
    permissions,
    resizable,
    shortName,
    singleton,
    svgIcon,
    version,
    workerJs,
  ]);

  const draftValidationRef = useRef(draftValidation);
  draftValidationRef.current = draftValidation;

  const launchCustomPreview = useCallback(
    (manifest: AppManifest, source: AppSourceBundle) => {
      if (!sdk.system?.createPreviewBridge) {
        setPreviewError('Preview bridge is unavailable.');
        return;
      }
      setPreviewMeta({ title: manifest.name, badge: 'Loom', attention: false });
      setPreview((prev) => {
        prev?.dispose();
        const created = sdk.system!.createPreviewBridge!(manifest, {
          source,
          onWindowMeta: (meta) => setPreviewMeta((cur) => ({ ...cur, ...meta })),
        });
        return {
          manifest,
          source,
          bridge: created.bridge,
          dispose: created.dispose,
          reloadKey: (prev?.reloadKey || 0) + 1,
        };
      });
      setPreviewError(null);
    },
    [sdk.system],
  );

  const handleInstallLoomBundle = useCallback(async () => {
    if (!loomBundle) return;
    try {
      const existing = Boolean(registryState[loomBundle.manifest.id]);
      if (existing && sdk.system?.updatePackage) {
        await sdk.system.updatePackage(
          loomBundle.manifest.id,
          loomBundle.manifest,
          loomBundle.source,
          { installSource: 'developer-studio' },
        );
      } else if (sdk.system?.installPackage) {
        await sdk.system.installPackage(loomBundle.manifest, loomBundle.source, {
          installSource: 'developer-studio',
        });
      }
      setStudioStatus(
        `${existing ? 'Updated' : 'Installed'} Loom app ${loomBundle.manifest.name} v${loomBundle.manifest.version} locally.`,
      );
      await sdk.notifications.send({
        title: `${existing ? 'Updated' : 'Installed'} ${loomBundle.manifest.name}`,
        body: 'Launch it from Application Launcher to run inside its desktop window.',
      });
    } catch (err) {
      setStudioStatus(`Install failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }
  }, [loomBundle, registryState, sdk.notifications, sdk.system]);

  const handleExportLoomBundle = useCallback(async () => {
    if (!loomBundle) return;
    try {
      const serialized =
        loomBundle.tbappJson ??
        (await serializeAppPackage(loomBundle.manifest, loomBundle.source));
      try {
        const parsed = JSON.parse(serialized) as { integrity?: string };
        if (parsed.integrity) setLastExportHash(parsed.integrity);
      } catch {
        // ignore hash display parse error
      }
      const filename = `${loomBundle.manifest.id}-${loomBundle.manifest.version}.tbapp`;
      const slug = projectSlug.trim().replace(/[^a-zA-Z0-9._-]/g, '-') || 'loom-project';
      const outPath = `/home/Projects/${slug}/${filename}`;
      await sdk.fs.mkdir(`/home/Projects/${slug}`, { recursive: true });
      await sdk.fs.writeFile(outPath, serialized, 'application/json');
      downloadTextFile(filename, serialized);
      setStudioStatus(`Exported Loom .tbapp package to ${outPath}`);
    } catch (err) {
      setStudioStatus(`Export failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }
  }, [loomBundle, projectSlug, sdk.fs]);

  const runPreview = useCallback(() => {
    const validation = draftValidationRef.current;
    if (!validation.ok) {
      setPreviewError(validation.error);
      return;
    }
    if (!sdk.system?.createPreviewBridge) {
      setPreviewError('Preview bridge is unavailable.');
      return;
    }
    setPreviewMeta({ title: validation.manifest.name, badge: undefined, attention: false });
    setPreview((prev) => {
      prev?.dispose();
      const created = sdk.system!.createPreviewBridge!(validation.manifest, {
        source: validation.source,
        onWindowMeta: (meta) => setPreviewMeta((cur) => ({ ...cur, ...meta })),
      });
      return {
        manifest: validation.manifest,
        source: validation.source,
        bridge: created.bridge,
        dispose: created.dispose,
        reloadKey: (prev?.reloadKey || 0) + 1,
      };
    });
    setPreviewError(null);
  }, [sdk.system]);

  const loadFromManifestAndSource = useCallback(
    (manifest: AppManifest, source: AppSourceBundle, slugHint?: string) => {
      setAppId(manifest.id);
      setAppName(manifest.name);
      setShortName(manifest.shortName);
      setVersion(manifest.version);
      setDescription(manifest.description);
      setCategory(manifest.category);
      setAppClass(
        manifest.class === 'store' || manifest.class === 'community'
          ? 'store'
          : manifest.class === 'private'
            ? 'private'
            : 'developer',
      );
      setPermissions([...manifest.permissions]);
      setNetworkOriginsText((manifest.networkAllowlist || []).join('\n'));
      setIntentsText((manifest.intents?.handles || []).map((h) => h.action).join(', '));
      if (manifest.icon.kind === 'svg') setSvgIcon(manifest.icon.svg);
      if (manifest.window) {
        setDefaultWidth(manifest.window.defaultWidth);
        setDefaultHeight(manifest.window.defaultHeight);
        setMinWidth(manifest.window.minWidth);
        setMinHeight(manifest.window.minHeight);
        setResizable(manifest.window.resizable !== false);
        setMaximizable(manifest.window.maximizable !== false);
        setSingleton(Boolean(manifest.window.singleton));
      }
      const firstAssoc = manifest.fileAssociations?.[0];
      setFileAssocExts(firstAssoc ? firstAssoc.extensions.join(', ') : '');
      setFileAssocRole(firstAssoc?.role === 'editor' ? 'editor' : 'viewer');
      setHtml(source.html || '');
      setCss(source.css || '');
      setJs(source.js || '');
      setWorkerJs(source.workerJs || '');
      const files = source.files ? { ...source.files } : {};
      setExtraFiles(files);
      setActiveExtraFile(Object.keys(files)[0] ?? null);
      setWorkerOutput(null);
      if (slugHint) setProjectSlug(slugHint);
    },
    [],
  );

  // Load app requested via launchArgs (e.g. from Store "Open in Developer Studio")
  useEffect(() => {
    const loadAppId =
      typeof sdk.app.launchArgs?.loadAppId === 'string' ? sdk.app.launchArgs.loadAppId : '';
    if (!loadAppId) return;
    const listing = sdk.system?.marketplace?.get(loadAppId);
    const installed = sdk.system?.registry?.get(loadAppId);
    const targetManifest = listing?.manifest || installed?.manifest;
    const targetSource = listing?.source || installed?.source;
    if (targetManifest && targetSource && !targetManifest.runtime.entry.startsWith('rebirth-store:')) {
      loadFromManifestAndSource(
        targetManifest,
        targetSource,
        targetManifest.id.replace(/[^a-zA-Z0-9._-]/g, '-'),
      );
      setStudioStatus(`Loaded ${targetManifest.name} into Developer Studio.`);
      setTimeout(() => runPreview(), 40);
    }
    // Run once on mount if launchArgs specified loadAppId
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!hasDeveloperAccess) return;
    runPreview();
    return () => {
      setPreview((prev) => {
        prev?.dispose();
        return null;
      });
    };
    // Initial preview boot once on mount / authorization
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasDeveloperAccess]);

  // Optional debounced auto-reload when source changes
  useEffect(() => {
    if (!autoReload || !draftValidation.ok) return;
    const timer = window.setTimeout(() => {
      runPreview();
    }, 650);
    return () => window.clearTimeout(timer);
  }, [autoReload, css, draftValidation.ok, extraFiles, html, js, runPreview, workerJs]);

  const menuActionRef = useRef<(actionId: string) => void>(() => {});

  useEffect(() => {
    void sdk.menus
      .setMenus([
        {
          id: 'project',
          label: 'Project',
          items: [
            { id: 'studio:save', label: 'Save Project', shortcut: 'Ctrl+S' },
            { id: 'studio:open', label: 'Open Project...' },
            { id: 'studio:import-pkg', label: 'Import .tbapp Package...' },
            { id: 'studio:reload-preview', label: 'Run / Reload Preview', separator: true },
            { id: 'studio:install', label: 'Package & Install' },
          ],
        },
      ])
      .catch(() => {});
    const offMenu = sdk.menus.onAction((id) => menuActionRef.current(id));
    const offTheme = sdk.theme.onChange(setTheme);
    sdk.lifecycle.ready();
    return () => {
      offMenu();
      offTheme();
    };
  }, [sdk]);

  const runWorkerTest = async () => {
    if (!workerJs.trim()) {
      setWorkerOutput('Enter a Worker function before running a test.');
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(workerPayload);
    } catch {
      setWorkerOutput('Test payload must be valid JSON.');
      return;
    }
    const runner = new AppWorkerRunner(workerJs);
    setWorkerRunning(true);
    try {
      const res = await runner.run(parsed, { timeoutMs: 5000 });
      setWorkerOutput(JSON.stringify(res, null, 2));
      preview?.bridge.addLog('info', 'Worker task completed', res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Worker execution failed.';
      setWorkerOutput(`Error: ${msg}`);
      preview?.bridge.addLog('error', 'Worker task failed', msg);
    } finally {
      runner.terminate();
      setWorkerRunning(false);
    }
  };

  const applyTemplate = (templateId: string) => {
    const tpl = SDK_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    setSelectedTemplateId(tpl.id);
    setAppId(`dev.local.${tpl.id.replace(/[^a-z0-9-]/g, '-')}`);
    setAppName(tpl.name);
    setShortName(tpl.name.slice(0, 14));
    setVersion('1.0.0');
    setDescription(tpl.description);
    setCategory(tpl.category);
    setPermissions([...tpl.permissions]);
    setNetworkOriginsText('');
    setIntentsText(tpl.id === 'json-inspector' ? 'inspect-json' : '');
    setSvgIcon(tpl.svgIcon);
    setHtml(tpl.source.html);
    setCss(tpl.source.css);
    setJs(tpl.source.js);
    setWorkerJs(tpl.source.workerJs || '');
    setExtraFiles({});
    setActiveExtraFile(null);
    setWorkerOutput(null);
    setDefaultWidth(640);
    setDefaultHeight(440);
    setMinWidth(320);
    setMinHeight(220);
    setResizable(true);
    setMaximizable(true);
    setSingleton(false);
    setFileAssocExts('');
    setFileAssocRole('viewer');
    setProjectSlug(tpl.id);
    setStudioStatus(`Loaded template: ${tpl.name}`);
    setTimeout(() => runPreview(), 40);
  };

  const handleSaveProject = async () => {
    if (!draftValidation.ok) {
      setStudioStatus(draftValidation.error);
      return;
    }
    try {
      const slug = projectSlug.trim().replace(/[^a-zA-Z0-9._-]/g, '-') || 'project';
      const baseDir = `/home/Projects/${slug}`;
      await sdk.fs.mkdir(baseDir, { recursive: true });
      await sdk.fs.writeFile(
        `${baseDir}/manifest.json`,
        JSON.stringify(draftValidation.manifest, null, 2),
        'application/json',
      );
      await sdk.fs.writeFile(`${baseDir}/index.html`, html, 'text/html');
      await sdk.fs.writeFile(`${baseDir}/styles.css`, css, 'text/css');
      await sdk.fs.writeFile(`${baseDir}/app.js`, js, 'application/javascript');
      if (workerJs.trim()) {
        await sdk.fs.writeFile(`${baseDir}/worker.js`, workerJs, 'application/javascript');
      } else if (await sdk.fs.exists(`${baseDir}/worker.js`)) {
        await sdk.fs.delete(`${baseDir}/worker.js`);
      }
      const filesDir = `${baseDir}/files`;
      if (await sdk.fs.exists(filesDir)) {
        await sdk.fs.delete(filesDir, { recursive: true });
      }
      const fileEntries = Object.entries(extraFiles);
      if (fileEntries.length > 0) {
        await sdk.fs.mkdir(filesDir, { recursive: true });
        for (const [name, content] of fileEntries) {
          const target = `${filesDir}/${name}`;
          const parent = target.slice(0, target.lastIndexOf('/'));
          if (parent && parent !== filesDir) {
            await sdk.fs.mkdir(parent, { recursive: true });
          }
          await sdk.fs.writeFile(target, content, 'text/plain; charset=utf-8');
        }
      }
      setStudioStatus(`Saved project to ${baseDir}`);
      setIsDirty(false);
    } catch (err) {
      setStudioStatus(`Save failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }
  };

  const handleDuplicateProject = async (slug: string) => {
    try {
      const base = `/home/Projects/${slug}`;
      const copySlug = `${slug}-copy-${Date.now().toString(36).slice(-4)}`;
      const dest = `/home/Projects/${copySlug}`;
      await sdk.fs.mkdir(dest, { recursive: true });
      for (const fname of ['manifest.json', 'index.html', 'styles.css', 'app.js', 'worker.js']) {
        if (await sdk.fs.exists(`${base}/${fname}`)) {
          const content = await sdk.fs.readText(`${base}/${fname}`);
          await sdk.fs.writeFile(`${dest}/${fname}`, content, 'text/plain; charset=utf-8');
        }
      }
      const entries = await sdk.fs.readdir('/home/Projects');
      setSavedProjects(entries.filter((e) => e.kind === 'directory').map((e) => e.name));
      setStudioStatus(`Duplicated "${slug}" to "${copySlug}".`);
    } catch (err) {
      setStudioStatus(`Duplicate failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }
  };

  const handleDeleteProject = async (slug: string) => {
    try {
      await sdk.fs.delete(`/home/Projects/${slug}`, { recursive: true });
      setSavedProjects((prev) => prev.filter((s) => s !== slug));
      setDeleteProjectSlug(null);
      setStudioStatus(`Deleted project "${slug}".`);
    } catch (err) {
      setStudioStatus(`Delete failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }
  };

  const openLoadProjectModal = async () => {
    try {
      await sdk.fs.mkdir('/home/Projects', { recursive: true });
      const entries = await sdk.fs.readdir('/home/Projects');
      setSavedProjects(entries.filter((e) => e.kind === 'directory').map((e) => e.name));
    } catch {
      setSavedProjects([]);
    }
    setLoadModalOpen(true);
  };

  const handleLoadProject = async (slug: string) => {
    try {
      const base = `/home/Projects/${slug}`;
      const hasLoomManifest = await sdk.fs.exists(`${base}/project.loom`);
      const hasWebManifest = await sdk.fs.exists(`${base}/manifest.json`);
      if (hasLoomManifest || !hasWebManifest) {
        const loomFiles: Record<string, string> = {};
        const readTree = async (dir: string, prefix: string) => {
          const entries = await sdk.fs.readdir(dir);
          for (const e of entries) {
            const rel = prefix ? `${prefix}/${e.name}` : e.name;
            if (e.kind === 'directory') {
              await readTree(e.path, rel);
            } else {
              loomFiles[rel] = await sdk.fs.readText(e.path).catch(() => '');
            }
          }
        };
        await readTree(base, '');
        if (hasLoomManifest || Object.keys(loomFiles).some((k) => k.endsWith('.loom'))) {
          setProjectSlug(slug);
          setStudioMode('loom');
          setLoadedLoomProject({ slug, files: loomFiles, nonce: Date.now() });
          setLoadModalOpen(false);
          setIsDirty(false);
          setStudioStatus(`Loaded Loom project from ${base}`);
          return;
        }
      }
      const rawManifest = JSON.parse(await sdk.fs.readText(`${base}/manifest.json`)) as AppManifest;
      const loadedHtml = await sdk.fs.readText(`${base}/index.html`).catch(() => '');
      const loadedCss = await sdk.fs.readText(`${base}/styles.css`).catch(() => '');
      const loadedJs = await sdk.fs.readText(`${base}/app.js`).catch(() => '');
      const loadedWorker = await sdk.fs.readText(`${base}/worker.js`).catch(() => '');
      const loadedFiles: Record<string, string> = {};
      if (await sdk.fs.exists(`${base}/files`)) {
        const readTree = async (dir: string, prefix: string) => {
          const entries = await sdk.fs.readdir(dir);
          for (const e of entries) {
            const rel = prefix ? `${prefix}/${e.name}` : e.name;
            if (e.kind === 'directory') {
              await readTree(e.path, rel);
            } else {
              loadedFiles[rel] = await sdk.fs.readText(e.path).catch(() => '');
            }
          }
        };
        await readTree(`${base}/files`, '');
      }
      loadFromManifestAndSource(
        rawManifest,
        {
          html: loadedHtml,
          css: loadedCss,
          js: loadedJs,
          workerJs: loadedWorker || undefined,
          files: Object.keys(loadedFiles).length > 0 ? loadedFiles : undefined,
        },
        slug,
      );
      setLoadModalOpen(false);
      setIsDirty(false);
      setStudioStatus(`Loaded project from ${base}`);
      setTimeout(() => runPreview(), 40);
    } catch (err) {
      setStudioStatus(`Load failed: ${err instanceof Error ? err.message : 'Invalid project'}`);
    }
  };

  // Load saved /home/Projects/<slug> when launched from Assistant or Files handoff
  useEffect(() => {
    const requestedSlug =
      typeof sdk.app.launchArgs?.projectSlug === 'string' ? sdk.app.launchArgs.projectSlug.trim() : '';
    if (!requestedSlug) return;
    void handleLoadProject(requestedSlug);
    // Run once on mount when launchArgs specifies projectSlug
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleImportPackageFile = async (file: File) => {
    try {
      const rawText = await file.text();
      const parsed = await parseAppPackage(rawText);
      loadFromManifestAndSource(
        parsed.manifest,
        parsed.source,
        parsed.manifest.id.replace(/[^a-zA-Z0-9._-]/g, '-'),
      );
      setStudioStatus(
        `Imported ${parsed.manifest.name} v${parsed.manifest.version} (SHA-256 verified).`,
      );
      setTimeout(() => runPreview(), 40);
    } catch (err) {
      setStudioStatus(`Import failed: ${err instanceof Error ? err.message : 'Invalid .tbapp'}`);
    }
  };

  const handleInstallLocally = async () => {
    if (!draftValidation.ok) {
      setStudioStatus(draftValidation.error);
      return;
    }
    try {
      const existing = Boolean(registryState[draftValidation.manifest.id]);
      if (existing && sdk.system?.updatePackage) {
        await sdk.system.updatePackage(
          draftValidation.manifest.id,
          draftValidation.manifest,
          draftValidation.source,
          { installSource: 'developer-studio' },
        );
      } else if (sdk.system?.installPackage) {
        await sdk.system.installPackage(draftValidation.manifest, draftValidation.source, {
          installSource: 'developer-studio',
        });
      }
      setStudioStatus(
        `${existing ? 'Updated' : 'Installed'} ${draftValidation.manifest.name} v${draftValidation.manifest.version} locally.`,
      );
      await sdk.notifications.send({
        title: `${existing ? 'Updated' : 'Installed'} ${draftValidation.manifest.name}`,
        body: 'Launch it from Application Launcher to run inside its desktop window.',
      });
    } catch (err) {
      setStudioStatus(`Install failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }
  };

  const handleExportPackage = async () => {
    if (!draftValidation.ok) {
      setStudioStatus(draftValidation.error);
      return;
    }
    try {
      const serialized = await serializeAppPackage(draftValidation.manifest, draftValidation.source);
      try {
        const parsed = JSON.parse(serialized) as { integrity?: string };
        if (parsed.integrity) setLastExportHash(parsed.integrity);
      } catch {
        // ignore
      }
      const filename = `${draftValidation.manifest.id}-${draftValidation.manifest.version}.tbapp`;
      const slug = projectSlug.trim().replace(/[^a-zA-Z0-9._-]/g, '-') || 'project';
      const outPath = `/home/Projects/${slug}/${filename}`;
      await sdk.fs.mkdir(`/home/Projects/${slug}`, { recursive: true });
      await sdk.fs.writeFile(outPath, serialized, 'application/json');
      downloadTextFile(filename, serialized);
      setStudioStatus(`Exported SHA-256 package to ${outPath}`);
    } catch (err) {
      setStudioStatus(`Export failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }
  };

  const publishManifestAndSource = (manifest: AppManifest, source: AppSourceBundle) => {
    if (!sdk.system?.marketplace) return;
    try {
      const existing = sdk.system.marketplace.get(manifest.id);
      const publish = sdk.system.publishStoreListing
        ? sdk.system.publishStoreListing
        : (m: AppManifest, s: AppSourceBundle, meta: { changelog: string; pricing: { model: 'free' } }) =>
            sdk.system!.marketplace!.publishListing(m, s, meta);
      publish(manifest, source, {
        changelog: changelog.trim() || `Release ${manifest.version}`,
        pricing: { model: 'free' },
      });
      setStudioStatus(
        existing
          ? `Updated ${manifest.name} to v${manifest.version} in Toolbox Store.`
          : `Published ${manifest.name} v${manifest.version} to Toolbox Store.`,
      );
    } catch (err) {
      setStudioStatus(`Publish failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }
  };

  const handlePublishToStore = () => {
    if (!draftValidation.ok) return;
    publishManifestAndSource(draftValidation.manifest, draftValidation.source);
  };

  const handleDeprecateApp = (
    targetAppId: string,
    opts: { reason: string; replacementAppId?: string },
  ) => {
    if (!sdk.system?.marketplace) return;
    try {
      if (sdk.system.deprecateStoreListing) {
        sdk.system.deprecateStoreListing(targetAppId, opts);
      } else {
        sdk.system.marketplace.deprecateListing(targetAppId, {
          ...opts,
          deprecatedBy: developerIdentity.id,
        });
      }
      setStudioStatus(`Marked ${targetAppId} as deprecated in Toolbox Store.`);
    } catch (err) {
      setStudioStatus(`Deprecation failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }
  };

  const handleUnpublishApp = (targetAppId: string) => {
    if (!sdk.system?.marketplace) return;
    try {
      const removed = sdk.system.unpublishStoreListing
        ? sdk.system.unpublishStoreListing(targetAppId)
        : sdk.system.marketplace.unpublishListing(targetAppId);
      setStudioStatus(
        removed
          ? `Unpublished ${targetAppId} from Toolbox Store. Existing installations remain locally usable.`
          : 'Listing not found in Store.',
      );
    } catch (err) {
      setStudioStatus(`Unpublish failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }
  };

  const handleAddExtraFile = () => {
    const clean = newFileName.trim().replace(/^\/+/, '').replace(/\\/g, '/');
    if (!clean || clean.includes('..')) {
      setStudioStatus('Enter a valid relative filename (e.g. data.json, extra.css, icon.svg).');
      return;
    }
    if (clean in extraFiles) {
      setActiveExtraFile(clean);
      setNewFileName('');
      return;
    }
    const starter = clean.endsWith('.json')
      ? '{\n  "example": true\n}\n'
      : clean.endsWith('.css')
        ? '/* Additional stylesheet auto-loaded into sandbox */\n'
        : '';
    setExtraFiles((prev) => ({ ...prev, [clean]: starter }));
    setActiveExtraFile(clean);
    setNewFileName('');
  };

  menuActionRef.current = (actionId: string) => {
    if (actionId === 'studio:save') {
      void handleSaveProject();
    } else if (actionId === 'studio:open') {
      void openLoadProjectModal();
    } else if (actionId === 'studio:import-pkg') {
      importInputRef.current?.click();
    } else if (actionId === 'studio:reload-preview') {
      runPreview();
    } else if (actionId === 'studio:install') {
      void handleInstallLocally();
    }
  };

  const existingListing = draftValidation.ok
    ? marketplaceState.listings[draftValidation.manifest.id]
    : undefined;
  const canPublishToStore = useMemo(() => {
    void entitlementsState;
    if (!sdk.system?.entitlements) return true;
    return sdk.system.entitlements.can('dev.publish');
  }, [entitlementsState, sdk.system?.entitlements]);
  const previewErrorCount = useMemo(
    () => logs.filter((l) => l.level === 'error').length,
    [logs],
  );
  const filteredLogs = logs.filter((l) => consoleFilter === 'all' || l.level === consoleFilter);

  const filteredDocs = useMemo(() => {
    const q = docsQuery.trim().toLowerCase();
    if (!q) return SDK_DOCS;
    return SDK_DOCS.map((ns) => ({
      ...ns,
      methods: ns.methods.filter(
        (m) =>
          ns.namespace.toLowerCase().includes(q) ||
          m.signature.toLowerCase().includes(q) ||
          m.description.toLowerCase().includes(q),
      ),
    })).filter((ns) => ns.methods.length > 0);
  }, [docsQuery]);

  const extraFileNames = Object.keys(extraFiles).sort();

  if (!hasDeveloperAccess) {
    return (
      <div className="tb-app" role="alert" aria-label="Developer access required">
        <div
          className="tb-app-empty"
          style={{
            maxWidth: 420,
            margin: 'auto',
            padding: 32,
            gap: 12,
            textAlign: 'center',
          }}
        >
          <Icon name="shield" size={26} />
          <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--tb-text)' }}>
            Developer Access Required
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--tb-text-secondary)', lineHeight: 1.5 }}>
            Developer Studio is restricted to authorized Toolbox developer accounts. Sign in with an
            authorized developer account in Settings to create, test, and package applications.
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
            <Button
              size="sm"
              variant="primary"
              onClick={() => void sdk.system?.launchApp?.('com.toolbox.settings', { section: 'account' })}
            >
              Open Account Settings
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="tb-app">
      <input
        ref={importInputRef}
        type="file"
        accept=".tbapp,.json"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleImportPackageFile(f);
          e.target.value = '';
        }}
      />

      <div className="tb-app-toolbar">
        <div
          role="group"
          aria-label="Developer Studio language mode"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 2,
            padding: 2,
            borderRadius: 'var(--tb-radius-sm)',
            border: '1px solid var(--tb-border)',
            background: 'var(--tb-surface-alt)',
          }}
        >
          <Button
            size="sm"
            variant={studioMode === 'web' ? 'primary' : 'ghost'}
            aria-pressed={studioMode === 'web'}
            onClick={() => setStudioMode('web')}
          >
            Web
          </Button>
          <Button
            size="sm"
            variant={studioMode === 'loom' ? 'primary' : 'ghost'}
            aria-pressed={studioMode === 'loom'}
            onClick={() => setStudioMode('loom')}
          >
            <AppIconView customId="loom" size={16} />
            <span>Loom</span>
          </Button>
        </div>

        {studioMode === 'web' ? (
          <>
            <SelectMenu
              ariaLabel="Starter template"
              variant="sm"
              prefix="Template:"
              value={selectedTemplateId}
              options={SDK_TEMPLATES.map((tpl) => ({ value: tpl.id, label: tpl.name }))}
              onChange={(tplId) => {
                if (tplId) applyTemplate(tplId);
              }}
            />

            <Input
              aria-label="Project folder slug"
              value={projectSlug}
              onChange={(e) => {
                setProjectSlug(e.target.value);
                setIsDirty(true);
              }}
              style={{ width: 130, height: 26 }}
            />
            {isDirty ? <Badge tone="warn">Unsaved</Badge> : null}
            <Button
              size="sm"
              variant="ghost"
              iconOnly
              aria-label="Save Project"
              title="Save Project (Ctrl+S)"
              onClick={() => void handleSaveProject()}
            >
              <Icon name="save" size={14} />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              iconOnly
              aria-label="Open Project"
              title="Open Project"
              onClick={() => void openLoadProjectModal()}
            >
              <Icon name="folder" size={14} />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              iconOnly
              aria-label="Import .tbapp"
              title="Import .tbapp Package"
              onClick={() => importInputRef.current?.click()}
            >
              <Icon name="upload" size={14} />
            </Button>

            <label
              style={{
                marginLeft: 'auto',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                fontSize: 11.5,
                color: 'var(--tb-text-secondary)',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={autoReload}
                onChange={(e) => setAutoReload(e.target.checked)}
              />
              <span>Auto-reload</span>
            </label>

            <Button
              size="sm"
              variant="primary"
              iconOnly
              aria-label="Run Preview"
              title="Run Live Sandbox Preview"
              onClick={runPreview}
            >
              <Icon name="play" size={13} />
            </Button>
          </>
        ) : (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginLeft: 'auto' }}>
            {loomBundle ? (
              <>
                <Button size="sm" variant="primary" onClick={() => void handleInstallLoomBundle()}>
                  {registryState[loomBundle.manifest.id] ? 'Update Local Copy' : 'Install Locally'}
                </Button>
                <Button size="sm" onClick={() => void handleExportLoomBundle()}>
                  Export .tbapp
                </Button>
                <Button
                  size="sm"
                  variant={loomReleaseOpen ? 'primary' : 'default'}
                  onClick={() => setLoomReleaseOpen((v) => !v)}
                >
                  {loomReleaseOpen ? 'Back to Editor' : 'Release & Publish'}
                </Button>
              </>
            ) : (
              <span style={{ fontSize: 11.5, color: 'var(--tb-text-muted)' }}>
                Native Loom Workspace — build to package or publish
              </span>
            )}
          </div>
        )}
      </div>

      <div className="tb-app-split">
        {/* Left pane: Editor + Tabs (Classic Web or Native Loom) */}
        <div className="tb-app-main" style={{ borderRight: '1px solid var(--tb-border)' }}>
          {studioMode === 'loom' ? (
            <>
              <div
                style={{
                  display: loomReleaseOpen && loomBundle ? 'none' : 'flex',
                  flex: 1,
                  minHeight: 0,
                  flexDirection: 'column',
                }}
              >
                <LoomWorkspacePanel
                  sdk={sdk}
                  theme={theme}
                  projectSlug={projectSlug}
                  onProjectSlugChange={setProjectSlug}
                  loadedProject={loadedLoomProject}
                  onLaunchPreview={launchCustomPreview}
                  onCompiledBundle={setLoomBundle}
                  onTestResultChange={setLoomTestSummary}
                  onRequestOpenProject={() => void openLoadProjectModal()}
                  onStatusMessage={setStudioStatus}
                  workerFactory={loomWorkerFactory}
                  registryProvider={loomRegistryProvider}
                />
              </div>
              {loomReleaseOpen && loomBundle ? (
                <ReleasePublishPanel
                  mode="loom"
                  valid
                  manifest={loomBundle.manifest}
                  source={loomBundle.source}
                  totalBytes={loomBundle.totalBytes}
                  publisherName={developerIdentity.name}
                  existingInstalled={registryState[loomBundle.manifest.id]}
                  existingListing={marketplaceState.listings[loomBundle.manifest.id]}
                  registryState={registryState}
                  marketplaceListings={marketplaceState.listings}
                  previewHealthy={Boolean(preview && !previewError)}
                  previewErrorCount={previewErrorCount}
                  loomTestSummary={loomTestSummary}
                  lastExportHash={lastExportHash}
                  changelog={changelog}
                  onChangelogChange={setChangelog}
                  onInstallLocally={handleInstallLoomBundle}
                  onExportPackage={handleExportLoomBundle}
                  onPublishToStore={() =>
                    publishManifestAndSource(loomBundle.manifest, loomBundle.source)
                  }
                  onDeprecateListing={(opts) => handleDeprecateApp(loomBundle.manifest.id, opts)}
                  onUnpublishFromStore={() => handleUnpublishApp(loomBundle.manifest.id)}
                  canPublishToStore={canPublishToStore}
                />
              ) : null}
            </>
          ) : (
            <>
              <div className="tb-app-tabs" role="tablist" aria-label="Studio workspace tabs">
            {(
              [
                { id: 'html', label: 'HTML' },
                { id: 'css', label: 'CSS' },
                { id: 'js', label: 'JavaScript' },
                { id: 'worker', label: 'Worker' },
                { id: 'files', label: `Assets${extraFileNames.length ? ` (${extraFileNames.length})` : ''}` },
                { id: 'manifest', label: 'Manifest' },
                { id: 'plugins', label: 'Developer Plugins' },
                { id: 'env-preview', label: 'Server Preview' },
                { id: 'docs', label: 'SDK Docs' },
                { id: 'publish', label: 'Package & Publish' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                className={`tb-app-tab ${tab === item.id ? 'is-active' : ''}`.trim()}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>

          {tab === 'plugins' ? (
            <div style={{ padding: 14, overflow: 'auto', flex: 1 }}>
              <DeveloperPluginsStoreView
                plugins={sdk.system?.plugins}
                compact
                onTryInAssistant={(entry) => {
                  const starter =
                    entry.manifest.id === 'plugin.toolbox.chess-engine'
                      ? 'Play a game of chess'
                      : entry.manifest.id === 'plugin.toolbox.sketch-engine'
                        ? 'Open a sketch canvas'
                        : undefined;
                  void sdk.system?.launchApp?.(
                    'com.toolbox.assistant',
                    starter ? { prompt: starter } : undefined,
                  );
                }}
              />
            </div>
          ) : null}

          {tab === 'env-preview' ? (
            <EnvironmentPreviewPanel
              linux={sdk.system?.execution?.linux}
              auth={sdk.system?.auth}
              onOpenEnvironments={
                sdk.system?.launchApp
                  ? () => void sdk.system?.launchApp?.('com.toolbox.environments')
                  : undefined
              }
            />
          ) : null}

          {tab === 'html' ? (
            <CodeMirrorPane
              filePath="index.html"
              ariaLabel="HTML source editor"
              theme={theme}
              value={html}
              onChange={(v) => {
                setHtml(v);
                setIsDirty(true);
              }}
              onSave={() => void handleSaveProject()}
            />
          ) : null}

          {tab === 'css' ? (
            <CodeMirrorPane
              filePath="styles.css"
              ariaLabel="CSS source editor"
              theme={theme}
              value={css}
              onChange={(v) => {
                setCss(v);
                setIsDirty(true);
              }}
              onSave={() => void handleSaveProject()}
            />
          ) : null}

          {tab === 'js' ? (
            <CodeMirrorPane
              filePath="app.js"
              ariaLabel="JavaScript source editor"
              theme={theme}
              value={js}
              onChange={(v) => {
                setJs(v);
                setIsDirty(true);
              }}
              onSave={() => void handleSaveProject()}
            />
          ) : null}

          {tab === 'worker' ? (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
              <div className="tb-app-toolbar" style={{ paddingBlock: 6 }}>
                <span style={{ fontSize: 11.5, color: 'var(--tb-text-secondary)' }}>
                  Isolated Worker (<code>worker.js</code> — call via <code>Toolbox.worker.run(payload)</code>)
                </span>
                {!workerJs.trim() ? (
                  <Button size="sm" onClick={() => setWorkerJs(STARTER_WORKER_SOURCE)}>
                    Insert Starter Worker
                  </Button>
                ) : (
                  <Button size="sm" variant="ghost" onClick={() => setWorkerJs('')}>
                    Clear Worker
                  </Button>
                )}
              </div>
              <CodeMirrorPane
                filePath="worker.js"
                ariaLabel="Worker source editor"
                theme={theme}
                value={workerJs}
                onChange={setWorkerJs}
                onSave={() => void handleSaveProject()}
              />
              <div
                style={{
                  borderTop: '1px solid var(--tb-border)',
                  padding: 10,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  background: 'var(--tb-surface-alt)',
                }}
              >
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <Input
                    aria-label="Worker test payload"
                    value={workerPayload}
                    onChange={(e) => setWorkerPayload(e.target.value)}
                    style={{ flex: 1, height: 28, fontFamily: 'var(--tb-font-mono)' }}
                  />
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={workerRunning}
                    onClick={() => void runWorkerTest()}
                  >
                    {workerRunning ? 'Running...' : 'Test Worker'}
                  </Button>
                </div>
                {workerOutput !== null ? (
                  <pre
                    style={{
                      margin: 0,
                      padding: 8,
                      border: '1px solid var(--tb-border)',
                      borderRadius: 'var(--tb-radius-xs)',
                      background: 'var(--tb-surface)',
                      fontFamily: 'var(--tb-font-mono)',
                      fontSize: 11,
                      maxHeight: 110,
                      overflow: 'auto',
                    }}
                  >
                    {workerOutput}
                  </pre>
                ) : null}
              </div>
            </div>
          ) : null}

          {tab === 'files' ? (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
              <div className="tb-app-toolbar" style={{ paddingBlock: 6 }}>
                <Input
                  aria-label="New asset filename"
                  value={newFileName}
                  onChange={(e) => setNewFileName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAddExtraFile();
                  }}
                  style={{ flex: 1, height: 26 }}
                />
                <Button size="sm" variant="primary" onClick={handleAddExtraFile}>
                  <Icon name="plus" size={12} /> Add File
                </Button>
              </div>
              <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
                <div
                  style={{
                    width: 170,
                    borderRight: '1px solid var(--tb-border)',
                    overflow: 'auto',
                    padding: 6,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                    background: 'var(--tb-surface-alt)',
                  }}
                >
                  {extraFileNames.length === 0 ? (
                    <div style={{ fontSize: 11.5, color: 'var(--tb-text-muted)', padding: 6 }}>
                      Add extra JSON, CSS, SVG, or text files. Read them via{' '}
                      <code>Toolbox.assets[name]</code>.
                    </div>
                  ) : (
                    extraFileNames.map((name) => (
                      <div
                        key={name}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 4,
                          padding: '4px 6px',
                          borderRadius: 'var(--tb-radius-xs)',
                          background: activeExtraFile === name ? 'var(--tb-surface-active)' : 'transparent',
                          cursor: 'pointer',
                          fontSize: 11.5,
                        }}
                        onClick={() => setActiveExtraFile(name)}
                      >
                        <FileTypeIcon name={name} kind="file" size={14} />
                        <span
                          style={{
                            flex: 1,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {name}
                        </span>
                        <button
                          type="button"
                          className="tb-chip-close-btn"
                          aria-label={`Remove ${name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setExtraFiles((prev) => {
                              const next = { ...prev };
                              delete next[name];
                              return next;
                            });
                            if (activeExtraFile === name) {
                              setActiveExtraFile(extraFileNames.find((f) => f !== name) ?? null);
                            }
                          }}
                        >
                          <Icon name="close" size={11} />
                        </button>
                      </div>
                    ))
                  )}
                </div>
                <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                  {activeExtraFile && activeExtraFile in extraFiles ? (
                    <CodeMirrorPane
                      filePath={activeExtraFile}
                      ariaLabel={`Asset editor ${activeExtraFile}`}
                      theme={theme}
                      value={extraFiles[activeExtraFile] ?? ''}
                      onChange={(val) =>
                        setExtraFiles((prev) => ({ ...prev, [activeExtraFile]: val }))
                      }
                      onSave={() => void handleSaveProject()}
                    />
                  ) : (
                    <div className="tb-app-empty">
                      <Icon name="file" size={18} />
                      <div style={{ fontSize: 12 }}>Select or add a bundled project file.</div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : null}

          {tab === 'manifest' ? (
            <div style={{ padding: 14, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label htmlFor="tb-ds-id" style={{ fontSize: 11, color: 'var(--tb-text-muted)' }}>
                    Application ID
                  </label>
                  <Input id="tb-ds-id" value={appId} onChange={(e) => setAppId(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="tb-ds-ver" style={{ fontSize: 11, color: 'var(--tb-text-muted)' }}>
                    Version (SemVer)
                  </label>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <Input
                      id="tb-ds-ver"
                      value={version}
                      onChange={(e) => setVersion(e.target.value)}
                      style={{ flex: 1 }}
                    />
                    <Button size="sm" onClick={() => setVersion((v) => bumpSemver(v, 'patch'))} title="Bump patch">
                      +patch
                    </Button>
                    <Button size="sm" onClick={() => setVersion((v) => bumpSemver(v, 'minor'))} title="Bump minor">
                      +minor
                    </Button>
                  </div>
                </div>
                <div>
                  <label htmlFor="tb-ds-name" style={{ fontSize: 11, color: 'var(--tb-text-muted)' }}>
                    Display Name
                  </label>
                  <Input id="tb-ds-name" value={appName} onChange={(e) => setAppName(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="tb-ds-short" style={{ fontSize: 11, color: 'var(--tb-text-muted)' }}>
                    Short Name
                  </label>
                  <Input id="tb-ds-short" value={shortName} onChange={(e) => setShortName(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="tb-ds-class" style={{ fontSize: 11, color: 'var(--tb-text-muted)' }}>
                    Class
                  </label>
                  <SelectMenu
                    id="tb-ds-class"
                    ariaLabel="Class"
                    fullWidth
                    value={appClass}
                    options={[
                      { value: 'developer', label: 'Developer (Local)' },
                      { value: 'store', label: 'Store (Public)' },
                      { value: 'private', label: 'Private' },
                    ]}
                    onChange={(val) => setAppClass(val)}
                  />
                </div>
                <div>
                  <label htmlFor="tb-ds-cat" style={{ fontSize: 11, color: 'var(--tb-text-muted)' }}>
                    Category
                  </label>
                  <SelectMenu
                    id="tb-ds-cat"
                    ariaLabel="Category"
                    fullWidth
                    value={category}
                    options={STUDIO_CATEGORIES.map((c) => ({
                      value: c,
                      label: c[0]!.toUpperCase() + c.slice(1),
                    }))}
                    onChange={(val) => setCategory(val)}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="tb-ds-desc" style={{ fontSize: 11, color: 'var(--tb-text-muted)' }}>
                  Description
                </label>
                <Input
                  id="tb-ds-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>

              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                  <label htmlFor="tb-ds-svg" style={{ fontSize: 11, color: 'var(--tb-text-muted)' }}>
                    App Icon (SVG)
                  </label>
                  <div style={{ display: 'flex', gap: 4 }}>
                    {SVG_ICON_PRESETS.map((p) => (
                      <Button key={p.label} size="sm" variant="ghost" onClick={() => setSvgIcon(p.svg)}>
                        {p.label}
                      </Button>
                    ))}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                  <div
                    style={{
                      width: 42,
                      height: 42,
                      borderRadius: 'var(--tb-radius-sm)',
                      border: '1px solid var(--tb-border)',
                      background: 'var(--tb-surface-alt)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                      color: 'var(--tb-text)',
                    }}
                    dangerouslySetInnerHTML={{
                      __html: safeSvgPreview || '',
                    }}
                  />
                  <textarea
                    id="tb-ds-svg"
                    rows={2}
                    className="tb-code-textarea"
                    style={{
                      flex: 1,
                      border: '1px solid var(--tb-border)',
                      borderRadius: 'var(--tb-radius-sm)',
                      fontSize: 11,
                    }}
                    value={svgIcon}
                    onChange={(e) => setSvgIcon(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <div style={{ fontSize: 11, color: 'var(--tb-text-muted)', marginBottom: 4 }}>
                  Declared Permissions
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {DEVELOPER_PERMISSIONS.map((perm) => {
                    const checked = permissions.includes(perm);
                    return (
                      <label
                        key={perm}
                        title={PERMISSION_META[perm].description}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          padding: '4px 8px',
                          border: '1px solid var(--tb-border)',
                          borderRadius: 'var(--tb-radius-sm)',
                          background: checked ? 'var(--tb-surface-active)' : 'var(--tb-surface-alt)',
                          fontSize: 11.5,
                          cursor: 'pointer',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) setPermissions((p) => [...p, perm]);
                            else setPermissions((p) => p.filter((x) => x !== perm));
                          }}
                        />
                        <span>{perm}</span>
                        <Badge tone={PERMISSION_META[perm].risk === 'high' ? 'warn' : 'neutral'}>
                          {PERMISSION_META[perm].risk}
                        </Badge>
                      </label>
                    );
                  })}
                </div>
              </div>

              {permissions.includes('network') ? (
                <div>
                  <label htmlFor="tb-ds-net" style={{ fontSize: 11, color: 'var(--tb-text-muted)' }}>
                    Allowed HTTPS Origins (one per line)
                  </label>
                  <textarea
                    id="tb-ds-net"
                    rows={3}
                    className="tb-code-textarea"
                    style={{ border: '1px solid var(--tb-border)', borderRadius: 'var(--tb-radius-sm)' }}
                    value={networkOriginsText}
                    onChange={(e) => setNetworkOriginsText(e.target.value)}
                  />
                </div>
              ) : null}

              <div>
                <label htmlFor="tb-ds-intents" style={{ fontSize: 11, color: 'var(--tb-text-muted)' }}>
                  Handled Intents (comma-separated, requires <code>intents:receive</code>)
                </label>
                <Input
                  id="tb-ds-intents"
                  value={intentsText}
                  onChange={(e) => setIntentsText(e.target.value)}
                />
              </div>

              <div>
                <div style={{ fontSize: 11, color: 'var(--tb-text-muted)', marginBottom: 6 }}>
                  Window Configuration
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
                  <div>
                    <label htmlFor="tb-ds-dw" style={{ fontSize: 11, color: 'var(--tb-text-muted)' }}>
                      Default Width
                    </label>
                    <Input
                      id="tb-ds-dw"
                      type="number"
                      value={String(defaultWidth)}
                      onChange={(e) => setDefaultWidth(Number(e.target.value) || 640)}
                    />
                  </div>
                  <div>
                    <label htmlFor="tb-ds-dh" style={{ fontSize: 11, color: 'var(--tb-text-muted)' }}>
                      Default Height
                    </label>
                    <Input
                      id="tb-ds-dh"
                      type="number"
                      value={String(defaultHeight)}
                      onChange={(e) => setDefaultHeight(Number(e.target.value) || 440)}
                    />
                  </div>
                  <div>
                    <label htmlFor="tb-ds-mw" style={{ fontSize: 11, color: 'var(--tb-text-muted)' }}>
                      Min Width
                    </label>
                    <Input
                      id="tb-ds-mw"
                      type="number"
                      value={String(minWidth)}
                      onChange={(e) => setMinWidth(Number(e.target.value) || 320)}
                    />
                  </div>
                  <div>
                    <label htmlFor="tb-ds-mh" style={{ fontSize: 11, color: 'var(--tb-text-muted)' }}>
                      Min Height
                    </label>
                    <Input
                      id="tb-ds-mh"
                      type="number"
                      value={String(minHeight)}
                      onChange={(e) => setMinHeight(Number(e.target.value) || 220)}
                    />
                  </div>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 8, fontSize: 12 }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={resizable}
                      onChange={(e) => setResizable(e.target.checked)}
                    />
                    <span>Resizable</span>
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={maximizable}
                      onChange={(e) => setMaximizable(e.target.checked)}
                    />
                    <span>Maximizable</span>
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={singleton}
                      onChange={(e) => setSingleton(e.target.checked)}
                    />
                    <span>Single Window</span>
                  </label>
                </div>
              </div>

              <div>
                <div style={{ fontSize: 11, color: 'var(--tb-text-muted)', marginBottom: 6 }}>
                  File Associations (optional)
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 140px', gap: 8 }}>
                  <Input
                    aria-label="Associated file extensions"
                    value={fileAssocExts}
                    onChange={(e) => setFileAssocExts(e.target.value)}
                  />
                  <SelectMenu
                    ariaLabel="File association role"
                    fullWidth
                    value={fileAssocRole}
                    options={[
                      { value: 'viewer', label: 'Viewer' },
                      { value: 'editor', label: 'Editor' },
                    ]}
                    onChange={(val) => setFileAssocRole(val)}
                  />
                </div>
              </div>

              <pre
                style={{
                  margin: 0,
                  padding: 10,
                  border: '1px solid var(--tb-border)',
                  borderRadius: 'var(--tb-radius-sm)',
                  background: 'var(--tb-surface-alt)',
                  fontFamily: 'var(--tb-font-mono)',
                  fontSize: 11,
                  overflow: 'auto',
                }}
              >
                {draftValidation.ok
                  ? JSON.stringify(draftValidation.manifest, null, 2)
                  : `Validation Error: ${draftValidation.error}`}
              </pre>
            </div>
          ) : null}

          {tab === 'docs' ? (
            <div style={{ padding: 14, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <Input
                aria-label="Search SDK docs"
                value={docsQuery}
                onChange={(e) => setDocsQuery(e.target.value)}
              />
              {filteredDocs.map((ns) => (
                <div key={ns.namespace} className="tb-settings-card">
                  <div style={{ fontWeight: 600 }}>{ns.namespace}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--tb-text-secondary)' }}>{ns.summary}</div>
                  {ns.methods.map((m) => (
                    <div
                      key={m.signature}
                      style={{
                        borderTop: '1px solid var(--tb-border-subtle)',
                        paddingTop: 6,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <code style={{ fontFamily: 'var(--tb-font-mono)', fontSize: 11.5 }}>{m.signature}</code>
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                          {m.permission ? <Badge>{m.permission}</Badge> : null}
                          <Button size="sm" onClick={() => void sdk.clipboard.writeText(m.example)}>
                            Copy
                          </Button>
                        </div>
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--tb-text-muted)' }}>{m.description}</div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ) : null}

          {tab === 'publish' ? (
            <ReleasePublishPanel
              mode="web"
              valid={draftValidation.ok}
              validationError={draftValidation.ok ? undefined : draftValidation.error}
              manifest={draftValidation.ok ? draftValidation.manifest : undefined}
              source={draftValidation.ok ? draftValidation.source : undefined}
              totalBytes={draftValidation.totalBytes}
              publisherName={developerIdentity.name}
              existingInstalled={
                draftValidation.ok ? registryState[draftValidation.manifest.id] : undefined
              }
              existingListing={existingListing}
              registryState={registryState}
              marketplaceListings={marketplaceState.listings}
              previewHealthy={Boolean(preview && !previewError)}
              previewErrorCount={previewErrorCount}
              lastExportHash={lastExportHash}
              changelog={changelog}
              onChangelogChange={setChangelog}
              onBumpVersion={(part) => setVersion((v) => bumpSemver(v, part))}
              onInstallLocally={handleInstallLocally}
              onExportPackage={handleExportPackage}
              onImportPackage={() => importInputRef.current?.click()}
              onPublishToStore={handlePublishToStore}
              onDeprecateListing={(opts) => {
                if (draftValidation.ok) handleDeprecateApp(draftValidation.manifest.id, opts);
              }}
              onUnpublishFromStore={() => {
                if (draftValidation.ok) handleUnpublishApp(draftValidation.manifest.id);
              }}
              canPublishToStore={canPublishToStore}
            />
          ) : null}
            </>
          )}
        </div>

        {/* Right pane: Live Sandbox Preview + Debugging Console */}
        <div className="tb-app-main" style={{ width: '44%', flex: 'none' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 6,
              padding: '6px 10px',
              borderBottom: '1px solid var(--tb-border)',
              background: 'var(--tb-surface-alt)',
              fontSize: 11.5,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
              <span style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {previewMeta.title || 'Live Sandbox Preview'}
              </span>
              {previewMeta.badge ? <Badge tone="ok">{previewMeta.badge}</Badge> : null}
              {previewMeta.attention ? <Badge tone="warn">attention</Badge> : null}
            </div>
            <Badge>{preview ? preview.manifest.id : 'Idle'}</Badge>
          </div>

          <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
            {previewError ? (
              <div className="tb-app-empty">
                <Icon name="alert" size={20} />
                <div>{previewError}</div>
              </div>
            ) : preview ? (
              <SandboxFrame
                manifest={preview.manifest}
                source={preview.source}
                bridge={preview.bridge}
                instanceId={`studio-preview-${preview.reloadKey}`}
                reloadKey={preview.reloadKey}
                theme={theme}
              />
            ) : null}
          </div>

          <div className="tb-console" aria-label="Debugging console">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '4px 10px',
                borderBottom: '1px solid var(--tb-border)',
                fontSize: 11,
              }}
            >
              <strong>Console</strong>
              {(['all', 'info', 'warn', 'error'] as const).map((lvl) => (
                <Button
                  key={lvl}
                  size="sm"
                  variant={consoleFilter === lvl ? 'primary' : 'ghost'}
                  onClick={() => setConsoleFilter(lvl)}
                >
                  {lvl}
                </Button>
              ))}
              <Button
                size="sm"
                variant="ghost"
                style={{ marginLeft: 'auto' }}
                onClick={() => preview?.bridge.logsStore.setState([])}
              >
                Clear
              </Button>
            </div>
            <div className="tb-console-body">
              {filteredLogs.length === 0 ? (
                <div style={{ color: 'var(--tb-text-muted)' }}>Console output appears here.</div>
              ) : (
                filteredLogs.map((entry) => (
                  <div key={entry.id} className="tb-console-line">
                    <span style={{ fontSize: 10, color: 'var(--tb-text-muted)', flexShrink: 0 }}>
                      {new Date(entry.at).toLocaleTimeString([], {
                        hour12: false,
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </span>
                    <Badge tone={entry.level === 'error' ? 'danger' : entry.level === 'warn' ? 'warn' : 'neutral'}>
                      {entry.level}
                    </Badge>
                    <span>
                      {entry.message}
                      {entry.detail ? ` — ${entry.detail}` : ''}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="tb-app-statusbar">
        <span>{studioStatus || (draftValidation.ok ? `Draft valid: ${draftValidation.manifest.id}` : draftValidation.error)}</span>
        <span>
          {formatBytes(draftValidation.totalBytes)} / {formatBytes(MAX_SOURCE_BYTES)}
        </span>
      </div>

      <Dialog open={loadModalOpen} title="Projects in /home/Projects" onClose={() => setLoadModalOpen(false)}>
        <div className="tb-app-list">
          {savedProjects.length === 0 ? (
            <div style={{ color: 'var(--tb-text-muted)' }}>No saved projects in /home/Projects yet.</div>
          ) : (
            savedProjects.map((slug) => (
              <div
                key={slug}
                className="tb-app-list-item"
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
              >
                <button
                  type="button"
                  style={{
                    flex: 1,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    background: 'none',
                    border: 'none',
                    color: 'inherit',
                    cursor: 'pointer',
                    textAlign: 'left',
                    padding: 0,
                  }}
                  onClick={() => void handleLoadProject(slug)}
                >
                  <FileTypeIcon name={slug} path={`/home/Projects/${slug}`} kind="folder" size={18} />
                  <span>{slug}</span>
                </button>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <Button size="sm" variant="ghost" onClick={() => void handleDuplicateProject(slug)}>
                    Duplicate
                  </Button>
                  <Button size="sm" variant="danger" onClick={() => setDeleteProjectSlug(slug)}>
                    Delete
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </Dialog>

      <Dialog
        open={Boolean(deleteProjectSlug)}
        title="Delete Project"
        onClose={() => setDeleteProjectSlug(null)}
        footer={
          <>
            <Button size="sm" onClick={() => setDeleteProjectSlug(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={() => {
                if (deleteProjectSlug) void handleDeleteProject(deleteProjectSlug);
              }}
            >
              Delete Project
            </Button>
          </>
        }
      >
        <div style={{ fontSize: 12.5, color: 'var(--tb-text-secondary)' }}>
          Permanently remove project <strong>{deleteProjectSlug}</strong> from{' '}
          <code>/home/Projects</code>? Installed applications will not be affected.
        </div>
      </Dialog>
    </div>
  );
}
