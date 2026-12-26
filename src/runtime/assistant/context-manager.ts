import type { AssistantApiMessage } from './assistant-client';
import type { ActiveProjectContext } from './development-orchestrator';
import {
  classifyIntent,
  type ActiveArtifactRef,
  type ActiveTaskRef,
  type IntentClassification,
  type ResolvedReference,
} from './intent-engine';

export type AssistantTaskClass = 'development' | 'research' | 'system' | 'conversation';

export interface ContextBuildOptions {
  systemPrompt: string;
  history: AssistantApiMessage[];
  activeProject?: ActiveProjectContext | null;
  activeArtifacts?: ActiveArtifactRef[];
  activeTask?: ActiveTaskRef | null;
  intent?: IntentClassification | null;
  disambiguationNotes?: string[];
  mindAndPersonaContext?: string;
  maxContextChars?: number;
  recentFullTurnCount?: number;
}

export interface ContextBuildResult {
  messages: AssistantApiMessage[];
  taskClass: AssistantTaskClass;
  intent: IntentClassification;
  compactedToolOutputs: number;
  droppedTurns: number;
  estimatedChars: number;
  preservedConstraints: string[];
}

const DEFAULT_MAX_CONTEXT_CHARS = 36_000;
const OLD_TOOL_RESULT_MAX_CHARS = 900;
const RECENT_TOOL_RESULT_MAX_CHARS = 6_000;

export function classifyAssistantTask(
  prompt: string,
  hasActiveProject = false,
): AssistantTaskClass {
  const intent = classifyIntent({
    prompt,
    activeProject: hasActiveProject
      ? {
          slug: 'active',
          projectPath: '/home/Projects/active',
          backend: 'loom',
          files: [],
          changedFiles: [],
          updatedAt: 0,
        }
      : null,
  });
  return mapIntentToLegacyTaskClass(intent);
}

function mapIntentToLegacyTaskClass(intent: IntentClassification): AssistantTaskClass {
  if (intent.primary === 'development' || intent.primary === 'project_modification') return 'development';
  if (intent.primary === 'research') return 'research';
  if (intent.primary === 'app_interaction' || intent.primary === 'file_analysis' || intent.primary === 'sensitive_operation') {
    return 'system';
  }
  return 'conversation';
}

function estimateMessageChars(msg: AssistantApiMessage): number {
  let chars = 24;
  if (typeof msg.content === 'string') {
    chars += msg.content.length;
  } else if (Array.isArray(msg.content)) {
    for (const p of msg.content) {
      if (p.type === 'text') chars += p.text.length;
      else chars += 256;
    }
  }
  if (msg.tool_calls) {
    for (const tc of msg.tool_calls) {
      chars += tc.function.name.length + tc.function.arguments.length + 24;
    }
  }
  return chars;
}

function compactOldToolMessage(msg: AssistantApiMessage): { msg: AssistantApiMessage; compacted: boolean } {
  if (msg.role !== 'tool' || typeof msg.content !== 'string') {
    return { msg, compacted: false };
  }
  if (msg.content.length <= OLD_TOOL_RESULT_MAX_CHARS) {
    return { msg, compacted: false };
  }
  try {
    const parsed = JSON.parse(msg.content) as Record<string, unknown>;
    const summaryObj: Record<string, unknown> = {
      ok: parsed.ok,
      compacted: true,
      tool: msg.name,
    };
    if (parsed.error) summaryObj.error = String(parsed.error).slice(0, 300);
    if (parsed.failureCategory) summaryObj.failureCategory = parsed.failureCategory;
    if (parsed.data && typeof parsed.data === 'object') {
      const d = parsed.data as Record<string, unknown>;
      for (const key of [
        'projectPath',
        'slug',
        'path',
        'filename',
        'filePath',
        'target',
        'appId',
        'errorCount',
        'passed',
        'failed',
        'total',
        'url',
        'title',
      ]) {
        if (d[key] !== undefined) summaryObj[key] = d[key];
      }
    }
    return {
      msg: { ...msg, content: JSON.stringify(summaryObj) },
      compacted: true,
    };
  } catch {
    return {
      msg: {
        ...msg,
        content: `${msg.content.slice(0, OLD_TOOL_RESULT_MAX_CHARS)}\n...[compacted earlier tool output]`,
      },
      compacted: true,
    };
  }
}

function compactRecentToolMessage(msg: AssistantApiMessage): { msg: AssistantApiMessage; compacted: boolean } {
  if (msg.role !== 'tool' || typeof msg.content !== 'string') {
    return { msg, compacted: false };
  }
  if (msg.content.length <= RECENT_TOOL_RESULT_MAX_CHARS) {
    return { msg, compacted: false };
  }
  return {
    msg: {
      ...msg,
      content: `${msg.content.slice(0, RECENT_TOOL_RESULT_MAX_CHARS)}\n...[truncated for context budget]`,
    },
    compacted: true,
  };
}

/**
 * Splits `history` into logical turn groups starting at each `user` message so we never
 * orphan a `tool` message from its preceding `assistant(tool_calls)` message.
 */
function splitIntoTurnGroups(history: AssistantApiMessage[]): AssistantApiMessage[][] {
  const groups: AssistantApiMessage[][] = [];
  for (const msg of history) {
    if (msg.role === 'user' || groups.length === 0) {
      groups.push([msg]);
    } else {
      groups[groups.length - 1]!.push(msg);
    }
  }
  return groups;
}

export function formatActiveProjectPromptBlock(ctx: ActiveProjectContext | null | undefined): string {
  if (!ctx) return '';
  const lines = [
    `Active development project in this conversation:`,
    `- Path: ${ctx.projectPath} (slug: "${ctx.slug}", backend: ${ctx.backend}${ctx.target ? `, target: ${ctx.target}` : ''})`,
  ];
  if (ctx.name || ctx.appId) {
    lines.push(`- App identity: ${ctx.name ?? ctx.slug}${ctx.appId ? ` (${ctx.appId})` : ''}`);
  }
  if (ctx.files.length > 0) {
    lines.push(`- Files (${ctx.files.length}): ${ctx.files.slice(0, 24).join(', ')}${ctx.files.length > 24 ? ', ...' : ''}`);
  }
  if (ctx.changedFiles.length > 0) {
    lines.push(`- Recently modified: ${ctx.changedFiles.slice(-8).join(', ')}`);
  }
  const statusBits: string[] = [];
  if (ctx.lastCheckOk !== undefined) {
    statusBits.push(ctx.lastCheckOk ? 'check=clean' : `check=${ctx.lastErrorCount ?? '?'} error(s)`);
  }
  if (ctx.lastBuildOk !== undefined) {
    statusBits.push(ctx.lastBuildOk ? 'build=ok' : 'build=failed');
  }
  if (ctx.lastTestSummary) {
    statusBits.push(`tests=${ctx.lastTestSummary}`);
  }
  if (statusBits.length > 0) {
    lines.push(`- Last verified status: ${statusBits.join(' | ')}`);
  }
  lines.push(
    'When the user asks to modify, fix, test, build, preview, install, or open "the app" / "the project", operate on this active project directly instead of creating a duplicate project.',
  );
  return lines.join('\n');
}

export function formatActiveArtifactsPromptBlock(artifacts: ActiveArtifactRef[] | undefined): string {
  if (!artifacts || artifacts.length === 0) return '';
  const lines = ['Active saved artifacts in this conversation (modify in place via read_artifact -> save_artifact with the same filename rather than creating duplicates):'];
  for (const art of artifacts.slice(0, 5)) {
    lines.push(`- "${art.title}" (${art.filename}, path=${art.path}, format=${art.format}, v${art.version}, ${art.bytes} B)`);
  }
  return lines.join('\n');
}

export function formatActiveTaskPromptBlock(task: ActiveTaskRef | null | undefined): string {
  if (!task || task.status === 'completed') return '';
  const lines = [
    `Active task continuity state (${task.status}):`,
    `- Goal: ${task.goal}`,
  ];
  if (task.completedSteps.length > 0) {
    lines.push(`- Already completed: ${task.completedSteps.join(' -> ')}`);
  }
  if (task.remainingSteps.length > 0) {
    lines.push(`- Remaining steps: ${task.remainingSteps.join(' -> ')}`);
  }
  lines.push('Do not repeat already-completed mutating steps; continue cleanly from remaining work and verify completion.');
  return lines.join('\n');
}

function formatResolvedReferencesBlock(refs: ResolvedReference[]): string {
  if (!refs.length) return '';
  const lines = ['Resolved conversational references for the current turn:'];
  for (const r of refs) {
    lines.push(`- "${r.phrase}" -> ${r.label}`);
  }
  return lines.join('\n');
}

function collectHistoricalUserConstraints(groups: AssistantApiMessage[][]): string[] {
  const notes: string[] = [];
  const constraintRe = /\b(?:always\s+(?:use|keep|reply|respond)|never\s+(?:use|include)|don'?t\s+(?:search|use|modify|add)|must\s+(?:use|be|stay)|prefer\s+\w+)\b/i;
  for (const group of groups.slice(0, -1)) {
    const userMsg = group.find((m) => m.role === 'user');
    const text = typeof userMsg?.content === 'string' ? userMsg.content : '';
    if (text && text.length <= 240 && constraintRe.test(text)) {
      notes.push(text.trim());
    }
  }
  return notes.slice(-3);
}

/**
 * Constructs a prioritized, budgeted, structurally valid message array for the Assistant gateway:
 * Priority order:
 * 1. System prompt + active user constraints & resolved references
 * 2. Active task continuity state
 * 3. Relevant active project & artifact context
 * 4. Relevant persistent user preferences / Mind context (omitted on trivial small talk)
 * 5. Preserved historical constraints when older turns are dropped
 * 6. Compacted older turns + verbatim recent turns (preserving tool-call/result pairs)
 */
export function buildManagedContext(options: ContextBuildOptions): ContextBuildResult {
  const maxChars = options.maxContextChars ?? DEFAULT_MAX_CONTEXT_CHARS;
  const recentCount = options.recentFullTurnCount ?? 3;

  const groups = splitIntoTurnGroups(options.history);
  const lastUserMsg = [...options.history].reverse().find((m) => m.role === 'user');
  const lastPromptText =
    typeof lastUserMsg?.content === 'string'
      ? lastUserMsg.content
      : Array.isArray(lastUserMsg?.content)
        ? lastUserMsg.content
            .filter((p): p is { type: 'text'; text: string } => p.type === 'text')
            .map((p) => p.text)
            .join(' ')
        : '';

  const intent =
    options.intent ??
    classifyIntent({
      prompt: lastPromptText,
      activeProject: options.activeProject,
      activeArtifacts: options.activeArtifacts,
      activeTask: options.activeTask,
    });
  const taskClass = mapIntentToLegacyTaskClass(intent);

  const systemParts: string[] = [options.systemPrompt];

  // Priority 1: Explicit constraints + resolved references
  if (intent.constraints.rawConstraintNotes.length > 0) {
    systemParts.push(`User constraints for this turn:\n- ${intent.constraints.rawConstraintNotes.join('\n- ')}`);
  }
  const refsBlock = formatResolvedReferencesBlock(intent.references);
  if (refsBlock) systemParts.push(refsBlock);
  if (options.disambiguationNotes && options.disambiguationNotes.length > 0) {
    systemParts.push(`Capability selection guidance:\n- ${options.disambiguationNotes.join('\n- ')}`);
  }

  // Priority 2: Active task continuity state
  const taskBlock = formatActiveTaskPromptBlock(options.activeTask);
  if (taskBlock) systemParts.push(taskBlock);

  // Priority 3: Relevant project & artifact context
  const isTrivialChat = intent.primary === 'conversation' && intent.complexity === 'trivial' && intent.references.length === 0;
  if (!isTrivialChat) {
    const projectBlock = formatActiveProjectPromptBlock(options.activeProject);
    if (projectBlock) systemParts.push(projectBlock);
    const artifactBlock = formatActiveArtifactsPromptBlock(options.activeArtifacts);
    if (artifactBlock) systemParts.push(artifactBlock);
  }

  // Priority 4: Relevant Mind/persona context (skip heavy Mind dump on trivial small talk unless user mentions personal info)
  if (options.mindAndPersonaContext && !isTrivialChat) {
    systemParts.push(options.mindAndPersonaContext);
  }

  let compactedToolOutputs = 0;
  const processedGroups = groups.map((group, idx) => {
    const isRecent = idx >= groups.length - recentCount;
    if (isRecent) {
      return group.map((msg) => {
        const res = compactRecentToolMessage(msg);
        if (res.compacted) compactedToolOutputs += 1;
        return res.msg;
      });
    }
    return group.map((msg) => {
      const res = compactOldToolMessage(msg);
      if (res.compacted) compactedToolOutputs += 1;
      return res.msg;
    });
  });

  // Pack from newest turn backward until budget is reached (always keep the newest turn)
  const baseSystemChars = systemParts.join('\n\n').length + 24;
  let remaining = Math.max(8_000, maxChars - baseSystemChars);
  const keptGroups: AssistantApiMessage[][] = [];
  let droppedTurns = 0;

  for (let i = processedGroups.length - 1; i >= 0; i--) {
    const group = processedGroups[i]!;
    const groupChars = group.reduce((sum, m) => sum + estimateMessageChars(m), 0);
    if (keptGroups.length === 0 || groupChars <= remaining) {
      keptGroups.unshift(group);
      remaining -= groupChars;
    } else {
      droppedTurns += 1;
    }
  }

  const preservedConstraints: string[] = [...intent.constraints.rawConstraintNotes];
  if (droppedTurns > 0) {
    const earlierConstraints = collectHistoricalUserConstraints(groups.slice(0, droppedTurns));
    if (earlierConstraints.length > 0) {
      preservedConstraints.push(...earlierConstraints);
      systemParts.push(
        `Earlier user instructions preserved across context compaction:\n- ${earlierConstraints.join('\n- ')}`,
      );
    }
  }

  const systemMsg: AssistantApiMessage = {
    role: 'system',
    content: systemParts.join('\n\n'),
  };

  const messages: AssistantApiMessage[] = [systemMsg, ...keptGroups.flat()];
  const estimatedChars = messages.reduce((sum, m) => sum + estimateMessageChars(m), 0);

  return {
    messages,
    taskClass,
    intent,
    compactedToolOutputs,
    droppedTurns,
    estimatedChars,
    preservedConstraints,
  };
}
