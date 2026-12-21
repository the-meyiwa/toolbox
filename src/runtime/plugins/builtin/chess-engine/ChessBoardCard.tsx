import { useEffect, useMemo, useState } from 'react';
import { Badge, Button, Icon, SelectMenu } from '@design/index';
import { useStore } from '@shell/useStore';
import type { PluginInlineCardProps } from '../../types';
import { pieceSvg } from '../../../../../legacy-toolbox/js/lib/chess/pieces.js';
import {
  boardPiecesFromFen,
  chessMatchManager,
  DIFFICULTY_LEVEL_MAP,
  getLegalTargetsFromSquare,
  type ChessDifficulty,
  type ChessMatchState,
  type ChessPromotionPiece,
  type ChessSide,
} from './chess-session';
import './chess-card.css';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

function formatEvalLabel(match: ChessMatchState): string {
  const ev = match.evaluation;
  if (!ev) return '0.0';
  if (ev.mate) {
    return `${ev.mate > 0 ? '+' : '-'}M${Math.abs(ev.mate)}`;
  }
  const pawns = ev.scoreCp / 100;
  return `${pawns >= 0 ? '+' : ''}${pawns.toFixed(1)}`;
}

export function ChessBoardCard({ payload, onUpdatePayload }: PluginInlineCardProps) {
  const managerState = useStore(chessMatchManager.store);
  const matchId = typeof payload.matchId === 'string' ? payload.matchId : '';

  // Ensure match is hydrated into manager if loaded from saved thread history
  useEffect(() => {
    if (matchId && !chessMatchManager.getMatch(matchId)) {
      chessMatchManager.ensureMatchFromPayload(payload);
    }
  }, [matchId, payload]);

  const match: ChessMatchState | null =
    (matchId ? managerState.matches[matchId] : null) ??
    (matchId ? chessMatchManager.ensureMatchFromPayload(payload) : null);

  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [pendingPromo, setPendingPromo] = useState<{ from: string; to: string } | null>(null);
  const [boardError, setBoardError] = useState<string | null>(null);

  // Sync live match updates back into persisted Assistant message payload
  useEffect(() => {
    if (!match || !onUpdatePayload) return;
    const prevMovesLen = Array.isArray(payload.moves) ? payload.moves.length : -1;
    if (
      payload.fen !== match.fen ||
      payload.over !== match.over ||
      payload.difficulty !== match.difficulty ||
      payload.statusText !== match.statusText ||
      prevMovesLen !== match.moves.length
    ) {
      onUpdatePayload({
        ...match,
      });
    }
  }, [match, onUpdatePayload, payload.difficulty, payload.fen, payload.moves, payload.over, payload.statusText]);

  const pieceMap = useMemo(() => {
    const map = new Map<string, { color: ChessSide; type: 'p' | 'n' | 'b' | 'r' | 'q' | 'k' }>();
    if (!match) return map;
    for (const item of boardPiecesFromFen(match.fen)) {
      map.set(item.square, { color: item.color, type: item.type });
    }
    return map;
  }, [match]);

  const legalTargets = useMemo(() => {
    if (!match || !selectedSquare) return new Map<string, ReturnType<typeof getLegalTargetsFromSquare>[number]>();
    const list = getLegalTargetsFromSquare(match.startFen, match.moves, selectedSquare);
    return new Map(list.map((t) => [t.to, t]));
  }, [match, selectedSquare]);

  if (!match) {
    return (
      <div className="tb-ast-card tb-chess-card">
        <div className="tb-chess-empty">Chess match state could not be loaded.</div>
      </div>
    );
  }

  const isPlayerTurn = !match.over && !match.thinking && match.turn === match.playerSide;
  const flipped = match.playerSide === 'b';
  const displayRanks = flipped ? [...RANKS].reverse() : RANKS;
  const displayFiles = flipped ? [...FILES].reverse() : FILES;

  const handleSquareClick = async (square: string) => {
    setBoardError(null);
    if (!isPlayerTurn) return;

    // If clicking a legal target of the currently selected piece, execute the move
    const target = legalTargets.get(square);
    if (selectedSquare && target) {
      if (target.isPromotion) {
        setPendingPromo({ from: selectedSquare, to: square });
        return;
      }
      const from = selectedSquare;
      setSelectedSquare(null);
      try {
        await chessMatchManager.playBoardMove(match.matchId, from, square);
      } catch (err) {
        setBoardError(err instanceof Error ? err.message : 'Move failed.');
      }
      return;
    }

    // Otherwise select/deselect own piece
    const piece = pieceMap.get(square);
    if (piece && piece.color === match.playerSide) {
      setSelectedSquare((cur) => (cur === square ? null : square));
      setPendingPromo(null);
    } else {
      setSelectedSquare(null);
      setPendingPromo(null);
    }
  };

  const handleChoosePromotion = async (promo: ChessPromotionPiece) => {
    if (!pendingPromo) return;
    const { from, to } = pendingPromo;
    setPendingPromo(null);
    setSelectedSquare(null);
    try {
      await chessMatchManager.playBoardMove(match.matchId, from, to, promo);
    } catch (err) {
      setBoardError(err instanceof Error ? err.message : 'Promotion move failed.');
    }
  };

  const handleNewMatch = async (side: ChessSide = match.playerSide) => {
    setSelectedSquare(null);
    setPendingPromo(null);
    setBoardError(null);
    await chessMatchManager.createMatch({
      matchId: match.matchId,
      playerSide: side,
      difficulty: match.difficulty,
    });
  };

  const handleEndMatch = () => {
    setSelectedSquare(null);
    setPendingPromo(null);
    chessMatchManager.endMatch(match.matchId, 'Match ended by player');
  };

  const movePairs: Array<{ num: number; white?: string; black?: string }> = [];
  for (let i = 0; i < match.moves.length; i += 2) {
    movePairs.push({
      num: Math.floor(i / 2) + 1,
      white: match.moves[i]?.san,
      black: match.moves[i + 1]?.san,
    });
  }

  return (
    <div className="tb-ast-card tb-chess-card" data-chess-match={match.matchId}>
      <div className="tb-ast-card-head tb-chess-head">
        <div className="tb-ast-card-title">
          <span className="tb-chess-mark" aria-hidden="true">♞</span>
          <span>Chess · {match.engineName}</span>
          <Badge tone={match.over ? 'neutral' : match.inCheck ? 'danger' : 'ok'}>
            {match.statusText}
          </Badge>
        </div>
        <div className="tb-ast-card-actions">
          <SelectMenu
            ariaLabel="Stockfish difficulty"
            variant="sm"
            align="right"
            value={match.difficulty}
            options={(Object.keys(DIFFICULTY_LEVEL_MAP) as ChessDifficulty[]).map((diff) => ({
              value: diff,
              label: DIFFICULTY_LEVEL_MAP[diff].label,
            }))}
            onChange={(nextDiff) =>
              chessMatchManager.setDifficulty(match.matchId, nextDiff)
            }
          />
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void handleNewMatch(match.playerSide)}
            title="Start a new match"
          >
            <Icon name="refresh" size={12} /> New Match
          </Button>
          {!match.over ? (
            <Button size="sm" variant="ghost" onClick={handleEndMatch} title="End current match">
              End Match
            </Button>
          ) : null}
        </div>
      </div>

      <div className="tb-chess-layout">
        <div className="tb-chess-board-wrap">
          <div
            className={`tb-chess-board ${match.thinking ? 'is-thinking' : ''}`}
            role="grid"
            aria-label={`Interactive chessboard, ${match.statusText}`}
          >
            {displayRanks.map((rank, rIdx) =>
              displayFiles.map((file, fIdx) => {
                const square = `${file}${rank}`;
                const fileNum = FILES.indexOf(file);
                const rankNum = Number(rank);
                const isLight = (fileNum + rankNum) % 2 === 1;
                const piece = pieceMap.get(square);
                const isSelected = selectedSquare === square;
                const target = legalTargets.get(square);
                const isLast =
                  match.lastMove?.from === square || match.lastMove?.to === square;
                const isCheckSq = match.checkedKingSquare === square;

                const classes = [
                  'tb-chess-sq',
                  isLight ? 'is-light' : 'is-dark',
                  isSelected ? 'is-selected' : '',
                  isLast ? 'is-last' : '',
                  isCheckSq ? 'is-check' : '',
                  target ? (target.isCapture ? 'is-capture-target' : 'is-move-target') : '',
                ]
                  .filter(Boolean)
                  .join(' ');

                return (
                  <button
                    key={square}
                    type="button"
                    data-square={square}
                    className={classes}
                    aria-label={
                      piece
                        ? `${square} ${piece.color === 'w' ? 'white' : 'black'} ${piece.type}`
                        : square
                    }
                    onClick={() => void handleSquareClick(square)}
                  >
                    {fIdx === 0 ? <span className="tb-chess-coord-rank">{rank}</span> : null}
                    {rIdx === 7 ? <span className="tb-chess-coord-file">{file}</span> : null}
                    {piece ? (
                      <span
                        className="tb-chess-piece"
                        dangerouslySetInnerHTML={{ __html: pieceSvg(piece.color, piece.type) }}
                      />
                    ) : null}
                    {target ? (
                      <span
                        className={target.isCapture ? 'tb-chess-ring' : 'tb-chess-dot'}
                        aria-hidden="true"
                      />
                    ) : null}
                  </button>
                );
              }),
            )}
          </div>

          {pendingPromo ? (
            <div className="tb-chess-promo-bar" role="dialog" aria-label="Choose promotion piece">
              <span className="tb-chess-promo-label">Promote pawn to:</span>
              {(['q', 'r', 'b', 'n'] as ChessPromotionPiece[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  className="tb-chess-promo-btn"
                  aria-label={`Promote to ${p}`}
                  onClick={() => void handleChoosePromotion(p)}
                >
                  <span
                    className="tb-chess-promo-icon"
                    dangerouslySetInnerHTML={{ __html: pieceSvg(match.playerSide, p) }}
                  />
                </button>
              ))}
              <button
                type="button"
                className="tb-chess-promo-cancel"
                onClick={() => setPendingPromo(null)}
              >
                Cancel
              </button>
            </div>
          ) : null}
        </div>

        <aside className="tb-chess-side">
          <div className="tb-chess-meta-row">
            <span>You: <strong>{match.playerSide === 'w' ? 'White' : 'Black'}</strong></span>
            <span className="tb-chess-eval" title="Stockfish evaluation">
              Eval {formatEvalLabel(match)}
            </span>
          </div>

          <div className="tb-chess-side-switch">
            <button
              type="button"
              className={`tb-chess-side-btn ${match.playerSide === 'w' ? 'is-active' : ''}`}
              onClick={() => void handleNewMatch('w')}
            >
              Play White
            </button>
            <button
              type="button"
              className={`tb-chess-side-btn ${match.playerSide === 'b' ? 'is-active' : ''}`}
              onClick={() => void handleNewMatch('b')}
            >
              Play Black
            </button>
          </div>

          <div className="tb-chess-moves" aria-label="Move history">
            {movePairs.length === 0 ? (
              <div className="tb-chess-moves-empty">
                Select a piece on the board or type a move in chat (e.g. “e4” or “Nf3”).
              </div>
            ) : (
              movePairs.map((pair) => (
                <div key={pair.num} className="tb-chess-move-row">
                  <span className="tb-chess-move-num">{pair.num}.</span>
                  <span className="tb-chess-move-san">{pair.white ?? ''}</span>
                  <span className="tb-chess-move-san">{pair.black ?? ''}</span>
                </div>
              ))
            )}
          </div>

          {boardError ? (
            <div className="tb-chess-error" role="alert">
              {boardError}
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
