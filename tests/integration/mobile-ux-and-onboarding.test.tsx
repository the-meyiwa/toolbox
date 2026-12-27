import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createKernel, type ToolboxKernel } from '@kernel/kernel';
import { createRuntime, type AppRuntime } from '@runtime/index';
import { PreloadScheduler } from '@runtime/preload-scheduler';
import {
  buildMobileSuggestionPills,
  checkExternalAiAttachmentLimits,
  routeMobileTask,
  validateLocalAttachment,
} from '@runtime/task-router';
import {
  MAX_IMAGE_ATTACHMENT_BYTES,
  MAX_TEXT_ATTACHMENT_BYTES,
} from '@runtime/assistant/conversation-store';
import { ToolboxApp } from '@shell/ToolboxApp';

function mockViewport(width: number, height = 844) {
  Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: width });
  Object.defineProperty(window, 'innerHeight', { writable: true, configurable: true, value: height });
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query.includes('max-width: 768px') ? width <= 768 : false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

describe('Mobile UX Overhaul (Stages 1–6) & Desktop Boundary Preservation', () => {
  let kernel: ToolboxKernel;
  let runtime: AppRuntime;

  beforeEach(async () => {
    localStorage.clear();
    mockViewport(390, 844);
    kernel = createKernel({ inMemoryVfs: true, viewport: { width: 390, height: 844 } });
    await kernel.boot();
    runtime = createRuntime(kernel);
    await runtime.boot();
  });

  afterEach(() => {
    kernel.dispose();
    cleanup();
    mockViewport(1280, 800);
  });

  it('Stage 1 & 2: Renders dedicated widget-free MobileShell with 4-tab nav, search-first Home, attach button, and <= 4 secondary pills', async () => {
    kernel.settings.completeSetupWithDefaults();
    render(<ToolboxApp kernel={kernel} runtime={runtime} />);

    expect(await screen.findByTestId('mobile-shell')).toBeTruthy();

    // Exact 4-destination bottom navigation: Home, Explore, My Tools, You
    const nav = screen.getByRole('navigation', { name: 'Mobile navigation' });
    const navLabels = Array.from(nav.querySelectorAll('button')).map((b) => b.textContent?.trim());
    expect(navLabels).toEqual(['Home', 'Explore', 'My Tools', 'You']);

    // Zero widgets on mobile Home
    expect(screen.queryByLabelText('Home Widgets')).toBeNull();

    // Prominent search bar with approachable placeholder & visible Attach files icon
    expect(screen.getByPlaceholderText('What would you like to do?')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Attach files' })).toBeTruthy();

    // Up to 4 subtle suggestion pills beneath the search bar (never > 4, never duplicate labels)
    const pillRow = screen.getByLabelText('Suggested actions');
    const pills = Array.from(pillRow.querySelectorAll('button'));
    expect(pills.length).toBeGreaterThanOrEqual(1);
    expect(pills.length).toBeLessThanOrEqual(4);
    const pillLabels = pills.map((b) => b.textContent?.trim().toLowerCase());
    expect(new Set(pillLabels).size).toBe(pillLabels.length);
  });

  it('Stage 3: Explore uses outcome-oriented collections (hiding desktop-only tools), My Tools launches full-screen, and You exposes Files/Settings/Preloading toggle', async () => {
    kernel.settings.completeSetupWithDefaults();
    render(<ToolboxApp kernel={kernel} runtime={runtime} />);

    const nav = await screen.findByRole('navigation', { name: 'Mobile navigation' });
    fireEvent.click(screen.getByRole('button', { name: 'Explore' }));

    expect(await screen.findByRole('heading', { name: 'Explore' })).toBeTruthy();
    // Outcome-oriented tabs rather than top-level "Developer Plugins" jargon
    expect(screen.getByRole('tab', { name: 'Write & Notes' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Files & PDF' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Developer Plugins Store' })).toBeNull();
    // Optional engines tucked quietly deeper in Explore
    expect(screen.getByRole('button', { name: /Optional engines/i })).toBeTruthy();

    // Desktop-only authoring tools (e.g. Ledger, Video Editor) are excluded on phone
    const exploreSearch = screen.getByLabelText('Search tools in Explore');
    fireEvent.change(exploreSearch, { target: { value: 'Ledger' } });
    expect(screen.queryByText('Ledger')).toBeNull();

    // Search and install a mobile-compatible tool (JSON Tools)
    fireEvent.change(exploreSearch, { target: { value: 'JSON Tools' } });
    expect(await screen.findByText('JSON Tools')).toBeTruthy();
    const getButtons = screen.getAllByRole('button', { name: 'Get' });
    fireEvent.click(getButtons[0]!);
    await waitFor(() => {
      expect(runtime.registry.get('dev.madselkie.json-tools')).toBeDefined();
    });

    // Switch to My Tools, verify installed tool appears (and About Toolbox stays in You), launch full-screen hiding bottom nav
    fireEvent.click(nav.querySelectorAll('button')[2]!);
    expect(await screen.findByRole('heading', { name: 'My Tools' })).toBeTruthy();
    expect(screen.getByText('JSON Tools')).toBeTruthy();
    expect(screen.queryByText('About Toolbox')).toBeNull();
    fireEvent.click(screen.getByText('Calculator'));
    expect(await screen.findByTestId('mobile-tool-host')).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Mobile navigation' })).toBeNull();

    // Back returns cleanly to My Tools and restores bottom nav
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('navigation', { name: 'Mobile navigation' })).toBeTruthy();

    // You destination exposes Files, Settings, Predictive preloading switch, and Personalise tools
    fireEvent.click(screen.getByRole('button', { name: 'You' }));
    expect(await screen.findByRole('heading', { name: 'You' })).toBeTruthy();
    expect(screen.getByText('Files')).toBeTruthy();
    expect(screen.getByText('Settings')).toBeTruthy();
    const preloadSwitch = screen.getByRole('switch', { name: 'Predictive preloading' });
    expect(preloadSwitch.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(preloadSwitch);
    expect(kernel.settings.store.getState().predictivePreloading).toBe(false);
  });

  it('Stage 4: Contextual pills never pad (ZIP -> 1 pill), local-first routing stays on-device, and external AI tasks require explicit user consent with real runtime limits', async () => {
    // 1. Pure router & non-padded contextual pills check
    const zipPill = buildMobileSuggestionPills({
      attachments: [
        {
          id: 'a1',
          name: 'bundle.zip',
          size: 4096,
          mimeType: 'application/zip',
          kind: 'archive',
          status: 'ready',
        },
      ],
      installedApps: runtime.registry.store.getState(),
      mobile: true,
    });
    expect(zipPill).toHaveLength(1);
    expect(zipPill[0]?.label).toBe('Extract');

    // Local-first image compression route
    const imgRoute = routeMobileTask({
      query: 'Compress this image',
      attachments: [
        {
          id: 'i1',
          name: 'photo.png',
          size: 500_000,
          mimeType: 'image/png',
          kind: 'image',
          vfsPath: '/tmp/mobile-attach/photo.png',
          status: 'ready',
        },
      ],
      installedApps: runtime.registry.store.getState(),
      mobile: true,
    });
    expect(imgRoute.mode).toBe('local-tool');
    if (imgRoute.mode === 'local-tool') {
      expect(imgRoute.appId).toBe('dev.madselkie.image-compressor');
    }

    // Real runtime limits check (VFS quota + Assistant MAX_TEXT_ATTACHMENT_BYTES / MAX_IMAGE_ATTACHMENT_BYTES)
    expect(validateLocalAttachment({ name: 'huge.bin', size: 200 * 1024 * 1024 }, 50 * 1024 * 1024).ok).toBe(false);
    const overText = checkExternalAiAttachmentLimits([
      { name: 'book.txt', size: MAX_TEXT_ATTACHMENT_BYTES + 1, kind: 'document' },
      { name: 'raw.png', size: MAX_IMAGE_ATTACHMENT_BYTES + 1, kind: 'image' },
    ]);
    expect(overText).toHaveLength(2);

    // 2. Live UI: attach text document + ask to summarise -> MUST show ExternalConsentSheet first
    kernel.settings.completeSetupWithDefaults();
    render(<ToolboxApp kernel={kernel} runtime={runtime} />);
    await screen.findByTestId('mobile-shell');

    const uploadInput = screen.getByLabelText('Upload files') as HTMLInputElement;
    const docFile = new File(['Quarterly revenue increased 18%.'], 'report.txt', {
      type: 'text/plain',
    });
    Object.defineProperty(docFile, 'arrayBuffer', {
      value: async () => new TextEncoder().encode('Quarterly revenue increased 18%.').buffer,
    });
    fireEvent.change(uploadInput, { target: { files: [docFile] } });

    expect(await screen.findByText('report.txt')).toBeTruthy();

    // Tap contextual "Summarise" pill -> opens mandatory external consent sheet (no silent upload!)
    fireEvent.click(await screen.findByRole('button', { name: 'Summarise' }));
    expect(await screen.findByRole('dialog', { name: 'External file processing consent' })).toBeTruthy();
    expect(screen.getByText('Send file to Assistant?')).toBeTruthy();

    // Clicking "Keep local & cancel" closes sheet without launching Assistant
    fireEvent.click(screen.getByRole('button', { name: 'Keep local & cancel' }));
    expect(screen.queryByRole('dialog', { name: 'External file processing consent' })).toBeNull();
    expect(screen.queryByTestId('mobile-tool-host')).toBeNull();
  });

  it('Stage 5: PreloadScheduler never blindly preloads 1-open tools or heavy modules, respects saveData/low-memory/opt-out, and cancels pending work', () => {
    vi.useFakeTimers();
    const preloaded: string[] = [];
    const scheduler = new PreloadScheduler({
      preloadLegacy: (id) => {
        preloaded.push(`legacy:${id}`);
      },
      preloadNative: (id) => {
        preloaded.push(`native:${id}`);
      },
      getEnv: () => ({ saveData: false, effectiveType: '4g', deviceMemoryGb: 8, hidden: false }),
    });

    // Opened only once -> NOT blindly preloaded on idle
    scheduler.recordToolOpen('com.toolbox.calculator');
    expect(scheduler.scheduleIdleWarmup(['com.toolbox.calculator'], { userEnabled: true })).toEqual([]);

    // Opened twice, but heavy deferred module -> NEVER speculatively preloaded
    scheduler.recordToolOpen('com.toolbox.code');
    scheduler.recordToolOpen('com.toolbox.code');
    expect(scheduler.scheduleIdleWarmup(['com.toolbox.code'], { userEnabled: true })).toEqual([]);
    expect(scheduler.preloadOnIntent('com.toolbox.code', { userEnabled: true })).toBe(false);

    // Opened twice & lightweight -> eligible, but cancelled cleanly before idle fires
    scheduler.recordToolOpen('com.toolbox.calculator');
    const scheduled = scheduler.scheduleIdleWarmup(['com.toolbox.calculator'], { userEnabled: true });
    expect(scheduled).toEqual(['com.toolbox.calculator']);
    scheduler.cancelPending();
    vi.advanceTimersByTime(2000);
    expect(preloaded).toEqual([]);

    // Re-schedule and allow idle callback to complete
    scheduler.scheduleIdleWarmup(['com.toolbox.calculator'], { userEnabled: true });
    vi.advanceTimersByTime(2000);
    expect(preloaded).toEqual(['native:com.toolbox.calculator']);

    // Respects saveData & user opt-out
    const saveDataScheduler = new PreloadScheduler({
      preloadNative: (id) => {
        preloaded.push(id);
      },
      getEnv: () => ({ saveData: true, effectiveType: '4g', deviceMemoryGb: 8, hidden: false }),
    });
    saveDataScheduler.recordToolOpen('com.toolbox.text');
    saveDataScheduler.recordToolOpen('com.toolbox.text');
    expect(saveDataScheduler.scheduleIdleWarmup(['com.toolbox.text'], { userEnabled: true })).toEqual([]);
    expect(saveDataScheduler.preloadOnIntent('com.toolbox.text', { userEnabled: true })).toBe(false);
    expect(scheduler.preloadOnIntent('com.toolbox.text', { userEnabled: false })).toBe(false);

    vi.useRealTimers();
  });

  it('Stage 6: Mobile First-Run Experience lets users pick focus areas, customise tools, and installs them into AppRegistry before landing on MobileShell', async () => {
    render(<ToolboxApp kernel={kernel} runtime={runtime} />);

    // Step 0 -> Step 1 (Focus picker)
    fireEvent.click(await screen.findByRole('button', { name: /Quick Setup/i }));
    expect(await screen.findByText('What will you use Toolbox for?')).toBeTruthy();

    // Multi-select Software Development + Writing & Documents
    fireEvent.click(screen.getByRole('button', { name: /Software Development/i }));
    fireEvent.click(screen.getByRole('button', { name: /Writing & Documents/i }));
    expect(screen.getByText(/2 selected/i)).toBeTruthy();

    // Step 1 -> Step 2 (Review & Customise)
    fireEvent.click(screen.getAllByRole('button', { name: /^Continue$/i })[0]!);
    expect(await screen.findByText('Review your tools')).toBeTruthy();

    // Customise: clear all, then pick just JSON Tools
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    fireEvent.click(screen.getByLabelText('Select JSON Tools'));

    // Step 2 -> Step 3 (Mobile Appearance — no widgets!) -> Step 4 (Account) -> Install & launch
    fireEvent.click(screen.getByRole('button', { name: /Continue \(1\)/i }));
    expect(screen.queryByText('Home Widgets')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Continue$/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue as Guest' }));

    await waitFor(
      () => {
        expect(runtime.registry.get('dev.madselkie.json-tools')).toBeDefined();
        expect(kernel.settings.store.getState().setupCompleted).toBe(true);
      },
      { timeout: 4000 },
    );
    expect(kernel.settings.store.getState().onboardingProfiles).toEqual(['development', 'writing']);
    expect(await screen.findByTestId('mobile-shell')).toBeTruthy();
  });

  it('Desktop boundary: Desktop viewport (>= 769px) stays untouched and does NOT mount MobileShell', async () => {
    mockViewport(1280, 800);
    kernel.settings.completeSetupWithDefaults();
    kernel.settings.setEnvironmentMode('standard');
    render(<ToolboxApp kernel={kernel} runtime={runtime} />);

    expect(await screen.findByLabelText('Primary navigation')).toBeTruthy();
    expect(screen.getByLabelText('Home Widgets')).toBeTruthy();
    expect(screen.queryByTestId('mobile-shell')).toBeNull();
  });
});
