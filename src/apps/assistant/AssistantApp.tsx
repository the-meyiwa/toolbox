import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
} from 'react';
import { Button, ContextMenu, Dialog, Icon, type ContextMenuItem } from '@design/index';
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
  buildSystemPrompt,
  executeAssistantTool,
  getAssistantToolDefinitionsAsync,
  isToolConfirmationRequired,
  type AssistantInlineCard,
} from '@runtime/assistant/assistant-tools';
import { buildManagedContext } from '@runtime/assistant/context-manager';
import { activeProjectRegistry } from '@runtime/assistant/development-orchestrator';
import {
  buildLegacyMindAndPersonaContext,
  resetLoadedLegacyToolGroups,
  tryLegacyInstantAnswer,
} from '@runtime/legacy-bridge/assistant-bridge';
import {
  fetchAssistantConversationsFromCloud,
  saveAssistantConversationToCloud,
} from '../../../legacy-toolbox/js/lib/supabase.js';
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
const MAX_TOOL_ROUNDS = 14;
const MAX_ATTACHMENTS = 5;
const MAX_TEXT_ATTACHMENT_CHARS = 12_000;
const VISIBLE_MSG_STEP = 40;

const TOOL_STAGE_LABELS: Record<string, string> = {
  loom_list_projects: 'Listing projects',
  loom_create_project: 'Creating Loom project',
  loom_inspect_project: 'Inspecting project',
  loom_read_file: 'Reading Loom source',
  loom_write_file: 'Writing source file',
  loom_delete_file: 'Deleting project file',
  loom_rename_file: 'Renaming project file',
  loom_search_project: 'Searching project',
  loom_check_project: 'Checking compilation',
  loom_build_project: 'Building application',
  loom_run_tests: 'Running Loom tests',
  loom_run_script: 'Running Loom script',
  loom_inspect_dependencies: 'Checking dependencies',
  loom_install_app: 'Installing application',
  loom_open_in_studio: 'Opening in Developer Studio',
};

function toolDisplayLabel(toolName: string): string {
  return TOOL_STAGE_LABELS[toolName] || toolName;
}

interface ToolTraceItem {
  id: string;
  name: string;
  argsPreview: string;
  status: 'running' | 'awaiting-confirmation' | 'done' | 'error' | 'denied' | 'cancelled';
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
  pinned?: boolean;
  activeProjectSlug?: string;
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

function dayGroupLabel(ts: number): string {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (ts >= startOfToday) return 'Today';
  if (ts >= startOfToday - 86_400_000) return 'Yesterday';
  if (ts >= startOfToday - 6 * 86_400_000) return 'Previous 7 days';
  if (ts >= startOfToday - 29 * 86_400_000) return 'Previous 30 days';
  const d = new Date(ts);
  return d.toLocaleDateString(undefined, {
    month: 'long',
    year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}

function groupThreadsByDate(threads: AssistantThread[]): Array<{ label: string; items: AssistantThread[] }> {
  const ordered = [
    ...threads.filter((t) => t.pinned),
    ...threads.filter((t) => !t.pinned),
  ];
  const groups: Array<{ label: string; items: AssistantThread[] }> = [];
  for (const t of ordered) {
    const label = t.pinned ? 'Pinned' : dayGroupLabel(t.updatedAt || t.createdAt || Date.now());
    const last = groups[groups.length - 1];
    if (last && last.label === label) {
      last.items.push(t);
    } else {
      groups.push({ label, items: [t] });
    }
  }
  return groups;
}

function threadAsMarkdown(thread: AssistantThread): string {
  const lines = [`# ${thread.title || 'Chat'}`, ''];
  for (const m of thread.uiMessages) {
    if (m.role === 'error') continue;
    const text = (m.text || '').trim();
    if (!text && !m.attachments?.length) continue;
    lines.push(`## ${m.role === 'user' ? 'You' : 'Assistant'}`, '');
    if (m.attachments?.length) {
      lines.push(`_Attached: ${m.attachments.map((a) => a.name).join(', ')}_`, '');
    }
    if (text) lines.push(text, '');
  }
  return lines.join('\n');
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

interface AssistantMessageRowProps {
  msg: UiMessage;
  busy: boolean;
  copiedMsgId: string | null;
  speakingMsgId: string | null;
  sdk: ToolboxSDK;
  onCopy: (msg: UiMessage) => void;
  onEdit: (text: string) => void;
  onToggleSpeak: (msg: UiMessage) => void;
  onRegenerate: (msgId: string) => void;
  onUpdatePluginCard: (msgId: string, cardIndex: number, nextPayload: Record<string, unknown>) => void;
}

const AssistantMessageRow = memo(function AssistantMessageRow({
  msg,
  busy,
  copiedMsgId,
  speakingMsgId,
  sdk,
  onCopy,
  onEdit,
  onToggleSpeak,
  onRegenerate,
  onUpdatePluginCard,
}: AssistantMessageRowProps) {
  const activeTrace = msg.traces?.find(
    (tr) => tr.status === 'running' || tr.status === 'awaiting-confirmation',
  );

  return (
    <div
      className={`tb-ast-msg ${
        msg.role === 'user' ? 'is-user' : msg.role === 'error' ? 'is-error' : 'is-assistant'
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
                onClick={() => onCopy(msg)}
                title="Copy message"
              >
                <Icon name={copiedMsgId === msg.id ? 'check' : 'copy'} size={12} />
              </button>
              <button
                type="button"
                className="tb-ast-foot-btn"
                disabled={busy}
                onClick={() => onEdit(msg.text)}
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
          {msg.thinking || (msg.traces && msg.traces.length > 0) ? (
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
                    ? activeTrace
                      ? `${toolDisplayLabel(activeTrace.name)}…`
                      : msg.traces && msg.traces.length > 0
                        ? `Working (${msg.traces.length} step${msg.traces.length === 1 ? '' : 's'})…`
                        : 'Thinking…'
                    : msg.traces && msg.traces.length > 0
                      ? `Work details · ${msg.traces.length} tool call${msg.traces.length === 1 ? '' : 's'}${msg.thinkingSeconds ? ` · Thought for ${msg.thinkingSeconds}s` : ''}`
                      : `Thought for ${msg.thinkingSeconds || 1}s`}
                </span>
              </summary>
              <div className="tb-ast-process-body">
                {msg.thinking ? <div className="tb-ast-thinking-text">{msg.thinking}</div> : null}
                {msg.traces && msg.traces.length > 0 ? (
                  <div className="tb-assistant-traces" aria-label="Tool calls">
                    {msg.traces.map((tr) => (
                      <div key={tr.id} className="tb-assistant-trace">
                        <Icon
                          name={
                            tr.status === 'done'
                              ? 'check'
                              : tr.status === 'error' ||
                                  tr.status === 'denied' ||
                                  tr.status === 'cancelled'
                                ? 'alert'
                                : 'terminal'
                          }
                          size={12}
                        />
                        <span className="tb-assistant-trace-name">
                          {toolDisplayLabel(tr.name)}
                        </span>
                        {tr.argsPreview ? (
                          <span
                            style={{
                              opacity: 0.7,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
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
                <AssistantInlineCardView
                  key={`${msg.id}-card-${i}`}
                  card={card}
                  sdk={sdk}
                  onUpdatePayload={
                    card.kind === 'plugin-card'
                      ? (nextPayload) => onUpdatePluginCard(msg.id, i, nextPayload)
                      : undefined
                  }
                />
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
              <span className="tb-ast-shimmer">
                {activeTrace ? `${toolDisplayLabel(activeTrace.name)}…` : 'Thinking…'}
              </span>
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
                      onClick={() => onCopy(msg)}
                      title="Copy reply"
                    >
                      <Icon name={copiedMsgId === msg.id ? 'check' : 'copy'} size={13} />
                      {copiedMsgId === msg.id ? 'Copied' : 'Copy'}
                    </button>
                    <button
                      type="button"
                      className="tb-ast-foot-btn"
                      onClick={() => onToggleSpeak(msg)}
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
                  onClick={() => onRegenerate(msg.id)}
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
  );
});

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

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [threadSearch, setThreadSearch] = useState('');
  const [threadMenu, setThreadMenu] = useState<{
    threadId: string;
    x: number;
    y: number;
  } | null>(null);
  const [renameDialog, setRenameDialog] = useState<{
    threadId: string;
    value: string;
  } | null>(null);
  const [input, setInput] = useState('');
  const [useBrowser, setUseBrowser] = useState(false);
  const useBrowserRef = useRef(false);
  useBrowserRef.current = useBrowser;
  const [attachMenu, setAttachMenu] = useState<{ x: number; y: number } | null>(null);
  const [vfsPickerOpen, setVfsPickerOpen] = useState(false);
  const [vfsPickerPath, setVfsPickerPath] = useState('/home');
  const [vfsPickerEntries, setVfsPickerEntries] = useState<
    Array<{ path: string; name: string; kind: 'file' | 'directory'; size: number }>
  >([]);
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
  const [visibleLimit, setVisibleLimit] = useState(VISIBLE_MSG_STEP);
  const [projectRevision, setProjectRevision] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const confirmRef = useRef<PendingConfirmation | null>(null);
  const draftsRef = useRef<Record<string, string>>({});
  const inputRef = useRef(input);
  inputRef.current = input;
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

  const cloudSyncTimerRef = useRef<number | null>(null);
  const deletedThreadIdsRef = useRef<string[]>([]);

  const scheduleCloudThreadSync = useCallback(
    (state: PersistedThreadsState) => {
      if (authState.status !== 'authenticated') return;
      if (cloudSyncTimerRef.current) window.clearTimeout(cloudSyncTimerRef.current);
      cloudSyncTimerRef.current = window.setTimeout(() => {
        cloudSyncTimerRef.current = null;
        const conversations = state.threads
          .filter((t) => t.uiMessages.length > 0)
          .slice(0, 40)
          .map((t) => ({
            id: t.id,
            title: t.title,
            pinned: Boolean(t.pinned),
            createdAt: t.createdAt,
            updatedAt: t.updatedAt,
            messages: t.uiMessages
              .filter((m) => m.role === 'user' || m.role === 'assistant')
              .map((m) => ({
                id: m.id,
                role: m.role,
                content: m.text,
                timestamp: t.updatedAt,
                attachments: (m.attachments ?? []).map((a) => ({ name: a.name })),
              })),
          }));
        void saveAssistantConversationToCloud({
          version: 2,
          updatedAt: Date.now(),
          conversations,
          deleted: deletedThreadIdsRef.current.slice(-100),
        }).catch(() => {});
      }, 2500);
    },
    [authState.status],
  );

  const commitThreads = useCallback(
    (updater: (prev: PersistedThreadsState) => PersistedThreadsState) => {
      const t0 = performance.now();
      const next = updater(threadsStateRef.current);
      threadsStateRef.current = next;
      setThreadsState(next);
      void sdk.storage.set(STORAGE_KEY, next).catch(() => {});
      scheduleCloudThreadSync(next);
      sdk.system?.perf?.record('storage', 'assistant:persist', performance.now() - t0);
      return next;
    },
    [sdk.storage, sdk.system?.perf, scheduleCloudThreadSync],
  );

  /**
   * Transient state update during SSE streaming — updates React UI smoothly without
   * serializing all conversation threads to IndexedDB or rescheduling cloud sync on every token.
   */
  const updateThreadTransient = useCallback(
    (threadId: string, updater: (t: AssistantThread) => AssistantThread) => {
      const prev = threadsStateRef.current;
      const next: PersistedThreadsState = {
        ...prev,
        threads: prev.threads.map((t) => (t.id === threadId ? updater(t) : t)),
      };
      threadsStateRef.current = next;
      setThreadsState(next);
    },
    [],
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

  // Pull cloud-synced Assistant conversations when signed in (merges newest by updatedAt with local threads)
  useEffect(() => {
    if (authState.status !== 'authenticated') return;
    let alive = true;
    void fetchAssistantConversationsFromCloud()
      .then((cloud) => {
        if (!alive || !cloud || !Array.isArray(cloud.conversations) || cloud.conversations.length === 0) {
          return;
        }
        const remoteDeleted = new Set(Array.isArray(cloud.deleted) ? cloud.deleted : []);
        const current = threadsStateRef.current;
        const byId = new Map(current.threads.map((t) => [t.id, t]));
        let changed = false;

        for (const raw of cloud.conversations) {
          if (!raw || typeof raw !== 'object') continue;
          const c = raw as Record<string, unknown>;
          const id = typeof c.id === 'string' ? c.id : '';
          if (!id || remoteDeleted.has(id) || deletedThreadIdsRef.current.includes(id)) continue;
          const remoteUpdated = Number(c.updatedAt ?? c.createdAt ?? 0) || 0;
          const local = byId.get(id);
          if (!local || remoteUpdated > (local.updatedAt || 0)) {
            const rawMsgs = Array.isArray(c.messages) ? c.messages : [];
            const uiMessages: UiMessage[] = [];
            const apiMessages: AssistantApiMessage[] = [];
            for (let i = 0; i < rawMsgs.length; i++) {
              const m = rawMsgs[i] as Record<string, unknown>;
              const role = m.role === 'user' ? 'user' : m.role === 'assistant' || m.role === 'model' ? 'assistant' : null;
              if (!role) continue;
              const text = String(m.content ?? m.displayText ?? '');
              uiMessages.push({
                id: typeof m.id === 'string' ? m.id : `cm-${id}-${i}`,
                role,
                text,
                streaming: false,
              });
              apiMessages.push({ role, content: text });
            }
            if (uiMessages.length > 0) {
              byId.set(id, {
                id,
                title: typeof c.title === 'string' && c.title ? c.title : 'Chat',
                pinned: Boolean(c.pinned),
                createdAt: Number(c.createdAt ?? remoteUpdated) || Date.now(),
                updatedAt: remoteUpdated || Date.now(),
                uiMessages,
                apiMessages,
              });
              changed = true;
            }
          }
        }
        if (changed) {
          const merged = Array.from(byId.values()).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
          const nextState: PersistedThreadsState = {
            activeThreadId: merged.some((t) => t.id === current.activeThreadId)
              ? current.activeThreadId
              : merged[0]!.id,
            threads: merged.slice(0, 60),
          };
          threadsStateRef.current = nextState;
          setThreadsState(nextState);
          void sdk.storage.set(STORAGE_KEY, nextState).catch(() => {});
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [authState.status, sdk.storage]);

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
          pinned: Boolean(t.pinned),
          activeProjectSlug: typeof t.activeProjectSlug === 'string' ? t.activeProjectSlug : undefined,
          createdAt: t.createdAt || Date.now(),
          updatedAt: t.updatedAt || Date.now(),
          uiMessages: Array.isArray(t.uiMessages)
            ? t.uiMessages.map((m) => ({ ...m, streaming: false }))
            : [],
          apiMessages: Array.isArray(t.apiMessages) ? t.apiMessages : [],
        })),
      };
      for (const t of cleaned.threads) {
        if (t.activeProjectSlug && !activeProjectRegistry.get(t.id)) {
          const pPath = `/home/Projects/${t.activeProjectSlug}`;
          if (!activeProjectRegistry.getOwner(pPath)) {
            activeProjectRegistry.patch(t.id, pPath, t.activeProjectSlug, { backend: 'loom' });
          }
        }
      }
      threadsStateRef.current = cleaned;
      setThreadsState(cleaned);
      setProjectRevision((v) => v + 1);
    })();

    return () => {
      mounted = false;
      if (cloudSyncTimerRef.current) window.clearTimeout(cloudSyncTimerRef.current);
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
    draftsRef.current[threadsStateRef.current.activeThreadId] = inputRef.current;
    resetLoadedLegacyToolGroups();
    const fresh = createThread();
    setInput('');
    setVisibleLimit(VISIBLE_MSG_STEP);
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
      activeProjectRegistry.clear(targetId);
      delete draftsRef.current[targetId];
      deletedThreadIdsRef.current = [...deletedThreadIdsRef.current, targetId].slice(-100);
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

  const openThreadById = useCallback(
    (targetId: string) => {
      const currentId = threadsStateRef.current.activeThreadId;
      if (busyRef.current && targetId !== currentId) {
        stopGeneration();
      }
      if (targetId !== currentId) {
        draftsRef.current[currentId] = inputRef.current;
        setInput(draftsRef.current[targetId] ?? '');
        setVisibleLimit(VISIBLE_MSG_STEP);
      }
      commitThreads((prev) => ({ ...prev, activeThreadId: targetId }));
      if (typeof window !== 'undefined' && window.innerWidth < 820) {
        setSidebarOpen(false);
      }
    },
    [commitThreads, stopGeneration],
  );

  const renameThread = useCallback(
    (targetId: string, nextTitle: string) => {
      const clean = nextTitle.trim();
      if (!clean) return;
      updateThread(targetId, (t) => ({ ...t, title: clean }));
    },
    [updateThread],
  );

  const togglePinThread = useCallback(
    (targetId: string) => {
      updateThread(targetId, (t) => ({ ...t, pinned: !t.pinned }));
    },
    [updateThread],
  );

  const duplicateThread = useCallback(
    (targetId: string) => {
      const src = threadsStateRef.current.threads.find((t) => t.id === targetId);
      if (!src) return;
      const now = Date.now();
      const copy: AssistantThread = {
        ...src,
        id: `thr-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        title: `${src.title} (Copy)`,
        pinned: false,
        createdAt: now,
        updatedAt: now,
        uiMessages: src.uiMessages.map((m) => ({ ...m, streaming: false })),
        apiMessages: [...src.apiMessages],
      };
      commitThreads((prev) => ({
        activeThreadId: copy.id,
        threads: [copy, ...prev.threads].slice(0, 30),
      }));
    },
    [commitThreads],
  );

  const downloadThreadMarkdown = useCallback((thread: AssistantThread) => {
    const md = threadAsMarkdown(thread);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeName =
      (thread.title || 'chat').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'chat';
    a.download = `${safeName}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  }, []);

  const menuTargetThread = useMemo(
    () => (threadMenu ? threadsState.threads.find((t) => t.id === threadMenu.threadId) ?? null : null),
    [threadMenu, threadsState.threads],
  );

  const threadContextItems = useMemo<ContextMenuItem[]>(() => {
    if (!menuTargetThread) return [];
    const t = menuTargetThread;
    return [
      {
        id: 'open',
        label: 'Open',
        icon: 'chevronRight',
        onSelect: () => openThreadById(t.id),
      },
      {
        id: 'rename',
        label: 'Rename',
        icon: 'edit',
        onSelect: () => setRenameDialog({ threadId: t.id, value: t.title }),
      },
      {
        id: 'pin',
        label: t.pinned ? 'Unpin' : 'Pin to top',
        icon: 'pin',
        onSelect: () => togglePinThread(t.id),
      },
      {
        id: 'duplicate',
        label: 'Duplicate',
        icon: 'copy',
        onSelect: () => duplicateThread(t.id),
      },
      {
        id: 'copy',
        label: 'Copy as text',
        icon: 'copy',
        onSelect: () => {
          void navigator.clipboard?.writeText(threadAsMarkdown(t)).catch(() => {});
        },
      },
      {
        id: 'download',
        label: 'Download as Markdown',
        icon: 'file',
        onSelect: () => downloadThreadMarkdown(t),
      },
      {
        id: 'delete',
        label: 'Delete',
        icon: 'trash',
        danger: true,
        dividerBefore: true,
        onSelect: () => deleteThread(t.id),
      },
    ];
  }, [
    menuTargetThread,
    openThreadById,
    togglePinThread,
    duplicateThread,
    downloadThreadMarkdown,
    deleteThread,
  ]);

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

  const loadVfsPickerDir = useCallback(
    async (dirPath: string) => {
      try {
        const list = await sdk.fs.readdir(dirPath);
        const visible = list
          .filter((e) => !e.name.startsWith('.'))
          .sort((a, b) =>
            a.kind !== b.kind ? (a.kind === 'directory' ? -1 : 1) : a.name.localeCompare(b.name),
          );
        setVfsPickerPath(dirPath);
        setVfsPickerEntries(
          visible.map((e) => ({ path: e.path, name: e.name, kind: e.kind, size: e.size })),
        );
      } catch {
        setVfsPickerEntries([]);
      }
    },
    [sdk.fs],
  );

  const attachFromToolboxFile = useCallback(
    async (filePath: string, fileName: string) => {
      try {
        const isImg = /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(fileName);
        const id = `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        if (isImg) {
          const bytes = await sdk.fs.readFile(filePath);
          let bin = '';
          for (let i = 0; i < bytes.length; i += 0x8000) {
            bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          }
          const ext = fileName.split('.').pop()?.toLowerCase() || 'png';
          const mime = ext === 'svg' ? 'image/svg+xml' : ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
          const dataUrl = `data:${mime};base64,${btoa(bin)}`;
          setAttachments((prev) =>
            [...prev, { id, name: fileName, mimeType: mime, kind: 'image' as const, dataUrl }].slice(
              0,
              MAX_ATTACHMENTS,
            ),
          );
        } else {
          const textContent = (await sdk.fs.readText(filePath)).slice(0, MAX_TEXT_ATTACHMENT_CHARS);
          setAttachments((prev) =>
            [
              ...prev,
              { id, name: fileName, mimeType: 'text/plain', kind: 'text' as const, textContent },
            ].slice(0, MAX_ATTACHMENTS),
          );
        }
        setVfsPickerOpen(false);
        textareaRef.current?.focus();
      } catch {
        /* ignore unreadable file */
      }
    },
    [sdk.fs],
  );

  const attachMenuItems = useMemo<ContextMenuItem[]>(
    () => [
      {
        id: 'upload-device',
        label: 'Upload files',
        icon: 'upload',
        onSelect: () => fileInputRef.current?.click(),
      },
      {
        id: 'from-toolbox-files',
        label: 'From Toolbox Files',
        icon: 'folder',
        onSelect: () => {
          setVfsPickerOpen(true);
          void loadVfsPickerDir('/home');
        },
      },
    ],
    [loadVfsPickerDir],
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
        // Zero-latency exact local answers (arithmetic, percentages, VAT, units, date/time, explicit text transforms)
        if (!useBrowserRef.current && attList.length === 0 && prompt) {
          const instant = await tryLegacyInstantAnswer(prompt);
          if (instant) {
            workingApiMessages = [
              ...workingApiMessages,
              { role: 'assistant', content: instant.text },
            ];
            updateThread(threadId, (t) => ({
              ...t,
              updatedAt: Date.now(),
              uiMessages: t.uiMessages.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      streaming: false,
                      text: instant.text,
                      meta: { provider: 'Toolbox', label: 'Instant', model: instant.kind },
                    }
                  : m,
              ),
              apiMessages: workingApiMessages,
            }));
            return { ok: true, reply: instant.text };
          }
        }

        // When no cloud gateway is available, let active Developer Plugins handle direct intents locally
        if (gatewayStatus && !gatewayStatus.available) {
          const direct = await sdk.system?.plugins?.tryHandleDirectIntent(prompt, sdk);
          if (direct) {
            workingApiMessages = [
              ...workingApiMessages,
              { role: 'assistant', content: direct.text },
            ];
            updateThread(threadId, (t) => ({
              ...t,
              updatedAt: Date.now(),
              uiMessages: t.uiMessages.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      streaming: false,
                      text: direct.text,
                      traces: direct.toolName
                        ? [
                            {
                              id: `plugin-${Date.now().toString(36)}`,
                              name: direct.toolName,
                              argsPreview: '',
                              status: 'done',
                              summary: direct.toolSummary || 'Executed by plugin',
                            },
                          ]
                        : m.traces,
                      cards: direct.card ? [direct.card] : m.cards,
                    }
                  : m,
              ),
              apiMessages: workingApiMessages,
            }));
            return { ok: true, reply: direct.text };
          }
        }

        const token = await getFreshToken();
        const turnId = `turn-${now.toString(36)}`;
        const turnStartMs = performance.now();
        const mindAndPersonaContext = await buildLegacyMindAndPersonaContext(prompt);

        for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
          if (controller.signal.aborted) {
            throw new DOMException('Aborted by user', 'AbortError');
          }

          const browserMode = useBrowserRef.current;
          const recentUserTexts = workingApiMessages
            .filter((m) => m.role === 'user')
            .slice(-2)
            .map((m) => (typeof m.content === 'string' ? m.content : prompt));

          const ctxStartMs = performance.now();
          const systemPromptBase = buildSystemPrompt(sdk, { useBrowser: browserMode });
          const managedCtx = buildManagedContext({
            systemPrompt: systemPromptBase,
            history: workingApiMessages,
            activeProject: activeProjectRegistry.get(threadId),
            mindAndPersonaContext,
          });
          sdk.system?.perf?.record(
            'runtime',
            'assistant:context-build',
            performance.now() - ctxStartMs,
          );

          const toolDefs = await getAssistantToolDefinitionsAsync(sdk, {
            useBrowser: browserMode,
            recentUserTexts,
            hasFile: attList.length > 0,
          });

          let roundText = '';
          const needsSeparator = accumulatedReply.trim().length > 0;
          let insertedSeparator = false;
          const requestId = `${turnId}-r${round}`;

          const streamRes = await streamAssistantChat({
            messages: managedCtx.messages,
            tools: toolDefs,
            turnId,
            requestId,
            accessToken: token,
            refreshAccessToken: forceRefreshToken,
            signal: controller.signal,
            onMeta: (meta) => {
              updateThreadTransient(threadId, (t) => ({
                ...t,
                uiMessages: t.uiMessages.map((m) =>
                  m.id === assistantMsgId ? { ...m, meta } : m,
                ),
              }));
            },
            onThinking: (chunk) => {
              if (!thinkingStartRef.at) thinkingStartRef.at = Date.now();
              const secs = Math.max(1, Math.round((Date.now() - thinkingStartRef.at) / 1000));
              updateThreadTransient(threadId, (t) => ({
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
              updateThreadTransient(threadId, (t) => ({
                ...t,
                uiMessages: t.uiMessages.map((m) =>
                  m.id === assistantMsgId ? { ...m, text: `${m.text}${chunkToAppend}` } : m,
                ),
              }));
            },
          });

          if (typeof streamRes.clientFirstTokenMs === 'number') {
            sdk.system?.perf?.record('network', 'assistant:first-token', streamRes.clientFirstTokenMs);
          }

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
            sdk.system?.perf?.record(
              'runtime',
              'assistant:turn-total',
              performance.now() - turnStartMs,
            );
            return { ok: true, reply: accumulatedReply || textFromStream };
          }

          // Execute each requested tool call (with per-round duplicate-call guard)
          const toolResponses: AssistantApiMessage[] = [];
          const executedInRound = new Map<string, string>();
          for (const tc of streamRes.toolCalls) {
            if (controller.signal.aborted) {
              throw new DOMException('Aborted by user', 'AbortError');
            }
            const toolName = tc.function.name;
            const argsPreview = summarizeArgs(tc.function.arguments);
            const dedupeKey = `${toolName}::${tc.function.arguments.trim()}`;
            if (executedInRound.has(dedupeKey)) {
              toolResponses.push({
                role: 'tool',
                tool_call_id: tc.id,
                name: toolName,
                content: executedInRound.get(dedupeKey)!,
              });
              continue;
            }

            const needsConfirm = isToolConfirmationRequired(toolName, sdk, tc.function.arguments);

            updateThreadTransient(threadId, (t) => ({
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
              updateThreadTransient(threadId, (t) => ({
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
              const deniedPayload = JSON.stringify({
                ok: false,
                deniedByUser: true,
                error: `User denied permission to run "${toolName}".`,
              });
              executedInRound.set(dedupeKey, deniedPayload);
              toolResponses.push({
                role: 'tool',
                tool_call_id: tc.id,
                name: toolName,
                content: deniedPayload,
              });
              continue;
            }

            updateThreadTransient(threadId, (t) => ({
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

            const toolStartMs = performance.now();
            const outcome = await executeAssistantTool(sdk, toolName, tc.function.arguments, {
              threadId,
            });
            sdk.system?.perf?.record(
              'runtime',
              'assistant:tool-exec',
              performance.now() - toolStartMs,
            );
            if (toolName.startsWith('loom_')) {
              const latestProj = activeProjectRegistry.get(threadId);
              if (latestProj) {
                updateThreadTransient(threadId, (t) => ({
                  ...t,
                  activeProjectSlug: latestProj.slug,
                }));
              }
              setProjectRevision((v) => v + 1);
            }

            updateThreadTransient(threadId, (t) => ({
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

            const resultPayload = JSON.stringify(
              outcome.ok
                ? { ok: true, data: outcome.data }
                : { ok: false, error: outcome.error, ...(outcome.data ? { data: outcome.data } : {}) },
            );
            executedInRound.set(dedupeKey, resultPayload);
            toolResponses.push({
              role: 'tool',
              tool_call_id: tc.id,
              name: toolName,
              content: resultPayload,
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
                    traces: (m.traces ?? []).map((tr) =>
                      tr.status === 'running' || tr.status === 'awaiting-confirmation'
                        ? { ...tr, status: 'cancelled', summary: 'Cancelled' }
                        : tr,
                    ),
                    text: m.text ? `${m.text}\n\n[Stopped]` : 'Response stopped.',
                  }
                : m,
            ),
          }));
          return { ok: false, error: 'Stopped.' };
        }

        // If cloud gateway failed/unconfigured, give active Developer Plugins a chance to respond locally
        if (!accumulatedReply && err instanceof AssistantGatewayError) {
          const direct = await sdk.system?.plugins?.tryHandleDirectIntent(prompt, sdk).catch(() => null);
          if (direct) {
            workingApiMessages = [
              ...workingApiMessages,
              { role: 'assistant', content: direct.text },
            ];
            updateThread(threadId, (t) => ({
              ...t,
              updatedAt: Date.now(),
              uiMessages: t.uiMessages.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      streaming: false,
                      text: direct.text,
                      traces: direct.toolName
                        ? [
                            {
                              id: `plugin-${Date.now().toString(36)}`,
                              name: direct.toolName,
                              argsPreview: '',
                              status: 'done',
                              summary: direct.toolSummary || 'Executed by plugin',
                            },
                          ]
                        : m.traces,
                      cards: direct.card ? [direct.card] : m.cards,
                    }
                  : m,
              ),
              apiMessages: workingApiMessages,
            }));
            return { ok: true, reply: direct.text };
          }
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
    [
      forceRefreshToken,
      gatewayStatus,
      getFreshToken,
      requestUserConfirmation,
      sdk,
      updateThread,
      updateThreadTransient,
    ],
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

  const handleEditInComposer = useCallback((text: string) => {
    setInput(text);
    textareaRef.current?.focus();
  }, []);

  const handleUpdatePluginCard = useCallback(
    (msgId: string, cardIndex: number, nextPayload: Record<string, unknown>) => {
      updateThread(activeThread.id, (t) => ({
        ...t,
        uiMessages: t.uiMessages.map((m) =>
          m.id === msgId
            ? {
                ...m,
                cards: (m.cards ?? []).map((c, ci) =>
                  ci === cardIndex && c.kind === 'plugin-card' ? { ...c, payload: nextPayload } : c,
                ),
              }
            : m,
        ),
      }));
    },
    [activeThread.id, updateThread],
  );

  const activeProject = useMemo(() => {
    void projectRevision;
    return activeProjectRegistry.get(activeThread.id);
  }, [activeThread.id, projectRevision]);

  const hiddenEarlierCount = Math.max(0, activeThread.uiMessages.length - visibleLimit);
  const visibleMessages = useMemo(
    () =>
      hiddenEarlierCount > 0
        ? activeThread.uiMessages.slice(hiddenEarlierCount)
        : activeThread.uiMessages,
    [activeThread.uiMessages, hiddenEarlierCount],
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
        <aside
          className="tb-ast-sidebar"
          aria-label="Conversations"
          aria-hidden={!sidebarOpen}
        >
          <div className="tb-ast-sidebar-inner">
            <div className="tb-ast-sidebar-head">
              <div className="tb-ast-sidebar-head-row">
                <button
                  type="button"
                  className="tb-ast-newchat-btn"
                  tabIndex={sidebarOpen ? 0 : -1}
                  onClick={() => {
                    createNewThread();
                    if (typeof window !== 'undefined' && window.innerWidth < 820) setSidebarOpen(false);
                  }}
                  aria-label="New Thread"
                >
                  <Icon name="squarePen" size={16} />
                  <span>New chat</span>
                </button>
                <button
                  type="button"
                  className="tb-ast-icon-btn tb-ast-side-toggle"
                  tabIndex={sidebarOpen ? 0 : -1}
                  onClick={() => setSidebarOpen(false)}
                  aria-label="Hide conversations"
                  title="Hide chats"
                >
                  <Icon name="sidebar" size={17} />
                </button>
              </div>
              <label className="tb-ast-sidebar-search-wrap">
                <Icon name="search" size={14} />
                <input
                  type="search"
                  className="tb-ast-sidebar-search"
                  tabIndex={sidebarOpen ? 0 : -1}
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
                    {group.items.map((t) => {
                      const isMenuOpen = threadMenu?.threadId === t.id;
                      return (
                        <div
                          key={t.id}
                          className={`tb-ast-thread-item${t.id === activeThread.id ? ' is-active' : ''}${isMenuOpen ? ' is-menu-open' : ''}`}
                          onClick={() => openThreadById(t.id)}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setThreadMenu({
                              threadId: t.id,
                              x: e.clientX,
                              y: e.clientY,
                            });
                          }}
                        >
                          <span className="tb-ast-thread-title">{t.title}</span>
                          <button
                            type="button"
                            className="tb-ast-thread-more"
                            tabIndex={sidebarOpen ? 0 : -1}
                            aria-label={`Chat options for ${t.title}`}
                            aria-haspopup="menu"
                            aria-expanded={isMenuOpen}
                            title="Chat options"
                            onClick={(e) => {
                              e.stopPropagation();
                              const rect = e.currentTarget.getBoundingClientRect();
                              setThreadMenu((cur) =>
                                cur && cur.threadId === t.id
                                  ? null
                                  : {
                                      threadId: t.id,
                                      x: Math.round(rect.left),
                                      y: Math.round(rect.bottom + 6),
                                    },
                              );
                            }}
                          >
                            <Icon name="moreHorizontal" size={15} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ))
              )}
            </nav>
          </div>
        </aside>

        <div
          className="tb-ast-scrim"
          aria-hidden="true"
          onClick={() => setSidebarOpen(false)}
        />

        <div className="tb-ast-main">
          <header className="tb-ast-top">
            <button
              type="button"
              className={`tb-ast-float-btn${sidebarOpen ? ' is-hidden' : ''}`}
              onClick={() => setSidebarOpen(true)}
              aria-label="Show conversations"
              title="Show chats"
              tabIndex={sidebarOpen ? -1 : 0}
            >
              <Icon name="sidebar" size={16} />
            </button>
            <div className="tb-ast-top-spacer" />
            {activeProject ? (
              <button
                type="button"
                className="tb-ast-active-proj-pill"
                title={`Open ${activeProject.projectPath} in Developer Studio`}
                onClick={() => {
                  void sdk.system?.launchApp?.('com.toolbox.studio', {
                    mode: activeProject.backend === 'legacy-web' ? 'web' : 'loom',
                    projectSlug: activeProject.slug,
                  });
                }}
              >
                <Icon name="code" size={13} />
                <span>{activeProject.slug}</span>
              </button>
            ) : null}
            <button
              type="button"
              className={`tb-ast-float-btn${sidebarOpen ? ' is-hidden' : ''}`}
              onClick={createNewThread}
              aria-label="New chat"
              title="New chat"
              tabIndex={sidebarOpen ? -1 : 0}
            >
              <Icon name="squarePen" size={16} />
            </button>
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
              </div>
            ) : null}

            {hiddenEarlierCount > 0 ? (
              <div className="tb-ast-earlier-wrap">
                <button
                  type="button"
                  className="tb-ast-earlier-btn"
                  onClick={() => setVisibleLimit((n) => n + VISIBLE_MSG_STEP)}
                >
                  Show earlier messages ({hiddenEarlierCount} more)
                </button>
              </div>
            ) : null}

            {visibleMessages.map((msg) => (
              <AssistantMessageRow
                key={msg.id}
                msg={msg}
                busy={busy}
                copiedMsgId={copiedMsgId}
                speakingMsgId={speakingMsgId}
                sdk={sdk}
                onCopy={handleCopyMessage}
                onEdit={handleEditInComposer}
                onToggleSpeak={handleToggleSpeak}
                onRegenerate={handleRegenerate}
                onUpdatePluginCard={handleUpdatePluginCard}
              />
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
                    aria-label="Add files"
                    aria-haspopup="menu"
                    aria-expanded={Boolean(attachMenu)}
                    title="Add files"
                    disabled={busy}
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      setAttachMenu((cur) =>
                        cur ? null : { x: Math.round(rect.left), y: Math.round(rect.top - 84) },
                      );
                    }}
                  >
                    <Icon name="plus" size={16} />
                  </button>
                  <button
                    type="button"
                    className={`tb-ast-icon-btn tb-ast-browser-btn${useBrowser ? ' is-on' : ''}`}
                    aria-label="Use Browser"
                    aria-pressed={useBrowser}
                    title={useBrowser ? 'Live browser enabled' : 'Use Browser'}
                    disabled={busy}
                    onClick={() => {
                      setUseBrowser((v) => !v);
                      textareaRef.current?.focus();
                    }}
                  >
                    <Icon name="globe" size={16} />
                  </button>
                  {voiceError ? (
                    <span className="tb-ast-voice-hint" style={{ color: 'var(--tb-danger)' }}>
                      {voiceError}
                    </span>
                  ) : voiceState === 'listening' ? (
                    <span className="tb-ast-voice-hint">Listening… tap mic to finish</span>
                  ) : voiceState === 'transcribing' ? (
                    <span className="tb-ast-voice-hint">Transcribing…</span>
                  ) : useBrowser ? (
                    <span className="tb-ast-browser-pill">Browser</span>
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

      <ContextMenu
        open={Boolean(attachMenu)}
        x={attachMenu?.x ?? 0}
        y={attachMenu?.y ?? 0}
        items={attachMenuItems}
        onClose={() => setAttachMenu(null)}
      />

      <Dialog
        open={vfsPickerOpen}
        title={`From Toolbox Files — ${vfsPickerPath}`}
        onClose={() => setVfsPickerOpen(false)}
        footer={
          <Button size="sm" onClick={() => setVfsPickerOpen(false)}>
            Cancel
          </Button>
        }
      >
        <div className="tb-ast-vfs-picker">
          {vfsPickerPath !== '/home' ? (
            <button
              type="button"
              className="tb-ast-vfs-row"
              onClick={() => {
                const parts = vfsPickerPath.split('/').filter(Boolean);
                parts.pop();
                void loadVfsPickerDir(parts.length ? `/${parts.join('/')}` : '/home');
              }}
            >
              <Icon name="arrowLeft" size={14} />
              <span>Back</span>
            </button>
          ) : null}
          {vfsPickerEntries.length === 0 ? (
            <div className="tb-ast-vfs-empty">This folder is empty.</div>
          ) : (
            vfsPickerEntries.map((entry) => (
              <button
                key={entry.path}
                type="button"
                className="tb-ast-vfs-row"
                onClick={() => {
                  if (entry.kind === 'directory') {
                    void loadVfsPickerDir(entry.path);
                  } else {
                    void attachFromToolboxFile(entry.path, entry.name);
                  }
                }}
              >
                <Icon name={entry.kind === 'directory' ? 'folder' : 'file'} size={14} />
                <span className="tb-ast-vfs-name">{entry.name}</span>
              </button>
            ))
          )}
        </div>
      </Dialog>

      <ContextMenu
        open={Boolean(threadMenu && menuTargetThread)}
        x={threadMenu?.x ?? 0}
        y={threadMenu?.y ?? 0}
        title={menuTargetThread?.title || 'New chat'}
        items={threadContextItems}
        onClose={() => setThreadMenu(null)}
      />

      <Dialog
        open={Boolean(renameDialog)}
        title="Rename chat"
        onClose={() => setRenameDialog(null)}
        footer={
          <>
            <Button size="sm" onClick={() => setRenameDialog(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                if (renameDialog) {
                  renameThread(renameDialog.threadId, renameDialog.value);
                  setRenameDialog(null);
                }
              }}
            >
              Save
            </Button>
          </>
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (renameDialog) {
              renameThread(renameDialog.threadId, renameDialog.value);
              setRenameDialog(null);
            }
          }}
        >
          <input
            type="text"
            className="tb-input"
            aria-label="Chat name"
            autoFocus
            value={renameDialog?.value ?? ''}
            onChange={(e) =>
              setRenameDialog((prev) => (prev ? { ...prev, value: e.target.value } : null))
            }
          />
        </form>
      </Dialog>
    </div>
  );
}
