import type { MetaBlockDecl } from '../lang-core/ast';
import { checkModuleGraph } from '../lang-core/checker';
import type { Diagnostic, SourceSpan } from '../lang-core/diagnostics';
import { lowerToHir, type TreeShakeStats } from '../lang-core/hir';
import { buildModuleGraph, MemorySourceHost, type SourceHost } from '../lang-core/module-graph';
import { parse } from '../lang-core/parser';
import type { ModuleSignature } from '../lang-core/types';
import { emitJavaScript } from '../lang-codegen-js/emitter';
import type { SourceMapV3 } from '../lang-codegen-js/sourcemap';
import { getStdModuleSignatures } from '../lang-stdlib/signatures';
import {
  ALL_PERMISSIONS,
  normalizeHttpsOrigin,
  SYSTEM_ONLY_PERMISSIONS,
  validateAppManifest,
  validateAppSource,
  type AppCategory,
  type AppManifest,
  type AppPermission,
  type AppSourceBundle,
} from '../../src/runtime/manifest';
import { serializeAppPackage } from '../../src/runtime/packaging';
import { TOOLBOX_RUNTIME_IMPLEMENTATIONS } from './runtime';
import { getToolboxModuleSignatures } from './signatures';

export interface CompileToolboxOptions {
  /** Entry `.loom` file path (default `"src/main.loom"` if `project.loom` exists, else `"main.loom"`) */
  entryPath?: string;
  /** Optional static text assets bundled into `source.files` */
  assets?: Record<string, string>;
  /** Developer metadata for the generated manifest */
  developer?: { id: string; name: string };
  /** Enable HIR call-graph tree shaking (default true) */
  treeShake?: boolean;
}

export interface CompileMetrics {
  timingsMs: {
    moduleGraph: number;
    typeCheck: number;
    hirLower: number;
    emitJs: number;
    packageTbapp: number;
    total: number;
  };
  bundleBytes: {
    js: number;
    workerJs: number;
    css: number;
    html: number;
    assets: number;
    tbapp: number;
  };
}

export interface CompileToolboxResult {
  ok: boolean;
  diagnostics: Diagnostic[];
  manifest?: AppManifest;
  source?: AppSourceBundle;
  tbappJson?: string;
  sourceMap?: SourceMapV3;
  inferredPermissions: AppPermission[];
  treeShakeStats?: TreeShakeStats;
  metrics?: CompileMetrics;
}

const DEFAULT_LOOM_CSS = `
:root { color-scheme: light dark; }
* { box-sizing: border-box; }
body {
  margin: 0;
  padding: 18px;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif;
  background: var(--tb-bg, #0f1115);
  color: var(--tb-fg, #f3f4f6);
  line-height: 1.5;
  font-size: 14px;
}
.loom-col { display: flex; flex-direction: column; gap: 12px; }
.loom-row { display: flex; flex-direction: row; align-items: center; gap: 8px; flex-wrap: wrap; }
.loom-grid { display: grid; gap: 12px; }
.loom-section { display: flex; flex-direction: column; gap: 10px; }
.loom-spacer { flex: 1 1 auto; }
.loom-divider { border: 0; border-top: 1px solid var(--tb-border, rgba(148,163,184,0.2)); margin: 4px 0; }
.loom-heading { margin: 0; font-size: 20px; font-weight: 600; letter-spacing: -0.02em; }
.loom-subheading { margin: 0; font-size: 15px; font-weight: 600; letter-spacing: -0.01em; }
.loom-text { margin: 0; font-size: 14px; color: var(--tb-fg, #f3f4f6); }
.loom-muted { margin: 0; font-size: 12.5px; color: var(--tb-fg-muted, #9ca3af); }
.loom-card {
  padding: 14px;
  border-radius: 10px;
  background: var(--tb-surface, rgba(255,255,255,0.04));
  border: 1px solid var(--tb-border, rgba(148,163,184,0.18));
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.loom-stat {
  padding: 12px 14px;
  border-radius: 10px;
  background: var(--tb-surface, rgba(255,255,255,0.04));
  border: 1px solid var(--tb-border, rgba(148,163,184,0.16));
}
.loom-stat-label { font-size: 12px; color: var(--tb-fg-muted, #9ca3af); }
.loom-stat-value { font-size: 20px; font-weight: 600; margin-top: 2px; }
.loom-stat-sub { font-size: 11.5px; color: var(--tb-fg-muted, #9ca3af); margin-top: 2px; }
.loom-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 500;
  background: var(--tb-accent-soft, rgba(59,130,246,0.16));
  color: var(--tb-accent, #60a5fa);
}
.loom-badge-success { background: rgba(16,185,129,0.16); color: #34d399; }
.loom-badge-warn { background: rgba(245,158,11,0.16); color: #fbbf24; }
.loom-badge-danger { background: rgba(239,68,68,0.16); color: #f87171; }
.loom-btn {
  padding: 7px 14px;
  border-radius: 8px;
  border: 1px solid var(--tb-border, rgba(148,163,184,0.22));
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  background: transparent;
  color: inherit;
}
.loom-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.loom-btn-primary { background: var(--tb-accent, #3b82f6); color: #ffffff; border-color: transparent; }
.loom-btn-secondary { background: var(--tb-surface, rgba(255,255,255,0.06)); }
.loom-btn-danger { background: rgba(239,68,68,0.16); color: #f87171; border-color: rgba(239,68,68,0.3); }
.loom-btn-ghost { border-color: transparent; }
.loom-input, .loom-textarea, .loom-select {
  padding: 7px 10px;
  border-radius: 8px;
  border: 1px solid var(--tb-border, rgba(148,163,184,0.24));
  background: var(--tb-input-bg, rgba(255,255,255,0.04));
  color: inherit;
  font: inherit;
  min-width: 140px;
}
.loom-textarea { min-height: 72px; resize: vertical; width: 100%; }
.loom-checkbox { display: inline-flex; align-items: center; gap: 8px; cursor: pointer; }
.loom-tabs { display: flex; gap: 4px; flex-wrap: wrap; }
.loom-tab {
  padding: 6px 12px;
  border-radius: 999px;
  border: 1px solid var(--tb-border, rgba(148,163,184,0.2));
  background: transparent;
  color: inherit;
  font-size: 12.5px;
  cursor: pointer;
}
.loom-tab-active { background: var(--tb-accent, #3b82f6); color: #ffffff; border-color: transparent; }
.loom-empty, .loom-loading {
  padding: 20px;
  border-radius: 10px;
  border: 1px dashed var(--tb-border, rgba(148,163,184,0.24));
  text-align: center;
}
.loom-empty-title { margin: 0 0 4px 0; font-weight: 600; }
.loom-error {
  padding: 10px 14px;
  border-radius: 8px;
  background: rgba(239,68,68,0.12);
  border: 1px solid rgba(239,68,68,0.32);
  color: #fca5a5;
}
.loom-error-detail { margin-top: 4px; font-size: 12px; opacity: 0.9; }
.loom-progress-wrap { display: flex; flex-direction: column; gap: 4px; }
.loom-progress-track { height: 8px; border-radius: 999px; background: rgba(148,163,184,0.2); overflow: hidden; }
.loom-progress-fill { height: 100%; border-radius: 999px; background: var(--tb-accent, #3b82f6); }
.loom-chart { display: flex; flex-direction: column; gap: 8px; }
.loom-chart-row { display: flex; flex-direction: column; gap: 4px; }
.loom-chart-meta { display: flex; justify-content: space-between; font-size: 12.5px; }
.loom-chart-track { height: 10px; border-radius: 6px; background: rgba(148,163,184,0.16); overflow: hidden; }
.loom-chart-bar { height: 100%; border-radius: 6px; background: var(--tb-accent, #3b82f6); }
.loom-table-wrap { width: 100%; overflow-x: auto; }
.loom-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.loom-table th, .loom-table td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--tb-border, rgba(148,163,184,0.16)); }
.loom-table th { font-size: 12px; color: var(--tb-fg-muted, #9ca3af); font-weight: 600; }
.loom-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.loom-each { display: flex; flex-direction: column; gap: 8px; }
.loom-modal-backdrop { position: fixed; inset: 0; background: rgba(0,0,0,0.55); display: flex; align-items: center; justify-content: center; padding: 16px; }
.loom-modal { width: min(440px, 100%); padding: 16px; border-radius: 12px; background: var(--tb-bg, #181b22); border: 1px solid var(--tb-border, rgba(148,163,184,0.25)); display: flex; flex-direction: column; gap: 12px; }
.loom-modal-head { display: flex; justify-content: space-between; align-items: center; }
@media (max-width: 600px) {
  .loom-grid { grid-template-columns: 1fr !important; }
}
`.trim();

const DEFAULT_LOOM_HTML = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /></head>
<body><div id="app"></div></body>
</html>`;

const VALID_CATEGORIES = new Set<AppCategory>([
  'files',
  'development',
  'productivity',
  'utilities',
  'media',
  'communication',
  'assistant',
  'experiments',
]);

function getCombinedExternalModules(): Map<string, ModuleSignature> {
  const combined = getStdModuleSignatures();
  for (const [k, v] of getToolboxModuleSignatures().entries()) {
    combined.set(k, v);
  }
  return combined;
}

function asString(v: string | string[] | Record<string, string> | undefined): string | undefined {
  return typeof v === 'string' ? v : undefined;
}

function asStringArray(v: string | string[] | Record<string, string> | undefined): string[] {
  if (Array.isArray(v)) return v;
  if (typeof v === 'string') return [v];
  return [];
}

function asRecord(v: string | string[] | Record<string, string> | undefined): Record<string, string> {
  if (v && typeof v === 'object' && !Array.isArray(v)) return v;
  return {};
}

export async function compileLoomProject(
  host: SourceHost,
  options: CompileToolboxOptions = {},
): Promise<CompileToolboxResult> {
  const tStart = performance.now();
  const diagnostics: Diagnostic[] = [];

  // 1. Inspect optional project.loom manifest
  let projectMeta: MetaBlockDecl | undefined;
  const projectRaw = host.readFile('project.loom');
  if (projectRaw !== null) {
    const parsedProj = parse(projectRaw, 'project.loom');
    diagnostics.push(...parsedProj.diagnostics);
    projectMeta = parsedProj.program.declarations.find(
      (d): d is MetaBlockDecl => d.kind === 'MetaBlockDecl' && (d.header === 'project' || d.header === 'app'),
    );
  }

  const projectEntryField = asString(projectMeta?.fields.entry);
  const entryPath =
    options.entryPath ??
    projectEntryField ??
    (host.exists('src/main.loom') ? 'src/main.loom' : 'main.loom');

  // 2. Build module graph & typecheck
  const externalModules = getCombinedExternalModules();
  const tGraphStart = performance.now();
  const graph = buildModuleGraph(entryPath, host, externalModules);
  const tGraphMs = performance.now() - tGraphStart;

  const tCheckStart = performance.now();
  const checked = checkModuleGraph(graph, externalModules);
  const tCheckMs = performance.now() - tCheckStart;
  diagnostics.push(...checked.diagnostics);

  // 3. Locate inline `app { ... }` blocks across all modules & reject ambiguity (E405)
  const inlineAppMetas: MetaBlockDecl[] = [];
  for (const modId of graph.orderedIds) {
    const mod = graph.modules.get(modId);
    if (!mod) continue;
    for (const decl of mod.program.declarations) {
      if (decl.kind === 'MetaBlockDecl' && decl.header === 'app') {
        inlineAppMetas.push(decl);
      }
    }
  }

  if (projectMeta && inlineAppMetas.length > 0) {
    diagnostics.push({
      code: 'E405',
      severity: 'error',
      message: 'Conflicting application metadata: both `project.loom` and an inline `app { ... }` block are present.',
      span: inlineAppMetas[0]!.span,
      hint: 'Keep metadata in `project.loom` for multi-file projects, or remove `project.loom` for single-file apps.',
    });
  } else if (inlineAppMetas.length > 1) {
    diagnostics.push({
      code: 'E405',
      severity: 'error',
      message: 'Multiple inline `app { ... }` blocks found across project modules.',
      span: inlineAppMetas[1]!.span,
      hint: 'Define application metadata in a single place.',
    });
  }

  const metaBlock = projectMeta ?? inlineAppMetas[0];
  const metaSpan: SourceSpan = metaBlock?.span ?? { file: entryPath, start: 0, end: 0, line: 1, col: 1 };

  // 4. Lower to HIR & run call-graph tree-shaking
  const tHirStart = performance.now();
  const hir = lowerToHir(checked, { treeShake: options.treeShake ?? true });
  const tHirMs = performance.now() - tHirStart;

  // 5. Permission provenance, extra_permissions, deny_permissions, and network origin checks
  const inferredSet = new Set<AppPermission>();
  const deniedSet = new Set<string>(asStringArray(metaBlock?.fields.deny_permissions));

  for (const use of hir.permissionUses) {
    if (deniedSet.has(use.permission)) {
      diagnostics.push({
        code: 'E409',
        severity: 'error',
        message: `Use of "${use.modulePath}.${use.member}" requires permission "${use.permission}", which is explicitly blocked by \`deny_permissions\`.`,
        span: use.span,
        hint: `Remove the call or remove "${use.permission}" from \`deny_permissions\`.`,
      });
    }
    if (ALL_PERMISSIONS.has(use.permission as AppPermission)) {
      inferredSet.add(use.permission as AppPermission);
    }
  }

  // Validate extra_permissions (strictly forbid system-only permissions: E403)
  for (const rawPerm of asStringArray(metaBlock?.fields.extra_permissions)) {
    if (SYSTEM_ONLY_PERMISSIONS.has(rawPerm as AppPermission)) {
      diagnostics.push({
        code: 'E403',
        severity: 'error',
        message: `Third-party Loom apps cannot declare system-only permission "${rawPerm}".`,
        span: metaSpan,
        why: 'Toolbox reserves `system:*` permissions exclusively for built-in system applications.',
      });
    } else if (!ALL_PERMISSIONS.has(rawPerm as AppPermission)) {
      diagnostics.push({
        code: 'E403',
        severity: 'error',
        message: `Unknown permission "${rawPerm}" in \`extra_permissions\`.`,
        span: metaSpan,
      });
    } else if (deniedSet.has(rawPerm)) {
      diagnostics.push({
        code: 'E409',
        severity: 'error',
        message: `Permission "${rawPerm}" appears in both \`extra_permissions\` and \`deny_permissions\`.`,
        span: metaSpan,
      });
    } else {
      inferredSet.add(rawPerm as AppPermission);
    }
  }

  // Validate allow_origins (E401 / E402 / E408)
  const rawOrigins = asStringArray(metaBlock?.fields.allow_origins);
  const normalizedOrigins: string[] = [];
  for (const rawOrigin of rawOrigins) {
    try {
      normalizedOrigins.push(normalizeHttpsOrigin(rawOrigin));
    } catch {
      diagnostics.push({
        code: 'E402',
        severity: 'error',
        message: `Invalid \`allow_origins\` entry "${rawOrigin}": must be an exact HTTPS origin (e.g. "https://api.example.com").`,
        span: metaSpan,
      });
    }
  }

  if (inferredSet.has('network')) {
    if (normalizedOrigins.length === 0) {
      diagnostics.push({
        code: 'E401',
        severity: 'error',
        message: 'Application uses `toolbox/net` (requires `network` permission) without declaring `allow_origins`.',
        span: metaSpan,
        hint: 'Add `allow_origins: ["https://your-api.example.com"]` to your `app` / `project` metadata.',
      });
    } else {
      // Static origin audit for literal URLs passed to toolbox/net
      for (const use of hir.permissionUses) {
        if (use.permission === 'network' && use.firstStringArg) {
          try {
            const parsedUrl = new URL(use.firstStringArg);
            if (parsedUrl.protocol !== 'https:' || !normalizedOrigins.includes(parsedUrl.origin)) {
              diagnostics.push({
                code: 'E408',
                severity: 'error',
                message: `Network request to "${use.firstStringArg}" is not permitted by \`allow_origins\` (${normalizedOrigins.join(', ')}).`,
                span: use.span,
                hint: `Add "${parsedUrl.origin}" to \`allow_origins\` if HTTPS, or fix the URL.`,
              });
            }
          } catch {
            diagnostics.push({
              code: 'E408',
              severity: 'error',
              message: `Malformed URL literal "${use.firstStringArg}" passed to \`${use.modulePath}.${use.member}\`.`,
              span: use.span,
            });
          }
        }
      }
    }
  }

  const inferredPermissions = [...inferredSet].sort() as AppPermission[];

  // 6. Validate metadata fields (E404 / E406 / E407)
  const id = asString(metaBlock?.fields.id) ?? '';
  const name = asString(metaBlock?.fields.name) ?? '';
  const version = asString(metaBlock?.fields.version) ?? '0.1.0';
  const description = asString(metaBlock?.fields.description) ?? `${name || 'Loom'} application built with Loom.`;
  const category = (asString(metaBlock?.fields.category) ?? 'utilities') as AppCategory;

  if (!id) {
    diagnostics.push({
      code: 'E406',
      severity: 'error',
      message: 'Missing required application `id` in `app { ... }` or `project.loom`.',
      span: metaSpan,
    });
  } else if (id.startsWith('com.toolbox.')) {
    diagnostics.push({
      code: 'E404',
      severity: 'error',
      message: `Application id "${id}" uses reserved namespace "com.toolbox.*".`,
      span: metaSpan,
      hint: 'Use a developer-scoped identifier such as "dev.yourname.appname".',
    });
  }

  if (!name) {
    diagnostics.push({
      code: 'E406',
      severity: 'error',
      message: 'Missing required application `name` in `app { ... }` or `project.loom`.',
      span: metaSpan,
    });
  }

  if (!VALID_CATEGORIES.has(category)) {
    diagnostics.push({
      code: 'E407',
      severity: 'error',
      message: `Unsupported application category "${category}".`,
      span: metaSpan,
    });
  }

  // Optional window dimensions from metadata
  const winRecord = asRecord(metaBlock?.fields.window);
  const parseDim = (raw: string | undefined, fallback: number, min: number, max: number, label: string): number => {
    if (raw === undefined) return fallback;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < min || n > max) {
      diagnostics.push({
        code: 'E407',
        severity: 'error',
        message: `Window "${label}" value "${raw}" is out of allowed bounds (${min}..${max}).`,
        span: metaSpan,
      });
      return fallback;
    }
    return Math.round(n);
  };

  const defaultWidth = parseDim(winRecord.width, 640, 280, 2400, 'width');
  const defaultHeight = parseDim(winRecord.height, 480, 200, 1600, 'height');
  const minWidth = parseDim(winRecord.min_width, Math.min(320, defaultWidth), 240, defaultWidth, 'min_width');
  const minHeight = parseDim(winRecord.min_height, Math.min(220, defaultHeight), 180, defaultHeight, 'min_height');

  // Stop if any compiler errors exist
  const hasErrors = diagnostics.some((d) => d.severity === 'error');
  if (hasErrors) {
    return {
      ok: false,
      diagnostics,
      inferredPermissions,
      treeShakeStats: hir.treeShakeStats,
    };
  }

  // 7. Emit hygienic JS + multi-file VLQ source map + single worker dispatcher
  const tEmitStart = performance.now();
  const emitted = emitJavaScript(hir, {
    mode: 'iife',
    externalRuntime: TOOLBOX_RUNTIME_IMPLEMENTATIONS,
    callToolboxReady: true,
    generatedFile: 'app.js',
  });
  const tEmitMs = performance.now() - tEmitStart;

  // 8. Collect optional text assets and optional custom CSS stylesheet
  const bundledFiles: Record<string, string> = {};
  if (options.assets) {
    for (const [k, v] of Object.entries(options.assets)) bundledFiles[k] = v;
  }
  for (const assetPath of asStringArray(metaBlock?.fields.assets)) {
    const content = host.readFile(assetPath);
    if (content === null) {
      diagnostics.push({
        code: 'E406',
        severity: 'error',
        message: `Declared asset "${assetPath}" could not be found.`,
        span: metaSpan,
      });
    } else {
      bundledFiles[assetPath] = content;
    }
  }

  let finalCss = DEFAULT_LOOM_CSS;
  const stylesPath = asString(metaBlock?.fields.styles);
  if (stylesPath) {
    const customCss = host.readFile(stylesPath);
    if (customCss === null) {
      diagnostics.push({
        code: 'E406',
        severity: 'error',
        message: `Declared stylesheet "${stylesPath}" could not be found.`,
        span: metaSpan,
      });
    } else {
      finalCss = `${DEFAULT_LOOM_CSS}\n\n${customCss}`;
    }
  }

  if (diagnostics.some((d) => d.severity === 'error')) {
    return {
      ok: false,
      diagnostics,
      inferredPermissions,
      treeShakeStats: hir.treeShakeStats,
    };
  }

  // 9. Build validated AppManifest + AppSourceBundle & serialize canonical SHA-256 .tbapp
  const customIconSvg = asString(metaBlock?.fields.icon);
  const rawManifest: AppManifest = {
    schemaVersion: 1,
    id,
    name,
    shortName: name.slice(0, 24),
    version,
    description,
    class: 'private',
    category,
    developer: options.developer ?? {
      id: asString(metaBlock?.fields.author_id) ?? 'loom-dev',
      name: asString(metaBlock?.fields.author) ?? 'Loom Developer',
    },
    icon: {
      kind: 'svg',
      svg:
        customIconSvg && customIconSvg.trim().startsWith('<svg')
          ? customIconSvg
          : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12h8M12 8v8"/></svg>',
    },
    runtime: {
      mode: 'sandbox-iframe',
      entry: 'index.html',
      ...(emitted.workerJs ? { workerEntry: 'worker.js' } : {}),
      minSdkVersion: '1.0.0',
    },
    window: {
      defaultWidth,
      defaultHeight,
      minWidth,
      minHeight,
      resizable: winRecord.resizable !== 'false',
      maximizable: winRecord.maximizable !== 'false',
      singleton: winRecord.singleton === 'true',
    },
    permissions: inferredPermissions,
    ...(normalizedOrigins.length > 0 ? { networkAllowlist: normalizedOrigins } : {}),
  };

  const rawSource: AppSourceBundle = {
    html: DEFAULT_LOOM_HTML,
    css: finalCss,
    js: emitted.js,
    ...(emitted.workerJs ? { workerJs: emitted.workerJs } : {}),
    ...(Object.keys(bundledFiles).length > 0 ? { files: bundledFiles } : {}),
  };

  try {
    const tPackStart = performance.now();
    const validatedManifest = validateAppManifest(rawManifest, { allowSystem: false });
    const validatedSource = validateAppSource(rawSource);
    const tbappJson = await serializeAppPackage(validatedManifest, validatedSource);
    const tPackMs = performance.now() - tPackStart;
    const enc = new TextEncoder();
    const assetsBytes = Object.values(bundledFiles).reduce((acc, v) => acc + enc.encode(v).byteLength, 0);
    return {
      ok: true,
      diagnostics,
      manifest: validatedManifest,
      source: validatedSource,
      tbappJson,
      sourceMap: emitted.sourceMap,
      inferredPermissions,
      treeShakeStats: hir.treeShakeStats,
      metrics: {
        timingsMs: {
          moduleGraph: Number(tGraphMs.toFixed(2)),
          typeCheck: Number(tCheckMs.toFixed(2)),
          hirLower: Number(tHirMs.toFixed(2)),
          emitJs: Number(tEmitMs.toFixed(2)),
          packageTbapp: Number(tPackMs.toFixed(2)),
          total: Number((performance.now() - tStart).toFixed(2)),
        },
        bundleBytes: {
          js: enc.encode(validatedSource.js).byteLength,
          workerJs: validatedSource.workerJs ? enc.encode(validatedSource.workerJs).byteLength : 0,
          css: enc.encode(validatedSource.css).byteLength,
          html: enc.encode(validatedSource.html).byteLength,
          assets: assetsBytes,
          tbapp: enc.encode(tbappJson).byteLength,
        },
      },
    };
  } catch (err) {
    diagnostics.push({
      code: 'E406',
      severity: 'error',
      message: err instanceof Error ? err.message : String(err),
      span: metaSpan,
    });
    return {
      ok: false,
      diagnostics,
      inferredPermissions,
      treeShakeStats: hir.treeShakeStats,
    };
  }
}

export async function compileLoomFile(
  source: string,
  filename = 'main.loom',
  options: Omit<CompileToolboxOptions, 'entryPath'> = {},
): Promise<CompileToolboxResult> {
  const host = new MemorySourceHost({ [filename]: source });
  return compileLoomProject(host, { ...options, entryPath: filename });
}
