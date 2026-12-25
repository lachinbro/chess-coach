import { JUDGE } from '../config'
import { play } from '../rules/position'
import type { Engine, Line, SearchResult } from './uci'

/** What the engine thinks of one move, next to the best one. Both lines start with the move itself. */
export interface Judgement {
  fen: string
  mine: Line
  best: Line
  /** The engine's second choice, when there is one. */
  second?: Line
}

/** The judge: always full strength, whatever level the opponent plays at. */
export class Judge {
  private position: SearchResult | null = null
  private thinking: { fen: string; done: Promise<unknown> } | null = null

  /** Called each time a position it is looking at has been seen one step deeper. */
  onPosition?: (result: SearchResult) => void

  constructor(
    private engine: Engine,
    private limits = JUDGE,
  ) {}

  /** Starts looking at a position while the player thinks. */
  ponder(fen: string) {
    if (this.thinking?.fen === fen) return
    if (this.position?.fen !== fen) this.position = null
    else if (this.position.depth >= this.limits.ponderDepth) return
    this.engine.stop()
    const thinking = {
      fen,
      done: this.engine
        .search({
          fen,
          multiPv: this.limits.multiPv,
          depth: this.limits.ponderDepth,
          ms: this.limits.ponderMs,
          onProgress: (r) => {
            if (this.thinking !== thinking || r.depth < (this.position?.depth ?? 0)) return
            this.position = r
            this.onPosition?.(r)
          },
        })
        .then(() => {
          if (this.thinking === thinking) this.thinking = null
        }),
    }
    this.thinking = thinking
  }

  /** The best few lines, once they are deep enough to trust. */
  async candidates(fen: string): Promise<SearchResult> {
    this.ponder(fen)
    const started = Date.now()
    while (this.thinking?.fen === fen) {
      const enough = (this.position?.depth ?? 0) >= this.limits.targetDepth
      const late = Date.now() - started >= this.limits.waitMs && this.position
      if (enough || late) {
        this.engine.stop()
        await this.thinking.done
        break
      }
      await Promise.race([this.thinking.done, new Promise((r) => setTimeout(r, 40))])
    }
    if (this.position?.fen !== fen) throw new Superseded()
    return this.position
  }

  async judge(fen: string, uci: string): Promise<Judgement> {
    const { lines, depth } = await this.candidates(fen)
    let mine = lines.find((l) => l.pv[0] === uci)
    if (!mine) {
      const own = await this.engine.search({ fen, only: [uci], depth: Math.max(depth, this.limits.targetDepth), ms: this.limits.extraMs })
      mine = own.lines[0]
      if (!mine) throw new Superseded()
    }
    mine = await this.withReply(fen, mine)
    const others = lines.filter((l) => l.pv[0] !== uci)
    const best = others[0] && compare(others[0], mine) > 0 ? others[0] : mine
    return { fen, mine, best, second: best === mine ? others[0] : others[1] }
  }

  /** The coach's move, with the reply to expect. */
  async bestMove(fen: string): Promise<Line> {
    const { lines } = await this.candidates(fen)
    return this.withReply(fen, lines[0])
  }

  stop() {
    this.thinking = null
    this.engine.stop()
  }

  /** Lines are sometimes cut short. Every explanation needs at least the reply. */
  private async withReply(fen: string, line: Line): Promise<Line> {
    if (line.pv.length > 1) return line
    const played = play(fen, line.pv[0])
    if (!played) return line
    const next = await this.engine.search({ fen: played.after, depth: this.limits.targetDepth, ms: this.limits.extraMs })
    return next.lines[0] ? { ...line, pv: [line.pv[0], ...next.lines[0].pv] } : line
  }
}

/** Thrown when a newer request replaced this one. Callers ignore it. */
export class Superseded extends Error {}

const strength = (l: Line) => (l.mate === undefined ? l.cp! : l.mate > 0 ? 100000 - l.mate : -100000 - l.mate)
export const compare = (a: Line, b: Line) => strength(a) - strength(b)
