import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerSystemApps } from '@apps/register-system-apps';
import { createKernel, type ToolboxKernel } from '@kernel/kernel';
import { createRuntime, type AppRuntime } from '@runtime/index';
import { buildSandboxSrcdoc } from '@runtime/bridge/sandbox-bootstrap';
import { validateAppManifest } from '@runtime/manifest';
import { parseAppPackage, serializeAppPackage } from '@runtime/packaging';
import { DesktopShell } from '@shell/DesktopShell';

function createSseResponse(chunks: string[], status = 200): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status,
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
  });
}

function createJsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Toolbox Rebirth 150% Production Refinement Suite', () => {
  let kernel: ToolboxKernel;
  let runtime: AppRuntime;
  const originalFetch = globalThis.fetch;

  beforeEach(async () => {
    localStorage.clear();
    registerSystemApps();
    kernel = createKernel({ inMemoryVfs: true, viewport: { width: 1280, height: 800 } });
    await kernel.boot();
    runtime = createRuntime(kernel);
    await runtime.boot();
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('Assistant removes model/mode selector, renders glowing composer, clean Markdown, thinking, and inline SVG + Chart cards', async () => {
    let chatTurn = 0;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/api/assistant/v2/providers')) {
        return createJsonResponse(200, { available: true });
      }
      if (url.includes('/api/assistant/v2/warm')) {
        return new Response(null, { status: 204 });
      }
      if (url.includes('/api/assistant/v2/chat')) {
        chatTurn += 1;
        if (chatTurn === 1) {
          return createSseResponse([
            `data: ${JSON.stringify({
              choices: [
                {
                  delta: {
                    reasoning_content: 'Planning diagram and chart.',
                    tool_calls: [
                      {
                        index: 0,
                        id: 'call_draw_1',
                        type: 'function',
                        function: {
                          name: 'draw_illustration',
                          arguments: JSON.stringify({
                            title: 'Rebirth Architecture',
                            svg: '<svg viewBox="0 0 200 100"><rect x="10" y="10" width="180" height="80" rx="8"/><text x="100" y="55">Kernel</text></svg>',
                            caption: 'Clean SVG rendering',
                          }),
                        },
                      },
                      {
                        index: 1,
                        id: 'call_chart_1',
                        type: 'function',
                        function: {
                          name: 'render_chart',
                          arguments: JSON.stringify({
                            title: 'Frame Budget',
                            chartType: 'bar',
                            labels: ['60Hz', '120Hz'],
                            series: [{ name: 'Budget', values: [16.6, 8.3] }],
                            unit: 'ms',
                          }),
                        },
                      },
                    ],
                  },
                  finish_reason: 'tool_calls',
                },
              ],
            })}\n\n`,
            'data: [DONE]\n\n',
          ]);
        }

        return createSseResponse([
          `data: ${JSON.stringify({
            choices: [
              {
                delta: {
                  content: '### Summary\n\nHere is a **clean** response with arrow --> rendered cleanly.',
                },
                finish_reason: 'stop',
              },
            ],
          })}\n\n`,
          'data: [DONE]\n\n',
        ]);
      }
      return createJsonResponse(200, { available: false });
    }) as typeof fetch;

    const { container } = render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.assistant');

    const promptInput = await screen.findByLabelText('Assistant prompt input');

    // No model/mode selector exists
    expect(screen.queryByRole('group', { name: 'Response mode' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reasoning' })).toBeNull();

    // Glowing composer form is rendered
    expect(container.querySelector('.tb-ast-composer')).toBeTruthy();

    fireEvent.change(promptInput, { target: { value: 'Draw architecture and plot frame budget' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    // Inline SVG card & Chart card rendered directly inside reply
    expect(await screen.findByText('Rebirth Architecture')).toBeTruthy();
    expect(await screen.findByText('Frame Budget')).toBeTruthy();

    // Markdown rendered cleanly (strong tag + arrow converted, no raw ### or ** markers)
    const strong = await screen.findByText('clean');
    expect(strong.tagName).toBe('STRONG');
    expect(container.textContent).not.toContain('### Summary');
    expect(container.textContent).toContain('→');
  });

  it('hardens manifests against verified spoofing, bundles multi-file assets, and puts SDK bootstrap in <head>', async () => {
    const untrusted = validateAppManifest(
      {
        schemaVersion: 1,
        id: 'dev.evil.spoof',
        name: 'Untrusted Tool',
        shortName: 'Untrusted',
        version: '1.0.0',
        description: 'Attempts to spoof verified status.',
        class: 'community',
        category: 'utilities',
        developer: { id: 'madselkie', name: 'madselkie', verified: true },
        icon: { kind: 'svg', svg: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16"/></svg>' },
        runtime: { mode: 'sandbox-iframe', entry: 'index.html', minSdkVersion: '1.0.0' },
        window: { defaultWidth: 500, defaultHeight: 400, minWidth: 300, minHeight: 200, resizable: true, maximizable: true, singleton: false },
        permissions: ['storage'],
      },
      { allowSystem: false },
    );
    expect(untrusted.developer.verified).toBe(false);

    const rawPkg = await serializeAppPackage(untrusted, {
      html: '<!-- unclosed comment test',
      css: 'body { margin: 0; }',
      js: 'Toolbox.lifecycle.ready();',
      files: {
        'config.json': '{"ok":true}',
        'extra.css': '.banner { color: red; }',
      },
    });
    const parsed = await parseAppPackage(rawPkg);
    expect(parsed.source.files?.['config.json']).toBe('{"ok":true}');

    const srcdoc = buildSandboxSrcdoc(parsed.manifest, parsed.source, 'dark', 'nonce-1', 'inst-1');
    const headEnd = srcdoc.indexOf('</head>');
    const sdkDefine = srcdoc.indexOf("Object.defineProperty(window, 'Toolbox'");
    const userHtml = srcdoc.indexOf('<!-- unclosed comment test');
    expect(sdkDefine).toBeGreaterThan(0);
    expect(sdkDefine).toBeLessThan(headEnd);
    expect(headEnd).toBeLessThan(userHtml);
    expect(srcdoc).toContain('.banner { color: red; }');
    expect(srcdoc).toContain('"config.json"');
  });

  it('allows storage-only apps to access /apps/<appId>/data via Toolbox.fs while still blocking /home', async () => {
    const manifest = validateAppManifest(
      {
        schemaVersion: 1,
        id: 'dev.local.storageonly',
        name: 'Storage Only App',
        shortName: 'StorageApp',
        version: '1.0.0',
        description: 'Uses storage permission only.',
        class: 'private',
        category: 'utilities',
        developer: { id: 'local', name: 'Tester' },
        icon: { kind: 'svg', svg: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>' },
        runtime: { mode: 'sandbox-iframe', entry: 'index.html', minSdkVersion: '1.0.0' },
        window: { defaultWidth: 480, defaultHeight: 360, minWidth: 300, minHeight: 200, resizable: true, maximizable: true, singleton: false },
        permissions: ['storage'],
      },
      { allowSystem: false },
    );

    await runtime.installPackage(manifest, { html: '', css: '', js: '' });
    runtime.permissions.setGrant(manifest.id, 'storage', 'granted');
    const inst = await runtime.launchApp(manifest.id);

    await inst.bridge.dispatchRpc('fs.mkdir', {
      path: `/apps/${manifest.id}/data`,
      recursive: true,
    });
    await inst.bridge.dispatchRpc('fs.writeFile', {
      path: `/apps/${manifest.id}/data/state.json`,
      data: '{"saved":true}',
    });
    const text = await inst.bridge.dispatchRpc('fs.readText', {
      path: `/apps/${manifest.id}/data/state.json`,
    });
    expect(text).toBe('{"saved":true}');

    await expect(
      inst.bridge.dispatchRpc('fs.readdir', { path: '/home' }),
    ).rejects.toThrow(/fs:read|denied|declare/i);
  });

  it('Store tracks downloads, unpublishes community listings, and delivers scoped system access to built-in Store tools', async () => {
    const mp = runtime.marketplace;
    const sample = validateAppManifest(
      {
        schemaVersion: 1,
        id: 'dev.local.customtool',
        name: 'Custom Studio Tool',
        shortName: 'CustomTool',
        version: '1.0.0',
        description: 'Published from Developer Studio.',
        class: 'community',
        category: 'experiments',
        developer: { id: 'local', name: 'Local Dev' },
        icon: { kind: 'svg', svg: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16"/></svg>' },
        runtime: { mode: 'sandbox-iframe', entry: 'index.html', minSdkVersion: '1.0.0' },
        window: { defaultWidth: 500, defaultHeight: 400, minWidth: 300, minHeight: 200, resizable: true, maximizable: true, singleton: false },
        permissions: ['storage'],
      },
      { allowSystem: false },
    );

    mp.publishListing(sample, { html: '<h1>v1</h1>', css: '', js: '' }, {
      changelog: 'Initial release',
      pricing: { model: 'free' },
    });
    mp.recordDownload(sample.id);
    expect(mp.get(sample.id)?.downloads).toBe(1);

    // Unpublishing custom listing succeeds, while official built-in tools are protected
    expect(mp.unpublishListing(sample.id)).toBe(true);
    expect(mp.get(sample.id)).toBeUndefined();
    expect(() => mp.unpublishListing('dev.madselkie.unit-converter')).toThrow();

    // Built-in Store tool receives scoped launchApp/openFile on direct SDK
    const unitListing = mp.get('dev.madselkie.unit-converter')!;
    await runtime.installPackage(unitListing.manifest, unitListing.source);
    const unitInst = await runtime.launchApp(unitListing.appId);
    const directSdk = unitInst.bridge.createDirectSdk();
    expect(typeof directSdk.system?.launchApp).toBe('function');
    expect(typeof directSdk.system?.openFile).toBe('function');
    expect(directSdk.system?.vfsRoot).toBeUndefined();
  });
});
