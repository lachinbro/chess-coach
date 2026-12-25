import { HUMAN_ERRORS, OPPONENT, type Level } from '../config'
import type { Engine, Line } from '../engine/uci'
import { winChance } from '../ratings/rate'
import { Board, VALUE, other } from '../rules/board'
import { play, turnOf } from '../rules/position'

/** The opponent: plays at the chosen level. Never used to rate anything. */
export class Opponent {
  constructor(
    private engine: Engine,
    private random: () => number = Math.random,
  ) {}

  async move(fen: string, level: Level, lastMove?: { to: string; captured: boolean }): Promise<string | null> {
    if (level >= OPPONENT.nativeEloFrom) {
      return (await this.engine.search({ fen, elo: level, ms: OPPONENT.nativeMs })).bestMove
    }
    const { lines, bestMove } = await this.engine.search({ fen, multiPv: OPPONENT.candidates, depth: OPPONENT.depth, ms: OPPONENT.maxMs })
    return lines.length ? chooseHuman(fen, lines, level, this.random, lastMove) : bestMove
  }

  stop() {
    this.engine.stop()
  }
}

/** Picks one candidate the way a club player might: usually sensible, sometimes wrong, rarely absurd. */
export function chooseHuman(fen: string, lines: Line[], level: number, random: () => number, lastMove?: { to: string; captured: boolean }): string {
  const style = HUMAN_ERRORS[level]
  const top = winChance(lines[0])
  const options = lines.map((l) => ({ uci: l.pv[0], loss: Math.max(0, top - winChance(l)) }))

  if (lastMove?.captured && random() < style.recapture) {
    const back = options.find((o) => o.uci.slice(2, 4) === lastMove.to && o.loss < style.errorMin)
    if (back) return back.uci
  }

  const sane = options.filter((o) => o.loss < 3 || !dropsQueen(fen, o.uci))
  if (random() < style.errorRate) {
    const wrong = sane.filter((o) => o.loss >= style.errorMin && o.loss <= style.errorMax)
    // Smaller errors are likelier than big ones.
    if (wrong.length) return weighted(wrong, (o) => 1 / Math.sqrt(o.loss), random).uci
  }
  const fine = sane.filter((o) => o.loss < style.errorMin)
  return weighted(fine.length ? fine : options.slice(0, 1), (o) => Math.exp(-o.loss / style.sloppiness), random).uci
}

/** True when the move lets the queen be taken for clearly less than she is worth. */
export function dropsQueen(fen: string, uci: string): boolean {
  const played = play(fen, uci)
  if (!played) return false
  const me = turnOf(fen)
  const after = Board.fromFen(played.after)
  const queen = after.cells.findIndex((p) => p?.color === me && p.type === 'q')
  if (queen < 0) return false
  const gained = played.move.captured ? VALUE[played.move.captured] : 0
  return after.exchange(queen, other(me)) - gained >= 4
}

function weighted<T>(items: T[], weight: (item: T) => number, random: () => number): T {
  const weights = items.map(weight)
  let pick = random() * weights.reduce((a, b) => a + b, 0)
  for (let i = 0; i < items.length; i++) if ((pick -= weights[i]) <= 0) return items[i]
  return items[items.length - 1]
}
