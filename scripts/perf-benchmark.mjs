#!/usr/bin/env node
/**
 * Repeatable Toolbox & Loom Performance Benchmark Suite.
 *
 * Usage:
 *   node scripts/perf-benchmark.mjs [--out <path.json>] [--samples 15] [--live] [--check-budgets]
 *
 * Captures median, p95, min, max, sample count, environment metadata, and Vite build payload
 * metrics across core Toolbox subsystems and the Loom compiler/language-service/registry stack.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const outFile = outIdx >= 0 && args[outIdx + 1] ? path.resolve(process.cwd(), args[outIdx + 1]) : null;
const samplesIdx = args.indexOf('--samples');
const SAMPLES = samplesIdx >= 0 && Number(args[samplesIdx + 1]) > 0 ? Number(args[samplesIdx + 1]) : 15;
const runLive = args.includes('--live');
const checkBudgets = args.includes('--check-budgets');

function summarize(times) {
  const sorted = [...times].sort((a, b) => a - b);
  const pick = (p) => {
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
    return Number(sorted[idx].toFixed(3));
  };
  return {
    samples: sorted.length,
    medianMs: pick(50),
    p95Ms: pick(95),
    minMs: Number(sorted[0].toFixed(3)),
    maxMs: Number(sorted[sorted.length - 1].toFixed(3)),
  };
}

async function bench(name, fn, samples = SAMPLES, warmup = 2) {
  for (let i = 0; i < warmup; i++) await fn();
  const times = [];
  for (let i = 0; i < samples; i++) {
    const t0 = performance.now();
    await fn();
    times.push(performance.now() - t0);
  }
  return { name, ...summarize(times) };
}

function measureBuildOutput() {
  const distAssets = path.join(ROOT, 'dist', 'assets');
  const indexHtmlPath = path.join(ROOT, 'dist', 'index.html');
  if (!fs.existsSync(distAssets) || !fs.existsSync(indexHtmlPath)) {
    return null;
  }
  const indexHtml = fs.readFileSync(indexHtmlPath, 'utf-8');
  const entryJsMatch = indexHtml.match(/src="\/assets\/([^"]+\.js)"/);
  const entryCssMatch = indexHtml.match(/href="\/assets\/([^"]+\.css)"/);

  const statGzip = (fileName) => {
    if (!fileName) return null;
    const p = path.join(distAssets, fileName);
    if (!fs.existsSync(p)) return null;
    const buf = fs.readFileSync(p);
    return {
      file: fileName,
      rawBytes: buf.length,
      gzipBytes: zlib.gzipSync(buf).length,
      rawKb: Number((buf.length / 1024).toFixed(2)),
      gzipKb: Number((zlib.gzipSync(buf).length / 1024).toFixed(2)),
    };
  };

  const allFiles = fs.readdirSync(distAssets);
  const jsFiles = allFiles.filter((f) => f.endsWith('.js'));
  const cssFiles = allFiles.filter((f) => f.endsWith('.css'));
  const totalJsBytes = jsFiles.reduce((acc, f) => acc + fs.statSync(path.join(distAssets, f)).size, 0);
  const totalCssBytes = cssFiles.reduce((acc, f) => acc + fs.statSync(path.join(distAssets, f)).size, 0);

  return {
    entryJs: statGzip(entryJsMatch?.[1]),
    entryCss: statGzip(entryCssMatch?.[1]),
    jsChunkCount: jsFiles.length,
    cssChunkCount: cssFiles.length,
    totalJsKb: Number((totalJsBytes / 1024).toFixed(1)),
    totalCssKb: Number((totalCssBytes / 1024).toFixed(1)),
  };
}

async function loadBundledModules() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'toolbox-perf-bundle-'));
  const harnessEntry = path.join(tmpDir, 'harness.ts');
  const harnessOut = path.join(tmpDir, 'harness.mjs');

  fs.writeFileSync(
    harnessEntry,
    `
export { createKernel } from ${JSON.stringify(path.join(ROOT, 'src/kernel/kernel.ts'))};
export { WindowManager } from ${JSON.stringify(path.join(ROOT, 'src/kernel/window-manager/window-manager.ts'))};
export { WorkspaceManager } from ${JSON.stringify(path.join(ROOT, 'src/kernel/workspace-manager/workspace-manager.ts'))};
export { EventBus } from ${JSON.stringify(path.join(ROOT, 'src/kernel/event-bus.ts'))};
export { VfsService } from ${JSON.stringify(path.join(ROOT, 'src/kernel/vfs/vfs-service.ts'))};
export { MemoryVfsDriver } from ${JSON.stringify(path.join(ROOT, 'src/kernel/vfs/idb-driver.ts'))};
export { lex } from ${JSON.stringify(path.join(ROOT, 'packages/lang-core/lexer.ts'))};
export { parse } from ${JSON.stringify(path.join(ROOT, 'packages/lang-core/parser.ts'))};
export { buildModuleGraph, MemorySourceHost } from ${JSON.stringify(path.join(ROOT, 'packages/lang-core/module-graph.ts'))};
export { checkModuleGraph } from ${JSON.stringify(path.join(ROOT, 'packages/lang-core/checker.ts'))};
export { lowerToHir } from ${JSON.stringify(path.join(ROOT, 'packages/lang-core/hir.ts'))};
export { emitJavaScript } from ${JSON.stringify(path.join(ROOT, 'packages/lang-codegen-js/emitter.ts'))};
export { getStdModuleSignatures } from ${JSON.stringify(path.join(ROOT, 'packages/lang-stdlib/signatures.ts'))};
export { LoomLanguageService } from ${JSON.stringify(path.join(ROOT, 'packages/lang-language-service/service.ts'))};
export { LoomRegistryServer, packDeterministicArchive } from ${JSON.stringify(path.join(ROOT, 'packages/lang-registry/index.ts'))};
export { buildManagedContext } from ${JSON.stringify(path.join(ROOT, 'src/runtime/assistant/context-manager.ts'))};
export { buildAssistantLoomStarterFiles } from ${JSON.stringify(path.join(ROOT, 'src/runtime/assistant/loom-dev-env.ts'))};
`,
  );

  await esbuild.build({
    entryPoints: [harnessEntry],
    outfile: harnessOut,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    alias: {
      '@design': path.join(ROOT, 'src/design-system'),
      '@kernel': path.join(ROOT, 'src/kernel'),
      '@runtime': path.join(ROOT, 'src/runtime'),
      '@sdk': path.join(ROOT, 'src/sdk'),
      '@shell': path.join(ROOT, 'src/shell'),
      '@apps': path.join(ROOT, 'src/apps'),
    },
  });

  const mod = await import(`file://${harnessOut}`);
  return { mod, cleanup: () => fs.rmSync(tmpDir, { recursive: true, force: true }) };
}

function buildSyntheticLoomProject(moduleCount = 20) {
  const files = {};
  const imports = [];
  const calls = [];
  for (let i = 0; i < moduleCount - 1; i++) {
    const dep = i > 0 ? `use ./mod_${i - 1} as prev\n` : '';
    const expr = i > 0 ? `prev.compute_${i - 1}(n) + ${i + 1}` : `n * 2 + 1`;
    files[`src/mod_${i}.loom`] = `${dep}pub fn compute_${i}(n: Int) -> Int {\n  let base = ${expr}\n  if base > 1000 {\n    return base - 10\n  }\n  return base\n}\n`;
    imports.push(`use ./mod_${i} as m${i}`);
    calls.push(`  total = total + m${i}.compute_${i}(i)`);
  }
  files['project.loom'] = `project {\n  name: "bench-20",\n  version: "0.1.0",\n  target: "script",\n  entry: "src/main.loom",\n}\n`;
  files['src/main.loom'] = `${imports.join('\n')}\n\npub fn main() -> Int {\n  var total = 0\n  var i = 0\n  while i < 5 {\n${calls.join('\n')}\n    i = i + 1\n  }\n  return total\n}\n`;
  return files;
}

async function main() {
  const { mod, cleanup } = await loadBundledModules();
  try {
    const benchmarks = {};

    // 1. Kernel boot (cold/warm in-memory)
    benchmarks.kernelBoot = await bench('kernel:boot (in-memory VFS)', async () => {
      const k = mod.createKernel({ inMemoryVfs: true });
      await k.boot();
      k.dispose();
    });

    // 2. Window Manager: open 20 windows + focus + move + resize + close
    benchmarks.window20Lifecycle = await bench('windows:20-open-focus-move-close', () => {
      const bus = new mod.EventBus();
      const wm = new mod.WindowManager(bus);
      const ids = [];
      for (let i = 0; i < 20; i++) {
        const w = wm.openWindow({
          appId: `com.bench.app${i}`,
          title: `App ${i}`,
          workspaceId: 'ws-main',
          width: 640,
          height: 480,
        });
        ids.push(w.id);
      }
      for (const id of ids) {
        wm.focusWindow(id);
        wm.moveWindow(id, 120, 90);
        wm.resizeWindow(id, { x: 120, y: 90, width: 700, height: 520 });
      }
      for (const id of ids) wm.closeWindow(id);
    });

    // 3. Workspace switching across 5 workspaces
    benchmarks.workspaceSwitch = await bench('workspaces:create-5-and-switch-50x', () => {
      const bus = new mod.EventBus();
      const wsm = new mod.WorkspaceManager(bus);
      const ids = [wsm.getActiveWorkspace().id];
      for (let i = 0; i < 4; i++) ids.push(wsm.createWorkspace(`WS ${i}`).id);
      for (let i = 0; i < 50; i++) wsm.switchWorkspace(ids[i % ids.length]);
    });

    // 4. VFS 50 writes + 50 reads + 50 deletes (exposes O(N^2) usage scan if present!)
    benchmarks.vfs50Writes = await bench('vfs:write-50-files', async () => {
      const bus = new mod.EventBus();
      const vfs = new mod.VfsService(bus, new mod.MemoryVfsDriver());
      await vfs.boot();
      for (let i = 0; i < 50; i++) {
        await vfs.writeFile(`/home/Documents/file-${i}.txt`, `payload-${i}-${'x'.repeat(256)}`);
      }
      vfs.dispose();
    });

    benchmarks.vfs50Reads = await bench('vfs:read-50-files', async () => {
      const bus = new mod.EventBus();
      const vfs = new mod.VfsService(bus, new mod.MemoryVfsDriver());
      await vfs.boot();
      for (let i = 0; i < 50; i++) {
        await vfs.writeFile(`/home/Documents/file-${i}.txt`, `payload-${i}`);
      }
      const t0 = performance.now();
      for (let i = 0; i < 50; i++) {
        await vfs.readText(`/home/Documents/file-${i}.txt`);
      }
      void t0;
      vfs.dispose();
    }, Math.min(SAMPLES, 10));

    // 5. Loom 20-module compiler phases
    const loomFiles = buildSyntheticLoomProject(20);
    const stdSigs = mod.getStdModuleSignatures();
    const mainSrc = loomFiles['src/main.loom'];

    benchmarks.loomLexParseMain = await bench('loom:lex+parse (entry)', () => {
      mod.parse(mainSrc, 'src/main.loom');
    });

    benchmarks.loom20ModCompile = await bench('loom:20-module-full-compile', () => {
      const host = new mod.MemorySourceHost(loomFiles);
      const graph = mod.buildModuleGraph('src/main.loom', host, stdSigs);
      const checked = mod.checkModuleGraph(graph, stdSigs);
      const hir = mod.lowerToHir(checked, { treeShake: true });
      mod.emitJavaScript(hir, { mode: 'iife', generatedFile: 'bench.js' });
    });

    // 6. Loom Language Service incremental edit + diagnostics (20 modules, 1 edited file)
    const ls = new mod.LoomLanguageService();
    const snapshots = Object.entries(loomFiles).map(([p, content]) => ({ path: p, content, version: 1 }));
    ls.openWorkspace('bench-ws', snapshots);
    ls.getDiagnostics('bench-ws'); // warm cache
    let editVer = 2;
    benchmarks.loomLsIncrementalEdit = await bench('loom-ls:incremental-edit-1-of-20-files', () => {
      ls.changeDocument(
        'bench-ws',
        'src/mod_18.loom',
        loomFiles['src/mod_18.loom'] + `\n// edit ${editVer}\n`,
        editVer++,
      );
      ls.getDiagnostics('bench-ws');
    });

    // 7. Registry archive pack + search
    const regSrv = new mod.LoomRegistryServer({ environment: 'development' });
    benchmarks.registryArchivePack = await bench('registry:deterministic-archive-pack', async () => {
      await mod.packDeterministicArchive('@bench/lib', '1.0.0', {
        'project.loom': loomFiles['project.loom'],
        'src/main.loom': loomFiles['src/main.loom'],
        'src/mod_0.loom': loomFiles['src/mod_0.loom'],
      });
    });

    benchmarks.registryHealthRpc = await bench('registry:in-process-health-and-search', async () => {
      const r1 = await regSrv.handleRequest(new Request('https://reg.bench/v1/health'));
      await r1.json();
      const r2 = await regSrv.handleRequest(new Request('https://reg.bench/v1/packages?q=test'));
      await r2.json();
    });

    // 7b. Assistant context compaction (100 messages) & Loom app build+test workflow
    const longHistory = [];
    for (let i = 0; i < 40; i++) {
      longHistory.push({ role: 'user', content: `Turn ${i}: inspect and update Loom app module ${i}` });
      longHistory.push({
        role: 'assistant',
        content: null,
        tool_calls: [{ id: `c_${i}`, type: 'function', function: { name: 'loom_read_file', arguments: '{"filePath":"src/main.loom"}' } }],
      });
      longHistory.push({
        role: 'tool',
        tool_call_id: `c_${i}`,
        name: 'loom_read_file',
        content: JSON.stringify({ ok: true, data: { filePath: 'src/main.loom', content: 'x'.repeat(3000) } }),
      });
      longHistory.push({ role: 'assistant', content: `Completed update ${i}.` });
    }
    benchmarks.assistantContextBuild = await bench('assistant:context-build-160-msgs', () => {
      mod.buildManagedContext({
        systemPrompt: 'Toolbox Assistant system prompt.',
        history: longHistory,
        activeProject: {
          slug: 'bench-app',
          projectPath: '/home/Projects/bench-app',
          backend: 'loom',
          target: 'toolbox',
          files: ['project.loom', 'src/main.loom', 'src/model.loom', 'tests/model.test.loom'],
          changedFiles: ['src/main.loom'],
          lastCheckOk: true,
          lastBuildOk: true,
          updatedAt: Date.now(),
        },
      });
    });

    const starterLoom = mod.buildAssistantLoomStarterFiles({
      slug: 'bench-loom-app',
      name: 'Bench Loom App',
      target: 'toolbox',
      template: 'toolbox',
    });
    const astLs = new mod.LoomLanguageService();
    astLs.openWorkspace(
      'ast-bench',
      Object.entries(starterLoom).map(([p, content]) => ({ path: p, content, version: 1 })),
    );
    benchmarks.assistantLoomBuildAndTest = await bench('assistant:loom-build-and-test', async () => {
      await astLs.buildProject('ast-bench', 'toolbox');
      await astLs.runTests('ast-bench');
    });

    // 8. Optional live production HTTP latency probe
    let liveProbe = null;
    if (runLive) {
      const liveTimes = [];
      for (let i = 0; i < 5; i++) {
        const t0 = performance.now();
        const resp = await fetch('https://tlbox.app/api/loom-registry/v1/health');
        await resp.json();
        liveTimes.push(performance.now() - t0);
      }
      liveProbe = { url: 'https://tlbox.app/api/loom-registry/v1/health', ...summarize(liveTimes) };
    }

    // 9. Memory stability check (50 repeated kernel+window+VFS create/dispose cycles)
    const heapBefore = process.memoryUsage().heapUsed;
    for (let i = 0; i < 50; i++) {
      const k = mod.createKernel({ inMemoryVfs: true });
      await k.boot();
      const w = k.windows.openWindow({ appId: 'com.toolbox.files', title: 'Files', workspaceId: 'ws-main' });
      k.windows.closeWindow(w.id);
      k.dispose();
    }
    const heapAfter = process.memoryUsage().heapUsed;
    const memoryStability = {
      cycles: 50,
      heapBeforeMb: Number((heapBefore / (1024 * 1024)).toFixed(2)),
      heapAfterMb: Number((heapAfter / (1024 * 1024)).toFixed(2)),
      deltaMb: Number(((heapAfter - heapBefore) / (1024 * 1024)).toFixed(2)),
    };

    const report = {
      timestamp: new Date().toISOString(),
      environment: {
        platform: process.platform,
        arch: process.arch,
        nodeVersion: process.versions.node,
        cpuModel: os.cpus()[0]?.model || 'unknown',
        cpuCount: os.cpus().length,
        totalMemGb: Number((os.totalmem() / (1024 ** 3)).toFixed(1)),
      },
      build: measureBuildOutput(),
      benchmarks,
      memoryStability,
      ...(liveProbe ? { liveProbe } : {}),
    };

    if (outFile) {
      fs.mkdirSync(path.dirname(outFile), { recursive: true });
      fs.writeFileSync(outFile, `${JSON.stringify(report, null, 2)}\n`, 'utf-8');
    }

    console.log(JSON.stringify(report, null, 2));

    if (checkBudgets) {
      const failures = [];
      const b = report.build;
      if (b?.entryJs && b.entryJs.rawKb > 1100) {
        failures.push(`Entry JS rawKb ${b.entryJs.rawKb} KB exceeded critical budget 1100 KB`);
      }
      if (b?.entryCss && b.entryCss.rawKb > 300) {
        failures.push(`Entry CSS rawKb ${b.entryCss.rawKb} KB exceeded critical budget 300 KB`);
      }
      if (benchmarks.vfs50Writes.medianMs > 120) {
        failures.push(`vfs50Writes median ${benchmarks.vfs50Writes.medianMs}ms exceeded budget 120ms`);
      }
      if (benchmarks.window20Lifecycle.medianMs > 80) {
        failures.push(`window20Lifecycle median ${benchmarks.window20Lifecycle.medianMs}ms exceeded budget 80ms`);
      }
      if (benchmarks.loom20ModCompile.medianMs > 80) {
        failures.push(`loom20ModCompile median ${benchmarks.loom20ModCompile.medianMs}ms exceeded budget 80ms`);
      }
      if (benchmarks.assistantContextBuild.medianMs > 25) {
        failures.push(`assistantContextBuild median ${benchmarks.assistantContextBuild.medianMs}ms exceeded budget 25ms`);
      }
      if (benchmarks.assistantLoomBuildAndTest.medianMs > 80) {
        failures.push(`assistantLoomBuildAndTest median ${benchmarks.assistantLoomBuildAndTest.medianMs}ms exceeded budget 80ms`);
      }
      if (failures.length > 0) {
        console.error('\nPERFORMANCE BUDGET FAILURES:\n - ' + failures.join('\n - '));
        process.exit(1);
      }
      console.error('\nAll performance budgets PASSED.');
    }
  } finally {
    cleanup();
  }
}

main().catch((err) => {
  console.error('perf-benchmark failed:', err);
  process.exit(1);
});
