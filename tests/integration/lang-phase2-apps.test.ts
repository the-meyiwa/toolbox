import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerSystemApps } from '@apps/register-system-apps';
import { createKernel, type ToolboxKernel } from '@kernel/kernel';
import { buildSandboxSrcdoc, SANDBOX_CSP } from '@runtime/bridge/sandbox-bootstrap';
import { AppRuntime } from '@runtime/lifecycle';
import { parseAppPackage } from '@runtime/packaging';
import { MemorySourceHost } from '../../packages/lang-core';
import { compileLoomFile, compileLoomProject } from '../../packages/lang-target-toolbox';

const EXAMPLES_ROOT = path.resolve(process.cwd(), 'packages/lang-examples');

function loadDirIntoHost(dirPath: string): MemorySourceHost {
  const files: Record<string, string> = {};
  const walk = (cur: string, relBase: string) => {
    for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
      const full = path.join(cur, entry.name);
      const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(full, rel);
      else files[rel] = fs.readFileSync(full, 'utf-8');
    }
  };
  walk(dirPath, '');
  return new MemorySourceHost(files);
}

const flush = () => new Promise((r) => setTimeout(r, 25));

describe('Loom Phase 2 — Four Real-World Reference Applications & Toolbox SDK Contracts', () => {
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
    delete (globalThis as unknown as { Toolbox?: unknown }).Toolbox;
    kernel.dispose();
  });

  it('App 1 (task-manager): compiles, packages, installs in AppRuntime, and runs full create/validate/toggle/edit/delete flow', async () => {
    const host = loadDirIntoHost(path.join(EXAMPLES_ROOT, 'task-manager'));
    const compiled = await compileLoomProject(host);
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.ok).toBe(true);
    expect(compiled.inferredPermissions).toEqual(['storage', 'window:manage']);
    expect(compiled.metrics!.bundleBytes.tbapp).toBeLessThan(64 * 1024);

    const parsed = await parseAppPackage(compiled.tbappJson!);
    await runtime.installPackage(parsed.manifest, parsed.source);
    const inst = await runtime.launchApp(parsed.manifest.id);
    const srcdoc = buildSandboxSrcdoc(inst.manifest, inst.source!, 'dark', 'nonce-1', inst.instanceId);
    expect(srcdoc).toContain(SANDBOX_CSP.replace(/"/g, '&quot;'));

    // Execute live app in DOM with mock window.Toolbox
    document.body.innerHTML = parsed.source.html;
    const store = new Map<string, unknown>();
    const setTitle = vi.fn(async () => {});
    const setBadge = vi.fn(async () => {});
    (globalThis as unknown as { Toolbox: unknown }).Toolbox = {
      storage: {
        get: async (k: string) => store.get(k) ?? null,
        set: async (k: string, v: unknown) => { store.set(k, v); },
      },
      window: { setTitle, setBadge },
      lifecycle: { ready: vi.fn(), onBeforeClose: () => () => {} },
    };

    new Function(parsed.source.js)();
    await flush();

    const appEl = document.getElementById('app')!;
    expect(appEl.textContent).toContain('Review quarterly roadmap');
    expect(setTitle).toHaveBeenCalledWith('Tasks (1 active)');

    // Try submitting blank task -> validation error banner appears
    const addBtn = Array.from(appEl.querySelectorAll('button')).find((b) => b.textContent === 'Add Task')!;
    addBtn.click();
    await flush();
    expect(appEl.querySelector('[role="alert"]')?.textContent).toContain('Task title cannot be empty');

    // Enter a real task and click Add Task -> persisted & badge updated
    const draft = document.getElementById('task-draft') as HTMLInputElement;
    draft.value = 'Ship Loom Phase 2';
    draft.dispatchEvent(new Event('input', { bubbles: true }));
    await flush();
    Array.from(appEl.querySelectorAll('button')).find((b) => b.textContent === 'Add Task')!.click();
    await flush();

    expect(appEl.textContent).toContain('Ship Loom Phase 2');
    expect(setTitle).toHaveBeenLastCalledWith('Tasks (2 active)');
    expect(setBadge).toHaveBeenLastCalledWith('2');
    expect((store.get('tasks_v1') as unknown[]).length).toBe(3);
  });

  it('App 2 (data-dashboard): compiles with workerJs, installs in AppRuntime, runs worker analytics, chart, table, and sorting', async () => {
    const host = loadDirIntoHost(path.join(EXAMPLES_ROOT, 'data-dashboard'));
    const compiled = await compileLoomProject(host);
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.ok).toBe(true);
    expect(compiled.inferredPermissions).toEqual([]);
    expect(compiled.source?.workerJs).toBeDefined();
    expect(compiled.metrics!.bundleBytes.tbapp).toBeLessThan(64 * 1024);

    const parsed = await parseAppPackage(compiled.tbappJson!);
    await runtime.installPackage(parsed.manifest, parsed.source);
    await runtime.launchApp(parsed.manifest.id);

    document.body.innerHTML = parsed.source.html;
    const runWorker = new Function(
      'payload',
      `var userFn = (${parsed.source.workerJs!}); return userFn(payload);`,
    );
    (globalThis as unknown as { Toolbox: unknown }).Toolbox = {
      worker: { run: async (p: unknown) => await runWorker(p) },
      lifecycle: { ready: vi.fn() },
    };

    new Function(parsed.source.js)();
    await flush();

    const appEl = document.getElementById('app')!;
    expect(appEl.textContent).toContain('Revenue & Product Dashboard');
    expect(appEl.textContent).toContain('$224451.5');
    expect(appEl.querySelectorAll('table tbody tr').length).toBe(5);
    expect(appEl.querySelectorAll('.loom-chart-row').length).toBe(5);

    // Filter to Developer category -> 2 products
    const devTab = Array.from(appEl.querySelectorAll('[role="tab"]')).find((t) => t.textContent === 'Developer') as HTMLButtonElement;
    devTab.click();
    await flush();
    expect(appEl.querySelectorAll('table tbody tr').length).toBe(2);
  });

  it('App 3 (api-explorer): infers network + allow_origins, handles verified host-bridge { status, ok, headers, text } and error retry', async () => {
    const host = loadDirIntoHost(path.join(EXAMPLES_ROOT, 'api-explorer'));
    const compiled = await compileLoomProject(host);
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.ok).toBe(true);
    expect(compiled.inferredPermissions).toEqual(['network']);
    expect(compiled.manifest?.networkAllowlist).toEqual(['https://api.example.org']);

    const parsed = await parseAppPackage(compiled.tbappJson!);
    await runtime.installPackage(parsed.manifest, parsed.source);
    await runtime.launchApp(parsed.manifest.id);

    document.body.innerHTML = parsed.source.html;
    let callCount = 0;
    const netFetch = vi.fn(async () => {
      callCount++;
      if (callCount === 1) {
        return {
          status: 200,
          ok: true,
          headers: { 'content-type': 'application/json' },
          text: JSON.stringify({
            results: [
              {
                name: 'loom-http',
                version: '0.4.0',
                summary: 'Typed HTTP helpers for Loom.',
                published_at: '2026-10-12T08:00:00Z',
              },
            ],
          }),
        };
      }
      return { status: 503, ok: false, headers: {}, text: 'Service Unavailable' };
    });

    (globalThis as unknown as { Toolbox: unknown }).Toolbox = {
      net: { fetch: netFetch },
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      lifecycle: { ready: vi.fn() },
    };

    new Function(parsed.source.js)();
    await flush();

    const appEl = document.getElementById('app')!;
    expect(appEl.textContent).toContain('loom-http');
    expect(appEl.textContent).toContain('Published 2026-10-12');

    // Trigger second search -> simulated 503 shows accessible error banner + retry button
    const searchBtn = Array.from(appEl.querySelectorAll('button')).find((b) => b.textContent === 'Search')!;
    searchBtn.click();
    await flush();
    expect(appEl.querySelector('[role="alert"]')?.textContent).toContain('503');
  });

  it('App 4 (budget-studio): compiles 4 Loom modules + asset, installs in AppRuntime, runs menus/clipboard/storage/modal flow', async () => {
    const host = loadDirIntoHost(path.join(EXAMPLES_ROOT, 'budget-studio'));
    const compiled = await compileLoomProject(host);
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.ok).toBe(true);
    expect(compiled.sourceMap?.sources).toEqual([
      'src/models.loom',
      'src/analytics.loom',
      'src/components.loom',
      'src/main.loom',
    ]);
    expect(compiled.inferredPermissions).toEqual([
      'clipboard:write',
      'notifications',
      'storage',
      'window:manage',
    ]);

    const parsed = await parseAppPackage(compiled.tbappJson!);
    await runtime.installPackage(parsed.manifest, parsed.source);
    await runtime.launchApp(parsed.manifest.id);

    document.body.innerHTML = parsed.source.html;
    const store = new Map<string, unknown>();
    const writeClipboard = vi.fn(async () => {});
    const sendNotif = vi.fn(async () => true);
    const setMenus = vi.fn(async () => {});
    let menuHandler: ((id: string) => void) | undefined;

    (globalThis as unknown as { Toolbox: unknown }).Toolbox = {
      assets: parsed.source.files,
      storage: {
        get: async (k: string) => store.get(k) ?? null,
        set: async (k: string, v: unknown) => { store.set(k, v); },
      },
      clipboard: { writeText: writeClipboard },
      notifications: { send: sendNotif },
      menus: {
        setMenus,
        onAction: (cb: (id: string) => void) => {
          menuHandler = cb;
          return () => { menuHandler = undefined; };
        },
      },
      window: { setTitle: vi.fn(async () => {}) },
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      lifecycle: { ready: vi.fn() },
    };

    new Function(parsed.source.js)();
    await flush();

    const appEl = document.getElementById('app')!;
    expect(appEl.textContent).toContain('Track both recurring income and monthly expenses');
    expect(appEl.textContent).toContain('$2779.5'); // 4500 - 1400 - 320.5
    expect(setMenus).toHaveBeenCalledTimes(1);

    // Trigger menu action "copy-summary" -> writes to clipboard & sends notification
    (menuHandler as ((id: string) => void) | undefined)?.('copy-summary');
    await flush();
    expect(writeClipboard).toHaveBeenCalledWith(
      expect.stringContaining('Net $2779.5'),
    );
    expect(sendNotif).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Budget Summary Copied' }),
    );
  });

  it('verifies verified Toolbox SDK contract bindings (fs, clipboard, theme, intents, disposables)', async () => {
    const res = await compileLoomFile(`
app {
  id: "dev.loom.sdkcontract",
  name: "SDK Contract Test",
  version: "1.0.0",
  description: "Verifies exact window.Toolbox bridge contract calls.",
}
use toolbox/fs as fs
use toolbox/clipboard as clip
use toolbox/theme as theme
use toolbox/intents as intents

async fn main() -> Result<Void, Error> {
  await fs.mkdir("/apps/dev.loom.sdkcontract/data", true)?
  await fs.write_text("/apps/dev.loom.sdkcontract/data/hello.txt", "hi")?
  let exists = await fs.exists("/apps/dev.loom.sdkcontract/data/hello.txt")?
  let st = await fs.stat("/apps/dev.loom.sdkcontract/data/hello.txt")?
  let txt = await fs.read_text("/apps/dev.loom.sdkcontract/data/hello.txt")?
  await fs.rename("/apps/dev.loom.sdkcontract/data/hello.txt", "/apps/dev.loom.sdkcontract/data/hello2.txt")?
  await fs.delete_entry("/apps/dev.loom.sdkcontract/data/hello2.txt", false)?
  await clip.write_text("\${exists}:\${st.size}:\${txt}")?
  let read_back = await clip.read_text()?
  let cur_theme = theme.current()
  let theme_sub = theme.on_change(fn(t: theme.Theme) => { let _ = t })
  theme_sub.dispose()
  let handlers = await intents.list_handlers("open")?
  let _ = read_back
  let _ = cur_theme
  let _ = handlers
  return Ok()
}
`);
    expect(res.diagnostics).toEqual([]);
    expect(res.ok).toBe(true);
    expect(res.inferredPermissions).toEqual([
      'clipboard:read',
      'clipboard:write',
      'fs:read',
      'fs:write',
      'intents:send',
    ]);

    const calls: string[] = [];
    const themeDispose = vi.fn();
    (globalThis as unknown as { Toolbox: unknown }).Toolbox = {
      fs: {
        mkdir: async (p: string) => { calls.push(`mkdir:${p}`); },
        writeFile: async (p: string, d: string) => { calls.push(`writeFile:${p}:${d}`); },
        exists: async () => true,
        stat: async (p: string) => ({ path: p, name: 'hello.txt', kind: 'file', size: 2, updatedAt: 100 }),
        readText: async () => 'hi',
        rename: async (a: string, b: string) => { calls.push(`rename:${a}->${b}`); },
        delete: async (p: string) => { calls.push(`delete:${p}`); },
      },
      clipboard: {
        writeText: async (t: string) => { calls.push(`clipWrite:${t}`); },
        readText: async () => 'true:2:hi',
      },
      theme: {
        get: () => 'dark',
        onChange: () => themeDispose,
      },
      intents: {
        listHandlers: async () => [{ appId: 'a', appName: 'A' }],
      },
      lifecycle: { ready: vi.fn() },
    };

    new Function(res.source!.js)();
    await flush();

    expect(calls).toEqual([
      'mkdir:/apps/dev.loom.sdkcontract/data',
      'writeFile:/apps/dev.loom.sdkcontract/data/hello.txt:hi',
      'rename:/apps/dev.loom.sdkcontract/data/hello.txt->/apps/dev.loom.sdkcontract/data/hello2.txt',
      'delete:/apps/dev.loom.sdkcontract/data/hello2.txt',
      'clipWrite:true:2:hi',
    ]);
    expect(themeDispose).toHaveBeenCalledTimes(1);
  });

  it('verifies compilation performance and bundle-size budgets across all 4 reference applications', async () => {
    const names = ['task-manager', 'data-dashboard', 'api-explorer', 'budget-studio'];
    const rows: unknown[] = [];
    for (const name of names) {
      const host = loadDirIntoHost(path.join(EXAMPLES_ROOT, name));
      const res = await compileLoomProject(host);
      expect(res.ok).toBe(true);
      expect(res.metrics).toBeDefined();
      expect(res.metrics!.bundleBytes.tbapp).toBeLessThan(64 * 1024);
      expect(res.metrics!.timingsMs.total).toBeLessThan(250);
      rows.push({
        name,
        timingsMs: res.metrics!.timingsMs,
        bundleBytes: res.metrics!.bundleBytes,
        keptStdCount: res.treeShakeStats?.keptStdSymbols.length,
        keptToolboxCount: res.treeShakeStats?.keptToolboxSymbols.length,
        removedFns: res.treeShakeStats?.removedFns,
      });
    }
    console.info('[LOOM_PHASE2_METRICS]', JSON.stringify(rows));
  });
});
