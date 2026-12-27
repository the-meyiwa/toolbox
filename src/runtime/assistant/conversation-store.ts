import type {
  AssistantApiMessage,
  AssistantStreamMeta,
  ReasoningEffort,
} from './assistant-client';
import type { AssistantInlineCard } from './assistant-tools';
import type { CompletionStatus } from './model-router';

export type ThreadTitleSource = 'default' | 'generated' | 'user';

export type ToolLifecycleStatus =
  | 'queued'
  | 'running'
  | 'awaiting-confirmation'
  | 'retrying'
  | 'done'
  | 'error'
  | 'denied'
  | 'cancelled'
  | 'timed-out';

export interface ToolTraceItem {
  id: string;
  name: string;
  argsPreview: string;
  status: ToolLifecycleStatus;
  summary: string;
  durationMs?: number;
}

export interface MessageAttachmentSummary {
  name: string;
  kind: 'image' | 'text';
  mimeType?: string;
  size?: number;
  dataUrl?: string;
  textContent?: string;
}

export interface MessageBranchSnapshot {
  text: string;
  attachments?: MessageAttachmentSummary[];
  downstreamUiMessages: UiMessage[];
  downstreamApiMessages: AssistantApiMessage[];
  createdAt: number;
}

export interface UiMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
  thinking?: string;
  thinkingSeconds?: number;
  traces?: ToolTraceItem[];
  cards?: AssistantInlineCard[];
  attachments?: MessageAttachmentSummary[];
  meta?: AssistantStreamMeta | null;
  reasoningEffort?: ReasoningEffort;
  streaming?: boolean;
  completionStatus?: CompletionStatus;
  feedback?: 'up' | 'down' | null;
  editedAt?: number;
  branches?: MessageBranchSnapshot[];
  activeBranchIndex?: number;
}

export interface PersistedTaskState {
  goal: string;
  status: CompletionStatus;
  completedSteps: string[];
  remainingSteps: string[];
  projectSlug?: string;
  artifactPath?: string;
  canContinue: boolean;
  updatedAt: number;
}

export interface AssistantThread {
  id: string;
  title: string;
  titleSource?: ThreadTitleSource;
  titleUpdatedAt?: number;
  titleMessageCount?: number;
  titleSubjectSignature?: string;
  pinned?: boolean;
  archived?: boolean;
  folder?: string;
  workspaceId?: string;
  activeProjectSlug?: string;
  taskState?: PersistedTaskState | null;
  createdAt: number;
  updatedAt: number;
  uiMessages: UiMessage[];
  apiMessages: AssistantApiMessage[];
}

export interface PersistedThreadsState {
  activeThreadId: string;
  threads: AssistantThread[];
}

export type ThreadSortOrder = 'recent' | 'title';

export const MAX_IMAGE_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_TEXT_ATTACHMENT_BYTES = 2 * 1024 * 1024;
const UNSUPPORTED_BINARY_EXTS = new Set([
  'exe',
  'dll',
  'dmg',
  'pkg',
  'app',
  'msi',
  'bin',
  'iso',
  'zip',
  'tar',
  'gz',
  '7z',
  'rar',
  'mp4',
  'mov',
  'avi',
  'mkv',
  'mp3',
  'wav',
  'flac',
  'woff',
  'woff2',
  'ttf',
  'otf',
]);

export function validateAttachmentFile(file: {
  name: string;
  type: string;
  size: number;
}): { ok: true; kind: 'image' | 'text' } | { ok: false; error: string } {
  const isImage = file.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(file.name);
  if (isImage) {
    if (file.size > MAX_IMAGE_ATTACHMENT_BYTES) {
      return {
        ok: false,
        error: `"${file.name}" exceeds the 10 MB image upload limit.`,
      };
    }
    return { ok: true, kind: 'image' };
  }

  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (UNSUPPORTED_BINARY_EXTS.has(ext) || file.type.startsWith('video/') || file.type.startsWith('audio/')) {
    return {
      ok: false,
      error: `"${file.name}" is an unsupported binary format. Attach images or text/code/CSV/JSON/Markdown files.`,
    };
  }
  if (file.size > MAX_TEXT_ATTACHMENT_BYTES) {
    return {
      ok: false,
      error: `"${file.name}" exceeds the 2 MB text file limit.`,
    };
  }
  return { ok: true, kind: 'text' };
}

/**
 * Splits `apiMessages` cleanly at the user-turn boundary corresponding to `uiIndex`.
 * Guarantees tool-call / tool-result pairs are never split or orphaned.
 */
export function splitApiAtUserTurnIndex(
  uiMessages: UiMessage[],
  apiMessages: AssistantApiMessage[],
  targetUiIndex: number,
): { prefixApi: AssistantApiMessage[]; suffixApi: AssistantApiMessage[] } {
  const keptUserCount = uiMessages
    .slice(0, Math.max(0, targetUiIndex))
    .filter((m) => m.role === 'user').length;

  if (keptUserCount === 0) {
    return { prefixApi: [], suffixApi: [...apiMessages] };
  }

  let seenUsers = 0;
  let cutIdx = apiMessages.length;
  for (let i = 0; i < apiMessages.length; i++) {
    if (apiMessages[i]!.role === 'user') {
      if (seenUsers >= keptUserCount) {
        cutIdx = i;
        break;
      }
      seenUsers += 1;
    }
  }
  return {
    prefixApi: apiMessages.slice(0, cutIdx),
    suffixApi: apiMessages.slice(cutIdx),
  };
}

/**
 * Prepares an in-place revision of an existing user message with conversation branching:
 * - Saves the current version + its downstream branch into `msg.branches`
 * - Preserves attachments from the edited message
 * - Truncates obsolete downstream messages from the active conversation
 * - Returns the updated prefix ready for immediate regeneration
 */
export function prepareUserMessageEdit(
  thread: AssistantThread,
  userMsgId: string,
  nextText: string,
): {
  ok: true;
  prefixUi: UiMessage[];
  prefixApi: AssistantApiMessage[];
  editedMessage: UiMessage;
  preservedAttachments: MessageAttachmentSummary[];
} | { ok: false; error: string } {
  const idx = thread.uiMessages.findIndex((m) => m.id === userMsgId && m.role === 'user');
  if (idx < 0) return { ok: false, error: 'Message not found.' };
  const clean = nextText.trim();
  const original = thread.uiMessages[idx]!;
  const preservedAttachments = original.attachments ? [...original.attachments] : [];
  if (!clean && preservedAttachments.length === 0) {
    return { ok: false, error: 'Edited message cannot be empty.' };
  }

  const { prefixApi, suffixApi } = splitApiAtUserTurnIndex(
    thread.uiMessages,
    thread.apiMessages,
    idx,
  );
  const downstreamUi = thread.uiMessages.slice(idx + 1).map((m) => ({ ...m, streaming: false }));
  const existingBranches: MessageBranchSnapshot[] = original.branches ? [...original.branches] : [];
  const prevIdx =
    typeof original.activeBranchIndex === 'number'
      ? original.activeBranchIndex
      : existingBranches.length;

  const currentSnapshot: MessageBranchSnapshot = {
    text: original.text,
    attachments: preservedAttachments,
    downstreamUiMessages: downstreamUi,
    downstreamApiMessages: suffixApi,
    createdAt: original.editedAt ?? thread.updatedAt ?? Date.now(),
  };

  if (prevIdx < existingBranches.length) {
    existingBranches[prevIdx] = currentSnapshot;
  } else {
    existingBranches.push(currentSnapshot);
  }

  // Reserve a new active branch slot for the edited version
  const nextBranchIndex = existingBranches.length;
  const newSnapshot: MessageBranchSnapshot = {
    text: clean,
    attachments: preservedAttachments,
    downstreamUiMessages: [],
    downstreamApiMessages: [],
    createdAt: Date.now(),
  };
  existingBranches.push(newSnapshot);

  const editedMessage: UiMessage = {
    ...original,
    text: clean,
    attachments: preservedAttachments,
    editedAt: Date.now(),
    branches: existingBranches,
    activeBranchIndex: nextBranchIndex,
  };

  return {
    ok: true,
    prefixUi: thread.uiMessages.slice(0, idx),
    prefixApi,
    editedMessage,
    preservedAttachments,
  };
}

/**
 * Switches a previously edited user message to another saved conversation branch,
 * preserving the current branch's downstream messages before swapping.
 */
export function switchMessageBranch(
  thread: AssistantThread,
  userMsgId: string,
  targetBranchIndex: number,
): AssistantThread {
  const idx = thread.uiMessages.findIndex((m) => m.id === userMsgId && m.role === 'user');
  if (idx < 0) return thread;
  const msg = thread.uiMessages[idx]!;
  if (!msg.branches || msg.branches.length <= 1) return thread;
  if (targetBranchIndex < 0 || targetBranchIndex >= msg.branches.length) return thread;

  const currentIndex =
    typeof msg.activeBranchIndex === 'number' ? msg.activeBranchIndex : msg.branches.length - 1;
  if (currentIndex === targetBranchIndex) return thread;

  const { prefixApi, suffixApi } = splitApiAtUserTurnIndex(
    thread.uiMessages,
    thread.apiMessages,
    idx,
  );

  const branches = [...msg.branches];
  branches[currentIndex] = {
    text: msg.text,
    attachments: msg.attachments,
    downstreamUiMessages: thread.uiMessages.slice(idx + 1).map((m) => ({ ...m, streaming: false })),
    downstreamApiMessages: suffixApi,
    createdAt: branches[currentIndex]?.createdAt ?? Date.now(),
  };

  const target = branches[targetBranchIndex]!;
  const updatedMsg: UiMessage = {
    ...msg,
    text: target.text,
    attachments: target.attachments,
    branches,
    activeBranchIndex: targetBranchIndex,
  };

  return {
    ...thread,
    updatedAt: Date.now(),
    uiMessages: [...thread.uiMessages.slice(0, idx), updatedMsg, ...target.downstreamUiMessages],
    apiMessages: [...prefixApi, ...target.downstreamApiMessages],
  };
}

/**
 * Deletes a message (and for a user message, its paired assistant response turn)
 * while maintaining valid `apiMessages` turn structure.
 */
export function deleteMessageFromThread(thread: AssistantThread, msgId: string): AssistantThread {
  const idx = thread.uiMessages.findIndex((m) => m.id === msgId);
  if (idx < 0) return thread;
  const target = thread.uiMessages[idx]!;

  if (target.role === 'error') {
    return {
      ...thread,
      updatedAt: Date.now(),
      uiMessages: thread.uiMessages.filter((m) => m.id !== msgId),
    };
  }

  if (target.role === 'user') {
    // Remove this user message and all following non-user messages until the next user turn
    let nextUserIdx = thread.uiMessages.length;
    for (let i = idx + 1; i < thread.uiMessages.length; i++) {
      if (thread.uiMessages[i]!.role === 'user') {
        nextUserIdx = i;
        break;
      }
    }
    const { prefixApi } = splitApiAtUserTurnIndex(thread.uiMessages, thread.apiMessages, idx);
    const { suffixApi } = splitApiAtUserTurnIndex(
      thread.uiMessages,
      thread.apiMessages,
      nextUserIdx,
    );
    return {
      ...thread,
      updatedAt: Date.now(),
      uiMessages: [...thread.uiMessages.slice(0, idx), ...thread.uiMessages.slice(nextUserIdx)],
      apiMessages: [...prefixApi, ...suffixApi],
    };
  }

  // Assistant message: remove just the UI message and rebuild simple apiMessages if it was the last turn
  const nextUi = thread.uiMessages.filter((m) => m.id !== msgId);
  let prevUserIdx = -1;
  for (let i = idx - 1; i >= 0; i--) {
    if (thread.uiMessages[i]!.role === 'user') {
      prevUserIdx = i;
      break;
    }
  }
  if (prevUserIdx >= 0) {
    // Keep up to the user message in apiMessages if deleting the final assistant reply
    const isLastTurn = !thread.uiMessages.slice(idx + 1).some((m) => m.role === 'user');
    if (isLastTurn) {
      const { prefixApi, suffixApi } = splitApiAtUserTurnIndex(
        thread.uiMessages,
        thread.apiMessages,
        prevUserIdx,
      );
      const userApi = suffixApi[0] ? [suffixApi[0]] : [];
      return {
        ...thread,
        updatedAt: Date.now(),
        uiMessages: nextUi,
        apiMessages: [...prefixApi, ...userApi],
      };
    }
  }

  return {
    ...thread,
    updatedAt: Date.now(),
    uiMessages: nextUi,
  };
}

export function generateSmartThreadTitle(prompt: string, fallback = 'New Thread'): string {
  const cleaned = String(prompt || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[`*_#>\[\]()]/g, ' ')
    .replace(/^(?:(?:please|can you|could you|hey|hi|hello|assistant|help me|show me|tell me|explain)\s+)+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return fallback;
  const titled = cleaned[0]!.toUpperCase() + cleaned.slice(1);
  if (titled.length <= 46) return titled;
  const cut = titled.slice(0, 46);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 20 ? cut.slice(0, lastSpace) : cut).trim()}…`;
}

export function findThreadSearchSnippet(thread: AssistantThread, query: string): string | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  for (const m of thread.uiMessages) {
    const idx = m.text.toLowerCase().indexOf(q);
    if (idx >= 0) {
      const start = Math.max(0, idx - 24);
      const end = Math.min(m.text.length, idx + q.length + 48);
      const snippet = m.text.slice(start, end).replace(/\s+/g, ' ').trim();
      return `${start > 0 ? '…' : ''}${snippet}${end < m.text.length ? '…' : ''}`;
    }
  }
  return null;
}

export function sortAndFilterThreads(
  threads: AssistantThread[],
  opts: { query: string; showArchived: boolean; sortBy: ThreadSortOrder; folder?: string },
): AssistantThread[] {
  const q = opts.query.trim().toLowerCase();
  const folder = opts.folder?.trim() || '';
  const filtered = threads.filter((t) => {
    if (Boolean(t.archived) !== opts.showArchived) return false;
    if (folder && folder !== 'all') {
      if (folder === '__projects__' && !t.activeProjectSlug) return false;
      if (folder !== '__projects__' && (t.folder || '') !== folder) return false;
    }
    if (!q) return true;
    if (t.title.toLowerCase().includes(q)) return true;
    if (t.folder && t.folder.toLowerCase().includes(q)) return true;
    if (t.activeProjectSlug && t.activeProjectSlug.toLowerCase().includes(q)) return true;
    return t.uiMessages.some((m) => m.text.toLowerCase().includes(q));
  });

  return [...filtered].sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    if (opts.sortBy === 'title') {
      return (a.title || '').localeCompare(b.title || '');
    }
    return (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0);
  });
}
