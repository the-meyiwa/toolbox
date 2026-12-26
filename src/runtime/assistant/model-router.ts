import type { AssistantExecutionMode, AssistantStreamMeta, AssistantUsage } from './assistant-client';
import type { IntentClassification } from './intent-engine';

export interface ModelCapabilityProfile {
  provider: 'gemini' | 'openai' | 'deepseek' | 'groq' | 'openrouter';
  model: string;
  contextWindowTokens: number;
  maxRequestBytes: number;
  supportsTools: boolean;
  supportsStructuredOutput: boolean;
  supportsStreaming: boolean;
  supportsVision: boolean;
  supportsReasoning: boolean;
  latencyTier: 'ultra-fast' | 'fast' | 'balanced' | 'deliberate';
  costTier: 'free' | 'low' | 'medium' | 'high';
}

/**
 * Structured registry of models configured on the Toolbox Assistant gateway (`server-assistant.js`).
 */
export const MODEL_CAPABILITY_REGISTRY: ModelCapabilityProfile[] = [
  {
    provider: 'gemini',
    model: 'gemini-3.8-flash',
    contextWindowTokens: 1_000_000,
    maxRequestBytes: 256_000,
    supportsTools: true,
    supportsStructuredOutput: true,
    supportsStreaming: true,
    supportsVision: true,
    supportsReasoning: true,
    latencyTier: 'fast',
    costTier: 'low',
  },
  {
    provider: 'openai',
    model: 'gpt-6-luna',
    contextWindowTokens: 200_000,
    maxRequestBytes: 64_000,
    supportsTools: true,
    supportsStructuredOutput: true,
    supportsStreaming: true,
    supportsVision: true,
    supportsReasoning: true,
    latencyTier: 'balanced',
    costTier: 'medium',
  },
  {
    provider: 'openai',
    model: 'gpt-6.1-sol',
    contextWindowTokens: 200_000,
    maxRequestBytes: 64_000,
    supportsTools: true,
    supportsStructuredOutput: true,
    supportsStreaming: true,
    supportsVision: true,
    supportsReasoning: true,
    latencyTier: 'deliberate',
    costTier: 'high',
  },
  {
    provider: 'openai',
    model: 'gpt-5-mini',
    contextWindowTokens: 128_000,
    maxRequestBytes: 64_000,
    supportsTools: true,
    supportsStructuredOutput: true,
    supportsStreaming: true,
    supportsVision: true,
    supportsReasoning: true,
    latencyTier: 'fast',
    costTier: 'low',
  },
  {
    provider: 'deepseek',
    model: 'deepseek-chat',
    contextWindowTokens: 128_000,
    maxRequestBytes: 128_000,
    supportsTools: true,
    supportsStructuredOutput: true,
    supportsStreaming: true,
    supportsVision: false,
    supportsReasoning: true,
    latencyTier: 'balanced',
    costTier: 'low',
  },
  {
    provider: 'groq',
    model: 'openai/gpt-oss-120b',
    contextWindowTokens: 128_000,
    maxRequestBytes: 64_000,
    supportsTools: true,
    supportsStructuredOutput: true,
    supportsStreaming: true,
    supportsVision: false,
    supportsReasoning: true,
    latencyTier: 'ultra-fast',
    costTier: 'free',
  },
  {
    provider: 'groq',
    model: 'llama-3.1-8b-instant',
    contextWindowTokens: 128_000,
    maxRequestBytes: 40_000,
    supportsTools: false,
    supportsStructuredOutput: false,
    supportsStreaming: true,
    supportsVision: false,
    supportsReasoning: false,
    latencyTier: 'ultra-fast',
    costTier: 'free',
  },
  {
    provider: 'openrouter',
    model: 'openrouter/free',
    contextWindowTokens: 64_000,
    maxRequestBytes: 64_000,
    supportsTools: true,
    supportsStructuredOutput: false,
    supportsStreaming: true,
    supportsVision: true,
    supportsReasoning: false,
    latencyTier: 'balanced',
    costTier: 'free',
  },
];

export function lookupModelProfile(provider?: string, model?: string): ModelCapabilityProfile | null {
  if (!provider && !model) return null;
  return (
    MODEL_CAPABILITY_REGISTRY.find(
      (m) =>
        (!provider || m.provider === provider) &&
        (!model || m.model === model),
    ) ?? null
  );
}

export interface ModeRoutingDecision {
  mode: AssistantExecutionMode;
  reason: string;
  allowToolSchemas: boolean;
  maxContextChars: number;
  fallbackReason?: string;
}

/**
 * Routes a turn to the optimal Toolbox gateway execution lane (`light`, `quick`, `fast`, `auto`, `reasoning`)
 * matching `server-assistant.js`'s exact contract so trivial chat avoids unnecessary tool/reasoning overhead,
 * plain knowledge queries use the fast `quick` lane, Loom/tool work stays on reliable tool-calling lanes,
 * and deep architecture/debugging escalates to `reasoning`.
 *
 * Explicit user overrides are preserved whenever compatible with required capabilities (vision/tools).
 */
export function routeTurnToMode(input: {
  intent: IntentClassification;
  toolCount: number;
  messageCount: number;
  hasImages: boolean;
  round: number;
  explicitMode?: AssistantExecutionMode;
}): ModeRoutingDecision {
  const { intent, toolCount, messageCount, hasImages, round, explicitMode } = input;

  // Preserve explicit non-auto user override when compatible with required capabilities
  if (explicitMode && explicitMode !== 'auto') {
    if ((explicitMode === 'light' || explicitMode === 'quick') && toolCount > 0) {
      return {
        mode: 'auto',
        reason: `Explicit mode "${explicitMode}" does not carry tool schemas; upgraded to tool-capable "auto" lane.`,
        allowToolSchemas: true,
        maxContextChars: 36_000,
        fallbackReason: `${explicitMode}_incompatible_with_tools`,
      };
    }
    if (explicitMode === 'light' && hasImages) {
      return {
        mode: 'quick',
        reason: 'Explicit mode "light" does not support vision inputs; upgraded to vision-capable "quick" lane.',
        allowToolSchemas: false,
        maxContextChars: 24_000,
        fallbackReason: 'light_incompatible_with_vision',
      };
    }
    return {
      mode: explicitMode,
      reason: `Preserved explicit execution mode "${explicitMode}".`,
      allowToolSchemas: explicitMode !== 'light' && explicitMode !== 'quick' && toolCount > 0,
      maxContextChars: explicitMode === 'light' ? 12_000 : 36_000,
    };
  }

  // Round 0 trivial small talk with no images or tools -> ultra-fast light lane
  if (
    round === 0 &&
    intent.primary === 'conversation' &&
    intent.complexity === 'trivial' &&
    toolCount === 0 &&
    !hasImages &&
    messageCount <= 12
  ) {
    return {
      mode: 'light',
      reason: 'Trivial conversational message routed to ultra-fast light lane without tool schemas.',
      allowToolSchemas: false,
      maxContextChars: 12_000,
    };
  }

  // Plain knowledge / writing / summarization without tools -> bounded quick lane (matches server QUICK_MAX_MESSAGES=18)
  if (
    round === 0 &&
    toolCount === 0 &&
    messageCount <= 16 &&
    intent.complexity !== 'complex' &&
    (intent.primary === 'factual' ||
      intent.primary === 'writing' ||
      intent.primary === 'summarization' ||
      intent.primary === 'conversation')
  ) {
    return {
      mode: 'quick',
      reason: 'Direct knowledge/writing turn with zero tools routed to fast quick lane.',
      allowToolSchemas: false,
      maxContextChars: 24_000,
    };
  }

  // Deep architecture / root-cause / complex non-tool analysis -> reasoning lane
  if (intent.complexity === 'complex' && toolCount === 0) {
    return {
      mode: 'reasoning',
      reason: 'Complex analysis routed to high-reasoning lane.',
      allowToolSchemas: false,
      maxContextChars: 36_000,
    };
  }

  // Standard or complex tool-calling / Loom development -> reliable `auto` lane (keeps payload strictly < 64 KB for OpenAI & Gemini)
  return {
    mode: 'auto',
    reason:
      toolCount > 0
        ? `Tool-using ${intent.primary} turn (${toolCount} tools) routed to reliable tool-calling auto lane.`
        : 'General turn routed to balanced auto lane.',
    allowToolSchemas: toolCount > 0,
    maxContextChars: 36_000,
  };
}

export type CompletionStatus =
  | 'completed'
  | 'partial'
  | 'failed'
  | 'blocked_permission'
  | 'blocked_infrastructure'
  | 'awaiting_approval'
  | 'cancelled';

export interface TurnTelemetry {
  turnId: string;
  timestamp: number;
  intent: IntentClassification['primary'];
  complexity: IntentClassification['complexity'];
  mode: AssistantExecutionMode;
  provider?: string;
  model?: string;
  firstTokenMs?: number;
  totalMs: number;
  toolRounds: number;
  toolCalls: number;
  parallelToolCalls: number;
  retries: number;
  failureCategories: string[];
  estimatedPayloadBytes: number;
  usage?: AssistantUsage | null;
  completionStatus: CompletionStatus;
}

const MAX_TELEMETRY_RECORDS = 100;
const telemetryRing: TurnTelemetry[] = [];

/**
 * Records privacy-safe per-turn observability metrics (never stores prompts, responses, or secrets).
 */
export function recordTurnTelemetry(entry: TurnTelemetry): void {
  telemetryRing.push(entry);
  if (telemetryRing.length > MAX_TELEMETRY_RECORDS) {
    telemetryRing.splice(0, telemetryRing.length - MAX_TELEMETRY_RECORDS);
  }
}

export function getRecentTurnTelemetry(limit = 30): TurnTelemetry[] {
  return telemetryRing.slice(-limit);
}

export function clearTurnTelemetry(): void {
  telemetryRing.length = 0;
}

export function summarizeTelemetryMeta(meta?: AssistantStreamMeta | null): {
  provider?: string;
  model?: string;
} {
  return {
    provider: meta?.provider,
    model: meta?.model,
  };
}
