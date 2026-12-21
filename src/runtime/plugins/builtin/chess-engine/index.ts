import type { ToolboxPlugin } from '../../types';
import { ChessBoardCard } from './ChessBoardCard';
import {
  chessMatchManager,
  type ChessDifficulty,
  type ChessSide,
} from './chess-session';

const CHESS_PLUGIN_ID = 'plugin.toolbox.chess-engine';

const CHESS_ICON_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 20.5h11"/><path d="M8 20.5c0-3.4 2.9-4.6 3.8-7.3l-3 .8-2-1.6 3.8-5.6L11 3.5l2.1 1.4C16.4 5.8 18 8.6 18 12.6v7.9"/><path d="M12 8.2v.01"/></svg>';

function parseDifficulty(raw: unknown): ChessDifficulty {
  const s = String(raw || '').toLowerCase();
  if (s === 'easy' || s === 'beginner') return 'easy';
  if (s === 'hard' || s === 'strong') return 'hard';
  if (s === 'master' || s === 'max' || s === 'expert') return 'master';
  return 'medium';
}

function parseSide(raw: unknown): ChessSide {
  const s = String(raw || '').toLowerCase();
  if (s === 'black' || s === 'b') return 'b';
  return 'w';
}

export const chessEnginePlugin: ToolboxPlugin = {
  manifest: {
    id: CHESS_PLUGIN_ID,
    name: 'Chess Engine',
    shortName: 'Chess Engine',
    version: '1.0.0',
    description:
      'Stockfish 19 WASM chess engine with full FIDE rules validation, interactive conversational chessboard, difficulty presets, and live position analysis.',
    category: 'engine',
    author: { id: 'toolbox', name: 'Toolbox Core', verified: true },
    icon: { kind: 'svg', svg: CHESS_ICON_SVG },
    capabilities: [
      {
        id: 'chess.gameplay',
        name: 'Interactive Match Play',
        description:
          'Play full games against Stockfish directly inside Assistant with legal move highlights, castling, en passant, promotion, check, checkmate, and stalemate.',
        status: 'active',
      },
      {
        id: 'chess.analysis',
        name: 'Stockfish Position Analysis',
        description: 'Evaluate positions in centipawns or mate distance and compute principal variations.',
        status: 'active',
      },
      {
        id: 'chess.difficulty',
        name: 'Configurable Strength',
        description: 'Maps Easy, Medium, Hard, and Master difficulty presets to Stockfish UCI Skill Level.',
        status: 'active',
      },
    ],
    permissions: ['assistant:tools', 'assistant:ui', 'compute:worker'],
    dependencies: [],
    assistantSummary:
      'When the user wants to play chess, start a chess match, make a chess move, analyze a position, or end a chess match, ALWAYS use chess_start_match, chess_play_move, chess_analyze_position, or chess_end_match so an interactive Stockfish-powered chessboard renders inline.',
    defaultInstalled: true,
  },

  inlineCards: {
    'chess-board': ChessBoardCard,
  },

  getAssistantContext() {
    return chessMatchManager.getActiveContextSummary();
  },

  onDisable() {
    chessMatchManager.disposeEngine();
  },

  assistantTools: [
    {
      definition: {
        type: 'function',
        function: {
          name: 'chess_start_match',
          description:
            'Start a new interactive chess match against Stockfish and open the playable chessboard directly inside the conversation.',
          parameters: {
            type: 'object',
            properties: {
              side: {
                type: 'string',
                enum: ['white', 'black'],
                description: 'Which side the user plays (default "white").',
              },
              difficulty: {
                type: 'string',
                enum: ['easy', 'medium', 'hard', 'master'],
                description: 'Stockfish opponent difficulty (default "medium").',
              },
              firstMove: {
                type: 'string',
                description: 'Optional opening move in SAN or UCI if the user already named their first move (e.g. "e4", "d4", "Nf3").',
              },
              fen: {
                type: 'string',
                description: 'Optional custom starting FEN position.',
              },
            },
          },
        },
      },
      async execute(args) {
        const playerSide = parseSide(args.side);
        const difficulty = parseDifficulty(args.difficulty);
        const firstMove = typeof args.firstMove === 'string' ? args.firstMove.trim() : undefined;
        const startFen = typeof args.fen === 'string' ? args.fen.trim() : undefined;
        const match = await chessMatchManager.createMatch({
          playerSide,
          difficulty,
          startFen,
          initialPlayerMove: firstMove,
        });
        return {
          ok: true,
          summary: `Started ${difficulty} chess match (${playerSide === 'w' ? 'White' : 'Black'})`,
          data: {
            matchId: match.matchId,
            fen: match.fen,
            playerSide: match.playerSide,
            difficulty: match.difficulty,
            statusText: match.statusText,
            moves: match.moves,
          },
          card: {
            kind: 'plugin-card',
            pluginId: CHESS_PLUGIN_ID,
            cardType: 'chess-board',
            title: 'Chess Match',
            payload: { ...match },
          },
        };
      },
    },
    {
      definition: {
        type: 'function',
        function: {
          name: 'chess_play_move',
          description:
            'Play a legal chess move for the user in the active match (SAN like "Nf3", "O-O", "exd5" or UCI like "e2e4") and calculate Stockfish’s reply.',
          parameters: {
            type: 'object',
            properties: {
              move: {
                type: 'string',
                description: 'Move in SAN (e.g. "e4", "Nf3", "O-O", "e8=Q") or UCI (e.g. "e2e4").',
              },
              matchId: {
                type: 'string',
                description: 'Optional match ID (defaults to active match).',
              },
            },
            required: ['move'],
          },
        },
      },
      async execute(args) {
        const moveText = String(args.move || '').trim();
        if (!moveText) {
          return { ok: false, error: 'A chess move is required.', summary: 'Missing move' };
        }
        const matchId =
          typeof args.matchId === 'string' && args.matchId.trim()
            ? args.matchId.trim()
            : chessMatchManager.getActiveMatch()?.matchId;

        const targetMatch = matchId
          ? chessMatchManager.getMatch(matchId)
          : await chessMatchManager.createMatch({ playerSide: 'w', difficulty: 'medium' });

        if (!targetMatch) {
          return { ok: false, error: 'No active chess match found.', summary: 'No active match' };
        }

        const { match, playedMove, engineMove } = await chessMatchManager.playPlayerMove(
          targetMatch.matchId,
          moveText,
          true,
        );
        return {
          ok: true,
          summary: engineMove
            ? `Played ${playedMove.san}; Stockfish replied ${engineMove.san}`
            : `Played ${playedMove.san}`,
          data: {
            matchId: match.matchId,
            playedMove,
            engineMove: engineMove ?? null,
            fen: match.fen,
            statusText: match.statusText,
            over: match.over,
            result: match.result,
          },
          card: {
            kind: 'plugin-card',
            pluginId: CHESS_PLUGIN_ID,
            cardType: 'chess-board',
            title: 'Chess Match',
            payload: { ...match },
          },
        };
      },
    },
    {
      definition: {
        type: 'function',
        function: {
          name: 'chess_analyze_position',
          description:
            'Analyze the active chess match or a provided FEN position with Stockfish to get evaluation, best move, and principal variation.',
          parameters: {
            type: 'object',
            properties: {
              fen: { type: 'string', description: 'Optional FEN position to analyze.' },
              matchId: { type: 'string', description: 'Optional match ID.' },
            },
          },
        },
      },
      async execute(args) {
        const result = await chessMatchManager.analyzePosition({
          fen: typeof args.fen === 'string' ? args.fen : undefined,
          matchId: typeof args.matchId === 'string' ? args.matchId : undefined,
        });
        const bestLabel = result.evaluation.bestSan || result.evaluation.bestMove || 'none';
        return {
          ok: true,
          summary: `Best move ${bestLabel} (${result.evaluation.engine})`,
          data: result,
        };
      },
    },
    {
      definition: {
        type: 'function',
        function: {
          name: 'chess_end_match',
          description: 'End the active chess match.',
          parameters: {
            type: 'object',
            properties: {
              matchId: { type: 'string', description: 'Optional match ID.' },
            },
          },
        },
      },
      async execute(args) {
        const matchId =
          typeof args.matchId === 'string' && args.matchId.trim()
            ? args.matchId.trim()
            : chessMatchManager.getActiveMatch()?.matchId;
        if (!matchId) {
          return { ok: false, error: 'There is no active chess match to end.', summary: 'No match' };
        }
        const ended = chessMatchManager.endMatch(matchId, 'Match ended');
        return {
          ok: true,
          summary: 'Ended chess match',
          data: ended ? { matchId: ended.matchId, movesPlayed: ended.moves.length } : {},
        };
      },
    },
  ],

  async handleDirectIntent(prompt) {
    const clean = prompt.trim();
    const lower = clean.toLowerCase();

    // End match command
    if (/\b(end|stop|resign|quit)\b.*\bchess\b|\b(resign|end match)\b/i.test(lower)) {
      const active = chessMatchManager.getActiveMatch();
      if (active && !active.over) {
        chessMatchManager.endMatch(active.matchId, 'Match ended');
        return {
          text: `Ended the current chess match after ${active.moves.length} move${active.moves.length === 1 ? '' : 's'}. Ask anytime to start a new game.`,
          toolName: 'chess_end_match',
          toolSummary: 'Ended chess match',
        };
      }
    }

    // Play chess / start a match
    if (/\bchess\b/i.test(lower) && /\b(play|start|new|game|match|board|vs|against)\b/i.test(lower)) {
      const playerSide: ChessSide = /\bblack\b/i.test(lower) ? 'b' : 'w';
      const difficulty: ChessDifficulty = /\bmaster|expert|max\b/i.test(lower)
        ? 'master'
        : /\bhard|strong\b/i.test(lower)
          ? 'hard'
          : /\beasy|beginner\b/i.test(lower)
            ? 'easy'
            : 'medium';

      const match = await chessMatchManager.createMatch({ playerSide, difficulty });
      return {
        text:
          playerSide === 'w'
            ? `Started a new **${difficulty}** chess match powered by **${match.engineName}**. You’re playing **White** — click a piece on the board to make your opening move, or type a move like \`e4\`.`
            : `Started a new **${difficulty}** chess match powered by **${match.engineName}**. You’re playing **Black**, and Stockfish opened with **${match.moves[0]?.san ?? 'its first move'}**. Your turn!`,
        toolName: 'chess_start_match',
        toolSummary: `Started ${difficulty} match (${playerSide === 'w' ? 'White' : 'Black'})`,
        card: {
          kind: 'plugin-card',
          pluginId: CHESS_PLUGIN_ID,
          cardType: 'chess-board',
          title: 'Chess Match',
          payload: { ...match },
        },
      };
    }

    // Direct move in chat when a match is currently active (e.g. "e4", "play Nf3", "O-O")
    const active = chessMatchManager.getActiveMatch();
    if (active && !active.over && active.turn === active.playerSide) {
      const moveMatch = /^(?:play\s+|move\s+)?([KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=?[QRBN])?[+#]?|O-O-O|O-O|[a-h][1-8][a-h][1-8][qrbn]?)$/i.exec(
        clean,
      );
      if (moveMatch?.[1]) {
        try {
          const { match, playedMove, engineMove } = await chessMatchManager.playPlayerMove(
            active.matchId,
            moveMatch[1],
            true,
          );
          return {
            text: engineMove
              ? `You played **${playedMove.san}**. Stockfish replied **${engineMove.san}**. (${match.statusText})`
              : `You played **${playedMove.san}**. (${match.statusText})`,
            toolName: 'chess_play_move',
            toolSummary: engineMove ? `${playedMove.san} → ${engineMove.san}` : playedMove.san,
            card: {
              kind: 'plugin-card',
              pluginId: CHESS_PLUGIN_ID,
              cardType: 'chess-board',
              title: 'Chess Match',
              payload: { ...match },
            },
          };
        } catch {
          return null;
        }
      }
    }

    return null;
  },
};
