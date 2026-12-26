import type { AssistantApiMessage } from './assistant-client';
import type { ActiveProjectContext } from './development-orchestrator';

export type AssistantTaskClass = 'development' | 'research' | 'system' | 'conversation';

export interface ContextBuildOptions {
  systemPrompt: string;
  history: AssistantApiMessage[];
  activeProject?: ActiveProjectContext | null;
  mindAndPersonaContext?: string;
  maxContextChars?: number;
  recentFullTurnCount?: number;
}

export interface ContextBuildResult {
  messages: AssistantApiMessage[];
  taskClass: AssistantTaskClass;
  compactedToolOutputs: number;
  droppedTurns: number;
  estimatedChars: number;
}

const DEFAULT_MAX_CONTEXT_CHARS = 36_000;
const OLD_TOOL_RESULT_MAX_CHARS = 900;
const RECENT_TOOL_RESULT_MAX_CHARS = 6_000;

export function classifyAssistantTask(
  prompt: string,
  hasActiveProject = false,
): AssistantTaskClass {
  const lower = (prompt || '').toLowerCase();
  if (
    /\b(loom|build an? app|create an? app|make an? app|develop|compile|diagnostics|tbapp|developer studio|unit test|fix the bug|add a feature|project\.loom)\b/i.test(
      lower,
    ) ||
    (hasActiveProject &&
      /\b(add|fix|update|refactor|test|build|preview|install|open in studio|rename|delete|edit|change)\b/i.test(
        lower,
      ))
  ) {
    return 'development';
  }
  if (/\b(search web|browse|latest|news|website|url|http|compare prices|look up)\b/i.test(lower)) {
    return 'research';
  }
  if (
    /\b(open|launch|close|window|workspace|theme|wallpaper|setting|file|folder|linux|terminal|installed apps|store)\b/i.test(
      lower,
    )
  ) {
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
      else chars += 256; // image metadata weight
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
    if (parsed.data && typeof parsed.data === 'object') {
      const d = parsed.data as Record<string, unknown>;
      for (const key of ['projectPath', 'slug', 'path', 'filePath', 'target', 'appId', 'errorCount', 'passed', 'failed', 'total', 'url', 'title']) {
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

/**
 * Constructs a budgeted, structurally valid message array for the Assistant gateway:
 * 1. System prompt + active project context + Mind/persona context
 * 2. Older turns with bulky tool results compacted
 * 3. Recent turns kept verbatim (always preserving the latest turn & tool-call pairs)
 */
export function buildManagedContext(options: ContextBuildOptions): ContextBuildResult {
  const maxChars = options.maxContextChars ?? DEFAULT_MAX_CONTEXT_CHARS;
  const recentCount = options.recentFullTurnCount ?? 3;

  const projectBlock = formatActiveProjectPromptBlock(options.activeProject);
  const systemParts = [options.systemPrompt];
  if (projectBlock) systemParts.push(projectBlock);
  if (options.mindAndPersonaContext) systemParts.push(options.mindAndPersonaContext);
  const systemMsg: AssistantApiMessage = {
    role: 'system',
    content: systemParts.join('\n\n'),
  };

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
  const taskClass = classifyAssistantTask(lastPromptText, Boolean(options.activeProject));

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
  const systemChars = estimateMessageChars(systemMsg);
  let remaining = Math.max(8_000, maxChars - systemChars);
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

  const messages: AssistantApiMessage[] = [systemMsg, ...keptGroups.flat()];
  const estimatedChars = messages.reduce((sum, m) => sum + estimateMessageChars(m), 0);

  return {
    messages,
    taskClass,
    compactedToolOutputs,
    droppedTurns,
    estimatedChars,
  };
}
