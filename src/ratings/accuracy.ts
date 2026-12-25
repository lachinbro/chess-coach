import type { Color } from '../rules/board'

/** How precise one move was, 0 to 100, from the win% it lost. The curve is the one Lichess published. */
export function moveAccuracy(loss: number): number {
  return Math.min(100, Math.max(0, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669))
}

/** Average over one side's moves. `losses` has one entry per half-move; null means not known. */
export function accuracy(losses: (number | null)[], side: Color): number | null {
  const own = losses.filter((loss, ply): loss is number => loss !== null && ply % 2 === (side === 'w' ? 0 : 1))
  return own.length ? own.reduce((sum, loss) => sum + moveAccuracy(loss), 0) / own.length : null
}
