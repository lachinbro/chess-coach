// Every number worth tuning lives here.

export const LEVELS = [1000, 1100, 1200, 1300, 1400, 1600, 1800, 2000] as const
export type Level = (typeof LEVELS)[number]

/** Win% points, unless noted. */
export const RATING = {
  bestLoss: 2,
  strongerLoss: 5,
  mistakeLoss: 10,
  blunderLoss: 20,
  /** Miss: the opponent's last move cost them this much, and I am still at `missMinWin` or better. */
  missOpponentCost: 10,
  missMinWin: 50,
  /** Brilliant: material given up (pawns), and the win% I must have after and must not have had anyway. */
  brilliantMaterial: 2,
  brilliantMinWin: 50,
  brilliantAlreadyWinning: 85,
}

export const JUDGE = {
  multiPv: 4,
  /** Below this depth the engine still misses short tactics, so a verdict waits for it if time allows. */
  targetDepth: 14,
  /** Longest wait for the position search once a move is made. */
  waitMs: 1500,
  /** Longest extra search when the move is not among the candidates. */
  extraMs: 1500,
  /** While the player thinks, keep looking up to here. */
  ponderDepth: 18,
  ponderMs: 20000,
}

/** The evaluation bar and accuracy wait for this depth, so they do not jump around. */
export const SHOWN_DEPTH = 10

export const OPPONENT = {
  /** Levels from here up use Stockfish's own Elo setting (its floor is 1320). */
  nativeEloFrom: 1400,
  nativeMs: 400,
  candidates: 24,
  depth: 8,
  maxMs: 600,
}

/**
 * How the lower levels go wrong. Tuned so that average mistakes keep shrinking from 1000 up through Stockfish's own 1400
 * (tests/games.test.ts measures this).
 * errorRate: chance of a real error on a move. errorMin/errorMax: its size in win% points.
 * sloppiness: everyday inaccuracy in win% points. recapture: chance of simply taking back.
 */
export const HUMAN_ERRORS: Record<number, { errorRate: number; errorMin: number; errorMax: number; sloppiness: number; recapture: number }> = {
  1000: { errorRate: 0.6, errorMin: 8, errorMax: 45, sloppiness: 9, recapture: 0.8 },
  1100: { errorRate: 0.54, errorMin: 7, errorMax: 41, sloppiness: 8, recapture: 0.83 },
  1200: { errorRate: 0.48, errorMin: 7, errorMax: 37, sloppiness: 7.5, recapture: 0.86 },
  1300: { errorRate: 0.43, errorMin: 6, errorMax: 34, sloppiness: 7, recapture: 0.89 },
}

export const MAX_ARROWS = 3
export const MAX_WORDS = 40
