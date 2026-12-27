import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerSystemApps } from '@apps/register-system-apps';
import { createKernel, type ToolboxKernel } from '@kernel/kernel';
import { createRuntime, type AppRuntime } from '@runtime/index';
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

describe('Toolbox Assistant Real AI Streaming & Tool Calling', () => {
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

  it('executes multi-step tool calling (search_files -> open_file_in_app) and streams final answer', async () => {
    await kernel.vfs.mkdir('/home/Projects', { recursive: true });
    await kernel.vfs.writeFile('/home/Projects/demo.py', 'print("hello from python")\n');

    const chatBodies: Array<{ messages: Array<Record<string, unknown>>; tools?: unknown[] }> = [];
    let chatTurn = 0;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/api/assistant/v2/providers')) {
        return createJsonResponse(200, { available: true, founder: false, policyReady: true });
      }
      if (url.includes('/api/assistant/v2/warm')) {
        return new Response(null, { status: 204 });
      }
      if (url.includes('/api/assistant/v2/chat')) {
        const parsed = JSON.parse(String(init?.body || '{}')) as {
          messages: Array<Record<string, unknown>>;
          tools?: unknown[];
        };
        chatBodies.push(parsed);
        chatTurn += 1;

        if (chatTurn === 1) {
          return createSseResponse([
            ': open\n\n',
            'event: provider\ndata: {"provider":"gemini","label":"Gemini","model":"gemini-3.8-flash","firstTokenMs":42,"reasoningEffort":"low"}\n\n',
            `data: ${JSON.stringify({
              choices: [
                {
                  delta: {
                    tool_calls: [
                      {
                        index: 0,
                        id: 'call_search_1',
                        type: 'function',
                        function: {
                          name: 'search_files',
                          arguments: '{"query":"demo.py","scope":"local"}',
                        },
                      },
                    ],
                  },
                  finish_reason: null,
                },
              ],
            })}\n\n`,
            `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] })}\n\n`,
            'data: [DONE]\n\n',
          ]);
        }

        if (chatTurn === 2) {
          return createSseResponse([
            `data: ${JSON.stringify({
              choices: [
                {
                  delta: {
                    tool_calls: [
                      {
                        index: 0,
                        id: 'call_open_1',
                        type: 'function',
                        function: {
                          name: 'open_file_in_app',
                          arguments: '{"path":"/home/Projects/demo.py","appId":"com.toolbox.code","scope":"local"}',
                        },
                      },
                    ],
                  },
                  finish_reason: null,
                },
              ],
            })}\n\n`,
            `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] })}\n\n`,
            'data: [DONE]\n\n',
          ]);
        }

        return createSseResponse([
          `data: ${JSON.stringify({
            choices: [{ delta: { content: 'Opened /home/Projects/demo.py ' }, finish_reason: null }],
          })}\n\n`,
          `data: ${JSON.stringify({
            choices: [{ delta: { content: 'in Code Editor.' }, finish_reason: 'stop' }],
          })}\n\n`,
          'data: [DONE]\n\n',
        ]);
      }
      return createJsonResponse(200, { available: false, authorized: false });
    }) as typeof fetch;

    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.assistant');

    const promptInput = await screen.findByLabelText('Assistant prompt input');
    fireEvent.change(promptInput, { target: { value: 'Find demo.py and open it in Code Editor.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByText(/Opened \/home\/Projects\/demo\.py in Code Editor\./)).toBeTruthy();

    // Verify real tool result payload contained VFS match & launched Code Editor
    const toolMsg1 = chatBodies[1]?.messages.find((m) => m.role === 'tool');
    expect(String(toolMsg1?.content)).toContain('/home/Projects/demo.py');

    const procs = kernel.processes.list();
    expect(procs.some((p) => p.appId === 'com.toolbox.code')).toBe(true);
    expect(screen.getByLabelText('Reasoning effort: Low')).toBeTruthy();
    expect(screen.queryByText(/Gemini · gemini-3\.8-flash/)).toBeNull();
  });

  it('enforces denied fs:read permission when tool executes and feeds honest error back to model', async () => {
    await kernel.vfs.mkdir('/home/Documents', { recursive: true });
    await kernel.vfs.writeFile('/home/Documents/secret.txt', 'TOP_SECRET_VALUE');
    runtime.permissions.setGrant('com.toolbox.assistant', 'fs:read', 'denied');

    const chatBodies: Array<{ messages: Array<Record<string, unknown>> }> = [];
    let chatTurn = 0;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/api/assistant/v2/providers')) {
        return createJsonResponse(200, { available: true });
      }
      if (url.includes('/api/assistant/v2/warm')) {
        return new Response(null, { status: 204 });
      }
      if (url.includes('/api/assistant/v2/chat')) {
        chatBodies.push(JSON.parse(String(init?.body || '{}')) as { messages: Array<Record<string, unknown>> });
        chatTurn += 1;
        if (chatTurn === 1) {
          return createSseResponse([
            `data: ${JSON.stringify({
              choices: [
                {
                  delta: {
                    tool_calls: [
                      {
                        index: 0,
                        id: 'call_fs_denied',
                        type: 'function',
                        function: {
                          name: 'search_files',
                          arguments: '{"rootPath":"/home/Documents"}',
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
                delta: { content: 'Cannot inspect files because fs:read permission was denied.' },
                finish_reason: 'stop',
              },
            ],
          })}\n\n`,
          'data: [DONE]\n\n',
        ]);
      }
      return createJsonResponse(200, { available: false, authorized: false });
    }) as typeof fetch;

    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.assistant');

    const promptInput = await screen.findByLabelText('Assistant prompt input');
    fireEvent.change(promptInput, { target: { value: 'List my Documents folder' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(
      await screen.findByText(/Cannot inspect files because fs:read permission was denied\./),
    ).toBeTruthy();

    const toolFeedback = chatBodies[1]?.messages.find((m) => m.role === 'tool');
    expect(String(toolFeedback?.content)).toContain('"ok":false');
    expect(String(toolFeedback?.content)).not.toContain('secret.txt');
  });

  it('requires interactive user confirmation for linux_exec (Deny blocks execution, Approve runs command)', async () => {
    const execSpy = vi
      .spyOn(kernel.execution.linux, 'execWorkspace')
      .mockResolvedValue({
        stdout: 'Linux kernel 6.8 ok\n',
        stderr: '',
        exitCode: 0,
        durationMs: 14,
        cwd: '/workspace',
      });

    let chatTurn = 0;
    const chatBodies: Array<{ messages: Array<Record<string, unknown>> }> = [];

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/api/assistant/v2/providers')) {
        return createJsonResponse(200, { available: true });
      }
      if (url.includes('/api/assistant/v2/warm')) {
        return new Response(null, { status: 204 });
      }
      if (url.includes('/api/assistant/v2/chat')) {
        chatBodies.push(JSON.parse(String(init?.body || '{}')) as { messages: Array<Record<string, unknown>> });
        chatTurn += 1;
        if (chatTurn === 1) {
          return createSseResponse([
            `data: ${JSON.stringify({
              choices: [
                {
                  delta: {
                    tool_calls: [
                      {
                        index: 0,
                        id: 'call_linux_1',
                        type: 'function',
                        function: { name: 'linux_exec', arguments: '{"command":"uname -a"}' },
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
        if (chatTurn === 2) {
          return createSseResponse([
            `data: ${JSON.stringify({
              choices: [
                {
                  delta: { content: 'Aborted because you denied the command.' },
                  finish_reason: 'stop',
                },
              ],
            })}\n\n`,
            'data: [DONE]\n\n',
          ]);
        }
        if (chatTurn === 3) {
          return createSseResponse([
            `data: ${JSON.stringify({
              choices: [
                {
                  delta: {
                    tool_calls: [
                      {
                        index: 0,
                        id: 'call_linux_2',
                        type: 'function',
                        function: { name: 'linux_exec', arguments: '{"command":"uname -s"}' },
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
            choices: [{ delta: { content: 'Command succeeded: Linux kernel 6.8 ok' }, finish_reason: 'stop' }],
          })}\n\n`,
          'data: [DONE]\n\n',
        ]);
      }
      return createJsonResponse(200, { available: false, authorized: false });
    }) as typeof fetch;

    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.assistant');

    const promptInput = await screen.findByLabelText('Assistant prompt input');

    // Part A: Deny
    fireEvent.change(promptInput, { target: { value: 'Check uname -a' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByRole('alertdialog', { name: 'Confirm Assistant action' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Deny' }));

    expect(await screen.findByText(/Aborted because you denied the command\./)).toBeTruthy();
    expect(execSpy).not.toHaveBeenCalled();

    // Part B: Approve
    fireEvent.change(promptInput, { target: { value: 'Run uname -s' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByRole('alertdialog', { name: 'Confirm Assistant action' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

    expect(await screen.findByText(/Command succeeded: Linux kernel 6\.8 ok/)).toBeTruthy();
    expect(execSpy).toHaveBeenCalledWith('uname -s', { cwd: undefined, timeoutMs: undefined });
  });

  it('supports canceling an active SSE stream with Stop and surfaces 401/503 gateway errors honestly', async () => {
    const encoder = new TextEncoder();
    let mode: 'hang' | '401' | '503' = 'hang';

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/api/assistant/v2/providers')) {
        return createJsonResponse(200, { available: false });
      }
      if (url.includes('/api/assistant/v2/warm')) {
        return new Response(null, { status: 204 });
      }
      if (url.includes('/api/assistant/v2/chat')) {
        if (mode === '401') {
          return createJsonResponse(401, { error: 'Sign in to Toolbox to use the Assistant.' });
        }
        if (mode === '503') {
          return createJsonResponse(503, { error: 'The Assistant is temporarily unavailable. Please try again shortly.' });
        }

        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode(': open\n\n'));
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({ choices: [{ delta: { content: 'Partial ' }, finish_reason: null }] })}\n\n`,
              ),
            );
            init?.signal?.addEventListener('abort', () => {
              try {
                controller.error(new DOMException('Aborted', 'AbortError'));
              } catch {
                /* closed */
              }
            });
          },
        });
        return new Response(stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      }
      return createJsonResponse(200, { available: false, authorized: false });
    }) as typeof fetch;

    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.assistant');

    expect(await screen.findByRole('status')).toBeTruthy();

    const promptInput = screen.getByLabelText('Assistant prompt input');

    // Stream cancellation
    fireEvent.change(promptInput, { target: { value: 'Long answer please' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    await screen.findByText(/Partial/);
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(await screen.findByText(/\[Stopped\]/)).toBeTruthy();

    // 401 unauthenticated
    mode = '401';
    fireEvent.change(promptInput, { target: { value: 'Hi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Sign in to Toolbox to use the Assistant.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open Settings' })).toBeTruthy();

    // 503 unavailable
    mode = '503';
    fireEvent.change(promptInput, { target: { value: 'Status' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(
      await screen.findByText('The Assistant is temporarily unavailable. Please try again shortly.'),
    ).toBeTruthy();
  });

  it('supports Use Browser toggle, enforces live Chromium tools, and renders interactive LiveBrowserCard', async () => {
    const chatBodies: Array<{
      messages: Array<{ role: string; content?: string }>;
      tools?: Array<{ function: { name: string } }>;
    }> = [];
    let chatTurn = 0;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/api/assistant/v2/providers')) {
        return createJsonResponse(200, { available: true, founder: false, policyReady: true });
      }
      if (url.includes('/api/assistant/v2/warm')) {
        return new Response(null, { status: 204 });
      }
      if (url.includes('/api/browser/session') && init?.method === 'POST') {
        return createJsonResponse(200, { success: true, id: 'bsess-1' });
      }
      if (url.includes('/api/browser/act')) {
        return createJsonResponse(200, {
          success: true,
          url: 'https://example.com/',
          title: 'Example Domain',
          steps: [{ did: 'Opened https://example.com/' }],
          page: { text: 'Example Domain — This domain is for illustrative examples.' },
          image: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        });
      }
      if (url.includes('/api/browser/live')) {
        return createSseResponse(['data: {"type":"closed"}\n\n']);
      }
      if (url.includes('/api/assistant/v2/chat')) {
        const parsed = JSON.parse(String(init?.body || '{}')) as {
          messages: Array<{ role: string; content?: string }>;
          tools?: Array<{ function: { name: string } }>;
        };
        chatBodies.push(parsed);
        chatTurn += 1;
        if (chatTurn === 1) {
          return createSseResponse([
            `data: ${JSON.stringify({
              choices: [
                {
                  delta: {
                    tool_calls: [
                      {
                        index: 0,
                        id: 'call_browser_1',
                        type: 'function',
                        function: {
                          name: 'browser_act',
                          arguments: JSON.stringify({
                            actions: [{ do: 'open', url: 'https://example.com/' }],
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
                delta: { content: 'Visited Example Domain in the live browser.' },
                finish_reason: 'stop',
              },
            ],
          })}\n\n`,
          'data: [DONE]\n\n',
        ]);
      }
      return createJsonResponse(200, { available: false, authorized: false });
    }) as typeof fetch;

    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    await runtime.launchApp('com.toolbox.assistant');

    const browserToggle = await screen.findByRole('button', { name: 'Use Browser' });
    expect(browserToggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(browserToggle);
    expect(browserToggle.getAttribute('aria-pressed')).toBe('true');

    const promptInput = screen.getByLabelText('Assistant prompt input');
    fireEvent.change(promptInput, { target: { value: 'Open example.com and check the title' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByText(/Visited Example Domain in the live browser/i)).toBeTruthy();
    expect(screen.getByText('https://example.com/')).toBeTruthy();

    // Verify Use Browser mode excluded fetch/scrape fallbacks and kept Chromium tools
    const sentToolNames = (chatBodies[0]?.tools ?? []).map((t) => t.function.name);
    expect(sentToolNames).toContain('browser_act');
    expect(sentToolNames).toContain('browser_extract');
    expect(sentToolNames).toContain('browser_screenshot');
    expect(sentToolNames).not.toContain('browse_web');
    expect(sentToolNames).not.toContain('browser_scrape');
  });
});
