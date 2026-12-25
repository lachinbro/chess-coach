import { Chess } from 'chess.js'
import { RATING } from '../config'
import type { Judgement } from '../engine/judge'
import type { Line } from '../engine/uci'
import { Board, VALUE, other, toSquare } from '../rules/board'
import { play, turnOf } from '../rules/position'

export const RATINGS = ['Blunder', 'Mistake', 'Miss', 'Good', 'Best', 'Brilliant'] as const
export type Rating = (typeof RATINGS)[number]

export interface Verdict {
  rating: Rating
  loss: number
  winBest: number
  winMine: number
}

/** Winning chance, 0 to 100, for the side the score belongs to. */
export function winChance(line: Pick<Line, 'cp' | 'mate'>): number {
  if (line.mate !== undefined) return line.mate > 0 ? 100 : 0
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * line.cp!)) - 1)
}

/** `opponentCost`: win% the opponent's last move cost them, or 0 when unknown. */
export function rate(j: Judgement, opponentCost = 0): Verdict {
  const winBest = winChance(j.best)
  const winMine = winChance(j.mine)
  const loss = Math.max(0, winBest - winMine)
  return { rating: pick(j, opponentCost, loss, winMine), loss, winBest, winMine }
}

function pick(j: Judgement, opponentCost: number, loss: number, winMine: number): Rating {
  const isBest = j.best.pv[0] === j.mine.pv[0] || loss < RATING.bestLoss
  if (isBest && isBrilliant(j, winMine)) return 'Brilliant'
  if (isBest) return 'Best'
  if (opponentCost >= RATING.missOpponentCost && loss >= RATING.mistakeLoss && winMine >= RATING.missMinWin) return 'Miss'
  if (loss >= RATING.blunderLoss) return 'Blunder'
  if (loss >= RATING.mistakeLoss) return 'Mistake'
  return 'Good'
}

function isBrilliant(j: Judgement, winMine: number): boolean {
  if (winMine < RATING.brilliantMinWin) return false
  if (new Chess(j.fen).moves().length === 1) return false
  if (j.second && winChance(j.second) >= RATING.brilliantAlreadyWinning) return false
  return materialOffered(j.fen, j.mine.pv[0]) >= RATING.brilliantMaterial
}

/** Pawns' worth of material this move newly allows the opponent to win, after counting what it captured. */
export function materialOffered(fen: string, uci: string): number {
  const played = play(fen, uci)
  if (!played || played.san.endsWith('#')) return 0
  const me = turnOf(fen)
  const before = Board.fromFen(fen)
  const after = Board.fromFen(played.after)
  const captured = played.move.captured ? VALUE[played.move.captured] : 0
  const takeable = new Set(new Chess(played.after).moves({ verbose: true }).filter((m) => m.captured).map((m) => m.to as string))
  let offered = 0
  for (const { sq, gain } of after.loose(me)) {
    const already = before.exchange(sq, other(me))
    if (takeable.has(toSquare(sq)) && gain > already) offered = Math.max(offered, gain)
  }
  return offered - captured
}
