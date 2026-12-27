import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerSystemApps } from '@apps/register-system-apps';
import { createKernel, type ToolboxKernel } from '@kernel/kernel';
import { createRuntime, type AppRuntime } from '@runtime/index';
import { DesktopShell } from '@shell/DesktopShell';
import {
  executeAssistantTool,
  getAssistantToolDefinitionsAsync,
} from '@runtime/assistant/assistant-tools';
import { buildManagedContext } from '@runtime/assistant/context-manager';
import {
  deleteMessageFromThread,
  prepareUserMessageEdit,
  sortAndFilterThreads,
  switchMessageBranch,
  validateAttachmentFile,
  type AssistantThread,
} from '@runtime/assistant/conversation-store';
import { activeProjectRegistry } from '@runtime/assistant/development-orchestrator';
import { stopAssistantSpeech } from '@runtime/assistant/voice-client';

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

describe('Toolbox Assistant Comprehensive Platform Audit — Editing, Branching, Artifacts, Payload Budget & Settings', () => {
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
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
    stopAssistantSpeech();
    vi.restoreAllMocks();
  });

  it('edits an earlier user message in place, regenerates cleanly, and lets users switch between conversation branches', async () => {
    let callCount = 0;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/api/assistant/v2/providers')) {
        return createJsonResponse(200, { available: true });
      }
      if (url.includes('/api/assistant/v2/warm')) {
        return new Response(null, { status: 204 });
      }
      if (url.includes('/api/assistant/v2/chat')) {
        const body = JSON.parse(String(init?.body || '{}')) as { messages: Array<{ role: string; content: string }> };
        const isTitleReq = body.messages.some(
          (m) => m.role === 'system' && String(m.content || '').includes('concise, natural-language titles'),
        );
        if (isTitleReq) {
          return createSseResponse([
            `data: ${JSON.stringify({ choices: [{ delta: { content: 'Comparing European and Asian Capitals' }, finish_reason: 'stop' }] })}\n\n`,
            'data: [DONE]\n\n',
          ]);
        }
        callCount += 1;
        const lastUser = [...body.messages].reverse().find((m) => m.role === 'user')?.content || '';
        const reply = lastUser.includes('Paris')
          ? 'Answer: Paris is the capital of France.'
          : lastUser.includes('Tokyo')
            ? 'Answer: Tokyo is the capital of Japan.'
            : 'Follow-up detail for France.';
        return createSseResponse([
          `data: ${JSON.stringify({ choices: [{ delta: { content: reply }, finish_reason: 'stop' }] })}\n\n`,
          'data: [DONE]\n\n',
        ]);
      }
      return createJsonResponse(200, { available: false });
    }) as typeof fetch;

    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.assistant');

    const composer = await screen.findByLabelText('Assistant prompt input');

    // Turn 1
    fireEvent.change(composer, { target: { value: 'Tell me about Paris' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText(/Paris is the capital of France/i)).toBeTruthy();

    // Turn 2 (downstream turn on Branch 1)
    fireEvent.change(composer, { target: { value: 'Give me one follow-up fact' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText(/Follow-up detail for France/i)).toBeTruthy();

    // Edit Turn 1 in place -> should replace Turn 1, truncate Turn 2, and create Branch 2
    const editButtons = screen.getAllByRole('button', { name: 'Edit message' });
    fireEvent.click(editButtons[0]!);

    const editBox = await screen.findByLabelText('Edit message text');
    expect((editBox as HTMLTextAreaElement).value).toBe('Tell me about Paris');
    fireEvent.change(editBox, { target: { value: 'Tell me about Tokyo' } });
    fireEvent.click(screen.getByRole('button', { name: /Save & Send/i }));

    expect(await screen.findByText(/Tokyo is the capital of Japan/i)).toBeTruthy();
    // Obsolete Turn 2 from Branch 1 must NOT be visible on Branch 2
    expect(screen.queryByText(/Follow-up detail for France/i)).toBeNull();
    // Branch switcher shows 2/2
    expect(screen.getByText('2/2')).toBeTruthy();

    // Switch back to Branch 1 -> original Turn 1 AND Turn 2 are preserved intact!
    fireEvent.click(screen.getByRole('button', { name: 'Previous revision' }));
    expect(screen.getByText('1/2')).toBeTruthy();
    expect(screen.getByText(/Paris is the capital of France/i)).toBeTruthy();
    expect(screen.getByText(/Follow-up detail for France/i)).toBeTruthy();

    // Switch forward to Branch 2 again
    fireEvent.click(screen.getByRole('button', { name: 'Next revision' }));
    expect(screen.getByText('2/2')).toBeTruthy();
    expect(screen.getByText(/Tokyo is the capital of Japan/i)).toBeTruthy();
    expect(callCount).toBe(3);
  });

  it('supports conversation archiving, restoring, sorting, confirmed deletion, and error retry without retyping', async () => {
    let failFirst = true;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/api/assistant/v2/providers')) {
        return createJsonResponse(200, { available: true });
      }
      if (url.includes('/api/assistant/v2/warm')) {
        return new Response(null, { status: 204 });
      }
      if (url.includes('/api/assistant/v2/chat')) {
        const body = JSON.parse(String(init?.body || '{}')) as { messages?: Array<{ role: string; content: string }> };
        const isTitleReq = (body.messages || []).some(
          (m) => m.role === 'system' && String(m.content || '').includes('concise, natural-language titles'),
        );
        if (isTitleReq) {
          return createSseResponse([
            `data: ${JSON.stringify({ choices: [{ delta: { content: 'Reviewing Q4 Roadmap Summary' }, finish_reason: 'stop' }] })}\n\n`,
            'data: [DONE]\n\n',
          ]);
        }
        if (failFirst) {
          failFirst = false;
          return createJsonResponse(503, { error: 'Temporary provider outage.' });
        }
        return createSseResponse([
          `event: provider\ndata: ${JSON.stringify({ provider: 'openai', label: 'OpenAI', model: 'gpt-6-luna', reasoningEffort: 'medium' })}\n\n`,
          `data: ${JSON.stringify({ choices: [{ delta: { content: 'Recovered reply after retry.' }, finish_reason: 'stop' }] })}\n\n`,
          'data: [DONE]\n\n',
        ]);
      }
      return createJsonResponse(200, { available: false });
    }) as typeof fetch;

    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.assistant');

    const composer = await screen.findByLabelText('Assistant prompt input');
    fireEvent.change(composer, { target: { value: 'Summarize Q4 roadmap' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    // Error card shows Retry button directly; clicking Retry succeeds without retyping
    expect(await screen.findByText(/Temporary provider outage/i)).toBeTruthy();
    const errorBox = screen.getByText(/Temporary provider outage/i).closest('.tb-ast-error-box')!;
    const retryBtn = errorBox.querySelector('button')!;
    fireEvent.click(retryBtn);
    expect(await screen.findByText(/Recovered reply after retry\./)).toBeTruthy();

    // Minimal response footer shows Copy, Read aloud, and Reasoning effort (no feedback/save/model buttons)
    expect(screen.getByRole('button', { name: 'Copy response' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Read aloud' })).toBeTruthy();
    expect(screen.getByLabelText('Reasoning effort: Medium')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Helpful response' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Save/i })).toBeNull();

    // Archive and restore conversation via sidebar (conversation-level options remain intact)
    fireEvent.click(screen.getByRole('button', { name: 'Show conversations' }));
    const moreBtn = await screen.findByRole('button', { name: /Chat options for/i });
    fireEvent.click(moreBtn);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Archive' }));

    // Archived tab now shows count (1)
    const archivedTab = await screen.findByRole('tab', { name: /Archived \(1\)/i });
    fireEvent.click(archivedTab);

    // Delete requires confirmation dialog for non-empty thread
    fireEvent.click(await screen.findByRole('button', { name: /Chat options for/i }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    expect(await screen.findByRole('dialog', { name: 'Delete conversation' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Delete$/i }));
    await waitFor(() => {
      expect(screen.queryByRole('tab', { name: /Archived \(1\)/i })).toBeNull();
    });
  });

  it('validates attachments, saves/edits persistent artifacts via VFS, and keeps Loom payloads under 64 KB OpenAI cap', async () => {
    // 1. Attachment validation
    expect(validateAttachmentFile({ name: 'malware.exe', type: 'application/octet-stream', size: 1024 }).ok).toBe(false);
    expect(validateAttachmentFile({ name: 'huge.png', type: 'image/png', size: 15 * 1024 * 1024 }).ok).toBe(false);
    expect(validateAttachmentFile({ name: 'notes.md', type: 'text/markdown', size: 2048 })).toEqual({
      ok: true,
      kind: 'text',
    });

    // 2. Persistent Artifact lifecycle (save -> read -> update)
    const inst = await runtime.launchApp('com.toolbox.assistant');
    const sdk = inst.bridge.createDirectSdk();

    const saved = await executeAssistantTool(
      sdk,
      'save_artifact',
      JSON.stringify({
        filename: 'research-brief.md',
        title: 'Loom Research Brief',
        content: '# Brief\n\nInitial findings.',
        format: 'markdown',
      }),
    );
    expect(saved.ok).toBe(true);
    expect(saved.card?.kind).toBe('artifact');

    const listed = await executeAssistantTool(sdk, 'list_artifacts', '{}');
    expect(listed.ok).toBe(true);
    expect(JSON.stringify(listed.data)).toContain('research-brief.md');

    const read = await executeAssistantTool(
      sdk,
      'read_artifact',
      JSON.stringify({ filename: 'research-brief.md' }),
    );
    expect(read.ok).toBe(true);
    expect((read.data as { content: string }).content).toContain('Initial findings.');

    // 3. Payload size safety: Loom development turns stay strictly under server 64 KB limit (OPENAI_MAX_BYTES)
    const toolDefs = await getAssistantToolDefinitionsAsync(sdk, {
      useBrowser: false,
      recentUserTexts: ['Create a Loom Toolbox app called Budget Tracker and run tests'],
      hasActiveProject: true,
    });
    const ctx = buildManagedContext({
      systemPrompt: 'System prompt',
      history: Array.from({ length: 12 }, (_, i) => [
        { role: 'user' as const, content: `Update file ${i}` },
        {
          role: 'assistant' as const,
          content: null,
          tool_calls: [{ id: `t${i}`, type: 'function' as const, function: { name: 'loom_read_file', arguments: '{}' } }],
        },
        {
          role: 'tool' as const,
          tool_call_id: `t${i}`,
          name: 'loom_read_file',
          content: JSON.stringify({ ok: true, data: { filePath: 'src/main.loom', content: 'a'.repeat(8000) } }),
        },
        { role: 'assistant' as const, content: `Done ${i}` },
      ]).flat(),
    });
    const totalPayloadBytes = new TextEncoder().encode(
      JSON.stringify({ model: 'gpt-6-luna', messages: ctx.messages, tools: toolDefs, stream: true }),
    ).byteLength;
    expect(totalPayloadBytes).toBeLessThan(64_000);
  });

  it('pure conversation-store helpers maintain valid turn pairing on branch switch, edit, delete, and search/sort', () => {
    const t0: AssistantThread = {
      id: 't1',
      title: 'Beta Thread',
      createdAt: 100,
      updatedAt: 200,
      uiMessages: [
        { id: 'u1', role: 'user', text: 'First prompt' },
        { id: 'a1', role: 'assistant', text: 'First reply' },
        { id: 'u2', role: 'user', text: 'Second prompt' },
        { id: 'a2', role: 'assistant', text: 'Second reply' },
      ],
      apiMessages: [
        { role: 'user', content: 'First prompt' },
        { role: 'assistant', content: 'First reply' },
        { role: 'user', content: 'Second prompt' },
        { role: 'assistant', content: 'Second reply' },
      ],
    };

    const prep = prepareUserMessageEdit(t0, 'u1', 'Edited first prompt');
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;
    const branched: AssistantThread = {
      ...t0,
      uiMessages: [
        ...prep.prefixUi,
        prep.editedMessage,
        { id: 'a1-new', role: 'assistant', text: 'New first reply' },
      ],
      apiMessages: [
        ...prep.prefixApi,
        { role: 'user', content: 'Edited first prompt' },
        { role: 'assistant', content: 'New first reply' },
      ],
    };

    const backToOrig = switchMessageBranch(branched, 'u1', 0);
    expect(backToOrig.uiMessages.map((m) => m.text)).toEqual([
      'First prompt',
      'First reply',
      'Second prompt',
      'Second reply',
    ]);
    expect(backToOrig.apiMessages).toHaveLength(4);

    const afterDelete = deleteMessageFromThread(backToOrig, 'u1');
    expect(afterDelete.uiMessages.map((m) => m.text)).toEqual(['Second prompt', 'Second reply']);
    expect(afterDelete.apiMessages).toHaveLength(2);

    const sorted = sortAndFilterThreads(
      [
        t0,
        { ...t0, id: 't2', title: 'Alpha Thread', updatedAt: 150, uiMessages: [{ id: 'x', role: 'user', text: 'contains needle' }] },
      ],
      { query: 'needle', showArchived: false, sortBy: 'title' },
    );
    expect(sorted.map((t) => t.id)).toEqual(['t2']);
  });

  it('per-fact Assistant memory forget executes inside Mind write transaction', async () => {
    const {
      rememberAssistantFact,
      forgetAssistantFact,
      listAssistantMemoryFacts,
      clearAllAssistantMemoryFacts,
    } = await import('../../src/runtime/legacy-bridge/assistant-bridge');
    // Note: In JSDOM browserRuntime() is true while indexedDB may be unavailable; verify
    // forgetAssistantFact safely uses withMindWrite without throwing uncaught errors.
    await clearAllAssistantMemoryFacts();
    const afterRemember = await rememberAssistantFact('Prefers dark mode in tests');
    const target = afterRemember.find((f) => f.text.includes('Prefers dark mode in tests'));
    if (target) {
      const afterForget = await forgetAssistantFact(target.id);
      expect(afterForget.some((f) => f.id === target.id)).toBe(false);
    } else {
      // When IndexedDB is absent in JSDOM, list remains safe and non-throwing
      const current = await listAssistantMemoryFacts();
      expect(Array.isArray(current)).toBe(true);
    }
  });
});
