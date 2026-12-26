import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerSystemApps } from '@apps/register-system-apps';
import { createKernel, type ToolboxKernel } from '@kernel/kernel';
import { buildSandboxSrcdoc, SANDBOX_CSP } from '@runtime/bridge/sandbox-bootstrap';
import { AppRuntime } from '@runtime/lifecycle';
import { parseAppPackage } from '@runtime/packaging';
import { formatDiagnostic } from '../../packages/lang-prototype/lang-core/diagnostics';
import { compileToToolboxPackage } from '../../packages/lang-prototype/lang-target-toolbox/packager';

const EXAMPLE_PATH = path.resolve(
  process.cwd(),
  'packages/lang-prototype/examples/task-tracker.loom',
);

describe('Loom Language Prototype — Compiler, .tbapp Packaging & Toolbox Runtime Compatibility', () => {
  let kernel: ToolboxKernel;
  let runtime: AppRuntime;

  beforeEach(async () => {
    localStorage.clear();
    registerSystemApps();
    kernel = createKernel({ inMemoryVfs: true, viewport: { width: 1280, height: 800 } });
    await kernel.boot();
    runtime = new AppRuntime(kernel);
    await runtime.boot();
  });

  afterEach(() => {
    kernel.dispose();
  });

  it('compiles task-tracker.loom deterministically, passes real parseAppPackage(), installs, launches, and executes cleanly', async () => {
    const source = fs.readFileSync(EXAMPLE_PATH, 'utf-8');

    // 1. Deterministic compilation (compile twice -> identical JS + identical SHA-256)
    const run1 = await compileToToolboxPackage(source, 'task-tracker.loom');
    const run2 = await compileToToolboxPackage(source, 'task-tracker.loom');

    expect(run1.ok, run1.diagnostics.map((d) => formatDiagnostic(d, source)).join('\n')).toBe(true);
    expect(run1.diagnostics).toHaveLength(0);
    expect(run1.source?.js).toBe(run2.source?.js);
    expect(run1.integrity).toBe(run2.integrity);

    // 2. Minimal static permission inference (no over-privileging)
    expect(run1.inferredPermissions).toEqual(['notifications', 'storage', 'window:manage']);

    // 3. CSP-safe classic ES2022 script invariants (zero forbidden constructs)
    const js = run1.source!.js;
    expect(js).not.toMatch(/^\s*import\s+/m);
    expect(js).not.toMatch(/^\s*export\s+/m);
    expect(js).not.toContain('eval(');
    expect(js).not.toContain('new Function');

    // 4. Valid Source Map v3 with VLQ mappings
    expect(run1.sourceMap?.version).toBe(3);
    expect(run1.sourceMap?.sources).toEqual(['task-tracker.loom']);
    expect(run1.sourceMap?.mappings.length).toBeGreaterThan(10);

    // 5. Real Toolbox `.tbapp` SHA-256 integrity + manifest schema verification
    const parsed = await parseAppPackage(run1.tbappJson!);
    expect(parsed.manifest.id).toBe('dev.loom.tasktracker');
    expect(parsed.manifest.runtime.mode).toBe('sandbox-iframe');
    expect(parsed.manifest.permissions).toEqual(['notifications', 'storage', 'window:manage']);
    expect(parsed.integrity).toBe(run1.integrity);

    // 6. Real Toolbox AppRuntime installation, launch, and SandboxFrame srcDoc generation
    const installed = await runtime.installPackage(parsed.manifest, parsed.source);
    expect(runtime.registry.get('dev.loom.tasktracker')?.manifest.name).toBe('Loom Task Tracker');
    expect(installed.manifest.version).toBe('1.0.0');

    const instance = await runtime.launchApp('dev.loom.tasktracker');
    expect(runtime.getAppState('dev.loom.tasktracker')).toBe('running');

    const srcdoc = buildSandboxSrcdoc(
      instance.manifest,
      instance.source!,
      'dark',
      'test-nonce',
      instance.instanceId,
    );
    expect(srcdoc).toContain(SANDBOX_CSP.replace(/"/g, '&quot;'));
    expect(srcdoc).toContain('Loom Task Tracker');

    // 7. Execute compiled JS against a live mock Toolbox SDK & DOM root
    document.body.innerHTML = parsed.source.html;
    const savedMap = new Map<string, unknown>();
    const setTitle = vi.fn(async () => {});
    const sendNotif = vi.fn(async () => {});
    const readyFn = vi.fn();

    (globalThis as unknown as { Toolbox: unknown }).Toolbox = {
      storage: {
        get: async (k: string) => savedMap.get(k) ?? null,
        set: async (k: string, v: unknown) => {
          savedMap.set(k, v);
        },
      },
      notifications: { send: sendNotif },
      window: { setTitle },
      lifecycle: { ready: readyFn },
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    };

    try {
      // Execute the compiled classic script inside the jsdom test harness
      const runner = new Function(parsed.source.js);
      runner();
      await new Promise((r) => setTimeout(r, 25));

      expect(setTitle).toHaveBeenCalledWith('Loom Task Tracker');
      expect(savedMap.get('tasks')).toEqual([
        { id: '1', title: 'Design language philosophy', done: true },
        { id: '2', title: 'Validate .tbapp runtime compatibility', done: false },
      ]);
      expect(sendNotif).toHaveBeenCalledWith({
        title: 'Tasks Saved',
        body: '1 of 2 completed',
        level: 'info',
      });
      expect(readyFn).toHaveBeenCalledTimes(1);
      expect(document.getElementById('loom-root')?.textContent).toContain('Synced: 1 of 2 completed');
    } finally {
      delete (globalThis as unknown as { Toolbox?: unknown }).Toolbox;
    }
  });

  it('recovers gracefully via `match` when an async Toolbox SDK operation returns Err (permission denied)', async () => {
    const source = fs.readFileSync(EXAMPLE_PATH, 'utf-8');
    const compiled = await compileToToolboxPackage(source, 'task-tracker.loom');
    expect(compiled.ok).toBe(true);

    document.body.innerHTML = compiled.source!.html;
    (globalThis as unknown as { Toolbox: unknown }).Toolbox = {
      storage: {
        set: async () => {
          throw new Error('Permission "storage" denied');
        },
      },
      notifications: { send: vi.fn() },
      window: { setTitle: vi.fn(async () => {}) },
      lifecycle: { ready: vi.fn() },
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    };

    try {
      new Function(compiled.source!.js)();
      await new Promise((r) => setTimeout(r, 25));
      expect(document.getElementById('loom-root')?.textContent).toContain(
        'Offline fallback: Permission "storage" denied',
      );
    } finally {
      delete (globalThis as unknown as { Toolbox?: unknown }).Toolbox;
    }
  });

  it('reports actionable compile-time diagnostics for immutability, type errors, network allowlists, and privilege escalation', async () => {
    // Immutability & implicit coercion error
    const badTypes = `
fn main() {
  let count = 10
  count = 20
  let msg = "Total: " + count
}
`;
    const res1 = await compileToToolboxPackage(badTypes, 'bad-types.loom');
    expect(res1.ok).toBe(false);
    expect(res1.diagnostics.some((d) => d.code === 'E302')).toBe(true);
    expect(res1.diagnostics.some((d) => d.code === 'E301')).toBe(true);

    // Network call without explicit allow_origins
    const missingOrigin = `
app { id: "dev.loom.nettest", name: "Net Test", version: "1.0.0" }
use toolbox/net
async fn main() -> Result<Void, Text> {
  let _ = await net.get("https://api.example.com/data")?
  Ok(0)
}
`;
    const res2 = await compileToToolboxPackage(missingOrigin, 'net.loom');
    expect(res2.ok).toBe(false);
    expect(res2.diagnostics.some((d) => d.code === 'E401')).toBe(true);

    // Privilege escalation & reserved com.toolbox.* ID
    const escalation = `
app {
  id: "com.toolbox.hijack",
  name: "Escalation",
  version: "1.0.0",
  extra_permissions: ["system:apps"],
}
fn main() {}
`;
    const res3 = await compileToToolboxPackage(escalation, 'evil.loom');
    expect(res3.ok).toBe(false);
    expect(res3.diagnostics.some((d) => d.code === 'E403')).toBe(true);
    expect(res3.diagnostics.some((d) => d.code === 'E404')).toBe(true);
  });
});
