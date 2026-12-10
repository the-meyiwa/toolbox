import { resolveEnvironmentsApiBase } from '@kernel/execution/environments-client';

export type AssistantMode = 'auto' | 'fast' | 'reasoning' | 'code';

export interface AssistantToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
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

export interface AssistantApiMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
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

export interface AssistantStreamMeta {
  provider: string;
  label: string;
  model: string;
  firstTokenMs?: number;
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

export interface StreamAssistantChatOptions {
  messages: AssistantApiMessage[];
  tools?: AssistantToolDefinition[];
  mode?: AssistantMode;
  turnId?: string;
  accessToken?: string | null;
  signal?: AbortSignal;
  onDelta?: (textChunk: string) => void;
  onMeta?: (meta: AssistantStreamMeta) => void;
}

export interface StreamAssistantChatResult {
  content: string;
  toolCalls: AssistantToolCall[];
  finishReason: string | null;
  providerMeta: AssistantStreamMeta | null;
  usage: AssistantUsage | null;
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
            : `Gateway status check failed (HTTP ${res.status}).`,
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

export async function streamAssistantChat(
  options: StreamAssistantChatOptions,
): Promise<StreamAssistantChatResult> {
  const {
    messages,
    tools,
    mode = 'auto',
    turnId,
    accessToken,
    signal,
    onDelta,
    onMeta,
  } = options;

  const base = resolveEnvironmentsApiBase();
  const res = await fetch(`${base}/api/assistant/v2/chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...buildAuthHeaders(accessToken),
    },
    body: JSON.stringify({
      messages,
      ...(tools && tools.length > 0 ? { tools } : {}),
      mode,
      ...(turnId ? { turnId } : {}),
    }),
    signal,
  });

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
  let finishReason: string | null = null;
  let providerMeta: AssistantStreamMeta | null = null;
  let usage: AssistantUsage | null = null;

  const toolCallMap = new Map<
    number,
    { id: string; type: 'function'; name: string; arguments: string }
  >();

  const flushEvent = () => {
    const eventName = currentEvent;
    const rawData = dataLines.join('\n').trim();
    currentEvent = '';
    dataLines = [];
    if (!rawData) return;

    if (rawData === '[DONE]') {
      return;
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawData) as Record<string, unknown>;
    } catch {
      return;
    }

    if (eventName === 'provider') {
      providerMeta = {
        provider: typeof parsed.provider === 'string' ? parsed.provider : 'ai',
        label: typeof parsed.label === 'string' ? parsed.label : 'Provider',
        model: typeof parsed.model === 'string' ? parsed.model : 'default',
        firstTokenMs: typeof parsed.firstTokenMs === 'number' ? parsed.firstTokenMs : undefined,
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

    if (typeof delta.content === 'string' && delta.content.length > 0) {
      content += delta.content;
      onDelta?.(delta.content);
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
    }));

  return {
    content,
    toolCalls,
    finishReason,
    providerMeta,
    usage,
  };
}
