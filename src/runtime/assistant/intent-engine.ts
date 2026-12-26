import type { ActiveProjectContext } from './development-orchestrator';
import type { UiMessage } from './conversation-store';

export type IntentCategory =
  | 'conversation'
  | 'factual'
  | 'calculation'
  | 'research'
  | 'summarization'
  | 'writing'
  | 'edit_content'
  | 'file_analysis'
  | 'file_generation'
  | 'development'
  | 'project_modification'
  | 'app_interaction'
  | 'multi_step_workflow'
  | 'background_task'
  | 'sensitive_operation';

export interface ActiveArtifactRef {
  path: string;
  filename: string;
  title: string;
  format: 'markdown' | 'csv' | 'json' | 'code' | 'text';
  version: number;
  bytes: number;
  preview?: string;
  updatedAt: number;
}

export interface ActiveTaskRef {
  id: string;
  goal: string;
  status: 'in_progress' | 'interrupted' | 'awaiting_approval' | 'completed' | 'failed';
  completedSteps: string[];
  remainingSteps: string[];
  projectSlug?: string;
  artifactPath?: string;
  updatedAt: number;
}

export interface UserConstraints {
  forbidWebSearch: boolean;
  forbidCodeChanges: boolean;
  preserveExisting: boolean;
  conciseRequested: boolean;
  explicitNoTools: boolean;
  formatPreference?: 'bullets' | 'table' | 'json' | 'markdown' | 'csv' | 'code';
  contradictions: string[];
  rawConstraintNotes: string[];
}

export interface ResolvedReference {
  kind: 'artifact' | 'project' | 'task' | 'option' | 'message' | 'file';
  phrase: string;
  targetId: string;
  label: string;
  confidence: number;
}

export interface IntentClassification {
  primary: IntentCategory;
  secondary: IntentCategory[];
  confidence: number;
  requiresTools: boolean;
  requiresPlanning: boolean;
  requiresClarification: boolean;
  clarificationReason?: string;
  complexity: 'trivial' | 'standard' | 'complex';
  constraints: UserConstraints;
  references: ResolvedReference[];
  originalPrompt: string;
}

export interface IntentInput {
  prompt: string;
  hasAttachments?: boolean;
  hasImageAttachment?: boolean;
  useBrowser?: boolean;
  activeProject?: ActiveProjectContext | null;
  activeArtifacts?: ActiveArtifactRef[];
  activeTask?: ActiveTaskRef | null;
  recentUiMessages?: UiMessage[];
}

const SMALL_TALK_RE =
  /^(?:hi|hello|hey|yo|sup|good\s+(?:morning|afternoon|evening)|thanks|thank\s+you|thx|ok|okay|cool|nice|got\s+it|bye|goodbye|how\s+are\s+you|what'?s\s+up)[!.,?\s]*$/i;

const FORBID_WEB_RE =
  /\b(?:don'?t|do\s+not|no|without|skip|avoid)\s+(?:search(?:ing)?\s+(?:the\s+)?web|web\s+search|brows(?:e|ing)|go(?:ing)?\s+online|look(?:ing)?\s+online|internet)\b/i;

const FORBID_TOOLS_RE =
  /\b(?:without\s+(?:calling|using)\s+(?:any\s+)?tools|no\s+tools|just\s+answer\s+directly)\b/i;

const CONCISE_RE =
  /\b(?:shorter|more\s+concise|brief(?:er|ly)?|tl;dr|in\s+one\s+sentence|under\s+\d+\s+(?:words|bullets|lines)|trim\s+it|condense)\b/i;

const SENSITIVE_RE =
  /\b(?:delete|remove|wipe|erase|uninstall|rm\s+-rf|drop\s+table|sudo|format\s+disk|overwrite|kill\s+process|close\s+all|send\s+(?:this\s+)?email|push\s+to\s+(?:remote|origin|main))\b/i;

const CALCULATION_RE =
  /(?:^\s*[\d(][\d\s+\-*/%^().,=]+[\d)]\s*$|(?:\b(?:calculate|compute|convert|what\s+is|how\s+much\s+is)\b.*(?:\d|%|\bsqrt\b|\bkm\b|\bmiles\b|\bvat\b|\bcompound\s+interest\b|\bequation\b)))/i;

const RESEARCH_RE =
  /\b(?:search\s+(?:the\s+)?web|browse|latest|current\s+(?:news|price|version|status)|news|today'?s|website|https?:\/\/|look\s+up|compare\s+prices|find\s+sources|cite\s+sources|check\s+online|research\b)\b/i;

const DEV_CREATE_RE =
  /\b(?:(?:build|create|make|develop|scaffold|generate)\s+(?:me\s+)?(?:a|an|my)\s+(?:[\w-]+\s+){0,5}(?:app|application|tool|program|script|library|widget|game|calculator|tracker|timer|loom\s+project)\b|loom_(?:create|write|read|check|build|run|list|inspect|delete|rename|search|install|open)\w*|project\.loom|tbapp|developer\s+studio|compile|unit\s+test)\b/i;

const DEV_MODIFY_RE =
  /\b(?:fix\s+(?:the\s+)?(?:bug|error|build|test|previous\s+implementation|compilation)|add\s+(?:a\s+|an\s+)?(?:button|feature|screen|tab|test|dependency|reset|dark\s+mode)|refactor|rebuild|re-?run\s+(?:loom_)?(?:check|tests?)|install\s+(?:the\s+)?app|open\s+(?:it|the\s+project|this)\s+in\s+(?:developer\s+)?studio|preview\s+(?:the\s+)?app|inspect\s+(?:the\s+)?project)\b/i;

const ARTIFACT_GEN_RE =
  /\b(?:create\s+(?:a|an)\s+(?:[\w-]+\s+){0,2}(?:document|report|artifact|markdown|csv|spreadsheet|json|guide|plan|spec|memo|notes?|file)\b|save\s+(?:this|it|that|a)\s+(?:as\s+)?(?:a\s+)?(?:file|artifact|markdown|document|csv|json)|export\s+to\s+(?:file|artifact|csv|markdown)|write\s+(?:a\s+|the\s+)?file\b|write\s+to\s+file|\bwrite_file\b|\bsave_artifact\b)/i;

const EDIT_CONTENT_RE =
  /\b(?:make\s+(?:it|that|this)\s+(?:shorter|longer|clearer|simpler|formal|casual|better)|rewrite\s+(?:it|that|this)|edit\s+(?:it|that|the\s+(?:document|artifact|report|draft|file))|update\s+(?:the\s+)?(?:document|artifact|report|spreadsheet|file)|revise\s+(?:it|that|the\s+(?:document|artifact|draft))|add\s+(?:that|this|a\s+section)\s+to\s+(?:the\s+)?(?:existing\s+)?(?:document|artifact|spreadsheet|file|report)|change\s+the\s+(?:first|second|third|fourth|\d+(?:st|nd|rd|th)?)\s+(?:option|item|point|section))\b/i;

const FILE_ANALYSIS_RE =
  /\b(?:read|inspect|analy[sz]e|parse|extract|summari[sz]e|check|search)\s+(?:the\s+|this\s+|my\s+)?(?:attached\s+)?(?:file|files|document|pdf|csv|json|spreadsheet|folder|directory|logs?|image|screenshot)\b/i;

const APP_INTERACTION_RE =
  /\b(?:(?:open|launch|close|switch\s+to|change|set|list|show|check|add|create|schedule|send|read|search)\s+(?:the\s+|my\s+)?(?:[\w-]+\s+){0,2}(?:app|apps|installed\s+apps|window|windows|workspace|theme|wallpaper|setting|settings|store|calculator|terminal|files|notes?|calendar|events?|music|mail|emails?|inbox|linux|desktop\s+state)|run\s+(?:a\s+)?(?:bash|shell|linux|terminal|python|node)\s+command)\b/i;

const SUMMARIZE_RE = /\b(?:summari[sz]e|tldr|tl;dr|key\s+takeaways|recap|brief\s+overview)\b/i;

const WRITING_RE =
  /\b(?:write\s+(?:a|an|me)\s+(?:[\w-]+\s+){0,3}(?:email|essay|letter|story|poem|post|draft|outline|explanation|paragraph|analysis)|draft\s+(?:a|an)\s+|compose\s+(?:a|an)\s+|perform\s+(?:a|an)\s+(?:[\w-]+\s+){0,4}(?:analysis|review|audit|comparison)|explain\s+|describe\s+|compare\s+|what\s+is\s+|how\s+does\s+|why\s+does\s+)\b/i;

const BACKGROUND_RE =
  /\b(?:schedule|every\s+(?:day|morning|monday|hour|week)|remind\s+me|in\s+the\s+background|automation|cron)\b/i;

const CONTINUE_RE =
  /\b(?:continue(?:\s+where\s+we\s+(?:stopped|left\s+off))?|resume(?:\s+(?:the\s+)?(?:task|work|project))?|pick\s+up\s+where\s+we\s+left\s+off|keep\s+going|finish\s+(?:it|that|the\s+task))\b/i;

const COMPLEX_REASONING_RE =
  /\b(?:architect(?:ure)?|system\s+design|prove|derive|root\s+cause|comprehensive|end[- ]to[- ]end|multi[- ]step|trade[- ]?offs?|security\s+audit|debug\s+why|compare\s+and\s+contrast)\b/i;

export function extractUserConstraints(prompt: string): UserConstraints {
  const raw: string[] = [];
  const forbidWebSearch = FORBID_WEB_RE.test(prompt);
  if (forbidWebSearch) raw.push('Do not search the web or browse online for this turn.');

  const forbidCodeChanges = /\b(?:don'?t|do\s+not)\s+(?:edit|modify|change|write)\s+(?:any\s+)?(?:code|files?)\b/i.test(prompt);
  if (forbidCodeChanges) raw.push('Read-only inspection requested; do not modify code or files.');

  const preserveExisting = /\b(?:preserve|keep|don'?t\s+(?:change|touch|overwrite|break)|without\s+modifying)\b/i.test(prompt);
  if (preserveExisting) raw.push('Preserve existing unrelated content and behaviour.');

  const conciseRequested = CONCISE_RE.test(prompt);
  if (conciseRequested) raw.push('Keep the response concise and directly focused.');

  const explicitNoTools = FORBID_TOOLS_RE.test(prompt);
  if (explicitNoTools) raw.push('Answer directly without calling external tools.');

  let formatPreference: UserConstraints['formatPreference'];
  if (/\b(?:as\s+a?\s*json|json\s+format)\b/i.test(prompt)) formatPreference = 'json';
  else if (/\b(?:as\s+a?\s*csv|csv\s+format)\b/i.test(prompt)) formatPreference = 'csv';
  else if (/\b(?:as\s+a?\s*table|markdown\s+table)\b/i.test(prompt)) formatPreference = 'table';
  else if (/\b(?:bullet\s*points?|bulleted\s+list)\b/i.test(prompt)) formatPreference = 'bullets';
  else if (/\b(?:markdown)\b/i.test(prompt)) formatPreference = 'markdown';

  const contradictions: string[] = [];
  if (forbidWebSearch && RESEARCH_RE.test(prompt.replace(FORBID_WEB_RE, ''))) {
    contradictions.push(
      'Prompt both mentions web research and forbids searching the web; honoring the restrictive constraint (no web search).',
    );
  }
  if (forbidCodeChanges && (DEV_CREATE_RE.test(prompt) || DEV_MODIFY_RE.test(prompt))) {
    contradictions.push(
      'Prompt both mentions code changes and forbids modifying files; honoring the restrictive read-only constraint.',
    );
  }
  if (explicitNoTools && (DEV_CREATE_RE.test(prompt) || RESEARCH_RE.test(prompt))) {
    contradictions.push(
      'Prompt asks for an external action while forbidding tool calls; honoring the explicit no-tools constraint.',
    );
  }

  return {
    forbidWebSearch,
    forbidCodeChanges,
    preserveExisting,
    conciseRequested,
    explicitNoTools,
    formatPreference,
    contradictions,
    rawConstraintNotes: raw,
  };
}

function extractNumberedOptionsFromLastAssistant(recentUiMessages: UiMessage[]): string[] {
  const lastAssistant = [...recentUiMessages].reverse().find((m) => m.role === 'assistant' && m.text.trim());
  if (!lastAssistant) return [];
  const matches: string[] = [];
  for (const line of lastAssistant.text.split('\n')) {
    const m = /^\s*(?:\d+[.)]|[-*]\s+\*\*Option\s+\d+\*\*:?)\s+(.+)$/i.exec(line.trim());
    if (m && m[1]) matches.push(m[1].trim().slice(0, 120));
  }
  return matches;
}

/**
 * Resolves conversational references ("it", "make it shorter", "the same project",
 * "continue where we stopped", "change the second option") deterministically against
 * active thread artifacts, projects, task state, and recent assistant output.
 */
export function resolveConversationalReferences(input: IntentInput): ResolvedReference[] {
  const prompt = input.prompt || '';
  const refs: ResolvedReference[] = [];
  const artifacts = input.activeArtifacts ?? [];
  const latestArtifact = artifacts[0] ?? null;

  // 1. Continuation reference -> active task state or active project
  if (CONTINUE_RE.test(prompt)) {
    if (input.activeTask && input.activeTask.status !== 'completed') {
      refs.push({
        kind: 'task',
        phrase: prompt.match(CONTINUE_RE)?.[0] || 'continue',
        targetId: input.activeTask.id,
        label: `Resume active task: "${input.activeTask.goal}" (remaining: ${input.activeTask.remainingSteps.join(', ') || 'verify & finish'})`,
        confidence: 0.95,
      });
    } else if (input.activeProject) {
      refs.push({
        kind: 'project',
        phrase: prompt.match(CONTINUE_RE)?.[0] || 'continue',
        targetId: input.activeProject.projectPath,
        label: `Continue work on active project "${input.activeProject.slug}" (${input.activeProject.projectPath})`,
        confidence: 0.88,
      });
    }
  }

  // 2. Ordinal option reference ("change the second option", "use option 3")
  const ordinalMatch =
    /\b(?:(?:the\s+)?(first|second|third|fourth|fifth)|option\s+(\d+))\b/i.exec(prompt);
  if (ordinalMatch && input.recentUiMessages?.length) {
    const wordMap: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5 };
    const idx = ordinalMatch[1]
      ? wordMap[ordinalMatch[1].toLowerCase()] ?? 0
      : Number(ordinalMatch[2] || 0);
    const options = extractNumberedOptionsFromLastAssistant(input.recentUiMessages);
    if (idx >= 1 && idx <= options.length) {
      refs.push({
        kind: 'option',
        phrase: ordinalMatch[0],
        targetId: `option-${idx}`,
        label: `Option #${idx} from previous response: "${options[idx - 1]}"`,
        confidence: 0.92,
      });
    }
  }

  // 3. Explicit or implicit artifact reference ("make it shorter", "add that to the existing spreadsheet", "edit the document")
  const explicitArtifactPhrase =
    /\b(?:(?:the|our|this|my)\s+(?:[\w-]+\s+){0,4}(?:document|artifact|report|spreadsheet|csv|file|draft|markdown|guide)|make\s+(?:it|that|this)\s+\w+|shorten\s+it|rewrite\s+it|revise\s+it|expand\s+it|trim\s+it|update\s+it)\b/i.exec(
      prompt,
    );
  if (explicitArtifactPhrase && latestArtifact) {
    // Match specific format if mentioned (e.g. "spreadsheet" -> .csv)
    const mentionsSpreadsheet = /\b(?:spreadsheet|csv|table)\b/i.test(prompt);
    const chosen =
      (mentionsSpreadsheet
        ? artifacts.find((a) => a.format === 'csv' || a.filename.endsWith('.csv'))
        : null) ?? latestArtifact;
    refs.push({
      kind: 'artifact',
      phrase: explicitArtifactPhrase[0],
      targetId: chosen.path,
      label: `Existing artifact "${chosen.title}" at ${chosen.path} (v${chosen.version}, ${chosen.format}) — read & update in place instead of creating a duplicate`,
      confidence: 0.93,
    });
  }

  // 4. Project reference ("the same project", "previous implementation", "the project we were working on", "open it in Studio")
  const projectPhrase =
    /\b(?:the\s+(?:same|previous|current|active)\s+(?:project|app|implementation)|the\s+project\s+we\s+were\s+working\s+on|previous\s+implementation|open\s+(?:it|the\s+project)\s+in\s+(?:developer\s+)?studio|the\s+app|the\s+project)\b/i.exec(
      prompt,
    );
  if (projectPhrase && input.activeProject) {
    refs.push({
      kind: 'project',
      phrase: projectPhrase[0],
      targetId: input.activeProject.projectPath,
      label: `Active ${input.activeProject.backend} project "${input.activeProject.slug}" at ${input.activeProject.projectPath}`,
      confidence: 0.94,
    });
  } else if (
    input.activeProject &&
    !refs.some((r) => r.kind === 'artifact') &&
    DEV_MODIFY_RE.test(prompt)
  ) {
    refs.push({
      kind: 'project',
      phrase: 'active project',
      targetId: input.activeProject.projectPath,
      label: `Active ${input.activeProject.backend} project "${input.activeProject.slug}" at ${input.activeProject.projectPath}`,
      confidence: 0.85,
    });
  }

  return refs;
}

/**
 * Deterministic, zero-model-call task classifier and reference resolver.
 * Preserves the original user prompt untouched while surfacing structured intent,
 * constraints, resolved references, and complexity for routing & capability selection.
 */
export function classifyIntent(input: IntentInput): IntentClassification {
  const prompt = (input.prompt || '').trim();
  const constraints = extractUserConstraints(prompt);
  const references = resolveConversationalReferences(input);
  const secondary: IntentCategory[] = [];
  const hasActiveProject = Boolean(input.activeProject);
  const hasArtifactRef = references.some((r) => r.kind === 'artifact');
  const hasProjectRef = references.some((r) => r.kind === 'project');
  const hasTaskRef = references.some((r) => r.kind === 'task');

  if (SENSITIVE_RE.test(prompt)) secondary.push('sensitive_operation');
  if (BACKGROUND_RE.test(prompt)) secondary.push('background_task');

  let primary: IntentCategory = 'conversation';
  let confidence = 0.85;

  if (!prompt && input.hasAttachments) {
    primary = 'file_analysis';
    confidence = 0.95;
  } else if (SMALL_TALK_RE.test(prompt) && !input.hasAttachments && !input.useBrowser) {
    primary = 'conversation';
    confidence = 0.98;
  } else if (
    (hasProjectRef || (hasActiveProject && DEV_MODIFY_RE.test(prompt))) &&
    !hasArtifactRef &&
    !/\b(?:create\s+(?:a\s+|an\s+)?new\s+(?:app|project|loom)|build\s+(?:a\s+|an\s+)?new\s+(?:app|project|loom))\b/i.test(
      prompt,
    )
  ) {
    primary = 'project_modification';
    confidence = 0.93;
  } else if (ARTIFACT_GEN_RE.test(prompt) && !hasArtifactRef) {
    primary = 'file_generation';
    confidence = 0.92;
  } else if (
    DEV_CREATE_RE.test(prompt) &&
    !hasArtifactRef &&
    !constraints.forbidCodeChanges
  ) {
    primary = 'development';
    confidence = 0.94;
  } else if (hasArtifactRef || (EDIT_CONTENT_RE.test(prompt) && (input.activeArtifacts?.length || input.recentUiMessages?.length))) {
    primary = 'edit_content';
    confidence = hasArtifactRef ? 0.93 : 0.84;
  } else if (input.hasAttachments || FILE_ANALYSIS_RE.test(prompt) || /\/home\/[\w./-]+/.test(prompt)) {
    primary = /\b(?:write|save|create)\b/i.test(prompt) ? 'file_generation' : 'file_analysis';
    confidence = 0.9;
  } else if ((input.useBrowser || RESEARCH_RE.test(prompt)) && !constraints.forbidWebSearch) {
    primary = 'research';
    confidence = input.useBrowser ? 0.98 : 0.88;
  } else if (APP_INTERACTION_RE.test(prompt)) {
    primary = 'app_interaction';
    confidence = 0.89;
  } else if (CALCULATION_RE.test(prompt)) {
    primary = 'calculation';
    confidence = 0.92;
  } else if (SUMMARIZE_RE.test(prompt)) {
    primary = 'summarization';
    confidence = 0.88;
  } else if (hasTaskRef) {
    primary = 'multi_step_workflow';
    confidence = 0.9;
  } else if (WRITING_RE.test(prompt)) {
    primary = /\b(?:what\s+is|how\s+does|why\s+does|when\s+did|who\s+(?:is|was)|explain\s+(?:how|what|why))\b/i.test(prompt)
      ? 'factual'
      : 'writing';
    confidence = 0.84;
  } else if (/\?\s*$/.test(prompt) && prompt.length < 240) {
    primary = 'factual';
    confidence = 0.78;
  } else if (prompt.length > 180 && /\b(?:and\s+then|first\b.*\bthen\b|step\s+by\s+step|end[- ]to[- ]end)\b/i.test(prompt)) {
    primary = 'multi_step_workflow';
    confidence = 0.84;
  }

  // Multi-step secondary tag if multiple chained actions exist
  const hasMultipleClauses =
    (prompt.match(/\b(?:and\s+then|after\s+that|also\s+(?:run|check|build|save|open|create)|then\s+(?:run|check|build|test|save|open))\b/gi)?.length ?? 0) >= 1;
  if (
    hasMultipleClauses &&
    primary !== 'multi_step_workflow' &&
    primary !== 'conversation' &&
    primary !== 'factual'
  ) {
    secondary.push('multi_step_workflow');
  }

  // Determine whether tools are actually needed
  const pureKnowledgeIntent =
    (primary === 'conversation' ||
      primary === 'factual' ||
      primary === 'writing' ||
      primary === 'summarization') &&
    !input.useBrowser &&
    !input.hasAttachments &&
    !hasArtifactRef &&
    !hasProjectRef &&
    !hasTaskRef &&
    !secondary.includes('sensitive_operation') &&
    !secondary.includes('background_task') &&
    !/\b(?:my\s+(?:files|projects|apps|calendar|emails|notes|memory|workspace|desktop|settings)|remember\s+that|forget\s+that|draw|chart|plot|diagram|graph|linux|bash|shell\s+command|write_file|read_file|save_artifact|browse_web|linux_exec|launch_app|close_app)\b|\/home\/[\w./-]+/i.test(
      prompt,
    );

  const requiresTools = !constraints.explicitNoTools && !pureKnowledgeIntent;

  // Complexity classification
  const isGenuineSmallTalk =
    primary === 'conversation' &&
    (SMALL_TALK_RE.test(prompt) ||
      (prompt.length <= 60 && !input.hasAttachments && !input.activeTask && !(input.activeArtifacts?.length)));
  const complexity: IntentClassification['complexity'] =
    isGenuineSmallTalk || (primary === 'calculation' && prompt.length < 120)
      ? 'trivial'
      : primary === 'development' ||
          primary === 'project_modification' ||
          primary === 'multi_step_workflow' ||
          secondary.includes('multi_step_workflow') ||
          COMPLEX_REASONING_RE.test(prompt) ||
          prompt.length > 700
        ? 'complex'
        : 'standard';

  const requiresPlanning =
    complexity === 'complex' &&
    (primary === 'development' ||
      primary === 'project_modification' ||
      primary === 'multi_step_workflow' ||
      secondary.includes('multi_step_workflow'));

  // Request clarification ONLY when a destructive/project-opening request has zero identifiable target
  let requiresClarification = false;
  let clarificationReason: string | undefined;
  if (
    /\b(?:delete\s+(?:that|it|the\s+file|the\s+project)|overwrite\s+(?:it|that))\b/i.test(prompt) &&
    references.length === 0 &&
    !input.activeProject &&
    !(input.activeArtifacts?.length)
  ) {
    requiresClarification = true;
    clarificationReason = 'Destructive request has no identifiable file, artifact, or project target.';
  }

  return {
    primary,
    secondary: Array.from(new Set(secondary)),
    confidence,
    requiresTools,
    requiresPlanning,
    requiresClarification,
    clarificationReason,
    complexity,
    constraints,
    references,
    originalPrompt: prompt,
  };
}
