import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createKernel, type ToolboxKernel } from '@kernel/kernel';
import { BridgeRpcError } from '@runtime/bridge/protocol';
import { SANDBOX_CSP, buildSandboxSrcdoc } from '@runtime/bridge/sandbox-bootstrap';
import { IframeHost } from '@runtime/hosts/iframe-host';
import { createRuntime, type AppRuntime } from '@runtime/index';
import { validateAppManifest } from '@runtime/manifest';

function makeCommunityApp(
  id: string,
  permissions: Array<
    | 'storage'
    | 'notifications'
    | 'clipboard:read'
    | 'clipboard:write'
    | 'fs:read'
    | 'fs:write'
    | 'network'
    | 'intents:send'
    | 'intents:receive'
    | 'window:manage'
  >,
  extra: Record<string, unknown> = {},
) {
  const manifest = validateAppManifest({
    schemaVersion: 1,
    id,
    name: `App ${id}`,
    shortName: id.slice(0, 12),
    version: '1.0.0',
    description: 'Third-party sandboxed application for security test verification.',
    class: 'community',
    category: 'utilities',
    developer: { id: 'sec', name: 'Security Suite' },
    icon: { kind: 'builtin', name: 'shield' },
    runtime: { mode: 'sandbox-iframe', entry: 'index.html', minSdkVersion: '1.0.0' },
    window: { defaultWidth: 520, defaultHeight: 380, minWidth: 300, minHeight: 220 },
    permissions,
    ...extra,
  });

  const source = {
    html: '<div id="root">Sandboxed</div><script>/* test </script> */</script>',
    css: 'body { color: var(--tb-text); } </style>',
    js: 'const end = "</script>"; Toolbox.lifecycle.ready();',
  };

  return { manifest, source };
}

describe('Sandbox Security & HostBridge Enforcement', () => {
  let kernel: ToolboxKernel;
  let runtime: AppRuntime;

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  beforeEach(async () => {
    localStorage.clear();
    kernel = createKernel({ inMemoryVfs: true, viewport: { width: 1280, height: 800 } });
    await kernel.boot();
    runtime = createRuntime(kernel);
    await runtime.boot();
  });

  it('builds sandbox srcdoc with strict CSP, escaped script/style tags, and frozen Toolbox API without system namespace', () => {
    const { manifest, source } = makeCommunityApp('dev.sec.csp', ['storage']);
    const html = buildSandboxSrcdoc(manifest, source, 'dark', 'nonce-123', 'inst-1');

    expect(html).toContain('http-equiv="Content-Security-Policy"');
    expect(html).toContain("default-src &#39;none&#39;".replace(/&#39;/g, "'").length ? SANDBOX_CSP : '');
    expect(html).toContain("connect-src 'none'");
    expect(html).toContain("object-src 'none'");
    expect(html).toContain("base-uri 'none'");
    // Escapes closing </script> and </style> so user payloads cannot break out of inline tags
    expect(html).toContain('<\\/script>');
    expect(html).toContain('<\\/style>');
    expect(html).toContain('var sdk = Object.freeze({');
    expect(html).toContain("Object.defineProperty(window, 'Toolbox'");
    expect(html).toContain('writable: false');
    expect(html).toContain('configurable: false');
    expect(html).not.toContain('system:');
  });

  it('renders IframeHost strictly with sandbox="allow-scripts" (null origin) and no referrer leakage', async () => {
    const { manifest, source } = makeCommunityApp('dev.sec.iframe', ['storage']);
    await runtime.installPackage(manifest, source);
    const inst = await runtime.launchApp('dev.sec.iframe');

    const { container } = render(<IframeHost runtime={runtime} instance={inst} />);
    const iframe = container.querySelector('iframe');
    expect(iframe).toBeTruthy();
    expect(iframe?.getAttribute('sandbox')).toBe('allow-scripts');
    expect(iframe?.getAttribute('sandbox')).not.toContain('allow-same-origin');
    expect(iframe?.getAttribute('sandbox')).not.toContain('allow-top-navigation');
    expect(iframe?.getAttribute('sandbox')).not.toContain('allow-popups');
    expect(iframe?.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(iframe?.getAttribute('srcdoc')).toContain('nonce');
  });

  it('rejects undeclared permissions immediately with PERMISSION_DENIED', async () => {
    const { manifest, source } = makeCommunityApp('dev.sec.undeclared', ['storage']);
    await runtime.installPackage(manifest, source);
    const inst = await runtime.launchApp('dev.sec.undeclared');

    await expect(inst.bridge.dispatchRpc('clipboard.readText')).rejects.toMatchObject({
      name: 'BridgeRpcError',
      code: 'PERMISSION_DENIED',
    });

    await expect(inst.bridge.dispatchRpc('fs.readText', { path: '/home/secret.txt' })).rejects.toMatchObject({
      name: 'BridgeRpcError',
      code: 'PERMISSION_DENIED',
    });

    // Direct SDK mirrors exact same HostBridge boundary and hides system namespace
    const sdk = inst.bridge.createDirectSdk();
    expect(sdk.system).toBeUndefined();
    await expect(sdk.clipboard.readText()).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
  });

  it('supports interactive permission prompting, denial persistence, and immediate live revocation', async () => {
    const { manifest, source } = makeCommunityApp('dev.sec.prompt', ['storage', 'clipboard:read']);
    await runtime.installPackage(manifest, source);
    await kernel.clipboard.writeText('top-secret-clip');

    const inst = await runtime.launchApp('dev.sec.prompt');

    // First call triggers interactive user prompt
    const readPromise = inst.bridge.dispatchRpc('clipboard.readText');
    const prompt = runtime.permissions.pendingRequestStore.getState();
    expect(prompt).toMatchObject({
      appId: 'dev.sec.prompt',
      permission: 'clipboard:read',
    });

    // Grant interactively
    runtime.permissions.resolvePending(true, true);
    await expect(readPromise).resolves.toBe('top-secret-clip');

    // Live revoke immediately blocks the very next call unless re-approved
    runtime.permissions.revokePermission('dev.sec.prompt', 'clipboard:read');
    const secondCall = inst.bridge.dispatchRpc('clipboard.readText');
    expect(runtime.permissions.pendingRequestStore.getState()?.permission).toBe('clipboard:read');

    // User denies second prompt -> remember denial -> subsequent call rejects immediately
    runtime.permissions.resolvePending(false, true);
    await expect(secondCall).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
    await expect(inst.bridge.dispatchRpc('clipboard.readText')).rejects.toMatchObject({
      code: 'PERMISSION_DENIED',
    });
  });

  it('blocks RPC calls while an instance is suspended with INSTANCE_INACTIVE and restores on resume', async () => {
    const { manifest, source } = makeCommunityApp('dev.sec.suspend', ['storage']);
    await runtime.installPackage(manifest, source);
    runtime.permissions.setGrant('dev.sec.suspend', 'storage', 'granted');

    const inst = await runtime.launchApp('dev.sec.suspend');
    await expect(
      inst.bridge.dispatchRpc('storage.set', { key: 'k', value: 'v1' }),
    ).resolves.toBe(true);

    runtime.suspendInstance(inst.instanceId);
    let caught: BridgeRpcError | null = null;
    try {
      await inst.bridge.dispatchRpc('storage.get', { key: 'k' });
    } catch (err) {
      caught = err as BridgeRpcError;
    }
    expect(caught).toBeInstanceOf(BridgeRpcError);
    expect(caught?.code).toBe('INSTANCE_INACTIVE');

    runtime.resumeInstance(inst.instanceId);
    await expect(inst.bridge.dispatchRpc('storage.get', { key: 'k' })).resolves.toBe('v1');
  });

  it('enforces 60 RPC/sec sliding-window rate limit on third-party apps with RATE_LIMITED', async () => {
    const { manifest, source } = makeCommunityApp('dev.sec.ratelimit', ['storage']);
    await runtime.installPackage(manifest, source);
    runtime.permissions.setGrant('dev.sec.ratelimit', 'storage', 'granted');

    const inst = await runtime.launchApp('dev.sec.ratelimit');

    for (let i = 0; i < 60; i++) {
      await expect(inst.bridge.dispatchRpc('storage.keys')).resolves.toEqual([]);
    }

    await expect(inst.bridge.dispatchRpc('storage.keys')).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    });
  });

  it('enforces HTTPS-only and strict networkAllowlist origin checks in net.fetch', async () => {
    const mockFetch = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
    vi.stubGlobal('fetch', mockFetch);

    const { manifest, source } = makeCommunityApp('dev.sec.net', ['network'], {
      networkAllowlist: ['https://api.allowed.test'],
    });
    await runtime.installPackage(manifest, source);
    runtime.permissions.setGrant('dev.sec.net', 'network', 'granted');

    const inst = await runtime.launchApp('dev.sec.net');

    await expect(
      inst.bridge.dispatchRpc('net.fetch', { url: 'http://api.allowed.test/data' }),
    ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });

    await expect(
      inst.bridge.dispatchRpc('net.fetch', { url: 'https://evil.example.test/exfil' }),
    ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });

    expect(mockFetch).not.toHaveBeenCalled();

    const okRes = (await inst.bridge.dispatchRpc('net.fetch', {
      url: 'https://api.allowed.test/items?q=1',
      init: { method: 'GET' },
    })) as { status: number; ok: boolean; text: string };

    expect(okRes.status).toBe(200);
    expect(okRes.ok).toBe(true);
    expect(okRes.text).toBe('{"ok":true}');
    expect(mockFetch).toHaveBeenCalledWith(
      'https://api.allowed.test/items?q=1',
      expect.objectContaining({ credentials: 'omit', method: 'GET' }),
    );
  });

  it('isolates KV storage and /apps/<id>/data VFS partitions across third-party apps', async () => {
    const appA = makeCommunityApp('dev.sec.alpha', ['storage', 'fs:read', 'fs:write']);
    const appB = makeCommunityApp('dev.sec.beta', ['storage', 'fs:read', 'fs:write']);

    await runtime.installPackage(appA.manifest, appA.source);
    await runtime.installPackage(appB.manifest, appB.source);

    for (const id of ['dev.sec.alpha', 'dev.sec.beta']) {
      runtime.permissions.setGrant(id, 'storage', 'granted');
      runtime.permissions.setGrant(id, 'fs:read', 'granted');
      runtime.permissions.setGrant(id, 'fs:write', 'granted');
    }

    const instA = await runtime.launchApp('dev.sec.alpha');
    const instB = await runtime.launchApp('dev.sec.beta');

    // KV isolation
    await instA.bridge.dispatchRpc('storage.set', { key: 'apiToken', value: 'alpha-only' });
    await expect(instB.bridge.dispatchRpc('storage.get', { key: 'apiToken' })).resolves.toBeNull();

    // VFS cross-partition isolation
    await instA.bridge.dispatchRpc('fs.writeFile', {
      path: '/apps/dev.sec.alpha/data/vault.txt',
      data: 'confidential',
    });

    await expect(
      instA.bridge.dispatchRpc('fs.readText', { path: '/apps/dev.sec.alpha/data/vault.txt' }),
    ).resolves.toBe('confidential');

    await expect(
      instB.bridge.dispatchRpc('fs.readText', { path: '/apps/dev.sec.alpha/data/vault.txt' }),
    ).rejects.toThrow(/lacks read access/i);

    await expect(
      instB.bridge.dispatchRpc('fs.writeFile', {
        path: '/apps/dev.sec.alpha/data/overwrite.txt',
        data: 'tamper',
      }),
    ).rejects.toThrow(/lacks write access/i);
  });
});
