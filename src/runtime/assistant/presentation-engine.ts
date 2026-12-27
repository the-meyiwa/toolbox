import type { IntentClassification } from './intent-engine';

export type AssistantPresentationMode =
  | 'adaptive'
  | 'text-first'
  | 'visual-first'
  | 'interactive-first';

export type AssistantResponseDetail = 'concise' | 'balanced' | 'detailed';

export type AssistantLearningStyle = 'off' | 'examples' | 'guided';

export type AssistantAutonomyLevel = 'ask-first' | 'balanced' | 'autonomous-reversible';

export type RecommendedPresentationFormat =
  | 'direct'
  | 'structured-text'
  | 'diagram'
  | 'comparison'
  | 'interactive'
  | 'executable';

export interface SequenceExplorerWidget {
  widgetType: 'sequence-explorer';
  title: string;
  preset: 'collatz' | 'fibonacci' | 'powers-of-two' | 'triangular';
  initialValue: number;
  presets?: number[];
  maxSteps?: number;
  showChallenge?: boolean;
  caption?: string;
}

export interface AlgorithmVisualizerWidget {
  widgetType: 'algorithm-visualizer';
  title: string;
  algorithm: 'binary-search' | 'linear-search' | 'bubble-sort' | 'insertion-sort';
  items: number[];
  target?: number;
  caption?: string;
}

export interface CalculatorFieldSpec {
  id: string;
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
}

export interface CalculatorWidget {
  widgetType: 'calculator';
  title: string;
  formula: 'vat' | 'compound-interest' | 'loan-payment' | 'percentage';
  fields: CalculatorFieldSpec[];
  currency?: string;
  caption?: string;
}

export interface ComparisonTableWidget {
  widgetType: 'comparison-table';
  title: string;
  columns: string[];
  rows: Array<{
    label: string;
    values: Array<string | number>;
    unit?: string;
    higherIsBetter?: boolean;
  }>;
  chartMetricIndex?: number;
  caption?: string;
}

export interface InteractiveDiagramWidget {
  widgetType: 'interactive-diagram';
  title: string;
  layout?: 'horizontal' | 'vertical';
  nodes: Array<{
    id: string;
    label: string;
    role?: string;
    description: string;
    inputs?: string[];
    outputs?: string[];
  }>;
  edges: Array<{
    from: string;
    to: string;
    label?: string;
  }>;
  caption?: string;
}

export interface QuizWidget {
  widgetType: 'quiz';
  title: string;
  questions: Array<{
    prompt: string;
    options: string[];
    correctIndex: number;
    explanation: string;
  }>;
  caption?: string;
}

export type InteractiveWidgetSpec =
  | SequenceExplorerWidget
  | AlgorithmVisualizerWidget
  | CalculatorWidget
  | ComparisonTableWidget
  | InteractiveDiagramWidget
  | QuizWidget;

export interface PresentationPreferences {
  presentationMode: AssistantPresentationMode;
  responseDetail: AssistantResponseDetail;
  learningStyle: AssistantLearningStyle;
  autonomyLevel: AssistantAutonomyLevel;
}

export const DEFAULT_PRESENTATION_PREFS: PresentationPreferences = {
  presentationMode: 'adaptive',
  responseDetail: 'balanced',
  learningStyle: 'off',
  autonomyLevel: 'balanced',
};

export interface PresentationDecision {
  recommendedFormat: RecommendedPresentationFormat;
  allowInteractive: boolean;
  allowVisual: boolean;
  suggestedWidget?: InteractiveWidgetSpec;
  promptGuidance: string;
  reason: string;
}

function clamp(n: number, min: number, max: number, fallback: number): number {
  if (typeof n !== 'number' || !Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function cleanStr(v: unknown, maxLen: number, fallback = ''): string {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, maxLen) : fallback;
}

/**
 * Strictly validates structured widget specifications before rendering or storing.
 * Rejects malformed payloads cleanly so interactive components never crash or inject raw HTML.
 */
export function validateInteractiveWidgetSpec(
  raw: unknown,
): { ok: true; spec: InteractiveWidgetSpec } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Widget specification must be a JSON object.' };
  }
  const obj = raw as Record<string, unknown>;
  const widgetType = cleanStr(obj.widgetType, 40);
  const title = cleanStr(obj.title, 96);
  const caption = cleanStr(obj.caption, 220) || undefined;

  if (!title) {
    return { ok: false, error: 'Widget specification requires a non-empty title.' };
  }

  switch (widgetType) {
    case 'sequence-explorer': {
      const preset = cleanStr(obj.preset, 24);
      if (
        preset !== 'collatz' &&
        preset !== 'fibonacci' &&
        preset !== 'powers-of-two' &&
        preset !== 'triangular'
      ) {
        return { ok: false, error: `Unsupported sequence preset "${preset}".` };
      }
      const initialValue = Math.round(clamp(Number(obj.initialValue ?? 27), 1, 100_000, 27));
      const maxSteps = Math.round(clamp(Number(obj.maxSteps ?? 250), 10, 500, 250));
      const presets = Array.isArray(obj.presets)
        ? obj.presets
            .map((v) => Math.round(Number(v)))
            .filter((n) => Number.isFinite(n) && n >= 1 && n <= 100_000)
            .slice(0, 6)
        : undefined;
      return {
        ok: true,
        spec: {
          widgetType: 'sequence-explorer',
          title,
          preset,
          initialValue,
          presets: presets && presets.length > 0 ? presets : undefined,
          maxSteps,
          showChallenge: Boolean(obj.showChallenge),
          caption,
        },
      };
    }

    case 'algorithm-visualizer': {
      const algorithm = cleanStr(obj.algorithm, 24);
      if (
        algorithm !== 'binary-search' &&
        algorithm !== 'linear-search' &&
        algorithm !== 'bubble-sort' &&
        algorithm !== 'insertion-sort'
      ) {
        return { ok: false, error: `Unsupported algorithm "${algorithm}".` };
      }
      const rawItems = Array.isArray(obj.items) ? obj.items : [3, 7, 11, 18, 24, 31, 42, 56, 73];
      const items = rawItems
        .map((v) => Number(v))
        .filter((n) => Number.isFinite(n))
        .slice(0, 24);
      if (items.length < 3) {
        return { ok: false, error: 'Algorithm visualizer requires at least 3 numeric items.' };
      }
      const normalizedItems =
        algorithm === 'binary-search' ? [...items].sort((a, b) => a - b) : items;
      const target =
        obj.target !== undefined && Number.isFinite(Number(obj.target))
          ? Number(obj.target)
          : normalizedItems[Math.floor(normalizedItems.length * 0.66)];
      return {
        ok: true,
        spec: {
          widgetType: 'algorithm-visualizer',
          title,
          algorithm,
          items: normalizedItems,
          target,
          caption,
        },
      };
    }

    case 'calculator': {
      const formula = cleanStr(obj.formula, 24);
      if (
        formula !== 'vat' &&
        formula !== 'compound-interest' &&
        formula !== 'loan-payment' &&
        formula !== 'percentage'
      ) {
        return { ok: false, error: `Unsupported calculator formula "${formula}".` };
      }
      const rawFields = Array.isArray(obj.fields) ? obj.fields : [];
      const fields: CalculatorFieldSpec[] = rawFields
        .filter((f): f is Record<string, unknown> => Boolean(f && typeof f === 'object'))
        .slice(0, 6)
        .map((f, idx) => ({
          id: cleanStr(f.id, 32, `field-${idx}`),
          label: cleanStr(f.label, 48, `Input ${idx + 1}`),
          value: clamp(Number(f.value ?? 0), -1_000_000_000, 1_000_000_000, 0),
          min: f.min !== undefined && Number.isFinite(Number(f.min)) ? Number(f.min) : undefined,
          max: f.max !== undefined && Number.isFinite(Number(f.max)) ? Number(f.max) : undefined,
          step: f.step !== undefined && Number.isFinite(Number(f.step)) && Number(f.step) > 0 ? Number(f.step) : undefined,
          unit: cleanStr(f.unit, 12) || undefined,
        }));
      return {
        ok: true,
        spec: {
          widgetType: 'calculator',
          title,
          formula,
          fields,
          currency: cleanStr(obj.currency, 6, '£') || '£',
          caption,
        },
      };
    }

    case 'comparison-table': {
      const columns = Array.isArray(obj.columns)
        ? obj.columns.map((c) => cleanStr(c, 48)).filter(Boolean).slice(0, 6)
        : [];
      const rawRows = Array.isArray(obj.rows) ? obj.rows : [];
      const rows = rawRows
        .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
        .slice(0, 16)
        .map((r) => ({
          label: cleanStr(r.label, 64),
          values: Array.isArray(r.values)
            ? r.values.slice(0, columns.length).map((v) => (typeof v === 'number' ? v : cleanStr(v, 64, String(v ?? ''))))
            : [],
          unit: cleanStr(r.unit, 16) || undefined,
          higherIsBetter: typeof r.higherIsBetter === 'boolean' ? r.higherIsBetter : undefined,
        }))
        .filter((r) => r.label && r.values.length > 0);
      if (columns.length < 2 || rows.length === 0) {
        return { ok: false, error: 'Comparison table requires at least 2 columns and 1 row.' };
      }
      return {
        ok: true,
        spec: {
          widgetType: 'comparison-table',
          title,
          columns,
          rows,
          chartMetricIndex:
            typeof obj.chartMetricIndex === 'number' && Number.isFinite(obj.chartMetricIndex)
              ? Math.max(0, Math.min(rows.length - 1, Math.round(obj.chartMetricIndex)))
              : undefined,
          caption,
        },
      };
    }

    case 'interactive-diagram': {
      const rawNodes = Array.isArray(obj.nodes) ? obj.nodes : [];
      const nodes = rawNodes
        .filter((n): n is Record<string, unknown> => Boolean(n && typeof n === 'object'))
        .slice(0, 12)
        .map((n, idx) => ({
          id: cleanStr(n.id, 32, `node-${idx}`),
          label: cleanStr(n.label, 48),
          role: cleanStr(n.role, 36) || undefined,
          description: cleanStr(n.description, 280),
          inputs: Array.isArray(n.inputs)
            ? n.inputs.map((x) => cleanStr(x, 48)).filter(Boolean).slice(0, 5)
            : undefined,
          outputs: Array.isArray(n.outputs)
            ? n.outputs.map((x) => cleanStr(x, 48)).filter(Boolean).slice(0, 5)
            : undefined,
        }))
        .filter((n) => n.label && n.description);
      const validIds = new Set(nodes.map((n) => n.id));
      const rawEdges = Array.isArray(obj.edges) ? obj.edges : [];
      const edges = rawEdges
        .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === 'object'))
        .slice(0, 24)
        .map((e) => ({
          from: cleanStr(e.from, 32),
          to: cleanStr(e.to, 32),
          label: cleanStr(e.label, 36) || undefined,
        }))
        .filter((e) => validIds.has(e.from) && validIds.has(e.to));
      if (nodes.length < 2) {
        return { ok: false, error: 'Interactive diagram requires at least 2 valid nodes.' };
      }
      return {
        ok: true,
        spec: {
          widgetType: 'interactive-diagram',
          title,
          layout: obj.layout === 'vertical' ? 'vertical' : 'horizontal',
          nodes,
          edges,
          caption,
        },
      };
    }

    case 'quiz': {
      const rawQs = Array.isArray(obj.questions) ? obj.questions : [];
      const questions = rawQs
        .filter((q): q is Record<string, unknown> => Boolean(q && typeof q === 'object'))
        .slice(0, 10)
        .map((q) => {
          const options = Array.isArray(q.options)
            ? q.options.map((o) => cleanStr(o, 120)).filter(Boolean).slice(0, 5)
            : [];
          const correctIndex = Math.max(
            0,
            Math.min(Math.max(0, options.length - 1), Math.round(Number(q.correctIndex ?? 0))),
          );
          return {
            prompt: cleanStr(q.prompt, 240),
            options,
            correctIndex,
            explanation: cleanStr(q.explanation, 320, 'Review the concept above for details.'),
          };
        })
        .filter((q) => q.prompt && q.options.length >= 2);
      if (questions.length === 0) {
        return { ok: false, error: 'Quiz widget requires at least 1 valid question with 2+ options.' };
      }
      return {
        ok: true,
        spec: {
          widgetType: 'quiz',
          title,
          questions,
          caption,
        },
      };
    }

    default:
      return { ok: false, error: `Unknown interactive widget type "${widgetType}".` };
  }
}

/**
 * Pure computational helper for Collatz sequence exploration (shared between widget UI and tests).
 */
export function computeCollatzSequence(
  startValue: number,
  maxSteps = 250,
): {
  start: number;
  steps: Array<{ step: number; value: number; operation: 'start' | 'even' | 'odd' }>;
  reachedOne: boolean;
  peakValue: number;
  peakStep: number;
  evenCount: number;
  oddCount: number;
} {
  const start = Math.max(1, Math.min(100_000, Math.round(startValue || 1)));
  const limit = Math.max(10, Math.min(500, Math.round(maxSteps || 250)));
  const steps: Array<{ step: number; value: number; operation: 'start' | 'even' | 'odd' }> = [
    { step: 0, value: start, operation: 'start' },
  ];
  let cur = start;
  let peakValue = start;
  let peakStep = 0;
  let evenCount = 0;
  let oddCount = 0;

  for (let s = 1; s <= limit && cur !== 1; s++) {
    if (cur % 2 === 0) {
      cur = cur / 2;
      evenCount += 1;
      steps.push({ step: s, value: cur, operation: 'even' });
    } else {
      cur = cur * 3 + 1;
      oddCount += 1;
      steps.push({ step: s, value: cur, operation: 'odd' });
    }
    if (cur > peakValue) {
      peakValue = cur;
      peakStep = s;
    }
  }

  return {
    start,
    steps,
    reachedOne: cur === 1,
    peakValue,
    peakStep,
    evenCount,
    oddCount,
  };
}

/**
 * Pure step trace generator for Binary Search (shared between widget UI and tests).
 */
export function computeBinarySearchSteps(
  sortedItems: number[],
  target: number,
): Array<{
  step: number;
  low: number;
  mid: number;
  high: number;
  midValue: number;
  outcome: 'found' | 'go-right' | 'go-left' | 'not-found';
  explanation: string;
}> {
  const arr = [...sortedItems].sort((a, b) => a - b);
  const trace: Array<{
    step: number;
    low: number;
    mid: number;
    high: number;
    midValue: number;
    outcome: 'found' | 'go-right' | 'go-left' | 'not-found';
    explanation: string;
  }> = [];

  let low = 0;
  let high = arr.length - 1;
  let step = 1;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const val = arr[mid]!;
    if (val === target) {
      trace.push({
        step,
        low,
        mid,
        high,
        midValue: val,
        outcome: 'found',
        explanation: `arr[${mid}] = ${val} equals target ${target}. Found in ${step} comparison${step === 1 ? '' : 's'}.`,
      });
      return trace;
    }
    if (val < target) {
      trace.push({
        step,
        low,
        mid,
        high,
        midValue: val,
        outcome: 'go-right',
        explanation: `arr[${mid}] = ${val} < ${target}, so discard indices ${low}..${mid} and search [${mid + 1}..${high}].`,
      });
      low = mid + 1;
    } else {
      trace.push({
        step,
        low,
        mid,
        high,
        midValue: val,
        outcome: 'go-left',
        explanation: `arr[${mid}] = ${val} > ${target}, so discard indices ${mid}..${high} and search [${low}..${mid - 1}].`,
      });
      high = mid - 1;
    }
    step += 1;
  }

  trace.push({
    step,
    low,
    mid: -1,
    high,
    midValue: NaN,
    outcome: 'not-found',
    explanation: `Search window is empty (low=${low} > high=${high}). Target ${target} is not in the array.`,
  });
  return trace;
}

/**
 * Detects when an interactive or visual learning widget adds genuine utility for a prompt,
 * strictly respecting the user's presentation preference (e.g. text-first disables auto widgets).
 */
export function selectPresentationPolicy(input: {
  prompt: string;
  intent?: IntentClassification | null;
  prefs?: Partial<PresentationPreferences>;
}): PresentationDecision {
  const prefs: PresentationPreferences = {
    ...DEFAULT_PRESENTATION_PREFS,
    ...(input.prefs || {}),
  };
  const prompt = (input.prompt || '').trim();
  const lower = prompt.toLowerCase();

  // Explicit per-turn user override always takes priority over saved preference
  const explicitTextOnly = /\b(text[- ]only|plain text|no (?:charts?|widgets?|diagrams?|interactive))\b/i.test(lower);
  const explicitInteractive = /\b(interactive|explorer|simulator|step[- ]by[- ]step visual|quiz me|turn this into an exercise)\b/i.test(lower);
  const explicitVisual = /\b(diagram|visual(?:ly|ize|ise)?|chart|plot|graph|architecture diagram)\b/i.test(lower);

  const allowInteractive =
    !explicitTextOnly && (explicitInteractive || prefs.presentationMode !== 'text-first');
  const allowVisual =
    !explicitTextOnly && (explicitVisual || explicitInteractive || prefs.presentationMode !== 'text-first');

  let recommendedFormat: RecommendedPresentationFormat = 'structured-text';
  let suggestedWidget: InteractiveWidgetSpec | undefined;
  let reason = 'Default structured prose and Markdown presentation.';

  // 1. Simple direct questions stay direct (never force widgets on trivial lookups)
  if (
    /\b(what time is it|what(?:'s| is) the date|hello|hi|hey|thanks|thank you)\b/i.test(lower) &&
    prompt.length < 48 &&
    !explicitInteractive
  ) {
    recommendedFormat = 'direct';
    reason = 'Direct factual or conversational query benefits from a concise answer.';
  } else if (input.intent?.primary === 'development' || input.intent?.primary === 'project_modification') {
    recommendedFormat = 'executable';
    reason = 'Software creation/modification uses the executable Loom project workflow and live preview.';
  } else if (allowInteractive && /\bcollatz\b/i.test(lower)) {
    const startMatch = /\b(?:start(?:ing)?(?:\s+at|\s+with|\s+from)?|n\s*=|for)\s+(\d{1,5})\b/i.exec(prompt);
    const initialValue = startMatch ? Number(startMatch[1]) : 27;
    recommendedFormat = 'interactive';
    suggestedWidget = {
      widgetType: 'sequence-explorer',
      title: 'Collatz Conjecture Explorer',
      preset: 'collatz',
      initialValue: clamp(initialValue, 1, 100_000, 27),
      presets: [7, 19, 27, 97, 871],
      maxSteps: 250,
      showChallenge: true,
      caption: 'Even numbers halve (n / 2); odd numbers triple plus one (3n + 1).',
    };
    reason = 'Collatz conjecture is best understood with an interactive sequence explorer alongside mathematical notation.';
  } else if (allowInteractive && /\bfibonacci\b/i.test(lower) && /\b(explain|show|how|explore|visual|interactive|teach)\b/i.test(lower)) {
    recommendedFormat = 'interactive';
    suggestedWidget = {
      widgetType: 'sequence-explorer',
      title: 'Fibonacci Sequence Explorer',
      preset: 'fibonacci',
      initialValue: 12,
      presets: [8, 12, 16, 20],
      maxSteps: 30,
      caption: 'Each term equals the sum of the two preceding terms.',
    };
    reason = 'Fibonacci sequence exploration benefits from interactive stepping and growth visualization.';
  } else if (allowInteractive && /\b(binary search|linear search|bubble sort|insertion sort)\b/i.test(lower)) {
    const algo = /\blinear search\b/i.test(lower)
      ? 'linear-search'
      : /\bbubble sort\b/i.test(lower)
        ? 'bubble-sort'
        : /\binsertion sort\b/i.test(lower)
          ? 'insertion-sort'
          : 'binary-search';
    const labelMap = {
      'binary-search': 'Binary Search Step-by-Step',
      'linear-search': 'Linear Search Step-by-Step',
      'bubble-sort': 'Bubble Sort Step-by-Step',
      'insertion-sort': 'Insertion Sort Step-by-Step',
    } as const;
    recommendedFormat = 'interactive';
    suggestedWidget = {
      widgetType: 'algorithm-visualizer',
      title: labelMap[algo],
      algorithm: algo,
      items:
        algo === 'bubble-sort' || algo === 'insertion-sort'
          ? [38, 14, 52, 9, 27, 41, 19]
          : [4, 11, 18, 25, 31, 42, 56, 68, 79],
      target: algo === 'binary-search' || algo === 'linear-search' ? 42 : undefined,
      caption: 'Step through comparisons and inspect pointer bounds directly.',
    };
    reason = `Algorithm instruction (${algo}) benefits from a step-by-step interactive demonstration.`;
  } else if (allowInteractive && /\b(vat|value added tax|sales tax)\b/i.test(lower) && /\b(calc|calculate|calculator|how much|add|remove)\b/i.test(lower)) {
    const amountMatch = /\b(\d+(?:\.\d{1,2})?)\b/.exec(prompt);
    const amount = amountMatch ? Number(amountMatch[1]) : 100;
    recommendedFormat = 'interactive';
    suggestedWidget = {
      widgetType: 'calculator',
      title: 'Interactive VAT Calculator',
      formula: 'vat',
      currency: '£',
      fields: [
        { id: 'amount', label: 'Net Amount', value: clamp(amount, 0, 10_000_000, 100), min: 0, max: 100_000, step: 1, unit: '£' },
        { id: 'rate', label: 'VAT Rate', value: 20, min: 0, max: 35, step: 0.5, unit: '%' },
      ],
      caption: 'Adjust amount or VAT rate to see both VAT-added and VAT-extracted breakdowns.',
    };
    reason = 'VAT calculation benefits from an interactive calculator with live net/tax/gross breakdown.';
  } else if (allowInteractive && /\bcompound interest\b/i.test(lower)) {
    recommendedFormat = 'interactive';
    suggestedWidget = {
      widgetType: 'calculator',
      title: 'Compound Interest Calculator',
      formula: 'compound-interest',
      currency: '£',
      fields: [
        { id: 'principal', label: 'Starting Principal', value: 1000, min: 100, max: 1_000_000, step: 100, unit: '£' },
        { id: 'rate', label: 'Annual Rate', value: 6, min: 0, max: 25, step: 0.25, unit: '%' },
        { id: 'years', label: 'Years', value: 10, min: 1, max: 50, step: 1, unit: 'yr' },
      ],
      caption: 'Explore exponential compounding over time.',
    };
    reason = 'Compound interest is clearer with live parameter adjustment and growth breakdown.';
  } else if (
    allowVisual &&
    /\bdns\b/i.test(lower) &&
    (explicitVisual || prefs.presentationMode === 'visual-first' || prefs.presentationMode === 'interactive-first')
  ) {
    recommendedFormat = 'diagram';
    suggestedWidget = {
      widgetType: 'interactive-diagram',
      title: 'How DNS Resolution Works',
      layout: 'horizontal',
      nodes: [
        { id: 'client', label: 'Browser / OS', role: 'Client', description: 'Checks local cache, then queries the configured recursive resolver.', outputs: ['Query: tlbox.app'] },
        { id: 'resolver', label: 'Recursive Resolver', role: 'ISP / 1.1.1.1', description: 'Queries root, TLD, and authoritative nameservers on the client’s behalf and caches the answer.', inputs: ['Query'], outputs: ['IP Address'] },
        { id: 'root', label: 'Root & TLD Servers', role: 'Directory', description: 'Directs the resolver to the authoritative nameservers responsible for the .app domain.' },
        { id: 'auth', label: 'Authoritative DNS', role: 'Record Owner', description: 'Returns the definitive A / AAAA / CNAME record and TTL for the requested hostname.', outputs: ['A/AAAA Record'] },
      ],
      edges: [
        { from: 'client', to: 'resolver', label: '1. Lookup' },
        { from: 'resolver', to: 'root', label: '2. Referral' },
        { from: 'resolver', to: 'auth', label: '3. Record' },
        { from: 'resolver', to: 'client', label: '4. Cached IP' },
      ],
      caption: 'Select any stage to inspect its role in resolving a hostname.',
    };
    reason = 'Visual/interactive preference selected; DNS benefits from a clickable resolution flow diagram.';
  } else if (/\b(compare|versus|vs\.?)\b/i.test(lower)) {
    recommendedFormat = allowVisual ? 'comparison' : 'structured-text';
    reason = 'Comparisons are clearest as structured comparison tables with optional metric visualization.';
  } else if (explicitVisual || /\b(architecture|pipeline|lifecycle|flow)\b/i.test(lower)) {
    recommendedFormat = allowVisual ? 'diagram' : 'structured-text';
    reason = 'Architectural and process topics benefit from a clean interactive diagram.';
  }

  // Build concise prompt guidance strictly separated from personality
  const guidanceLines: string[] = [];

  if (prefs.presentationMode === 'text-first' || explicitTextOnly) {
    guidanceLines.push(
      'PRESENTATION PREFERENCE (Text-First): Deliver a clear, well-structured text and Markdown response. Do not call render_interactive_widget, draw_illustration, or render_chart unless explicitly asked in this turn.',
    );
  } else if (prefs.presentationMode === 'interactive-first' || explicitInteractive) {
    guidanceLines.push(
      'PRESENTATION PREFERENCE (Interactive-First): Whenever the topic involves a concept, algorithm, formula, comparison, architecture, or quiz, call render_interactive_widget alongside a crisp explanation.',
    );
  } else if (prefs.presentationMode === 'visual-first' || explicitVisual) {
    guidanceLines.push(
      'PRESENTATION PREFERENCE (Visual-First): Prefer clear diagrams, charts, or structured interactive visuals (render_interactive_widget, render_chart, draw_illustration) paired with concise commentary.',
    );
  } else {
    guidanceLines.push(
      'PRESENTATION PREFERENCE (Adaptive): Match presentation to usefulness. Keep simple questions direct; use render_interactive_widget (sequence-explorer, algorithm-visualizer, calculator, comparison-table, interactive-diagram, quiz) when interactive exploration genuinely clarifies the concept.',
    );
  }

  if (prefs.responseDetail === 'concise') {
    guidanceLines.push('RESPONSE DETAIL: Concise — keep explanations tight, scannable, and free of filler.');
  } else if (prefs.responseDetail === 'detailed') {
    guidanceLines.push('RESPONSE DETAIL: Detailed — include deeper technical rationale, edge cases, and worked examples.');
  }

  if (prefs.learningStyle === 'examples') {
    guidanceLines.push('LEARNING STYLE: Introduce concepts cleanly before using jargon and anchor explanations with concrete worked examples.');
  } else if (prefs.learningStyle === 'guided') {
    guidanceLines.push('LEARNING STYLE: Guided — explain concepts step-by-step, check understanding with a brief question or offer a short practice exercise when helpful.');
  }

  if (prefs.autonomyLevel === 'ask-first') {
    guidanceLines.push('EXECUTION AUTONOMY: Ask before performing consequential multi-file or system-changing actions.');
  } else if (prefs.autonomyLevel === 'autonomous-reversible') {
    guidanceLines.push('EXECUTION AUTONOMY: Execute routine reversible read/check/build steps smoothly while always honoring Toolbox permission dialogs and confirmation gates for destructive actions.');
  }

  if (suggestedWidget) {
    guidanceLines.push(
      `Note: An interactive "${suggestedWidget.title}" widget is already attached for this turn. Focus your prose on crisp mathematical/conceptual explanation without dumping a massive redundant table.`,
    );
  }

  return {
    recommendedFormat,
    allowInteractive,
    allowVisual,
    suggestedWidget,
    promptGuidance: guidanceLines.join('\n'),
    reason,
  };
}
