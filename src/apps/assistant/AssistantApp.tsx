import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Badge, Button, Icon, Input } from '@design/index';
import {
  AssistantGatewayError,
  fetchAssistantProviderStatus,
  streamAssistantChat,
  warmAssistantGateway,
  type AssistantApiMessage,
  type AssistantMode,
  type AssistantProviderStatus,
  type AssistantStreamMeta,
} from '@runtime/assistant/assistant-client';
import {
  ASSISTANT_TOOL_DEFINITIONS,
  buildSystemPrompt,
  executeAssistantTool,
  isToolConfirmationRequired,
} from '@runtime/assistant/assistant-tools';
import type { ToolboxSDK } from '@sdk/types';
import { useOptionalStore } from '../shared/useExternalStore';

const STORAGE_KEY = 'assistant_threads_v2';
const MAX_TOOL_ROUNDS = 8;

interface ToolTraceItem {
  id: string;
  name: string;
  argsPreview: string;
  status: 'running' | 'awaiting-confirmation' | 'done' | 'error' | 'denied';
  summary: string;
}

interface UiMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
  traces?: ToolTraceItem[];
  meta?: AssistantStreamMeta | null;
  streaming?: boolean;
}

interface AssistantThread {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  mode: AssistantMode;
  uiMessages: UiMessage[];
  apiMessages: AssistantApiMessage[];
}

interface PersistedThreadsState {
  activeThreadId: string;
  threads: AssistantThread[];
}

interface PendingConfirmation {
  toolCallId: string;
  toolName: string;
  argsText: string;
  resolve: (approved: boolean) => void;
}

const MODE_LABELS: Record<AssistantMode, string> = {
  auto: 'Auto',
  fast: 'Fast',
  reasoning: 'Reasoning',
  code: 'Code',
};

function createThread(mode: AssistantMode = 'auto'): AssistantThread {
  const now = Date.now();
  return {
    id: `thr-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    title: 'New Thread',
    createdAt: now,
    updatedAt: now,
    mode,
    uiMessages: [],
    apiMessages: [],
  };
}

function summarizeArgs(rawArgs: string): string {
  const compact = rawArgs.replace(/\s+/g, ' ').trim();
  if (!compact || compact === '{}') return '';
  return compact.length > 72 ? `${compact.slice(0, 69)}...` : compact;
}

function renderFormattedText(text: string): ReactNode {
  if (!text) return null;
  const parts: ReactNode[] = [];
  const fenceRe = /```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g;
  let lastIndex = 0;
  let idx = 0;
  let match: RegExpExecArray | null;

  const renderInline = (segment: string, keyPrefix: string) => {
    const inlineParts = segment.split(/(`[^`\n]+`)/g);
    return inlineParts.map((chunk, i) => {
      if (chunk.startsWith('`') && chunk.endsWith('`') && chunk.length >= 2) {
        return (
          <code key={`${keyPrefix}-c-${i}`} className="tb-assistant-inline-code">
            {chunk.slice(1, -1)}
          </code>
        );
      }
      return <span key={`${keyPrefix}-t-${i}`}>{chunk}</span>;
    });
  };

  while ((match = fenceRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      const before = text.slice(lastIndex, match.index);
      parts.push(
        <div key={`p-${idx++}`} style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
          {renderInline(before, `seg-${idx}`)}
        </div>,
      );
    }
    const lang = match[1]?.trim();
    const codeBody = match[2] ?? '';
    parts.push(
      <pre key={`code-${idx++}`} className="tb-assistant-code" aria-label={lang || 'Code snippet'}>
        <code>{codeBody.replace(/\n$/, '')}</code>
      </pre>,
    );
    lastIndex = fenceRe.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(
      <div key={`p-${idx++}`} style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
        {renderInline(text.slice(lastIndex), `seg-${idx}`)}
      </div>,
    );
  }

  return parts;
}

export default function AssistantApp({ sdk }: { sdk: ToolboxSDK }) {
  const authState = useOptionalStore(sdk.system?.auth?.store, {
    status: 'guest' as const,
    configured: false,
    user: null,
    error: null,
  });

  const [threadsState, setThreadsState] = useState<PersistedThreadsState>(() => {
    const initial = createThread();
    return { activeThreadId: initial.id, threads: [initial] };
  });
  const threadsStateRef = useRef(threadsState);
  threadsStateRef.current = threadsState;

  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [gatewayStatus, setGatewayStatus] = useState<AssistantProviderStatus | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmation | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const confirmRef = useRef<PendingConfirmation | null>(null);
  const feedEndRef = useRef<HTMLDivElement>(null);

  const activeThread = useMemo(
    () =>
      threadsState.threads.find((t) => t.id === threadsState.activeThreadId) ||
      threadsState.threads[0]!,
    [threadsState],
  );

  const commitThreads = useCallback(
    (updater: (prev: PersistedThreadsState) => PersistedThreadsState) => {
      const next = updater(threadsStateRef.current);
      threadsStateRef.current = next;
      setThreadsState(next);
      void sdk.storage.set(STORAGE_KEY, next).catch(() => {});
      return next;
    },
    [sdk.storage],
  );

  const updateThread = useCallback(
    (threadId: string, updater: (t: AssistantThread) => AssistantThread) => {
      commitThreads((prev) => ({
        ...prev,
        threads: prev.threads.map((t) => (t.id === threadId ? updater(t) : t)),
      }));
    },
    [commitThreads],
  );

  const refreshGatewayStatus = useCallback(async () => {
    const token = sdk.system?.auth?.getAccessToken() ?? null;
    const status = await fetchAssistantProviderStatus(token);
    setGatewayStatus(status);
    if (status.available) {
      warmAssistantGateway(token);
    }
  }, [sdk.system?.auth]);

  useEffect(() => {
    void refreshGatewayStatus();
  }, [authState.status, refreshGatewayStatus]);

  useEffect(() => {
    let mounted = true;
    void sdk.storage
      .get<PersistedThreadsState>(STORAGE_KEY)
      .then((saved) => {
        if (!mounted || !saved || !Array.isArray(saved.threads) || saved.threads.length === 0) {
          return;
        }
        const cleaned: PersistedThreadsState = {
          activeThreadId: saved.threads.some((t) => t.id === saved.activeThreadId)
            ? saved.activeThreadId
            : saved.threads[0]!.id,
          threads: saved.threads.map((t) => ({
            ...t,
            uiMessages: Array.isArray(t.uiMessages)
              ? t.uiMessages.map((m) => ({ ...m, streaming: false }))
              : [],
            apiMessages: Array.isArray(t.apiMessages) ? t.apiMessages : [],
          })),
        };
        threadsStateRef.current = cleaned;
        setThreadsState(cleaned);
      })
      .catch(() => {});

    return () => {
      mounted = false;
      abortRef.current?.abort();
      confirmRef.current?.resolve(false);
    };
  }, [sdk.storage]);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView?.({ block: 'end' });
  }, [activeThread.uiMessages.length, pendingConfirm]);

  const stopGeneration = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    if (confirmRef.current) {
      const pending = confirmRef.current;
      confirmRef.current = null;
      setPendingConfirm(null);
      pending.resolve(false);
    }
    busyRef.current = false;
    setBusy(false);
  }, []);

  const createNewThread = useCallback(() => {
    if (busyRef.current) stopGeneration();
    const fresh = createThread(activeThread.mode);
    commitThreads((prev) => ({
      activeThreadId: fresh.id,
      threads: [fresh, ...prev.threads].slice(0, 25),
    }));
  }, [activeThread.mode, commitThreads, stopGeneration]);

  const clearCurrentThread = useCallback(() => {
    if (busyRef.current) stopGeneration();
    updateThread(activeThread.id, (t) => ({
      ...t,
      title: 'New Thread',
      updatedAt: Date.now(),
      uiMessages: [],
      apiMessages: [],
    }));
  }, [activeThread.id, stopGeneration, updateThread]);

  const setThreadMode = useCallback(
    (mode: AssistantMode) => {
      updateThread(activeThread.id, (t) => ({ ...t, mode, updatedAt: Date.now() }));
    },
    [activeThread.id, updateThread],
  );

  const requestUserConfirmation = useCallback(
    (toolCallId: string, toolName: string, argsText: string): Promise<boolean> => {
      return new Promise<boolean>((resolve) => {
        const entry: PendingConfirmation = {
          toolCallId,
          toolName,
          argsText,
          resolve: (approved: boolean) => {
            confirmRef.current = null;
            setPendingConfirm(null);
            resolve(approved);
          },
        };
        confirmRef.current = entry;
        setPendingConfirm(entry);
      });
    },
    [],
  );

  const runPrompt = useCallback(
    async (rawText: string): Promise<{ ok: boolean; reply?: string; error?: string }> => {
      const prompt = rawText.trim();
      if (!prompt) return { ok: false, error: 'Prompt cannot be empty.' };
      if (busyRef.current) return { ok: false, error: 'Assistant is already responding.' };

      const threadId = activeThread.id;
      const now = Date.now();
      const userMsgId = `u-${now.toString(36)}`;
      const assistantMsgId = `a-${(now + 1).toString(36)}`;
      const controller = new AbortController();
      abortRef.current = controller;
      busyRef.current = true;
      setBusy(true);

      updateThread(threadId, (t) => ({
        ...t,
        title: t.uiMessages.length === 0 ? prompt.slice(0, 36) : t.title,
        updatedAt: now,
        uiMessages: [
          ...t.uiMessages,
          { id: userMsgId, role: 'user', text: prompt },
          { id: assistantMsgId, role: 'assistant', text: '', traces: [], streaming: true },
        ],
        apiMessages: [...t.apiMessages, { role: 'user', content: prompt }],
      }));

      let finalText = '';

      try {
        const token = sdk.system?.auth?.getAccessToken() ?? null;
        const turnId = `turn-${now.toString(36)}`;

        for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
          if (controller.signal.aborted) {
            throw new DOMException('Aborted by user', 'AbortError');
          }

          const currentThread = threadsStateRef.current.threads.find((t) => t.id === threadId);
          if (!currentThread) break;

          const requestMessages: AssistantApiMessage[] = [
            { role: 'system', content: buildSystemPrompt(sdk) },
            ...currentThread.apiMessages,
          ];

          let roundText = '';
          const streamRes = await streamAssistantChat({
            messages: requestMessages,
            tools: ASSISTANT_TOOL_DEFINITIONS,
            mode: currentThread.mode,
            turnId,
            accessToken: token,
            signal: controller.signal,
            onMeta: (meta) => {
              updateThread(threadId, (t) => ({
                ...t,
                uiMessages: t.uiMessages.map((m) =>
                  m.id === assistantMsgId ? { ...m, meta } : m,
                ),
              }));
            },
            onDelta: (delta) => {
              roundText += delta;
              updateThread(threadId, (t) => ({
                ...t,
                uiMessages: t.uiMessages.map((m) =>
                  m.id === assistantMsgId ? { ...m, text: `${m.text}${delta}` } : m,
                ),
              }));
            },
          });

          const textFromStream = streamRes.content || roundText;
          if (textFromStream) {
            finalText = textFromStream;
          }

          // No tool calls -> turn completed
          if (streamRes.toolCalls.length === 0) {
            updateThread(threadId, (t) => ({
              ...t,
              updatedAt: Date.now(),
              uiMessages: t.uiMessages.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      streaming: false,
                      meta: streamRes.providerMeta ?? m.meta,
                    }
                  : m,
              ),
              apiMessages: [
                ...t.apiMessages,
                { role: 'assistant', content: textFromStream || null },
              ],
            }));
            return { ok: true, reply: finalText };
          }

          // Record assistant message with requested tool calls in API history
          updateThread(threadId, (t) => ({
            ...t,
            apiMessages: [
              ...t.apiMessages,
              {
                role: 'assistant',
                content: textFromStream || null,
                tool_calls: streamRes.toolCalls,
              },
            ],
          }));

          // Execute each requested tool call (gating destructive / execution calls)
          const toolResponses: AssistantApiMessage[] = [];
          for (const tc of streamRes.toolCalls) {
            if (controller.signal.aborted) {
              throw new DOMException('Aborted by user', 'AbortError');
            }
            const toolName = tc.function.name;
            const argsPreview = summarizeArgs(tc.function.arguments);
            const needsConfirm = isToolConfirmationRequired(toolName);

            updateThread(threadId, (t) => ({
              ...t,
              uiMessages: t.uiMessages.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      traces: [
                        ...(m.traces ?? []),
                        {
                          id: tc.id,
                          name: toolName,
                          argsPreview,
                          status: needsConfirm ? 'awaiting-confirmation' : 'running',
                          summary: needsConfirm ? 'Awaiting approval' : 'Running',
                        },
                      ],
                    }
                  : m,
              ),
            }));

            let approved = true;
            if (needsConfirm) {
              approved = await requestUserConfirmation(tc.id, toolName, tc.function.arguments);
            }

            if (controller.signal.aborted) {
              throw new DOMException('Aborted by user', 'AbortError');
            }

            if (!approved) {
              updateThread(threadId, (t) => ({
                ...t,
                uiMessages: t.uiMessages.map((m) =>
                  m.id === assistantMsgId
                    ? {
                        ...m,
                        traces: (m.traces ?? []).map((tr) =>
                          tr.id === tc.id
                            ? { ...tr, status: 'denied', summary: 'Denied by user' }
                            : tr,
                        ),
                      }
                    : m,
                ),
              }));
              toolResponses.push({
                role: 'tool',
                tool_call_id: tc.id,
                name: toolName,
                content: JSON.stringify({
                  ok: false,
                  deniedByUser: true,
                  error: `User denied permission to run "${toolName}".`,
                }),
              });
              continue;
            }

            updateThread(threadId, (t) => ({
              ...t,
              uiMessages: t.uiMessages.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      traces: (m.traces ?? []).map((tr) =>
                        tr.id === tc.id ? { ...tr, status: 'running', summary: 'Running' } : tr,
                      ),
                    }
                  : m,
              ),
            }));

            const outcome = await executeAssistantTool(sdk, toolName, tc.function.arguments);
            updateThread(threadId, (t) => ({
              ...t,
              uiMessages: t.uiMessages.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      traces: (m.traces ?? []).map((tr) =>
                        tr.id === tc.id
                          ? {
                              ...tr,
                              status: outcome.ok ? 'done' : 'error',
                              summary: outcome.summary,
                            }
                          : tr,
                      ),
                    }
                  : m,
              ),
            }));

            toolResponses.push({
              role: 'tool',
              tool_call_id: tc.id,
              name: toolName,
              content: JSON.stringify(
                outcome.ok
                  ? { ok: true, data: outcome.data }
                  : { ok: false, error: outcome.error },
              ),
            });
          }

          updateThread(threadId, (t) => ({
            ...t,
            apiMessages: [...t.apiMessages, ...toolResponses],
          }));
        }

        // Loop exhausted without a final non-tool text turn
        updateThread(threadId, (t) => ({
          ...t,
          uiMessages: t.uiMessages.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  streaming: false,
                  text:
                    m.text ||
                    'Stopped after reaching the maximum number of consecutive tool steps for this turn.',
                }
              : m,
          ),
        }));
        return { ok: true, reply: finalText };
      } catch (err) {
        const aborted =
          (err instanceof DOMException && err.name === 'AbortError') ||
          (err instanceof Error && err.name === 'AbortError');
        if (aborted) {
          updateThread(threadId, (t) => ({
            ...t,
            updatedAt: Date.now(),
            uiMessages: t.uiMessages.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    streaming: false,
                    text: m.text ? `${m.text}\n\n[Stopped]` : 'Response stopped.',
                  }
                : m,
            ),
          }));
          return { ok: false, error: 'Stopped.' };
        }

        const errMsg =
          err instanceof AssistantGatewayError
            ? err.message
            : err instanceof Error
              ? err.message
              : 'Assistant request failed.';

        const errorUiMessage: UiMessage = {
          id: `err-${Date.now().toString(36)}`,
          role: 'error',
          text: errMsg,
        };
        updateThread(threadId, (t) => ({
          ...t,
          updatedAt: Date.now(),
          uiMessages: [
            ...t.uiMessages
              .filter((m) => !(m.id === assistantMsgId && !m.text && !(m.traces?.length)))
              .map((m): UiMessage => (m.id === assistantMsgId ? { ...m, streaming: false } : m)),
            errorUiMessage,
          ],
        }));
        return { ok: false, error: errMsg };
      } finally {
        abortRef.current = null;
        busyRef.current = false;
        setBusy(false);
      }
    },
    [activeThread.id, requestUserConfirmation, sdk, updateThread],
  );

  const menuActionRef = useRef<(actionId: string) => void>(() => {});
  menuActionRef.current = (actionId: string) => {
    if (actionId === 'ast:new-thread') {
      createNewThread();
    } else if (actionId === 'ast:clear-thread') {
      clearCurrentThread();
    } else if (actionId === 'ast:mode-auto') {
      setThreadMode('auto');
    } else if (actionId === 'ast:mode-fast') {
      setThreadMode('fast');
    } else if (actionId === 'ast:mode-reasoning') {
      setThreadMode('reasoning');
    } else if (actionId === 'ast:mode-code') {
      setThreadMode('code');
    }
  };

  useEffect(() => {
    void sdk.menus
      .setMenus([
        {
          id: 'thread',
          label: 'Thread',
          items: [
            { id: 'ast:new-thread', label: 'New Thread' },
            { id: 'ast:clear-thread', label: 'Clear Current Thread', separator: true },
          ],
        },
        {
          id: 'mode',
          label: 'Mode',
          items: [
            { id: 'ast:mode-auto', label: 'Auto' },
            { id: 'ast:mode-fast', label: 'Fast' },
            { id: 'ast:mode-reasoning', label: 'Reasoning' },
            { id: 'ast:mode-code', label: 'Code' },
          ],
        },
      ])
      .catch(() => {});

    const offMenu = sdk.menus.onAction((actionId) => {
      menuActionRef.current(actionId);
    });

    const offIntent = sdk.intents.onHandle('ask-assistant', async (payload) => {
      const prompt =
        typeof payload === 'string'
          ? payload
          : payload && typeof payload === 'object' && typeof (payload as { prompt?: unknown }).prompt === 'string'
            ? (payload as { prompt: string }).prompt
            : '';
      if (!prompt.trim()) return { ok: false, error: 'Empty prompt.' };
      return runPrompt(prompt);
    });

    sdk.lifecycle.ready();
    return () => {
      offMenu();
      offIntent();
    };
  }, [runPrompt, sdk]);

  const submit = async () => {
    const clean = input.trim();
    if (!clean || busyRef.current) return;
    setInput('');
    await runPrompt(clean);
  };

  const statusBadgeText = gatewayStatus
    ? gatewayStatus.available
      ? 'Gateway Ready'
      : 'No Provider Keys'
    : 'Checking Gateway';

  return (
    <div className="tb-app">
      <div className="tb-assistant-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Icon name="assistant" size={14} />
          <select
            aria-label="Assistant thread selector"
            className="tb-assistant-thread-select"
            value={activeThread.id}
            onChange={(e) => {
              if (busyRef.current) stopGeneration();
              const targetId = e.target.value;
              commitThreads((prev) => ({ ...prev, activeThreadId: targetId }));
            }}
          >
            {threadsState.threads.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
          <Button
            size="sm"
            variant="ghost"
            iconOnly
            onClick={createNewThread}
            aria-label="New Thread"
            title="New Thread"
          >
            <Icon name="plus" size={13} />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            iconOnly
            onClick={clearCurrentThread}
            aria-label="Clear Thread"
            title="Clear Current Thread"
          >
            <Icon name="trash" size={13} />
          </Button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <div className="tb-assistant-modes" role="group" aria-label="Response mode">
            {(['auto', 'fast', 'reasoning', 'code'] as AssistantMode[]).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={activeThread.mode === m}
                className={`tb-assistant-mode-btn${activeThread.mode === m ? ' is-active' : ''}`}
                onClick={() => setThreadMode(m)}
              >
                {MODE_LABELS[m]}
              </button>
            ))}
          </div>
          <Badge>{statusBadgeText}</Badge>
        </div>
      </div>

      {gatewayStatus && !gatewayStatus.available ? (
        <div className="tb-assistant-banner" role="status">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--tb-text-secondary)' }}>
            <Icon name="info" size={14} />
            <span>
              {gatewayStatus.error
                ? gatewayStatus.error
                : 'No server AI provider API key is configured. Add a provider key in server environment variables and sign in to stream responses.'}
            </span>
          </div>
          <Button
            size="sm"
            onClick={() => {
              void sdk.system?.launchApp?.('com.toolbox.settings', { section: 'account' });
            }}
          >
            Account
          </Button>
        </div>
      ) : null}

      <div className="tb-assistant-feed" aria-label="Assistant messages">
        {activeThread.uiMessages.length === 0 ? (
          <div className="tb-app-empty">
            <Icon name="assistant" size={22} />
            <div style={{ fontWeight: 500, color: 'var(--tb-text)' }}>Toolbox Assistant</div>
            <div style={{ maxWidth: 340, fontSize: 12 }}>
              Streams responses from the Toolbox AI gateway and executes real, permission-checked actions across your workspace, Store, Settings, and Remote Linux environment.
            </div>
          </div>
        ) : null}

        {activeThread.uiMessages.map((msg) => (
          <div
            key={msg.id}
            className={`tb-assistant-msg ${
              msg.role === 'user'
                ? 'is-user'
                : msg.role === 'error'
                  ? 'is-error'
                  : 'is-assistant'
            }`}
          >
            {msg.traces && msg.traces.length > 0 ? (
              <div className="tb-assistant-traces" aria-label="Tool calls">
                {msg.traces.map((tr) => (
                  <div key={tr.id} className="tb-assistant-trace">
                    <Icon
                      name={
                        tr.status === 'done'
                          ? 'check'
                          : tr.status === 'error' || tr.status === 'denied'
                            ? 'alert'
                            : 'terminal'
                      }
                      size={12}
                    />
                    <span className="tb-assistant-trace-name">{tr.name}</span>
                    {tr.argsPreview ? (
                      <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--tb-text-muted)' }}>
                        {tr.argsPreview}
                      </span>
                    ) : (
                      <span style={{ flex: 1 }} />
                    )}
                    <Badge>{tr.summary}</Badge>
                  </div>
                ))}
              </div>
            ) : null}

            {msg.role === 'error' ? (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Icon name="alert" size={14} />
                  <span>{msg.text}</span>
                </div>
                {/sign in/i.test(msg.text) ? (
                  <Button
                    size="sm"
                    onClick={() => {
                      void sdk.system?.launchApp?.('com.toolbox.settings', { section: 'account' });
                    }}
                  >
                    Open Settings
                  </Button>
                ) : null}
              </div>
            ) : msg.text ? (
              renderFormattedText(msg.text)
            ) : msg.streaming ? (
              <span style={{ color: 'var(--tb-text-muted)' }}>Streaming response...</span>
            ) : null}

            {msg.meta ? (
              <div className="tb-assistant-meta">
                <span>
                  {msg.meta.label} · {msg.meta.model}
                </span>
                {typeof msg.meta.firstTokenMs === 'number' ? (
                  <span className="tb-num">{msg.meta.firstTokenMs}ms</span>
                ) : null}
              </div>
            ) : null}
          </div>
        ))}
        <div ref={feedEndRef} />
      </div>

      {pendingConfirm ? (
        <div className="tb-assistant-confirm" role="alertdialog" aria-label="Confirm Assistant action">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
            <Icon name="shield" size={14} />
            <span>Confirm Action: {pendingConfirm.toolName}</span>
          </div>
          <pre className="tb-assistant-code" style={{ maxHeight: 110 }}>
            <code>{pendingConfirm.argsText}</code>
          </pre>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
            <Button size="sm" onClick={() => pendingConfirm.resolve(false)}>
              Deny
            </Button>
            <Button size="sm" variant="primary" onClick={() => pendingConfirm.resolve(true)}>
              Approve
            </Button>
          </div>
        </div>
      ) : null}

      <div className="tb-app-toolbar" style={{ borderTop: '1px solid var(--tb-border)', borderBottom: 'none' }}>
        <Input
          placeholder="Ask Assistant to inspect files, manage windows, or run approved commands..."
          aria-label="Assistant prompt input"
          value={input}
          disabled={busy}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void submit();
          }}
          style={{ flex: 1 }}
        />
        {busy ? (
          <Button variant="danger" iconOnly aria-label="Stop" title="Stop streaming" onClick={stopGeneration}>
            <Icon name="stop" size={14} />
          </Button>
        ) : (
          <Button variant="primary" iconOnly aria-label="Send" title="Send message (Enter)" onClick={() => void submit()}>
            <Icon name="send" size={14} />
          </Button>
        )}
      </div>
    </div>
  );
}
