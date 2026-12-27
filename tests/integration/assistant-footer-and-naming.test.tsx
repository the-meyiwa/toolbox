import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { registerSystemApps } from '@apps/register-system-apps';
import { createKernel, type ToolboxKernel } from '@kernel/kernel';
import { AppRuntime } from '@runtime/lifecycle';
import { DesktopShell } from '@shell/DesktopShell';
import {
  formatReasoningEffortLabel,
  normalizeReasoningEffort,
} from '@runtime/assistant/assistant-client';
import {
  sortAndFilterThreads,
  type AssistantThread,
  type UiMessage,
} from '@runtime/assistant/conversation-store';
import {
  computeTopicDrift,
  extractTopicSignature,
  formatMessageForCopy,
  generateThreadTitle,
  sanitizeGeneratedTitle,
  shouldGenerateOrRefineTitle,
  synthesizeContextualTitleFromMessages,
  ThreadTitleCoordinator,
} from '@runtime/assistant/thread-naming';

function createJsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createSseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
  });
}

describe('Toolbox Assistant — Minimal Response Footer & Intelligent Thread Naming', () => {
  let kernel: ToolboxKernel;
  let runtime: AppRuntime;
  const origFetch = globalThis.fetch;

  beforeEach(async () => {
    localStorage.clear();
    registerSystemApps();
    kernel = createKernel({ inMemoryVfs: true, viewport: { width: 1280, height: 800 } });
    await kernel.boot();
    kernel.settings.setSetupCompleted(true);
    kernel.settings.setEnvironmentMode('immersive');
    runtime = new AppRuntime(kernel);
    await runtime.boot();
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
    kernel.dispose();
  });

  it('renders ONLY Copy icon, Speech icon, and actual Reasoning Effort on assistant footers — omitting label when unavailable and preserving per-message effort', async () => {
    let chatTurn = 0;
    const writeTextSpy = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextSpy },
    });

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/api/assistant/v2/providers')) {
        return createJsonResponse(200, { available: true });
      }
      if (url.includes('/api/assistant/v2/warm')) {
        return new Response(null, { status: 204 });
      }
      if (url.includes('/api/assistant/v2/chat')) {
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        const sys = String(body.messages?.[0]?.content || '');
        if (sys.includes('generate concise, natural-language titles')) {
          return createSseResponse([
            `data: ${JSON.stringify({ choices: [{ delta: { content: 'Understanding the Collatz Conjecture' }, finish_reason: 'stop' }] })}\n\n`,
            'data: [DONE]\n\n',
          ]);
        }

        chatTurn += 1;
        if (chatTurn === 1) {
          // Turn 1: High reasoning effort
          return createSseResponse([
            `event: provider\ndata: ${JSON.stringify({ provider: 'openai', label: 'OpenAI', model: 'gpt-6.1-sol', reasoningEffort: 'high' })}\n\n`,
            `data: ${JSON.stringify({ choices: [{ delta: { content: 'The Collatz map uses $n/2$ and $3n+1$.' }, finish_reason: 'stop' }] })}\n\n`,
            'data: [DONE]\n\n',
          ]);
        }
        if (chatTurn === 2) {
          // Turn 2: Low reasoning effort in the SAME conversation
          return createSseResponse([
            `event: provider\ndata: ${JSON.stringify({ provider: 'gemini', label: 'Gemini', model: 'gemini-3.8-flash', reasoningEffort: 'low' })}\n\n`,
            `data: ${JSON.stringify({ choices: [{ delta: { content: 'Yes, starting at 7 takes 16 steps.' }, finish_reason: 'stop' }] })}\n\n`,
            'data: [DONE]\n\n',
          ]);
        }
        // Turn 3: NO reasoningEffort metadata -> must OMIT label rather than fabricate it!
        return createSseResponse([
          `event: provider\ndata: ${JSON.stringify({ provider: 'groq', label: 'Groq', model: 'llama-3.1-8b-instant' })}\n\n`,
          `data: ${JSON.stringify({ choices: [{ delta: { content: 'Plain fallback reply without effort metadata.' }, finish_reason: 'stop' }] })}\n\n`,
          'data: [DONE]\n\n',
        ]);
      }
      return createJsonResponse(200, { available: false });
    }) as typeof fetch;

    const { container } = render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.assistant');

    const composer = await screen.findByLabelText('Assistant prompt input');

    // Turn 1: High
    fireEvent.change(composer, { target: { value: 'Can you explain how the Collatz conjecture works?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText(/The Collatz map uses/)).toBeTruthy();

    // Verify footer has EXACTLY 2 buttons (Copy + Read aloud) and right-side "High" text, NO model/provider/feedback/save/retry/delete!
    const footers1 = container.querySelectorAll('.tb-ast-foot-minimal');
    expect(footers1).toHaveLength(1);
    const buttons1 = footers1[0]!.querySelectorAll('button');
    expect(buttons1).toHaveLength(2);
    expect(buttons1[0]!.getAttribute('aria-label')).toBe('Copy response');
    expect(buttons1[1]!.getAttribute('aria-label')).toBe('Read aloud');
    expect(footers1[0]!.querySelector('.tb-ast-effort')?.textContent).toBe('High');

    // Forbidden footer elements MUST NOT exist in DOM
    expect(screen.queryByText(/OpenAI/i)).toBeNull();
    expect(screen.queryByText(/gpt-6\.1-sol/i)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Helpful response' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Needs improvement' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Regenerate|Retry/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Continue$/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Save$/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Simpler$/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Interactive$/i })).toBeNull();
    expect(footers1[0]!.querySelector('[aria-label="Delete message"]')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete turn' })).toBeNull();

    // Copy preserves full Markdown + math + widget summary
    fireEvent.click(buttons1[0]!);
    expect(writeTextSpy).toHaveBeenCalledTimes(1);
    const copiedStr = String((writeTextSpy.mock.calls[0] as unknown[] | undefined)?.[0] ?? '');
    expect(copiedStr).toContain('$n/2$');
    expect(copiedStr).toContain('[Collatz Conjecture Explorer]');

    // Async intelligent thread title updates from vague/collatz exchange without truncating first prompt
    fireEvent.click(screen.getByRole('button', { name: 'Show conversations' }));
    expect(await screen.findByText('Understanding the Collatz Conjecture')).toBeTruthy();

    // Turn 2: Low reasoning effort — Turn 1 MUST preserve "High" while Turn 2 shows "Low"
    fireEvent.change(composer, { target: { value: 'How many steps for 7?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText(/starting at 7 takes 16 steps/)).toBeTruthy();

    const footers2 = container.querySelectorAll('.tb-ast-foot-minimal');
    expect(footers2).toHaveLength(2);
    expect(footers2[0]!.querySelector('.tb-ast-effort')?.textContent).toBe('High');
    expect(footers2[1]!.querySelector('.tb-ast-effort')?.textContent).toBe('Low');

    // Turn 3: Unavailable reasoningEffort metadata -> OMITS effort indicator completely!
    fireEvent.change(composer, { target: { value: 'Say hello' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText(/Plain fallback reply without effort metadata/)).toBeTruthy();

    const footers3 = container.querySelectorAll('.tb-ast-foot-minimal');
    expect(footers3).toHaveLength(3);
    expect(footers3[0]!.querySelector('.tb-ast-effort')?.textContent).toBe('High');
    expect(footers3[1]!.querySelector('.tb-ast-effort')?.textContent).toBe('Low');
    expect(footers3[2]!.querySelector('.tb-ast-effort')).toBeNull();

    // Verify historical reasoningEffort values persisted in isolatedStorage
    const persisted = await kernel.isolatedStorage.get<{ threads: AssistantThread[] }>(
      'com.toolbox.assistant',
      'assistant_threads_v3',
    );
    const assistantMsgs = persisted?.threads[0]?.uiMessages.filter((m) => m.role === 'assistant') ?? [];
    expect(assistantMsgs.map((m) => m.reasoningEffort)).toEqual(['high', 'low', undefined]);
  });

  it('normalizes reasoning effort strictly from real metadata without guessing', () => {
    expect(normalizeReasoningEffort('low')).toBe('low');
    expect(normalizeReasoningEffort('minimal')).toBe('low');
    expect(normalizeReasoningEffort('none')).toBe('low');
    expect(normalizeReasoningEffort('medium')).toBe('medium');
    expect(normalizeReasoningEffort('HIGH')).toBe('high');
    expect(normalizeReasoningEffort(undefined)).toBeUndefined();
    expect(normalizeReasoningEffort('')).toBeUndefined();
    expect(normalizeReasoningEffort('unknown-tier')).toBeUndefined();

    expect(formatReasoningEffortLabel('low')).toBe('Low');
    expect(formatReasoningEffortLabel('medium')).toBe('Medium');
    expect(formatReasoningEffortLabel('high')).toBe('High');
    expect(formatReasoningEffortLabel(undefined)).toBeNull();
  });

  it('generates meaningful titles, refines contextually, detects subject changes, avoids unnecessary renames, and strictly protects user titles', async () => {
    const baseMsgs: UiMessage[] = [
      { id: 'u1', role: 'user', text: 'Can you explain how this works?' },
      {
        id: 'a1',
        role: 'assistant',
        text: '## The Collatz Conjecture\nStart with any positive integer n; halve even numbers and apply 3n + 1 to odd numbers.',
        streaming: false,
      },
    ];

    const defaultThread: AssistantThread = {
      id: 'thr-1',
      title: 'New chat',
      titleSource: 'default',
      createdAt: 1000,
      updatedAt: 1000,
      uiMessages: baseMsgs,
      apiMessages: [],
    };

    // 1. Initial title triggers after first completed exchange
    const d1 = shouldGenerateOrRefineTitle(defaultThread);
    expect(d1.shouldRun).toBe(true);
    if (d1.shouldRun) expect(d1.stage).toBe('initial');

    // 2. After initial title is generated, exchange 2 does NOT trigger redundant rename on same subject
    const sig1 = extractTopicSignature(baseMsgs);
    const namedThread: AssistantThread = {
      ...defaultThread,
      title: 'Understanding the Collatz Conjecture',
      titleSource: 'generated',
      titleMessageCount: 1,
      titleSubjectSignature: sig1,
      uiMessages: [
        ...baseMsgs,
        { id: 'u2', role: 'user', text: 'What happens when starting at 27?' },
        { id: 'a2', role: 'assistant', text: 'Starting at 27 peaks at 9232 in 111 steps.', streaming: false },
      ],
    };
    expect(shouldGenerateOrRefineTitle(namedThread).shouldRun).toBe(false);

    // 3. Exchange 3 triggers contextual refinement once
    const threeExchanges: AssistantThread = {
      ...namedThread,
      uiMessages: [
        ...namedThread.uiMessages,
        { id: 'u3', role: 'user', text: 'Are there any counterexamples known?' },
        { id: 'a3', role: 'assistant', text: 'Verified up to 2^68 without counterexamples.', streaming: false },
      ],
    };
    const d3 = shouldGenerateOrRefineTitle(threeExchanges);
    expect(d3.shouldRun).toBe(true);
    if (d3.shouldRun) expect(d3.stage).toBe('contextual-refinement');

    // 4. Genuine subject change after 2+ new turns triggers subject-change reassessment
    const shiftedMsgs: UiMessage[] = [
      ...threeExchanges.uiMessages,
      { id: 'u4', role: 'user', text: 'Now help me debug OAuth JWT refresh failures in Supabase authentication.' },
      { id: 'a4', role: 'assistant', text: '## Debugging Supabase Authentication\nInspect JWT expiration and refresh token rotation.', streaming: false },
      { id: 'u5', role: 'user', text: 'Our PKCE callback cookie is missing on Safari.' },
      { id: 'a5', role: 'assistant', text: 'Set SameSite=Lax and Secure flags on the OAuth callback cookie.', streaming: false },
    ];
    const sigShifted = extractTopicSignature(shiftedMsgs.slice(6));
    expect(computeTopicDrift(sig1, sigShifted)).toBeGreaterThanOrEqual(0.72);

    const subjectShiftedThread: AssistantThread = {
      ...threeExchanges,
      titleMessageCount: 3,
      titleSubjectSignature: 'collatz|conjecture|hailstone|integer|parity',
      uiMessages: shiftedMsgs.slice(6).concat(
        { id: 'u6', role: 'user', text: 'Check middleware session validation too.' },
        { id: 'a6', role: 'assistant', text: 'Verify Supabase JWT claims in server middleware.', streaming: false },
        { id: 'u7', role: 'user', text: 'And add unit tests for token expiry.' },
        { id: 'a7', role: 'assistant', text: 'Mock expired JWT tokens in Vitest.', streaming: false },
        { id: 'u8', role: 'user', text: 'Also audit PKCE state verification.' },
        { id: 'a8', role: 'assistant', text: 'Store PKCE verifier securely in HttpOnly cookies.', streaming: false },
      ),
    };
    const dShift = shouldGenerateOrRefineTitle(subjectShiftedThread);
    expect(dShift.shouldRun).toBe(true);

    // 5. Explicit user title provenance strictly blocks automatic overwriting
    const userRenamedThread: AssistantThread = {
      ...threeExchanges,
      title: 'My Custom Research Notes',
      titleSource: 'user',
    };
    expect(shouldGenerateOrRefineTitle(userRenamedThread)).toEqual({
      shouldRun: false,
      reason: 'user-protected',
    });
    // Explicit manual regenerate opts back in
    expect(shouldGenerateOrRefineTitle(userRenamedThread, { force: true }).shouldRun).toBe(true);

    // 6. Sanitization & fallback never produce generic placeholders or raw truncated first prompt
    expect(sanitizeGeneratedTitle('"Understanding the Collatz Conjecture."')).toBe(
      'Understanding the Collatz Conjecture',
    );
    expect(sanitizeGeneratedTitle('New Chat')).toBeNull();
    expect(sanitizeGeneratedTitle('KEEP')).toBeNull();
    const fallback = synthesizeContextualTitleFromMessages(baseMsgs);
    expect(fallback).toBe('The Collatz Conjecture');
    expect(fallback).not.toContain('Can you explain');

    // 7. Graceful AI failure falls back without throwing
    const failedGen = await generateThreadTitle({
      messages: baseMsgs,
      stage: 'initial',
      streamChat: async () => {
        throw new Error('Provider 503');
      },
    });
    expect(failedGen.title).toBe('The Collatz Conjecture');
    expect(failedGen.source).toBe('fallback');
  });

  it('prevents race conditions so stale async title requests never overwrite newer or manual titles, and integrates with search/sort/archive/pin', async () => {
    const coordinator = new ThreadTitleCoordinator();
    let thread: AssistantThread = {
      id: 'thr-race',
      title: 'New chat',
      titleSource: 'default',
      createdAt: 1000,
      updatedAt: 2000,
      uiMessages: [
        { id: 'u1', role: 'user', text: 'I want to experiment locally.' },
        { id: 'a1', role: 'assistant', text: '## Local AI Environment\nRun Ollama with quantized models.', streaming: false },
      ],
      apiMessages: [],
    };

    let resolveSlow!: (v: { content: string; thinking: string; toolCalls: []; finishReason: string; providerMeta: null; usage: null }) => void;
    const slowStream = vi.fn(
      () =>
        new Promise<{ content: string; thinking: string; toolCalls: []; finishReason: string; providerMeta: null; usage: null }>(
          (resolve) => {
            resolveSlow = resolve;
          },
        ),
    );
    const applySpy = vi.fn((_id: string, patch: { title?: string }) => {
      if (patch.title) thread = { ...thread, title: patch.title, titleSource: 'generated' };
    });

    coordinator.schedule({
      threadId: thread.id,
      debounceMs: 0,
      getThread: () => thread,
      getAccessToken: async () => null,
      refreshAccessToken: async () => null,
      applyTitle: applySpy,
      streamChat: slowStream,
    });

    await waitFor(() => expect(slowStream).toHaveBeenCalledTimes(1));

    // User manually renames BEFORE slow AI request finishes
    coordinator.cancel(thread.id);
    thread = { ...thread, title: 'My Manual Title', titleSource: 'user' };

    // Slow AI request resolves late — MUST NOT overwrite user's manual title!
    resolveSlow({
      content: 'Building a Local AI Environment',
      thinking: '',
      toolCalls: [],
      finishReason: 'stop',
      providerMeta: null,
      usage: null,
    });
    await new Promise((r) => setTimeout(r, 30));
    expect(applySpy).not.toHaveBeenCalled();
    expect(thread.title).toBe('My Manual Title');
    expect(thread.titleSource).toBe('user');

    // Verify search, alphabetical sort, pinned, and archived behavior with generated titles
    const threads: AssistantThread[] = [
      { ...thread, id: 'a', title: 'Reviewing the Toolbox Desktop Interface', uiMessages: [], pinned: true, updatedAt: 1000 },
      { ...thread, id: 'b', title: 'Building a Local AI Environment', uiMessages: [], pinned: false, updatedAt: 3000 },
      { ...thread, id: 'c', title: 'Debugging the Authentication Flow', uiMessages: [], pinned: false, archived: true, updatedAt: 4000 },
    ];
    expect(
      sortAndFilterThreads(threads, { query: 'local ai', showArchived: false, sortBy: 'recent' }).map((t) => t.id),
    ).toEqual(['b']);
    expect(
      sortAndFilterThreads(threads, { query: '', showArchived: false, sortBy: 'title' }).map((t) => t.id),
    ).toEqual(['a', 'b']); // pinned stays top
    expect(
      sortAndFilterThreads(threads, { query: 'authentication', showArchived: true, sortBy: 'recent' }).map((t) => t.id),
    ).toEqual(['c']);

    // Verify formatMessageForCopy preserves Markdown + code + math cleanly
    const copied = formatMessageForCopy({
      id: 'm1',
      role: 'assistant',
      text: '### Formula\n```ts\nconst x = 1;\n```\n$$a^2 + b^2 = c^2$$',
    });
    expect(copied).toContain('### Formula');
    expect(copied).toContain('const x = 1;');
    expect(copied).toContain('$$a^2 + b^2 = c^2$$');

    coordinator.dispose();
  });
});
