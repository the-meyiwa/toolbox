import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
} from 'react';
import { Button, Icon } from '@design/index';
import {
  AssistantGatewayError,
  fetchAssistantProviderStatus,
  streamAssistantChat,
  warmAssistantGateway,
  type AssistantApiMessage,
  type AssistantMessageContentPart,
  type AssistantProviderStatus,
  type AssistantStreamMeta,
} from '@runtime/assistant/assistant-client';
import {
  ASSISTANT_TOOL_DEFINITIONS,
  buildSystemPrompt,
  executeAssistantTool,
  isToolConfirmationRequired,
  type AssistantInlineCard,
} from '@runtime/assistant/assistant-tools';
import {
  isVoiceInputSupported,
  RebirthVoiceInputSession,
  speakAssistantText,
  stopAssistantSpeech,
  type VoiceInputState,
} from '@runtime/assistant/voice-client';
import type { ToolboxSDK } from '@sdk/types';
import { useOptionalStore } from '../shared/useExternalStore';
import { AssistantInlineCardView, AssistantMarkdown } from './AssistantRenderer';
import './assistant.css';

const STORAGE_KEY = 'assistant_threads_v3';
const LEGACY_STORAGE_KEY = 'assistant_threads_v2';
const MAX_TOOL_ROUNDS = 8;
const MAX_ATTACHMENTS = 5;
const MAX_TEXT_ATTACHMENT_CHARS = 12_000;

interface ToolTraceItem {
  id: string;
  name: string;
  argsPreview: string;
  status: 'running' | 'awaiting-confirmation' | 'done' | 'error' | 'denied';
  summary: string;
}

interface PendingAttachment {
  id: string;
  name: string;
  mimeType: string;
  kind: 'image' | 'text';
  dataUrl?: string;
  textContent?: string;
}

interface UiMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
  thinking?: string;
  thinkingSeconds?: number;
  traces?: ToolTraceItem[];
  cards?: AssistantInlineCard[];
  attachments?: Array<{ name: string; kind: 'image' | 'text'; dataUrl?: string }>;
  meta?: AssistantStreamMeta | null;
  streaming?: boolean;
}

interface AssistantThread {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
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

const STARTER_PROMPTS: Array<{ text: string; icon: 'layers' | 'monitor' | 'play' | 'folder' }> = [
  { text: 'Draw an architecture diagram', icon: 'layers' },
  { text: 'Chart sorting time complexities', icon: 'monitor' },
  { text: 'Build an interactive timer', icon: 'play' },
  { text: 'Inspect my workspace', icon: 'folder' },
];

function groupThreadsByDate(threads: AssistantThread[]): Array<{ label: string; items: AssistantThread[] }> {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86_400_000;
  const startOfWeek = startOfToday - 7 * 86_400_000;
  const buckets: Record<string, AssistantThread[]> = {
    Today: [],
    Yesterday: [],
    'Previous 7 days': [],
    Older: [],
  };
  for (const t of threads) {
    const ts = t.updatedAt || t.createdAt || 0;
    if (ts >= startOfToday) buckets.Today!.push(t);
    else if (ts >= startOfYesterday) buckets.Yesterday!.push(t);
    else if (ts >= startOfWeek) buckets['Previous 7 days']!.push(t);
    else buckets.Older!.push(t);
  }
  return Object.entries(buckets)
    .filter(([, items]) => items.length > 0)
    .map(([label, items]) => ({ label, items }));
}

function createThread(): AssistantThread {
  const now = Date.now();
  return {
    id: `thr-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    title: 'New Thread',
    createdAt: now,
    updatedAt: now,
    uiMessages: [],
    apiMessages: [],
  };
}

function summarizeArgs(rawArgs: string): string {
  const compact = rawArgs.replace(/\s+/g, ' ').trim();
  if (!compact || compact === '{}') return '';
  return compact.length > 72 ? `${compact.slice(0, 69)}...` : compact;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Failed to read file.'));
    reader.readAsText(file);
  });
}

function buildApiUserContent(
  prompt: string,
  attachments: PendingAttachment[],
): string | AssistantMessageContentPart[] {
  if (attachments.length === 0) return prompt;
  const textBlocks: string[] = [];
  if (prompt) textBlocks.push(prompt);
  const imageParts: AssistantMessageContentPart[] = [];
  for (const att of attachments) {
    if (att.kind === 'image' && att.dataUrl) {
      imageParts.push({ type: 'image_url', image_url: { url: att.dataUrl } });
    } else if (att.kind === 'text' && att.textContent) {
      textBlocks.push(`\n[Attached file: ${att.name}]\n\`\`\`\n${att.textContent.slice(0, MAX_TEXT_ATTACHMENT_CHARS)}\n\`\`\``);
    }
  }
  const combinedText = textBlocks.join('\n').trim() || 'Analyze the attached files.';
  if (imageParts.length === 0) return combinedText;
  return [{ type: 'text', text: combinedText }, ...imageParts];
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

  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window === 'undefined' ? true : window.innerWidth >= 820,
  );
  const [threadSearch, setThreadSearch] = useState('');
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [gatewayStatus, setGatewayStatus] = useState<AssistantProviderStatus | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmation | null>(null);
  const [voiceState, setVoiceState] = useState<VoiceInputState>('idle');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [showJump, setShowJump] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const confirmRef = useRef<PendingConfirmation | null>(null);
  const feedRef = useRef<HTMLDivElement>(null);
  const feedEndRef = useRef<HTMLDivElement>(null);
  const pinnedBottomRef = useRef(true);
  const composerRef = useRef<HTMLFormElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const voiceSessionRef = useRef<RebirthVoiceInputSession | null>(null);
  const preVoiceDraftRef = useRef('');

  const voiceSupported = useMemo(() => isVoiceInputSupported(), []);

  const activeThread = useMemo(
    () =>
      threadsState.threads.find((t) => t.id === threadsState.activeThreadId) ||
      threadsState.threads[0]!,
    [threadsState],
  );

  const filteredThreads = useMemo(() => {
    const q = threadSearch.trim().toLowerCase();
    if (!q) return threadsState.threads;
    return threadsState.threads.filter((t) => t.title.toLowerCase().includes(q));
  }, [threadSearch, threadsState.threads]);

  const groupedThreads = useMemo(() => groupThreadsByDate(filteredThreads), [filteredThreads]);
  const initialLaunchPromptRanRef = useRef(false);

  const getFreshToken = useCallback(async (): Promise<string | null> => {
    const auth = sdk.system?.auth;
    if (!auth) return null;
    if (typeof auth.ensureValidAccessToken === 'function') {
      return auth.ensureValidAccessToken(false);
    }
    return auth.getAccessToken();
  }, [sdk.system?.auth]);

  const forceRefreshToken = useCallback(async (): Promise<string | null> => {
    const auth = sdk.system?.auth;
    if (!auth) return null;
    if (typeof auth.ensureValidAccessToken === 'function') {
      return auth.ensureValidAccessToken(true);
    }
    return auth.getAccessToken();
  }, [sdk.system?.auth]);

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
    const token = await getFreshToken();
    const status = await fetchAssistantProviderStatus(token);
    setGatewayStatus(status);
    if (status.available) {
      warmAssistantGateway(token);
    }
  }, [getFreshToken]);

  useEffect(() => {
    void refreshGatewayStatus();
  }, [authState.status, refreshGatewayStatus]);

  useEffect(() => {
    let mounted = true;
    void (async () => {
      const saved =
        (await sdk.storage.get<PersistedThreadsState>(STORAGE_KEY).catch(() => null)) ||
        (await sdk.storage.get<PersistedThreadsState>(LEGACY_STORAGE_KEY).catch(() => null));
      if (!mounted || !saved || !Array.isArray(saved.threads) || saved.threads.length === 0) {
        return;
      }
      const cleaned: PersistedThreadsState = {
        activeThreadId: saved.threads.some((t) => t.id === saved.activeThreadId)
          ? saved.activeThreadId
          : saved.threads[0]!.id,
        threads: saved.threads.map((t) => ({
          id: t.id,
          title: t.title || 'New Thread',
          createdAt: t.createdAt || Date.now(),
          updatedAt: t.updatedAt || Date.now(),
          uiMessages: Array.isArray(t.uiMessages)
            ? t.uiMessages.map((m) => ({ ...m, streaming: false }))
            : [],
          apiMessages: Array.isArray(t.apiMessages) ? t.apiMessages : [],
        })),
      };
      threadsStateRef.current = cleaned;
      setThreadsState(cleaned);
    })();

    return () => {
      mounted = false;
      abortRef.current?.abort();
      confirmRef.current?.resolve(false);
      voiceSessionRef.current?.cancel();
      stopAssistantSpeech();
    };
  }, [sdk.storage]);

  // Auto-grow textarea height smoothly
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(180, Math.max(24, ta.scrollHeight))}px`;
  }, [input]);

  // Keep scrolled to bottom during streaming unless user scrolled up
  const lastMsg = activeThread.uiMessages[activeThread.uiMessages.length - 1];
  const scrollSignal = `${activeThread.uiMessages.length}:${lastMsg?.text.length ?? 0}:${lastMsg?.cards?.length ?? 0}:${lastMsg?.traces?.length ?? 0}:${pendingConfirm?.toolCallId ?? ''}`;

  useEffect(() => {
    if (!pinnedBottomRef.current) return;
    feedEndRef.current?.scrollIntoView?.({ block: 'end' });
  }, [scrollSignal]);

  const handleFeedScroll = useCallback(() => {
    const el = feedRef.current;
    if (!el) return;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const isNearBottom = distFromBottom < 72;
    pinnedBottomRef.current = isNearBottom;
    setShowJump(!isNearBottom && activeThread.uiMessages.length > 0);
  }, [activeThread.uiMessages.length]);

  const jumpToBottom = useCallback(() => {
    pinnedBottomRef.current = true;
    setShowJump(false);
    feedEndRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' });
  }, []);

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
    const fresh = createThread();
    commitThreads((prev) => ({
      activeThreadId: fresh.id,
      threads: [fresh, ...prev.threads].slice(0, 30),
    }));
  }, [commitThreads, stopGeneration]);

  const deleteThread = useCallback(
    (targetId: string) => {
      if (targetId === threadsStateRef.current.activeThreadId && busyRef.current) {
        stopGeneration();
      }
      commitThreads((prev) => {
        const remaining = prev.threads.filter((t) => t.id !== targetId);
        if (remaining.length === 0) {
          const fresh = createThread();
          return { activeThreadId: fresh.id, threads: [fresh] };
        }
        return {
          activeThreadId:
            prev.activeThreadId === targetId ? remaining[0]!.id : prev.activeThreadId,
          threads: remaining,
        };
      });
    },
    [commitThreads, stopGeneration],
  );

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

  const addFilesAsAttachments = useCallback(async (files: FileList | File[]) => {
    const list = Array.from(files).slice(0, MAX_ATTACHMENTS);
    const created: PendingAttachment[] = [];
    for (const file of list) {
      const id = `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      if (file.type.startsWith('image/')) {
        const dataUrl = await readFileAsDataUrl(file).catch(() => '');
        if (dataUrl) {
          created.push({ id, name: file.name, mimeType: file.type, kind: 'image', dataUrl });
        }
      } else {
        const textContent = await readFileAsText(file).catch(() => '');
        if (textContent) {
          created.push({
            id,
            name: file.name,
            mimeType: file.type || 'text/plain',
            kind: 'text',
            textContent: textContent.slice(0, MAX_TEXT_ATTACHMENT_CHARS),
          });
        }
      }
    }
    if (created.length > 0) {
      setAttachments((prev) => [...prev, ...created].slice(0, MAX_ATTACHMENTS));
    }
  }, []);

  const runPrompt = useCallback(
    async (
      rawText: string,
      opts?: { attachments?: PendingAttachment[]; truncateBeforeMsgId?: string },
    ): Promise<{ ok: boolean; reply?: string; error?: string }> => {
      const prompt = rawText.trim();
      const attList = opts?.attachments ?? [];
      if (!prompt && attList.length === 0) {
        return { ok: false, error: 'Prompt cannot be empty.' };
      }
      if (busyRef.current) return { ok: false, error: 'Assistant is already responding.' };

      const threadId = threadsStateRef.current.activeThreadId;
      const startThread = threadsStateRef.current.threads.find((t) => t.id === threadId);
      if (!startThread) return { ok: false, error: 'No active thread.' };

      // Snapshot apiMessages so we can cleanly roll back on abort/error without dangling tool_calls
      let baseApiMessages = [...startThread.apiMessages];
      let baseUiMessages = [...startThread.uiMessages];

      if (opts?.truncateBeforeMsgId) {
        const idx = baseUiMessages.findIndex((m) => m.id === opts.truncateBeforeMsgId);
        if (idx >= 0) {
          const keptUserCount = baseUiMessages
            .slice(0, idx)
            .filter((m) => m.role === 'user').length;
          baseUiMessages = baseUiMessages.slice(0, idx);
          // Reconstruct apiMessages up to keptUserCount user turns
          let seenUsers = 0;
          let cutApiIdx = 0;
          for (let i = 0; i < baseApiMessages.length; i++) {
            if (baseApiMessages[i]!.role === 'user') {
              if (seenUsers >= keptUserCount) break;
              seenUsers += 1;
            }
            cutApiIdx = i + 1;
          }
          baseApiMessages = keptUserCount === 0 ? [] : baseApiMessages.slice(0, cutApiIdx);
        }
      }

      const now = Date.now();
      const userMsgId = `u-${now.toString(36)}`;
      const assistantMsgId = `a-${(now + 1).toString(36)}`;
      const controller = new AbortController();
      abortRef.current = controller;
      busyRef.current = true;
      setBusy(true);
      pinnedBottomRef.current = true;

      const userApiContent = buildApiUserContent(prompt, attList);
      const displayPrompt = prompt || `Attached ${attList.map((a) => a.name).join(', ')}`;

      const committedApiPrefix = [...baseApiMessages, { role: 'user' as const, content: userApiContent }];
      let workingApiMessages: AssistantApiMessage[] = [...committedApiPrefix];

      updateThread(threadId, (t) => ({
        ...t,
        title: baseUiMessages.length === 0 ? displayPrompt.slice(0, 40) : t.title,
        updatedAt: now,
        uiMessages: [
          ...baseUiMessages,
          {
            id: userMsgId,
            role: 'user',
            text: displayPrompt,
            attachments: attList.map((a) => ({ name: a.name, kind: a.kind, dataUrl: a.dataUrl })),
          },
          {
            id: assistantMsgId,
            role: 'assistant',
            text: '',
            thinking: '',
            traces: [],
            cards: [],
            streaming: true,
          },
        ],
        apiMessages: workingApiMessages,
      }));

      let accumulatedReply = '';
      const thinkingStartRef = { at: 0 };

      try {
        const token = await getFreshToken();
        const turnId = `turn-${now.toString(36)}`;

        for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
          if (controller.signal.aborted) {
            throw new DOMException('Aborted by user', 'AbortError');
          }

          const requestMessages: AssistantApiMessage[] = [
            { role: 'system', content: buildSystemPrompt(sdk) },
            ...workingApiMessages,
          ];

          let roundText = '';
          const needsSeparator = accumulatedReply.trim().length > 0;
          let insertedSeparator = false;

          const streamRes = await streamAssistantChat({
            messages: requestMessages,
            tools: ASSISTANT_TOOL_DEFINITIONS,
            turnId,
            accessToken: token,
            refreshAccessToken: forceRefreshToken,
            signal: controller.signal,
            onMeta: (meta) => {
              updateThread(threadId, (t) => ({
                ...t,
                uiMessages: t.uiMessages.map((m) =>
                  m.id === assistantMsgId ? { ...m, meta } : m,
                ),
              }));
            },
            onThinking: (chunk) => {
              if (!thinkingStartRef.at) thinkingStartRef.at = Date.now();
              const secs = Math.max(1, Math.round((Date.now() - thinkingStartRef.at) / 1000));
              updateThread(threadId, (t) => ({
                ...t,
                uiMessages: t.uiMessages.map((m) =>
                  m.id === assistantMsgId
                    ? { ...m, thinking: `${m.thinking ?? ''}${chunk}`, thinkingSeconds: secs }
                    : m,
                ),
              }));
            },
            onDelta: (delta) => {
              let chunkToAppend = delta;
              if (needsSeparator && !insertedSeparator) {
                insertedSeparator = true;
                chunkToAppend = `\n\n${delta}`;
              }
              roundText += delta;
              accumulatedReply += chunkToAppend;
              updateThread(threadId, (t) => ({
                ...t,
                uiMessages: t.uiMessages.map((m) =>
                  m.id === assistantMsgId ? { ...m, text: `${m.text}${chunkToAppend}` } : m,
                ),
              }));
            },
          });

          const textFromStream = streamRes.content || roundText;

          if (streamRes.toolCalls.length === 0) {
            workingApiMessages = [
              ...workingApiMessages,
              { role: 'assistant', content: textFromStream || null },
            ];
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
              apiMessages: workingApiMessages,
            }));
            return { ok: true, reply: accumulatedReply || textFromStream };
          }

          // Execute each requested tool call before committing the assistant+tool pair atomically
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
                      cards: outcome.card ? [...(m.cards ?? []), outcome.card] : m.cards,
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

          // Commit the complete assistant(tool_calls) + all matching tool responses atomically
          workingApiMessages = [
            ...workingApiMessages,
            {
              role: 'assistant',
              content: textFromStream || null,
              tool_calls: streamRes.toolCalls,
            },
            ...toolResponses,
          ];
          updateThread(threadId, (t) => ({
            ...t,
            apiMessages: workingApiMessages,
          }));
        }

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
        return { ok: true, reply: accumulatedReply };
      } catch (err) {
        const aborted =
          (err instanceof DOMException && err.name === 'AbortError') ||
          (err instanceof Error && err.name === 'AbortError');
        if (aborted) {
          updateThread(threadId, (t) => ({
            ...t,
            updatedAt: Date.now(),
            apiMessages: baseApiMessages,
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
          apiMessages: baseApiMessages,
          uiMessages: [
            ...t.uiMessages
              .filter((m) => !(m.id === assistantMsgId && !m.text && !(m.traces?.length) && !(m.cards?.length)))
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
    [forceRefreshToken, getFreshToken, requestUserConfirmation, sdk, updateThread],
  );

  const runPromptRef = useRef(runPrompt);
  runPromptRef.current = runPrompt;

  const menuActionRef = useRef<(actionId: string) => void>(() => {});
  menuActionRef.current = (actionId: string) => {
    if (actionId === 'ast:new-thread') {
      createNewThread();
    } else if (actionId === 'ast:clear-thread') {
      clearCurrentThread();
    } else if (actionId === 'ast:toggle-sidebar') {
      setSidebarOpen((v) => !v);
    }
  };

  // Register TopBar menus & intent once (no mode menu, no re-registration on thread switch)
  useEffect(() => {
    void sdk.menus
      .setMenus([
        {
          id: 'thread',
          label: 'Thread',
          items: [
            { id: 'ast:new-thread', label: 'New Thread' },
            { id: 'ast:toggle-sidebar', label: 'Toggle History Sidebar' },
            { id: 'ast:clear-thread', label: 'Clear Current Thread', separator: true },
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
          : payload &&
              typeof payload === 'object' &&
              typeof (payload as { prompt?: unknown }).prompt === 'string'
            ? (payload as { prompt: string }).prompt
            : '';
      if (!prompt.trim()) return { ok: false, error: 'Empty prompt.' };
      return runPromptRef.current(prompt);
    });

    sdk.lifecycle.ready();
    return () => {
      offMenu();
      offIntent();
    };
  }, [sdk]);

  const submit = useCallback(async () => {
    const clean = input.trim();
    if ((!clean && attachments.length === 0) || busyRef.current) return;
    if (voiceSessionRef.current && voiceSessionRef.current.getState() !== 'idle') {
      voiceSessionRef.current.cancel();
      voiceSessionRef.current = null;
      composerRef.current?.style.removeProperty('--mic-level');
    }
    const currentAttachments = [...attachments];
    setInput('');
    setAttachments([]);
    await runPrompt(clean, { attachments: currentAttachments });
  }, [attachments, input, runPrompt]);

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submit();
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = e.clipboardData?.files;
    if (files && files.length > 0) {
      e.preventDefault();
      void addFilesAsAttachments(files);
    }
  };

  const handleDrop = (e: DragEvent<HTMLFormElement>) => {
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      e.preventDefault();
      void addFilesAsAttachments(e.dataTransfer.files);
    }
  };

  const toggleVoiceInput = useCallback(async () => {
    setVoiceError(null);
    if (voiceState === 'transcribing') {
      voiceSessionRef.current?.cancel();
      voiceSessionRef.current = null;
      composerRef.current?.style.removeProperty('--mic-level');
      setVoiceState('idle');
      return;
    }

    if (voiceState === 'listening') {
      const session = voiceSessionRef.current;
      if (session) {
        const transcript = await session.stop();
        voiceSessionRef.current = null;
        composerRef.current?.style.removeProperty('--mic-level');
        if (transcript) {
          const prefix = preVoiceDraftRef.current.trim();
          setInput(prefix ? `${prefix} ${transcript}` : transcript);
          textareaRef.current?.focus();
        }
      }
      return;
    }

    preVoiceDraftRef.current = input;
    const session = new RebirthVoiceInputSession({
      getAccessToken: getFreshToken,
      onLevel: (level) => {
        composerRef.current?.style.setProperty('--mic-level', level.toFixed(3));
      },
      onInterim: (interim) => {
        const prefix = preVoiceDraftRef.current.trim();
        setInput(prefix ? `${prefix} ${interim}` : interim);
      },
      onComplete: (transcript) => {
        voiceSessionRef.current = null;
        composerRef.current?.style.removeProperty('--mic-level');
        if (transcript) {
          const prefix = preVoiceDraftRef.current.trim();
          setInput(prefix ? `${prefix} ${transcript}` : transcript);
          textareaRef.current?.focus();
        }
      },
      onStateChange: (next) => {
        setVoiceState(next);
        if (next !== 'listening') {
          composerRef.current?.style.removeProperty('--mic-level');
        }
      },
    });
    voiceSessionRef.current = session;
    try {
      await session.start();
    } catch (err) {
      voiceSessionRef.current = null;
      setVoiceState('idle');
      composerRef.current?.style.removeProperty('--mic-level');
      setVoiceError(err instanceof Error ? err.message : 'Microphone access failed.');
    }
  }, [getFreshToken, input, voiceState]);

  const handleToggleSpeak = useCallback(
    (msg: UiMessage) => {
      if (speakingMsgId === msg.id) {
        stopAssistantSpeech();
        setSpeakingMsgId(null);
        return;
      }
      setSpeakingMsgId(msg.id);
      void speakAssistantText(msg.text, {
        getAccessToken: getFreshToken,
        onEnd: () => setSpeakingMsgId((cur) => (cur === msg.id ? null : cur)),
      });
    },
    [getFreshToken, speakingMsgId],
  );

  const handleCopyMessage = useCallback((msg: UiMessage) => {
    void navigator.clipboard?.writeText(msg.text);
    setCopiedMsgId(msg.id);
    setTimeout(() => setCopiedMsgId((cur) => (cur === msg.id ? null : cur)), 1400);
  }, []);

  const handleRegenerate = useCallback(
    (assistantMsgId: string) => {
      if (busyRef.current) return;
      const msgs = activeThread.uiMessages;
      const idx = msgs.findIndex((m) => m.id === assistantMsgId);
      if (idx <= 0) return;
      for (let i = idx - 1; i >= 0; i--) {
        if (msgs[i]!.role === 'user') {
          void runPrompt(msgs[i]!.text, { truncateBeforeMsgId: msgs[i]!.id });
          return;
        }
      }
    },
    [activeThread.uiMessages, runPrompt],
  );

  // Auto-submit prompt if launched with launchArgs.prompt (e.g. from Standard Home command bar)
  useEffect(() => {
    const p = typeof sdk.app.launchArgs?.prompt === 'string' ? sdk.app.launchArgs.prompt.trim() : '';
    if (p && !initialLaunchPromptRanRef.current && !busyRef.current) {
      initialLaunchPromptRanRef.current = true;
      void runPrompt(p);
    }
  }, [sdk.app.launchArgs?.prompt, runPrompt]);

  return (
    <div className="tb-ast-shell" data-side={sidebarOpen ? 'open' : 'closed'}>
      <div className="tb-ast-body">
        <aside className="tb-ast-sidebar" aria-label="Conversations">
          <div className="tb-ast-sidebar-head">
            <div className="tb-ast-sidebar-head-row">
              <button
                type="button"
                className="tb-ast-newchat-btn"
                onClick={() => {
                  createNewThread();
                  if (typeof window !== 'undefined' && window.innerWidth < 820) setSidebarOpen(false);
                }}
                aria-label="New Thread"
              >
                <Icon name="edit" size={15} />
                <span>New chat</span>
              </button>
              <button
                type="button"
                className="tb-ast-icon-btn"
                onClick={() => setSidebarOpen(false)}
                aria-label="Hide conversations"
                title="Hide chats"
              >
                <Icon name="sidebar" size={16} />
              </button>
            </div>
            <label className="tb-ast-sidebar-search-wrap">
              <Icon name="search" size={14} />
              <input
                type="search"
                className="tb-ast-sidebar-search"
                placeholder="Search chats"
                aria-label="Search conversations"
                value={threadSearch}
                onChange={(e) => setThreadSearch(e.target.value)}
              />
            </label>
          </div>
          <nav className="tb-ast-thread-list" aria-label="Conversation history">
            {groupedThreads.length === 0 ? (
              <div className="tb-ast-convs-empty">No matching chats.</div>
            ) : (
              groupedThreads.map((group) => (
                <div key={group.label} className="tb-ast-thread-group">
                  <div className="tb-ast-convs-h">{group.label}</div>
                  {group.items.map((t) => (
                    <div
                      key={t.id}
                      className={`tb-ast-thread-item${t.id === activeThread.id ? ' is-active' : ''}`}
                      onClick={() => {
                        if (busyRef.current) stopGeneration();
                        commitThreads((prev) => ({ ...prev, activeThreadId: t.id }));
                        if (typeof window !== 'undefined' && window.innerWidth < 820) {
                          setSidebarOpen(false);
                        }
                      }}
                    >
                      <span className="tb-ast-thread-title">{t.title}</span>
                      <button
                        type="button"
                        className="tb-ast-thread-del"
                        aria-label={`Delete ${t.title}`}
                        title="Delete chat"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteThread(t.id);
                        }}
                      >
                        <Icon name="close" size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              ))
            )}
          </nav>
        </aside>

        <div
          className="tb-ast-scrim"
          aria-hidden="true"
          onClick={() => setSidebarOpen(false)}
        />

        <div className="tb-ast-main">
          <header className="tb-ast-top">
            {!sidebarOpen ? (
              <button
                type="button"
                className="tb-ast-float-btn"
                onClick={() => setSidebarOpen(true)}
                aria-label="Show conversations"
                title="Show chats"
              >
                <Icon name="sidebar" size={16} />
              </button>
            ) : null}
            <div className="tb-ast-top-spacer" />
            {!sidebarOpen ? (
              <button
                type="button"
                className="tb-ast-float-btn"
                onClick={createNewThread}
                aria-label="New chat"
                title="New chat"
              >
                <Icon name="edit" size={16} />
              </button>
            ) : null}
          </header>

          {gatewayStatus && !gatewayStatus.available ? (
            <div className="tb-assistant-banner" role="status">
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--tb-text-secondary)' }}>
                <Icon name="info" size={14} />
                <span>
                  {gatewayStatus.error
                    ? gatewayStatus.error
                    : 'No server AI provider API key is configured. Sign in or configure a provider key to stream responses.'}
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

          <div
            ref={feedRef}
            className="tb-ast-feed"
            aria-label="Assistant messages"
            onScroll={handleFeedScroll}
          >
            {activeThread.uiMessages.length === 0 ? (
              <div className="tb-ast-empty">
                <div className="tb-ast-empty-icon">
                  <Icon name="assistant" size={20} />
                </div>
                <h2 className="tb-ast-empty-title">What can I help with?</h2>
                <p className="tb-ast-empty-sub">
                  Ask anything, work with your files, or draw diagrams and charts inline.
                </p>
                <div className="tb-ast-pills">
                  {STARTER_PROMPTS.map((suggestion) => (
                    <button
                      key={suggestion.text}
                      type="button"
                      className="tb-ast-pill"
                      onClick={() => void runPrompt(suggestion.text)}
                    >
                      <Icon name={suggestion.icon} size={14} />
                      <span>{suggestion.text}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {activeThread.uiMessages.map((msg) => (
              <div
                key={msg.id}
                className={`tb-ast-msg ${
                  msg.role === 'user'
                    ? 'is-user'
                    : msg.role === 'error'
                      ? 'is-error'
                      : 'is-assistant'
                }`}
              >
                {msg.role === 'user' ? (
                  <>
                    <div className="tb-ast-user-bubble">
                      {msg.attachments && msg.attachments.length > 0 ? (
                        <div className="tb-ast-user-attachments">
                          {msg.attachments.map((att, idx) =>
                            att.kind === 'image' && att.dataUrl ? (
                              <img
                                key={`${att.name}-${idx}`}
                                src={att.dataUrl}
                                alt={att.name}
                                className="tb-ast-user-thumb"
                              />
                            ) : (
                              <span key={`${att.name}-${idx}`} className="tb-ast-user-file-chip">
                                <Icon name="file" size={11} /> {att.name}
                              </span>
                            ),
                          )}
                        </div>
                      ) : null}
                      <div>{msg.text}</div>
                    </div>
                    <div className="tb-ast-foot">
                      <div className="tb-ast-foot-actions">
                        <button
                          type="button"
                          className="tb-ast-foot-btn"
                          onClick={() => handleCopyMessage(msg)}
                          title="Copy message"
                        >
                          <Icon name={copiedMsgId === msg.id ? 'check' : 'copy'} size={12} />
                        </button>
                        <button
                          type="button"
                          className="tb-ast-foot-btn"
                          disabled={busy}
                          onClick={() => {
                            setInput(msg.text);
                            textareaRef.current?.focus();
                          }}
                          title="Edit in composer"
                        >
                          <Icon name="edit" size={12} />
                        </button>
                      </div>
                    </div>
                  </>
                ) : msg.role === 'error' ? (
                  <div className="tb-ast-error-box">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--tb-danger)' }}>
                      <Icon name="alert" size={14} />
                      <strong>Assistant Error</strong>
                    </div>
                    <div>{msg.text}</div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <Button
                        size="sm"
                        onClick={() => {
                          void sdk.system?.launchApp?.('com.toolbox.settings', { section: 'account' });
                        }}
                      >
                        Open Settings
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="tb-ast-assistant-body">
                    {(msg.thinking || (msg.traces && msg.traces.length > 0)) ? (
                      <details className="tb-ast-process" open={Boolean(msg.streaming && !msg.text)}>
                        <summary>
                          {msg.streaming ? (
                            <span className="tb-ast-glyph" aria-hidden="true">
                              <span className="tb-ast-glyph-core" />
                              <span className="tb-ast-glyph-ring r1">
                                <b />
                                <b />
                              </span>
                            </span>
                          ) : (
                            <Icon name="check" size={13} />
                          )}
                          <span className={msg.streaming ? 'tb-ast-shimmer' : undefined}>
                            {msg.streaming
                              ? msg.traces && msg.traces.length > 0
                                ? `Working (${msg.traces.length} step${msg.traces.length === 1 ? '' : 's'})…`
                                : 'Thinking…'
                              : msg.traces && msg.traces.length > 0
                                ? `Work details · ${msg.traces.length} tool call${msg.traces.length === 1 ? '' : 's'}${msg.thinkingSeconds ? ` · Thought for ${msg.thinkingSeconds}s` : ''}`
                                : `Thought for ${msg.thinkingSeconds || 1}s`}
                          </span>
                        </summary>
                        <div className="tb-ast-process-body">
                          {msg.thinking ? (
                            <div className="tb-ast-thinking-text">{msg.thinking}</div>
                          ) : null}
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
                                    <span style={{ opacity: 0.7, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                      {tr.argsPreview}
                                    </span>
                                  ) : null}
                                  <span style={{ marginLeft: 'auto', flexShrink: 0 }}>{tr.summary}</span>
                                </div>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      </details>
                    ) : null}

                    {msg.cards && msg.cards.length > 0 ? (
                      <div className="tb-ast-cards">
                        {msg.cards.map((card, i) => (
                          <AssistantInlineCardView key={`${msg.id}-card-${i}`} card={card} sdk={sdk} />
                        ))}
                      </div>
                    ) : null}

                    {msg.text ? (
                      <AssistantMarkdown text={msg.text} streaming={Boolean(msg.streaming)} />
                    ) : msg.streaming ? (
                      <div className="tb-ast-thinking-inline">
                        <span className="tb-ast-glyph" aria-hidden="true">
                          <span className="tb-ast-glyph-core" />
                          <span className="tb-ast-glyph-ring r1">
                            <b />
                            <b />
                          </span>
                        </span>
                        <span className="tb-ast-shimmer">Thinking…</span>
                      </div>
                    ) : null}

                    {!msg.streaming ? (
                      <div className="tb-ast-foot">
                        <div className="tb-ast-foot-actions">
                          {msg.text ? (
                            <>
                              <button
                                type="button"
                                className="tb-ast-foot-btn"
                                onClick={() => handleCopyMessage(msg)}
                                title="Copy reply"
                              >
                                <Icon name={copiedMsgId === msg.id ? 'check' : 'copy'} size={13} />
                                {copiedMsgId === msg.id ? 'Copied' : 'Copy'}
                              </button>
                              <button
                                type="button"
                                className="tb-ast-foot-btn"
                                onClick={() => handleToggleSpeak(msg)}
                                title={speakingMsgId === msg.id ? 'Stop reading' : 'Read aloud'}
                              >
                                <Icon name={speakingMsgId === msg.id ? 'stop' : 'volume'} size={13} />
                                {speakingMsgId === msg.id ? 'Stop' : 'Speak'}
                              </button>
                            </>
                          ) : null}
                          <button
                            type="button"
                            className="tb-ast-foot-btn"
                            disabled={busy}
                            onClick={() => handleRegenerate(msg.id)}
                            title="Regenerate response"
                          >
                            <Icon name="refresh" size={13} /> Retry
                          </button>
                        </div>
                        {msg.meta ? (
                          <div className="tb-assistant-meta">
                            <span>
                              {msg.meta.label} · {msg.meta.model}
                              {typeof msg.meta.firstTokenMs === 'number'
                                ? ` · ${msg.meta.firstTokenMs}ms`
                                : ''}
                            </span>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
            ))}
            <div ref={feedEndRef} />
          </div>

          {pendingConfirm ? (
            <div className="tb-assistant-confirm" role="alertdialog" aria-label="Confirm Assistant action">
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                <Icon name="shield" size={14} />
                <span>Approve tool execution: {pendingConfirm.toolName}</span>
              </div>
              <pre className="tb-assistant-code" style={{ margin: 0, maxHeight: 110 }}>
                <code>{pendingConfirm.argsText || '{}'}</code>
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

          <div className="tb-ast-dock">
            {showJump ? (
              <button type="button" className="tb-ast-jump-btn" onClick={jumpToBottom} aria-label="Scroll to latest">
                <Icon name="chevronDown" size={14} />
              </button>
            ) : null}

            <form
              ref={composerRef}
              className={`tb-ast-composer${voiceState === 'listening' ? ' is-voice-active' : ''}`}
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={handleDrop}
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                style={{ display: 'none' }}
                onChange={(e) => {
                  if (e.target.files) void addFilesAsAttachments(e.target.files);
                  e.target.value = '';
                }}
              />

              {attachments.length > 0 ? (
                <div className="tb-ast-attachments">
                  {attachments.map((att) => (
                    <span key={att.id} className="tb-ast-attach-chip">
                      <Icon name={att.kind === 'image' ? 'image' : 'file'} size={12} />
                      <span>{att.name}</span>
                      <button
                        type="button"
                        className="tb-ast-attach-remove"
                        aria-label={`Remove ${att.name}`}
                        onClick={() => setAttachments((prev) => prev.filter((a) => a.id !== att.id))}
                      >
                        <Icon name="close" size={11} />
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}

              <textarea
                ref={textareaRef}
                rows={1}
                className="tb-ast-textarea"
                aria-label="Assistant prompt input"
                placeholder={
                  voiceState === 'listening'
                    ? 'Listening…'
                    : voiceState === 'transcribing'
                      ? 'Transcribing…'
                      : 'Message Assistant'
                }
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleComposerKeyDown}
                onPaste={handlePaste}
              />

              <div className="tb-ast-composer-bar">
                <div className="tb-ast-composer-left">
                  <button
                    type="button"
                    className="tb-ast-icon-btn tb-ast-attach-btn"
                    aria-label="Attach file or image"
                    title="Add files"
                    disabled={busy}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Icon name="plus" size={16} />
                  </button>
                  {voiceError ? (
                    <span className="tb-ast-voice-hint" style={{ color: 'var(--tb-danger)' }}>
                      {voiceError}
                    </span>
                  ) : voiceState === 'listening' ? (
                    <span className="tb-ast-voice-hint">Listening… tap mic to finish</span>
                  ) : voiceState === 'transcribing' ? (
                    <span className="tb-ast-voice-hint">Transcribing…</span>
                  ) : null}
                </div>

                <div className="tb-ast-composer-right">
                  {voiceSupported ? (
                    <button
                      type="button"
                      className={`tb-ast-icon-btn${
                        voiceState === 'listening'
                          ? ' is-listening'
                          : voiceState === 'transcribing'
                            ? ' is-transcribing'
                            : ''
                      }`}
                      aria-label={
                        voiceState === 'listening'
                          ? 'Stop voice input'
                          : voiceState === 'transcribing'
                            ? 'Cancel transcription'
                            : 'Voice input'
                      }
                      aria-pressed={voiceState === 'listening'}
                      title={
                        voiceState === 'listening'
                          ? 'Stop recording'
                          : voiceState === 'transcribing'
                            ? 'Transcribing… click to cancel'
                            : 'Speak with microphone'
                      }
                      disabled={busy}
                      onClick={() => void toggleVoiceInput()}
                    >
                      <Icon name={voiceState === 'listening' ? 'stop' : 'mic'} size={16} />
                    </button>
                  ) : null}

                  {busy ? (
                    <button
                      type="button"
                      className="tb-ast-send-circle"
                      onClick={stopGeneration}
                      aria-label="Stop"
                      title="Stop"
                    >
                      <Icon name="stop" size={13} />
                    </button>
                  ) : (
                    <button
                      type="submit"
                      className="tb-ast-send-circle"
                      aria-label="Send"
                      title="Send"
                      disabled={!input.trim() && attachments.length === 0}
                    >
                      <Icon name="arrowUp" size={16} />
                    </button>
                  )}
                </div>
              </div>
            </form>
            <p className="tb-ast-note">Assistant can make mistakes. Check important information.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
