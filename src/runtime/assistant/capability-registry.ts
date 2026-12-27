import type { AssistantToolDefinition } from './assistant-client';
import type { IntentCategory, IntentClassification } from './intent-engine';

export type CapabilityCategory =
  | 'desktop'
  | 'apps'
  | 'files'
  | 'artifacts'
  | 'loom'
  | 'linux'
  | 'web'
  | 'browser'
  | 'visuals'
  | 'planning'
  | 'memory'
  | 'legacy'
  | 'plugin';

export type SideEffectClass =
  | 'none'
  | 'read'
  | 'write_local'
  | 'write_project'
  | 'execute'
  | 'network'
  | 'system_ui';

export interface CapabilityMetadata {
  id: string;
  category: CapabilityCategory;
  sideEffect: SideEffectClass;
  reversible: boolean;
  idempotent: boolean;
  parallelSafe: boolean;
  requiresConfirmation: boolean;
  requiredPermissions: string[];
  costTier: 'free' | 'low' | 'medium' | 'high';
  latencyTier: 'instant' | 'fast' | 'moderate' | 'slow';
  overlapsWith?: string[];
  untrustedOutput?: boolean;
}

/**
 * Authoritative capability metadata decorating existing Toolbox Assistant tools.
 * Does NOT duplicate the Toolbox App Registry; describes execution semantics for
 * intelligent selection, overlap avoidance, parallel batching, and security boundaries.
 */
export const CAPABILITY_METADATA: Record<string, CapabilityMetadata> = {
  get_desktop_state: {
    id: 'get_desktop_state',
    category: 'desktop',
    sideEffect: 'read',
    reversible: true,
    idempotent: true,
    parallelSafe: true,
    requiresConfirmation: false,
    requiredPermissions: [],
    costTier: 'free',
    latencyTier: 'instant',
  },
  list_installed_apps: {
    id: 'list_installed_apps',
    category: 'apps',
    sideEffect: 'read',
    reversible: true,
    idempotent: true,
    parallelSafe: true,
    requiresConfirmation: false,
    requiredPermissions: [],
    costTier: 'free',
    latencyTier: 'instant',
  },
  discover_capabilities: {
    id: 'discover_capabilities',
    category: 'apps',
    sideEffect: 'read',
    reversible: true,
    idempotent: true,
    parallelSafe: true,
    requiresConfirmation: false,
    requiredPermissions: [],
    costTier: 'free',
    latencyTier: 'instant',
    overlapsWith: ['list_installed_apps'],
  },
  search_store: {
    id: 'search_store',
    category: 'apps',
    sideEffect: 'read',
    reversible: true,
    idempotent: true,
    parallelSafe: true,
    requiresConfirmation: false,
    requiredPermissions: [],
    costTier: 'free',
    latencyTier: 'instant',
  },
  launch_app: {
    id: 'launch_app',
    category: 'apps',
    sideEffect: 'system_ui',
    reversible: true,
    idempotent: true,
    parallelSafe: false,
    requiresConfirmation: false,
    requiredPermissions: ['apps.launch'],
    costTier: 'free',
    latencyTier: 'fast',
  },
  dispatch_app_intent: {
    id: 'dispatch_app_intent',
    category: 'apps',
    sideEffect: 'execute',
    reversible: false,
    idempotent: false,
    parallelSafe: false,
    requiresConfirmation: false,
    requiredPermissions: ['intents:send'],
    costTier: 'free',
    latencyTier: 'fast',
  },
  close_app: {
    id: 'close_app',
    category: 'apps',
    sideEffect: 'system_ui',
    reversible: false,
    idempotent: true,
    parallelSafe: false,
    requiresConfirmation: true,
    requiredPermissions: ['apps.manage'],
    costTier: 'free',
    latencyTier: 'fast',
  },
  switch_workspace: {
    id: 'switch_workspace',
    category: 'desktop',
    sideEffect: 'system_ui',
    reversible: true,
    idempotent: true,
    parallelSafe: false,
    requiresConfirmation: false,
    requiredPermissions: ['workspaces.switch'],
    costTier: 'free',
    latencyTier: 'instant',
  },
  update_setting: {
    id: 'update_setting',
    category: 'desktop',
    sideEffect: 'system_ui',
    reversible: true,
    idempotent: true,
    parallelSafe: false,
    requiresConfirmation: false,
    requiredPermissions: ['settings.write'],
    costTier: 'free',
    latencyTier: 'instant',
  },
  search_files: {
    id: 'search_files',
    category: 'files',
    sideEffect: 'read',
    reversible: true,
    idempotent: true,
    parallelSafe: true,
    requiresConfirmation: false,
    requiredPermissions: ['fs.read'],
    costTier: 'free',
    latencyTier: 'fast',
    overlapsWith: ['loom_search_project'],
  },
  read_file: {
    id: 'read_file',
    category: 'files',
    sideEffect: 'read',
    reversible: true,
    idempotent: true,
    parallelSafe: true,
    requiresConfirmation: false,
    requiredPermissions: ['fs.read'],
    costTier: 'free',
    latencyTier: 'fast',
    overlapsWith: ['loom_read_file', 'read_artifact'],
    untrustedOutput: true,
  },
  write_file: {
    id: 'write_file',
    category: 'files',
    sideEffect: 'write_local',
    reversible: false,
    idempotent: true,
    parallelSafe: false,
    requiresConfirmation: true,
    requiredPermissions: ['fs.write'],
    costTier: 'free',
    latencyTier: 'fast',
    overlapsWith: ['loom_write_file', 'save_artifact'],
  },
  create_directory: {
    id: 'create_directory',
    category: 'files',
    sideEffect: 'write_local',
    reversible: true,
    idempotent: true,
    parallelSafe: false,
    requiresConfirmation: false,
    requiredPermissions: ['fs.write'],
    costTier: 'free',
    latencyTier: 'instant',
  },
  open_file_in_app: {
    id: 'open_file_in_app',
    category: 'files',
    sideEffect: 'system_ui',
    reversible: true,
    idempotent: true,
    parallelSafe: false,
    requiresConfirmation: false,
    requiredPermissions: ['apps.launch', 'fs.read'],
    costTier: 'free',
    latencyTier: 'fast',
  },
  save_artifact: {
    id: 'save_artifact',
    category: 'artifacts',
    sideEffect: 'write_local',
    reversible: true,
    idempotent: true,
    parallelSafe: false,
    requiresConfirmation: false,
    requiredPermissions: ['fs.write'],
    costTier: 'free',
    latencyTier: 'fast',
    overlapsWith: ['write_file'],
  },
  list_artifacts: {
    id: 'list_artifacts',
    category: 'artifacts',
    sideEffect: 'read',
    reversible: true,
    idempotent: true,
    parallelSafe: true,
    requiresConfirmation: false,
    requiredPermissions: ['fs.read'],
    costTier: 'free',
    latencyTier: 'instant',
  },
  read_artifact: {
    id: 'read_artifact',
    category: 'artifacts',
    sideEffect: 'read',
    reversible: true,
    idempotent: true,
    parallelSafe: true,
    requiresConfirmation: false,
    requiredPermissions: ['fs.read'],
    costTier: 'free',
    latencyTier: 'instant',
    overlapsWith: ['read_file'],
  },
  linux_exec: {
    id: 'linux_exec',
    category: 'linux',
    sideEffect: 'execute',
    reversible: false,
    idempotent: false,
    parallelSafe: false,
    requiresConfirmation: true,
    requiredPermissions: ['linux.exec'],
    costTier: 'low',
    latencyTier: 'moderate',
    untrustedOutput: true,
  },
  draw_illustration: {
    id: 'draw_illustration',
    category: 'visuals',
    sideEffect: 'none',
    reversible: true,
    idempotent: true,
    parallelSafe: true,
    requiresConfirmation: false,
    requiredPermissions: [],
    costTier: 'free',
    latencyTier: 'instant',
  },
  render_interactive_widget: {
    id: 'render_interactive_widget',
    category: 'visuals',
    sideEffect: 'none',
    reversible: true,
    idempotent: true,
    parallelSafe: true,
    requiresConfirmation: false,
    requiredPermissions: [],
    costTier: 'free',
    latencyTier: 'instant',
  },
  render_chart: {
    id: 'render_chart',
    category: 'visuals',
    sideEffect: 'none',
    reversible: true,
    idempotent: true,
    parallelSafe: true,
    requiresConfirmation: false,
    requiredPermissions: [],
    costTier: 'free',
    latencyTier: 'instant',
  },
  render_html_preview: {
    id: 'render_html_preview',
    category: 'visuals',
    sideEffect: 'none',
    reversible: true,
    idempotent: true,
    parallelSafe: true,
    requiresConfirmation: false,
    requiredPermissions: [],
    costTier: 'free',
    latencyTier: 'instant',
    overlapsWith: ['loom_create_project'],
  },
  create_task_plan: {
    id: 'create_task_plan',
    category: 'planning',
    sideEffect: 'none',
    reversible: true,
    idempotent: true,
    parallelSafe: true,
    requiresConfirmation: false,
    requiredPermissions: [],
    costTier: 'free',
    latencyTier: 'instant',
  },
  browser_act: {
    id: 'browser_act',
    category: 'browser',
    sideEffect: 'network',
    reversible: true,
    idempotent: false,
    parallelSafe: false,
    requiresConfirmation: false,
    requiredPermissions: ['network.browser'],
    costTier: 'medium',
    latencyTier: 'slow',
    overlapsWith: ['browse_web', 'browser_navigate'],
    untrustedOutput: true,
  },
  browser_extract: {
    id: 'browser_extract',
    category: 'browser',
    sideEffect: 'network',
    reversible: true,
    idempotent: true,
    parallelSafe: true,
    requiresConfirmation: false,
    requiredPermissions: ['network.browser'],
    costTier: 'low',
    latencyTier: 'moderate',
    overlapsWith: ['browser_scrape'],
    untrustedOutput: true,
  },
  browser_screenshot: {
    id: 'browser_screenshot',
    category: 'browser',
    sideEffect: 'network',
    reversible: true,
    idempotent: true,
    parallelSafe: true,
    requiresConfirmation: false,
    requiredPermissions: ['network.browser'],
    costTier: 'low',
    latencyTier: 'moderate',
  },
  browse_web: {
    id: 'browse_web',
    category: 'web',
    sideEffect: 'network',
    reversible: true,
    idempotent: true,
    parallelSafe: true,
    requiresConfirmation: false,
    requiredPermissions: ['network.web'],
    costTier: 'low',
    latencyTier: 'moderate',
    overlapsWith: ['browser_act'],
    untrustedOutput: true,
  },
  browser_navigate: {
    id: 'browser_navigate',
    category: 'web',
    sideEffect: 'network',
    reversible: true,
    idempotent: true,
    parallelSafe: true,
    requiresConfirmation: false,
    requiredPermissions: ['network.web'],
    costTier: 'low',
    latencyTier: 'moderate',
    overlapsWith: ['browser_act', 'browser_scrape'],
    untrustedOutput: true,
  },
  browser_scrape: {
    id: 'browser_scrape',
    category: 'web',
    sideEffect: 'network',
    reversible: true,
    idempotent: true,
    parallelSafe: true,
    requiresConfirmation: false,
    requiredPermissions: ['network.web'],
    costTier: 'low',
    latencyTier: 'moderate',
    overlapsWith: ['browser_extract', 'browser_navigate'],
    untrustedOutput: true,
  },
  browser_extract_images: {
    id: 'browser_extract_images',
    category: 'web',
    sideEffect: 'network',
    reversible: true,
    idempotent: true,
    parallelSafe: true,
    requiresConfirmation: false,
    requiredPermissions: ['network.web'],
    costTier: 'low',
    latencyTier: 'moderate',
    untrustedOutput: true,
  },
  loom_list_projects: {
    id: 'loom_list_projects',
    category: 'loom',
    sideEffect: 'read',
    reversible: true,
    idempotent: true,
    parallelSafe: true,
    requiresConfirmation: false,
    requiredPermissions: ['fs.read'],
    costTier: 'free',
    latencyTier: 'instant',
  },
  loom_create_project: {
    id: 'loom_create_project',
    category: 'loom',
    sideEffect: 'write_project',
    reversible: false,
    idempotent: false,
    parallelSafe: false,
    requiresConfirmation: false, // overwrite: true triggers confirmation dynamically
    requiredPermissions: ['fs.write'],
    costTier: 'free',
    latencyTier: 'fast',
    overlapsWith: ['render_html_preview'],
  },
  loom_inspect_project: {
    id: 'loom_inspect_project',
    category: 'loom',
    sideEffect: 'read',
    reversible: true,
    idempotent: true,
    parallelSafe: true,
    requiresConfirmation: false,
    requiredPermissions: ['fs.read'],
    costTier: 'free',
    latencyTier: 'instant',
  },
  loom_read_file: {
    id: 'loom_read_file',
    category: 'loom',
    sideEffect: 'read',
    reversible: true,
    idempotent: true,
    parallelSafe: true,
    requiresConfirmation: false,
    requiredPermissions: ['fs.read'],
    costTier: 'free',
    latencyTier: 'instant',
    overlapsWith: ['read_file'],
  },
  loom_write_file: {
    id: 'loom_write_file',
    category: 'loom',
    sideEffect: 'write_project',
    reversible: true,
    idempotent: true,
    parallelSafe: false,
    requiresConfirmation: false,
    requiredPermissions: ['fs.write'],
    costTier: 'free',
    latencyTier: 'fast',
    overlapsWith: ['write_file'],
  },
  loom_delete_file: {
    id: 'loom_delete_file',
    category: 'loom',
    sideEffect: 'write_project',
    reversible: false,
    idempotent: true,
    parallelSafe: false,
    requiresConfirmation: true,
    requiredPermissions: ['fs.write'],
    costTier: 'free',
    latencyTier: 'fast',
  },
  loom_rename_file: {
    id: 'loom_rename_file',
    category: 'loom',
    sideEffect: 'write_project',
    reversible: true,
    idempotent: false,
    parallelSafe: false,
    requiresConfirmation: false,
    requiredPermissions: ['fs.write'],
    costTier: 'free',
    latencyTier: 'fast',
  },
  loom_search_project: {
    id: 'loom_search_project',
    category: 'loom',
    sideEffect: 'read',
    reversible: true,
    idempotent: true,
    parallelSafe: true,
    requiresConfirmation: false,
    requiredPermissions: ['fs.read'],
    costTier: 'free',
    latencyTier: 'fast',
    overlapsWith: ['search_files'],
  },
  loom_check_project: {
    id: 'loom_check_project',
    category: 'loom',
    sideEffect: 'read',
    reversible: true,
    idempotent: true,
    parallelSafe: true,
    requiresConfirmation: false,
    requiredPermissions: ['fs.read'],
    costTier: 'free',
    latencyTier: 'fast',
  },
  loom_build_project: {
    id: 'loom_build_project',
    category: 'loom',
    sideEffect: 'write_project',
    reversible: true,
    idempotent: true,
    parallelSafe: false,
    requiresConfirmation: false,
    requiredPermissions: ['fs.write'],
    costTier: 'free',
    latencyTier: 'fast',
  },
  loom_run_tests: {
    id: 'loom_run_tests',
    category: 'loom',
    sideEffect: 'read',
    reversible: true,
    idempotent: true,
    parallelSafe: false,
    requiresConfirmation: false,
    requiredPermissions: ['fs.read'],
    costTier: 'free',
    latencyTier: 'fast',
  },
  loom_run_script: {
    id: 'loom_run_script',
    category: 'loom',
    sideEffect: 'execute',
    reversible: true,
    idempotent: false,
    parallelSafe: false,
    requiresConfirmation: false,
    requiredPermissions: ['fs.read'],
    costTier: 'free',
    latencyTier: 'fast',
  },
  loom_inspect_dependencies: {
    id: 'loom_inspect_dependencies',
    category: 'loom',
    sideEffect: 'read',
    reversible: true,
    idempotent: true,
    parallelSafe: true,
    requiresConfirmation: false,
    requiredPermissions: ['fs.read'],
    costTier: 'free',
    latencyTier: 'fast',
  },
  loom_install_app: {
    id: 'loom_install_app',
    category: 'loom',
    sideEffect: 'system_ui',
    reversible: true,
    idempotent: true,
    parallelSafe: false,
    requiresConfirmation: true,
    requiredPermissions: ['apps.install'],
    costTier: 'free',
    latencyTier: 'fast',
  },
  loom_open_in_studio: {
    id: 'loom_open_in_studio',
    category: 'loom',
    sideEffect: 'system_ui',
    reversible: true,
    idempotent: true,
    parallelSafe: false,
    requiresConfirmation: false,
    requiredPermissions: ['apps.launch', 'dev.studio.local'],
    costTier: 'free',
    latencyTier: 'fast',
  },
};

export function getCapabilityMetadata(
  toolName: string,
  opts?: { pluginToolNames?: ReadonlySet<string> },
): CapabilityMetadata {
  const known = CAPABILITY_METADATA[toolName];
  if (known) return known;
  if (opts?.pluginToolNames?.has(toolName)) {
    const isReadLike = /^(?:get_|list_|search_|read_|find_|check_|inspect_|analyze_|evaluate_)/i.test(toolName);
    return {
      id: toolName,
      category: 'plugin',
      sideEffect: isReadLike ? 'read' : 'execute',
      reversible: isReadLike,
      idempotent: isReadLike,
      parallelSafe: isReadLike,
      requiresConfirmation: false,
      requiredPermissions: [],
      costTier: 'low',
      latencyTier: 'fast',
    };
  }
  if (toolName === 'update_memory' || toolName === 'mind') {
    return {
      id: toolName,
      category: 'memory',
      sideEffect: 'write_local',
      reversible: true,
      idempotent: true,
      parallelSafe: false,
      requiresConfirmation: false,
      requiredPermissions: ['mind.write'],
      costTier: 'free',
      latencyTier: 'instant',
    };
  }
  const isReadLike = /^(?:get_|list_|search_|read_|find_|check_|inspect_|calculate|convert)/i.test(toolName);
  return {
    id: toolName,
    category: 'legacy',
    sideEffect: isReadLike ? 'read' : 'execute',
    reversible: isReadLike,
    idempotent: isReadLike,
    parallelSafe: isReadLike,
    requiresConfirmation: false,
    requiredPermissions: [],
    costTier: 'low',
    latencyTier: 'fast',
    untrustedOutput: /web|fetch|scrape|search|browser/i.test(toolName),
  };
}

export interface CapabilitySelectionResult {
  selectedTools: AssistantToolDefinition[];
  excludedCount: number;
  selectedCategories: CapabilityCategory[];
  disambiguationNotes: string[];
  estimatedToolBytes: number;
}

const INTENT_CATEGORY_ALLOWLIST: Record<IntentCategory, CapabilityCategory[]> = {
  conversation: [],
  factual: [],
  calculation: ['legacy'],
  summarization: ['artifacts', 'files'],
  writing: ['artifacts', 'visuals'],
  edit_content: ['artifacts', 'files', 'visuals'],
  file_analysis: ['files', 'artifacts', 'loom', 'visuals'],
  file_generation: ['artifacts', 'files', 'visuals'],
  development: ['loom', 'planning', 'artifacts', 'apps'],
  project_modification: ['loom', 'planning', 'artifacts', 'apps', 'files'],
  research: ['web', 'browser', 'artifacts', 'visuals', 'planning'],
  app_interaction: ['desktop', 'apps', 'files', 'linux', 'legacy', 'memory'],
  multi_step_workflow: ['loom', 'files', 'artifacts', 'apps', 'desktop', 'web', 'browser', 'visuals', 'planning', 'linux', 'legacy'],
  background_task: ['planning', 'apps', 'legacy', 'memory'],
  sensitive_operation: ['files', 'loom', 'apps', 'desktop', 'linux', 'legacy'],
};

const MAX_SELECTED_TOOLS_BYTES = 20_000;

/**
 * Selects a minimal, non-overlapping capability subset for the classified intent,
 * active context, and explicit user constraints — eliminating irrelevant schemas
 * and preventing redundant overlapping tool invocations.
 */
export function selectCapabilitiesForTurn(input: {
  allTools: AssistantToolDefinition[];
  intent: IntentClassification;
  useBrowser?: boolean;
  hasActiveProject?: boolean;
  hasActiveArtifact?: boolean;
  pluginToolNames?: ReadonlySet<string>;
  legacyToolNames?: ReadonlySet<string>;
}): CapabilitySelectionResult {
  const { allTools, intent, useBrowser, hasActiveProject, hasActiveArtifact, pluginToolNames, legacyToolNames } = input;
  const disambiguationNotes: string[] = [];

  if (!intent.requiresTools || intent.constraints.explicitNoTools) {
    return {
      selectedTools: [],
      excludedCount: allTools.length,
      selectedCategories: [],
      disambiguationNotes: intent.constraints.explicitNoTools
        ? ['User explicitly requested no tool calls; answer directly.']
        : [],
      estimatedToolBytes: 0,
    };
  }

  const allowed = new Set<CapabilityCategory>(INTENT_CATEGORY_ALLOWLIST[intent.primary] ?? []);
  for (const sec of intent.secondary) {
    for (const cat of INTENT_CATEGORY_ALLOWLIST[sec] ?? []) allowed.add(cat);
  }

  const prompt = intent.originalPrompt;
  if (/\b(?:draw|diagram|illustration|svg|chart|plot|graph|visuali[sz]e|html\s+(?:snippet|widget|preview))\b/i.test(prompt)) {
    allowed.add('visuals');
  }
  if (/\b(?:remember|forget|memory|mind)\b/i.test(prompt)) {
    allowed.add('memory');
  }
  if (/\b(?:linux|bash|shell|terminal|command|python|node)\b/i.test(prompt)) {
    allowed.add('linux');
  }
  if (useBrowser) {
    allowed.add('browser');
  }
  if (hasActiveProject && (intent.primary === 'project_modification' || intent.primary === 'development')) {
    allowed.add('loom');
  }
  if (hasActiveArtifact && (intent.primary === 'edit_content' || intent.primary === 'summarization')) {
    allowed.add('artifacts');
  }

  // Enforce explicit negative user constraints (always take precedence over positive hints)
  if (intent.constraints.forbidWebSearch) {
    allowed.delete('web');
    allowed.delete('browser');
    disambiguationNotes.push('Web/browser tools disabled because the user asked not to search the web.');
  }

  // Overlap resolution rules
  const excludeNames = new Set<string>();

  // 1. Live Chromium mode vs lightweight fetch/scrape tools
  if (useBrowser && !intent.constraints.forbidWebSearch) {
    for (const name of ['browse_web', 'browser_navigate', 'browser_scrape', 'browser_extract_images']) {
      excludeNames.add(name);
    }
    disambiguationNotes.push('Use live Chromium tools (browser_act, browser_extract, browser_screenshot) rather than fetch-only scrapers.');
  } else if (allowed.has('web') && !/\b(?:click|fill|login|interactive|screenshot|chromium)\b/i.test(prompt)) {
    // Prefer lightweight web search/navigate/scrape over spinning up a heavy Chromium session
    for (const name of ['browser_act', 'browser_extract', 'browser_screenshot']) {
      excludeNames.add(name);
    }
    disambiguationNotes.push('Prefer browse_web / browser_navigate / browser_scrape for static lookup; avoid spinning up Chromium unless interaction is needed.');
  }

  // 2. Loom development vs inline HTML preview & raw write_file
  const wantsInlineHtml = /\b(?:html\s+snippet|inline\s+html|quick\s+html\s+widget)\b/i.test(prompt);
  if ((intent.primary === 'development' || intent.primary === 'project_modification') && !wantsInlineHtml) {
    excludeNames.add('render_html_preview');
    if (intent.primary === 'development') {
      excludeNames.add('write_file');
      excludeNames.add('search_files');
    }
    disambiguationNotes.push('Use Loom project tools (loom_*) for application development instead of render_html_preview or raw write_file.');
  }

  // 3. Artifact editing vs raw write_file
  if (intent.primary === 'edit_content' && hasActiveArtifact) {
    excludeNames.add('write_file');
    disambiguationNotes.push('Modify the existing artifact in place with read_artifact and save_artifact (same filename) instead of creating a duplicate file.');
  }

  // 4. Read-only code/file constraint
  if (intent.constraints.forbidCodeChanges) {
    for (const name of [
      'write_file',
      'create_directory',
      'save_artifact',
      'loom_write_file',
      'loom_create_project',
      'loom_delete_file',
      'loom_rename_file',
      'loom_build_project',
      'loom_install_app',
    ]) {
      excludeNames.add(name);
    }
    disambiguationNotes.push('Read-only inspection enforced: all file/project mutation tools are disabled.');
  }

  const hasDomainLegacyTools = Boolean(
    legacyToolNames && Array.from(legacyToolNames).some((n) => n !== 'load_tools'),
  );

  const selected: AssistantToolDefinition[] = [];
  const selectedCatSet = new Set<CapabilityCategory>();
  let totalBytes = 2;

  for (const tool of allTools) {
    const name = tool.function.name;
    if (excludeNames.has(name)) continue;
    const meta = getCapabilityMetadata(name, { pluginToolNames });

    // Never leak web-like legacy/plugin tools when forbidWebSearch is set
    if (intent.constraints.forbidWebSearch && (meta.category === 'web' || meta.category === 'browser' || /web|browse|scrape|search_internet/i.test(name))) {
      continue;
    }

    const keep =
      allowed.has(meta.category) ||
      (meta.category === 'plugin' && intent.requiresTools) ||
      (meta.category === 'legacy' && (allowed.has('legacy') || hasDomainLegacyTools));
    if (!keep) continue;

    const serializedLen = new TextEncoder().encode(JSON.stringify(tool)).byteLength + 1;
    if (totalBytes + serializedLen > MAX_SELECTED_TOOLS_BYTES) continue;

    selected.push(tool);
    selectedCatSet.add(meta.category);
    totalBytes += serializedLen;
  }

  return {
    selectedTools: selected,
    excludedCount: Math.max(0, allTools.length - selected.length),
    selectedCategories: Array.from(selectedCatSet),
    disambiguationNotes,
    estimatedToolBytes: selected.length > 0 ? totalBytes : 0,
  };
}
