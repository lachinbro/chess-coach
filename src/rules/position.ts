import { Chess, type Move } from 'chess.js'
import { Board, other, type Color, type PieceType } from './board'

export const PIECE_NAME: Record<PieceType, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
}
export const colorName = (c: Color) => (c === 'w' ? 'White' : 'Black')
export const turnOf = (fen: string) => fen.split(' ')[1] as Color

export interface Played {
  move: Move
  uci: string
  san: string
  before: string
  after: string
}

/** Plays one engine-style move on a copy of the position. Null when it is not legal. */
export function play(fen: string, uci: string): Played | null {
  try {
    const move = new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
    return { move, uci: move.lan, san: move.san, before: move.before, after: move.after }
  } catch {
    return null
  }
}

/** SAN without the check and mate marks, for use inside a sentence. */
export const plain = (san: string) => san.replace(/[+#]/g, '')

/** The same position with the other side to move, or null when that would be impossible (king in check). */
export function passTurn(fen: string): string | null {
  const [cells, turn, castling, , half, full] = fen.split(' ')
  const side = turn as Color
  if (Board.fromFen(fen).inCheck(side)) return null
  return [cells, other(side), castling, '-', half, full].join(' ')
}

/** A move that gives checkmate at once for the side to move, if there is one. */
export function mateInOne(fen: string): Move | null {
  return new Chess(fen).moves({ verbose: true }).find((m) => m.san.endsWith('#')) ?? null
}
