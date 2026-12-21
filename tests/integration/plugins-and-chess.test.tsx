import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createKernel, type ToolboxKernel } from '@kernel/kernel';
import { createRuntime, type AppRuntime } from '@runtime/index';
import {
  buildSystemPrompt,
  executeAssistantTool,
  getAssistantToolDefinitions,
} from '@runtime/assistant/assistant-tools';
import { chessMatchManager } from '@runtime/plugins/builtin/chess-engine/chess-session';
import { ChessBoardCard } from '@runtime/plugins/builtin/chess-engine/ChessBoardCard';
import type { ToolboxPlugin } from '@runtime/plugins/types';
import { SDK_TEMPLATES } from '@sdk/templates';
import type { ToolboxSDK } from '@sdk/types';

describe('Developer Plugins Architecture, Hardcoded Game Removal & Stockfish Chess', () => {
  let kernel: ToolboxKernel;
  let runtime: AppRuntime;
  let assistantSdk: ToolboxSDK;

  beforeEach(async () => {
    localStorage.clear();
    kernel = createKernel({ inMemoryVfs: true, viewport: { width: 1280, height: 800 } });
    await kernel.boot();
    runtime = createRuntime(kernel);
    await runtime.boot();
    const inst = await runtime.launchApp('com.toolbox.assistant');
    assistantSdk = inst.bridge.createDirectSdk();
  });

  afterEach(() => {
    cleanup();
  });

  it('removes Sudoku and standalone Chess from Tools Store, App Registry, and Developer Studio templates', () => {
    const listings = runtime.marketplace.list({});
    expect(listings.some((l) => l.appId.includes('sudoku') || l.manifest.name.toLowerCase() === 'sudoku')).toBe(false);
    expect(listings.some((l) => l.appId.includes('chess') || l.manifest.name.toLowerCase() === 'chess')).toBe(false);

    const installed = runtime.registry.list({ includeDisabled: true });
    expect(installed.some((r) => r.manifest.id.includes('sudoku') || r.manifest.id.includes('chess'))).toBe(false);

    expect(SDK_TEMPLATES.some((t) => /sudoku|chess/i.test(t.name + t.id))).toBe(false);
  });

  it('exposes the 4 default Developer Plugins separately and supports dynamic plugin discovery without modifying Assistant core', async () => {
    const catalog = runtime.plugins.listCatalog();
    const names = catalog.map((c) => c.manifest.name);
    expect(names).toEqual(
      expect.arrayContaining(['Chess Engine', 'Music Engine', 'Graphics Engine', 'Sketch Engine']),
    );

    // Chess Engine is active by default; others are available to install
    expect(runtime.plugins.isActive('plugin.toolbox.chess-engine')).toBe(true);
    expect(runtime.plugins.isActive('plugin.toolbox.music-engine')).toBe(false);

    // Register a brand-new third-party plugin dynamically at runtime
    const customPlugin: ToolboxPlugin = {
      manifest: {
        id: 'plugin.thirdparty.unit-echo',
        name: 'Echo Engine',
        shortName: 'Echo',
        version: '0.1.0',
        description: 'Dynamically registered test engine.',
        category: 'utility',
        author: { id: 'thirdparty', name: 'Third Party' },
        icon: { kind: 'builtin', name: 'terminal' },
        capabilities: [
          { id: 'echo.run', name: 'Echo', description: 'Echoes input text.', status: 'active' },
        ],
        permissions: ['assistant:tools'],
        dependencies: [],
        assistantSummary: 'Use echo_ping for echo diagnostics.',
        defaultInstalled: false,
      },
      assistantTools: [
        {
          definition: {
            type: 'function',
            function: {
              name: 'echo_ping',
              description: 'Echoes a message back.',
              parameters: {
                type: 'object',
                properties: { text: { type: 'string' } },
                required: ['text'],
              },
            },
          },
          async execute(args) {
            return {
              ok: true,
              data: { echoed: String(args.text || '') },
              summary: `Echoed ${String(args.text || '')}`,
            };
          },
        },
      ],
    };

    runtime.plugins.register(customPlugin);
    // Not installed yet -> not exposed to Assistant
    expect(getAssistantToolDefinitions(assistantSdk).some((t) => t.function.name === 'echo_ping')).toBe(false);

    // Install -> automatically discovered by Assistant tools, system prompt, and executor
    await runtime.plugins.install('plugin.thirdparty.unit-echo');
    expect(getAssistantToolDefinitions(assistantSdk).some((t) => t.function.name === 'echo_ping')).toBe(true);
    expect(buildSystemPrompt(assistantSdk)).toContain('Echo Engine');

    const outcome = await executeAssistantTool(
      assistantSdk,
      'echo_ping',
      JSON.stringify({ text: 'modular' }),
    );
    expect(outcome.ok).toBe(true);
    expect(outcome.data).toEqual({ echoed: 'modular' });
  });

  it('supports full FIDE rules (castling, en passant, promotion, checkmate, stalemate) and Stockfish/engine replies inside Assistant', async () => {
    // 1. Start a match via Assistant tool dispatch
    const startOutcome = await executeAssistantTool(
      assistantSdk,
      'chess_start_match',
      JSON.stringify({ side: 'white', difficulty: 'medium' }),
    );
    expect(startOutcome.ok).toBe(true);
    expect(startOutcome.card?.kind).toBe('plugin-card');

    const card = startOutcome.card as Extract<NonNullable<typeof startOutcome.card>, { kind: 'plugin-card' }>;
    expect(card.pluginId).toBe('plugin.toolbox.chess-engine');
    expect(card.cardType).toBe('chess-board');

    // 2. Render interactive chessboard component, make move e2 -> e4, and receive engine reply
    render(
      <ChessBoardCard
        pluginId={card.pluginId}
        cardType={card.cardType}
        title={card.title}
        payload={card.payload}
        sdk={assistantSdk}
      />,
    );

    const e2Btn = document.querySelector('[data-square="e2"]') as HTMLButtonElement;
    const e4Btn = document.querySelector('[data-square="e4"]') as HTMLButtonElement;
    expect(e2Btn).toBeTruthy();
    expect(e4Btn).toBeTruthy();

    fireEvent.click(e2Btn);
    expect(e4Btn.className).toContain('is-move-target');
    fireEvent.click(e4Btn);

    await waitFor(() => {
      const active = chessMatchManager.getActiveMatch();
      expect(active?.moves.length).toBeGreaterThanOrEqual(2);
    });

    // Assistant prompt context stays automatically synced with the live board state
    const promptAfterMove = buildSystemPrompt(assistantSdk);
    expect(promptAfterMove).toContain('1. e4');

    // 3. Verify special rules: castling
    const castleMatch = await chessMatchManager.createMatch({
      playerSide: 'w',
      difficulty: 'easy',
      startFen: 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1',
    });
    const castled = await chessMatchManager.playPlayerMove(castleMatch.matchId, 'O-O', false);
    expect(castled.playedMove.san).toBe('O-O');
    expect(castled.match.fen).toContain('R4RK1');

    // 4. Verify en passant
    const epMatch = await chessMatchManager.createMatch({
      playerSide: 'w',
      difficulty: 'easy',
      startFen: '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1',
    });
    const epRes = await chessMatchManager.playPlayerMove(epMatch.matchId, 'exd6', false);
    expect(epRes.playedMove.san).toBe('exd6');

    // 5. Verify pawn promotion
    const promoMatch = await chessMatchManager.createMatch({
      playerSide: 'w',
      difficulty: 'easy',
      startFen: '4k3/P7/8/8/8/8/8/4K3 w - - 0 1',
    });
    const promoRes = await chessMatchManager.playBoardMove(promoMatch.matchId, 'a7', 'a8', 'q');
    expect(promoRes.playedMove.san).toMatch(/^a8=Q/);

    // 6. Verify checkmate detection (Scholar's mate position)
    const mateMatch = await chessMatchManager.createMatch({
      playerSide: 'w',
      difficulty: 'easy',
      startFen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4',
    });
    const mateRes = await chessMatchManager.playPlayerMove(mateMatch.matchId, 'Qxf7#', false);
    expect(mateRes.match.over).toBe(true);
    expect(mateRes.match.endReason).toBe('checkmate');
    expect(mateRes.match.result).toBe('1-0');

    // 7. Verify stalemate detection (White Kf6 + Qg5 -> Qg6 leaves Black Kh8 with zero legal moves and no check)
    const staleMatch = await chessMatchManager.createMatch({
      playerSide: 'w',
      difficulty: 'easy',
      startFen: '7k/8/5K2/6Q1/8/8/8/8 w - - 0 1',
    });
    const staleRes = await chessMatchManager.playPlayerMove(staleMatch.matchId, 'Qg6', false);
    expect(staleRes.match.over).toBe(true);
    expect(staleRes.match.endReason).toBe('stalemate');
    expect(staleRes.match.result).toBe('1/2-1/2');

    // 8. End match cleanly
    const activeForEnd = await chessMatchManager.createMatch({ playerSide: 'w', difficulty: 'medium' });
    const ended = chessMatchManager.endMatch(activeForEnd.matchId, 'Match ended by player');
    expect(ended?.over).toBe(true);
  });
});
