import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { registerSystemApps } from '@apps/register-system-apps';
import { createKernel, type ToolboxKernel } from '@kernel/kernel';
import { AppRuntime } from '@runtime/lifecycle';
import { executeAssistantTool } from '@runtime/assistant/assistant-tools';
import {
  findThreadSearchSnippet,
  generateSmartThreadTitle,
  sortAndFilterThreads,
  type AssistantThread,
} from '@runtime/assistant/conversation-store';
import { activeProjectRegistry } from '@runtime/assistant/development-orchestrator';
import {
  classifyToolFailure,
  evaluateSoftwareCompletion,
  getExecutionBudgetForIntent,
  taskContinuityRegistry,
  TurnExecutionSupervisor,
} from '@runtime/assistant/execution-engine';
import { classifyIntent } from '@runtime/assistant/intent-engine';
import {
  computeBinarySearchSteps,
  computeCollatzSequence,
  selectPresentationPolicy,
  validateInteractiveWidgetSpec,
} from '@runtime/assistant/presentation-engine';
import InteractiveWidgetCard from '@apps/assistant/InteractiveWidgets';
import { renderMarkdown } from '../../legacy-toolbox/js/lib/assistant/markdown.js';
// @ts-expect-error legacy JS module without .d.ts
import { latexToAriaLabel } from '../../legacy-toolbox/js/lib/math-renderer.js';

describe('Toolbox Desktop & Assistant Experience Overhaul — Scenarios A–G', () => {
  let kernel: ToolboxKernel;
  let runtime: AppRuntime;

  beforeEach(async () => {
    localStorage.clear();
    activeProjectRegistry.clearAll();
    registerSystemApps();
    kernel = createKernel({ inMemoryVfs: true, viewport: { width: 1280, height: 800 } });
    await kernel.boot();
    runtime = new AppRuntime(kernel);
    await runtime.boot();
  });

  afterEach(() => {
    cleanup();
    kernel.dispose();
  });

  it('Scenario A: Mathematical learning — Collatz LaTeX renders without duplication and interactive explorer calculates sequences accurately', () => {
    // 1. Verify LaTeX piecewise definition renders cleanly without raw commands or HTML in aria-label
    const collatzMd = [
      'The Collatz map is defined for positive integers $n \\in \\mathbb{N}$ by:',
      '',
      '$$T(n) = \\begin{cases} \\frac{n}{2} & \\text{if } n \\equiv 0 \\pmod{2} \\\\ 3n + 1 & \\text{if } n \\equiv 1 \\pmod{2} \\end{cases}$$',
    ].join('\n');

    const { html, hasMath } = renderMarkdown(collatzMd, { streaming: false });
    expect(hasMath).toBe(true);
    expect(html).not.toContain('\\begin{cases}');
    expect(html).not.toContain('\\frac');
    expect(html).not.toContain('\\pmod');
    // Verify aria-label never contains raw HTML tags (regression guard for old recursive bug)
    const aria = latexToAriaLabel('T(n) = \\frac{n}{2}');
    expect(aria).not.toContain('<div');
    expect(aria).toContain('(n) / (2)');

    // 2. Verify pure Collatz sequence engine math
    const seq27 = computeCollatzSequence(27);
    expect(seq27.reachedOne).toBe(true);
    expect(seq27.steps.length - 1).toBe(111);
    expect(seq27.peakValue).toBe(9232);

    const seq7 = computeCollatzSequence(7);
    expect(seq7.reachedOne).toBe(true);
    expect(seq7.steps.length - 1).toBe(16);
    expect(seq7.peakValue).toBe(52);

    // 3. Render the interactive Collatz Conjecture Explorer and mutate starting number live
    const policy = selectPresentationPolicy({
      prompt: 'Show me how the Collatz conjecture works.',
      prefs: { presentationMode: 'adaptive' },
    });
    expect(policy.recommendedFormat).toBe('interactive');
    expect(policy.suggestedWidget?.widgetType).toBe('sequence-explorer');

    render(<InteractiveWidgetCard spec={policy.suggestedWidget!} />);
    expect(screen.getByText('Collatz Conjecture Explorer')).toBeTruthy();
    expect(screen.getByText('111 steps')).toBeTruthy();
    expect(screen.getByText('Peak 9,232')).toBeTruthy();

    // Change starting number to 7 and verify recalculated steps + peak
    const input = screen.getByLabelText('Starting number') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '7' } });
    expect(screen.getByText('16 steps')).toBeTruthy();
    expect(screen.getByText('Peak 52')).toBeTruthy();

    // Challenge mode interactive check
    fireEvent.click(screen.getByRole('button', { name: 'Try challenge' }));
    expect(screen.getByText(/Find a starting number <= 50/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '27' }));
    expect(screen.getByText(/Solved! Starting at 27 takes 111 steps/i)).toBeTruthy();
  });

  it('Scenario B: Software creation — Coin Flip Loom app gets 24-round budget, builds, passes tests, and evaluates completion truthfully', async () => {
    const devIntent = classifyIntent({ prompt: 'Make a simple coin flip application.' });
    expect(devIntent.primary).toBe('development');
    const budget = getExecutionBudgetForIntent(devIntent);
    expect(budget.maxRounds).toBeGreaterThanOrEqual(24);

    const astInst = await runtime.launchApp('com.toolbox.assistant');
    const sdk = astInst.bridge.createDirectSdk();
    const threadId = 'thr-coin-flip';

    // 1. Create Loom project
    const created = await executeAssistantTool(
      sdk,
      'loom_create_project',
      JSON.stringify({
        name: 'Coin Flip',
        slug: 'coin-flip',
        target: 'toolbox',
        template: 'counter',
        description: 'A simple coin flip Toolbox application.',
      }),
      { threadId },
    );
    expect(created.ok).toBe(true);

    // Before tests & build: completion check MUST report partial (never falsely complete!)
    const partialCheck = evaluateSoftwareCompletion(activeProjectRegistry.get(threadId));
    expect(partialCheck.complete).toBe(false);
    expect(partialCheck.status).toBe('partial');

    // 2. Check compilation, run tests, and build .tbapp preview
    const checked = await executeAssistantTool(
      sdk,
      'loom_check_project',
      JSON.stringify({ slug: 'coin-flip' }),
      { threadId },
    );
    expect(checked.ok).toBe(true);

    const tested = await executeAssistantTool(
      sdk,
      'loom_run_tests',
      JSON.stringify({ slug: 'coin-flip' }),
      { threadId },
    );
    expect(tested.ok).toBe(true);

    const built = await executeAssistantTool(
      sdk,
      'loom_build_project',
      JSON.stringify({ slug: 'coin-flip' }),
      { threadId },
    );
    expect(built.ok).toBe(true);
    expect(built.card?.kind).toBe('loom-app-preview');

    // Now all criteria are objectively verified -> completed!
    const completeCheck = evaluateSoftwareCompletion(activeProjectRegistry.get(threadId));
    expect(completeCheck.complete).toBe(true);
    expect(completeCheck.status).toBe('completed');
    expect(completeCheck.missing).toHaveLength(0);
  });

  it('Scenario C: Long-running task continuity preserves completed steps, remaining work, and project state cleanly', () => {
    const threadId = 'thr-long-task';
    const intent = classifyIntent({
      prompt: 'Create a small application, test it, fix any problems and prepare it for use.',
    });
    const started = taskContinuityRegistry.startOrUpdateTask(threadId, intent, {
      projectSlug: 'budget-tracker',
    });
    expect(started?.status).toBe('in_progress');

    taskContinuityRegistry.recordStepCompletion(threadId, 'Creating Loom project', 'loom_create_project::{}');
    taskContinuityRegistry.recordStepCompletion(threadId, 'Checking compilation', 'loom_check_project::{}');
    taskContinuityRegistry.finalizeTask(threadId, 'partial', { projectSlug: 'budget-tracker' });

    const persisted = taskContinuityRegistry.getActiveTask(threadId);
    expect(persisted?.status).toBe('interrupted');
    expect(persisted?.completedSteps).toContain('Creating Loom project');
    expect(persisted?.projectSlug).toBe('budget-tracker');
    expect(taskContinuityRegistry.get(threadId).completedMutationKeys).toContain('loom_create_project::{}');
  });

  it('Scenario D: Conversation management — smart titles, folders, search snippets, pin, archive, and sorting', () => {
    expect(generateSmartThreadTitle('Please explain how the Collatz conjecture works')).toBe(
      'How the Collatz conjecture works',
    );

    const threads: AssistantThread[] = [
      {
        id: 't1',
        title: 'Collatz Conjecture',
        folder: 'Math',
        pinned: true,
        createdAt: 1000,
        updatedAt: 2000,
        uiMessages: [{ id: 'm1', role: 'user', text: 'Explore the 3n + 1 hailstone sequence for n = 27' }],
        apiMessages: [],
      },
      {
        id: 't2',
        title: 'Coin Flip App',
        folder: 'Engineering',
        activeProjectSlug: 'coin-flip',
        createdAt: 1500,
        updatedAt: 3000,
        uiMessages: [{ id: 'm2', role: 'assistant', text: 'Built coin-flip.tbapp with passing tests.' }],
        apiMessages: [],
      },
      {
        id: 't3',
        title: 'Archived Notes',
        archived: true,
        createdAt: 500,
        updatedAt: 500,
        uiMessages: [{ id: 'm3', role: 'user', text: 'Old meeting notes' }],
        apiMessages: [],
      },
    ];

    // Pinned thread appears first in Active list
    const active = sortAndFilterThreads(threads, { query: '', showArchived: false, sortBy: 'recent' });
    expect(active.map((t) => t.id)).toEqual(['t1', 't2']);

    // Folder filtering works cleanly
    const eng = sortAndFilterThreads(threads, {
      query: '',
      showArchived: false,
      sortBy: 'recent',
      folder: 'Engineering',
    });
    expect(eng.map((t) => t.id)).toEqual(['t2']);

    // Content search finds match and generates snippet
    const searched = sortAndFilterThreads(threads, {
      query: 'hailstone',
      showArchived: false,
      sortBy: 'recent',
    });
    expect(searched.map((t) => t.id)).toEqual(['t1']);
    const snippet = findThreadSearchSnippet(threads[0]!, 'hailstone');
    expect(snippet).toContain('hailstone');

    // Archived view shows only archived threads
    const archived = sortAndFilterThreads(threads, { query: '', showArchived: true, sortBy: 'recent' });
    expect(archived.map((t) => t.id)).toEqual(['t3']);
  });

  it('Scenario E: Presentation preferences remain independent of personality and respect text-first vs adaptive vs interactive-first', () => {
    // 1. Settings independence check
    kernel.settings.setAssistantPersona('debugger');
    kernel.settings.setAssistantPresentationMode('text-first');
    kernel.settings.setAssistantResponseDetail('concise');
    kernel.settings.setAssistantLearningStyle('guided');
    kernel.settings.setAssistantAutonomyLevel('ask-first');

    const s = kernel.settings.store.getState();
    expect(s.assistantPersona).toBe('debugger');
    expect(s.assistantPresentationMode).toBe('text-first');
    expect(s.assistantResponseDetail).toBe('concise');
    expect(s.assistantLearningStyle).toBe('guided');
    expect(s.assistantAutonomyLevel).toBe('ask-first');

    // Changing presentation never alters personality
    kernel.settings.setAssistantPresentationMode('interactive-first');
    expect(kernel.settings.store.getState().assistantPersona).toBe('debugger');

    // 2. Same prompt under different presentation modes
    const textFirst = selectPresentationPolicy({
      prompt: 'Show me how the Collatz conjecture works.',
      prefs: { presentationMode: 'text-first' },
    });
    expect(textFirst.allowInteractive).toBe(false);
    expect(textFirst.suggestedWidget).toBeUndefined();
    expect(textFirst.promptGuidance).toContain('Text-First');

    const adaptive = selectPresentationPolicy({
      prompt: 'Show me how the Collatz conjecture works.',
      prefs: { presentationMode: 'adaptive' },
    });
    expect(adaptive.allowInteractive).toBe(true);
    expect(adaptive.suggestedWidget?.widgetType).toBe('sequence-explorer');

    // 3. Simple direct questions never get unnecessary widgets in Adaptive mode
    const direct = selectPresentationPolicy({
      prompt: 'What time is it?',
      prefs: { presentationMode: 'adaptive' },
    });
    expect(direct.recommendedFormat).toBe('direct');
    expect(direct.suggestedWidget).toBeUndefined();

    // 4. Visual-first DNS produces interactive diagram
    const dnsVisual = selectPresentationPolicy({
      prompt: 'What is DNS?',
      prefs: { presentationMode: 'visual-first' },
    });
    expect(dnsVisual.suggestedWidget?.widgetType).toBe('interactive-diagram');
  });

  it('Scenario F: Multiple independent Assistant windows, half/quadrant tiling, and workspace movement', async () => {
    const ws1 = kernel.workspaces.getActiveWorkspace().id;
    const ws2 = kernel.workspaces.createWorkspace('Research');
    kernel.workspaces.switchWorkspace(ws1);

    // Launch two independent Assistant windows (no longer forced singleton)
    const ast1 = await runtime.launchApp('com.toolbox.assistant', { newWindow: true });
    const ast2 = await runtime.launchApp('com.toolbox.assistant', { newWindow: true });
    expect(ast1.instanceId).not.toBe(ast2.instanceId);
    expect(ast1.windowId).not.toBe(ast2.windowId);

    // Focus switching & half-snapping on existing global WindowManager
    kernel.windows.focusWindow(ast1.windowId);
    expect(kernel.windows.store.getState().focusedWindowId).toBe(ast1.windowId);
    kernel.windows.snapWindowToRegion(ast1.windowId, 'left');
    kernel.windows.snapWindowToRegion(ast2.windowId, 'right');

    const b1 = kernel.windows.store.getState().windows[ast1.windowId]!.bounds;
    const b2 = kernel.windows.store.getState().windows[ast2.windowId]!.bounds;
    expect(b2.x).toBeGreaterThan(b1.x);

    // Quadrant tiling across 3+ windows
    const term = await runtime.launchApp('com.toolbox.terminal');
    const calc = await runtime.launchApp('com.toolbox.calculator');
    kernel.windows.tileWorkspaceQuadrants(ws1);
    const termBounds = kernel.windows.store.getState().windows[term.windowId]!.bounds;
    const calcBounds = kernel.windows.store.getState().windows[calc.windowId]!.bounds;
    expect(calcBounds.x).toBeGreaterThan(termBounds.x);
    expect(termBounds.y).toBeGreaterThan(b1.y);

    // Move second Assistant window to Research workspace & close first cleanly
    kernel.windows.moveWindowToWorkspace(ast2.windowId, ws2.id);
    expect(kernel.windows.store.getState().windows[ast2.windowId]?.workspaceId).toBe(ws2.id);

    await runtime.closeInstance(ast1.instanceId);
    expect(runtime.instancesStore.getState()[ast1.instanceId]).toBeUndefined();
    expect(runtime.instancesStore.getState()[ast2.instanceId]).toBeTruthy();
  });

  it('Scenario G: Failure handling & interactive primitives (Binary Search, VAT Calculator, Diagram, Quiz, invalid widget validation, invalid math)', async () => {
    // 1. Invalid widget spec rejected safely via validation and tool execution
    expect(validateInteractiveWidgetSpec({ widgetType: 'unknown', title: 'Bad' }).ok).toBe(false);
    expect(validateInteractiveWidgetSpec({ widgetType: 'quiz', title: 'Empty', questions: [] }).ok).toBe(false);

    const astInst = await runtime.launchApp('com.toolbox.assistant');
    const sdk = astInst.bridge.createDirectSdk();
    const badTool = await executeAssistantTool(
      sdk,
      'render_interactive_widget',
      JSON.stringify({ widgetType: 'unknown-type', title: 'Broken' }),
    );
    expect(badTool.ok).toBe(false);

    // 2. Malformed LaTeX never crashes renderMarkdown
    const badMath = renderMarkdown('Broken math: $$\\frac{1}{$$ and $x^$', { streaming: false });
    expect(typeof badMath.html).toBe('string');

    // 3. Supervisor truthful failure status
    const sup = new TurnExecutionSupervisor();
    const failedOutcome = { ok: false, error: 'Provider 503 unavailable', summary: 'Unavailable' };
    sup.recordOutcome('browse_web', '{}', failedOutcome, classifyToolFailure('browse_web', failedOutcome));
    expect(sup.computeCompletionStatus()).toBe('blocked_infrastructure');

    // 4. Binary Search & VAT Calculator interactive verification
    const bsSteps = computeBinarySearchSteps([4, 11, 18, 25, 31, 42, 56], 42);
    expect(bsSteps[bsSteps.length - 1]?.outcome).toBe('found');

    const vatPolicy = selectPresentationPolicy({
      prompt: 'Calculate VAT on 200',
      prefs: { presentationMode: 'adaptive' },
    });
    expect(vatPolicy.suggestedWidget?.widgetType).toBe('calculator');
    render(<InteractiveWidgetCard spec={vatPolicy.suggestedWidget!} />);
    expect(screen.getByText('Interactive VAT Calculator')).toBeTruthy();
    expect(screen.getByText(/240\.00/)).toBeTruthy();
  });
});
