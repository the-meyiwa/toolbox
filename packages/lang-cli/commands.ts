import fs from 'node:fs';
import path from 'node:path';
import { checkModuleGraph } from '../lang-core/checker';
import type { Diagnostic } from '../lang-core/diagnostics';
import { lowerToHir } from '../lang-core/hir';
import { buildModuleGraph } from '../lang-core/module-graph';
import { emitJavaScript } from '../lang-codegen-js/emitter';
import { getStdModuleSignatures } from '../lang-stdlib/signatures';
import { compileLoomProject } from '../lang-target-toolbox/compiler';
import { buildSandboxSrcdoc } from '../../src/runtime/bridge/sandbox-bootstrap';
import { buildDiagnosticJson, renderHumanDiagnostics } from './diagnostics';
import { formatLoomSource } from './formatter';
import { NodeSourceHost, toPosixPath } from './host';
import { LocalFsRegistry, resolveProjectDependencies, type PackageRegistry } from './packages';
import { discoverProjectRoot, loadProject, type LoomTarget } from './project';
import { runLoomTests } from './test-runner';

export interface CliIo {
  cwd: string;
  stdout: (line: string) => void;
  stderr: (line: string) => void;
}

export interface CliCommandResult {
  exitCode: number;
}

export type ProjectTemplate = 'app' | 'library' | 'cli';

function slugifyId(name: string): string {
  const clean = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  return clean.length >= 2 ? clean : 'loomapp';
}

const EMPTY_LOCKFILE = `{
  "schema": "loom.lock.v1",
  "packages": []
}
`;

const DEFAULT_GITIGNORE = `dist/
.loom-cache/
`;

function makeReadme(name: string, template: ProjectTemplate): string {
  if (template === 'library') {
    return `# ${name}

A reusable Loom library.

## Commands

\`\`\`bash
loom check
loom test
loom fmt --check
loom build
\`\`\`
`;
  }
  if (template === 'app') {
    return `# ${name}

A Toolbox application written in Loom.

## Commands

\`\`\`bash
loom check
loom build
loom run
\`\`\`
`;
  }
  return `# ${name}

A standalone Loom project.

## Commands

\`\`\`bash
loom check
loom test
loom run
loom build
\`\`\`
`;
}

function makeTemplateFiles(name: string, template: ProjectTemplate): Record<string, string> {
  const slug = slugifyId(name);
  if (template === 'library') {
    return {
      'project.loom': `project {
  id: "dev.local.${slug}",
  name: "${name}",
  version: "0.1.0",
  description: "Reusable Loom library.",
  target: "library",
  entry: "src/lib.loom",
}
`,
      'src/lib.loom': `pub fn greet(target: Text) -> Text {
  return "Hello, \${target}!"
}

pub fn add(a: Int, b: Int) -> Int {
  return a + b
}
`,
      'tests/lib.test.loom': `use std/test as t
use ../src/lib as lib

pub fn test_greet() -> Void {
  t.assert_eq(lib.greet("Loom"), "Hello, Loom!")
  t.assert_eq(lib.add(2, 3), 5)
}
`,
      'project.lock': EMPTY_LOCKFILE,
      '.gitignore': DEFAULT_GITIGNORE,
      'README.md': makeReadme(name, template),
    };
  }

  if (template === 'cli') {
    return {
      'project.loom': `project {
  id: "dev.local.${slug}",
  name: "${name}",
  version: "0.1.0",
  description: "Standalone Loom script application.",
  target: "script",
  entry: "src/main.loom",
}
`,
      'src/main.loom': `use std/text as text

pub fn format_greeting(who: Text) -> Text {
  return "Hello, \${text.capitalize(text.trim(who))}!"
}

pub fn main() -> Result<Void, Error> {
  print(format_greeting("world"))
  return Ok()
}
`,
      'tests/main.test.loom': `use std/test as t
use ../src/main as app

pub fn test_greeting() -> Void {
  t.assert_eq(app.format_greeting("  loom "), "Hello, Loom!")
}
`,
      'project.lock': EMPTY_LOCKFILE,
      '.gitignore': DEFAULT_GITIGNORE,
      'README.md': makeReadme(name, template),
    };
  }

  // Optional Toolbox UI application template
  return {
    'project.loom': `project {
  id: "dev.local.${slug}",
  name: "${name}",
  version: "0.1.0",
  description: "Toolbox application built with Loom.",
  target: "toolbox",
  category: "utilities",
  entry: "src/main.loom",
  window: { width: 640, height: 480 },
}
`,
    'src/main.loom': `use std/ui as ui

async fn main() -> Result<Void, Error> {
  let count = ui.state(0)
  let _sub = ui.mount_app(fn() => ui.column([
    ui.heading("${name}"),
    ui.text("Count: \${count.get()}"),
    ui.row([
      ui.button("Increment", fn() => count.update(fn(n: Int) => n + 1)),
      ui.button_variant("Reset", "secondary", fn() => count.set(0)),
    ]),
  ]))
  return Ok()
}
`,
    'project.lock': EMPTY_LOCKFILE,
    '.gitignore': DEFAULT_GITIGNORE,
    'README.md': makeReadme(name, template),
  };
}

export function cmdNew(
  projectName: string,
  template: ProjectTemplate,
  io: CliIo,
): CliCommandResult {
  const trimmed = projectName.trim();
  if (
    !trimmed ||
    trimmed === '.' ||
    trimmed === '..' ||
    trimmed.includes('..') ||
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    trimmed.includes('\0')
  ) {
    io.stderr('Error: Provide a simple project directory name (e.g. `loom new hello-world`).');
    return { exitCode: 1 };
  }
  const destDir = path.resolve(io.cwd, trimmed);
  if (fs.existsSync(destDir) && fs.readdirSync(destDir).length > 0) {
    io.stderr(`Error: Directory "${trimmed}" already exists and is not empty.`);
    return { exitCode: 1 };
  }

  const files = makeTemplateFiles(trimmed, template);
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(destDir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, 'utf-8');
  }

  const cdTarget = /\s/.test(trimmed) ? `"${trimmed}"` : trimmed;
  io.stdout(`Created Loom ${template} project "${trimmed}" at ${destDir}`);
  io.stdout(`Files: ${Object.keys(files).join(', ')}`);
  io.stdout('');
  io.stdout('Next steps:');
  io.stdout(`  cd ${cdTarget}`);
  if (template === 'library') {
    io.stdout('  loom check');
    io.stdout('  loom test');
  } else if (template === 'cli') {
    io.stdout('  loom check');
    io.stdout('  loom run');
    io.stdout('  loom test');
  } else {
    io.stdout('  loom check');
    io.stdout('  loom build');
  }
  return { exitCode: 0 };
}

export function cmdInit(template: ProjectTemplate, io: CliIo): CliCommandResult {
  const destDir = path.resolve(io.cwd);
  const manifestPath = path.join(destDir, 'project.loom');
  if (fs.existsSync(manifestPath)) {
    io.stderr('Error: A Loom project already exists in this directory (project.loom found).');
    return { exitCode: 1 };
  }

  const name = path.basename(destDir) || 'loom-project';
  const files = makeTemplateFiles(name, template);
  const created: string[] = [];
  const skipped: string[] = [];

  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(destDir, rel);
    if (fs.existsSync(abs)) {
      skipped.push(rel);
      continue;
    }
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, 'utf-8');
    created.push(rel);
  }

  io.stdout(`Initialized Loom ${template} project in ${destDir}`);
  if (created.length > 0) io.stdout(`Created: ${created.join(', ')}`);
  if (skipped.length > 0) io.stdout(`Preserved existing: ${skipped.join(', ')}`);
  return { exitCode: 0 };
}

function makeRegistry(registryDir?: string): PackageRegistry | undefined {
  return registryDir ? new LocalFsRegistry(path.resolve(registryDir)) : undefined;
}

export async function cmdCheck(
  targetArg: string | undefined,
  opts: { json?: boolean; registryDir?: string; verifyLock?: boolean; targetOverride?: string },
  io: CliIo,
): Promise<CliCommandResult> {
  const t0 = performance.now();
  const resolvedPath = targetArg ? path.resolve(io.cwd, targetArg) : discoverProjectRoot(io.cwd);
  const loaded = loadProject(resolvedPath);
  if (!loaded.config || loaded.diagnostics.some((d) => d.severity === 'error')) {
    emitCommandResult('check', loaded.diagnostics, undefined, undefined, opts.json, io);
    return { exitCode: 1 };
  }

  const project = loaded.config;
  const target = (opts.targetOverride ?? project.target) as LoomTarget;
  if (!['toolbox', 'script', 'library'].includes(target)) {
    const diag: Diagnostic = {
      code: 'E503',
      severity: 'error',
      message: `Unsupported target "${target}". Supported targets: toolbox, script, library.`,
      span: { file: project.hasProjectManifest ? 'project.loom' : project.entry, start: 0, end: 0, line: 1, col: 1 },
    };
    emitCommandResult('check', [diag], undefined, undefined, opts.json, io);
    return { exitCode: 1 };
  }

  const depRes = resolveProjectDependencies(project, {
    registry: makeRegistry(opts.registryDir),
    verifyLockfile: Boolean(opts.verifyLock),
    writeLockfile: false,
  });
  if (!depRes.ok) {
    emitCommandResult('check', depRes.diagnostics, undefined, undefined, opts.json, io);
    return { exitCode: 1 };
  }

  const host = new NodeSourceHost(project.rootDir, depRes.roots);
  let diagnostics: Diagnostic[] = [];
  let filesChecked = 0;

  if (target === 'toolbox') {
    const compiled = await compileLoomProject(host, { entryPath: project.entry });
    diagnostics = compiled.diagnostics;
    filesChecked = compiled.sourceMap?.sources.length ?? 1;
  } else {
    const ext = getStdModuleSignatures();
    const graph = buildModuleGraph(project.entry, host, ext);
    const checked = checkModuleGraph(graph, ext);
    diagnostics = checked.diagnostics;
    filesChecked = graph.orderedIds.length;
  }

  const ok = diagnostics.every((d) => d.severity !== 'error');
  const durationMs = Number((performance.now() - t0).toFixed(2));
  const summary = {
    project: project.name,
    target,
    filesChecked,
    dependencies: depRes.roots.length,
    durationMs,
  };

  if (opts.json) {
    io.stdout(JSON.stringify(buildDiagnosticJson('check', diagnostics, summary), null, 2));
  } else if (!ok) {
    io.stderr(renderHumanDiagnostics(diagnostics, host));
  } else {
    io.stdout(`OK ${project.name} (${target}) — ${filesChecked} file(s) checked in ${durationMs}ms`);
  }

  return { exitCode: ok ? 0 : 1 };
}

export async function cmdBuild(
  targetArg: string | undefined,
  opts: {
    targetOverride?: string;
    outDir?: string;
    mode?: 'dev' | 'prod';
    json?: boolean;
    registryDir?: string;
    verifyLock?: boolean;
  },
  io: CliIo,
): Promise<CliCommandResult> {
  const t0 = performance.now();
  const resolvedPath = targetArg ? path.resolve(io.cwd, targetArg) : discoverProjectRoot(io.cwd);
  const loaded = loadProject(resolvedPath);
  if (!loaded.config || loaded.diagnostics.some((d) => d.severity === 'error')) {
    emitCommandResult('build', loaded.diagnostics, undefined, undefined, opts.json, io);
    return { exitCode: 1 };
  }

  const project = loaded.config;
  const target = (opts.targetOverride ?? project.target) as LoomTarget;
  if (!['toolbox', 'script', 'library'].includes(target)) {
    const diag: Diagnostic = {
      code: 'E503',
      severity: 'error',
      message: `Unsupported build target "${target}". Supported targets: toolbox, script, library.`,
      span: { file: project.hasProjectManifest ? 'project.loom' : project.entry, start: 0, end: 0, line: 1, col: 1 },
    };
    emitCommandResult('build', [diag], undefined, undefined, opts.json, io);
    return { exitCode: 1 };
  }

  const depRes = resolveProjectDependencies(project, {
    registry: makeRegistry(opts.registryDir),
    verifyLockfile: Boolean(opts.verifyLock),
    writeLockfile: !opts.verifyLock,
  });
  if (!depRes.ok) {
    emitCommandResult('build', depRes.diagnostics, undefined, undefined, opts.json, io);
    return { exitCode: 1 };
  }

  const host = new NodeSourceHost(project.rootDir, depRes.roots);
  const outDirAbs = path.resolve(project.rootDir, opts.outDir ?? project.outDir);
  fs.mkdirSync(outDirAbs, { recursive: true });

  if (target === 'toolbox') {
    const compiled = await compileLoomProject(host, {
      entryPath: project.entry,
      treeShake: opts.mode !== 'dev',
    });
    if (!compiled.ok || !compiled.tbappJson || !compiled.manifest) {
      emitCommandResult('build', compiled.diagnostics, host, undefined, opts.json, io);
      return { exitCode: 1 };
    }

    const tbappPath = path.join(outDirAbs, `${compiled.manifest.id}.tbapp`);
    const mapPath = path.join(outDirAbs, `${compiled.manifest.id}.js.map`);
    fs.writeFileSync(tbappPath, compiled.tbappJson, 'utf-8');
    if (compiled.sourceMap) {
      fs.writeFileSync(mapPath, JSON.stringify(compiled.sourceMap, null, 2), 'utf-8');
    }

    const durationMs = Number((performance.now() - t0).toFixed(2));
    const summary = {
      project: compiled.manifest.name,
      id: compiled.manifest.id,
      version: compiled.manifest.version,
      target: 'toolbox',
      mode: opts.mode ?? 'prod',
      filesCompiled: compiled.sourceMap?.sources.length ?? 1,
      permissions: compiled.inferredPermissions,
      output: toPosixPath(path.relative(project.rootDir, tbappPath)),
      packageBytes: Buffer.byteLength(compiled.tbappJson, 'utf-8'),
      durationMs,
    };

    if (opts.json) {
      io.stdout(JSON.stringify(buildDiagnosticJson('build', compiled.diagnostics, summary), null, 2));
    } else {
      io.stdout(
        `Built ${compiled.manifest.name} v${compiled.manifest.version} [toolbox] -> ${summary.output} (${summary.packageBytes} bytes, ${summary.filesCompiled} file(s)) in ${durationMs}ms`,
      );
      if (compiled.inferredPermissions.length > 0) {
        io.stdout(`Permissions: ${compiled.inferredPermissions.join(', ')}`);
      }
    }
    return { exitCode: 0 };
  }

  // Portable `script` or `library` build via lang-core + lang-stdlib + lang-codegen-js
  const ext = getStdModuleSignatures();
  const graph = buildModuleGraph(project.entry, host, ext);
  const checked = checkModuleGraph(graph, ext);
  if (checked.diagnostics.some((d) => d.severity === 'error')) {
    emitCommandResult('build', checked.diagnostics, host, undefined, opts.json, io);
    return { exitCode: 1 };
  }

  const hir = lowerToHir(checked, { treeShake: opts.mode !== 'dev' });
  const baseName = slugifyId(project.name);
  const emitted = emitJavaScript(hir, {
    mode: target === 'library' ? 'factory' : 'iife',
    generatedFile: `${baseName}.js`,
  });

  const jsPath = path.join(outDirAbs, `${baseName}.js`);
  const mapPath = path.join(outDirAbs, `${baseName}.js.map`);
  fs.writeFileSync(jsPath, emitted.js, 'utf-8');
  fs.writeFileSync(mapPath, JSON.stringify(emitted.sourceMap, null, 2), 'utf-8');

  const durationMs = Number((performance.now() - t0).toFixed(2));
  const summary = {
    project: project.name,
    version: project.version,
    target,
    mode: opts.mode ?? 'prod',
    filesCompiled: emitted.sourceMap.sources.length,
    output: toPosixPath(path.relative(project.rootDir, jsPath)),
    packageBytes: Buffer.byteLength(emitted.js, 'utf-8'),
    durationMs,
  };

  if (opts.json) {
    io.stdout(JSON.stringify(buildDiagnosticJson('build', checked.diagnostics, summary), null, 2));
  } else {
    io.stdout(
      `Built ${project.name} v${project.version} [${target}] -> ${summary.output} (${summary.packageBytes} bytes, ${summary.filesCompiled} file(s)) in ${durationMs}ms`,
    );
  }
  return { exitCode: 0 };
}

export async function cmdRun(
  targetArg: string | undefined,
  opts: { registryDir?: string; verifyLock?: boolean; json?: boolean; scriptArgs?: string[] },
  io: CliIo,
): Promise<CliCommandResult> {
  const resolvedPath = targetArg ? path.resolve(io.cwd, targetArg) : discoverProjectRoot(io.cwd);
  const loaded = loadProject(resolvedPath);
  if (!loaded.config || loaded.diagnostics.some((d) => d.severity === 'error')) {
    emitCommandResult('run', loaded.diagnostics, undefined, undefined, opts.json, io);
    return { exitCode: 1 };
  }

  const project = loaded.config;
  const depRes = resolveProjectDependencies(project, {
    registry: makeRegistry(opts.registryDir),
    verifyLockfile: Boolean(opts.verifyLock),
    writeLockfile: false,
  });
  if (!depRes.ok) {
    emitCommandResult('run', depRes.diagnostics, undefined, undefined, opts.json, io);
    return { exitCode: 1 };
  }

  const host = new NodeSourceHost(project.rootDir, depRes.roots);

  if (project.target === 'library') {
    io.stderr(
      `Cannot run library project "${project.name}" directly because libraries have no \`main()\` entrypoint. Use \`loom test\` or \`loom build\`.`,
    );
    return { exitCode: 1 };
  }

  if (project.target === 'toolbox') {
    // Build a verified .tbapp + sandboxed preview HTML without bypassing Toolbox's sandbox CSP
    const compiled = await compileLoomProject(host, { entryPath: project.entry });
    if (!compiled.ok || !compiled.manifest || !compiled.source || !compiled.tbappJson) {
      emitCommandResult('run', compiled.diagnostics, host, undefined, opts.json, io);
      return { exitCode: 1 };
    }
    const outDirAbs = path.resolve(project.rootDir, project.outDir);
    fs.mkdirSync(outDirAbs, { recursive: true });
    const tbappPath = path.join(outDirAbs, `${compiled.manifest.id}.tbapp`);
    const previewPath = path.join(outDirAbs, 'preview.html');
    fs.writeFileSync(tbappPath, compiled.tbappJson, 'utf-8');
    const srcdoc = buildSandboxSrcdoc(
      compiled.manifest,
      compiled.source,
      'dark',
      'local-preview-nonce',
      'local-preview',
    );
    fs.writeFileSync(previewPath, srcdoc, 'utf-8');
    io.stdout(`Prepared Toolbox application "${compiled.manifest.name}" (${compiled.manifest.id})`);
    io.stdout(`  Package: ${toPosixPath(path.relative(project.rootDir, tbappPath))}`);
    io.stdout(`  Sandboxed preview: ${toPosixPath(path.relative(project.rootDir, previewPath))}`);
    io.stdout('  Note: Toolbox apps require the Toolbox HostBridge sandbox; install the .tbapp via Tools Manager -> Install Package or open inside Developer Studio.');
    return { exitCode: 0 };
  }

  // Portable script execution (Node.js runtime — zero Toolbox dependency)
  const ext = getStdModuleSignatures();
  const graph = buildModuleGraph(project.entry, host, ext);
  const checked = checkModuleGraph(graph, ext);
  if (checked.diagnostics.some((d) => d.severity === 'error')) {
    emitCommandResult('run', checked.diagnostics, host, undefined, opts.json, io);
    return { exitCode: 1 };
  }

  const hir = lowerToHir(checked, { treeShake: true });
  const emitted = emitJavaScript(hir, { mode: 'factory', generatedFile: 'run.js' });
  const factory = new Function(`return (${emitted.js});`)() as (
    hostObj?: unknown,
  ) => Record<string, (...args: unknown[]) => unknown>;

  const exports = factory({
    print: (...args: unknown[]) => io.stdout(args.map(String).join(' ')),
    log: (entry: { scope: string; level: string; message: string }) =>
      io.stdout(`[${entry.scope}][${entry.level}] ${entry.message}`),
    cwd: io.cwd,
    env: process.env,
    args: opts.scriptArgs ?? [],
    runWorker: emitted.workerJs
      ? async (payload: unknown) => {
          const runner = new Function('payload', `var userFn = (${emitted.workerJs}); return userFn(payload);`);
          return await runner(payload);
        }
      : undefined,
  });

  if (typeof exports.main !== 'function') {
    io.stderr(`Entry module "${project.entry}" does not define a \`main()\` function.`);
    return { exitCode: 1 };
  }

  try {
    const res = await exports.main();
    if (res && typeof res === 'object' && (res as { __tag?: string }).__tag === 'Err') {
      const val = (res as { value?: { code?: string; message?: string } }).value;
      io.stderr(`Error (${val?.code ?? 'err'}): ${val?.message ?? String(val)}`);
      return { exitCode: 1 };
    }
    if (typeof res === 'number' && Number.isInteger(res)) {
      return { exitCode: Math.max(0, Math.min(255, res)) };
    }
    return { exitCode: 0 };
  } catch (err) {
    io.stderr(`Runtime error: ${err instanceof Error ? err.message : String(err)}`);
    return { exitCode: 1 };
  }
}

export async function cmdTest(
  fileArgs: string[],
  opts: { json?: boolean; registryDir?: string; verifyLock?: boolean },
  io: CliIo,
): Promise<CliCommandResult> {
  const rootDir = discoverProjectRoot(io.cwd);
  const loaded = loadProject(rootDir);
  const depRes = loaded.config
    ? resolveProjectDependencies(loaded.config, {
        registry: makeRegistry(opts.registryDir),
        verifyLockfile: Boolean(opts.verifyLock),
        writeLockfile: false,
      })
    : { ok: true, diagnostics: [], roots: [], lockfile: { schema: 'loom.lock.v1' as const, packages: [] } };

  if (!depRes.ok) {
    emitCommandResult('test', depRes.diagnostics, undefined, undefined, opts.json, io);
    return { exitCode: 1 };
  }

  const res = await runLoomTests(rootDir, depRes.roots, fileArgs);
  if (opts.json) {
    io.stdout(
      JSON.stringify(
        buildDiagnosticJson('test', res.diagnostics, {
          ok: res.ok,
          filesDiscovered: res.filesDiscovered,
          total: res.total,
          passed: res.passed,
          failed: res.failed,
          durationMs: res.durationMs,
          cases: res.cases,
        }),
        null,
        2,
      ),
    );
    return { exitCode: res.ok ? 0 : 1 };
  }

  if (res.diagnostics.length > 0) {
    io.stderr(renderHumanDiagnostics(res.diagnostics, new NodeSourceHost(rootDir, depRes.roots)));
    return { exitCode: 1 };
  }

  if (res.filesDiscovered.length === 0) {
    io.stdout('No Loom test files found (expected tests/**/*.loom or **/*.test.loom).');
    return { exitCode: 0 };
  }

  for (const c of res.cases) {
    if (c.passed) {
      io.stdout(`  PASS  ${c.suite} > ${c.name} (${c.durationMs}ms)`);
    } else {
      io.stderr(`  FAIL  ${c.suite} > ${c.name} (${c.durationMs}ms)`);
      if (c.error) io.stderr(`        ${c.error}`);
    }
  }
  io.stdout('');
  io.stdout(
    `Tests: ${res.passed} passed, ${res.failed} failed, ${res.total} total (${res.filesDiscovered.length} file(s), ${res.durationMs}ms)`,
  );
  return { exitCode: res.ok ? 0 : 1 };
}

function collectLoomFiles(targets: string[], cwd: string): string[] {
  const out = new Set<string>();
  const resolvedTargets = targets.length > 0 ? targets.map((t) => path.resolve(cwd, t)) : [discoverProjectRoot(cwd)];

  const walk = (p: string) => {
    if (!fs.existsSync(p)) return;
    const st = fs.statSync(p);
    if (st.isFile() && p.endsWith('.loom')) {
      out.add(p);
      return;
    }
    if (st.isDirectory()) {
      for (const ent of fs.readdirSync(p, { withFileTypes: true })) {
        if (ent.name === 'dist' || ent.name === 'node_modules' || ent.name === '.git') continue;
        walk(path.join(p, ent.name));
      }
    }
  };

  for (const t of resolvedTargets) walk(t);
  return [...out].sort((a, b) => a.localeCompare(b));
}

export function cmdFmt(
  pathArgs: string[],
  opts: { check?: boolean; write?: boolean },
  io: CliIo,
): CliCommandResult {
  const files = collectLoomFiles(pathArgs, io.cwd);
  if (files.length === 0) {
    io.stdout('No .loom files found to format.');
    return { exitCode: 0 };
  }

  const checkOnly = Boolean(opts.check) && !opts.write;
  let unformattedCount = 0;
  let errorCount = 0;

  for (const absFile of files) {
    const rel = toPosixPath(path.relative(io.cwd, absFile));
    const original = fs.readFileSync(absFile, 'utf-8');
    const res = formatLoomSource(original, rel);
    if (!res.ok) {
      errorCount++;
      io.stderr(renderHumanDiagnostics(res.diagnostics));
      continue;
    }
    if (res.changed) {
      unformattedCount++;
      if (checkOnly) {
        io.stderr(`Needs formatting: ${rel}`);
      } else {
        fs.writeFileSync(absFile, res.formatted, 'utf-8');
        io.stdout(`Formatted ${rel}`);
      }
    }
  }

  if (errorCount > 0) return { exitCode: 1 };
  if (checkOnly && unformattedCount > 0) {
    io.stderr(`${unformattedCount} file(s) would be reformatted. Run \`loom fmt --write\`.`);
    return { exitCode: 1 };
  }
  if (checkOnly) {
    io.stdout(`All ${files.length} file(s) are formatted.`);
  } else if (unformattedCount === 0) {
    io.stdout(`All ${files.length} file(s) already formatted.`);
  }
  return { exitCode: 0 };
}

export function cmdClean(targetArg: string | undefined, io: CliIo): CliCommandResult {
  const rootDir = targetArg ? path.resolve(io.cwd, targetArg) : discoverProjectRoot(io.cwd);
  const loaded = loadProject(rootDir);
  const outRel = loaded.config?.outDir ?? 'dist';
  const outAbs = path.resolve(rootDir, outRel);

  // Safety guard: never allow cleaning rootDir itself or parent directories
  const rel = path.relative(rootDir, outAbs);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    io.stderr(`Refusing to clean unsafe output directory "${outRel}".`);
    return { exitCode: 1 };
  }

  if (fs.existsSync(outAbs)) {
    fs.rmSync(outAbs, { recursive: true, force: true });
    io.stdout(`Cleaned build artifacts at ${toPosixPath(rel)}/`);
  } else {
    io.stdout('Nothing to clean.');
  }
  return { exitCode: 0 };
}

function emitCommandResult(
  command: string,
  diagnostics: Diagnostic[],
  host: NodeSourceHost | undefined,
  summary: Record<string, unknown> | undefined,
  asJson: boolean | undefined,
  io: CliIo,
): void {
  if (asJson) {
    io.stdout(JSON.stringify(buildDiagnosticJson(command, diagnostics, summary), null, 2));
  } else {
    io.stderr(renderHumanDiagnostics(diagnostics, host));
  }
}
