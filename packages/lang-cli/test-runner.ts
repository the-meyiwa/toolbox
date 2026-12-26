import fs from 'node:fs';
import path from 'node:path';
import { checkModuleGraph } from '../lang-core/checker';
import type { Diagnostic } from '../lang-core/diagnostics';
import { lowerToHir } from '../lang-core/hir';
import { buildModuleGraph } from '../lang-core/module-graph';
import { emitJavaScript } from '../lang-codegen-js/emitter';
import { getStdModuleSignatures } from '../lang-stdlib/signatures';
import { NodeSourceHost, toPosixPath, type PackageResolutionRoot } from './host';

export interface ExecutedTestCase {
  file: string;
  suite: string;
  name: string;
  passed: boolean;
  error?: string;
  durationMs: number;
}

export interface TestSuiteRunResult {
  ok: boolean;
  filesDiscovered: string[];
  total: number;
  passed: number;
  failed: number;
  cases: ExecutedTestCase[];
  diagnostics: Diagnostic[];
  durationMs: number;
}

export function discoverTestFiles(rootDir: string): string[] {
  const absRoot = path.resolve(rootDir);
  const found: string[] = [];

  const walk = (cur: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const ent of entries) {
      if (ent.name === 'dist' || ent.name === 'node_modules' || ent.name === '.git') continue;
      const full = path.join(cur, ent.name);
      if (ent.isDirectory()) {
        walk(full);
      } else if (ent.isFile() && ent.name.endsWith('.loom')) {
        const rel = toPosixPath(path.relative(absRoot, full));
        if (rel.startsWith('tests/') || rel.endsWith('.test.loom')) {
          found.push(rel);
        }
      }
    }
  };

  walk(absRoot);
  return found.sort((a, b) => a.localeCompare(b));
}

export async function runLoomTests(
  rootDir: string,
  resolvedPackages: PackageResolutionRoot[] = [],
  specificFiles?: string[],
): Promise<TestSuiteRunResult> {
  const t0 = performance.now();
  const files =
    specificFiles && specificFiles.length > 0
      ? specificFiles.map((f) => toPosixPath(path.relative(rootDir, path.resolve(rootDir, f))))
      : discoverTestFiles(rootDir);

  const cases: ExecutedTestCase[] = [];
  const diagnostics: Diagnostic[] = [];
  let total = 0;
  let passed = 0;
  let failed = 0;

  const ext = getStdModuleSignatures();

  for (const relFile of files) {
    const host = new NodeSourceHost(rootDir, resolvedPackages);
    const graph = buildModuleGraph(relFile, host, ext);
    const checked = checkModuleGraph(graph, ext);
    if (checked.diagnostics.some((d) => d.severity === 'error')) {
      diagnostics.push(...checked.diagnostics);
      continue;
    }

    const entryMod = checked.modules.get(relFile);
    const entryFnNames = entryMod ? [...entryMod.functions.keys()] : [];
    const testFnNames = entryFnNames.filter((n) => n.startsWith('test_'));
    const entryRoots = [
      ...entryFnNames.filter((n) => n === 'run_tests' || n === 'main'),
      ...testFnNames,
    ];

    const hir = lowerToHir(checked, { treeShake: true, entryRoots });
    const emitted = emitJavaScript(hir, { mode: 'factory', generatedFile: `${relFile}.js` });

    const factory = new Function(`return (${emitted.js});`)() as (
      hostObj?: unknown,
    ) => Record<string, (...args: unknown[]) => unknown>;
    const exports = factory({
      print: () => {},
      log: () => {},
    });

    // Clear global std/test registry before executing file
    (globalThis as unknown as { __loom_test_registry?: unknown }).__loom_test_registry = {
      suite: relFile,
      cases: [],
    };

    try {
      // Style 1: File exports `run_tests()` returning TestReport directly
      if (typeof exports.run_tests === 'function') {
        const report = (await exports.run_tests()) as {
          total?: number;
          passed?: number;
          failed?: number;
          cases?: Array<{ suite: string; name: string; passed: boolean; error?: { __tag: string; value?: string }; duration_ms: number }>;
        };
        if (report && Array.isArray(report.cases)) {
          for (const c of report.cases) {
            total++;
            if (c.passed) passed++;
            else failed++;
            cases.push({
              file: relFile,
              suite: c.suite || relFile,
              name: c.name,
              passed: Boolean(c.passed),
              error: c.error && c.error.__tag === 'Some' ? String(c.error.value) : undefined,
              durationMs: Number(c.duration_ms || 0),
            });
          }
          continue;
        }
      }

      // Style 2: File defines `test_*` functions (sync or async)
      if (testFnNames.length > 0) {
        for (const fnName of testFnNames) {
          const fn = exports[fnName];
          if (typeof fn !== 'function') continue;
          const start = Date.now();
          total++;
          try {
            const res = await fn();
            if (res && typeof res === 'object' && (res as { __tag?: string }).__tag === 'Err') {
              const errVal = (res as { value?: { message?: string } }).value;
              throw new Error(errVal?.message || JSON.stringify(errVal));
            }
            passed++;
            cases.push({
              file: relFile,
              suite: relFile,
              name: fnName,
              passed: true,
              durationMs: Date.now() - start,
            });
          } catch (err) {
            failed++;
            cases.push({
              file: relFile,
              suite: relFile,
              name: fnName,
              passed: false,
              error: err instanceof Error ? err.message : String(err),
              durationMs: Date.now() - start,
            });
          }
        }
      } else if (typeof exports.main === 'function') {
        // Style 3: File registers `std/test` cases inside `main()`
        const maybeReport = await exports.main();
        const reg = (
          globalThis as unknown as {
            __loom_test_registry?: { cases: Array<{ suite: string; name: string; fn: () => unknown }> };
          }
        ).__loom_test_registry;
        if (maybeReport && typeof maybeReport === 'object' && Array.isArray((maybeReport as { cases?: unknown[] }).cases)) {
          const rep = maybeReport as {
            cases: Array<{ suite: string; name: string; passed: boolean; error?: { __tag: string; value?: string }; duration_ms: number }>;
          };
          for (const c of rep.cases) {
            total++;
            if (c.passed) passed++;
            else failed++;
            cases.push({
              file: relFile,
              suite: c.suite || relFile,
              name: c.name,
              passed: Boolean(c.passed),
              error: c.error && c.error.__tag === 'Some' ? String(c.error.value) : undefined,
              durationMs: Number(c.duration_ms || 0),
            });
          }
        } else if (reg && reg.cases.length > 0) {
          for (const c of reg.cases) {
            const start = Date.now();
            total++;
            try {
              await c.fn();
              passed++;
              cases.push({
                file: relFile,
                suite: c.suite || relFile,
                name: c.name,
                passed: true,
                durationMs: Date.now() - start,
              });
            } catch (err) {
              failed++;
              cases.push({
                file: relFile,
                suite: c.suite || relFile,
                name: c.name,
                passed: false,
                error: err instanceof Error ? err.message : String(err),
                durationMs: Date.now() - start,
              });
            }
          }
        }
      }
    } catch (err) {
      total++;
      failed++;
      cases.push({
        file: relFile,
        suite: relFile,
        name: '<module execution>',
        passed: false,
        error: err instanceof Error ? err.message : String(err),
        durationMs: 0,
      });
    }
  }

  return {
    ok: diagnostics.every((d) => d.severity !== 'error') && failed === 0,
    filesDiscovered: files,
    total,
    passed,
    failed,
    cases,
    diagnostics,
    durationMs: Number((performance.now() - t0).toFixed(2)),
  };
}
