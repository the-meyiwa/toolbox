import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { registerSystemApps } from '@apps/register-system-apps';
import DeveloperStudioApp from '@apps/developer-studio/DeveloperStudioApp';
import { createKernel, type ToolboxKernel } from '@kernel/kernel';
import { createRuntime, type AppRuntime } from '@runtime/index';
import { SANDBOX_CSP } from '@runtime/bridge/sandbox-bootstrap';
import type { ToolboxSDK } from '@sdk/types';
import {
  createWorkerDispatcher,
  type WorkerLike,
  type WorkerRequest,
  type WorkerResponse,
} from '../../packages/lang-language-service';

beforeAll(() => {
  if (typeof Range !== 'undefined' && !Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () =>
      ({
        length: 0,
        item: () => null,
        [Symbol.iterator]: function* () {},
      }) as unknown as DOMRectList;
  }
  if (typeof Range !== 'undefined' && !Range.prototype.getBoundingClientRect) {
    Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
  }
});

function createControllableWorkerFactory() {
  const handles: Array<{ crash: (msg?: string) => void }> = [];

  const factory = (): WorkerLike => {
    let disposed = false;
    let worker: WorkerLike;
    const { handleMessage } = createWorkerDispatcher();
    const post = (res: WorkerResponse) => {
      if (disposed) return;
      queueMicrotask(() => {
        if (!disposed) worker.onmessage?.({ data: res });
      });
    };

    worker = {
      onmessage: null,
      onerror: null,
      postMessage(msg: WorkerRequest) {
        if (disposed) return;
        queueMicrotask(() => {
          if (!disposed) void handleMessage(msg, post);
        });
      },
      terminate() {
        disposed = true;
      },
    };

    handles.push({
      crash(msg = 'Simulated Loom worker crash') {
        disposed = true;
        worker.onerror?.({ message: msg });
      },
    });

    return worker;
  };

  return {
    factory,
    crashLatest(msg?: string) {
      handles[handles.length - 1]?.crash(msg);
    },
  };
}

describe('Developer Studio — Native Loom Integration', () => {
  let kernel: ToolboxKernel;
  let runtime: AppRuntime;
  let studioSdk: ToolboxSDK;

  beforeEach(async () => {
    localStorage.clear();
    registerSystemApps();
    kernel = createKernel({ inMemoryVfs: true, viewport: { width: 1280, height: 800 } });
    await kernel.boot();
    kernel.entitlements.setAuthenticatedUser('dev-user-1', {
      email: 'dev@example.com',
      role: 'developer',
    });
    runtime = createRuntime(kernel);
    await runtime.boot();
    const instance = await runtime.launchApp('com.toolbox.studio');
    studioSdk = instance.bridge.createDirectSdk();
  });

  afterEach(() => {
    cleanup();
    kernel.dispose();
  });

  it('preserves Classic Web mode by default and switches cleanly into native Loom workspace', async () => {
    const { factory } = createControllableWorkerFactory();
    render(<DeveloperStudioApp sdk={studioSdk} loomWorkerFactory={factory} />);

    // Classic Web tabs exist by default
    expect(screen.getByRole('tab', { name: 'HTML' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'JavaScript' })).toBeTruthy();

    // Switch to Loom mode
    fireEvent.click(screen.getByRole('button', { name: 'Loom' }));

    await waitFor(() => {
      expect(screen.getByLabelText('Loom project explorer')).toBeTruthy();
      expect(screen.getByText('project.loom')).toBeTruthy();
      expect(screen.getAllByText('src/main.loom').length).toBeGreaterThan(0);
      expect(screen.getByText('tests/model.test.loom')).toBeTruthy();
    });

    // Switch back to Web mode — existing Classic Web workspace remains intact
    fireEvent.click(screen.getByRole('button', { name: 'Web' }));
    expect(screen.getByRole('tab', { name: 'HTML' })).toBeTruthy();
  });

  it('runs Check, Test, Permission Inspector, Build, and launches sandboxed SandboxFrame preview + local install', async () => {
    const { factory } = createControllableWorkerFactory();
    const { container } = render(
      <DeveloperStudioApp sdk={studioSdk} loomWorkerFactory={factory} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Loom' }));

    // Wait for worker initialization and status bar
    await waitFor(() => {
      expect(screen.getByLabelText('Loom status bar').textContent).toContain('Worker: Ready');
    });

    // 1. Run Check -> zero errors
    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    await waitFor(() => {
      expect(screen.getByText(/No diagnostics\./)).toBeTruthy();
    });

    // 2. Inspect Permissions tab -> shows `storage` permission and exact `src/main.loom` call site
    fireEvent.click(screen.getByRole('tab', { name: /^Permissions/ }));
    await waitFor(() => {
      expect(screen.getByText('storage')).toBeTruthy();
      expect(screen.getByText(/src\/main\.loom:/)).toBeTruthy();
    });

    // 3. Run Tests -> executes tests/model.test.loom and passes test_next_count
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));
    await waitFor(() => {
      expect(screen.getByText('test_next_count')).toBeTruthy();
      expect(screen.getByText('PASS')).toBeTruthy();
    });

    // 4. Click Run -> compiles Loom app and mounts real SandboxFrame preserving SANDBOX_CSP
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    await waitFor(() => {
      const iframe = container.querySelector('iframe[sandbox]') as HTMLIFrameElement | null;
      expect(iframe).not.toBeNull();
      expect(iframe?.getAttribute('sandbox')).toBe('allow-scripts');
      expect(iframe?.getAttribute('srcdoc')).toContain(SANDBOX_CSP);
    });

    // 5. Compiled Loom bundle can be installed locally into Toolbox AppRegistry
    const installBtn = await screen.findByRole('button', { name: /Install Locally/i });
    fireEvent.click(installBtn);

    await waitFor(() => {
      const installed = runtime.registry.get('dev.local.starterapp');
      expect(installed).toBeDefined();
      expect(installed?.manifest.permissions).toContain('storage');
    });
  });

  it('creates, saves, and opens Loom projects in /home/Projects via VFS and handles worker crash recovery', async () => {
    const controller = createControllableWorkerFactory();
    render(<DeveloperStudioApp sdk={studioSdk} loomWorkerFactory={controller.factory} />);

    fireEvent.click(screen.getByRole('button', { name: 'Loom' }));
    await waitFor(() => {
      expect(screen.getByLabelText('Loom status bar').textContent).toContain('Worker: Ready');
    });

    // Create a new Loom file via Explorer modal
    fireEvent.click(screen.getByRole('button', { name: 'New Loom File' }));
    const pathInput = screen.getByLabelText(/Relative file path/i);
    fireEvent.change(pathInput, { target: { value: 'src/helpers.loom' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => {
      expect(screen.getAllByText(/src\/helpers\.loom/).length).toBeGreaterThan(0);
    });

    // Save project to /home/Projects/starter-app
    fireEvent.click(screen.getByRole('button', { name: /Save/i }));
    await waitFor(async () => {
      expect(await kernel.vfs.exists('/home/Projects/starter-app/project.loom')).toBe(true);
      expect(await kernel.vfs.exists('/home/Projects/starter-app/src/helpers.loom')).toBe(true);
    });

    // Simulate worker crash -> crash banner appears with Restart Worker recovery button
    controller.crashLatest('Out of memory in worker');
    await waitFor(() => {
      expect(screen.getByText(/Loom language worker stopped/i)).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Restart Worker' })).toBeTruthy();
    });

    // Restart worker -> recovers cleanly to Ready state
    fireEvent.click(screen.getByRole('button', { name: 'Restart Worker' }));
    await waitFor(() => {
      expect(screen.getByLabelText('Loom status bar').textContent).toContain('Worker: Ready');
      expect(screen.queryByText(/Loom language worker stopped/i)).toBeNull();
    });
  });

  it('auto-detects saved Loom projects on Open and runs Command Palette + portable scripts', async () => {
    // Seed a saved portable script Loom project in /home/Projects/my-script
    await kernel.vfs.mkdir('/home/Projects/my-script/src', { recursive: true });
    await kernel.vfs.writeFile(
      '/home/Projects/my-script/project.loom',
      `project {\n  id: "dev.local.myscript",\n  name: "My Script",\n  version: "0.1.0",\n  description: "Portable CLI test",\n  target: "script",\n  entry: "src/main.loom",\n}\n`,
    );
    await kernel.vfs.writeFile(
      '/home/Projects/my-script/src/main.loom',
      `pub fn main() -> Result<Void, Error> {\n  print("Loom script stdout works!")\n  return Ok()\n}\n`,
    );

    const { factory } = createControllableWorkerFactory();
    render(<DeveloperStudioApp sdk={studioSdk} loomWorkerFactory={factory} />);

    // Open saved Loom project from Classic Web toolbar -> auto-switches to Loom mode!
    fireEvent.click(screen.getByRole('button', { name: 'Open Project' }));
    const projectBtn = await screen.findByRole('button', { name: 'my-script' });
    fireEvent.click(projectBtn);

    await waitFor(() => {
      expect(screen.getByLabelText('Loom project explorer')).toBeTruthy();
      expect(screen.getByLabelText('Loom status bar').textContent).toContain('My Script (script)');
    });

    // Run portable script -> stdout appears in Output panel
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    await waitFor(() => {
      expect(screen.getByText('Loom script stdout works!')).toBeTruthy();
    });

    // Open Command Palette and trigger Loom: Show Workspace Symbols
    fireEvent.click(screen.getByRole('button', { name: /Commands/i }));
    const searchInput = await screen.findByLabelText('Search Loom commands');
    fireEvent.change(searchInput, { target: { value: 'Symbols' } });
    fireEvent.click(screen.getByRole('button', { name: /Loom: Show Workspace Symbols/i }));

    await waitFor(() => {
      expect(screen.getByLabelText('Filter workspace symbols')).toBeTruthy();
    });
  });
});
