import { SYSTEM_ONLY_PERMISSIONS, type AppManifest, type AppSourceBundle } from '@runtime/manifest';
import { serializeAppPackage } from '@runtime/packaging';
import type { ToolboxSDK } from '@sdk/types';
import type {
  BrowserBuildResult,
  BrowserScriptRunResult,
  BrowserTestRunResult,
  DiagnosticItem,
  LoomLanguageService,
  PermissionInspectionReport,
  ProjectInfo,
} from '../../../packages/lang-language-service';

export type LoomProjectTarget = 'toolbox' | 'script' | 'library';
export type LoomStarterTemplate = 'toolbox' | 'script' | 'library' | 'single';

export interface LoomExecutionBudgets {
  maxFilesPerProject: number;
  maxFileBytes: number;
  maxProjectBytes: number;
  maxRepairAttempts: number;
  maxSearchResults: number;
}

export const DEFAULT_LOOM_EXECUTION_BUDGETS: LoomExecutionBudgets = {
  maxFilesPerProject: 80,
  maxFileBytes: 256 * 1024,
  maxProjectBytes: 2 * 1024 * 1024,
  maxRepairAttempts: 5,
  maxSearchResults: 60,
};

export interface ProjectOptions {
  name: string;
  slug?: string;
  target?: LoomProjectTarget;
  template?: LoomStarterTemplate;
  description?: string;
  category?: string;
  files?: Record<string, string>;
  overwrite?: boolean;
}

export interface FileEntry {
  path: string;
  size: number;
}

export interface ProjectResult {
  slug: string;
  projectPath: string;
  target: LoomProjectTarget;
  files: string[];
  info: ProjectInfo;
}

export interface InspectedProject {
  slug: string;
  projectPath: string;
  backend: 'loom' | 'legacy-web' | 'unknown';
  info: ProjectInfo | null;
  files: FileEntry[];
  totalBytes: number;
  permissions?: PermissionInspectionReport;
  legacyManifest?: Record<string, unknown>;
}

export interface FileReadResult {
  projectPath: string;
  filePath: string;
  content: string;
  bytes: number;
  truncated: boolean;
}

export interface DiagnosticResult {
  ok: boolean;
  projectPath: string;
  target: LoomProjectTarget;
  errorCount: number;
  warningCount: number;
  diagnostics: DiagnosticItem[];
  permissions?: PermissionInspectionReport;
  repairAttempt: number;
  maxRepairAttempts: number;
  repairBudgetExceeded: boolean;
}

export interface BuildResult {
  ok: boolean;
  projectPath: string;
  target: LoomProjectTarget;
  durationMs: number;
  diagnostics: DiagnosticItem[];
  inferredPermissions: string[];
  manifest?: AppManifest;
  source?: AppSourceBundle;
  tbappJson?: string;
  jsOutput?: string;
  totalBytes: number;
  metrics?: BrowserBuildResult['metrics'];
}

export interface TestResult extends BrowserTestRunResult {
  projectPath: string;
}

export interface ExecutionResult extends BrowserScriptRunResult {
  projectPath: string;
}

export interface DependencyResult {
  ok: boolean;
  projectPath: string;
  dependencies: Record<string, string>;
  lockfilePresent: boolean;
  lockedCount: number;
  notes: string[];
}

export interface SearchMatch {
  file: string;
  line: number;
  text: string;
}

export interface LoomDevelopmentEnvironment {
  listProjects(): Promise<Array<{ slug: string; projectPath: string; backend: 'loom' | 'legacy-web' | 'unknown' }>>;
  createProject(options: ProjectOptions): Promise<ProjectResult>;
  inspectProject(projectPath: string): Promise<InspectedProject>;
  readFile(projectPath: string, filePath: string): Promise<FileReadResult>;
  writeFile(projectPath: string, filePath: string, content: string): Promise<{ filePath: string; bytes: number }>;
  deleteFile(projectPath: string, filePath: string): Promise<void>;
  renameFile(projectPath: string, oldPath: string, newPath: string): Promise<void>;
  listFiles(projectPath: string): Promise<FileEntry[]>;
  searchProject(projectPath: string, query: string): Promise<SearchMatch[]>;
  checkProject(projectPath: string): Promise<DiagnosticResult>;
  getDiagnostics(projectPath: string, filePath?: string): Promise<DiagnosticResult>;
  buildProject(projectPath: string, targetOverride?: LoomProjectTarget): Promise<BuildResult>;
  runTests(projectPath: string, files?: string[]): Promise<TestResult>;
  runProject(projectPath: string, entryOverride?: string): Promise<ExecutionResult>;
  formatFile(projectPath: string, filePath: string): Promise<{ ok: boolean; changed: boolean; diagnostics: DiagnosticItem[] }>;
  inspectDependencies(projectPath: string): Promise<DependencyResult>;
  installDependencies(projectPath: string): Promise<DependencyResult>;
  installBuiltApp(projectPath: string): Promise<{
    ok: boolean;
    appId?: string;
    name?: string;
    version?: string;
    updated?: boolean;
    error?: string;
  }>;
  exportTbapp(projectPath: string): Promise<{ ok: boolean; outputPath?: string; bytes?: number; error?: string }>;
  getLastBuild(projectPath: string): BuildResult | null;
  resetRepairAttempts(projectPath: string): void;
}

const PROJECTS_ROOT = '/home/Projects';
const MAX_READ_CHARS = 24_000;

let sharedServicePromise: Promise<LoomLanguageService> | null = null;

/**
 * Lazily instantiates the real compiler-backed `LoomLanguageService` on first Loom
 * operation so initial Toolbox boot bundle sizes stay strictly unaffected.
 */
async function getSharedLoomLanguageService(): Promise<LoomLanguageService> {
  if (!sharedServicePromise) {
    sharedServicePromise = import('../../../packages/lang-language-service/service')
      .then(({ LoomLanguageService: ServiceCtor }) => new ServiceCtor())
      .catch((err) => {
        sharedServicePromise = null;
        throw err;
      });
  }
  return sharedServicePromise;
}

export function sanitizeProjectSlug(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || `loom-app-${Date.now().toString(36).slice(-4)}`;
}

const UNSAFE_UNICODE_OR_CTRL = /[\x00-\x1F\x7F\u202A-\u202E\u2066-\u2069\u200E\u200F]/;

export function resolveProjectLocation(projectRef: string): { slug: string; projectPath: string } {
  const raw = String(projectRef || '').trim().replace(/\\/g, '/');
  if (!raw || UNSAFE_UNICODE_OR_CTRL.test(raw)) {
    throw new Error('Project slug or path is required and must not contain control characters.');
  }
  let candidate = raw;
  if (candidate.startsWith(`${PROJECTS_ROOT}/`)) {
    candidate = candidate.slice(PROJECTS_ROOT.length + 1);
  } else if (candidate.startsWith('/')) {
    throw new Error(`Loom development projects must live under ${PROJECTS_ROOT}/<slug>.`);
  }
  const slug = candidate.replace(/^\/+|\/+$/g, '').split('/')[0] || '';
  if (
    !slug ||
    slug === '.' ||
    slug === '..' ||
    slug.length > 64 ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(slug)
  ) {
    throw new Error(`Invalid project identifier "${projectRef}".`);
  }
  return { slug, projectPath: `${PROJECTS_ROOT}/${slug}` };
}

export function normalizeProjectRelativePath(relPath: string): string {
  const raw = String(relPath || '').trim();
  if (!raw || UNSAFE_UNICODE_OR_CTRL.test(raw) || raw.includes(':')) {
    throw new Error(`Unsafe file path "${relPath}" rejected.`);
  }
  const clean = raw.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!clean || clean.startsWith('/')) {
    throw new Error(`Unsafe file path "${relPath}" rejected.`);
  }
  const parts = clean.split('/').filter(Boolean);
  if (
    parts.length === 0 ||
    parts.some((p) => p === '.' || p === '..' || UNSAFE_UNICODE_OR_CTRL.test(p))
  ) {
    throw new Error(`Unsafe file path "${relPath}" rejected.`);
  }
  return parts.join('/');
}

function escapeLoomStr(s: string): string {
  return String(s || '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r?\n/g, ' ');
}

export function buildAssistantLoomStarterFiles(opts: {
  slug: string;
  name: string;
  target: LoomProjectTarget;
  template: LoomStarterTemplate;
  description?: string;
  category?: string;
}): Record<string, string> {
  const idPart = opts.slug.replace(/[^a-z0-9]/g, '') || 'loomapp';
  const appId = `dev.local.${idPart}`;
  const displayName = escapeLoomStr(opts.name.trim() || opts.slug);
  const desc = escapeLoomStr(
    opts.description?.trim() ||
      (opts.target === 'toolbox'
        ? `${displayName} built with Loom for Toolbox.`
        : opts.target === 'library'
          ? `Reusable Loom library ${displayName}.`
          : `Portable Loom program ${displayName}.`),
  );
  const category = escapeLoomStr(opts.category?.trim() || 'utilities');

  if (opts.template === 'single') {
    return {
      'main.loom': `use std/ui as ui

app {
  id: "${appId}",
  name: "${displayName}",
  version: "0.1.0",
  category: "${category}",
  description: "${desc}",
}

async fn main() -> Result<Void, Error> {
  let count = ui.state(0)
  let _sub = ui.mount_app(fn() => ui.column([
    ui.heading("${displayName}"),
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

  if (opts.target === 'library') {
    return {
      'project.loom': `project {
  id: "${appId}",
  name: "${displayName}",
  version: "0.1.0",
  description: "${desc}",
  target: "library",
  entry: "src/lib.loom",
}
`,
      'src/lib.loom': `pub fn greet(name: Text) -> Text {
  return "Hello, \${name}!"
}
`,
      'tests/lib.test.loom': `use std/test as t
use ../src/lib as lib

pub fn test_greet() -> Void {
  t.assert_eq(lib.greet("Loom"), "Hello, Loom!")
}
`,
    };
  }

  if (opts.target === 'script') {
    return {
      'project.loom': `project {
  id: "${appId}",
  name: "${displayName}",
  version: "0.1.0",
  description: "${desc}",
  target: "script",
  entry: "src/main.loom",
}
`,
      'src/main.loom': `use std/text as text

pub fn format_message(who: Text) -> Text {
  return "Hello, \${text.capitalize(text.trim(who))}!"
}

pub fn main() -> Result<Void, Error> {
  print(format_message("  loom "))
  return Ok()
}
`,
      'tests/main.test.loom': `use std/test as t
use ../src/main as app

pub fn test_format_message() -> Void {
  t.assert_eq(app.format_message("  loom "), "Hello, Loom!")
}
`,
    };
  }

  return {
    'project.loom': `project {
  id: "${appId}",
  name: "${displayName}",
  version: "0.1.0",
  description: "${desc}",
  target: "toolbox",
  category: "${category}",
  entry: "src/main.loom",
  window: { width: 680, height: 500 },
}
`,
    'src/model.loom': `pub record AppState {
  count: Int,
}

pub fn increment(state: AppState) -> AppState {
  return AppState { count: state.count + 1 }
}
`,
    'src/main.loom': `use std/ui as ui
use ./model as model

async fn main() -> Result<Void, Error> {
  let state = ui.state(model.AppState { count: 0 })

  let _sub = ui.mount_app(fn() => {
    let cur = state.get()
    return ui.column([
      ui.heading("${displayName}"),
      ui.text("Value: \${cur.count}"),
      ui.row([
        ui.button("Increment", fn() => state.set(model.increment(state.get()))),
        ui.button_variant("Reset", "secondary", fn() => state.set(model.AppState { count: 0 })),
      ]),
    ])
  })
  return Ok()
}
`,
    'tests/model.test.loom': `use std/test as t
use ../src/model as model

pub fn test_increment() -> Void {
  let s0 = model.AppState { count: 2 }
  let s1 = model.increment(s0)
  t.assert_eq(s1.count, 3)
}
`,
  };
}

function byteLength(s: string): number {
  return new TextEncoder().encode(s).byteLength;
}

function computeBuildBytes(res: BrowserBuildResult): number {
  if (res.tbappJson) return byteLength(res.tbappJson);
  if (res.source) {
    return byteLength(`${res.source.html}${res.source.css}${res.source.js}${res.source.workerJs ?? ''}`);
  }
  if (res.jsOutput) return byteLength(res.jsOutput);
  return 0;
}

/**
 * Real VFS + LoomLanguageService implementation of `LoomDevelopmentEnvironment`.
 * Shares `/home/Projects/<slug>` directly with Developer Studio — zero duplicate copies
 * and zero AI-only compiler paths.
 */
export class VfsLoomDevelopmentEnvironment implements LoomDevelopmentEnvironment {
  private readonly sdk: ToolboxSDK;
  private readonly budgets: LoomExecutionBudgets;
  private readonly repairCounts = new Map<string, number>();
  private readonly lastBuilds = new Map<string, BuildResult>();
  private readonly workspaceVersions = new Map<string, number>();

  constructor(sdk: ToolboxSDK, budgets: Partial<LoomExecutionBudgets> = {}) {
    this.sdk = sdk;
    this.budgets = { ...DEFAULT_LOOM_EXECUTION_BUDGETS, ...budgets };
  }

  private workspaceIdFor(slug: string): string {
    return `assistant-loom:${slug}`;
  }

  private async readProjectTree(projectPath: string): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    const exists = await this.sdk.fs.exists(projectPath);
    if (!exists) return out;

    const walk = async (dir: string, prefix: string) => {
      const entries = await this.sdk.fs.readdir(dir);
      for (const entry of entries) {
        if (entry.name.startsWith('.')) continue;
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.kind === 'directory') {
          if (entry.name === 'dist' || entry.name === 'node_modules') continue;
          await walk(entry.path, rel);
        } else {
          if (Object.keys(out).length >= this.budgets.maxFilesPerProject) break;
          if (entry.size > this.budgets.maxFileBytes) continue;
          if (entry.name.endsWith('.tbapp')) continue;
          out[rel] = await this.sdk.fs.readText(entry.path).catch(() => '');
        }
      }
    };
    await walk(projectPath, '');
    return out;
  }

  private async syncToLanguageService(slug: string, projectPath: string): Promise<{
    service: LoomLanguageService;
    workspaceId: string;
    files: Record<string, string>;
    info: ProjectInfo;
  }> {
    const service = await getSharedLoomLanguageService();
    const files = await this.readProjectTree(projectPath);
    const workspaceId = this.workspaceIdFor(slug);
    const nextVer = (this.workspaceVersions.get(workspaceId) ?? 0) + 1;
    this.workspaceVersions.set(workspaceId, nextVer);
    const snapshots = Object.entries(files).map(([path, content]) => ({
      path,
      content,
      version: nextVer,
    }));
    const info = service.openWorkspace(workspaceId, snapshots);
    return { service, workspaceId, files, info };
  }

  async listProjects(): Promise<Array<{ slug: string; projectPath: string; backend: 'loom' | 'legacy-web' | 'unknown' }>> {
    await this.sdk.fs.mkdir(PROJECTS_ROOT, { recursive: true });
    const entries = await this.sdk.fs.readdir(PROJECTS_ROOT);
    const dirs = entries.filter((e) => e.kind === 'directory').sort((a, b) => a.name.localeCompare(b.name));
    const results: Array<{ slug: string; projectPath: string; backend: 'loom' | 'legacy-web' | 'unknown' }> = [];
    for (const dir of dirs) {
      const hasLoomManifest = await this.sdk.fs.exists(`${dir.path}/project.loom`);
      const hasMainLoom = await this.sdk.fs.exists(`${dir.path}/main.loom`);
      const hasSrcMainLoom = await this.sdk.fs.exists(`${dir.path}/src/main.loom`);
      const hasSrcLibLoom = await this.sdk.fs.exists(`${dir.path}/src/lib.loom`);
      if (hasLoomManifest || hasMainLoom || hasSrcMainLoom || hasSrcLibLoom) {
        results.push({ slug: dir.name, projectPath: dir.path, backend: 'loom' });
        continue;
      }
      const hasWebManifest = await this.sdk.fs.exists(`${dir.path}/manifest.json`);
      results.push({
        slug: dir.name,
        projectPath: dir.path,
        backend: hasWebManifest ? 'legacy-web' : 'unknown',
      });
    }
    return results;
  }

  async createProject(options: ProjectOptions): Promise<ProjectResult> {
    const t0 = performance.now();
    const slug = sanitizeProjectSlug(options.slug || options.name);
    const projectPath = `${PROJECTS_ROOT}/${slug}`;
    const exists = await this.sdk.fs.exists(projectPath);
    if (exists && !options.overwrite) {
      const existingEntries = await this.sdk.fs.readdir(projectPath).catch(() => []);
      if (existingEntries.length > 0) {
        throw new Error(
          `Project "${projectPath}" already exists. Use inspectProject/writeFile to modify it, choose a different slug, or pass overwrite: true.`,
        );
      }
    }

    const template: LoomStarterTemplate = options.template ?? options.target ?? 'toolbox';
    const target: LoomProjectTarget =
      options.target ?? (template === 'single' ? 'toolbox' : template);

    const starter = buildAssistantLoomStarterFiles({
      slug,
      name: options.name || slug,
      target,
      template,
      description: options.description,
      category: options.category,
    });
    const finalFiles: Record<string, string> = { ...starter };
    if (options.files) {
      for (const [rawPath, content] of Object.entries(options.files)) {
        const norm = normalizeProjectRelativePath(rawPath);
        finalFiles[norm] = String(content);
      }
    }

    const fileKeys = Object.keys(finalFiles);
    if (fileKeys.length > this.budgets.maxFilesPerProject) {
      throw new Error(`Project exceeds max file budget (${this.budgets.maxFilesPerProject}).`);
    }
    let totalBytes = 0;
    for (const [rel, content] of Object.entries(finalFiles)) {
      const sz = byteLength(content);
      if (sz > this.budgets.maxFileBytes) {
        throw new Error(`File "${rel}" exceeds max file size budget (${this.budgets.maxFileBytes} bytes).`);
      }
      totalBytes += sz;
    }
    if (totalBytes > this.budgets.maxProjectBytes) {
      throw new Error(`Project exceeds max size budget (${this.budgets.maxProjectBytes} bytes).`);
    }

    // Fail-fast: ensure the Loom Language Service module loads before creating any VFS directory/files
    await getSharedLoomLanguageService();

    await this.sdk.fs.mkdir(projectPath, { recursive: true });
    for (const [rel, content] of Object.entries(finalFiles)) {
      const fullPath = `${projectPath}/${rel}`;
      const parent = fullPath.slice(0, fullPath.lastIndexOf('/'));
      if (parent && parent !== projectPath) {
        await this.sdk.fs.mkdir(parent, { recursive: true });
      }
      await this.sdk.fs.writeFile(fullPath, content, 'text/plain; charset=utf-8');
    }

    this.repairCounts.set(projectPath, 0);
    this.lastBuilds.delete(projectPath);
    const { info } = await this.syncToLanguageService(slug, projectPath);
    this.sdk.system?.perf?.record('compiler', 'assistant:loom-create', performance.now() - t0);

    return {
      slug,
      projectPath,
      target: info.target,
      files: fileKeys.sort(),
      info,
    };
  }

  async inspectProject(projectRef: string): Promise<InspectedProject> {
    const { slug, projectPath } = resolveProjectLocation(projectRef);
    if (!(await this.sdk.fs.exists(projectPath))) {
      throw new Error(`Project "${projectPath}" does not exist.`);
    }
    const filesMap = await this.readProjectTree(projectPath);
    const files: FileEntry[] = Object.entries(filesMap)
      .map(([path, content]) => ({ path, size: byteLength(content) }))
      .sort((a, b) => a.path.localeCompare(b.path));
    const totalBytes = files.reduce((sum, f) => sum + f.size, 0);

    const hasLoom = Boolean(filesMap['project.loom'] || files.some((f) => f.path.endsWith('.loom')));
    const hasLegacyManifest = Boolean(filesMap['manifest.json']);

    if (hasLoom) {
      const { service, workspaceId, info } = await this.syncToLanguageService(slug, projectPath);
      const permissions =
        info.target === 'toolbox'
          ? await service.inspectPermissions(workspaceId).catch(() => undefined)
          : undefined;
      return {
        slug,
        projectPath,
        backend: 'loom',
        info,
        files,
        totalBytes,
        permissions,
      };
    }

    if (hasLegacyManifest) {
      let legacyManifest: Record<string, unknown> | undefined;
      try {
        legacyManifest = JSON.parse(filesMap['manifest.json']!) as Record<string, unknown>;
      } catch {
        legacyManifest = undefined;
      }
      return {
        slug,
        projectPath,
        backend: 'legacy-web',
        info: null,
        files,
        totalBytes,
        legacyManifest,
      };
    }

    return {
      slug,
      projectPath,
      backend: 'unknown',
      info: null,
      files,
      totalBytes,
    };
  }

  async listFiles(projectRef: string): Promise<FileEntry[]> {
    const { projectPath } = resolveProjectLocation(projectRef);
    if (!(await this.sdk.fs.exists(projectPath))) {
      throw new Error(`Project "${projectPath}" does not exist.`);
    }
    const map = await this.readProjectTree(projectPath);
    return Object.entries(map)
      .map(([path, content]) => ({ path, size: byteLength(content) }))
      .sort((a, b) => a.path.localeCompare(b.path));
  }

  async readFile(projectRef: string, filePath: string): Promise<FileReadResult> {
    const { projectPath } = resolveProjectLocation(projectRef);
    const rel = normalizeProjectRelativePath(filePath);
    const fullPath = `${projectPath}/${rel}`;
    const raw = await this.sdk.fs.readText(fullPath);
    const truncated = raw.length > MAX_READ_CHARS;
    return {
      projectPath,
      filePath: rel,
      content: truncated ? `${raw.slice(0, MAX_READ_CHARS)}\n\n[Truncated]` : raw,
      bytes: byteLength(raw),
      truncated,
    };
  }

  private async assertNotLegacyWebProject(projectPath: string): Promise<void> {
    if (!(await this.sdk.fs.exists(projectPath))) return;
    const files = await this.readProjectTree(projectPath);
    const hasLoom = Boolean(files['project.loom'] || Object.keys(files).some((k) => k.endsWith('.loom')));
    const hasLegacyManifest = Boolean(files['manifest.json']);
    if (hasLegacyManifest && !hasLoom) {
      throw new Error(
        `Project "${projectPath}" is a Classic Web (manifest.json) project. Preserve its legacy format instead of modifying it with Loom tools.`,
      );
    }
  }

  async writeFile(
    projectRef: string,
    filePath: string,
    content: string,
  ): Promise<{ filePath: string; bytes: number }> {
    const { slug, projectPath } = resolveProjectLocation(projectRef);
    await this.assertNotLegacyWebProject(projectPath);
    const rel = normalizeProjectRelativePath(filePath);
    const bytes = byteLength(content);
    if (bytes > this.budgets.maxFileBytes) {
      throw new Error(`File "${rel}" exceeds max file size budget (${this.budgets.maxFileBytes} bytes).`);
    }
    const existingFiles = await this.readProjectTree(projectPath);
    if (!existingFiles[rel] && Object.keys(existingFiles).length >= this.budgets.maxFilesPerProject) {
      throw new Error(`Project exceeds max file budget (${this.budgets.maxFilesPerProject}).`);
    }
    let projectedBytes = bytes;
    for (const [k, v] of Object.entries(existingFiles)) {
      if (k !== rel) projectedBytes += byteLength(v);
    }
    if (projectedBytes > this.budgets.maxProjectBytes) {
      throw new Error(`Project exceeds max total size budget (${this.budgets.maxProjectBytes} bytes).`);
    }

    const fullPath = `${projectPath}/${rel}`;
    const parent = fullPath.slice(0, fullPath.lastIndexOf('/'));
    if (parent && parent !== PROJECTS_ROOT) {
      await this.sdk.fs.mkdir(parent, { recursive: true });
    }
    await this.sdk.fs.writeFile(fullPath, content, 'text/plain; charset=utf-8');
    this.lastBuilds.delete(projectPath);
    await this.syncToLanguageService(slug, projectPath);
    return { filePath: rel, bytes };
  }

  async deleteFile(projectRef: string, filePath: string): Promise<void> {
    const { slug, projectPath } = resolveProjectLocation(projectRef);
    await this.assertNotLegacyWebProject(projectPath);
    const rel = normalizeProjectRelativePath(filePath);
    await this.sdk.fs.delete(`${projectPath}/${rel}`);
    this.lastBuilds.delete(projectPath);
    await this.syncToLanguageService(slug, projectPath);
  }

  async renameFile(projectRef: string, oldPath: string, newPath: string): Promise<void> {
    const { slug, projectPath } = resolveProjectLocation(projectRef);
    await this.assertNotLegacyWebProject(projectPath);
    const oldRel = normalizeProjectRelativePath(oldPath);
    const newRel = normalizeProjectRelativePath(newPath);
    const content = await this.sdk.fs.readText(`${projectPath}/${oldRel}`);
    const fullNew = `${projectPath}/${newRel}`;
    const parent = fullNew.slice(0, fullNew.lastIndexOf('/'));
    if (parent && parent !== projectPath) {
      await this.sdk.fs.mkdir(parent, { recursive: true });
    }
    await this.sdk.fs.writeFile(fullNew, content, 'text/plain; charset=utf-8');
    await this.sdk.fs.delete(`${projectPath}/${oldRel}`);
    this.lastBuilds.delete(projectPath);
    await this.syncToLanguageService(slug, projectPath);
  }

  async searchProject(projectRef: string, query: string): Promise<SearchMatch[]> {
    const { projectPath } = resolveProjectLocation(projectRef);
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const files = await this.readProjectTree(projectPath);
    const matches: SearchMatch[] = [];
    for (const [file, content] of Object.entries(files).sort(([a], [b]) => a.localeCompare(b))) {
      const lines = content.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        if (lines[i]!.toLowerCase().includes(q)) {
          matches.push({ file, line: i + 1, text: lines[i]!.trim().slice(0, 180) });
          if (matches.length >= this.budgets.maxSearchResults) return matches;
        }
      }
    }
    return matches;
  }

  async getDiagnostics(projectRef: string, filePath?: string): Promise<DiagnosticResult> {
    const t0 = performance.now();
    const { slug, projectPath } = resolveProjectLocation(projectRef);
    const { service, workspaceId, info } = await this.syncToLanguageService(slug, projectPath);
    const normFile = filePath ? normalizeProjectRelativePath(filePath) : undefined;
    const diagnostics = await service.getDiagnostics(workspaceId, normFile);
    const permissions =
      info.target === 'toolbox'
        ? await service.inspectPermissions(workspaceId).catch(() => undefined)
        : undefined;
    const errorCount = diagnostics.filter((d) => d.severity === 'error').length;
    const warningCount = diagnostics.filter((d) => d.severity === 'warning').length;

    let repairAttempt = this.repairCounts.get(projectPath) ?? 0;
    if (errorCount > 0) {
      repairAttempt += 1;
      this.repairCounts.set(projectPath, repairAttempt);
    } else {
      this.repairCounts.set(projectPath, 0);
      repairAttempt = 0;
    }

    this.sdk.system?.perf?.record('compiler', 'assistant:loom-check', performance.now() - t0);
    return {
      ok: errorCount === 0,
      projectPath,
      target: info.target,
      errorCount,
      warningCount,
      diagnostics,
      permissions,
      repairAttempt,
      maxRepairAttempts: this.budgets.maxRepairAttempts,
      repairBudgetExceeded: repairAttempt > this.budgets.maxRepairAttempts,
    };
  }

  async checkProject(projectRef: string): Promise<DiagnosticResult> {
    return this.getDiagnostics(projectRef);
  }

  async buildProject(
    projectRef: string,
    targetOverride?: LoomProjectTarget,
  ): Promise<BuildResult> {
    const t0 = performance.now();
    const { slug, projectPath } = resolveProjectLocation(projectRef);
    const { service, workspaceId } = await this.syncToLanguageService(slug, projectPath);
    const built = await service.buildProject(workspaceId, targetOverride);
    const result: BuildResult = {
      ok: built.ok,
      projectPath,
      target: built.target,
      durationMs: built.durationMs,
      diagnostics: built.diagnostics,
      inferredPermissions: built.inferredPermissions,
      manifest: built.manifest,
      source: built.source,
      tbappJson: built.tbappJson,
      jsOutput: built.jsOutput,
      totalBytes: computeBuildBytes(built),
      metrics: built.metrics,
    };
    if (result.ok) {
      this.repairCounts.set(projectPath, 0);
      this.lastBuilds.set(projectPath, result);
    }
    this.sdk.system?.perf?.record('compiler', 'assistant:loom-build', performance.now() - t0);
    return result;
  }

  async runTests(projectRef: string, files?: string[]): Promise<TestResult> {
    const t0 = performance.now();
    const { slug, projectPath } = resolveProjectLocation(projectRef);
    const { service, workspaceId } = await this.syncToLanguageService(slug, projectPath);
    const normFiles = files?.map(normalizeProjectRelativePath);
    const res = await service.runTests(workspaceId, normFiles);
    this.sdk.system?.perf?.record('compiler', 'assistant:loom-test', performance.now() - t0);
    return {
      ...res,
      projectPath,
    };
  }

  async runProject(projectRef: string, entryOverride?: string): Promise<ExecutionResult> {
    const t0 = performance.now();
    const { slug, projectPath } = resolveProjectLocation(projectRef);
    const { service, workspaceId } = await this.syncToLanguageService(slug, projectPath);
    const entry = entryOverride ? normalizeProjectRelativePath(entryOverride) : undefined;
    const res = await service.runPortableScript(workspaceId, entry);
    this.sdk.system?.perf?.record('compiler', 'assistant:loom-run', performance.now() - t0);
    return {
      ...res,
      projectPath,
    };
  }

  async formatFile(
    projectRef: string,
    filePath: string,
  ): Promise<{ ok: boolean; changed: boolean; diagnostics: DiagnosticItem[] }> {
    const { slug, projectPath } = resolveProjectLocation(projectRef);
    const rel = normalizeProjectRelativePath(filePath);
    const { service, workspaceId } = await this.syncToLanguageService(slug, projectPath);
    const fmt = service.formatDocument(workspaceId, rel);
    if (fmt.ok && fmt.changed) {
      await this.writeFile(projectPath, rel, fmt.formatted);
    }
    return { ok: fmt.ok, changed: fmt.changed, diagnostics: fmt.diagnostics };
  }

  async inspectDependencies(projectRef: string): Promise<DependencyResult> {
    const { slug, projectPath } = resolveProjectLocation(projectRef);
    const { info, files } = await this.syncToLanguageService(slug, projectPath);
    const lockRaw = files['project.lock'];
    let lockedCount = 0;
    const notes: string[] = [];
    if (lockRaw) {
      try {
        const parsed = JSON.parse(lockRaw) as { packages?: Record<string, unknown> };
        lockedCount = parsed.packages ? Object.keys(parsed.packages).length : 0;
      } catch {
        notes.push('project.lock exists but could not be parsed as JSON.');
      }
    }
    if (Object.keys(info.dependencies).length === 0) {
      notes.push('No external dependencies declared; using Loom portable std/* and toolbox/* modules.');
    }
    return {
      ok: true,
      projectPath,
      dependencies: info.dependencies,
      lockfilePresent: Boolean(lockRaw),
      lockedCount,
      notes,
    };
  }

  async installDependencies(projectRef: string): Promise<DependencyResult> {
    const inspected = await this.inspectDependencies(projectRef);
    const depNames = Object.keys(inspected.dependencies);
    if (depNames.length === 0) {
      return {
        ...inspected,
        notes: [...inspected.notes, 'All dependencies are already satisfied.'],
      };
    }
    const notes: string[] = [];
    const { projectPath } = resolveProjectLocation(projectRef);
    let ok = true;
    for (const [name, spec] of Object.entries(inspected.dependencies)) {
      if (!/^(@[a-z0-9][a-z0-9-]{0,31}\/)?[a-z0-9][a-z0-9-]{0,63}$/.test(name)) {
        ok = false;
        notes.push(`Rejected invalid package identifier "${name}".`);
        continue;
      }
      if (spec.startsWith('path:')) {
        const relTarget = spec.slice('path:'.length).trim();
        if (!relTarget || relTarget.includes('..') || relTarget.startsWith('/') || UNSAFE_UNICODE_OR_CTRL.test(relTarget)) {
          ok = false;
          notes.push(`Rejected unsafe path dependency "${name}": "${spec}".`);
          continue;
        }
        notes.push(`${name}: local path dependency (${spec}) checked.`);
      } else {
        notes.push(
          `${name}@${spec}: remote Loom Registry installation should be verified via Developer Studio Packages tab or \`loom install\`.`,
        );
      }
    }
    if (!inspected.lockfilePresent) {
      const lockContent = JSON.stringify(
        {
          format: 'loom.lock.v1',
          generatedAt: new Date().toISOString(),
          packages: {},
        },
        null,
        2,
      );
      await this.sdk.fs.writeFile(`${projectPath}/project.lock`, `${lockContent}\n`, 'application/json');
      notes.push('Initialized project.lock.');
    }
    return {
      ok,
      projectPath,
      dependencies: inspected.dependencies,
      lockfilePresent: true,
      lockedCount: inspected.lockedCount,
      notes,
    };
  }

  async installBuiltApp(projectRef: string): Promise<{
    ok: boolean;
    appId?: string;
    name?: string;
    version?: string;
    updated?: boolean;
    error?: string;
  }> {
    const { projectPath } = resolveProjectLocation(projectRef);
    const built = this.lastBuilds.get(projectPath) ?? (await this.buildProject(projectPath, 'toolbox'));
    if (!built.ok || !built.manifest || !built.source) {
      const firstErr = built.diagnostics.find((d) => d.severity === 'error');
      return {
        ok: false,
        error: firstErr
          ? `Build failed (${firstErr.code} at ${firstErr.file}:${firstErr.startLine}): ${firstErr.message}`
          : 'Toolbox build did not produce an installable application bundle.',
      };
    }
    if (built.manifest.id.startsWith('com.toolbox.')) {
      return {
        ok: false,
        error: `Installation blocked: reserved namespace "${built.manifest.id}" is restricted to built-in System Apps.`,
      };
    }
    const disallowedPerms = built.manifest.permissions.filter((p) => SYSTEM_ONLY_PERMISSIONS.has(p));
    if (disallowedPerms.length > 0) {
      return {
        ok: false,
        error: `Installation blocked: system-only permissions (${disallowedPerms.join(', ')}) cannot be granted to generated apps.`,
      };
    }
    const existing = Boolean(this.sdk.system?.registry?.store.getState()[built.manifest.id]);
    if (existing && this.sdk.system?.updatePackage) {
      await this.sdk.system.updatePackage(built.manifest.id, built.manifest, built.source);
    } else if (this.sdk.system?.installPackage) {
      await this.sdk.system.installPackage(built.manifest, built.source);
    } else {
      return { ok: false, error: 'Package installation capability is unavailable.' };
    }
    return {
      ok: true,
      appId: built.manifest.id,
      name: built.manifest.name,
      version: built.manifest.version,
      updated: existing,
    };
  }

  async exportTbapp(projectRef: string): Promise<{
    ok: boolean;
    outputPath?: string;
    bytes?: number;
    error?: string;
  }> {
    const { projectPath } = resolveProjectLocation(projectRef);
    const built = this.lastBuilds.get(projectPath) ?? (await this.buildProject(projectPath, 'toolbox'));
    if (!built.ok || !built.manifest || !built.source) {
      return { ok: false, error: 'Build must succeed before exporting a .tbapp package.' };
    }
    const serialized =
      built.tbappJson ?? (await serializeAppPackage(built.manifest, built.source));
    const filename = `${built.manifest.id}-${built.manifest.version}.tbapp`;
    const outputPath = `${projectPath}/${filename}`;
    await this.sdk.fs.writeFile(outputPath, serialized, 'application/json');
    return { ok: true, outputPath, bytes: byteLength(serialized) };
  }

  getLastBuild(projectRef: string): BuildResult | null {
    try {
      const { projectPath } = resolveProjectLocation(projectRef);
      return this.lastBuilds.get(projectPath) ?? null;
    } catch {
      return null;
    }
  }

  resetRepairAttempts(projectRef: string): void {
    try {
      const { projectPath } = resolveProjectLocation(projectRef);
      this.repairCounts.set(projectPath, 0);
    } catch {
      /* ignore */
    }
  }
}

const envBySdk = new WeakMap<ToolboxSDK, VfsLoomDevelopmentEnvironment>();

export function getLoomDevelopmentEnvironment(sdk: ToolboxSDK): VfsLoomDevelopmentEnvironment {
  let env = envBySdk.get(sdk);
  if (!env) {
    env = new VfsLoomDevelopmentEnvironment(sdk);
    envBySdk.set(sdk, env);
  }
  return env;
}
