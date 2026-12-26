import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerSystemApps } from '@apps/register-system-apps';
import { createKernel, type ToolboxKernel } from '@kernel/kernel';
import { createRuntime, type AppRuntime } from '@runtime/index';
import { DesktopShell } from '@shell/DesktopShell';
import {
  executeAssistantTool,
  isToolConfirmationRequired,
} from '@runtime/assistant/assistant-tools';
import {
  buildManagedContext,
  classifyAssistantTask,
} from '@runtime/assistant/context-manager';
import {
  activeProjectRegistry,
  selectDevelopmentBackend,
} from '@runtime/assistant/development-orchestrator';
import {
  VfsLoomDevelopmentEnvironment,
  normalizeProjectRelativePath,
  resolveProjectLocation,
} from '@runtime/assistant/loom-dev-env';
import { speakAssistantText, stopAssistantSpeech } from '@runtime/assistant/voice-client';
import type { AssistantApiMessage } from '@runtime/assistant/assistant-client';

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

function toolCallChunk(id: string, name: string, argsObj: Record<string, unknown>, idx = 0): string {
  return `data: ${JSON.stringify({
    choices: [
      {
        delta: {
          tool_calls: [
            {
              index: idx,
              id,
              type: 'function',
              function: {
                name,
                arguments: JSON.stringify(argsObj),
              },
            },
          ],
        },
        finish_reason: null,
      },
    ],
  })}\n\n`;
}

describe('Toolbox Assistant Evolution — Loom Development, Legacy Compatibility & Reliability', () => {
  let kernel: ToolboxKernel;
  let runtime: AppRuntime;
  const originalFetch = globalThis.fetch;

  beforeEach(async () => {
    localStorage.clear();
    activeProjectRegistry.clearAll();
    registerSystemApps();
    kernel = createKernel({ inMemoryVfs: true, viewport: { width: 1280, height: 800 } });
    await kernel.boot();
    runtime = createRuntime(kernel);
    await runtime.boot();
    // Grant developer access for Developer Studio handoff tests
    kernel.entitlements.setAuthenticatedUser('dev-user-1', {
      email: 'dev@example.com',
      role: 'developer',
    });
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
    stopAssistantSpeech();
    vi.restoreAllMocks();
  });

  it('executes full Loom app lifecycle: create -> intentional error -> structured diagnostics -> repair -> build -> live preview -> test -> Developer Studio handoff', async () => {
    const chatBodies: Array<{ messages: Array<Record<string, unknown>>; tools?: Array<{ function: { name: string } }> }> = [];
    let turn = 0;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/api/assistant/v2/providers')) {
        return createJsonResponse(200, { available: true, policyReady: true });
      }
      if (url.includes('/api/assistant/v2/warm')) {
        return new Response(null, { status: 204 });
      }
      if (url.includes('/api/assistant/v2/chat')) {
        const parsed = JSON.parse(String(init?.body || '{}')) as {
          messages: Array<Record<string, unknown>>;
          tools?: Array<{ function: { name: string } }>;
        };
        chatBodies.push(parsed);
        turn += 1;

        if (turn === 1) {
          // 1. Create a new Loom Toolbox project
          return createSseResponse([
            'event: provider\ndata: {"provider":"gemini","label":"Gemini","model":"gemini-pro","firstTokenMs":31}\n\n',
            toolCallChunk('tc_create', 'loom_create_project', {
              name: 'Focus Counter',
              slug: 'focus-counter',
              target: 'toolbox',
              description: 'Simple focus counter built in Loom',
            }),
            `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] })}\n\n`,
            'data: [DONE]\n\n',
          ]);
        }

        if (turn === 2) {
          // 2. Write intentionally broken Loom code (type mismatch: Int -> Text)
          return createSseResponse([
            toolCallChunk('tc_write_bug', 'loom_write_file', {
              filePath: 'src/model.loom',
              content: `pub record AppState {\n  count: Int,\n}\n\npub fn increment(state: AppState) -> Int {\n  return "not-an-int"\n}\n`,
            }),
            `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] })}\n\n`,
            'data: [DONE]\n\n',
          ]);
        }

        if (turn === 3) {
          // 3. Check project -> should produce structured Loom compiler diagnostic
          return createSseResponse([
            toolCallChunk('tc_check_fail', 'loom_check_project', {}),
            `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] })}\n\n`,
            'data: [DONE]\n\n',
          ]);
        }

        if (turn === 4) {
          // 4. Repair the error in src/model.loom
          return createSseResponse([
            toolCallChunk('tc_write_fix', 'loom_write_file', {
              filePath: 'src/model.loom',
              content: `pub record AppState {\n  count: Int,\n}\n\npub fn increment(state: AppState) -> AppState {\n  return AppState { count: state.count + 1 }\n}\n`,
            }),
            `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] })}\n\n`,
            'data: [DONE]\n\n',
          ]);
        }

        if (turn === 5) {
          // 5. Re-check, build, and run tests
          return createSseResponse([
            toolCallChunk('tc_check_ok', 'loom_check_project', {}, 0),
            toolCallChunk('tc_build', 'loom_build_project', {}, 1),
            toolCallChunk('tc_test', 'loom_run_tests', {}, 2),
            `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] })}\n\n`,
            'data: [DONE]\n\n',
          ]);
        }

        return createSseResponse([
          `data: ${JSON.stringify({
            choices: [
              {
                delta: {
                  content:
                    'Built and verified **Focus Counter** in Loom at `/home/Projects/focus-counter`. All diagnostics are clean and tests passed.',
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

    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.assistant');

    const promptInput = await screen.findByLabelText('Assistant prompt input');
    fireEvent.change(promptInput, { target: { value: 'Build a Focus Counter Toolbox app' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    // Final verified message appears (generous timeout for cold dynamic Loom LS import on CI)
    expect(await screen.findByText(/Built and verified/, {}, { timeout: 8000 })).toBeTruthy();

    // Verify Turn 1 advertised Loom tools
    const offeredNames = (chatBodies[0]?.tools ?? []).map((t) => t.function.name);
    expect(offeredNames).toContain('loom_create_project');
    expect(offeredNames).toContain('loom_check_project');
    expect(offeredNames).toContain('loom_build_project');
    expect(offeredNames).toContain('loom_run_tests');

    // Verify Turn 4 received structured diagnostics from failed check (code, file, startLine)
    const diagFeedbackMsg = chatBodies[3]?.messages.find(
      (m) => m.role === 'tool' && m.name === 'loom_check_project',
    );
    const diagJson = JSON.parse(String(diagFeedbackMsg?.content || '{}')) as {
      ok: boolean;
      data?: { errorCount: number; diagnostics: Array<{ code: string; file: string; startLine: number }> };
    };
    expect(diagJson.ok).toBe(false);
    expect(diagJson.data?.errorCount).toBeGreaterThan(0);
    expect(diagJson.data?.diagnostics[0]?.file).toBe('src/model.loom');
    expect(diagJson.data?.diagnostics[0]?.code).toBeTruthy();

    // Verify Turn 6 received clean build + passing tests + active project context in system prompt
    const sysPromptTurn6 = String(chatBodies[5]?.messages[0]?.content || '');
    expect(sysPromptTurn6).toContain('/home/Projects/focus-counter');
    expect(sysPromptTurn6).toContain('build=ok');
    expect(sysPromptTurn6).toContain('1/1 passed');

    const testFeedbackMsg = chatBodies[5]?.messages.find(
      (m) => m.role === 'tool' && m.name === 'loom_run_tests',
    );
    expect(String(testFeedbackMsg?.content)).toContain('"passed":1');

    // Verify real Loom SandboxFrame preview card rendered with Install, .tbapp & Open in Studio controls
    expect(document.querySelector('.tb-ast-loom-preview[data-loom-project="focus-counter"]')).toBeTruthy();
    expect(screen.getAllByText('Focus Counter').length).toBeGreaterThanOrEqual(1);
    const openStudioButtons = screen.getAllByRole('button', { name: /Open in Studio/i });
    expect(openStudioButtons.length).toBeGreaterThan(0);

    // Click Rebuild after modifying source, then Install locally into AppRegistry, then Open in Studio
    await kernel.vfs.writeFile(
      '/home/Projects/focus-counter/src/model.loom',
      `pub record AppState {\n  count: Int,\n}\n\npub fn increment(state: AppState) -> AppState {\n  return AppState { count: state.count + 2 }\n}\n`,
    );
    fireEvent.click(screen.getByRole('button', { name: /Rebuild/i }));
    expect(await screen.findByText(/Rebuilt in/i, {}, { timeout: 6000 })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Install$/i }));
    expect(await screen.findByText(/Installed Focus Counter/i, {}, { timeout: 6000 })).toBeTruthy();
    expect(runtime.registry.get('dev.local.focuscounter')).toBeTruthy();

    // Click Open in Studio and verify Developer Studio launches with the exact project preserved
    fireEvent.click(openStudioButtons[0]!);
    await waitFor(
      () => {
        const procs = kernel.processes.list();
        expect(procs.some((p) => p.appId === 'com.toolbox.studio')).toBe(true);
      },
      { timeout: 6000 },
    );
    const savedModel = await kernel.vfs.readText('/home/Projects/focus-counter/src/model.loom');
    expect(savedModel).toContain('state.count + 2');
  });

  it('supports portable Loom scripts, enforces workspace path isolation, and enforces bounded repair budgets', async () => {
    const inst = await runtime.launchApp('com.toolbox.assistant');
    const sdk = inst.bridge.createDirectSdk();
    const env = new VfsLoomDevelopmentEnvironment(sdk, { maxRepairAttempts: 2 });

    // Create portable script target
    const created = await env.createProject({
      name: 'Text Helper',
      slug: 'text-helper',
      target: 'script',
    });
    expect(created.target).toBe('script');
    expect(created.projectPath).toBe('/home/Projects/text-helper');

    // Run portable script directly via real Loom runtime
    const runRes = await env.runProject(created.projectPath);
    expect(runRes.ok).toBe(true);
    expect(runRes.stdout).toEqual(['Hello, Loom!']);

    // Run tests
    const testRes = await env.runTests(created.projectPath);
    expect(testRes.ok).toBe(true);
    expect(testRes.passed).toBe(1);

    // Workspace & path safety checks
    expect(() => normalizeProjectRelativePath('../outside.loom')).toThrow(/Unsafe file path/);
    expect(() => resolveProjectLocation('/etc/passwd')).toThrow(/must live under \/home\/Projects/);

    // Bounded repair budget tracking
    await env.writeFile(created.projectPath, 'src/main.loom', 'pub fn main() -> Int { return "oops" }\n');
    const c1 = await env.checkProject(created.projectPath);
    expect(c1.ok).toBe(false);
    expect(c1.repairAttempt).toBe(1);
    expect(c1.repairBudgetExceeded).toBe(false);

    const c2 = await env.checkProject(created.projectPath);
    expect(c2.repairAttempt).toBe(2);
    expect(c2.repairBudgetExceeded).toBe(false);

    const c3 = await env.checkProject(created.projectPath);
    expect(c3.repairAttempt).toBe(3);
    expect(c3.repairBudgetExceeded).toBe(true);
  });

  it('preserves legacy Classic Web projects without silent rewriting and selects Loom by default for new apps', async () => {
    const inst = await runtime.launchApp('com.toolbox.assistant');
    const env = new VfsLoomDevelopmentEnvironment(inst.bridge.createDirectSdk());

    // Create a legacy Classic Web project in /home/Projects/legacy-clock
    await kernel.vfs.mkdir('/home/Projects/legacy-clock', { recursive: true });
    await kernel.vfs.writeFile(
      '/home/Projects/legacy-clock/manifest.json',
      JSON.stringify({ id: 'dev.local.legacyclock', name: 'Legacy Clock', version: '1.0.0' }),
    );
    await kernel.vfs.writeFile('/home/Projects/legacy-clock/index.html', '<h1>Clock</h1>');
    await kernel.vfs.writeFile('/home/Projects/legacy-clock/app.js', 'console.log("ok")');

    const inspected = await env.inspectProject('legacy-clock');
    expect(inspected.backend).toBe('legacy-web');
    expect(inspected.legacyManifest?.name).toBe('Legacy Clock');

    // Backend selection preserves legacy-web for existing projects
    const legacyDecision = selectDevelopmentBackend({ existingBackend: inspected.backend });
    expect(legacyDecision.backend).toBe('legacy-web');
    expect(legacyDecision.preserveExistingFormat).toBe(true);

    // New Toolbox app prefers Loom toolbox target
    const newAppDecision = selectDevelopmentBackend({ prompt: 'Build a budget tracker app with a dashboard' });
    expect(newAppDecision.backend).toBe('loom');
    expect(newAppDecision.recommendedTarget).toBe('toolbox');

    // New CLI script prefers Loom script target
    const newCliDecision = selectDevelopmentBackend({ prompt: 'Write a portable CLI CSV converter script' });
    expect(newCliDecision.backend).toBe('loom');
    expect(newCliDecision.recommendedTarget).toBe('script');

    // Explicit quick HTML widget allows legacy-inline
    const inlineDecision = selectDevelopmentBackend({ prompt: 'Give me a quick HTML widget preview' });
    expect(inlineDecision.backend).toBe('legacy-inline');

    // Legacy files remain untouched
    expect(await kernel.vfs.exists('/home/Projects/legacy-clock/project.loom')).toBe(false);
    expect(await kernel.vfs.exists('/home/Projects/legacy-clock/manifest.json')).toBe(true);
  });

  it('manages context budgets cleanly, deduplicates identical tool calls in a round, and prevents duplicate audio playback', async () => {
    // 1. Context manager compacts old large tool outputs while keeping tool_call/tool pairs valid
    const bigToolBlob = JSON.stringify({
      ok: true,
      data: { path: '/home/Documents/huge.txt', content: 'A'.repeat(10_000) },
    });
    const history: AssistantApiMessage[] = [
      { role: 'user', content: 'Read huge.txt' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [{ id: 'c1', type: 'function', function: { name: 'read_file', arguments: '{}' } }],
      },
      { role: 'tool', tool_call_id: 'c1', name: 'read_file', content: bigToolBlob },
      { role: 'assistant', content: 'Read it.' },
      { role: 'user', content: 'Turn 2' },
      { role: 'assistant', content: 'Reply 2' },
      { role: 'user', content: 'Turn 3' },
      { role: 'assistant', content: 'Reply 3' },
      { role: 'user', content: 'Turn 4' },
      { role: 'assistant', content: 'Reply 4' },
      { role: 'user', content: 'Add dark mode to the app' },
    ];

    const proj = activeProjectRegistry.patch('t-ctx', '/home/Projects/demo-app', 'demo-app', {
      backend: 'loom',
      target: 'toolbox',
      files: ['project.loom', 'src/main.loom'],
      lastCheckOk: true,
    });
    const builtCtx = buildManagedContext({
      systemPrompt: 'Base system prompt',
      history,
      activeProject: proj,
      recentFullTurnCount: 2,
    });

    expect(builtCtx.taskClass).toBe('development');
    expect(builtCtx.compactedToolOutputs).toBe(1);
    expect(String(builtCtx.messages[0]?.content)).toContain('/home/Projects/demo-app');
    const compactedTool = builtCtx.messages.find((m) => m.role === 'tool' && m.tool_call_id === 'c1');
    expect(String(compactedTool?.content)).toContain('"compacted":true');
    expect(classifyAssistantTask('What is the latest news on Rust?', false)).toBe('research');
    activeProjectRegistry.clear('t-ctx');

    // 2. Duplicate tool call guard within the same Assistant round
    let chatTurn = 0;
    const listSpy = vi.spyOn(kernel.vfs, 'readdir');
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
            toolCallChunk('dup_1', 'loom_list_projects', {}, 0),
            toolCallChunk('dup_2', 'loom_list_projects', {}, 1),
            `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] })}\n\n`,
            'data: [DONE]\n\n',
          ]);
        }
        return createSseResponse([
          `data: ${JSON.stringify({ choices: [{ delta: { content: 'Listed projects once.' }, finish_reason: 'stop' }] })}\n\n`,
          'data: [DONE]\n\n',
        ]);
      }
      return createJsonResponse(503, { error: 'tts unavailable' });
    }) as typeof fetch;

    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.assistant');
    const promptInput = await screen.findByLabelText('Assistant prompt input');
    listSpy.mockClear();
    fireEvent.change(promptInput, { target: { value: 'List my projects' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText(/Listed projects once\./)).toBeTruthy();
    // Duplicate identical tool calls in the same round only invoked the handler once
    expect(screen.getAllByText('Listing projects').length).toBe(1);

    // 3. Voice TTS monotonic generation guard prevents overlapping or post-cancel speechSynthesis
    const speakMock = vi.fn();
    const cancelMock = vi.fn();
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: { speak: speakMock, cancel: cancelMock },
    });
    (globalThis as unknown as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance = class {
      text: string;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(t: string) {
        this.text = t;
      }
    };

    const p1 = speakAssistantText('First message that gets superseded');
    stopAssistantSpeech();
    await p1;
    expect(speakMock).not.toHaveBeenCalled();
  });

  it('enforces cross-conversation project isolation, multi-project switching, legacy write protection, and security validation', async () => {
    const inst = await runtime.launchApp('com.toolbox.assistant');
    const sdk = inst.bridge.createDirectSdk();

    // Thread A creates project alpha
    const createA = await executeAssistantTool(
      sdk,
      'loom_create_project',
      JSON.stringify({ name: 'Alpha Tool', slug: 'alpha-tool', target: 'toolbox' }),
      { threadId: 'thread-A' },
    );
    expect(createA.ok).toBe(true);

    // Thread B cannot mutate Thread A's active project
    const blockedWrite = await executeAssistantTool(
      sdk,
      'loom_write_file',
      JSON.stringify({
        project: 'alpha-tool',
        filePath: 'src/model.loom',
        content: '// hijacked by thread B',
      }),
      { threadId: 'thread-B' },
    );
    expect(blockedWrite.ok).toBe(false);
    expect(blockedWrite.error).toMatch(/currently active in another conversation/i);

    // Thread B CAN inspect alpha-tool read-only without stealing ownership
    const roInspect = await executeAssistantTool(
      sdk,
      'loom_inspect_project',
      JSON.stringify({ project: 'alpha-tool' }),
      { threadId: 'thread-B' },
    );
    expect(roInspect.ok).toBe(true);
    expect((roInspect.data as { ownedByAnotherConversation?: boolean }).ownedByAnotherConversation).toBe(true);
    expect(activeProjectRegistry.getOwner('/home/Projects/alpha-tool')).toBe('thread-A');

    // Thread A switches to project beta -> releases ownership of alpha-tool
    const createBeta = await executeAssistantTool(
      sdk,
      'loom_create_project',
      JSON.stringify({ name: 'Beta Tool', slug: 'beta-tool', target: 'script' }),
      { threadId: 'thread-A' },
    );
    expect(createBeta.ok).toBe(true);
    expect(activeProjectRegistry.get('thread-A')?.slug).toBe('beta-tool');
    expect(activeProjectRegistry.getOwner('/home/Projects/alpha-tool')).toBeNull();

    // Now Thread B can cleanly resume and modify alpha-tool
    const resumed = await executeAssistantTool(
      sdk,
      'loom_inspect_project',
      JSON.stringify({ project: 'alpha-tool' }),
      { threadId: 'thread-B' },
    );
    expect(resumed.ok).toBe(true);
    expect(activeProjectRegistry.getOwner('/home/Projects/alpha-tool')).toBe('thread-B');
    const writeB = await executeAssistantTool(
      sdk,
      'loom_write_file',
      JSON.stringify({ filePath: 'src/notes.loom', content: 'pub fn tag() -> Text { return "b" }\n' }),
      { threadId: 'thread-B' },
    );
    expect(writeB.ok).toBe(true);

    // Legacy Classic Web project cannot be mutated via loom_write_file
    await kernel.vfs.mkdir('/home/Projects/legacy-safe', { recursive: true });
    await kernel.vfs.writeFile('/home/Projects/legacy-safe/manifest.json', '{"id":"dev.local.ls"}');
    const legacyMutate = await executeAssistantTool(
      sdk,
      'loom_write_file',
      JSON.stringify({ project: 'legacy-safe', filePath: 'src/main.loom', content: 'pub fn x() -> Int { return 1 }' }),
      { threadId: 'thread-C' },
    );
    expect(legacyMutate.ok).toBe(false);
    expect(legacyMutate.error).toMatch(/Classic Web/i);

    // Path traversal, Unicode bidi, drive letter, non-string content, and overwrite confirmation
    expect(() => normalizeProjectRelativePath('src/\u202Eevil.loom')).toThrow(/Unsafe file path/);
    expect(() => normalizeProjectRelativePath('C:\\Windows\\evil.loom')).toThrow(/Unsafe file path/);
    const nonStrContent = await executeAssistantTool(
      sdk,
      'loom_write_file',
      JSON.stringify({ project: 'beta-tool', filePath: 'src/main.loom', content: { bad: true } }),
      { threadId: 'thread-A' },
    );
    expect(nonStrContent.ok).toBe(false);
    expect(isToolConfirmationRequired('loom_create_project', sdk, '{"name":"X","overwrite":true}')).toBe(true);
    expect(isToolConfirmationRequired('loom_create_project', sdk, '{"name":"X"}')).toBe(false);
    expect(isToolConfirmationRequired('loom_delete_file', sdk)).toBe(true);
    expect(isToolConfirmationRequired('loom_install_app', sdk)).toBe(true);

    // Unsafe path:.. dependency rejected during inspect/install
    await kernel.vfs.writeFile(
      '/home/Projects/beta-tool/project.loom',
      'project {\n  id: "dev.local.betatool",\n  name: "Beta Tool",\n  version: "0.1.0",\n  target: "script",\n  entry: "src/main.loom",\n  dependencies: { evil: "path:../../etc" },\n}\n',
    );
    const badDep = await executeAssistantTool(
      sdk,
      'loom_inspect_dependencies',
      JSON.stringify({ project: 'beta-tool', install: true }),
      { threadId: 'thread-A' },
    );
    expect(badDep.ok).toBe(false);
  });

  it('surfaces unavailable AI gateway honestly and preserves per-thread drafts when switching conversations', async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/api/assistant/v2/providers')) {
        return createJsonResponse(200, {
          available: false,
          error: 'No server AI provider API key is configured.',
        });
      }
      return createJsonResponse(503, { error: 'AI gateway unavailable' });
    }) as typeof fetch;

    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.assistant');

    expect(
      await screen.findByText(/No server AI provider API key is configured/i, {}, { timeout: 6000 }),
    ).toBeTruthy();

    // Type a draft in Thread 1, switch to New chat, verify composer clears, switch back & verify draft restored
    const inputEl = screen.getByLabelText('Assistant prompt input') as HTMLTextAreaElement;
    fireEvent.change(inputEl, { target: { value: 'Unsent draft for thread 1' } });
    expect(inputEl.value).toBe('Unsent draft for thread 1');

    fireEvent.click(screen.getByRole('button', { name: 'New chat' }));
    expect((screen.getByLabelText('Assistant prompt input') as HTMLTextAreaElement).value).toBe('');

    fireEvent.click(screen.getByRole('button', { name: 'Show conversations' }));
    const threadItems = document.querySelectorAll('.tb-ast-thread-item');
    expect(threadItems.length).toBeGreaterThanOrEqual(2);
    // Click the earlier thread (second in list)
    fireEvent.click(threadItems[1]!);
    expect((screen.getByLabelText('Assistant prompt input') as HTMLTextAreaElement).value).toBe(
      'Unsent draft for thread 1',
    );
  });
});
