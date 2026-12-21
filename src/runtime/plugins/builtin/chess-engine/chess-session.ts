import { createStore, type Store } from '@kernel/store';
import {
  BLACK,
  BISHOP,
  F_CAPTURE,
  F_CASTLE,
  F_EP,
  F_PROMO,
  KING,
  KNIGHT,
  PAWN,
  Position,
  QUEEN,
  ROOK,
  START_FEN,
  WHITE,
  colorOf,
  moveFlags,
  moveFrom,
  movePromo,
  moveTo,
  sqFromName,
  sqName,
  toPgn,
  typeOf,
} from '../../../../../legacy-toolbox/js/lib/chess/engine.js';
import { Searcher } from '../../../../../legacy-toolbox/js/lib/chess/search.js';
import { StockfishBridge } from '../../../../../legacy-toolbox/js/lib/chess/stockfish-bridge.js';

export type ChessSide = 'w' | 'b';
export type ChessDifficulty = 'easy' | 'medium' | 'hard' | 'master';
export type ChessPromotionPiece = 'q' | 'r' | 'b' | 'n';

export const DIFFICULTY_LEVEL_MAP: Record<ChessDifficulty, { label: string; level: number; skill: number }> = {
  easy: { label: 'Easy', level: 2, skill: 3 },
  medium: { label: 'Medium', level: 5, skill: 10 },
  hard: { label: 'Hard', level: 8, skill: 16 },
  master: { label: 'Master', level: 10, skill: 20 },
};

export interface ChessMoveRecord {
  uci: string;
  san: string;
  from: string;
  to: string;
  by: ChessSide;
}

export interface ChessEvaluation {
  scoreCp: number;
  mate: number;
  depth: number;
  engine: 'stockfish' | 'fallback';
  bestMove?: string;
  bestSan?: string;
  pvSan?: string[];
}

export interface ChessMatchState {
  matchId: string;
  startFen: string;
  fen: string;
  playerSide: ChessSide;
  difficulty: ChessDifficulty;
  turn: ChessSide;
  moves: ChessMoveRecord[];
  lastMove: { from: string; to: string } | null;
  inCheck: boolean;
  checkedKingSquare: string | null;
  over: boolean;
  result: '1-0' | '0-1' | '1/2-1/2' | '*';
  statusText: string;
  endReason: string | null;
  thinking: boolean;
  evaluation: ChessEvaluation | null;
  engineName: string;
  updatedAt: number;
}

export interface LegalTargetInfo {
  to: string;
  isCapture: boolean;
  isPromotion: boolean;
  isCastle: boolean;
  isEnPassant: boolean;
}

const PIECE_CODE: Record<number, 'p' | 'n' | 'b' | 'r' | 'q' | 'k'> = {
  [PAWN]: 'p',
  [KNIGHT]: 'n',
  [BISHOP]: 'b',
  [ROOK]: 'r',
  [QUEEN]: 'q',
  [KING]: 'k',
};

const PROMO_MAP: Record<ChessPromotionPiece, number> = {
  q: QUEEN,
  r: ROOK,
  b: BISHOP,
  n: KNIGHT,
};

function rebuildPosition(startFen: string, moves: ChessMoveRecord[]): Position {
  const pos = new Position(startFen);
  for (const mv of moves) {
    const m = pos.fromSan(mv.uci) || pos.fromSan(mv.san);
    if (m) pos.make(m);
  }
  return pos;
}

function findKingSquare(pos: Position, side: ChessSide): string | null {
  const targetColor = side === 'w' ? WHITE : BLACK;
  const kingSq = pos.kings[targetColor === WHITE ? 0 : 1];
  return typeof kingSq === 'number' ? sqName(kingSq) : null;
}

function describeStatus(
  pos: Position,
  playerSide: ChessSide,
  endedManually?: { resignedBy: ChessSide | null; reason: string } | null,
): {
  over: boolean;
  result: '1-0' | '0-1' | '1/2-1/2' | '*';
  statusText: string;
  endReason: string | null;
  inCheck: boolean;
  checkedKingSquare: string | null;
} {
  const turn: ChessSide = pos.turn === WHITE ? 'w' : 'b';
  const st = pos.status();
  const checkedKingSquare = st.check ? findKingSquare(pos, turn) : null;

  if (endedManually) {
    const res =
      endedManually.resignedBy === 'w'
        ? '0-1'
        : endedManually.resignedBy === 'b'
          ? '1-0'
          : '*';
    return {
      over: true,
      result: res,
      statusText: endedManually.reason,
      endReason: endedManually.reason,
      inCheck: st.check,
      checkedKingSquare,
    };
  }

  if (st.over) {
    if (st.reason === 'checkmate') {
      const winner = st.result === '1-0' ? 'White' : 'Black';
      const playerWon = (st.result === '1-0' && playerSide === 'w') || (st.result === '0-1' && playerSide === 'b');
      return {
        over: true,
        result: st.result as '1-0' | '0-1',
        statusText: playerWon ? `Checkmate — You win (${winner})` : `Checkmate — Stockfish wins (${winner})`,
        endReason: 'checkmate',
        inCheck: true,
        checkedKingSquare,
      };
    }
    return {
      over: true,
      result: '1/2-1/2',
      statusText: `Draw by ${st.reason}`,
      endReason: st.reason ?? null,
      inCheck: st.check,
      checkedKingSquare,
    };
  }

  const isPlayerTurn = turn === playerSide;
  const sideLabel = isPlayerTurn ? 'Your move' : 'Stockfish to move';
  const checkNote = st.check ? ' · Check' : '';
  return {
    over: false,
    result: '*',
    statusText: `${sideLabel}${checkNote}`,
    endReason: null,
    inCheck: st.check,
    checkedKingSquare,
  };
}

export function boardPiecesFromFen(
  fen: string,
): Array<{ square: string; color: ChessSide; type: 'p' | 'n' | 'b' | 'r' | 'q' | 'k' }> {
  const pos = new Position(fen);
  const items: Array<{ square: string; color: ChessSide; type: 'p' | 'n' | 'b' | 'r' | 'q' | 'k' }> = [];
  for (let rank = 7; rank >= 0; rank--) {
    for (let file = 0; file < 8; file++) {
      const sq = rank * 16 + file;
      const p = pos.pieceAt(sq);
      if (!p) continue;
      const t = PIECE_CODE[typeOf(p)];
      if (!t) continue;
      items.push({
        square: sqName(sq),
        color: colorOf(p) === WHITE ? 'w' : 'b',
        type: t,
      });
    }
  }
  return items;
}

export function getLegalTargetsFromSquare(
  startFen: string,
  moves: ChessMoveRecord[],
  fromSquare: string,
): LegalTargetInfo[] {
  const pos = rebuildPosition(startFen, moves);
  const fromSq = sqFromName(fromSquare);
  if (fromSq < 0) return [];
  const legal = pos.legalMoves();
  const seen = new Map<string, LegalTargetInfo>();
  for (const m of legal) {
    if (moveFrom(m) !== fromSq) continue;
    const to = sqName(moveTo(m));
    const flags = moveFlags(m);
    const existing = seen.get(to);
    if (!existing) {
      seen.set(to, {
        to,
        isCapture: (flags & F_CAPTURE) !== 0 || (flags & F_EP) !== 0,
        isPromotion: (flags & F_PROMO) !== 0,
        isCastle: (flags & F_CASTLE) !== 0,
        isEnPassant: (flags & F_EP) !== 0,
      });
    } else if ((flags & F_PROMO) !== 0) {
      existing.isPromotion = true;
    }
  }
  return Array.from(seen.values());
}

/**
 * Shared Stockfish-powered Chess match session store.
 * Maintains active matches so both the inline interactive Chessboard component
 * and Toolbox Assistant share exact, live game state.
 */
class ChessMatchManager {
  readonly store: Store<{ matches: Record<string, ChessMatchState>; activeMatchId: string | null }>;
  private bridge: InstanceType<typeof StockfishBridge> | null = null;
  private bridgeBroken = false;

  constructor() {
    this.store = createStore<{ matches: Record<string, ChessMatchState>; activeMatchId: string | null }>({
      matches: {},
      activeMatchId: null,
    });
  }

  private getBridge(): InstanceType<typeof StockfishBridge> | null {
    if (this.bridgeBroken || typeof Worker === 'undefined') return null;
    if (!this.bridge) {
      this.bridge = new StockfishBridge();
    }
    return this.bridge;
  }

  disposeEngine(): void {
    this.bridge?.cancel();
    this.bridge = null;
  }

  getMatch(matchId: string): ChessMatchState | null {
    return this.store.getState().matches[matchId] ?? null;
  }

  getActiveMatch(): ChessMatchState | null {
    const st = this.store.getState();
    return st.activeMatchId ? st.matches[st.activeMatchId] ?? null : null;
  }

  /** Hydrates a persisted card payload back into the manager if needed (e.g. after reload). */
  ensureMatchFromPayload(payload: Record<string, unknown>): ChessMatchState | null {
    const id = typeof payload.matchId === 'string' ? payload.matchId : '';
    if (!id) return null;
    const existing = this.getMatch(id);
    if (existing) return existing;

    const startFen = typeof payload.startFen === 'string' ? payload.startFen : START_FEN;
    const moves = Array.isArray(payload.moves) ? (payload.moves as ChessMoveRecord[]) : [];
    const playerSide: ChessSide = payload.playerSide === 'b' ? 'b' : 'w';
    const difficulty: ChessDifficulty =
      payload.difficulty === 'easy' ||
      payload.difficulty === 'medium' ||
      payload.difficulty === 'hard' ||
      payload.difficulty === 'master'
        ? payload.difficulty
        : 'medium';

    const pos = rebuildPosition(startFen, moves);
    const overManually = Boolean(payload.over && payload.endReason === 'Match ended');
    const st = describeStatus(
      pos,
      playerSide,
      overManually ? { resignedBy: null, reason: 'Match ended' } : null,
    );
    const hydrated: ChessMatchState = {
      matchId: id,
      startFen,
      fen: pos.fen(),
      playerSide,
      difficulty,
      turn: pos.turn === WHITE ? 'w' : 'b',
      moves,
      lastMove: moves.length > 0 ? { from: moves[moves.length - 1]!.from, to: moves[moves.length - 1]!.to } : null,
      inCheck: st.inCheck,
      checkedKingSquare: st.checkedKingSquare,
      over: Boolean(payload.over) || st.over,
      result: (typeof payload.result === 'string' ? payload.result : st.result) as ChessMatchState['result'],
      statusText: typeof payload.statusText === 'string' ? payload.statusText : st.statusText,
      endReason: typeof payload.endReason === 'string' ? payload.endReason : st.endReason,
      thinking: false,
      evaluation: (payload.evaluation as ChessEvaluation | null) ?? null,
      engineName: typeof payload.engineName === 'string' ? payload.engineName : 'Stockfish 19',
      updatedAt: Date.now(),
    };

    this.store.setState((prev) => ({
      activeMatchId: prev.activeMatchId || id,
      matches: { ...prev.matches, [id]: hydrated },
    }));
    return hydrated;
  }

  private saveMatch(match: ChessMatchState, makeActive = true): ChessMatchState {
    this.store.setState((prev) => ({
      activeMatchId: makeActive ? match.matchId : prev.activeMatchId,
      matches: { ...prev.matches, [match.matchId]: match },
    }));
    return match;
  }

  async createMatch(opts: {
    playerSide?: ChessSide;
    difficulty?: ChessDifficulty;
    startFen?: string;
    matchId?: string;
    initialPlayerMove?: string;
  } = {}): Promise<ChessMatchState> {
    const matchId =
      opts.matchId || `chess-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const startFen = opts.startFen?.trim() || START_FEN;
    const playerSide: ChessSide = opts.playerSide === 'b' ? 'b' : 'w';
    const difficulty: ChessDifficulty = opts.difficulty ?? 'medium';

    const pos = new Position(startFen);
    const st = describeStatus(pos, playerSide);
    let match = this.saveMatch({
      matchId,
      startFen,
      fen: pos.fen(),
      playerSide,
      difficulty,
      turn: pos.turn === WHITE ? 'w' : 'b',
      moves: [],
      lastMove: null,
      inCheck: st.inCheck,
      checkedKingSquare: st.checkedKingSquare,
      over: st.over,
      result: st.result,
      statusText: st.statusText,
      endReason: st.endReason,
      thinking: false,
      evaluation: null,
      engineName: typeof Worker !== 'undefined' ? 'Stockfish 19' : 'Toolbox Chess Engine',
      updatedAt: Date.now(),
    });

    if (opts.initialPlayerMove && playerSide === match.turn) {
      const moved = await this.playPlayerMove(match.matchId, opts.initialPlayerMove, true);
      return moved.match;
    }

    // If user chose Black (or FEN starts on engine's turn), Stockfish opens immediately
    if (!match.over && match.turn !== match.playerSide) {
      match = await this.playEngineReply(match.matchId);
    }
    return match;
  }

  setDifficulty(matchId: string, difficulty: ChessDifficulty): ChessMatchState | null {
    const match = this.getMatch(matchId);
    if (!match) return null;
    return this.saveMatch({ ...match, difficulty, updatedAt: Date.now() }, false);
  }

  endMatch(matchId: string, reason = 'Match ended'): ChessMatchState | null {
    const match = this.getMatch(matchId);
    if (!match) return null;
    const pos = rebuildPosition(match.startFen, match.moves);
    const st = describeStatus(pos, match.playerSide, { resignedBy: null, reason });
    return this.saveMatch(
      {
        ...match,
        over: true,
        thinking: false,
        result: st.result,
        statusText: reason,
        endReason: reason,
        updatedAt: Date.now(),
      },
      false,
    );
  }

  /**
   * Validates and applies a player move (SAN like "Nf3" / "O-O" or UCI like "e2e4" / "e7e8q"),
   * and optionally calculates Stockfish's reply immediately.
   */
  async playPlayerMove(
    matchId: string,
    moveInput: string,
    autoEngineReply = true,
  ): Promise<{ match: ChessMatchState; playedMove: ChessMoveRecord; engineMove?: ChessMoveRecord }> {
    const match = this.getMatch(matchId);
    if (!match) throw new Error('No active chess match found.');
    if (match.over) throw new Error(`This match has already ended (${match.statusText}).`);
    if (match.thinking) throw new Error('Stockfish is still calculating its move.');
    if (match.turn !== match.playerSide) {
      throw new Error('It is currently Stockfish’s turn to move.');
    }

    const pos = rebuildPosition(match.startFen, match.moves);
    const legal = pos.legalMoves();
    const parsedMove = pos.fromSan(moveInput);
    if (!parsedMove) {
      throw new Error(`Illegal or unrecognized chess move "${moveInput}".`);
    }

    const san = pos.toSan(parsedMove, legal);
    const uci = pos.toUci(parsedMove);
    const from = sqName(moveFrom(parsedMove));
    const to = sqName(moveTo(parsedMove));
    const playedMove: ChessMoveRecord = { uci, san, from, to, by: match.playerSide };
    pos.make(parsedMove);

    const nextMoves = [...match.moves, playedMove];
    const st = describeStatus(pos, match.playerSide);
    let updated = this.saveMatch({
      ...match,
      fen: pos.fen(),
      turn: pos.turn === WHITE ? 'w' : 'b',
      moves: nextMoves,
      lastMove: { from, to },
      inCheck: st.inCheck,
      checkedKingSquare: st.checkedKingSquare,
      over: st.over,
      result: st.result,
      statusText: st.statusText,
      endReason: st.endReason,
      thinking: false,
      updatedAt: Date.now(),
    });

    if (autoEngineReply && !updated.over && updated.turn !== updated.playerSide) {
      updated = await this.playEngineReply(matchId);
      const engineMove = updated.moves[updated.moves.length - 1];
      return { match: updated, playedMove, engineMove };
    }

    return { match: updated, playedMove };
  }

  async playBoardMove(
    matchId: string,
    fromSquare: string,
    toSquare: string,
    promotion?: ChessPromotionPiece,
  ): Promise<{ match: ChessMatchState; playedMove: ChessMoveRecord; engineMove?: ChessMoveRecord }> {
    const match = this.getMatch(matchId);
    if (!match) throw new Error('No active chess match found.');
    const pos = rebuildPosition(match.startFen, match.moves);
    const fromSq = sqFromName(fromSquare);
    const toSq = sqFromName(toSquare);
    const promoType = promotion ? PROMO_MAP[promotion] : 0;
    const legal = pos.legalMoves();
    const found = legal.find(
      (m: number) =>
        moveFrom(m) === fromSq &&
        moveTo(m) === toSq &&
        (!movePromo(m) || movePromo(m) === (promoType || QUEEN)),
    );
    if (!found) {
      throw new Error(`Illegal move ${fromSquare} to ${toSquare}.`);
    }
    return this.playPlayerMove(matchId, pos.toUci(found), true);
  }

  private async computeEngineMove(
    startFen: string,
    uciMoves: string[],
    difficulty: ChessDifficulty,
    mode: 'play' | 'analyse' = 'play',
  ): Promise<{ uci: string; evaluation: ChessEvaluation }> {
    const cfg = DIFFICULTY_LEVEL_MAP[difficulty];
    const bridge = this.getBridge();

    if (bridge) {
      try {
        const res = await bridge.ask({
          type: mode,
          startFen,
          moves: uciMoves,
          level: cfg.level,
          timeMs: mode === 'analyse' ? 850 : undefined,
        });
        return {
          uci: res.move,
          evaluation: {
            scoreCp: typeof res.score === 'number' ? res.score : 0,
            mate: typeof res.mate === 'number' ? res.mate : 0,
            depth: typeof res.depth === 'number' ? res.depth : 0,
            engine: 'stockfish',
            bestMove: res.move,
            bestSan: res.san,
            pvSan: Array.isArray(res.pvSan) ? res.pvSan.slice(0, 6) : [],
          },
        };
      } catch (err) {
        if (err && typeof err === 'object' && (err as { cancelled?: boolean }).cancelled) {
          throw err;
        }
        // If Stockfish WASM worker failed (e.g. non-browser environment), gracefully fall back to JS searcher
        this.bridgeBroken = true;
      }
    }

    // Synchronous alpha-beta fallback (used in jsdom/test environments without Web Workers)
    const pos = new Position(startFen);
    for (const uci of uciMoves) {
      const m = pos.fromSan(uci);
      if (m) pos.make(m);
    }
    const searcher = new Searcher();
    const depth = difficulty === 'easy' ? 2 : difficulty === 'medium' ? 3 : 4;
    const res = searcher.search(pos, { maxDepth: depth, timeMs: 220 });
    const uci = pos.toUci(res.move);
    const san = pos.toSan(res.move);
    const sign = pos.turn === WHITE ? 1 : -1;
    return {
      uci,
      evaluation: {
        scoreCp: res.score * sign,
        mate: res.mate * sign,
        depth: res.depth,
        engine: 'fallback',
        bestMove: uci,
        bestSan: san,
        pvSan: [san],
      },
    };
  }

  async playEngineReply(matchId: string): Promise<ChessMatchState> {
    const startMatch = this.getMatch(matchId);
    if (!startMatch || startMatch.over) return startMatch!;

    this.saveMatch({
      ...startMatch,
      thinking: true,
      statusText: 'Stockfish thinking…',
      updatedAt: Date.now(),
    });

    const uciMoves = startMatch.moves.map((m) => m.uci);
    const { uci, evaluation } = await this.computeEngineMove(
      startMatch.startFen,
      uciMoves,
      startMatch.difficulty,
      'play',
    );

    // Re-read match in case user ended or reset the match while Stockfish was thinking
    const latest = this.getMatch(matchId);
    if (!latest || latest.over || latest.moves.length !== startMatch.moves.length) {
      return latest ?? startMatch;
    }

    const pos = rebuildPosition(latest.startFen, latest.moves);
    const legal = pos.legalMoves();
    const mv = pos.fromSan(uci);
    if (!mv) {
      return this.saveMatch({ ...latest, thinking: false, updatedAt: Date.now() });
    }

    const engineSide: ChessSide = latest.playerSide === 'w' ? 'b' : 'w';
    const san = pos.toSan(mv, legal);
    const from = sqName(moveFrom(mv));
    const to = sqName(moveTo(mv));
    const record: ChessMoveRecord = { uci: pos.toUci(mv), san, from, to, by: engineSide };
    pos.make(mv);

    const nextMoves = [...latest.moves, record];
    const st = describeStatus(pos, latest.playerSide);
    return this.saveMatch({
      ...latest,
      fen: pos.fen(),
      turn: pos.turn === WHITE ? 'w' : 'b',
      moves: nextMoves,
      lastMove: { from, to },
      inCheck: st.inCheck,
      checkedKingSquare: st.checkedKingSquare,
      over: st.over,
      result: st.result,
      statusText: st.statusText,
      endReason: st.endReason,
      thinking: false,
      evaluation,
      engineName: evaluation.engine === 'stockfish' ? 'Stockfish 19' : 'Toolbox Chess Engine',
      updatedAt: Date.now(),
    });
  }

  async analyzePosition(opts: { matchId?: string; fen?: string } = {}): Promise<{
    fen: string;
    turn: ChessSide;
    inCheck: boolean;
    over: boolean;
    statusText: string;
    legalMoveCount: number;
    evaluation: ChessEvaluation;
  }> {
    const match = opts.matchId ? this.getMatch(opts.matchId) : this.getActiveMatch();
    const startFen = opts.fen?.trim() || match?.startFen || START_FEN;
    const uciMoves = opts.fen ? [] : (match?.moves.map((m) => m.uci) ?? []);
    const pos = new Position(startFen);
    for (const u of uciMoves) {
      const m = pos.fromSan(u);
      if (m) pos.make(m);
    }
    const st = describeStatus(pos, match?.playerSide ?? 'w');
    const legal = pos.legalMoves();
    let evaluation: ChessEvaluation;
    if (st.over || legal.length === 0) {
      evaluation = { scoreCp: 0, mate: 0, depth: 0, engine: 'stockfish' };
    } else {
      const res = await this.computeEngineMove(startFen, uciMoves, 'hard', 'analyse');
      evaluation = res.evaluation;
    }
    return {
      fen: pos.fen(),
      turn: pos.turn === WHITE ? 'w' : 'b',
      inCheck: st.inCheck,
      over: st.over,
      statusText: st.statusText,
      legalMoveCount: legal.length,
      evaluation,
    };
  }

  formatPgn(match: ChessMatchState): string {
    return toPgn({
      sans: match.moves.map((m) => m.san),
      result: match.result,
      white: match.playerSide === 'w' ? 'You' : match.engineName,
      black: match.playerSide === 'b' ? 'You' : match.engineName,
      startFen: match.startFen,
    });
  }

  /** Concise live game state summary injected into Toolbox Assistant's prompt context. */
  getActiveContextSummary(): string | null {
    const active = this.getActiveMatch();
    if (!active) return null;
    const recentSans = active.moves
      .map((m, idx) => (idx % 2 === 0 ? `${Math.floor(idx / 2) + 1}. ${m.san}` : m.san))
      .join(' ');
    const sideStr = active.playerSide === 'w' ? 'White' : 'Black';
    const turnStr = active.turn === 'w' ? 'White' : 'Black';
    const evalStr = active.evaluation
      ? active.evaluation.mate
        ? `mate in ${Math.abs(active.evaluation.mate)}`
        : `${(active.evaluation.scoreCp / 100).toFixed(2)}`
      : 'even';
    return `Chess match ${active.matchId} (User=${sideStr}, Difficulty=${active.difficulty}, Turn=${turnStr}, Status="${active.statusText}", Eval=${evalStr}, FEN="${active.fen}", Moves="${recentSans || 'none'}")`;
  }
}

export const chessMatchManager = new ChessMatchManager();
