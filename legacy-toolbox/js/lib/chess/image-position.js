import { Position, PAWN, typeOf, colorOf } from './engine.js';

/** A screenshot shows pieces, but does not necessarily show turn or move history. */
export function validateImagePosition(args, { hasImage = false } = {}) {
  if ((!hasImage && !args.image_position) || args.pgn || args.moves?.length) return null;
  const reading = args.image_position;
  const clarify = message => ({ status: 'error', success: false, needsClarification: true, message });
  if (!args.fen || !reading) return clarify('Before analysing this screenshot, identify the board orientation, read every occupied square, and supply image_position. Ask the user about anything unclear; do not guess a FEN or evaluation.');
  if (!['white-bottom', 'black-bottom'].includes(reading.orientation)) return clarify('The board orientation is unclear. Ask which colour is at the bottom or request a screenshot with square labels.');
  if (reading.turn_known !== true) return clarify('Whose turn is it? A static board does not establish the side to move. Ask the user before evaluating.');
  if (!Array.isArray(reading.uncertain_squares) || reading.uncertain_squares.length) return clarify(`Confirm the unclear pieces or squares before analysis${reading.uncertain_squares?.length ? `: ${reading.uncertain_squares.join(', ')}` : ''}.`);
  const fields = String(args.fen).trim().split(/\s+/);
  if (fields.length !== 6) return clarify('The screenshot position needs a complete six-field FEN.');
  if (reading.castling_known !== true && fields[2] !== '-') return clarify('Castling rights cannot be inferred from a king and rook being on their starting squares. Confirm the history, or use no castling rights and explain that assumption.');
  if (reading.en_passant_known !== true && fields[3] !== '-') return clarify('En passant requires the previous move. Confirm that move, or use no en passant target and explain that assumption.');
  let pos;
  try { pos = new Position(args.fen); } catch (error) { return clarify(`The screenshot transcription is not a legal position: ${error.message} Recheck the pieces and side to move.`); }
  if (pos.fen().split(' ')[2] !== fields[2]) return clarify('The castling rights conflict with the king or rook placement. Recheck the transcription.');
  const counts = [{ men: 0, pawns: 0 }, { men: 0, pawns: 0 }];
  for (let square = 0; square < 128; square++) {
    if (square & 0x88) continue;
    const piece = pos.board[square];
    if (!piece) continue;
    const count = counts[colorOf(piece) === 0 ? 0 : 1];
    count.men++;
    if (typeOf(piece) === PAWN) {
      count.pawns++;
      if ((square >> 4) === 0 || (square >> 4) === 7) return clarify('A pawn was read on the first or eighth rank. Check whether it is a promoted piece or the board was read incorrectly.');
    }
  }
  if (counts.some(count => count.men > 16 || count.pawns > 8)) return clarify('The screenshot contains too many pieces or pawns for one colour. Recheck the piece colours and occupied squares.');
  return { assumptions: [
    ...(reading.castling_known === true ? [] : ['Castling rights are unknown; analysed with castling disabled.']),
    ...(reading.en_passant_known === true ? [] : ['The previous move is unknown; analysed without en passant.']),
    'Move counters and repetition history cannot be established from a static board.',
  ] };
}
