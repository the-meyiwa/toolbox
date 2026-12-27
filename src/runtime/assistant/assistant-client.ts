import { resolveEnvironmentsApiBase } from '@kernel/execution/environments-client';

export interface AssistantToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
  extra_content?: unknown;
}

export interface AssistantToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: {
      type: 'object';
      properties: Record<string, unknown>;
      required?: string[];
    };
  };
}

export type AssistantMessageContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export interface AssistantApiMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | AssistantMessageContentPart[] | null;
  tool_calls?: AssistantToolCall[];
  tool_call_id?: string;
  name?: string;
}

export interface AssistantProviderStatus {
  available: boolean;
  founder?: boolean;
  policyReady?: boolean;
  error?: string;
}

export type ReasoningEffort = 'low' | 'medium' | 'high';

export function normalizeReasoningEffort(raw: unknown): ReasoningEffort | undefined {
  if (typeof raw !== 'string') return undefined;
  const lower = raw.trim().toLowerCase();
  if (lower === 'high') return 'high';
  if (lower === 'medium') return 'medium';
  if (lower === 'low' || lower === 'minimal' || lower === 'none') return 'low';
  return undefined;
}

export function formatReasoningEffortLabel(effort?: ReasoningEffort | null): 'Low' | 'Medium' | 'High' | null {
  if (effort === 'low') return 'Low';
  if (effort === 'medium') return 'Medium';
  if (effort === 'high') return 'High';
  return null;
}

export interface AssistantStreamMeta {
  provider: string;
  label: string;
  model: string;
  firstTokenMs?: number;
  reasoningEffort?: ReasoningEffort;
}

export interface AssistantUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
}

export class AssistantGatewayError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'AssistantGatewayError';
    this.status = status;
    this.code = code;
  }
}

export type AssistantExecutionMode = 'light' | 'quick' | 'auto' | 'fast' | 'reasoning';

export interface StreamAssistantChatOptions {
  messages: AssistantApiMessage[];
  tools?: AssistantToolDefinition[];
  mode?: AssistantExecutionMode;
  turnId?: string;
  requestId?: string;
  accessToken?: string | null;
  refreshAccessToken?: () => Promise<string | null>;
  signal?: AbortSignal;
  onDelta?: (textChunk: string) => void;
  onThinking?: (thinkingChunk: string) => void;
  onMeta?: (meta: AssistantStreamMeta) => void;
}

export interface StreamAssistantChatResult {
  content: string;
  thinking: string;
  toolCalls: AssistantToolCall[];
  finishReason: string | null;
  providerMeta: AssistantStreamMeta | null;
  usage: AssistantUsage | null;
  clientFirstTokenMs?: number;
}

function buildAuthHeaders(accessToken?: string | null): Record<string, string> {
  const headers: Record<string, string> = {};
  if (accessToken && accessToken.trim()) {
    headers.Authorization = `Bearer ${accessToken.trim()}`;
  }
  return headers;
}

export async function fetchAssistantProviderStatus(
  accessToken?: string | null,
): Promise<AssistantProviderStatus> {
  const base = resolveEnvironmentsApiBase();
  try {
    const res = await fetch(`${base}/api/assistant/v2/providers`, {
      method: 'GET',
      headers: buildAuthHeaders(accessToken),
    });
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok || !data) {
      return {
        available: false,
        error:
          data && typeof data.error === 'string'
            ? data.error
            : res.ok
              ? 'Assistant AI service is not connected in this environment.'
              : `Assistant service is currently unavailable (HTTP ${res.status}).`,
      };
    }
    return {
      available: Boolean(data.available),
      founder: typeof data.founder === 'boolean' ? data.founder : undefined,
      policyReady: typeof data.policyReady === 'boolean' ? data.policyReady : undefined,
    };
  } catch (err) {
    return {
      available: false,
      error: err instanceof Error ? err.message : 'Unable to reach Assistant gateway.',
    };
  }
}

export function warmAssistantGateway(accessToken?: string | null): void {
  const base = resolveEnvironmentsApiBase();
  void fetch(`${base}/api/assistant/v2/warm`, {
    method: 'POST',
    headers: buildAuthHeaders(accessToken),
  }).catch(() => {});
}

function partialTagTail(text: string, tag: string): number {
  const max = Math.min(text.length, tag.length - 1);
  for (let len = max; len > 0; len--) {
    if (text.endsWith(tag.slice(0, len))) return len;
  }
  return 0;
}

export async function streamAssistantChat(
  options: StreamAssistantChatOptions,
): Promise<StreamAssistantChatResult> {
  const {
    messages,
    tools,
    mode,
    turnId,
    requestId,
    accessToken,
    refreshAccessToken,
    signal,
    onDelta,
    onThinking,
    onMeta,
  } = options;

  const tReqStart = performance.now();
  let clientFirstTokenMs: number | undefined;
  const base = resolveEnvironmentsApiBase();
  const makeRequest = (token: string | null | undefined) =>
    fetch(`${base}/api/assistant/v2/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(requestId ? { 'X-Idempotency-Key': requestId } : {}),
        ...(turnId ? { 'X-Turn-Id': turnId } : {}),
        ...buildAuthHeaders(token),
      },
      body: JSON.stringify({
        messages,
        ...(mode && mode !== 'auto' ? { mode } : {}),
        ...(tools && tools.length > 0 ? { tools } : {}),
        ...(turnId ? { turnId } : {}),
      }),
      signal,
    });

  let res = await makeRequest(accessToken);

  if (res.status === 401 && refreshAccessToken) {
    const refreshed = await refreshAccessToken().catch(() => null);
    if (refreshed && refreshed !== accessToken) {
      res = await makeRequest(refreshed);
    }
  }

  if (!res.ok) {
    const raw = await res.text().catch(() => '');
    let msg = `Assistant request failed (HTTP ${res.status}).`;
    let code: string | undefined;
    try {
      const parsed = JSON.parse(raw) as { error?: unknown; code?: unknown };
      if (typeof parsed.error === 'string' && parsed.error.trim()) {
        msg = parsed.error;
      }
      if (typeof parsed.code === 'string' && parsed.code.trim()) {
        code = parsed.code;
      }
    } catch {
      if (raw.trim()) msg = raw.trim().slice(0, 300);
    }
    throw new AssistantGatewayError(msg, res.status, code);
  }

  if (!res.body) {
    throw new AssistantGatewayError('Assistant response stream is unavailable.', 502, 'no_body');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();

  let buffer = '';
  let currentEvent = '';
  let dataLines: string[] = [];
  let content = '';
  let thinking = '';
  let finishReason: string | null = null;
  let sawDone = false;
  let providerMeta: AssistantStreamMeta | null = null;
  let usage: AssistantUsage | null = null;

  // State machine to separate inline <thought>...</thought> (Gemini) from visible text
  let inThoughtTag = false;
  let tagCarry = '';

  const emitText = (chunk: string) => {
    if (!chunk) return;
    if (clientFirstTokenMs === undefined) {
      clientFirstTokenMs = Math.round(performance.now() - tReqStart);
    }
    content += chunk;
    onDelta?.(chunk);
  };

  const emitThinking = (chunk: string) => {
    if (!chunk) return;
    if (clientFirstTokenMs === undefined) {
      clientFirstTokenMs = Math.round(performance.now() - tReqStart);
    }
    thinking += chunk;
    onThinking?.(chunk);
  };

  const processContentChunk = (rawChunk: string, flushAll = false) => {
    let s = tagCarry + rawChunk;
    tagCarry = '';
    while (s.length > 0) {
      if (!inThoughtTag) {
        const openIdx = s.indexOf('<thought>');
        if (openIdx >= 0) {
          emitText(s.slice(0, openIdx));
          s = s.slice(openIdx + '<thought>'.length);
          inThoughtTag = true;
          continue;
        }
        if (!flushAll) {
          const tail = partialTagTail(s, '<thought>');
          if (tail > 0) {
            emitText(s.slice(0, s.length - tail));
            tagCarry = s.slice(s.length - tail);
            return;
          }
        }
        emitText(s);
        return;
      } else {
        const closeIdx = s.indexOf('</thought>');
        if (closeIdx >= 0) {
          emitThinking(s.slice(0, closeIdx));
          s = s.slice(closeIdx + '</thought>'.length);
          inThoughtTag = false;
          continue;
        }
        if (!flushAll) {
          const tail = partialTagTail(s, '</thought>');
          if (tail > 0) {
            emitThinking(s.slice(0, s.length - tail));
            tagCarry = s.slice(s.length - tail);
            return;
          }
        }
        emitThinking(s);
        return;
      }
    }
  };

  const toolCallMap = new Map<
    number,
    { id: string; type: 'function'; name: string; arguments: string; extra_content?: unknown }
  >();

  const flushEvent = () => {
    const eventName = currentEvent;
    const rawData = dataLines.join('\n').trim();
    currentEvent = '';
    dataLines = [];
    if (!rawData) return;

    if (rawData === '[DONE]') {
      sawDone = true;
      return;
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawData) as Record<string, unknown>;
    } catch {
      return;
    }

    if (eventName === 'provider') {
      const reasoningEffort = normalizeReasoningEffort(
        parsed.reasoningEffort ?? parsed.reasoning_effort,
      );
      providerMeta = {
        provider: typeof parsed.provider === 'string' ? parsed.provider : 'ai',
        label: typeof parsed.label === 'string' ? parsed.label : 'Provider',
        model: typeof parsed.model === 'string' ? parsed.model : 'default',
        firstTokenMs: typeof parsed.firstTokenMs === 'number' ? parsed.firstTokenMs : undefined,
        ...(reasoningEffort ? { reasoningEffort } : {}),
      };
      onMeta?.(providerMeta);
      return;
    }

    if (eventName === 'attempts') {
      return;
    }

    if (eventName === 'error' || parsed.error) {
      const errObj =
        parsed.error && typeof parsed.error === 'object'
          ? (parsed.error as Record<string, unknown>)
          : parsed;
      const errMsg =
        typeof errObj.message === 'string'
          ? errObj.message
          : typeof errObj.error === 'string'
            ? errObj.error
            : 'The model stream returned an error.';
      const errStatus = typeof errObj.status === 'number' ? errObj.status : 502;
      const errCode = typeof errObj.code === 'string' ? errObj.code : undefined;
      throw new AssistantGatewayError(errMsg, errStatus, errCode);
    }

    if (parsed.usage && typeof parsed.usage === 'object') {
      const u = parsed.usage as Record<string, unknown>;
      usage = {
        prompt_tokens: typeof u.prompt_tokens === 'number' ? u.prompt_tokens : undefined,
        completion_tokens: typeof u.completion_tokens === 'number' ? u.completion_tokens : undefined,
        total_tokens: typeof u.total_tokens === 'number' ? u.total_tokens : undefined,
      };
    }

    const chunkEffort = normalizeReasoningEffort(
      parsed.reasoningEffort ?? parsed.reasoning_effort,
    );
    if (chunkEffort && providerMeta && !providerMeta.reasoningEffort) {
      providerMeta = { ...providerMeta, reasoningEffort: chunkEffort };
      onMeta?.(providerMeta);
    }

    const choices = Array.isArray(parsed.choices)
      ? (parsed.choices as Array<Record<string, unknown>>)
      : [];
    const choice = choices[0];
    if (!choice) return;

    if (typeof choice.finish_reason === 'string' && choice.finish_reason) {
      finishReason = choice.finish_reason;
    }

    const delta =
      choice.delta && typeof choice.delta === 'object'
        ? (choice.delta as Record<string, unknown>)
        : null;
    if (!delta) return;

    const reasoningDelta =
      typeof delta.reasoning_content === 'string'
        ? delta.reasoning_content
        : typeof delta.reasoning === 'string'
          ? delta.reasoning
          : typeof delta.thinking === 'string'
            ? delta.thinking
            : '';
    if (reasoningDelta) {
      emitThinking(reasoningDelta);
    }

    if (typeof delta.content === 'string' && delta.content.length > 0) {
      processContentChunk(delta.content, false);
    }

    if (Array.isArray(delta.tool_calls)) {
      for (const item of delta.tool_calls as Array<Record<string, unknown>>) {
        const idx = typeof item.index === 'number' ? item.index : 0;
        const entry = toolCallMap.get(idx) ?? {
          id: typeof item.id === 'string' && item.id ? item.id : `call_${idx}`,
          type: 'function' as const,
          name: '',
          arguments: '',
        };
        if (typeof item.id === 'string' && item.id) {
          entry.id = item.id;
        }
        if (item.extra_content !== undefined) {
          entry.extra_content = item.extra_content;
        }
        const fn =
          item.function && typeof item.function === 'object'
            ? (item.function as Record<string, unknown>)
            : null;
        if (fn) {
          if (typeof fn.name === 'string' && fn.name) {
            entry.name += fn.name;
          }
          if (typeof fn.arguments === 'string' && fn.arguments) {
            entry.arguments += fn.arguments;
          }
        }
        toolCallMap.set(idx, entry);
      }
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (line === '') {
          flushEvent();
          continue;
        }
        if (line.startsWith(':')) {
          continue;
        }
        if (line.startsWith('event:')) {
          currentEvent = line.slice(6).trim();
          continue;
        }
        if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).replace(/^ /, ''));
        }
      }
    }

    const tail = buffer + decoder.decode();
    if (tail) {
      for (const line of tail.split(/\r?\n/)) {
        if (line === '') {
          flushEvent();
        } else if (line.startsWith('event:')) {
          currentEvent = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).replace(/^ /, ''));
        }
      }
    }
    flushEvent();
    processContentChunk('', true);
  } finally {
    reader.releaseLock();
  }

  const toolCalls: AssistantToolCall[] = [...toolCallMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, tc]) => ({
      id: tc.id,
      type: 'function',
      function: {
        name: tc.name,
        arguments: tc.arguments || '{}',
      },
      ...(tc.extra_content !== undefined ? { extra_content: tc.extra_content } : {}),
    }));

  if (!content.trim() && toolCalls.length === 0 && !sawDone && !finishReason) {
    if (signal?.aborted) {
      throw new DOMException('Aborted by user', 'AbortError');
    }
    throw new AssistantGatewayError(
      'The Assistant stream ended unexpectedly before returning a response. Please try again.',
      502,
      'empty_stream',
    );
  }

  return {
    content,
    thinking,
    toolCalls,
    finishReason,
    providerMeta,
    usage,
    clientFirstTokenMs,
  };
}
