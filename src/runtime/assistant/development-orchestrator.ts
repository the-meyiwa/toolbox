import type { LoomProjectTarget } from './loom-dev-env';

export type DevelopmentBackend = 'loom' | 'legacy-web' | 'legacy-inline';

export interface ActiveProjectContext {
  slug: string;
  projectPath: string;
  backend: DevelopmentBackend;
  target?: LoomProjectTarget;
  appId?: string;
  name?: string;
  files: string[];
  changedFiles: string[];
  lastCheckOk?: boolean;
  lastErrorCount?: number;
  lastBuildOk?: boolean;
  lastTestSummary?: string;
  updatedAt: number;
}

export interface BackendSelectionDecision {
  backend: DevelopmentBackend;
  recommendedTarget?: LoomProjectTarget;
  reason: string;
  preserveExistingFormat: boolean;
}

/**
 * Selects the appropriate development backend for an Assistant request or existing project.
 *
 * Rules:
 * 1. Existing Classic Web projects (`manifest.json` without `.loom`) stay on `legacy-web`
 *    and are never silently rewritten.
 * 2. Existing Loom projects (`project.loom` or `.loom` files) always use `loom`.
 * 3. New Toolbox applications and portable programs default to `loom`, selecting
 *    `toolbox` for interactive UI/Toolbox apps vs `script`/`library` for portable programs.
 * 4. Explicit quick single-snippet HTML/CSS/JS visual widget requests may use `legacy-inline`
 *    (`render_html_preview`).
 */
export function selectDevelopmentBackend(input: {
  prompt?: string;
  existingBackend?: 'loom' | 'legacy-web' | 'unknown';
  explicitLegacyHtml?: boolean;
}): BackendSelectionDecision {
  if (input.existingBackend === 'legacy-web') {
    return {
      backend: 'legacy-web',
      reason: 'Existing project uses Classic Web manifest.json format; preserving legacy compatibility.',
      preserveExistingFormat: true,
    };
  }
  if (input.existingBackend === 'loom') {
    return {
      backend: 'loom',
      reason: 'Existing project is a native Loom project.',
      preserveExistingFormat: true,
    };
  }

  const lower = (input.prompt || '').toLowerCase();

  if (
    input.explicitLegacyHtml ||
    (/\b(html snippet|quick html widget|html\/css\/js demo|inline html preview)\b/i.test(lower) &&
      !/\b(loom|toolbox app|installable|tbapp|developer studio)\b/i.test(lower))
  ) {
    return {
      backend: 'legacy-inline',
      reason: 'User explicitly requested a quick inline HTML/CSS/JS widget.',
      preserveExistingFormat: false,
    };
  }

  // Classify Loom target for new development requests
  const wantsLibrary = /\b(library|reusable package|sdk module|shared module)\b/i.test(lower);
  const wantsPortableScript =
    /\b(cli|command[- ]line|terminal script|portable script|algorithm|parser|converter script|batch script)\b/i.test(
      lower,
    ) && !/\b(ui|window|dashboard|interface|button|form|toolbox app|desktop app)\b/i.test(lower);

  const recommendedTarget: LoomProjectTarget = wantsLibrary
    ? 'library'
    : wantsPortableScript
      ? 'script'
      : 'toolbox';

  return {
    backend: 'loom',
    recommendedTarget,
    reason: `Loom is the preferred development environment for new Toolbox software (target: ${recommendedTarget}).`,
    preserveExistingFormat: false,
  };
}

/**
 * Tracks active development project state per Assistant conversation thread so follow-up
 * instructions ("add dark mode", "fix the test", "open it in Studio") stay anchored
 * to the right workspace without asking the user to repeat details.
 */
export class ActiveProjectRegistry {
  private readonly byThread = new Map<string, ActiveProjectContext>();

  get(threadId: string): ActiveProjectContext | null {
    return this.byThread.get(threadId) ?? null;
  }

  set(threadId: string, ctx: ActiveProjectContext): void {
    this.byThread.set(threadId, ctx);
  }

  patch(
    threadId: string,
    projectPath: string,
    slug: string,
    update: Partial<ActiveProjectContext>,
  ): ActiveProjectContext {
    const prev = this.byThread.get(threadId);
    const sameProject = prev && prev.projectPath === projectPath;
    const mergedChanged = update.changedFiles
      ? Array.from(new Set([...(sameProject ? prev.changedFiles : []), ...update.changedFiles])).slice(-30)
      : sameProject
        ? prev.changedFiles
        : [];
    const next: ActiveProjectContext = {
      slug,
      projectPath,
      backend: update.backend ?? (sameProject ? prev.backend : 'loom'),
      target: update.target ?? (sameProject ? prev.target : undefined),
      appId: update.appId ?? (sameProject ? prev.appId : undefined),
      name: update.name ?? (sameProject ? prev.name : undefined),
      files: update.files ?? (sameProject ? prev.files : []),
      changedFiles: mergedChanged,
      lastCheckOk: update.lastCheckOk ?? (sameProject ? prev.lastCheckOk : undefined),
      lastErrorCount: update.lastErrorCount ?? (sameProject ? prev.lastErrorCount : undefined),
      lastBuildOk: update.lastBuildOk ?? (sameProject ? prev.lastBuildOk : undefined),
      lastTestSummary: update.lastTestSummary ?? (sameProject ? prev.lastTestSummary : undefined),
      updatedAt: Date.now(),
    };
    this.byThread.set(threadId, next);
    return next;
  }

  clear(threadId: string): void {
    this.byThread.delete(threadId);
  }
}

export const activeProjectRegistry = new ActiveProjectRegistry();
