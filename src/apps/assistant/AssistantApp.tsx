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
  formatReasoningEffortLabel,
  normalizeReasoningEffort,
  streamAssistantChat,
  warmAssistantGateway,
  type AssistantApiMessage,
  type AssistantMessageContentPart,
  type AssistantProviderStatus,
  type AssistantStreamMeta,
  type ReasoningEffort,
} from '@runtime/assistant/assistant-client';
import {
  buildSystemPrompt,
  executeAssistantTool,
  isToolConfirmationRequired,
  selectAssistantToolsForTurn,
  type AssistantInlineCard,
} from '@runtime/assistant/assistant-tools';
import {
  buildManagedContext,
} from '@runtime/assistant/context-manager';
import {
  deleteMessageFromThread,
  findThreadSearchSnippet,
  prepareUserMessageEdit,
  sortAndFilterThreads,
  switchMessageBranch,
  validateAttachmentFile,
  type AssistantThread,
  type MessageAttachmentSummary,
  type PersistedTaskState,
  type PersistedThreadsState,
  type ThreadSortOrder,
  type ThreadTitleSource,
  type ToolTraceItem,
  type UiMessage,
} from '@runtime/assistant/conversation-store';
import {
  formatMessageForCopy,
  ThreadTitleCoordinator,
} from '@runtime/assistant/thread-naming';
import { activeProjectRegistry } from '@runtime/assistant/development-orchestrator';
import {
  classifyToolFailure,
  evaluateSoftwareCompletion,
  formatToolResultForModel,
  getExecutionBudgetForIntent,
  partitionToolBatch,
  taskContinuityRegistry,
  TurnExecutionSupervisor,
} from '@runtime/assistant/execution-engine';
import { classifyIntent } from '@runtime/assistant/intent-engine';
import { selectPresentationPolicy } from '@runtime/assistant/presentation-engine';
import {
  recordTurnTelemetry,
  routeTurnToMode,
  summarizeTelemetryMeta,
} from '@runtime/assistant/model-router';
import {
  buildLegacyMindAndPersonaContext,
  clearAllAssistantMemoryFacts,
  forgetAssistantFact,
  listAssistantMemoryFacts,
  rememberAssistantFact,
  resetLoadedLegacyToolGroups,
  tryLegacyInstantAnswer,
  type AssistantMemoryFact,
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
  save_artifact: 'Saving artifact',
  list_artifacts: 'Listing artifacts',
  read_artifact: 'Reading artifact',
};

function toolDisplayLabel(toolName: string): string {
  return TOOL_STAGE_LABELS[toolName] || toolName;
}

interface PendingAttachment {
  id: string;
  name: string;
  mimeType: string;
  size?: number;
  kind: 'image' | 'text';
  dataUrl?: string;
  textContent?: string;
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
    title: 'New chat',
    titleSource: 'default',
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
  editingMsgId: string | null;
  editingText: string;
  sdk: ToolboxSDK;
  onCopy: (msg: UiMessage) => void;
  onStartEdit: (msg: UiMessage) => void;
  onChangeEditText: (text: string) => void;
  onCancelEdit: () => void;
  onCommitEdit: (msgId: string) => void;
  onSwitchBranch: (msgId: string, branchIndex: number) => void;
  onDeleteMessage: (msgId: string) => void;
  onToggleSpeak: (msg: UiMessage) => void;
  onRetryError: (msgId: string) => void;
  onUpdatePluginCard: (msgId: string, cardIndex: number, nextPayload: Record<string, unknown>) => void;
}

const AssistantMessageRow = memo(function AssistantMessageRow({
  msg,
  busy,
  copiedMsgId,
  speakingMsgId,
  editingMsgId,
  editingText,
  sdk,
  onCopy,
  onStartEdit,
  onChangeEditText,
  onCancelEdit,
  onCommitEdit,
  onSwitchBranch,
  onDeleteMessage,
  onToggleSpeak,
  onRetryError,
  onUpdatePluginCard,
}: AssistantMessageRowProps) {
  const activeTrace = msg.traces?.find(
    (tr) => tr.status === 'running' || tr.status === 'awaiting-confirmation' || tr.status === 'retrying',
  );
  const isEditing = editingMsgId === msg.id;
  const branchCount = msg.branches?.length ?? 0;
  const branchIdx = typeof msg.activeBranchIndex === 'number' ? msg.activeBranchIndex : Math.max(0, branchCount - 1);

  return (
    <div
      className={`tb-ast-msg ${
        msg.role === 'user' ? 'is-user' : msg.role === 'error' ? 'is-error' : 'is-assistant'
      }`}
    >
      {msg.role === 'user' ? (
        <>
          {isEditing ? (
            <div className="tb-ast-inline-edit" role="region" aria-label="Edit message">
              <textarea
                className="tb-ast-inline-edit-ta"
                aria-label="Edit message text"
                autoFocus
                value={editingText}
                onChange={(e) => onChangeEditText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    onCancelEdit();
                  } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    onCommitEdit(msg.id);
                  }
                }}
              />
              <div className="tb-ast-inline-edit-actions">
                <Button size="sm" onClick={onCancelEdit}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={!editingText.trim() && !(msg.attachments?.length)}
                  onClick={() => onCommitEdit(msg.id)}
                >
                  Save &amp; Send
                </Button>
              </div>
            </div>
          ) : (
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
              <div>
                {msg.text}
                {msg.editedAt ? <span className="tb-ast-edited-tag">(edited)</span> : null}
              </div>
            </div>
          )}
          {!isEditing ? (
            <div className="tb-ast-foot">
              <div className="tb-ast-foot-actions">
                {branchCount > 1 ? (
                  <span className="tb-ast-branch-nav" aria-label="Message revisions">
                    <button
                      type="button"
                      className="tb-ast-branch-btn"
                      aria-label="Previous revision"
                      disabled={busy || branchIdx <= 0}
                      onClick={() => onSwitchBranch(msg.id, branchIdx - 1)}
                    >
                      <Icon name="arrowLeft" size={12} />
                    </button>
                    <span>
                      {branchIdx + 1}/{branchCount}
                    </span>
                    <button
                      type="button"
                      className="tb-ast-branch-btn"
                      aria-label="Next revision"
                      disabled={busy || branchIdx >= branchCount - 1}
                      onClick={() => onSwitchBranch(msg.id, branchIdx + 1)}
                    >
                      <Icon name="chevronRight" size={12} />
                    </button>
                  </span>
                ) : null}
                <button
                  type="button"
                  className="tb-ast-foot-btn"
                  onClick={() => onCopy(msg)}
                  title="Copy message"
                  aria-label="Copy message"
                >
                  <Icon name={copiedMsgId === msg.id ? 'check' : 'copy'} size={12} />
                </button>
                <button
                  type="button"
                  className="tb-ast-foot-btn"
                  onClick={() => onStartEdit(msg)}
                  title="Edit message"
                  aria-label="Edit message"
                >
                  <Icon name="edit" size={12} />
                </button>
              </div>
            </div>
          ) : null}
        </>
      ) : msg.role === 'error' ? (
        <div className="tb-ast-error-box">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--tb-danger)' }}>
            <Icon name="alert" size={14} />
            <strong>Assistant Error</strong>
          </div>
          <div>{msg.text}</div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <Button size="sm" variant="primary" disabled={busy} onClick={() => onRetryError(msg.id)}>
              Retry
            </Button>
            <Button
              size="sm"
              onClick={() => {
                void sdk.system?.launchApp?.('com.toolbox.settings', { section: 'account' });
              }}
            >
              Open Settings
            </Button>
            <Button size="sm" variant="ghost" onClick={() => onDeleteMessage(msg.id)}>
              Dismiss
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
                      ? `Work details · ${msg.traces.length} tool call${msg.traces.length === 1 ? '' : 's'}${
                          msg.completionStatus === 'partial'
                            ? ' · Partial'
                            : msg.completionStatus === 'blocked_permission'
                              ? ' · Blocked (approval)'
                              : msg.completionStatus === 'failed'
                                ? ' · Failed'
                                : ''
                        }${msg.thinkingSeconds ? ` · Thought for ${msg.thinkingSeconds}s` : ''}`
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
                                  tr.status === 'cancelled' ||
                                  tr.status === 'timed-out'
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
                        <span style={{ marginLeft: 'auto', flexShrink: 0 }}>
                          {tr.summary}
                          {typeof tr.durationMs === 'number' && tr.status === 'done'
                            ? ` · ${tr.durationMs}ms`
                            : ''}
                        </span>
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

          {!msg.streaming && (msg.text || (msg.cards && msg.cards.length > 0)) ? (() => {
            const effortLabel = formatReasoningEffortLabel(
              msg.reasoningEffort ?? msg.meta?.reasoningEffort,
            );
            const isCopied = copiedMsgId === msg.id;
            const isSpeaking = speakingMsgId === msg.id;
            return (
              <div className="tb-ast-foot tb-ast-foot-minimal">
                <div className="tb-ast-foot-actions">
                  <button
                    type="button"
                    className={`tb-ast-foot-icon-btn${isCopied ? ' is-confirmed' : ''}`}
                    onClick={() => onCopy(msg)}
                    aria-label={isCopied ? 'Copied response' : 'Copy response'}
                    title={isCopied ? 'Copied' : 'Copy'}
                  >
                    <Icon name={isCopied ? 'check' : 'copy'} size={14} />
                  </button>
                  <button
                    type="button"
                    className={`tb-ast-foot-icon-btn${isSpeaking ? ' is-active' : ''}`}
                    onClick={() => onToggleSpeak(msg)}
                    aria-label={isSpeaking ? 'Stop reading' : 'Read aloud'}
                    aria-pressed={isSpeaking}
                    title={isSpeaking ? 'Stop reading' : 'Read aloud'}
                    disabled={!msg.text.trim()}
                  >
                    <Icon name={isSpeaking ? 'stop' : 'volume'} size={14} />
                  </button>
                </div>
                {effortLabel ? (
                  <span
                    className="tb-ast-effort"
                    aria-label={`Reasoning effort: ${effortLabel}`}
                  >
                    {effortLabel}
                  </span>
                ) : null}
              </div>
            );
          })() : null}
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
  const appSettings = useOptionalStore(
    sdk.system?.settings?.store,
    sdk.system?.settings?.store.getState() as ReturnType<
      NonNullable<NonNullable<ToolboxSDK['system']>['settings']>['store']['getState']
    >,
  );

  const [threadsState, setThreadsState] = useState<PersistedThreadsState>(() => {
    const initial = createThread();
    return { activeThreadId: initial.id, threads: [initial] };
  });
  const threadsStateRef = useRef(threadsState);
  threadsStateRef.current = threadsState;

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [threadSearch, setThreadSearch] = useState('');
  const [showArchivedThreads, setShowArchivedThreads] = useState(false);
  const [threadSort, setThreadSort] = useState<ThreadSortOrder>('recent');
  const [folderFilter, setFolderFilter] = useState<string>('all');
  const [bulkMode, setBulkMode] = useState(false);
  const [selectedThreadIds, setSelectedThreadIds] = useState<string[]>([]);
  const [folderDialog, setFolderDialog] = useState<{ threadId: string; value: string } | null>(null);
  const [inConvSearchOpen, setInConvSearchOpen] = useState(false);
  const [inConvSearchQuery, setInConvSearchQuery] = useState('');
  const [responseWidth, setResponseWidth] = useState<'compact' | 'standard' | 'wide'>('standard');
  const [readingDensity, setReadingDensity] = useState<'compact' | 'comfortable' | 'spacious'>('comfortable');
  const [distractionFree, setDistractionFree] = useState(false);
  const [threadMenu, setThreadMenu] = useState<{
    threadId: string;
    x: number;
    y: number;
  } | null>(null);
  const [renameDialog, setRenameDialog] = useState<{
    threadId: string;
    value: string;
  } | null>(null);
  const [deleteThreadDialog, setDeleteThreadDialog] = useState<{
    threadId: string;
    title: string;
  } | null>(null);
  const [memoryDialogOpen, setMemoryDialogOpen] = useState(false);
  const [memoryFacts, setMemoryFacts] = useState<AssistantMemoryFact[]>([]);
  const [newMemoryDraft, setNewMemoryDraft] = useState('');
  const [editingMsg, setEditingMsg] = useState<{ id: string; text: string } | null>(null);
  const [attachError, setAttachError] = useState<string | null>(null);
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

  const filteredThreads = useMemo(
    () =>
      sortAndFilterThreads(threadsState.threads, {
        query: threadSearch,
        showArchived: showArchivedThreads,
        sortBy: threadSort,
        folder: folderFilter,
      }),
    [threadSearch, showArchivedThreads, threadSort, folderFilter, threadsState.threads],
  );

  const availableFolders = useMemo(() => {
    const set = new Set<string>();
    for (const t of threadsState.threads) {
      if (t.folder?.trim()) set.add(t.folder.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [threadsState.threads]);

  const archivedCount = useMemo(
    () => threadsState.threads.filter((t) => Boolean(t.archived)).length,
    [threadsState.threads],
  );

  const groupedThreads = useMemo(
    () =>
      threadSort === 'title'
        ? filteredThreads.length > 0
          ? [{ label: showArchivedThreads ? 'Archived (A–Z)' : 'All Chats (A–Z)', items: filteredThreads }]
          : []
        : groupThreadsByDate(filteredThreads),
    [filteredThreads, showArchivedThreads, threadSort],
  );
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
  const titleCoordinatorRef = useRef<ThreadTitleCoordinator>(new ThreadTitleCoordinator());
  const windowSyncIdRef = useRef<string>(`win-${sdk.app.instanceId || Math.random().toString(36).slice(2, 8)}`);
  const broadcastRef = useRef<BroadcastChannel | null>(null);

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
            titleSource: t.titleSource ?? 'default',
            titleUpdatedAt: t.titleUpdatedAt,
            titleMessageCount: t.titleMessageCount,
            titleSubjectSignature: t.titleSubjectSignature,
            pinned: Boolean(t.pinned),
            createdAt: t.createdAt,
            updatedAt: t.updatedAt,
            messages: t.uiMessages
              .filter((m) => m.role === 'user' || m.role === 'assistant')
              .map((m) => ({
                id: m.id,
                role: m.role,
                content: m.text,
                ...(m.reasoningEffort ? { reasoningEffort: m.reasoningEffort } : {}),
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
    (updater: (prev: PersistedThreadsState) => PersistedThreadsState, opts?: { broadcast?: boolean }) => {
      const t0 = performance.now();
      const next = updater(threadsStateRef.current);
      threadsStateRef.current = next;
      setThreadsState(next);
      void sdk.storage.set(STORAGE_KEY, next).catch(() => {});
      scheduleCloudThreadSync(next);
      if (opts?.broadcast !== false) {
        try {
          broadcastRef.current?.postMessage({
            sender: windowSyncIdRef.current,
            threads: next.threads,
          });
        } catch {
          /* ignore broadcast errors */
        }
      }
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
              const reasoningEffort = normalizeReasoningEffort(m.reasoningEffort);
              uiMessages.push({
                id: typeof m.id === 'string' ? m.id : `cm-${id}-${i}`,
                role,
                text,
                ...(reasoningEffort ? { reasoningEffort } : {}),
                streaming: false,
              });
              apiMessages.push({ role, content: text });
            }
            if (uiMessages.length > 0) {
              const rawSource = c.titleSource;
              const titleSource: ThreadTitleSource =
                rawSource === 'user' || rawSource === 'generated' || rawSource === 'default'
                  ? rawSource
                  : local?.titleSource === 'user'
                    ? 'user'
                    : 'generated';
              byId.set(id, {
                id,
                title:
                  local?.titleSource === 'user' && rawSource !== 'user'
                    ? local.title
                    : typeof c.title === 'string' && c.title
                      ? c.title
                      : 'New chat',
                titleSource,
                titleUpdatedAt: typeof c.titleUpdatedAt === 'number' ? c.titleUpdatedAt : undefined,
                titleMessageCount:
                  typeof c.titleMessageCount === 'number' ? c.titleMessageCount : undefined,
                titleSubjectSignature:
                  typeof c.titleSubjectSignature === 'string' ? c.titleSubjectSignature : undefined,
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
      const cleanedThreads = saved.threads.map((t) => ({
        id: t.id,
        title: t.title || 'New chat',
        titleSource: (t.titleSource === 'user' || t.titleSource === 'generated' || t.titleSource === 'default'
          ? t.titleSource
          : !t.title || t.title === 'New Thread' || t.title === 'New chat'
            ? 'default'
            : 'generated') as ThreadTitleSource,
        titleUpdatedAt: typeof t.titleUpdatedAt === 'number' ? t.titleUpdatedAt : undefined,
        titleMessageCount: typeof t.titleMessageCount === 'number' ? t.titleMessageCount : undefined,
        titleSubjectSignature:
          typeof t.titleSubjectSignature === 'string' ? t.titleSubjectSignature : undefined,
        pinned: Boolean(t.pinned),
        archived: Boolean(t.archived),
        folder: typeof t.folder === 'string' && t.folder.trim() ? t.folder.trim() : undefined,
        workspaceId: typeof t.workspaceId === 'string' ? t.workspaceId : undefined,
        activeProjectSlug: typeof t.activeProjectSlug === 'string' ? t.activeProjectSlug : undefined,
        taskState: t.taskState && typeof t.taskState === 'object' ? t.taskState : null,
        createdAt: t.createdAt || Date.now(),
        updatedAt: t.updatedAt || Date.now(),
        uiMessages: Array.isArray(t.uiMessages)
          ? t.uiMessages.map((m) => {
              const effort = normalizeReasoningEffort(m.reasoningEffort ?? m.meta?.reasoningEffort);
              return {
                ...m,
                ...(effort ? { reasoningEffort: effort } : {}),
                streaming: false,
              };
            })
          : [],
        apiMessages: Array.isArray(t.apiMessages) ? t.apiMessages : [],
      }));
      const requestedThreadId =
        typeof sdk.app.launchArgs?.threadId === 'string' ? sdk.app.launchArgs.threadId : '';
      const forceNewWindowThread = Boolean(sdk.app.launchArgs?.newWindow);
      const openToNew =
        forceNewWindowThread || sdk.system?.settings?.store.getState().assistantOpenTo === 'new';
      const requestedThread = requestedThreadId
        ? cleanedThreads.find((t) => t.id === requestedThreadId)
        : undefined;
      const activeNonArchived =
        requestedThread ??
        cleanedThreads.find((t) => t.id === saved.activeThreadId && !t.archived) ??
        cleanedThreads.find((t) => !t.archived) ??
        cleanedThreads[0]!;
      let finalThreads: AssistantThread[] = cleanedThreads;
      let finalActiveId = activeNonArchived.id;
      if (!requestedThread && openToNew && activeNonArchived.uiMessages.length > 0) {
        const fresh = createThread();
        finalThreads = [fresh, ...cleanedThreads].slice(0, 60);
        finalActiveId = fresh.id;
      }
      const cleaned: PersistedThreadsState = {
        activeThreadId: finalActiveId,
        threads: finalThreads,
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

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const ch = new BroadcastChannel('toolbox_assistant_threads_v3');
        broadcastRef.current = ch;
        ch.onmessage = (ev: MessageEvent<{ sender?: string; threads?: AssistantThread[] }>) => {
          const data = ev.data;
          if (!data || data.sender === windowSyncIdRef.current || !Array.isArray(data.threads)) {
            return;
          }
          const incoming = data.threads;
          setThreadsState((prev) => {
            const byId = new Map<string, AssistantThread>();
            for (const t of prev.threads) byId.set(t.id, t);
            for (const inc of incoming) {
              const local = byId.get(inc.id);
              // Do not clobber a thread currently streaming in this window; merge metadata cleanly
              if (local && local.id === prev.activeThreadId && busyRef.current) {
                if (inc.titleSource === 'user' || (inc.titleUpdatedAt ?? 0) > (local.titleUpdatedAt ?? 0)) {
                  byId.set(inc.id, {
                    ...local,
                    title: inc.title,
                    titleSource: inc.titleSource,
                    titleUpdatedAt: inc.titleUpdatedAt,
                    titleMessageCount: inc.titleMessageCount,
                    titleSubjectSignature: inc.titleSubjectSignature,
                    pinned: inc.pinned,
                    archived: inc.archived,
                    folder: inc.folder,
                  });
                }
                continue;
              }
              if (!local || (inc.updatedAt ?? 0) >= (local.updatedAt ?? 0)) {
                byId.set(inc.id, {
                  ...inc,
                  uiMessages: inc.uiMessages.map((m) => ({ ...m, streaming: false })),
                });
              }
            }
            const merged = Array.from(byId.values()).slice(0, 60);
            const activeId = merged.some((t) => t.id === prev.activeThreadId)
              ? prev.activeThreadId
              : merged[0]?.id ?? prev.activeThreadId;
            const nextState = { activeThreadId: activeId, threads: merged };
            threadsStateRef.current = nextState;
            return nextState;
          });
        };
      } catch {
        broadcastRef.current = null;
      }
    }

    return () => {
      mounted = false;
      if (cloudSyncTimerRef.current) window.clearTimeout(cloudSyncTimerRef.current);
      titleCoordinatorRef.current.dispose();
      try {
        broadcastRef.current?.close();
      } catch {
        /* ignore */
      }
      broadcastRef.current = null;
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
      taskContinuityRegistry.clearThread(targetId);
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
      titleCoordinatorRef.current.cancel(targetId);
      updateThread(targetId, (t) => ({
        ...t,
        title: clean,
        titleSource: 'user',
        titleUpdatedAt: Date.now(),
        updatedAt: Date.now(),
      }));
    },
    [updateThread],
  );

  const scheduleIntelligentTitle = useCallback(
    (targetThreadId: string, opts?: { force?: boolean }) => {
      titleCoordinatorRef.current.schedule({
        threadId: targetThreadId,
        force: opts?.force,
        getThread: () => threadsStateRef.current.threads.find((t) => t.id === targetThreadId),
        getAccessToken: getFreshToken,
        refreshAccessToken: forceRefreshToken,
        applyTitle: (id, patch) => {
          updateThread(id, (t) => {
            if (!opts?.force && t.titleSource === 'user') return t;
            return {
              ...t,
              ...(patch.title ? { title: patch.title } : {}),
              titleSource: patch.titleSource,
              titleUpdatedAt: patch.titleUpdatedAt,
              titleMessageCount: patch.titleMessageCount,
              titleSubjectSignature: patch.titleSubjectSignature,
            };
          });
        },
      });
    },
    [forceRefreshToken, getFreshToken, updateThread],
  );

  const togglePinThread = useCallback(
    (targetId: string) => {
      updateThread(targetId, (t) => ({ ...t, pinned: !t.pinned }));
    },
    [updateThread],
  );

  const toggleArchiveThread = useCallback(
    (targetId: string) => {
      const target = threadsStateRef.current.threads.find((t) => t.id === targetId);
      if (!target) return;
      const nextArchived = !target.archived;
      if (nextArchived && targetId === threadsStateRef.current.activeThreadId && busyRef.current) {
        stopGeneration();
      }
      commitThreads((prev) => {
        const updated = prev.threads.map((t) =>
          t.id === targetId ? { ...t, archived: nextArchived, pinned: nextArchived ? false : t.pinned } : t,
        );
        if (nextArchived && prev.activeThreadId === targetId) {
          const fallback = updated.find((t) => !t.archived);
          if (fallback) {
            return { activeThreadId: fallback.id, threads: updated };
          }
          const fresh = createThread();
          return { activeThreadId: fresh.id, threads: [fresh, ...updated] };
        }
        return { ...prev, threads: updated };
      });
    },
    [commitThreads, stopGeneration],
  );

  const requestDeleteThread = useCallback(
    (targetId: string) => {
      const target = threadsStateRef.current.threads.find((t) => t.id === targetId);
      if (!target) return;
      if (target.uiMessages.length === 0) {
        deleteThread(targetId);
        return;
      }
      setDeleteThreadDialog({ threadId: target.id, title: target.title || 'Chat' });
    },
    [deleteThread],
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
      ...(t.uiMessages.length >= 2
        ? [
            {
              id: 'regenerate-title',
              label: 'Regenerate title',
              icon: 'refresh' as const,
              onSelect: () => scheduleIntelligentTitle(t.id, { force: true }),
            },
          ]
        : []),
      {
        id: 'folder',
        label: t.folder ? `Folder: ${t.folder}` : 'Set Folder',
        icon: 'folder',
        onSelect: () => setFolderDialog({ threadId: t.id, value: t.folder || '' }),
      },
      {
        id: 'open-new-window',
        label: 'Open in New Window',
        icon: 'externalLink',
        onSelect: () => {
          void sdk.system?.launchApp?.('com.toolbox.assistant', { threadId: t.id });
        },
      },
      {
        id: 'pin',
        label: t.pinned ? 'Unpin' : 'Pin to top',
        icon: 'pin',
        onSelect: () => togglePinThread(t.id),
      },
      {
        id: 'archive',
        label: t.archived ? 'Restore from archive' : 'Archive',
        icon: 'folder',
        onSelect: () => toggleArchiveThread(t.id),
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
        onSelect: () => requestDeleteThread(t.id),
      },
    ];
  }, [
    menuTargetThread,
    openThreadById,
    scheduleIntelligentTitle,
    togglePinThread,
    toggleArchiveThread,
    duplicateThread,
    downloadThreadMarkdown,
    requestDeleteThread,
  ]);

  const clearCurrentThread = useCallback(() => {
    if (busyRef.current) stopGeneration();
    titleCoordinatorRef.current.cancel(activeThread.id);
    updateThread(activeThread.id, (t) => ({
      ...t,
      title: 'New chat',
      titleSource: 'default',
      titleUpdatedAt: undefined,
      titleMessageCount: undefined,
      titleSubjectSignature: undefined,
      taskState: null,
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
    setAttachError(null);
    const list = Array.from(files).slice(0, MAX_ATTACHMENTS);
    const created: PendingAttachment[] = [];
    const errors: string[] = [];
    for (const file of list) {
      const check = validateAttachmentFile(file);
      if (!check.ok) {
        errors.push(check.error);
        continue;
      }
      const id = `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      if (check.kind === 'image') {
        const dataUrl = await readFileAsDataUrl(file).catch(() => '');
        if (dataUrl) {
          created.push({
            id,
            name: file.name,
            mimeType: file.type || 'image/png',
            size: file.size,
            kind: 'image',
            dataUrl,
          });
        } else {
          errors.push(`Could not read image "${file.name}".`);
        }
      } else {
        const textContent = await readFileAsText(file).catch(() => '');
        if (textContent !== '') {
          created.push({
            id,
            name: file.name,
            mimeType: file.type || 'text/plain',
            size: file.size,
            kind: 'text',
            textContent: textContent.slice(0, MAX_TEXT_ATTACHMENT_CHARS),
          });
        } else {
          errors.push(`"${file.name}" is empty or could not be read as UTF-8 text.`);
        }
      }
    }
    if (errors.length > 0) {
      setAttachError(errors[0]!);
    }
    if (created.length > 0) {
      setAttachments((prev) => [...prev, ...created].slice(0, MAX_ATTACHMENTS));
    }
  }, []);

  const runPrompt = useCallback(
    async (
      rawText: string,
      opts?: {
        attachments?: PendingAttachment[];
        truncateBeforeMsgId?: string;
        editedUserMessage?: UiMessage;
        customBaseUi?: UiMessage[];
        customBaseApi?: AssistantApiMessage[];
      },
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

      // Cancel any pending/in-flight title generation for this thread so it never races with the new turn
      titleCoordinatorRef.current.cancel(threadId);

      // Snapshot apiMessages so we can cleanly roll back on abort/error without dangling tool_calls
      let baseApiMessages = opts?.customBaseApi ? [...opts.customBaseApi] : [...startThread.apiMessages];
      let baseUiMessages = opts?.customBaseUi ? [...opts.customBaseUi] : [...startThread.uiMessages];

      if (!opts?.customBaseUi && opts?.truncateBeforeMsgId) {
        const idx = baseUiMessages.findIndex((m) => m.id === opts.truncateBeforeMsgId);
        if (idx >= 0) {
          const keptUserCount = baseUiMessages
            .slice(0, idx)
            .filter((m) => m.role === 'user').length;
          baseUiMessages = baseUiMessages.slice(0, idx);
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
      const userMsgId = opts?.editedUserMessage?.id ?? `u-${now.toString(36)}`;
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

      const userMessageEntry: UiMessage = opts?.editedUserMessage
        ? { ...opts.editedUserMessage, text: displayPrompt }
        : {
            id: userMsgId,
            role: 'user',
            text: displayPrompt,
            attachments: attList.map((a) => ({
              name: a.name,
              kind: a.kind,
              mimeType: a.mimeType,
              size: a.size,
              dataUrl: a.dataUrl,
              textContent: a.textContent,
            })),
          };

      updateThread(threadId, (t) => ({
        ...t,
        taskState: null,
        updatedAt: now,
        uiMessages: [
          ...baseUiMessages,
          userMessageEntry,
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
            scheduleIntelligentTitle(threadId);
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
            scheduleIntelligentTitle(threadId);
            return { ok: true, reply: direct.text };
          }
        }

        const token = await getFreshToken();
        const turnId = `turn-${now.toString(36)}`;
        const turnStartMs = performance.now();
        const liveSettings = sdk.system?.settings?.store.getState();

        const initialActiveProj = activeProjectRegistry.get(threadId);
        const initialArtifacts = taskContinuityRegistry.getArtifacts(threadId);
        const initialTask = taskContinuityRegistry.getActiveTask(threadId);
        const turnIntent = classifyIntent({
          prompt,
          hasAttachments: attList.length > 0,
          hasImageAttachment: attList.some((a) => a.kind === 'image'),
          useBrowser: useBrowserRef.current,
          activeProject: initialActiveProj,
          activeArtifacts: initialArtifacts,
          activeTask: initialTask,
          recentUiMessages: baseUiMessages,
        });

        taskContinuityRegistry.startOrUpdateTask(threadId, turnIntent, {
          projectSlug: initialActiveProj?.slug,
          artifactPath: initialArtifacts[0]?.path,
        });

        const presentationPolicy = selectPresentationPolicy({
          prompt,
          intent: turnIntent,
          prefs: {
            presentationMode: liveSettings?.assistantPresentationMode ?? 'adaptive',
            responseDetail: liveSettings?.assistantResponseDetail ?? 'balanced',
            learningStyle: liveSettings?.assistantLearningStyle ?? 'off',
            autonomyLevel: liveSettings?.assistantAutonomyLevel ?? 'balanced',
          },
        });

        const autoSuggestedWidget = presentationPolicy.suggestedWidget;
        let autoWidgetAttached = false;
        const attachSuggestedWidgetIfMissing = (cards: AssistantInlineCard[] | undefined): AssistantInlineCard[] | undefined => {
          if (!autoSuggestedWidget || autoWidgetAttached) return cards;
          const existing = cards ?? [];
          if (
            existing.some(
              (c) =>
                c.kind === 'interactive-widget' &&
                c.spec.widgetType === autoSuggestedWidget.widgetType,
            )
          ) {
            autoWidgetAttached = true;
            return existing;
          }
          autoWidgetAttached = true;
          return [...existing, { kind: 'interactive-widget', spec: autoSuggestedWidget }];
        };

        const executionBudget = getExecutionBudgetForIntent(turnIntent);
        const supervisor = new TurnExecutionSupervisor(executionBudget);
        const mindAndPersonaContext =
          turnIntent.primary === 'conversation' && turnIntent.complexity === 'trivial'
            ? ''
            : await buildLegacyMindAndPersonaContext(prompt, {
                personaOverride: liveSettings?.assistantPersona,
                memoryEnabled: liveSettings?.assistantLearns !== false,
              });

        let lastRouteMode: 'light' | 'quick' | 'auto' | 'fast' | 'reasoning' = 'auto';
        let lastProviderMeta: AssistantStreamMeta | null = null;
        let resolvedReasoningEffort: ReasoningEffort | undefined;
        let lastUsage: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } | null = null;
        let firstTokenMs: number | undefined;
        let lastPayloadBytes = 0;
        let completedRounds = 0;
        let budgetStopNotice = '';

        for (let round = 0; round < executionBudget.maxRounds; round++) {
          if (controller.signal.aborted) {
            throw new DOMException('Aborted by user', 'AbortError');
          }

          const budgetCheck = supervisor.isBudgetExhausted();
          if (budgetCheck.exhausted) {
            budgetStopNotice = budgetCheck.reason || 'Execution budget reached.';
            break;
          }

          const browserMode = useBrowserRef.current;
          const recentUserTexts = workingApiMessages
            .filter((m) => m.role === 'user')
            .slice(-2)
            .map((m) => (typeof m.content === 'string' ? m.content : prompt));

          const activeProj = activeProjectRegistry.get(threadId);
          const activeArtifacts = taskContinuityRegistry.getArtifacts(threadId);
          const activeTask = taskContinuityRegistry.getActiveTask(threadId);

          const toolSelection = await selectAssistantToolsForTurn(sdk, {
            useBrowser: browserMode,
            recentUserTexts,
            hasFile: attList.length > 0,
            hasActiveProject: Boolean(activeProj),
            hasActiveArtifact: activeArtifacts.length > 0,
            intent: turnIntent,
          });

          const hasImages = workingApiMessages.some(
            (m) => Array.isArray(m.content) && m.content.some((p) => p.type === 'image_url'),
          );
          const routeDecision = routeTurnToMode({
            intent: turnIntent,
            toolCount: toolSelection.selectedTools.length,
            messageCount: workingApiMessages.length,
            hasImages,
            round,
          });
          lastRouteMode = routeDecision.mode;

          const ctxStartMs = performance.now();
          const systemPromptBase = buildSystemPrompt(sdk, {
            useBrowser: browserMode,
            intent: turnIntent,
            presentationGuidance: presentationPolicy.promptGuidance,
          });
          const managedCtx = buildManagedContext({
            systemPrompt: systemPromptBase,
            history: workingApiMessages,
            activeProject: activeProj,
            activeArtifacts,
            activeTask,
            intent: turnIntent,
            disambiguationNotes: toolSelection.disambiguationNotes,
            mindAndPersonaContext,
            maxContextChars: routeDecision.maxContextChars,
          });
          sdk.system?.perf?.record(
            'runtime',
            'assistant:context-build',
            performance.now() - ctxStartMs,
          );

          const activeTools = routeDecision.allowToolSchemas ? toolSelection.selectedTools : undefined;
          lastPayloadBytes = managedCtx.estimatedChars + (activeTools ? toolSelection.estimatedToolBytes : 0);

          let roundText = '';
          const needsSeparator = accumulatedReply.trim().length > 0;
          let insertedSeparator = false;
          const requestId = `${turnId}-r${round}`;
          completedRounds = round + 1;

          const streamRes = await streamAssistantChat({
            messages: managedCtx.messages,
            tools: activeTools,
            mode: routeDecision.mode,
            turnId,
            requestId,
            accessToken: token,
            refreshAccessToken: forceRefreshToken,
            signal: controller.signal,
            onMeta: (meta) => {
              lastProviderMeta = meta;
              if (meta.reasoningEffort) {
                resolvedReasoningEffort = meta.reasoningEffort;
              }
              updateThreadTransient(threadId, (t) => ({
                ...t,
                uiMessages: t.uiMessages.map((m) =>
                  m.id === assistantMsgId
                    ? {
                        ...m,
                        meta,
                        ...(meta.reasoningEffort ? { reasoningEffort: meta.reasoningEffort } : {}),
                      }
                    : m,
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

          if (streamRes.providerMeta) {
            lastProviderMeta = streamRes.providerMeta;
            if (streamRes.providerMeta.reasoningEffort) {
              resolvedReasoningEffort = streamRes.providerMeta.reasoningEffort;
            }
          }
          if (streamRes.usage) lastUsage = streamRes.usage;
          if (typeof streamRes.clientFirstTokenMs === 'number') {
            if (firstTokenMs === undefined) firstTokenMs = streamRes.clientFirstTokenMs;
            sdk.system?.perf?.record('network', 'assistant:first-token', streamRes.clientFirstTokenMs);
          }

          const textFromStream = streamRes.content || roundText;

          if (streamRes.toolCalls.length === 0) {
            let completionStatus = supervisor.computeCompletionStatus();
            const stats = supervisor.getStats();
            const latestProj = activeProjectRegistry.get(threadId);
            const latestArt = taskContinuityRegistry.getArtifacts(threadId)[0];
            let nextTaskState: PersistedTaskState | null = null;

            if (
              completionStatus === 'completed' &&
              turnIntent.primary === 'development' &&
              latestProj?.backend === 'loom' &&
              stats.totalCalls > 0
            ) {
              const swCheck = evaluateSoftwareCompletion(latestProj);
              if (!swCheck.complete) {
                completionStatus = 'partial';
                nextTaskState = {
                  goal: displayPrompt,
                  status: 'partial',
                  completedSteps: swCheck.verified,
                  remainingSteps: swCheck.missing,
                  projectSlug: latestProj.slug,
                  artifactPath: latestArt?.path,
                  canContinue: true,
                  updatedAt: Date.now(),
                };
              }
            }

            taskContinuityRegistry.finalizeTask(threadId, completionStatus, {
              projectSlug: latestProj?.slug,
              artifactPath: latestArt?.path,
            });
            workingApiMessages = [
              ...workingApiMessages,
              { role: 'assistant', content: textFromStream || null },
            ];
            const finalEffort =
              streamRes.providerMeta?.reasoningEffort ?? resolvedReasoningEffort;
            updateThread(threadId, (t) => ({
              ...t,
              updatedAt: Date.now(),
              taskState: nextTaskState,
              uiMessages: t.uiMessages.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      streaming: false,
                      completionStatus,
                      cards: attachSuggestedWidgetIfMissing(m.cards),
                      meta: streamRes.providerMeta ?? m.meta,
                      ...(finalEffort ? { reasoningEffort: finalEffort } : {}),
                    }
                  : m,
              ),
              apiMessages: workingApiMessages,
            }));
            scheduleIntelligentTitle(threadId);
            const totalMs = Math.round(performance.now() - turnStartMs);
            sdk.system?.perf?.record('runtime', 'assistant:turn-total', totalMs);
            recordTurnTelemetry({
              turnId,
              timestamp: Date.now(),
              intent: turnIntent.primary,
              complexity: turnIntent.complexity,
              mode: lastRouteMode,
              ...summarizeTelemetryMeta(lastProviderMeta),
              firstTokenMs,
              totalMs,
              toolRounds: completedRounds,
              toolCalls: stats.totalCalls,
              parallelToolCalls: stats.parallelCalls,
              retries: stats.retries,
              failureCategories: stats.failureCategories,
              estimatedPayloadBytes: lastPayloadBytes,
              usage: lastUsage,
              completionStatus,
            });
            const finalReply = accumulatedReply || textFromStream;
            if (liveSettings?.assistantAutoSpeak && finalReply.trim()) {
              setSpeakingMsgId(assistantMsgId);
              void speakAssistantText(finalReply, {
                getAccessToken: getFreshToken,
                voice: liveSettings.assistantVoice,
                rate: liveSettings.assistantSpeechRate || 1,
                onEnd: () => setSpeakingMsgId((cur) => (cur === assistantMsgId ? null : cur)),
              });
            }
            return { ok: true, reply: finalReply };
          }

          // Deduplicate identical (name, args) calls BEFORE parallel batching so identical calls never race
          const uniqueCalls: typeof streamRes.toolCalls = [];
          const duplicateCallMap = new Map<string, string>(); // duplicate tc.id -> primary tc.id
          const primaryIdByKey = new Map<string, string>();
          for (const tc of streamRes.toolCalls) {
            const key = `${tc.function.name}::${tc.function.arguments.trim()}`;
            const existingPrimary = primaryIdByKey.get(key);
            if (existingPrimary) {
              duplicateCallMap.set(tc.id, existingPrimary);
            } else {
              primaryIdByKey.set(key, tc.id);
              uniqueCalls.push(tc);
            }
          }

          // Partition unique tool calls into parallel-safe read batches and sequential mutation barriers
          const batches = partitionToolBatch(uniqueCalls, (name, rawArgs) =>
            isToolConfirmationRequired(name, sdk, rawArgs),
          );
          const responseByCallId = new Map<string, AssistantApiMessage>();
          const executedInRound = new Map<string, string>();

          const runSingleToolCall = async (tc: (typeof streamRes.toolCalls)[number]): Promise<void> => {
            if (controller.signal.aborted) {
              throw new DOMException('Aborted by user', 'AbortError');
            }
            const toolName = tc.function.name;
            const argsPreview = summarizeArgs(tc.function.arguments);
            const dedupeKey = `${toolName}::${tc.function.arguments.trim()}`;
            if (executedInRound.has(dedupeKey)) {
              responseByCallId.set(tc.id, {
                role: 'tool',
                tool_call_id: tc.id,
                name: toolName,
                content: executedInRound.get(dedupeKey)!,
              });
              return;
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
              const deniedOutcome = {
                ok: false,
                error: `User denied permission to run "${toolName}".`,
                summary: 'Denied by user',
              };
              const evalDenied = classifyToolFailure(toolName, deniedOutcome, true);
              supervisor.recordOutcome(toolName, tc.function.arguments, deniedOutcome, evalDenied);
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
              const deniedPayload = formatToolResultForModel(toolName, deniedOutcome, evalDenied);
              executedInRound.set(dedupeKey, deniedPayload);
              responseByCallId.set(tc.id, {
                role: 'tool',
                tool_call_id: tc.id,
                name: toolName,
                content: deniedPayload,
              });
              return;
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
            let attempt = 0;
            let outcome = await executeAssistantTool(sdk, toolName, tc.function.arguments, {
              threadId,
            });
            let evaluation = classifyToolFailure(toolName, outcome, false);

            // Bounded automatic retry ONLY for idempotent read/network transient failures
            while (!outcome.ok && supervisor.canAutoRetry(toolName, evaluation, attempt)) {
              attempt += 1;
              supervisor.recordRetry();
              updateThreadTransient(threadId, (t) => ({
                ...t,
                uiMessages: t.uiMessages.map((m) =>
                  m.id === assistantMsgId
                    ? {
                        ...m,
                        traces: (m.traces ?? []).map((tr) =>
                          tr.id === tc.id
                            ? { ...tr, status: 'retrying', summary: `Retrying (${attempt})…` }
                            : tr,
                        ),
                      }
                    : m,
                ),
              }));
              await new Promise((r) => window.setTimeout(r, 350));
              if (controller.signal.aborted) {
                throw new DOMException('Aborted by user', 'AbortError');
              }
              outcome = await executeAssistantTool(sdk, toolName, tc.function.arguments, {
                threadId,
              });
              evaluation = classifyToolFailure(toolName, outcome, false);
            }

            const toolDurationMs = Math.round(performance.now() - toolStartMs);
            sdk.system?.perf?.record('runtime', 'assistant:tool-exec', toolDurationMs);
            supervisor.recordOutcome(toolName, tc.function.arguments, outcome, evaluation);

            if (outcome.ok) {
              taskContinuityRegistry.recordStepCompletion(
                threadId,
                toolDisplayLabel(toolName),
                dedupeKey,
              );
            }

            // Track saved/read artifacts for contextual follow-ups ("make it shorter")
            if (outcome.ok && (toolName === 'save_artifact' || toolName === 'read_artifact') && outcome.data && typeof outcome.data === 'object') {
              const d = outcome.data as Record<string, unknown>;
              if (typeof d.path === 'string' && typeof d.filename === 'string') {
                taskContinuityRegistry.recordArtifact(threadId, {
                  path: d.path,
                  filename: d.filename,
                  title: typeof d.title === 'string' ? d.title : d.filename,
                  format:
                    d.format === 'markdown' || d.format === 'csv' || d.format === 'json' || d.format === 'code'
                      ? d.format
                      : 'text',
                  version: d.updated ? 2 : 1,
                  bytes: typeof d.bytes === 'number' ? d.bytes : 0,
                  updatedAt: Date.now(),
                });
              }
            }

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
                              status: outcome.ok ? 'done' : outcome.timedOut ? 'timed-out' : 'error',
                              summary: outcome.summary,
                              durationMs: toolDurationMs,
                            }
                          : tr,
                      ),
                      cards: outcome.card ? [...(m.cards ?? []), outcome.card] : m.cards,
                    }
                  : m,
              ),
            }));

            const resultPayload = formatToolResultForModel(toolName, outcome, evaluation);
            executedInRound.set(dedupeKey, resultPayload);
            responseByCallId.set(tc.id, {
              role: 'tool',
              tool_call_id: tc.id,
              name: toolName,
              content: resultPayload,
            });
          };

          for (const batch of batches) {
            if (batch.kind === 'parallel' && batch.calls.length > 1) {
              supervisor.recordParallelBatch(batch.calls.length);
              await Promise.all(batch.calls.map((tc) => runSingleToolCall(tc)));
            } else {
              for (const tc of batch.calls) {
                await runSingleToolCall(tc);
              }
            }
          }

          // Reassemble tool responses in exact deterministic toolCalls order (reusing primary result for duplicates)
          const toolResponses: AssistantApiMessage[] = streamRes.toolCalls
            .map((tc) => {
              const direct = responseByCallId.get(tc.id);
              if (direct) return direct;
              const primaryId = duplicateCallMap.get(tc.id);
              const primaryRes = primaryId ? responseByCallId.get(primaryId) : undefined;
              return primaryRes
                ? { ...primaryRes, tool_call_id: tc.id }
                : undefined;
            })
            .filter((r): r is AssistantApiMessage => Boolean(r));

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

        const finalStatus = supervisor.computeCompletionStatus();
        const finalStats = supervisor.getStats();
        const latestProjAfterLimit = activeProjectRegistry.get(threadId);
        const latestTaskAfterLimit = taskContinuityRegistry.getActiveTask(threadId);
        const swCheckAfterLimit =
          turnIntent.primary === 'development' && latestProjAfterLimit?.backend === 'loom'
            ? evaluateSoftwareCompletion(latestProjAfterLimit)
            : null;
        const resolvedPartialStatus =
          swCheckAfterLimit?.complete && finalStatus === 'completed'
            ? 'completed'
            : finalStatus === 'completed'
              ? 'partial'
              : finalStatus;

        // If we hit the tool-step budget without a concluding answer, perform one clean
        // no-tools synthesis pass so the user gets an accurate progress report instead of a dead end.
        if (!accumulatedReply.trim() && !controller.signal.aborted) {
          try {
            const synthCtx = buildManagedContext({
              systemPrompt: buildSystemPrompt(sdk, {
                useBrowser: false,
                intent: turnIntent,
                presentationGuidance:
                  'Summarize concisely what was completed and verified so far, list any exact remaining steps, and tell the user they can click "Continue task" to finish from this exact checkpoint without repeating completed work.',
              }),
              history: [
                ...workingApiMessages,
                {
                  role: 'user',
                  content:
                    'Summarize verified progress so far and list the exact remaining steps clearly.',
                },
              ],
              activeProject: latestProjAfterLimit,
              activeTask: latestTaskAfterLimit,
              intent: turnIntent,
              maxContextChars: 24_000,
            });
            const synth = await streamAssistantChat({
              messages: synthCtx.messages,
              tools: undefined,
              mode: 'quick',
              turnId,
              requestId: `${turnId}-synth`,
              accessToken: token,
              refreshAccessToken: forceRefreshToken,
              signal: controller.signal,
              onDelta: (delta) => {
                accumulatedReply += delta;
                updateThreadTransient(threadId, (t) => ({
                  ...t,
                  uiMessages: t.uiMessages.map((m) =>
                    m.id === assistantMsgId ? { ...m, text: `${m.text}${delta}` } : m,
                  ),
                }));
              },
            });
            if (synth.content && !accumulatedReply.trim()) {
              accumulatedReply = synth.content;
            }
          } catch {
            /* fall back to structured local status summary below */
          }
        }

        const persistedTaskState: PersistedTaskState = {
          goal: displayPrompt,
          status: resolvedPartialStatus,
          completedSteps:
            swCheckAfterLimit?.verified.length
              ? swCheckAfterLimit.verified
              : latestTaskAfterLimit?.completedSteps ?? [],
          remainingSteps:
            swCheckAfterLimit?.missing.length
              ? swCheckAfterLimit.missing
              : latestTaskAfterLimit?.remainingSteps ?? ['Complete remaining workflow steps'],
          projectSlug: latestProjAfterLimit?.slug,
          artifactPath: taskContinuityRegistry.getArtifacts(threadId)[0]?.path,
          canContinue: resolvedPartialStatus !== 'completed',
          updatedAt: Date.now(),
        };

        taskContinuityRegistry.finalizeTask(threadId, resolvedPartialStatus, {
          projectSlug: latestProjAfterLimit?.slug,
        });
        recordTurnTelemetry({
          turnId,
          timestamp: Date.now(),
          intent: turnIntent.primary,
          complexity: turnIntent.complexity,
          mode: lastRouteMode,
          ...summarizeTelemetryMeta(lastProviderMeta),
          firstTokenMs,
          totalMs: Math.round(performance.now() - turnStartMs),
          toolRounds: completedRounds,
          toolCalls: finalStats.totalCalls,
          parallelToolCalls: finalStats.parallelCalls,
          retries: finalStats.retries,
          failureCategories: finalStats.failureCategories,
          estimatedPayloadBytes: lastPayloadBytes,
          usage: lastUsage,
          completionStatus: resolvedPartialStatus,
        });
        const fallbackSummary =
          accumulatedReply.trim() ||
          budgetStopNotice ||
          `Paused after ${completedRounds} tool steps to keep execution bounded. Completed: ${
            persistedTaskState.completedSteps.join(', ') || 'initial steps'
          }. Click "Continue task" below to resume from this checkpoint without repeating finished steps.`;
        updateThread(threadId, (t) => ({
          ...t,
          taskState: persistedTaskState.canContinue ? persistedTaskState : null,
          uiMessages: t.uiMessages.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  streaming: false,
                  completionStatus: resolvedPartialStatus,
                  cards: attachSuggestedWidgetIfMissing(m.cards),
                  ...(resolvedReasoningEffort ? { reasoningEffort: resolvedReasoningEffort } : {}),
                  text: m.text || fallbackSummary,
                }
              : m,
          ),
        }));
        scheduleIntelligentTitle(threadId);
        return { ok: true, reply: accumulatedReply || fallbackSummary };
      } catch (err) {
        const aborted =
          (err instanceof DOMException && err.name === 'AbortError') ||
          (err instanceof Error && err.name === 'AbortError');
        if (aborted) {
          taskContinuityRegistry.recordInterruptedTurn(threadId, displayPrompt, accumulatedReply);
          // Preserve the user's prompt and any partial streamed output in apiMessages so
          // "Continue where we stopped" has full conversational context without dangling tool_calls.
          const stoppedApiHistory: AssistantApiMessage[] = [
            ...workingApiMessages,
            {
              role: 'assistant',
              content: accumulatedReply.trim()
                ? `${accumulatedReply.trim()}\n\n[Generation stopped by user]`
                : '[Generation stopped by user before completion]',
            },
          ];
          updateThread(threadId, (t) => ({
            ...t,
            updatedAt: Date.now(),
            apiMessages: stoppedApiHistory,
            uiMessages: t.uiMessages.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    streaming: false,
                    completionStatus: 'cancelled',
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
        taskContinuityRegistry.finalizeTask(threadId, 'blocked_infrastructure');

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
            scheduleIntelligentTitle(threadId);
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
      scheduleIntelligentTitle,
      sdk,
      updateThread,
      updateThreadTransient,
    ],
  );

  const runPromptRef = useRef(runPrompt);
  runPromptRef.current = runPrompt;

  const menuActionRef = useRef<(actionId: string) => void>(() => {});
  menuActionRef.current = (actionId: string) => {
    if (actionId === 'ast:new-window') {
      void sdk.system?.launchApp?.('com.toolbox.assistant', { newWindow: true });
    } else if (actionId === 'ast:open-chat-window') {
      void sdk.system?.launchApp?.('com.toolbox.assistant', { threadId: activeThread.id });
    } else if (actionId === 'ast:new-thread') {
      createNewThread();
    } else if (actionId === 'ast:search-in-chat') {
      setInConvSearchOpen((v) => !v);
    } else if (actionId === 'ast:clear-thread') {
      clearCurrentThread();
    } else if (actionId === 'ast:toggle-sidebar') {
      setSidebarOpen((v) => !v);
    } else if (actionId === 'ast:distraction-free') {
      setDistractionFree((v) => {
        if (!v) setSidebarOpen(false);
        return !v;
      });
    } else if (actionId === 'ast:width-compact') {
      setResponseWidth('compact');
    } else if (actionId === 'ast:width-standard') {
      setResponseWidth('standard');
    } else if (actionId === 'ast:width-wide') {
      setResponseWidth('wide');
    } else if (actionId === 'ast:density-compact') {
      setReadingDensity('compact');
    } else if (actionId === 'ast:density-comfortable') {
      setReadingDensity('comfortable');
    } else if (actionId === 'ast:density-spacious') {
      setReadingDensity('spacious');
    }
  };

  // Sync TopBar File, Thread, and View menus cleanly using existing MenuRegistry
  useEffect(() => {
    void sdk.menus
      .setMenus([
        {
          id: 'file',
          label: 'File',
          items: [
            { id: 'ast:open-chat-window', label: 'Open Current Chat in New Window' },
          ],
        },
        {
          id: 'thread',
          label: 'Thread',
          items: [
            { id: 'ast:new-thread', label: 'New Thread' },
            { id: 'ast:search-in-chat', label: 'Search in Conversation' },
            { id: 'ast:toggle-sidebar', label: 'Toggle History Sidebar' },
            { id: 'ast:clear-thread', label: 'Clear Current Thread', separator: true },
          ],
        },
        {
          id: 'view',
          label: 'View',
          items: [
            { id: 'ast:distraction-free', label: 'Distraction-Free Reading', checked: distractionFree },
            { id: 'ast:width-compact', label: 'Response Width: Compact', checked: responseWidth === 'compact', separator: true },
            { id: 'ast:width-standard', label: 'Response Width: Standard', checked: responseWidth === 'standard' },
            { id: 'ast:width-wide', label: 'Response Width: Wide', checked: responseWidth === 'wide' },
            { id: 'ast:density-compact', label: 'Density: Compact', checked: readingDensity === 'compact', separator: true },
            { id: 'ast:density-comfortable', label: 'Density: Comfortable', checked: readingDensity === 'comfortable' },
            { id: 'ast:density-spacious', label: 'Density: Spacious', checked: readingDensity === 'spacious' },
          ],
        },
      ])
      .catch(() => {});
  }, [sdk.menus, distractionFree, responseWidth, readingDensity]);

  useEffect(() => {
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
      // Always stop any prior playback session first to prevent duplicate playback
      stopAssistantSpeech();
      if (!msg.text.trim()) {
        setSpeakingMsgId(null);
        return;
      }
      setSpeakingMsgId(msg.id);
      const liveSettings = sdk.system?.settings?.store.getState();
      void speakAssistantText(msg.text, {
        getAccessToken: getFreshToken,
        voice: liveSettings?.assistantVoice,
        rate: liveSettings?.assistantSpeechRate || 1,
        onEnd: () => setSpeakingMsgId((cur) => (cur === msg.id ? null : cur)),
      });
    },
    [getFreshToken, sdk.system?.settings, speakingMsgId],
  );

  const handleCopyMessage = useCallback((msg: UiMessage) => {
    const payload = formatMessageForCopy(msg);
    if (!payload) return;
    const confirm = () => {
      setCopiedMsgId(msg.id);
      setTimeout(() => setCopiedMsgId((cur) => (cur === msg.id ? null : cur)), 1400);
    };
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(payload).then(confirm).catch(() => {
        confirm();
      });
    } else {
      confirm();
    }
  }, []);

  const handleRetryError = useCallback(
    (errorMsgId: string) => {
      if (busyRef.current) return;
      const msgs = activeThread.uiMessages;
      const idx = msgs.findIndex((m) => m.id === errorMsgId);
      if (idx <= 0) return;
      for (let i = idx - 1; i >= 0; i--) {
        if (msgs[i]!.role === 'user') {
          const userMsg = msgs[i]!;
          const restoredAtts: PendingAttachment[] = (userMsg.attachments ?? []).map((a, idx2) => ({
            id: `err-re-${idx2}`,
            name: a.name,
            kind: a.kind,
            mimeType: a.mimeType || (a.kind === 'image' ? 'image/png' : 'text/plain'),
            size: a.size,
            dataUrl: a.dataUrl,
            textContent: a.textContent,
          }));
          void runPrompt(userMsg.text, {
            attachments: restoredAtts,
            truncateBeforeMsgId: userMsg.id,
          });
          return;
        }
      }
    },
    [activeThread.uiMessages, runPrompt],
  );

  const handleStartEdit = useCallback((msg: UiMessage) => {
    setEditingMsg({ id: msg.id, text: msg.text });
  }, []);

  const handleCommitEdit = useCallback(
    (msgId: string) => {
      if (!editingMsg || editingMsg.id !== msgId) return;
      if (busyRef.current) stopGeneration();
      const thread = threadsStateRef.current.threads.find(
        (t) => t.id === threadsStateRef.current.activeThreadId,
      );
      if (!thread) return;
      const prepared = prepareUserMessageEdit(thread, msgId, editingMsg.text);
      setEditingMsg(null);
      if (!prepared.ok) return;
      // Clear superseded branch's active task state so Branch 1 cannot contaminate Branch 2
      taskContinuityRegistry.clearActiveTask(thread.id);
      const rerunAttachments: PendingAttachment[] = prepared.preservedAttachments.map((a, i) => ({
        id: `ed-${i}`,
        name: a.name,
        kind: a.kind,
        mimeType: a.mimeType || (a.kind === 'image' ? 'image/png' : 'text/plain'),
        size: a.size,
        dataUrl: a.dataUrl,
        textContent: a.textContent,
      }));
      void runPrompt(prepared.editedMessage.text, {
        attachments: rerunAttachments,
        editedUserMessage: prepared.editedMessage,
        customBaseUi: prepared.prefixUi,
        customBaseApi: prepared.prefixApi,
      });
    },
    [editingMsg, runPrompt, stopGeneration],
  );

  const handleSwitchBranch = useCallback(
    (msgId: string, branchIndex: number) => {
      if (busyRef.current) return;
      taskContinuityRegistry.clearActiveTask(activeThread.id);
      updateThread(activeThread.id, (t) => switchMessageBranch(t, msgId, branchIndex));
    },
    [activeThread.id, updateThread],
  );

  const handleDeleteMessage = useCallback(
    (msgId: string) => {
      if (busyRef.current) return;
      updateThread(activeThread.id, (t) => deleteMessageFromThread(t, msgId));
    },
    [activeThread.id, updateThread],
  );

  const handleContinuePersistedTask = useCallback(() => {
    if (busyRef.current || !activeThread.taskState) return;
    const remaining = activeThread.taskState.remainingSteps.join(', ');
    const slugHint = activeThread.taskState.projectSlug
      ? ` in project "${activeThread.taskState.projectSlug}"`
      : '';
    void runPrompt(
      `Continue the unfinished task${slugHint} from the last checkpoint without repeating already-completed steps. Remaining steps: ${remaining || 'finish and verify all deliverables'}.`,
    );
  }, [activeThread.taskState, runPrompt]);

  const handleBulkArchiveSelected = useCallback(() => {
    if (selectedThreadIds.length === 0) return;
    const picked = new Set(selectedThreadIds);
    commitThreads((prev) => {
      const next = prev.threads.map((t) =>
        picked.has(t.id) ? { ...t, archived: !showArchivedThreads, pinned: false } : t,
      );
      const active = next.find((t) => t.id === prev.activeThreadId && !t.archived) ?? next.find((t) => !t.archived) ?? createThread();
      return {
        activeThreadId: active.id,
        threads: next.some((t) => t.id === active.id) ? next : [active, ...next],
      };
    });
    setSelectedThreadIds([]);
    setBulkMode(false);
  }, [commitThreads, selectedThreadIds, showArchivedThreads]);

  const handleBulkDeleteSelected = useCallback(() => {
    if (selectedThreadIds.length === 0) return;
    const picked = new Set(selectedThreadIds);
    commitThreads((prev) => {
      const remaining = prev.threads.filter((t) => !picked.has(t.id));
      if (remaining.length === 0) {
        const fresh = createThread();
        return { activeThreadId: fresh.id, threads: [fresh] };
      }
      const nextActive = remaining.some((t) => t.id === prev.activeThreadId)
        ? prev.activeThreadId
        : remaining[0]!.id;
      return { activeThreadId: nextActive, threads: remaining };
    });
    setSelectedThreadIds([]);
    setBulkMode(false);
  }, [commitThreads, selectedThreadIds]);

  const openMemoryDialog = useCallback(() => {
    setMemoryDialogOpen(true);
    void listAssistantMemoryFacts().then(setMemoryFacts);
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

  // Auto-submit prompt (and optional consented VFS attachments) if launched with launchArgs.prompt
  useEffect(() => {
    const p = typeof sdk.app.launchArgs?.prompt === 'string' ? sdk.app.launchArgs.prompt.trim() : '';
    const rawPaths = Array.isArray(sdk.app.launchArgs?.attachmentPaths)
      ? (sdk.app.launchArgs.attachmentPaths as unknown[]).filter(
          (x): x is string => typeof x === 'string' && x.trim().length > 0,
        )
      : [];
    if ((p || rawPaths.length > 0) && !initialLaunchPromptRanRef.current && !busyRef.current) {
      initialLaunchPromptRanRef.current = true;
      void (async () => {
        const loadedAttachments: PendingAttachment[] = [];
        if (rawPaths.length > 0 && sdk.system?.vfsRoot) {
          for (const vfsPath of rawPaths.slice(0, MAX_ATTACHMENTS)) {
            try {
              const stat = await sdk.system.vfsRoot.stat(vfsPath);
              const bytes = await sdk.system.vfsRoot.readFile(vfsPath);
              const mimeType = stat.mimeType || 'application/octet-stream';
              const isImage =
                mimeType.startsWith('image/') ||
                /\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(stat.name);
              if (isImage) {
                let bin = '';
                for (let i = 0; i < bytes.byteLength; i++) bin += String.fromCharCode(bytes[i]!);
                loadedAttachments.push({
                  id: `vfs-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
                  name: stat.name,
                  kind: 'image',
                  mimeType,
                  size: bytes.byteLength,
                  dataUrl: `data:${mimeType};base64,${btoa(bin)}`,
                });
              } else {
                loadedAttachments.push({
                  id: `vfs-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
                  name: stat.name,
                  kind: 'text',
                  mimeType,
                  size: bytes.byteLength,
                  textContent: new TextDecoder().decode(bytes),
                });
              }
            } catch {
              /* skip unreadable staged attachment */
            }
          }
        }
        await runPrompt(p, loadedAttachments.length > 0 ? { attachments: loadedAttachments } : undefined);
      })();
    }
  }, [sdk.app.launchArgs?.prompt, sdk.app.launchArgs?.attachmentPaths, sdk.system?.vfsRoot, runPrompt]);

  return (
    <div
      className="tb-ast-shell"
      data-side={sidebarOpen ? 'open' : 'closed'}
      data-response-width={responseWidth}
      data-reading-density={readingDensity}
      data-distraction-free={distractionFree ? '1' : '0'}
    >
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
              <div className="tb-ast-sidebar-controls">
                <div className="tb-ast-seg" role="tablist" aria-label="Conversation filter">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={!showArchivedThreads}
                    className={`tb-ast-seg-btn${!showArchivedThreads ? ' is-active' : ''}`}
                    tabIndex={sidebarOpen ? 0 : -1}
                    onClick={() => setShowArchivedThreads(false)}
                  >
                    Active
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={showArchivedThreads}
                    className={`tb-ast-seg-btn${showArchivedThreads ? ' is-active' : ''}`}
                    tabIndex={sidebarOpen ? 0 : -1}
                    onClick={() => setShowArchivedThreads(true)}
                  >
                    Archived{archivedCount > 0 ? ` (${archivedCount})` : ''}
                  </button>
                </div>
                <button
                  type="button"
                  className="tb-ast-seg-btn"
                  tabIndex={sidebarOpen ? 0 : -1}
                  aria-label={threadSort === 'recent' ? 'Sort conversations alphabetically' : 'Sort conversations by recent'}
                  title={threadSort === 'recent' ? 'Sorted: Recent' : 'Sorted: A–Z'}
                  onClick={() => setThreadSort((s) => (s === 'recent' ? 'title' : 'recent'))}
                >
                  {threadSort === 'recent' ? 'Recent' : 'A–Z'}
                </button>
                <button
                  type="button"
                  className={`tb-ast-seg-btn${bulkMode ? ' is-active' : ''}`}
                  tabIndex={sidebarOpen ? 0 : -1}
                  aria-label="Bulk select conversations"
                  onClick={() => {
                    setBulkMode((v) => !v);
                    setSelectedThreadIds([]);
                  }}
                >
                  {bulkMode ? 'Done' : 'Select'}
                </button>
              </div>
              {availableFolders.length > 0 ? (
                <div className="tb-ast-widget-presets" style={{ marginTop: 6 }} role="group" aria-label="Folder filter">
                  <button
                    type="button"
                    className={`tb-ast-widget-chip${folderFilter === 'all' ? ' is-active' : ''}`}
                    tabIndex={sidebarOpen ? 0 : -1}
                    onClick={() => setFolderFilter('all')}
                  >
                    All
                  </button>
                  {availableFolders.map((f) => (
                    <button
                      key={f}
                      type="button"
                      className={`tb-ast-widget-chip${folderFilter === f ? ' is-active' : ''}`}
                      tabIndex={sidebarOpen ? 0 : -1}
                      onClick={() => setFolderFilter(f)}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              ) : null}
              {bulkMode && selectedThreadIds.length > 0 ? (
                <div className="tb-ast-bulk-bar">
                  <span>{selectedThreadIds.length} selected</span>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <Button size="sm" variant="ghost" onClick={handleBulkArchiveSelected}>
                      {showArchivedThreads ? 'Restore' : 'Archive'}
                    </Button>
                    <Button size="sm" variant="danger" onClick={handleBulkDeleteSelected}>
                      Delete
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
            <nav className="tb-ast-thread-list" aria-label="Conversation history">
              {groupedThreads.length === 0 ? (
                <div className="tb-ast-convs-empty">
                  {showArchivedThreads ? 'No archived chats.' : 'No matching chats.'}
                </div>
              ) : (
                groupedThreads.map((group) => (
                  <div key={group.label} className="tb-ast-thread-group">
                    <div className="tb-ast-convs-h">{group.label}</div>
                    {group.items.map((t) => {
                      const isMenuOpen = threadMenu?.threadId === t.id;
                      const snippet = threadSearch.trim()
                        ? findThreadSearchSnippet(t, threadSearch)
                        : null;
                      const isSelected = selectedThreadIds.includes(t.id);
                      return (
                        <div
                          key={t.id}
                          className={`tb-ast-thread-item${t.id === activeThread.id ? ' is-active' : ''}${isMenuOpen ? ' is-menu-open' : ''}`}
                          onClick={() => {
                            if (bulkMode) {
                              setSelectedThreadIds((prev) =>
                                prev.includes(t.id)
                                  ? prev.filter((id) => id !== t.id)
                                  : [...prev, t.id],
                              );
                            } else {
                              openThreadById(t.id);
                            }
                          }}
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
                          {bulkMode ? (
                            <input
                              type="checkbox"
                              checked={isSelected}
                              aria-label={`Select ${t.title}`}
                              onChange={() => {}}
                              style={{ marginRight: 6 }}
                            />
                          ) : null}
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <span className="tb-ast-thread-title">{t.title}</span>
                            {t.folder ? (
                              <span className="tb-ast-thread-folder-tag">{t.folder}</span>
                            ) : null}
                            {snippet ? (
                              <span className="tb-ast-thread-snippet">{snippet}</span>
                            ) : null}
                          </div>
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

          {inConvSearchOpen ? (
            <div className="tb-ast-search-bar" role="search" aria-label="Search within conversation">
              <Icon name="search" size={13} />
              <input
                type="search"
                aria-label="Find in current conversation"
                placeholder="Find in this conversation…"
                autoFocus
                value={inConvSearchQuery}
                onChange={(e) => setInConvSearchQuery(e.target.value)}
              />
              {inConvSearchQuery.trim() ? (
                <span className="tb-ast-widget-muted">
                  {
                    activeThread.uiMessages.filter((m) =>
                      m.text.toLowerCase().includes(inConvSearchQuery.trim().toLowerCase()),
                    ).length
                  }{' '}
                  match(es)
                </span>
              ) : null}
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setInConvSearchOpen(false);
                  setInConvSearchQuery('');
                }}
              >
                Close
              </Button>
            </div>
          ) : null}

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
                editingMsgId={editingMsg?.id ?? null}
                editingText={editingMsg?.text ?? ''}
                sdk={sdk}
                onCopy={handleCopyMessage}
                onStartEdit={handleStartEdit}
                onChangeEditText={(text) =>
                  setEditingMsg((prev) => (prev ? { ...prev, text } : null))
                }
                onCancelEdit={() => setEditingMsg(null)}
                onCommitEdit={handleCommitEdit}
                onSwitchBranch={handleSwitchBranch}
                onDeleteMessage={handleDeleteMessage}
                onToggleSpeak={handleToggleSpeak}
                onRetryError={handleRetryError}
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
            {activeThread.taskState?.canContinue && !busy ? (
              <div className="tb-ast-task-continue-bar" role="status">
                <div style={{ minWidth: 0 }}>
                  <strong>Task paused ({activeThread.taskState.status})</strong>
                  {activeThread.taskState.remainingSteps.length > 0 ? (
                    <span className="tb-ast-widget-muted" style={{ marginLeft: 8 }}>
                      Remaining: {activeThread.taskState.remainingSteps.join(', ')}
                    </span>
                  ) : null}
                </div>
                <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                  <Button size="sm" variant="primary" onClick={handleContinuePersistedTask}>
                    Continue task
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => updateThread(activeThread.id, (t) => ({ ...t, taskState: null }))}
                  >
                    Dismiss
                  </Button>
                </div>
              </div>
            ) : null}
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

              {attachError ? (
                <div className="tb-ast-attach-err" role="alert">
                  <span>{attachError}</span>
                  <button
                    type="button"
                    className="tb-ast-attach-remove"
                    aria-label="Dismiss attachment error"
                    onClick={() => setAttachError(null)}
                  >
                    <Icon name="close" size={12} />
                  </button>
                </div>
              ) : null}

              {attachments.length > 0 ? (
                <div className="tb-ast-attachments">
                  {attachments.map((att) => (
                    <span key={att.id} className="tb-ast-attach-chip">
                      {att.kind === 'image' && att.dataUrl ? (
                        <img src={att.dataUrl} alt={att.name} className="tb-ast-attach-thumb" />
                      ) : (
                        <Icon name={att.kind === 'image' ? 'image' : 'file'} size={12} />
                      )}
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
                  <button
                    type="button"
                    className="tb-ast-icon-btn"
                    aria-label="Assistant Memory"
                    title="Manage Assistant memory"
                    disabled={busy}
                    onClick={openMemoryDialog}
                  >
                    <Icon name="clipboard" size={15} />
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

      <Dialog
        open={Boolean(folderDialog)}
        title="Assign Conversation Folder"
        onClose={() => setFolderDialog(null)}
        footer={
          <>
            <Button size="sm" onClick={() => setFolderDialog(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                if (folderDialog) {
                  const clean = folderDialog.value.trim().slice(0, 32) || undefined;
                  updateThread(folderDialog.threadId, (t) => ({ ...t, folder: clean }));
                  setFolderDialog(null);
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
            if (folderDialog) {
              const clean = folderDialog.value.trim().slice(0, 32) || undefined;
              updateThread(folderDialog.threadId, (t) => ({ ...t, folder: clean }));
              setFolderDialog(null);
            }
          }}
        >
          <input
            type="text"
            className="tb-input"
            aria-label="Folder name"
            placeholder="e.g. Engineering, Research (leave blank to clear)"
            autoFocus
            value={folderDialog?.value ?? ''}
            onChange={(e) =>
              setFolderDialog((prev) => (prev ? { ...prev, value: e.target.value } : null))
            }
          />
        </form>
      </Dialog>

      <Dialog
        open={Boolean(deleteThreadDialog)}
        title="Delete conversation"
        onClose={() => setDeleteThreadDialog(null)}
        footer={
          <>
            <Button size="sm" onClick={() => setDeleteThreadDialog(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={() => {
                if (deleteThreadDialog) {
                  deleteThread(deleteThreadDialog.threadId);
                  setDeleteThreadDialog(null);
                }
              }}
            >
              Delete
            </Button>
          </>
        }
      >
        <p style={{ margin: 0, fontSize: 13, color: 'var(--tb-text-secondary)' }}>
          Delete &ldquo;{deleteThreadDialog?.title}&rdquo;? This permanently removes its messages from this device.
        </p>
      </Dialog>

      <Dialog
        open={memoryDialogOpen}
        title="Assistant Memory"
        onClose={() => setMemoryDialogOpen(false)}
        footer={
          <>
            {memoryFacts.length > 0 ? (
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  void clearAllAssistantMemoryFacts().then(() => setMemoryFacts([]));
                }}
              >
                Clear All
              </Button>
            ) : null}
            <Button size="sm" onClick={() => setMemoryDialogOpen(false)}>
              Done
            </Button>
          </>
        }
      >
        <div style={{ fontSize: 12.5, color: 'var(--tb-text-secondary)' }}>
          <label className="tb-switch-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <span>Remember personal preferences across conversations</span>
            <input
              type="checkbox"
              checked={appSettings?.assistantLearns !== false}
              onChange={(e) => sdk.system?.settings?.setAssistantLearns(e.target.checked)}
            />
          </label>
          <form
            className="tb-ast-mem-add-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (!newMemoryDraft.trim()) return;
              const fact = newMemoryDraft.trim();
              setNewMemoryDraft('');
              void rememberAssistantFact(fact).then(setMemoryFacts);
            }}
          >
            <input
              type="text"
              className="tb-input"
              aria-label="Add memory fact"
              placeholder="Add a preference or fact to remember…"
              value={newMemoryDraft}
              onChange={(e) => setNewMemoryDraft(e.target.value)}
            />
            <Button size="sm" variant="primary" type="submit" disabled={!newMemoryDraft.trim()}>
              Add
            </Button>
          </form>
          {memoryFacts.length === 0 ? (
            <p style={{ margin: '10px 0 0', fontSize: 12, color: 'var(--tb-text-muted)' }}>
              No remembered facts saved yet.
            </p>
          ) : (
            <div className="tb-ast-mem-list">
              {memoryFacts.map((fact) => (
                <div key={fact.id} className="tb-ast-mem-row">
                  <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{fact.text}</span>
                  <button
                    type="button"
                    className="tb-ast-attach-remove"
                    aria-label={`Forget ${fact.text.slice(0, 32)}`}
                    onClick={() => {
                      void forgetAssistantFact(fact.id).then(setMemoryFacts);
                    }}
                  >
                    <Icon name="close" size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </Dialog>
    </div>
  );
}
