import {
  streamAssistantChat,
  type AssistantApiMessage,
  type StreamAssistantChatOptions,
  type StreamAssistantChatResult,
} from './assistant-client';
import type { AssistantThread, UiMessage } from './conversation-store';

export type TitleGenerationStage =
  | 'initial'
  | 'contextual-refinement'
  | 'subject-change'
  | 'final-refinement'
  | 'manual-regenerate';

const GENERIC_TITLES = new Set([
  'new chat',
  'new thread',
  'chat',
  'conversation',
  'untitled',
  'untitled chat',
  'assistant',
  'help',
  'question',
  'general',
  'discussion',
  'summary',
  'topic',
  'request',
  'inquiry',
]);

const STOP_WORDS = new Set([
  'a', 'about', 'above', 'after', 'again', 'all', 'also', 'am', 'an', 'and', 'any', 'are', 'as',
  'at', 'be', 'because', 'been', 'before', 'being', 'below', 'between', 'both', 'but', 'by',
  'can', 'could', 'did', 'do', 'does', 'doing', 'done', 'down', 'during', 'each', 'either',
  'else', 'even', 'every', 'explain', 'few', 'for', 'from', 'get', 'give', 'go', 'good', 'got',
  'great', 'had', 'has', 'have', 'having', 'he', 'hello', 'help', 'her', 'here', 'hey', 'hi',
  'him', 'his', 'how', 'i', 'if', 'in', 'into', 'is', 'it', 'its', 'just', 'know', 'let', 'like',
  'look', 'make', 'many', 'may', 'me', 'might', 'more', 'most', 'much', 'must', 'my', 'need',
  'new', 'no', 'not', 'now', 'of', 'off', 'ok', 'okay', 'on', 'one', 'only', 'or', 'other',
  'our', 'out', 'over', 'own', 'please', 'put', 'really', 'right', 'said', 'same', 'say', 'see',
  'she', 'should', 'show', 'simple', 'so', 'some', 'something', 'still', 'such', 'sure', 'take',
  'tell', 'than', 'thank', 'thanks', 'that', 'the', 'their', 'them', 'then', 'there', 'these',
  'they', 'thing', 'things', 'think', 'this', 'those', 'through', 'to', 'too', 'try', 'two',
  'under', 'up', 'us', 'use', 'used', 'using', 'very', 'want', 'was', 'way', 'we', 'well',
  'were', 'what', 'when', 'where', 'which', 'while', 'who', 'why', 'will', 'with', 'work',
  'works', 'would', 'yes', 'you', 'your',
]);

const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;

/**
 * Formats a complete Assistant message for clipboard copy, preserving Markdown,
 * code blocks, and LaTeX mathematical expressions, while sensibly including
 * plain-text summaries for attached interactive widgets or charts.
 */
export function formatMessageForCopy(msg: UiMessage): string {
  const parts: string[] = [];
  const mainText = (msg.text || '').trim();
  if (mainText) parts.push(mainText);

  if (Array.isArray(msg.cards) && msg.cards.length > 0) {
    for (const card of msg.cards) {
      if (card.kind === 'interactive-widget') {
        const spec = card.spec;
        const lines: string[] = [`[${spec.title}]`];
        if (spec.caption) lines.push(spec.caption);
        if (spec.widgetType === 'sequence-explorer') {
          lines.push(`Preset: ${spec.preset} (starting value: ${spec.initialValue})`);
        } else if (spec.widgetType === 'algorithm-visualizer') {
          lines.push(
            `Algorithm: ${spec.algorithm} | Items: [${spec.items.join(', ')}]${spec.target !== undefined ? ` | Target: ${spec.target}` : ''}`,
          );
        } else if (spec.widgetType === 'calculator') {
          lines.push(
            `Inputs: ${spec.fields.map((f) => `${f.label}=${f.value}${f.unit || ''}`).join(', ')}`,
          );
        } else if (spec.widgetType === 'comparison-table') {
          lines.push(`Columns: ${spec.columns.join(' | ')}`);
          for (const row of spec.rows.slice(0, 8)) {
            lines.push(`- ${row.label}: ${row.values.join(' | ')}`);
          }
        } else if (spec.widgetType === 'interactive-diagram') {
          lines.push(`Stages: ${spec.nodes.map((n) => n.label).join(' -> ')}`);
        } else if (spec.widgetType === 'quiz') {
          lines.push(`Questions: ${spec.questions.length}`);
        }
        parts.push(lines.join('\n'));
      } else if (card.kind === 'chart') {
        const seriesSummary = card.series
          .map((s) => `${s.name}: ${s.values.join(', ')}`)
          .join(' | ');
        parts.push(`[Chart: ${card.title}]\n${seriesSummary}`);
      } else if (card.kind === 'artifact') {
        parts.push(`[Artifact: ${card.title} (${card.path})]`);
      }
    }
  }

  return parts.join('\n\n').trim();
}

/**
 * Extracts a normalized, order-independent signature of core topic keywords from the
 * full conversation (weighted toward assistant headings, interactive widgets, and repeated terms).
 */
export function extractTopicSignature(messages: UiMessage[]): string {
  const weights = new Map<string, number>();

  const bump = (text: string, weight: number) => {
    const tokens = text
      .toLowerCase()
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/[^a-z0-9\s-]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !STOP_WORDS.has(w) && !/^\d+$/.test(w));
    for (const tok of tokens) {
      weights.set(tok, (weights.get(tok) ?? 0) + weight);
    }
  };

  for (const m of messages) {
    if (m.role !== 'user' && m.role !== 'assistant') continue;
    bump(m.text.slice(0, 1200), m.role === 'user' ? 2 : 1);

    // Weight markdown headings in assistant replies higher (they name actual concepts)
    if (m.role === 'assistant') {
      const headings = m.text.match(/^#{1,3}\s+(.+)$/gm) || [];
      for (const h of headings.slice(0, 4)) {
        bump(h.replace(/^#{1,3}\s+/, ''), 4);
      }
    }

    if (m.cards) {
      for (const c of m.cards) {
        if (c.kind === 'interactive-widget') bump(c.spec.title, 5);
        else if (c.kind === 'chart' || c.kind === 'svg-illustration' || c.kind === 'artifact') {
          bump(c.title, 4);
        } else if (c.kind === 'loom-app-preview') {
          bump(c.manifest.name, 5);
        }
      }
    }
  }

  return [...weights.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 10)
    .map(([word]) => word)
    .sort()
    .join('|');
}

/**
 * Measures conceptual shift between two topic signatures (0 = identical, 1 = completely different).
 */
export function computeTopicDrift(prevSignature?: string, nextSignature?: string): number {
  const a = new Set((prevSignature || '').split('|').filter(Boolean));
  const b = new Set((nextSignature || '').split('|').filter(Boolean));
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  if (union === 0) return 0;
  return 1 - intersection / union;
}

export function countCompletedExchanges(messages: UiMessage[]): number {
  let users = 0;
  let assistants = 0;
  for (const m of messages) {
    if (m.role === 'user' && m.text.trim()) users += 1;
    if (m.role === 'assistant' && !m.streaming && (m.text.trim() || (m.cards?.length ?? 0) > 0)) {
      assistants += 1;
    }
  }
  return Math.min(users, assistants);
}

/**
 * Evaluates whether a thread should generate or refine its title now.
 * Strictly respects explicit `titleSource === 'user'` provenance so manual titles
 * are never overwritten automatically.
 */
export function shouldGenerateOrRefineTitle(
  thread: AssistantThread,
  opts?: { force?: boolean },
): { shouldRun: true; stage: TitleGenerationStage; exchangeCount: number; signature: string } | { shouldRun: false; reason: string } {
  if (thread.titleSource === 'user' && !opts?.force) {
    return { shouldRun: false, reason: 'user-protected' };
  }

  const exchangeCount = countCompletedExchanges(thread.uiMessages);
  if (exchangeCount < 1) {
    return { shouldRun: false, reason: 'no-completed-exchange' };
  }

  const signature = extractTopicSignature(thread.uiMessages);

  if (opts?.force) {
    return { shouldRun: true, stage: 'manual-regenerate', exchangeCount, signature };
  }

  const isDefaultTitle =
    thread.titleSource === 'default' ||
    (!thread.titleSource && GENERIC_TITLES.has((thread.title || '').trim().toLowerCase()));

  if (isDefaultTitle) {
    return { shouldRun: true, stage: 'initial', exchangeCount, signature };
  }

  const prevCount = thread.titleMessageCount ?? 1;

  // Stage 2: contextual refinement once enough additional context exists (exchange 3)
  if (exchangeCount >= 3 && prevCount < 3) {
    return { shouldRun: true, stage: 'contextual-refinement', exchangeCount, signature };
  }

  // Stage 3: final refinement for substantial conversations (exchange 6)
  if (exchangeCount >= 6 && prevCount < 6) {
    return { shouldRun: true, stage: 'final-refinement', exchangeCount, signature };
  }

  // Subject-change detection: only rename if at least 2 new exchanges occurred AND core subject genuinely shifted
  if (exchangeCount >= prevCount + 2) {
    const drift = computeTopicDrift(thread.titleSubjectSignature, signature);
    if (drift >= 0.72) {
      return { shouldRun: true, stage: 'subject-change', exchangeCount, signature };
    }
  }

  return { shouldRun: false, reason: 'up-to-date' };
}

/**
 * Validates and cleans a candidate generated title to enforce Toolbox naming standards:
 * - Natural language, concise (ideally 3-8 words, max 64 chars)
 * - No quotes, markdown, trailing periods, emojis, or generic placeholders.
 */
export function sanitizeGeneratedTitle(raw: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  let s = raw
    .replace(/\r?\n[\s\S]*$/, '') // first line only
    .replace(EMOJI_RE, '')
    .replace(/^(?:title|topic|subject)\s*:\s*/i, '')
    .replace(/^["'`“”‘’*#_\s-]+/, '')
    .replace(/["'`“”‘’*#_\s.?!:;,-]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!s || s.length < 3) return null;
  if (s.toUpperCase() === 'KEEP') return null;
  if (GENERIC_TITLES.has(s.toLowerCase())) return null;

  // Trim overly long outputs to at most 8 words / 64 characters cleanly
  const words = s.split(' ');
  if (words.length > 9) {
    s = words.slice(0, 8).join(' ');
  }
  if (s.length > 64) {
    const cut = s.slice(0, 64);
    const lastSpace = cut.lastIndexOf(' ');
    s = (lastSpace > 24 ? cut.slice(0, lastSpace) : cut).trim();
  }
  if (!s || GENERIC_TITLES.has(s.toLowerCase())) return null;
  return s[0]!.toUpperCase() + s.slice(1);
}

/**
 * Deterministic contextual fallback used ONLY if the async AI title call fails or is offline.
 * Derives a natural-language subject from assistant headings, interactive widgets, project names,
 * or combined conversation concepts — never simply truncating the first user prompt.
 */
export function synthesizeContextualTitleFromMessages(messages: UiMessage[]): string | null {
  // 1. Prefer interactive widget title or Loom app name when present
  for (const m of messages) {
    if (!m.cards) continue;
    for (const c of m.cards) {
      if (c.kind === 'interactive-widget' && c.spec.title) {
        const cleaned = sanitizeGeneratedTitle(
          c.spec.title.replace(/\bExplorer\b/i, '').trim()
            ? `Exploring ${c.spec.title.replace(/\bExplorer\b/i, '').trim()}`
            : c.spec.title,
        );
        if (cleaned) return cleaned;
      }
      if (c.kind === 'loom-app-preview' && c.manifest.name) {
        const cleaned = sanitizeGeneratedTitle(`Building ${c.manifest.name}`);
        if (cleaned) return cleaned;
      }
    }
  }

  // 2. Check substantive assistant headings (actual explained subject)
  for (const m of messages) {
    if (m.role !== 'assistant' || !m.text) continue;
    const match = /^#{1,3}\s+([^\n]{4,64})$/m.exec(m.text);
    if (match && match[1]) {
      const cleaned = sanitizeGeneratedTitle(match[1]);
      if (cleaned && cleaned.split(' ').length >= 2) return cleaned;
    }
  }

  // 3. Build a natural phrase from dominant cross-conversation concepts
  const sig = extractTopicSignature(messages).split('|').filter(Boolean);
  if (sig.length >= 2) {
    const top = sig.slice(0, 3).map((w) => w[0]!.toUpperCase() + w.slice(1));
    const userText = messages
      .filter((m) => m.role === 'user')
      .map((m) => m.text)
      .join(' ')
      .toLowerCase();
    const verb = /\b(fix|debug|error|bug|crash|issue)\b/.test(userText)
      ? 'Debugging'
      : /\b(build|create|make|implement|develop|app)\b/.test(userText)
        ? 'Building'
        : /\b(review|audit|interface|design|layout)\b/.test(userText)
          ? 'Reviewing'
          : /\b(compare|versus|vs)\b/.test(userText)
            ? 'Comparing'
            : 'Understanding';
    const candidate = sanitizeGeneratedTitle(`${verb} ${top.join(' ')}`);
    if (candidate) return candidate;
  }

  return null;
}

function buildCompactTranscriptForNaming(messages: UiMessage[]): string {
  const relevant = messages.filter(
    (m) => (m.role === 'user' || m.role === 'assistant') && (m.text.trim() || (m.cards?.length ?? 0) > 0),
  );
  // Pick opening exchange + representative middle/latest exchanges so whole conversation is visible
  const selected =
    relevant.length <= 6
      ? relevant
      : [...relevant.slice(0, 2), ...relevant.slice(-4)];

  return selected
    .map((m) => {
      const label = m.role === 'user' ? 'User' : 'Assistant';
      const cardHints = (m.cards ?? [])
        .map((c) => {
          if (c.kind === 'interactive-widget') return `[Widget: ${c.spec.title}]`;
          if (c.kind === 'loom-app-preview') return `[App: ${c.manifest.name}]`;
          if (c.kind === 'chart' || c.kind === 'artifact') return `[${c.title}]`;
          return '';
        })
        .filter(Boolean)
        .join(' ');
      const body = m.text.replace(/\s+/g, ' ').trim().slice(0, 420);
      return `${label}: ${body}${cardHints ? ` ${cardHints}` : ''}`.trim();
    })
    .join('\n');
}

export interface GenerateThreadTitleOptions {
  messages: UiMessage[];
  currentTitle?: string;
  stage: TitleGenerationStage;
  accessToken?: string | null;
  refreshAccessToken?: () => Promise<string | null>;
  signal?: AbortSignal;
  streamChat?: (opts: StreamAssistantChatOptions) => Promise<StreamAssistantChatResult>;
}

export interface GenerateThreadTitleResult {
  title?: string;
  keepCurrent?: boolean;
  source: 'ai' | 'fallback' | 'unchanged';
}

export async function generateThreadTitle(
  options: GenerateThreadTitleOptions,
): Promise<GenerateThreadTitleResult> {
  const { messages, currentTitle, stage, accessToken, refreshAccessToken, signal } = options;
  const runStream = options.streamChat ?? streamAssistantChat;
  const transcript = buildCompactTranscriptForNaming(messages);
  if (!transcript.trim()) {
    return { keepCurrent: true, source: 'unchanged' };
  }

  const isRefinement =
    stage === 'contextual-refinement' ||
    stage === 'subject-change' ||
    stage === 'final-refinement';

  const systemPrompt = [
    'You generate concise, natural-language titles for Toolbox Assistant conversations.',
    'Rules:',
    '- Return ONLY the title (3 to 8 words), with no quotes, no markdown, no prefixes, and no trailing period.',
    '- Capture the central subject and purpose of the ENTIRE conversation, not just the first prompt or the latest message.',
    '- Use clear title case (e.g. "Understanding the Collatz Conjecture", "Debugging the Authentication Flow", "Building a Local AI Environment").',
    '- Avoid generic titles like "New Chat", "Help Request", or "Question".',
    ...(isRefinement && currentTitle
      ? [
          `- Current title: "${currentTitle}". If this title already accurately represents the overall conversation, reply with exactly: KEEP`,
        ]
      : []),
  ].join('\n');

  const apiMessages: AssistantApiMessage[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: `Conversation excerpt:\n${transcript}` },
  ];

  try {
    const res = await runStream({
      messages: apiMessages,
      mode: 'quick',
      accessToken,
      refreshAccessToken,
      signal,
    });
    const raw = (res.content || '').trim();
    if (isRefinement && /^keep\b/i.test(raw)) {
      return { keepCurrent: true, source: 'unchanged' };
    }
    const clean = sanitizeGeneratedTitle(raw);
    if (clean) {
      return { title: clean, source: 'ai' };
    }
  } catch {
    /* Fall through to non-disruptive contextual fallback */
  }

  if (stage === 'initial' || stage === 'manual-regenerate') {
    const fallback = synthesizeContextualTitleFromMessages(messages);
    if (fallback) {
      return { title: fallback, source: 'fallback' };
    }
  }

  return { keepCurrent: true, source: 'unchanged' };
}

/**
 * Coordinates debounced, non-blocking, race-safe asynchronous title generation per thread.
 * Ensures stale responses never overwrite newer titles or manual user renames.
 */
export class ThreadTitleCoordinator {
  private readonly seqByThread = new Map<string, number>();
  private readonly timersByThread = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly controllersByThread = new Map<string, AbortController>();

  cancel(threadId: string): void {
    const timer = this.timersByThread.get(threadId);
    if (timer) {
      clearTimeout(timer);
      this.timersByThread.delete(threadId);
    }
    const ctrl = this.controllersByThread.get(threadId);
    if (ctrl) {
      ctrl.abort();
      this.controllersByThread.delete(threadId);
    }
    // Increment seq so any in-flight promise that already resolved cannot apply
    this.seqByThread.set(threadId, (this.seqByThread.get(threadId) ?? 0) + 1);
  }

  dispose(): void {
    for (const id of [...this.timersByThread.keys(), ...this.controllersByThread.keys()]) {
      this.cancel(id);
    }
  }

  schedule(params: {
    threadId: string;
    getThread: () => AssistantThread | undefined;
    getAccessToken: () => Promise<string | null>;
    refreshAccessToken: () => Promise<string | null>;
    applyTitle: (
      threadId: string,
      patch: {
        title?: string;
        titleSource: 'generated';
        titleUpdatedAt: number;
        titleMessageCount: number;
        titleSubjectSignature: string;
      },
    ) => void;
    force?: boolean;
    debounceMs?: number;
    streamChat?: (opts: StreamAssistantChatOptions) => Promise<StreamAssistantChatResult>;
  }): void {
    const initialThread = params.getThread();
    if (!initialThread) return;
    const decision = shouldGenerateOrRefineTitle(initialThread, { force: params.force });
    if (!decision.shouldRun) return;

    this.cancel(params.threadId);
    const requestSeq = (this.seqByThread.get(params.threadId) ?? 0) + 1;
    this.seqByThread.set(params.threadId, requestSeq);

    const delay =
      typeof params.debounceMs === 'number'
        ? params.debounceMs
        : decision.stage === 'initial' || decision.stage === 'manual-regenerate'
          ? 60
          : 600;

    const timer = setTimeout(() => {
      this.timersByThread.delete(params.threadId);
      const current = params.getThread();
      if (!current) return;
      if (!params.force && current.titleSource === 'user') return;
      if (this.seqByThread.get(params.threadId) !== requestSeq) return;

      const controller = new AbortController();
      this.controllersByThread.set(params.threadId, controller);

      void (async () => {
        try {
          const token = await params.getAccessToken().catch(() => null);
          if (controller.signal.aborted || this.seqByThread.get(params.threadId) !== requestSeq) {
            return;
          }
          const result = await generateThreadTitle({
            messages: current.uiMessages,
            currentTitle: current.title,
            stage: decision.stage,
            accessToken: token,
            refreshAccessToken: params.refreshAccessToken,
            signal: controller.signal,
            streamChat: params.streamChat,
          });
          if (controller.signal.aborted || this.seqByThread.get(params.threadId) !== requestSeq) {
            return;
          }
          const latest = params.getThread();
          if (!latest) return;
          if (!params.force && latest.titleSource === 'user') return;

          params.applyTitle(params.threadId, {
            ...(result.title && !result.keepCurrent ? { title: result.title } : {}),
            titleSource: 'generated',
            titleUpdatedAt: Date.now(),
            titleMessageCount: decision.exchangeCount,
            titleSubjectSignature: decision.signature,
          });
        } finally {
          if (this.controllersByThread.get(params.threadId) === controller) {
            this.controllersByThread.delete(params.threadId);
          }
        }
      })();
    }, delay);

    this.timersByThread.set(params.threadId, timer);
  }
}
