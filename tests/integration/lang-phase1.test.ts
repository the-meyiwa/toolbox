import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerSystemApps } from '@apps/register-system-apps';
import { createKernel, type ToolboxKernel } from '@kernel/kernel';
import { buildSandboxSrcdoc, SANDBOX_CSP } from '@runtime/bridge/sandbox-bootstrap';
import { AppRuntime } from '@runtime/lifecycle';
import { parseAppPackage } from '@runtime/packaging';
import { MemorySourceHost } from '../../packages/lang-core';
import { compileLoomFile, compileLoomProject } from '../../packages/lang-target-toolbox';

describe('Loom Phase 1.6 — Toolbox Target Integration & Security', () => {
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

  it('compiles a multi-file Loom project with project.loom, assets, worker fn, installs into real AppRuntime, and executes live', async () => {
    const host = new MemorySourceHost({
      'project.loom': `
project {
  id: "dev.loom.phase1demo",
  name: "Loom Phase 1 Demo",
  version: "1.2.0",
  description: "Multi-file Loom application with worker and assets.",
  category: "utilities",
  entry: "src/main.loom",
  assets: ["assets/banner.txt"],
  window: { width: 720, height: 500 },
}
`,
      'assets/banner.txt': 'Welcome to Loom!',
      'src/calc.loom': `
pub worker fn fib(n: Int) -> Int {
  var a = 0
  var b = 1
  var i = 0
  while i < n {
    let next = a + b
    a = b
    b = next
    i = i + 1
  }
  return a
}
`,
      'src/main.loom': `
use "./calc" as calc
use "toolbox/app" as app
use "toolbox/storage" as storage
use "toolbox/notifications" as notify
use "toolbox/window" as win
use "toolbox/ui" as ui

async fn main() -> Result<Void, Error> {
  let banner = app.asset("assets/banner.txt") ?? "Default"
  let f10 = await calc.fib(10)?
  await storage.set("last_fib", f10)?
  let usage = await storage.usage()?
  let delivered = await notify.send("Computed", "fib(10)=\${f10}, bytes=\${usage.bytes_used}")?
  await win.set_title("Loom Demo (\${f10})")?
  let view = ui.column([
    ui.heading(banner),
    ui.text("fib(10) = \${f10}, delivered = \${delivered}"),
  ])
  ui.mount(view)
  return Ok()
}
`,
    });

    const compiled = await compileLoomProject(host);
    const compiled2 = await compileLoomProject(host);
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.ok).toBe(true);
    expect(compiled.tbappJson).toBeDefined();
    // Deterministic JS emission across repeated compiles
    expect(compiled.source?.js).toBe(compiled2.source?.js);
    expect(compiled.source?.workerJs).toBe(compiled2.source?.workerJs);
    expect(compiled.inferredPermissions).toEqual(['notifications', 'storage', 'window:manage']);
    expect(compiled.source?.workerJs).toBeDefined();
    expect(compiled.source?.files?.['assets/banner.txt']).toBe('Welcome to Loom!');
    expect(compiled.sourceMap?.sources).toEqual(['src/calc.loom', 'src/main.loom']);

    // 1. Verify canonical SHA-256 package via Toolbox's real parseAppPackage()
    const parsedPkg = await parseAppPackage(compiled.tbappJson!);
    expect(parsedPkg.manifest.id).toBe('dev.loom.phase1demo');
    expect(parsedPkg.manifest.permissions).toEqual(['notifications', 'storage', 'window:manage']);
    expect(parsedPkg.manifest.runtime.workerEntry).toBe('worker.js');

    // 2. Install & launch through real Toolbox AppRuntime
    const installed = await runtime.installPackage(parsedPkg.manifest, parsedPkg.source);
    expect(installed.manifest.id).toBe('dev.loom.phase1demo');
    expect(runtime.registry.get('dev.loom.phase1demo')).toBeDefined();

    const instance = await runtime.launchApp('dev.loom.phase1demo');
    expect(runtime.getAppState('dev.loom.phase1demo')).toBe('running');

    // 3. Verify sandbox srcdoc preserves SANDBOX_CSP untouched and has zero bare ESM syntax
    const srcdoc = buildSandboxSrcdoc(
      instance.manifest,
      instance.source!,
      'dark',
      'test-nonce',
      instance.instanceId,
    );
    expect(srcdoc).toContain(SANDBOX_CSP.replace(/"/g, '&quot;'));
    expect(parsedPkg.source.js).not.toMatch(/^\s*(?:import|export)\s+/m);
    expect(parsedPkg.source.js).not.toMatch(/\bconst\s+window\b/);

    // 4. Execute compiled app AND generated workerJs live against mock window.Toolbox
    document.body.innerHTML = parsedPkg.source.html;
    const saved = new Map<string, unknown>();
    const setTitle = vi.fn(async () => {});
    const sendNotif = vi.fn(async () => false); // simulate 1200ms rate-limit returning false
    const readyFn = vi.fn();

    const runWorker = new Function(
      'payload',
      `var userFn = (${parsedPkg.source.workerJs!}); return userFn(payload);`,
    );

    (globalThis as unknown as { Toolbox: unknown }).Toolbox = {
      app: {
        id: parsedPkg.manifest.id,
        name: parsedPkg.manifest.name,
        version: parsedPkg.manifest.version,
        files: parsedPkg.source.files,
      },
      storage: {
        set: async (k: string, v: unknown) => {
          saved.set(k, v);
        },
        usage: async () => ({
          appId: parsedPkg.manifest.id,
          keyCount: saved.size,
          bytesUsed: 128,
          maxKeys: 500,
          maxBytes: 1048576,
        }),
      },
      notifications: { send: sendNotif },
      window: { setTitle },
      worker: { run: async (payload: unknown) => await runWorker(payload) },
      lifecycle: { ready: readyFn },
    };

    try {
      const execMain = new Function(parsedPkg.source.js);
      execMain();
      await new Promise((r) => setTimeout(r, 30));

      expect(readyFn).toHaveBeenCalledTimes(1);
      expect(saved.get('last_fib')).toBe(55);
      expect(setTitle).toHaveBeenCalledWith('Loom Demo (55)');
      expect(sendNotif).toHaveBeenCalledWith({
        title: 'Computed',
        body: 'fib(10)=55, bytes=128',
        level: 'info',
      });
      expect(document.getElementById('app')?.textContent).toContain('Welcome to Loom!');
      expect(document.getElementById('app')?.textContent).toContain('fib(10) = 55, delivered = false');
    } finally {
      delete (globalThis as unknown as { Toolbox?: unknown }).Toolbox;
    }
  });

  it('tracks symbol-level permission provenance even across local variable aliases (Design Review #1)', async () => {
    const res = await compileLoomFile(`
app {
  id: "dev.loom.aliased",
  name: "Aliased Perm",
  version: "1.0.0",
  description: "Tests symbol-level permission inference through aliases.",
}
use "toolbox/storage" as storage

async fn main() -> Result<Void, Error> {
  let persist = storage.set
  await persist("secret", "value")?
  return Ok()
}
`);
    expect(res.ok).toBe(true);
    expect(res.inferredPermissions).toEqual(['storage']);
    expect(res.manifest?.permissions).toEqual(['storage']);
  });

  it('enforces deny_permissions (E409) on both direct and aliased calls', async () => {
    const res = await compileLoomFile(`
app {
  id: "dev.loom.denied",
  name: "Denied Perm",
  version: "1.0.0",
  description: "Tests deny_permissions enforcement.",
  deny_permissions: ["storage"],
}
use "toolbox/storage" as storage

async fn main() -> Result<Void, Error> {
  let save = storage.set
  await save("k", "v")?
  return Ok()
}
`);
    expect(res.ok).toBe(false);
    expect(res.diagnostics.some((d) => d.code === 'E409')).toBe(true);
  });

  it('rejects system-only extra_permissions (E403), reserved com.toolbox.* IDs (E404), and duplicate manifests (E405)', async () => {
    const sysPerm = await compileLoomFile(`
app {
  id: "com.toolbox.hijack",
  name: "Bad App",
  version: "1.0.0",
  description: "Attempts reserved id and system permission.",
  extra_permissions: ["system:apps"],
}
fn main() -> Void {}
`);
    expect(sysPerm.ok).toBe(false);
    expect(sysPerm.diagnostics.some((d) => d.code === 'E403')).toBe(true);
    expect(sysPerm.diagnostics.some((d) => d.code === 'E404')).toBe(true);

    const dupHost = new MemorySourceHost({
      'project.loom': `project { id: "dev.loom.dup", name: "Dup", version: "1.0.0", description: "Dup manifest." }`,
      'main.loom': `app { id: "dev.loom.dup2", name: "Dup2", version: "1.0.0", description: "Inline dup." }\nfn main() -> Void {}`,
    });
    const dupRes = await compileLoomProject(dupHost);
    expect(dupRes.ok).toBe(false);
    expect(dupRes.diagnostics.some((d) => d.code === 'E405')).toBe(true);
  });

  it('enforces network allow_origins rules (E401 missing, E402 non-HTTPS, E408 unlisted origin)', async () => {
    const noOrigins = await compileLoomFile(`
app {
  id: "dev.loom.net1",
  name: "Net One",
  version: "1.0.0",
  description: "Missing allow_origins.",
}
use "toolbox/net" as net
async fn main() -> Result<Void, Error> {
  let _ = await net.get("https://api.example.com/v1")?
  return Ok()
}
`);
    expect(noOrigins.diagnostics.some((d) => d.code === 'E401')).toBe(true);

    const httpOrigin = await compileLoomFile(`
app {
  id: "dev.loom.net2",
  name: "Net Two",
  version: "1.0.0",
  description: "Non-HTTPS origin.",
  allow_origins: ["http://insecure.example.com"],
}
use "toolbox/net" as net
async fn main() -> Result<Void, Error> {
  let _ = await net.get("http://insecure.example.com/v1")?
  return Ok()
}
`);
    expect(httpOrigin.diagnostics.some((d) => d.code === 'E402')).toBe(true);

    const unlistedOrigin = await compileLoomFile(`
app {
  id: "dev.loom.net3",
  name: "Net Three",
  version: "1.0.0",
  description: "Unlisted origin call.",
  allow_origins: ["https://allowed.example.com"],
}
use "toolbox/net" as net
async fn main() -> Result<Void, Error> {
  let _ = await net.get("https://other.example.com/data")?
  return Ok()
}
`);
    expect(unlistedOrigin.diagnostics.some((d) => d.code === 'E408')).toBe(true);

    const validNet = await compileLoomFile(`
app {
  id: "dev.loom.net4",
  name: "Net Four",
  version: "1.0.0",
  description: "Valid HTTPS allowlisted network request.",
  allow_origins: ["https://api.example.com"],
}
use "toolbox/net" as net
async fn main() -> Result<Void, Error> {
  let _ = await net.get("https://api.example.com/items")?
  return Ok()
}
`);
    expect(validNet.ok).toBe(true);
    expect(validNet.manifest?.networkAllowlist).toEqual(['https://api.example.com']);
    expect(validNet.inferredPermissions).toEqual(['network']);
  });
});
