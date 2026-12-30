import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Button, Dialog, FileTypeIcon, Icon, Input, SelectMenu } from '@design/index';
import type { AppManifest, AppSourceBundle } from '@runtime/manifest';
import type { ToolboxSDK } from '@sdk/types';
import { formatBytes } from '../shared/format';
import { CodeMirrorPane } from '../code-editor/CodeMirrorPane';
import { LoomPackageManagerPanel } from './LoomPackageManagerPanel';
import { createLoomIdeExtensions } from '../../../packages/lang-editor';
import type { RegistryProvider } from '../../../packages/lang-registry/provider';
import {
  LoomWorkerCancelledError,
  LoomWorkerClient,
  type BrowserBuildResult,
  type BrowserScriptRunResult,
  type BrowserTestRunResult,
  type DiagnosticItem,
  type DocumentSymbolItem,
  type LocationResult,
  type PermissionInspectionReport,
  type ProjectInfo,
  type WorkerFactory,
  type WorkerStatus,
} from '../../../packages/lang-language-service';

export type LoomTemplateKind = 'app' | 'library' | 'cli' | 'single';

export interface LoomWorkspacePanelProps {
  sdk: ToolboxSDK;
  theme: 'light' | 'dark';
  projectSlug: string;
  onProjectSlugChange: (slug: string) => void;
  /** Optional external files loaded from /home/Projects/<slug> */
  loadedProject?: { slug: string; files: Record<string, string>; nonce: number } | null;
  /** Called when a Toolbox Loom app builds & runs so Developer Studio mounts it in SandboxFrame */
  onLaunchPreview: (manifest: AppManifest, source: AppSourceBundle) => void;
  /** Called whenever a Toolbox build succeeds so Install / Export / Publish can consume it */
  onCompiledBundle?: (bundle: {
    manifest: AppManifest;
    source: AppSourceBundle;
    tbappJson?: string;
    totalBytes: number;
  } | null) => void;
  /** Called whenever Loom tests run or clear so Developer Studio's Release panel reflects real test status */
  onTestResultChange?: (summary: { passed: number; failed: number; total: number } | null) => void;
  /** Open the shared Developer Studio Open Project modal */
  onRequestOpenProject?: () => void;
  /** Surface status messages in Developer Studio */
  onStatusMessage?: (msg: string) => void;
  /** Injectable worker factory for unit/integration tests */
  workerFactory?: WorkerFactory;
  /** Optional RegistryProvider override for package discovery/install/publish */
  registryProvider?: RegistryProvider;
}

type BottomTab = 'diagnostics' | 'tests' | 'permissions' | 'packages' | 'output' | 'symbols';

export function buildLoomStarterFiles(kind: LoomTemplateKind, slug: string): Record<string, string> {
  const cleanSlug = slug.trim().replace(/[^a-zA-Z0-9_-]/g, '-').toLowerCase() || 'loom-app';
  const idPart = cleanSlug.replace(/[^a-z0-9]/g, '') || 'loomapp';
  const appId = `dev.local.${idPart}`;

  if (kind === 'single') {
    return {
      'main.loom': `use std/ui as ui

app {
  id: "${appId}",
  name: "${cleanSlug}",
  version: "0.1.0",
  category: "utilities",
  description: "Single-file Loom application.",
}

async fn main() -> Result<Void, Error> {
  let count = ui.state(0)
  let _sub = ui.mount_app(fn() => ui.column([
    ui.heading("Single-File Loom App"),
    ui.text("Count: \${count.get()}"),
    ui.row([
      ui.button("Increment", fn() => count.update(fn(n: Int) => n + 1)),
      ui.button_variant("Reset", "secondary", fn() => count.set(0)),
    ]),
  ]))
  return Ok()
}
`,
    };
  }

  if (kind === 'library') {
    return {
      'project.loom': `project {
  id: "${appId}",
  name: "${cleanSlug}",
  version: "0.1.0",
  description: "Reusable Loom library.",
  target: "library",
  entry: "src/lib.loom",
}
`,
      'src/lib.loom': `pub fn clamp_int(value: Int, min_val: Int, max_val: Int) -> Int {
  if value < min_val {
    return min_val
  }
  if value > max_val {
    return max_val
  }
  return value
}

pub fn greet(name: Text) -> Text {
  return "Hello, \${name}!"
}
`,
      'tests/lib.test.loom': `use std/test as t
use ../src/lib as lib

pub fn test_clamp() -> Void {
  t.assert_eq(lib.clamp_int(5, 0, 10), 5)
  t.assert_eq(lib.clamp_int(-3, 0, 10), 0)
  t.assert_eq(lib.clamp_int(42, 0, 10), 10)
}

pub fn test_greet() -> Void {
  t.assert_eq(lib.greet("Loom"), "Hello, Loom!")
}
`,
    };
  }

  if (kind === 'cli') {
    return {
      'project.loom': `project {
  id: "${appId}",
  name: "${cleanSlug}",
  version: "0.1.0",
  description: "Portable Loom script.",
  target: "script",
  entry: "src/main.loom",
}
`,
      'src/main.loom': `use std/text as text

pub fn format_greeting(who: Text) -> Text {
  return "Hello, \${text.capitalize(text.trim(who))}!"
}

pub fn main() -> Result<Void, Error> {
  print(format_greeting("  loom "))
  return Ok()
}
`,
      'tests/main.test.loom': `use std/test as t
use ../src/main as app

pub fn test_greeting() -> Void {
  t.assert_eq(app.format_greeting("  loom "), "Hello, Loom!")
}
`,
    };
  }

  // Default: Toolbox App
  return {
    'project.loom': `project {
  id: "${appId}",
  name: "${cleanSlug}",
  version: "0.1.0",
  description: "Toolbox application built with Loom.",
  target: "toolbox",
  category: "productivity",
  entry: "src/main.loom",
  permissions: ["storage"],
  window: { width: 640, height: 480 },
}
`,
    'src/model.loom': `pub record CounterState {
  count: Int,
  step: Int,
}

pub fn next_count(state: CounterState) -> Int {
  return state.count + state.step
}
`,
    'src/main.loom': `use std/ui as ui
use toolbox/storage as storage
use ./model as model

async fn save_count(n: Int) -> Result<Void, Error> {
  await storage.set("loom_count", n)?
  return Ok()
}

async fn main() -> Result<Void, Error> {
  let count = ui.state(0)
  let status = ui.state("Ready")

  let _sub = ui.mount_app(fn() => {
    let current = model.CounterState { count: count.get(), step: 1 }
    return ui.column([
      ui.heading("Loom Counter"),
      ui.text("Current value: \${current.count}"),
      ui.text(status.get()),
      ui.row([
        ui.button("Increment", fn() => {
          let updated = model.next_count(current)
          count.set(updated)
          status.set("Updated to \${updated}")
        }),
        ui.button_variant("Save", "secondary", fn() => {
          let _ = save_count(count.get())
          status.set("Saved to storage")
        }),
      ]),
    ])
  })
  return Ok()
}
`,
    'tests/model.test.loom': `use std/test as t
use ../src/model as model

pub fn test_next_count() -> Void {
  let state = model.CounterState { count: 4, step: 2 }
  t.assert_eq(model.next_count(state), 6)
}
`,
  };
}

function defaultActiveFile(files: Record<string, string>): string {
  const keys = Object.keys(files).sort();
  if (files['src/main.loom']) return 'src/main.loom';
  if (files['main.loom']) return 'main.loom';
  if (files['src/lib.loom']) return 'src/lib.loom';
  return keys.find((k) => k.endsWith('.loom') && k !== 'project.loom') ?? keys[0] ?? 'main.loom';
}

function computeBuildBytes(res: BrowserBuildResult): number {
  if (res.tbappJson) return new TextEncoder().encode(res.tbappJson).byteLength;
  if (res.source) {
    return new TextEncoder().encode(
      `${res.source.html}${res.source.css}${res.source.js}${res.source.workerJs ?? ''}`,
    ).byteLength;
  }
  if (res.jsOutput) return new TextEncoder().encode(res.jsOutput).byteLength;
  return 0;
}

export function LoomWorkspacePanel({
  sdk,
  theme,
  projectSlug,
  onProjectSlugChange,
  loadedProject,
  onLaunchPreview,
  onCompiledBundle,
  onTestResultChange,
  onRequestOpenProject,
  onStatusMessage,
  workerFactory,
  registryProvider,
}: LoomWorkspacePanelProps) {
  const workspaceIdRef = useRef(`loom-ws-${Math.random().toString(36).slice(2, 8)}`);
  const workspaceId = workspaceIdRef.current;

  const [templateKind, setTemplateKind] = useState<LoomTemplateKind>('app');
  const initialLoadedNonceRef = useRef<number | null>(loadedProject?.nonce ?? null);
  const [files, setFiles] = useState<Record<string, string>>(
    () => loadedProject?.files ?? buildLoomStarterFiles('app', projectSlug || 'loom-counter'),
  );
  const [openTabs, setOpenTabs] = useState<string[]>(() => {
    const initial = loadedProject?.files ?? buildLoomStarterFiles('app', projectSlug || 'loom-counter');
    return [defaultActiveFile(initial)];
  });
  const [activeFile, setActiveFile] = useState<string>(() =>
    defaultActiveFile(loadedProject?.files ?? buildLoomStarterFiles('app', projectSlug || 'loom-counter')),
  );
  const [dirtyFiles, setDirtyFiles] = useState<Record<string, boolean>>({});
  const [cursor, setCursor] = useState<{ line: number; col: number }>({ line: 1, col: 1 });
  const [revealLocation, setRevealLocation] = useState<{
    line: number;
    col: number;
    nonce: number;
  } | null>(null);

  // Worker & language service state
  const [workerStatus, setWorkerStatus] = useState<WorkerStatus>('idle');
  const [workerError, setWorkerError] = useState<string | null>(null);
  const [projectInfo, setProjectInfo] = useState<ProjectInfo | null>(null);
  const [diagnostics, setDiagnostics] = useState<DiagnosticItem[]>([]);
  const [permissionsReport, setPermissionsReport] = useState<PermissionInspectionReport | null>(null);
  const [buildResult, setBuildResult] = useState<BrowserBuildResult | null>(null);
  const [scriptResult, setScriptResult] = useState<BrowserScriptRunResult | null>(null);
  const [testResult, setTestResult] = useState<BrowserTestRunResult | null>(null);
  const [references, setReferences] = useState<LocationResult[]>([]);
  const [docSymbols, setDocSymbols] = useState<DocumentSymbolItem[]>([]);
  const [workspaceSymbols, setWorkspaceSymbols] = useState<DocumentSymbolItem[]>([]);
  const [symbolQuery, setSymbolQuery] = useState('');

  // UI state
  const [bottomTab, setBottomTab] = useState<BottomTab>('diagnostics');
  const [formatOnSave, setFormatOnSave] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [newFileModalOpen, setNewFileModalOpen] = useState(false);
  const [newFilePath, setNewFilePath] = useState('src/utils.loom');
  const [renameTarget, setRenameTarget] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');

  const versionsRef = useRef<Record<string, number>>({});
  const changeTimersRef = useRef<Record<string, number>>({});
  const filesRef = useRef(files);
  filesRef.current = files;

  const clientRef = useRef<LoomWorkerClient | null>(null);
  if (!clientRef.current) {
    clientRef.current = new LoomWorkerClient({
      workerFactory,
      onStatusChange: (status, err) => {
        setWorkerStatus(status);
        setWorkerError(err ?? null);
      },
    });
  }
  const client = clientRef.current;

  const syncWorkspaceToWorker = useCallback(
    async (snapshotFiles: Record<string, string>) => {
      const entries = Object.entries(snapshotFiles).map(([path, content]) => {
        const nextVer = (versionsRef.current[path] ?? 0) + 1;
        versionsRef.current[path] = nextVer;
        return { path, content, version: nextVer };
      });
      const info = await client.openWorkspace(workspaceId, entries);
      setProjectInfo(info);
      const [diags, perms] = await Promise.all([
        client.getDiagnostics(workspaceId).catch(() => [] as DiagnosticItem[]),
        client.inspectPermissions(workspaceId).catch(() => null),
      ]);
      setDiagnostics(diags);
      if (perms) setPermissionsReport(perms);
    },
    [client, workspaceId],
  );

  // Start worker on mount and clean up on unmount
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await client.start();
        if (cancelled) return;
        await syncWorkspaceToWorker(filesRef.current);
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : String(err);
          setWorkerStatus('crashed');
          setWorkerError(msg);
        }
      }
    })();

    const timers = changeTimersRef.current;
    return () => {
      cancelled = true;
      for (const timerId of Object.values(timers)) {
        window.clearTimeout(timerId);
      }
      void client.dispose();
    };
  }, [client, syncWorkspaceToWorker]);

  // Apply externally loaded Loom project from /home/Projects/<slug>
  useEffect(() => {
    if (!loadedProject) return;
    if (loadedProject.nonce === initialLoadedNonceRef.current) {
      initialLoadedNonceRef.current = null;
      return;
    }
    const loadedFiles = loadedProject.files;
    const initial = defaultActiveFile(loadedFiles);
    filesRef.current = loadedFiles;
    setFiles(loadedFiles);
    setOpenTabs([initial]);
    setActiveFile(initial);
    setDirtyFiles({});
    setBuildResult(null);
    setTestResult(null);
    setScriptResult(null);
    onCompiledBundle?.(null);
    if (client.getStatus().status !== 'idle') {
      void syncWorkspaceToWorker(loadedFiles).catch(() => {});
    }
  }, [client, loadedProject, onCompiledBundle, syncWorkspaceToWorker]);

  // Refresh document & workspace symbols when switching files or clicking Symbols tab
  const refreshSymbols = useCallback(
    async (file: string, query = symbolQuery) => {
      try {
        const [doc, ws] = await Promise.all([
          client.getDocumentSymbols(workspaceId, file),
          client.getWorkspaceSymbols(workspaceId, query),
        ]);
        setDocSymbols(doc);
        setWorkspaceSymbols(ws);
      } catch {
        // ignore cancelled or crashed
      }
    },
    [client, symbolQuery, workspaceId],
  );

  useEffect(() => {
    if (workerStatus === 'ready') {
      void refreshSymbols(activeFile, symbolQuery);
    }
  }, [activeFile, refreshSymbols, symbolQuery, workerStatus]);

  const navigateToLocation = useCallback((loc: LocationResult | { file: string; line: number; col: number }) => {
    const targetFile = loc.file;
    if (!(targetFile in filesRef.current)) return;
    setOpenTabs((prev) => (prev.includes(targetFile) ? prev : [...prev, targetFile]));
    setActiveFile(targetFile);
    setRevealLocation({
      line: Math.max(1, loc.line),
      col: Math.max(1, loc.col),
      nonce: Date.now() + Math.random(),
    });
  }, []);

  const handleFileChange = useCallback(
    (path: string, nextContent: string) => {
      setFiles((prev) => ({ ...prev, [path]: nextContent }));
      setDirtyFiles((prev) => ({ ...prev, [path]: true }));
      const nextVer = (versionsRef.current[path] ?? 0) + 1;
      versionsRef.current[path] = nextVer;

      const prevTimer = changeTimersRef.current[path];
      if (prevTimer) window.clearTimeout(prevTimer);

      changeTimersRef.current[path] = window.setTimeout(() => {
        delete changeTimersRef.current[path];
        void (async () => {
          try {
            await client.changeDocument(workspaceId, path, nextContent, nextVer);
            const [diags, perms, info] = await Promise.all([
              client.getDiagnostics(workspaceId),
              client.inspectPermissions(workspaceId),
              path === 'project.loom' ? client.getProjectInfo(workspaceId) : Promise.resolve(null),
            ]);
            setDiagnostics(diags);
            setPermissionsReport(perms);
            if (info) setProjectInfo(info);
          } catch (err) {
            if (!(err instanceof LoomWorkerCancelledError)) {
              // Status callback already captures worker crash
            }
          }
        })();
      }, 140);
    },
    [client, workspaceId],
  );

  const flushPendingChanges = useCallback(async () => {
    const entries = Object.entries(changeTimersRef.current);
    for (const [path, timerId] of entries) {
      window.clearTimeout(timerId);
      delete changeTimersRef.current[path];
      const content = filesRef.current[path];
      if (content !== undefined) {
        const ver = versionsRef.current[path] ?? 1;
        await client.changeDocument(workspaceId, path, content, ver).catch(() => {});
      }
    }
  }, [client, workspaceId]);

  const handleFormat = useCallback(
    async (targetPath = activeFile): Promise<boolean> => {
      if (!targetPath.endsWith('.loom') || targetPath === 'project.loom') {
        onStatusMessage?.('Only Loom source files (.loom) can be formatted.');
        return false;
      }
      const current = filesRef.current[targetPath];
      if (current === undefined) return false;
      try {
        const res = await client.formatDocument(workspaceId, targetPath, current);
        if (!res.ok) {
          onStatusMessage?.(
            res.diagnostics[0]?.message || 'Format aborted: fix syntax errors first.',
          );
          return false;
        }
        if (res.formatted !== undefined && res.formatted !== current) {
          const nextVer = (versionsRef.current[targetPath] ?? 0) + 1;
          versionsRef.current[targetPath] = nextVer;
          setFiles((prev) => ({ ...prev, [targetPath]: res.formatted! }));
          setDirtyFiles((prev) => ({ ...prev, [targetPath]: true }));
          await client.changeDocument(workspaceId, targetPath, res.formatted, nextVer);
          onStatusMessage?.(`Formatted ${targetPath}.`);
        } else {
          onStatusMessage?.(`${targetPath} is already formatted.`);
        }
        return true;
      } catch (err) {
        onStatusMessage?.(err instanceof Error ? err.message : 'Format failed.');
        return false;
      }
    },
    [activeFile, client, onStatusMessage, workspaceId],
  );

  const handleSaveProject = useCallback(async () => {
    if (formatOnSave && activeFile.endsWith('.loom') && activeFile !== 'project.loom') {
      await handleFormat(activeFile);
    }
    await flushPendingChanges();
    try {
      const slug = projectSlug.trim().replace(/[^a-zA-Z0-9._-]/g, '-') || 'loom-project';
      const baseDir = `/home/Projects/${slug}`;
      await sdk.fs.mkdir(baseDir, { recursive: true });
      for (const [relPath, content] of Object.entries(filesRef.current)) {
        const target = `${baseDir}/${relPath}`;
        const slash = target.lastIndexOf('/');
        if (slash > baseDir.length) {
          await sdk.fs.mkdir(target.slice(0, slash), { recursive: true });
        }
        await sdk.fs.writeFile(target, content, 'text/plain; charset=utf-8');
      }
      setDirtyFiles({});
      onStatusMessage?.(`Saved Loom project to ${baseDir}`);
    } catch (err) {
      onStatusMessage?.(`Save failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }
  }, [activeFile, flushPendingChanges, formatOnSave, handleFormat, onStatusMessage, projectSlug, sdk.fs]);

  const handleCheck = useCallback(async () => {
    setBusyAction('Checking...');
    try {
      await flushPendingChanges();
      const [diags, perms, info] = await Promise.all([
        client.getDiagnostics(workspaceId),
        client.inspectPermissions(workspaceId),
        client.getProjectInfo(workspaceId),
      ]);
      setDiagnostics(diags);
      setPermissionsReport(perms);
      setProjectInfo(info);
      setBottomTab('diagnostics');
      const errCount = diags.filter((d) => d.severity === 'error').length;
      const warnCount = diags.filter((d) => d.severity === 'warning').length;
      onStatusMessage?.(
        errCount === 0
          ? `Loom check passed (${warnCount} warning${warnCount === 1 ? '' : 's'}).`
          : `Loom check found ${errCount} error${errCount === 1 ? '' : 's'}.`,
      );
    } catch (err) {
      onStatusMessage?.(`Check failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyAction(null);
    }
  }, [client, flushPendingChanges, onStatusMessage, workspaceId]);

  const handleBuild = useCallback(async (): Promise<BrowserBuildResult | null> => {
    setBusyAction('Building...');
    try {
      await flushPendingChanges();
      const res = await client.buildProject(workspaceId);
      setBuildResult(res);
      setDiagnostics(res.diagnostics);
      const perms = await client.inspectPermissions(workspaceId).catch(() => null);
      if (perms) setPermissionsReport(perms);
      setBottomTab(res.ok ? 'output' : 'diagnostics');
      const totalBytes = computeBuildBytes(res);
      if (res.ok && res.manifest && res.source) {
        onCompiledBundle?.({
          manifest: res.manifest,
          source: res.source,
          tbappJson: res.tbappJson,
          totalBytes,
        });
        onStatusMessage?.(
          `Built ${res.manifest.name} v${res.manifest.version} (${formatBytes(totalBytes)}) in ${res.durationMs}ms.`,
        );
      } else if (res.ok) {
        onCompiledBundle?.(null);
        onStatusMessage?.(
          `Built ${res.target} artifact (${formatBytes(totalBytes)}) in ${res.durationMs}ms.`,
        );
      } else {
        onCompiledBundle?.(null);
        onStatusMessage?.(`Build failed with ${res.diagnostics.filter((d) => d.severity === 'error').length} error(s).`);
      }
      return res;
    } catch (err) {
      onStatusMessage?.(`Build failed: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    } finally {
      setBusyAction(null);
    }
  }, [client, flushPendingChanges, onCompiledBundle, onStatusMessage, workspaceId]);

  const handleRun = useCallback(async () => {
    setBusyAction('Running...');
    try {
      await flushPendingChanges();
      const info = await client.getProjectInfo(workspaceId);
      setProjectInfo(info);
      if (info.target === 'library') {
        setBottomTab('output');
        onStatusMessage?.('Library projects have no main() entry point. Use Test or Build instead.');
        return;
      }
      if (info.target === 'script') {
        const runRes = await client.runScript(workspaceId);
        setScriptResult(runRes);
        setDiagnostics(runRes.diagnostics);
        setBottomTab(runRes.ok ? 'output' : 'diagnostics');
        onStatusMessage?.(
          runRes.ok
            ? `Script completed in ${runRes.durationMs}ms.`
            : `Script failed (${runRes.stderr[0] ?? 'check diagnostics'}).`,
        );
        return;
      }
      const built = await client.buildProject(workspaceId, 'toolbox');
      setBuildResult(built);
      setDiagnostics(built.diagnostics);
      if (built.ok && built.manifest && built.source) {
        onCompiledBundle?.({
          manifest: built.manifest,
          source: built.source,
          tbappJson: built.tbappJson,
          totalBytes: computeBuildBytes(built),
        });
        onLaunchPreview(built.manifest, built.source);
        setBottomTab('output');
        onStatusMessage?.(`Running ${built.manifest.name} in sandboxed preview.`);
      } else {
        setBottomTab('diagnostics');
        onStatusMessage?.('Fix compilation errors before running preview.');
      }
    } catch (err) {
      onStatusMessage?.(`Run failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyAction(null);
    }
  }, [client, flushPendingChanges, onCompiledBundle, onLaunchPreview, onStatusMessage, workspaceId]);

  const handleRunTests = useCallback(
    async (onlyFiles?: string[]) => {
      setBusyAction('Testing...');
      try {
        await flushPendingChanges();
        const res = await client.runTests(workspaceId, onlyFiles);
        setTestResult(res);
        onTestResultChange?.({ passed: res.passed, failed: res.failed, total: res.total });
        setBottomTab('tests');
        onStatusMessage?.(
          res.total === 0
            ? 'No Loom tests found (add tests/**/*.loom or *.test.loom).'
            : `${res.passed}/${res.total} tests passed in ${res.durationMs}ms.`,
        );
      } catch (err) {
        onStatusMessage?.(`Test run failed: ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        setBusyAction(null);
      }
    },
    [client, flushPendingChanges, onStatusMessage, workspaceId],
  );

  const handleClean = useCallback(() => {
    setBuildResult(null);
    setScriptResult(null);
    setTestResult(null);
    setReferences([]);
    onCompiledBundle?.(null);
    onTestResultChange?.(null);
    onStatusMessage?.('Cleared build output, test results, and compiled bundle.');
  }, [onCompiledBundle, onStatusMessage, onTestResultChange]);

  const handleRestartWorker = useCallback(async () => {
    setBusyAction('Restarting...');
    try {
      await client.restart();
      await syncWorkspaceToWorker(filesRef.current);
      onStatusMessage?.('Loom language worker restarted and workspace restored.');
    } catch (err) {
      onStatusMessage?.(`Restart failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyAction(null);
    }
  }, [client, onStatusMessage, syncWorkspaceToWorker]);

  const applyStarterTemplate = useCallback(
    (kind: LoomTemplateKind) => {
      setTemplateKind(kind);
      const nextSlug =
        kind === 'app'
          ? 'loom-counter'
          : kind === 'library'
            ? 'loom-utils'
            : kind === 'cli'
              ? 'loom-script'
              : 'loom-single';
      onProjectSlugChange(nextSlug);
      const starter = buildLoomStarterFiles(kind, nextSlug);
      const initial = defaultActiveFile(starter);
      setFiles(starter);
      setOpenTabs([initial]);
      setActiveFile(initial);
      setDirtyFiles({});
      setBuildResult(null);
      setScriptResult(null);
      setTestResult(null);
      setReferences([]);
      onCompiledBundle?.(null);
      void syncWorkspaceToWorker(starter).catch(() => {});
      onStatusMessage?.(`Created new Loom ${kind} template.`);
    },
    [onCompiledBundle, onProjectSlugChange, onStatusMessage, syncWorkspaceToWorker],
  );

  const handleCreateFile = useCallback(async () => {
    const clean = newFilePath.trim().replace(/^\/+/, '').replace(/\\/g, '/');
    if (!clean || clean.includes('..')) {
      onStatusMessage?.('Enter a valid relative file path (e.g. src/helpers.loom).');
      return;
    }
    if (clean in filesRef.current) {
      setOpenTabs((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
      setActiveFile(clean);
      setNewFileModalOpen(false);
      return;
    }
    const starter = clean.endsWith('.test.loom')
      ? `use std/test as t\n\npub fn test_example() -> Void {\n  t.assert(true)\n}\n`
      : clean.endsWith('.loom')
        ? `pub fn helper(x: Int) -> Int {\n  return x + 1\n}\n`
        : '';
    const ver = 1;
    versionsRef.current[clean] = ver;
    setFiles((prev) => ({ ...prev, [clean]: starter }));
    setOpenTabs((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
    setActiveFile(clean);
    setDirtyFiles((prev) => ({ ...prev, [clean]: true }));
    setNewFileModalOpen(false);
    await client.openDocument(workspaceId, clean, starter, ver).catch(() => {});
    const diags = await client.getDiagnostics(workspaceId).catch(() => []);
    setDiagnostics(diags);
    onStatusMessage?.(`Created ${clean}.`);
  }, [client, newFilePath, onStatusMessage, workspaceId]);

  const handleConfirmRename = useCallback(async () => {
    if (!renameTarget) return;
    const clean = renameValue.trim().replace(/^\/+/, '').replace(/\\/g, '/');
    if (!clean || clean.includes('..') || clean === renameTarget) {
      setRenameTarget(null);
      return;
    }
    if (clean in filesRef.current) {
      onStatusMessage?.(`File "${clean}" already exists.`);
      return;
    }
    const content = filesRef.current[renameTarget] ?? '';
    const ver = (versionsRef.current[renameTarget] ?? 1) + 1;
    delete versionsRef.current[renameTarget];
    versionsRef.current[clean] = ver;

    setFiles((prev) => {
      const next = { ...prev };
      delete next[renameTarget];
      next[clean] = content;
      return next;
    });
    setOpenTabs((prev) => prev.map((t) => (t === renameTarget ? clean : t)));
    if (activeFile === renameTarget) setActiveFile(clean);
    setRenameTarget(null);
    await client.renameDocument(workspaceId, renameTarget, clean).catch(() => {});
    const diags = await client.getDiagnostics(workspaceId).catch(() => []);
    setDiagnostics(diags);
    onStatusMessage?.(`Renamed ${renameTarget} to ${clean}.`);
  }, [activeFile, client, onStatusMessage, renameTarget, renameValue, workspaceId]);

  const handleConfirmDelete = useCallback(async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    const remainingKeys = Object.keys(filesRef.current).filter((k) => k !== target);
    if (remainingKeys.length === 0) {
      onStatusMessage?.('Cannot delete the only file in the workspace.');
      return;
    }
    setFiles((prev) => {
      const next = { ...prev };
      delete next[target];
      return next;
    });
    setOpenTabs((prev) => {
      const filtered = prev.filter((t) => t !== target);
      return filtered.length > 0 ? filtered : [remainingKeys[0]!];
    });
    if (activeFile === target) {
      setActiveFile(remainingKeys[0]!);
    }
    await client.deleteDocument(workspaceId, target).catch(() => {});
    const diags = await client.getDiagnostics(workspaceId).catch(() => []);
    setDiagnostics(diags);
    onStatusMessage?.(`Deleted ${target}.`);
  }, [activeFile, client, deleteTarget, onStatusMessage, workspaceId]);

  // Global keyboard shortcut for Command Palette (Ctrl/Cmd+Shift+P)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setPaletteOpen((open) => !open);
        setPaletteQuery('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // CodeMirror IDE extensions bound to active Loom file
  const ideExtensions = useMemo(() => {
    if (!activeFile.endsWith('.loom')) return [];
    return createLoomIdeExtensions({
      workspaceId,
      filePath: activeFile,
      client,
      onNavigate: (loc) => navigateToLocation(loc),
      onReferences: (locs) => {
        setReferences(locs);
        setBottomTab('output');
        onStatusMessage?.(`Found ${locs.length} reference${locs.length === 1 ? '' : 's'}.`);
      },
      onFormat: () => {
        void handleFormat(activeFile);
      },
    });
  }, [activeFile, client, handleFormat, navigateToLocation, onStatusMessage, workspaceId]);

  const sortedFilePaths = useMemo(() => Object.keys(files).sort(), [files]);
  const errorCount = useMemo(
    () => diagnostics.filter((d) => d.severity === 'error').length,
    [diagnostics],
  );
  const warningCount = useMemo(
    () => diagnostics.filter((d) => d.severity === 'warning').length,
    [diagnostics],
  );
  const diagnosticsByFile = useMemo(() => {
    const map = new Map<string, DiagnosticItem[]>();
    for (const d of diagnostics) {
      const list = map.get(d.file) ?? [];
      list.push(d);
      map.set(d.file, list);
    }
    return map;
  }, [diagnostics]);

  const commands = useMemo(
    () => [
      { id: 'check', label: 'Loom: Check Project', shortcut: '', run: () => void handleCheck() },
      { id: 'build', label: 'Loom: Build Project', shortcut: '', run: () => void handleBuild() },
      { id: 'run', label: 'Loom: Run / Preview', shortcut: '', run: () => void handleRun() },
      { id: 'test', label: 'Loom: Run All Tests', shortcut: '', run: () => void handleRunTests() },
      {
        id: 'test-file',
        label: 'Loom: Run Current Test File',
        shortcut: '',
        run: () => void handleRunTests([activeFile]),
      },
      { id: 'format', label: 'Loom: Format Document', shortcut: 'Shift+Alt+F', run: () => void handleFormat() },
      { id: 'save', label: 'Loom: Save Project', shortcut: 'Ctrl+S', run: () => void handleSaveProject() },
      { id: 'clean', label: 'Loom: Clean Build Output', shortcut: '', run: handleClean },
      { id: 'new-file', label: 'Loom: New File...', shortcut: '', run: () => setNewFileModalOpen(true) },
      { id: 'perms', label: 'Loom: Open Permission Inspector', shortcut: '', run: () => setBottomTab('permissions') },
      { id: 'packages', label: 'Loom: Manage Packages & Publish', shortcut: '', run: () => setBottomTab('packages') },
      { id: 'symbols', label: 'Loom: Show Workspace Symbols', shortcut: '', run: () => setBottomTab('symbols') },
      { id: 'restart', label: 'Loom: Restart Language Worker', shortcut: '', run: () => void handleRestartWorker() },
    ],
    [
      activeFile,
      handleBuild,
      handleCheck,
      handleClean,
      handleFormat,
      handleRestartWorker,
      handleRun,
      handleRunTests,
      handleSaveProject,
    ],
  );

  const filteredCommands = useMemo(() => {
    const q = paletteQuery.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter((c) => c.label.toLowerCase().includes(q));
  }, [commands, paletteQuery]);

  const failedTestFiles = useMemo(() => {
    if (!testResult) return [];
    const failed = new Set<string>();
    for (const tc of testResult.cases) {
      if (!tc.passed) failed.add(tc.file);
    }
    return [...failed];
  }, [testResult]);

  const testCasesByFile = useMemo(() => {
    const map = new Map<string, BrowserTestRunResult['cases']>();
    if (!testResult) return map;
    for (const f of testResult.files) map.set(f, []);
    for (const tc of testResult.cases) {
      const list = map.get(tc.file) ?? [];
      list.push(tc);
      map.set(tc.file, list);
    }
    return map;
  }, [testResult]);

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, minWidth: 0 }}>
      {/* Loom IDE Toolbar */}
      <div className="tb-app-toolbar" style={{ flexWrap: 'wrap', gap: 6 }}>
        <SelectMenu
          ariaLabel="New Loom template"
          variant="sm"
          prefix="Loom:"
          value={templateKind}
          options={[
            { value: 'app', label: 'Toolbox App' },
            { value: 'library', label: 'Library' },
            { value: 'cli', label: 'Portable Script' },
            { value: 'single', label: 'Single File' },
          ]}
          onChange={(val) => {
            if (val) applyStarterTemplate(val as LoomTemplateKind);
          }}
        />
        <Input
          aria-label="Loom project slug"
          value={projectSlug}
          onChange={(e) => onProjectSlugChange(e.target.value)}
          style={{ width: 124, height: 26 }}
        />
        <Button size="sm" variant="ghost" title="Save Loom Project" onClick={() => void handleSaveProject()}>
          <Icon name="save" size={13} /> Save
        </Button>
        {onRequestOpenProject ? (
          <Button size="sm" variant="ghost" title="Open Saved Project" onClick={onRequestOpenProject}>
            <Icon name="folder" size={13} /> Open
          </Button>
        ) : null}

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginLeft: 'auto' }}>
          <Button size="sm" variant="ghost" disabled={Boolean(busyAction)} onClick={() => void handleCheck()}>
            Check
          </Button>
          <Button size="sm" variant="ghost" disabled={Boolean(busyAction)} onClick={() => void handleBuild()}>
            Build
          </Button>
          <Button size="sm" variant="ghost" disabled={Boolean(busyAction)} onClick={() => void handleRunTests()}>
            Test
          </Button>
          <Button size="sm" variant="ghost" disabled={Boolean(busyAction)} onClick={() => void handleFormat()}>
            Format
          </Button>
          <Button size="sm" variant="ghost" onClick={handleClean}>
            Clean
          </Button>
          <Button
            size="sm"
            variant="ghost"
            title="Command Palette (Ctrl/Cmd+Shift+P)"
            onClick={() => {
              setPaletteOpen(true);
              setPaletteQuery('');
            }}
          >
            <Icon name="search" size={12} /> Commands
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={Boolean(busyAction)}
            onClick={() => void handleRun()}
          >
            <Icon name="play" size={12} /> {busyAction || 'Run'}
          </Button>
        </div>
      </div>

      {/* Worker crash recovery banner — never silently falls back to main-thread compilation */}
      {workerStatus === 'crashed' ? (
        <div
          role="alert"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: '6px 12px',
            background: 'var(--tb-surface-alt)',
            borderBottom: '1px solid var(--tb-border)',
            fontSize: 12,
          }}
        >
          <span style={{ color: 'var(--tb-danger)' }}>
            Loom language worker stopped: {workerError || 'Unexpected worker failure.'}
          </span>
          <Button size="sm" variant="primary" onClick={() => void handleRestartWorker()}>
            Restart Worker
          </Button>
        </div>
      ) : null}

      {/* Main split: Project Explorer + Editor/Bottom Panel */}
      <div style={{ flex: 1, display: 'flex', minHeight: 0, minWidth: 0 }}>
        {/* Project Explorer */}
        <aside
          aria-label="Loom project explorer"
          style={{
            width: 196,
            flexShrink: 0,
            borderRight: '1px solid var(--tb-border)',
            background: 'var(--tb-surface-alt)',
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '6px 8px',
              borderBottom: '1px solid var(--tb-border-subtle)',
              fontSize: 11,
              fontWeight: 600,
              color: 'var(--tb-text-secondary)',
            }}
          >
            <span>Files</span>
            <Button
              size="sm"
              variant="ghost"
              iconOnly
              aria-label="New Loom File"
              title="New File"
              onClick={() => {
                setNewFilePath('src/module.loom');
                setNewFileModalOpen(true);
              }}
            >
              <Icon name="plus" size={12} />
            </Button>
          </div>
          <div style={{ flex: 1, overflow: 'auto', padding: 6, display: 'flex', flexDirection: 'column', gap: 2 }}>
            {sortedFilePaths.map((path) => {
              const fileDiags = diagnosticsByFile.get(path) ?? [];
              const fileErrors = fileDiags.filter((d) => d.severity === 'error').length;
              const isSelected = activeFile === path;
              const isDirtyFile = Boolean(dirtyFiles[path]);
              return (
                <div
                  key={path}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '4px 6px',
                    borderRadius: 'var(--tb-radius-xs)',
                    background: isSelected ? 'var(--tb-surface-active)' : 'transparent',
                    fontSize: 11.5,
                  }}
                >
                  <button
                    type="button"
                    style={{
                      flex: 1,
                      minWidth: 0,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      border: 'none',
                      background: 'none',
                      color: 'var(--tb-text)',
                      cursor: 'pointer',
                      padding: 0,
                      textAlign: 'left',
                    }}
                    onClick={() => {
                      setOpenTabs((prev) => (prev.includes(path) ? prev : [...prev, path]));
                      setActiveFile(path);
                    }}
                  >
                    <FileTypeIcon name={path.split('/').pop() || path} kind="file" size={14} />
                    <span
                      style={{
                        flex: 1,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {path}
                      {isDirtyFile ? ' *' : ''}
                    </span>
                  </button>
                  {fileErrors > 0 ? <Badge tone="danger">{fileErrors}</Badge> : null}
                  <button
                    type="button"
                    aria-label={`Rename ${path}`}
                    title={`Rename ${path}`}
                    className="tb-chip-close-btn"
                    onClick={() => {
                      setRenameTarget(path);
                      setRenameValue(path);
                    }}
                  >
                    <Icon name="edit" size={10} />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${path}`}
                    title={`Delete ${path}`}
                    className="tb-chip-close-btn"
                    onClick={() => setDeleteTarget(path)}
                  >
                    <Icon name="close" size={10} />
                  </button>
                </div>
              );
            })}
          </div>
          <div
            style={{
              padding: '6px 8px',
              borderTop: '1px solid var(--tb-border-subtle)',
              fontSize: 11,
              color: 'var(--tb-text-muted)',
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={formatOnSave}
                onChange={(e) => setFormatOnSave(e.target.checked)}
              />
              <span>Format on save</span>
            </label>
          </div>
        </aside>

        {/* Right of Explorer: Open Editor Tabs + CodeMirror + Bottom Panel */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0 }}>
          {/* Open file tabs */}
          <div className="tb-app-tabs" role="tablist" aria-label="Open Loom files">
            {openTabs.map((tabPath) => (
              <div
                key={tabPath}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeFile === tabPath}
                  className={`tb-app-tab ${activeFile === tabPath ? 'is-active' : ''}`.trim()}
                  onClick={() => setActiveFile(tabPath)}
                >
                  {tabPath}
                  {dirtyFiles[tabPath] ? ' *' : ''}
                </button>
                {openTabs.length > 1 ? (
                  <button
                    type="button"
                    aria-label={`Close ${tabPath}`}
                    className="tb-chip-close-btn"
                    onClick={() => {
                      setOpenTabs((prev) => {
                        const next = prev.filter((p) => p !== tabPath);
                        if (activeFile === tabPath && next.length > 0) {
                          setActiveFile(next[next.length - 1]!);
                        }
                        return next;
                      });
                    }}
                  >
                    <Icon name="close" size={10} />
                  </button>
                ) : null}
              </div>
            ))}
          </div>

          {/* CodeMirror 6 Editor */}
          <div style={{ flex: 1, minHeight: 160, display: 'flex', flexDirection: 'column' }}>
            <CodeMirrorPane
              filePath={activeFile}
              ariaLabel={`Loom editor ${activeFile}`}
              theme={theme}
              value={files[activeFile] ?? ''}
              extraExtensions={ideExtensions}
              revealLocation={revealLocation}
              onChange={(val) => handleFileChange(activeFile, val)}
              onCursorChange={setCursor}
              onSave={() => void handleSaveProject()}
            />
          </div>

          {/* Bottom Panel: Diagnostics / Tests / Permissions / Output / Symbols */}
          <div
            style={{
              height: 196,
              borderTop: '1px solid var(--tb-border)',
              display: 'flex',
              flexDirection: 'column',
              background: 'var(--tb-surface-alt)',
              flexShrink: 0,
            }}
          >
            <div className="tb-app-tabs" role="tablist" aria-label="Loom analysis panels">
              <button
                type="button"
                role="tab"
                aria-selected={bottomTab === 'diagnostics'}
                className={`tb-app-tab ${bottomTab === 'diagnostics' ? 'is-active' : ''}`.trim()}
                onClick={() => setBottomTab('diagnostics')}
              >
                Diagnostics ({errorCount}/{warningCount})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={bottomTab === 'tests'}
                className={`tb-app-tab ${bottomTab === 'tests' ? 'is-active' : ''}`.trim()}
                onClick={() => setBottomTab('tests')}
              >
                Tests{testResult ? ` (${testResult.passed}/${testResult.total})` : ''}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={bottomTab === 'permissions'}
                className={`tb-app-tab ${bottomTab === 'permissions' ? 'is-active' : ''}`.trim()}
                onClick={() => setBottomTab('permissions')}
              >
                Permissions
                {permissionsReport ? ` (${permissionsReport.items.length})` : ''}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={bottomTab === 'packages'}
                className={`tb-app-tab ${bottomTab === 'packages' ? 'is-active' : ''}`.trim()}
                onClick={() => setBottomTab('packages')}
              >
                Packages
                {projectInfo && Object.keys(projectInfo.dependencies).length > 0
                  ? ` (${Object.keys(projectInfo.dependencies).length})`
                  : ''}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={bottomTab === 'output'}
                className={`tb-app-tab ${bottomTab === 'output' ? 'is-active' : ''}`.trim()}
                onClick={() => setBottomTab('output')}
              >
                Output
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={bottomTab === 'symbols'}
                className={`tb-app-tab ${bottomTab === 'symbols' ? 'is-active' : ''}`.trim()}
                onClick={() => {
                  setBottomTab('symbols');
                  void refreshSymbols(activeFile, symbolQuery);
                }}
              >
                Symbols
              </button>
            </div>

            <div style={{ flex: 1, overflow: 'auto', padding: '8px 10px', fontSize: 12 }}>
              {/* Diagnostics panel */}
              {bottomTab === 'diagnostics' ? (
                diagnostics.length === 0 ? (
                  <div style={{ color: 'var(--tb-text-muted)' }}>
                    No diagnostics. Loom code passed parsing, type checking, and target checks.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {[...diagnosticsByFile.entries()].map(([file, items]) => (
                      <div key={file}>
                        <div
                          style={{
                            fontSize: 11,
                            fontWeight: 600,
                            color: 'var(--tb-text-secondary)',
                            marginBottom: 4,
                          }}
                        >
                          {file} ({items.length})
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          {items.map((d, idx) => (
                            <button
                              key={`${file}-${d.code}-${d.startLine}-${d.startCol}-${idx}`}
                              type="button"
                              onClick={() =>
                                navigateToLocation({
                                  file: d.file,
                                  line: d.startLine,
                                  col: d.startCol,
                                })
                              }
                              style={{
                                display: 'flex',
                                alignItems: 'flex-start',
                                gap: 6,
                                textAlign: 'left',
                                background: 'var(--tb-surface)',
                                border: '1px solid var(--tb-border-subtle)',
                                borderRadius: 'var(--tb-radius-xs)',
                                padding: '5px 8px',
                                color: 'var(--tb-text)',
                                cursor: 'pointer',
                                fontSize: 11.5,
                              }}
                            >
                              <Badge
                                tone={
                                  d.severity === 'error'
                                    ? 'danger'
                                    : d.severity === 'warning'
                                      ? 'warn'
                                      : 'neutral'
                                }
                              >
                                {d.code}
                              </Badge>
                              <span style={{ flex: 1 }}>
                                {d.message}
                                {d.hint ? (
                                  <span style={{ display: 'block', color: 'var(--tb-text-muted)', fontSize: 11 }}>
                                    Hint: {d.hint}
                                  </span>
                                ) : null}
                              </span>
                              <span
                                style={{
                                  fontFamily: 'var(--tb-font-mono)',
                                  fontSize: 10.5,
                                  color: 'var(--tb-text-muted)',
                                }}
                              >
                                {d.startLine}:{d.startCol}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )
              ) : null}

              {/* Tests panel */}
              {bottomTab === 'tests' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <Button size="sm" variant="primary" onClick={() => void handleRunTests()}>
                      Run All Tests
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void handleRunTests([activeFile])}
                    >
                      Run Current File
                    </Button>
                    {failedTestFiles.length > 0 ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void handleRunTests(failedTestFiles)}
                      >
                        Rerun Failed ({failedTestFiles.length})
                      </Button>
                    ) : null}
                    {testResult ? (
                      <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--tb-text-secondary)' }}>
                        {testResult.passed} passed · {testResult.failed} failed · {testResult.total} total ({testResult.durationMs}ms)
                      </span>
                    ) : null}
                  </div>
                  {!testResult ? (
                    <div style={{ color: 'var(--tb-text-muted)' }}>
                      Click &ldquo;Run All Tests&rdquo; to execute <code>std/test</code> suites.
                    </div>
                  ) : testResult.files.length === 0 ? (
                    <div style={{ color: 'var(--tb-text-muted)' }}>
                      No test files discovered. Add files under <code>tests/*.loom</code> or <code>*.test.loom</code>.
                    </div>
                  ) : (
                    [...testCasesByFile.entries()].map(([suiteFile, suiteCases]) => {
                      const suitePassed = suiteCases.filter((c) => c.passed).length;
                      const suiteFailed = suiteCases.filter((c) => !c.passed).length;
                      const suiteDiags = testResult.diagnostics.filter((d) => d.file === suiteFile);
                      return (
                        <div key={suiteFile} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 11.5 }}>
                            <span>{suiteFile}</span>
                            <Badge tone={suiteFailed > 0 || suiteDiags.length > 0 ? 'danger' : 'ok'}>
                              {suiteDiags.length > 0 && suiteCases.length === 0
                                ? 'compile error'
                                : `${suitePassed}/${suiteCases.length}`}
                            </Badge>
                          </div>
                          {suiteDiags.map((sd, idx) => (
                            <button
                              key={`${suiteFile}-diag-${idx}`}
                              type="button"
                              onClick={() =>
                                navigateToLocation({ file: sd.file, line: sd.startLine, col: sd.startCol })
                              }
                              style={{
                                textAlign: 'left',
                                border: 'none',
                                background: 'none',
                                color: 'var(--tb-danger)',
                                fontSize: 11,
                                cursor: 'pointer',
                                padding: 0,
                              }}
                            >
                              [{sd.code}] {sd.message} ({sd.startLine}:{sd.startCol})
                            </button>
                          ))}
                          {suiteCases.map((tc) => (
                            <button
                              key={`${suiteFile}-${tc.suite}-${tc.name}`}
                              type="button"
                              onClick={() =>
                                navigateToLocation({
                                  file: tc.file,
                                  line: tc.line ?? 1,
                                  col: tc.col ?? 1,
                                })
                              }
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 6,
                                textAlign: 'left',
                                background: 'var(--tb-surface)',
                                border: '1px solid var(--tb-border-subtle)',
                                borderRadius: 'var(--tb-radius-xs)',
                                padding: '4px 8px',
                                color: 'var(--tb-text)',
                                cursor: 'pointer',
                                fontSize: 11.5,
                              }}
                            >
                              <Badge tone={tc.passed ? 'ok' : 'danger'}>
                                {tc.passed ? 'PASS' : 'FAIL'}
                              </Badge>
                              <span style={{ fontFamily: 'var(--tb-font-mono)' }}>{tc.name}</span>
                              {tc.error ? (
                                <span style={{ color: 'var(--tb-danger)', fontSize: 11, flex: 1 }}>
                                  — {tc.error}
                                </span>
                              ) : null}
                              <span style={{ marginLeft: 'auto', fontSize: 10.5, color: 'var(--tb-text-muted)' }}>
                                {tc.durationMs}ms
                              </span>
                            </button>
                          ))}
                        </div>
                      );
                    })
                  )}
                </div>
              ) : null}

              {/* Permission Inspector panel */}
              {bottomTab === 'permissions' ? (
                !permissionsReport ? (
                  <div style={{ color: 'var(--tb-text-muted)' }}>Inspecting permissions...</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 600 }}>Required Permissions</span>
                      {permissionsReport.allowOrigins.length > 0 ? (
                        <span style={{ fontSize: 11, color: 'var(--tb-text-secondary)' }}>
                          Allowed origins: {permissionsReport.allowOrigins.join(', ')}
                        </span>
                      ) : null}
                    </div>
                    {permissionsReport.items.length === 0 ? (
                      <div style={{ color: 'var(--tb-text-muted)' }}>
                        No Toolbox permissions required by this workspace.
                      </div>
                    ) : (
                      permissionsReport.items.map((entry) => (
                        <div
                          key={entry.permission}
                          style={{
                            background: 'var(--tb-surface)',
                            border: '1px solid var(--tb-border-subtle)',
                            borderRadius: 'var(--tb-radius-xs)',
                            padding: '6px 8px',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 4,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <code style={{ fontFamily: 'var(--tb-font-mono)', fontWeight: 600 }}>
                              {entry.permission}
                            </code>
                            <Badge
                              tone={
                                entry.source === 'denied'
                                  ? 'danger'
                                  : entry.source === 'inferred'
                                    ? 'warn'
                                    : 'ok'
                              }
                            >
                              {entry.source}
                            </Badge>
                            {entry.conflict ? (
                              <span style={{ fontSize: 11, color: 'var(--tb-danger)' }}>
                                {entry.conflict}
                              </span>
                            ) : null}
                          </div>
                          {entry.sites.length > 0 ? (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                              {entry.sites.map((loc, idx) => (
                                <button
                                  key={`${entry.permission}-${loc.file}-${loc.line}-${idx}`}
                                  type="button"
                                  onClick={() =>
                                    navigateToLocation({ file: loc.file, line: loc.line, col: loc.col })
                                  }
                                  style={{
                                    border: '1px solid var(--tb-border)',
                                    background: 'var(--tb-surface-alt)',
                                    borderRadius: 'var(--tb-radius-xs)',
                                    padding: '2px 6px',
                                    fontSize: 10.5,
                                    fontFamily: 'var(--tb-font-mono)',
                                    color: 'var(--tb-text-secondary)',
                                    cursor: 'pointer',
                                  }}
                                >
                                  {loc.api} @ {loc.file}:{loc.line}
                                </button>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      ))
                    )}
                    {permissionsReport.conflicts.length > 0 ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <div style={{ fontWeight: 600, color: 'var(--tb-danger)', fontSize: 11.5 }}>
                          Permission Conflicts ({permissionsReport.conflicts.length})
                        </div>
                        {permissionsReport.conflicts.map((c, idx) => (
                          <button
                            key={`${c.code}-${c.file}-${c.startLine}-${idx}`}
                            type="button"
                            onClick={() =>
                              navigateToLocation({ file: c.file, line: c.startLine, col: c.startCol })
                            }
                            style={{
                              textAlign: 'left',
                              background: 'var(--tb-surface)',
                              border: '1px solid var(--tb-danger)',
                              borderRadius: 'var(--tb-radius-xs)',
                              padding: '4px 8px',
                              color: 'var(--tb-danger)',
                              cursor: 'pointer',
                              fontSize: 11.5,
                            }}
                          >
                            [{c.code}] {c.message} ({c.file}:{c.startLine})
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                )
              ) : null}

              {/* Packages panel */}
              {bottomTab === 'packages' ? (
                <LoomPackageManagerPanel
                  files={files}
                  projectInfo={projectInfo}
                  diagnostics={diagnostics}
                  permissionsReport={permissionsReport}
                  registryProvider={registryProvider}
                  onUpdateWorkspaceFile={(targetPath, nextContent) => {
                    handleFileChange(targetPath, nextContent);
                    void (async () => {
                      const nextVer = (versionsRef.current[targetPath] ?? 0) + 1;
                      versionsRef.current[targetPath] = nextVer;
                      await client.changeDocument(workspaceId, targetPath, nextContent, nextVer).catch(() => {});
                      const info = await client.getProjectInfo(workspaceId).catch(() => null);
                      if (info) setProjectInfo(info);
                    })();
                  }}
                  onStatusMessage={onStatusMessage}
                  onRunPrePublishCheck={async () => {
                    await flushPendingChanges();
                    const diags = await client.getDiagnostics(workspaceId);
                    setDiagnostics(diags);
                    const errs = diags.filter((d) => d.severity === 'error');
                    if (errs.length > 0) {
                      return { ok: false, error: `Fix ${errs.length} compiler error(s) before publishing.` };
                    }
                    const tests = await client.runTests(workspaceId);
                    setTestResult(tests);
                    if (!tests.ok) {
                      return { ok: false, error: `${tests.failed} test(s) failed.` };
                    }
                    return { ok: true };
                  }}
                />
              ) : null}

              {/* Output & References panel */}
              {bottomTab === 'output' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {buildResult ? (
                    <div
                      style={{
                        background: 'var(--tb-surface)',
                        border: '1px solid var(--tb-border-subtle)',
                        borderRadius: 'var(--tb-radius-xs)',
                        padding: '6px 8px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Badge tone={buildResult.ok ? 'ok' : 'danger'}>
                          {buildResult.ok ? 'BUILD OK' : 'BUILD FAILED'}
                        </Badge>
                        <span>
                          Target: <strong>{buildResult.target}</strong> · Size:{' '}
                          {formatBytes(computeBuildBytes(buildResult))} · {buildResult.durationMs}ms
                        </span>
                      </div>
                      {buildResult.manifest ? (
                        <div style={{ fontSize: 11, color: 'var(--tb-text-secondary)' }}>
                          Package: {buildResult.manifest.id} v{buildResult.manifest.version} · Permissions:{' '}
                          {buildResult.inferredPermissions.length > 0
                            ? buildResult.inferredPermissions.join(', ')
                            : 'none'}
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {scriptResult ? (
                    <div
                      style={{
                        background: 'var(--tb-surface)',
                        border: '1px solid var(--tb-border-subtle)',
                        borderRadius: 'var(--tb-radius-xs)',
                        padding: '6px 8px',
                        fontFamily: 'var(--tb-font-mono)',
                        fontSize: 11,
                      }}
                    >
                      <div style={{ marginBottom: 4, fontWeight: 600 }}>
                        Script Output ({scriptResult.durationMs}ms)
                      </div>
                      {scriptResult.stdout.map((line, i) => (
                        <div key={`out-${i}`}>{line}</div>
                      ))}
                      {scriptResult.stderr.map((line, i) => (
                        <div key={`err-${i}`} style={{ color: 'var(--tb-danger)' }}>
                          {line}
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {references.length > 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <div style={{ fontWeight: 600, fontSize: 11.5 }}>
                        References ({references.length})
                      </div>
                      {references.map((loc, idx) => (
                        <button
                          key={`${loc.file}-${loc.line}-${loc.col}-${idx}`}
                          type="button"
                          onClick={() => navigateToLocation(loc)}
                          style={{
                            textAlign: 'left',
                            background: 'var(--tb-surface)',
                            border: '1px solid var(--tb-border-subtle)',
                            borderRadius: 'var(--tb-radius-xs)',
                            padding: '4px 8px',
                            fontFamily: 'var(--tb-font-mono)',
                            fontSize: 11,
                            color: 'var(--tb-text)',
                            cursor: 'pointer',
                          }}
                        >
                          {loc.file}:{loc.line}:{loc.col}
                          {loc.preview ? ` — ${loc.preview}` : ''}
                        </button>
                      ))}
                    </div>
                  ) : null}

                  {!buildResult && !scriptResult && references.length === 0 ? (
                    <div style={{ color: 'var(--tb-text-muted)' }}>
                      Build results, portable script output, and Find References results appear here.
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* Symbols panel */}
              {bottomTab === 'symbols' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <Input
                    aria-label="Filter workspace symbols"
                    value={symbolQuery}
                    onChange={(e) => setSymbolQuery(e.target.value)}
                    placeholder="Filter symbols across workspace..."
                    style={{ height: 26 }}
                  />
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <div>
                      <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--tb-text-secondary)', marginBottom: 4 }}>
                        Current File ({docSymbols.length})
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                        {docSymbols.map((sym, idx) => (
                          <button
                            key={`doc-${sym.name}-${sym.range.startLine}-${idx}`}
                            type="button"
                            onClick={() =>
                              navigateToLocation({
                                file: sym.file,
                                line: sym.range.startLine,
                                col: sym.range.startCol,
                              })
                            }
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 6,
                              textAlign: 'left',
                              background: 'var(--tb-surface)',
                              border: '1px solid var(--tb-border-subtle)',
                              borderRadius: 'var(--tb-radius-xs)',
                              padding: '3px 6px',
                              fontSize: 11,
                              color: 'var(--tb-text)',
                              cursor: 'pointer',
                            }}
                          >
                            <Badge>{sym.kind}</Badge>
                            <span style={{ fontFamily: 'var(--tb-font-mono)' }}>{sym.name}</span>
                            <span style={{ marginLeft: 'auto', color: 'var(--tb-text-muted)' }}>
                              :{sym.range.startLine}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--tb-text-secondary)', marginBottom: 4 }}>
                        Workspace ({workspaceSymbols.length})
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                        {workspaceSymbols.slice(0, 30).map((sym, idx) => (
                          <button
                            key={`ws-${sym.file}-${sym.name}-${sym.range.startLine}-${idx}`}
                            type="button"
                            onClick={() =>
                              navigateToLocation({
                                file: sym.file,
                                line: sym.range.startLine,
                                col: sym.range.startCol,
                              })
                            }
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 6,
                              textAlign: 'left',
                              background: 'var(--tb-surface)',
                              border: '1px solid var(--tb-border-subtle)',
                              borderRadius: 'var(--tb-radius-xs)',
                              padding: '3px 6px',
                              fontSize: 11,
                              color: 'var(--tb-text)',
                              cursor: 'pointer',
                            }}
                          >
                            <Badge>{sym.kind}</Badge>
                            <span style={{ fontFamily: 'var(--tb-font-mono)' }}>{sym.name}</span>
                            <span style={{ marginLeft: 'auto', color: 'var(--tb-text-muted)' }}>
                              {sym.file}:{sym.range.startLine}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {/* Loom Status Bar */}
      <div className="tb-app-statusbar" aria-label="Loom status bar">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <strong>Loom</strong>
          <span>
            {projectInfo ? `${projectInfo.name} (${projectInfo.target})` : projectSlug}
          </span>
          <span>
            {errorCount} err / {warningCount} warn
          </span>
          <span>
            Worker: {workerStatus === 'ready' ? 'Ready' : workerStatus === 'analyzing' ? 'Analyzing' : workerStatus}
          </span>
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
          <span>
            Ln {cursor.line}, Col {cursor.col}
          </span>
          <span>{formatOnSave ? 'Fmt: Auto' : 'Fmt: Manual'}</span>
        </span>
      </div>

      {/* New File Dialog */}
      <Dialog
        open={newFileModalOpen}
        title="New Loom File"
        onClose={() => setNewFileModalOpen(false)}
        footer={
          <>
            <Button size="sm" onClick={() => setNewFileModalOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" onClick={() => void handleCreateFile()}>
              Create
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label htmlFor="tb-loom-new-file" style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
            Relative file path (e.g. <code>src/utils.loom</code> or <code>tests/utils.test.loom</code>)
          </label>
          <Input
            id="tb-loom-new-file"
            value={newFilePath}
            onChange={(e) => setNewFilePath(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleCreateFile();
            }}
          />
        </div>
      </Dialog>

      {/* Rename File Dialog */}
      <Dialog
        open={Boolean(renameTarget)}
        title="Rename File"
        onClose={() => setRenameTarget(null)}
        footer={
          <>
            <Button size="sm" onClick={() => setRenameTarget(null)}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" onClick={() => void handleConfirmRename()}>
              Rename
            </Button>
          </>
        }
      >
        <Input
          aria-label="New file path"
          value={renameValue}
          onChange={(e) => setRenameValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void handleConfirmRename();
          }}
        />
      </Dialog>

      {/* Delete File Confirmation Dialog */}
      <Dialog
        open={Boolean(deleteTarget)}
        title="Delete File"
        onClose={() => setDeleteTarget(null)}
        footer={
          <>
            <Button size="sm" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button size="sm" variant="danger" onClick={() => void handleConfirmDelete()}>
              Delete
            </Button>
          </>
        }
      >
        <div style={{ fontSize: 12.5, color: 'var(--tb-text-secondary)' }}>
          Remove <code>{deleteTarget}</code> from this Loom workspace?
        </div>
      </Dialog>

      {/* Command Palette Dialog */}
      <Dialog
        open={paletteOpen}
        title="Loom Commands"
        onClose={() => setPaletteOpen(false)}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <Input
            aria-label="Search Loom commands"
            value={paletteQuery}
            onChange={(e) => setPaletteQuery(e.target.value)}
            placeholder="Type a Loom command..."
          />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 260, overflow: 'auto' }}>
            {filteredCommands.map((cmd) => (
              <button
                key={cmd.id}
                type="button"
                className="tb-app-list-item"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  border: '1px solid var(--tb-border-subtle)',
                  background: 'var(--tb-surface)',
                  color: 'var(--tb-text)',
                  cursor: 'pointer',
                  textAlign: 'left',
                  padding: '6px 10px',
                }}
                onClick={() => {
                  setPaletteOpen(false);
                  cmd.run();
                }}
              >
                <span>{cmd.label}</span>
                {cmd.shortcut ? (
                  <span style={{ fontSize: 11, color: 'var(--tb-text-muted)', fontFamily: 'var(--tb-font-mono)' }}>
                    {cmd.shortcut}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        </div>
      </Dialog>
    </div>
  );
}
