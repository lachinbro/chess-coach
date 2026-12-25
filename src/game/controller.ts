// Runs one game. The rule behind everything here: a faded move is only an idea.
// It lives in `faded` and never touches the real game until keep() is called.

import { Chess } from 'chess.js'
import { SHOWN_DEPTH } from '../config'
import { Superseded, type Judge, type Judgement } from '../engine/judge'
import type { Line, SearchResult } from '../engine/uci'
import { announceReply, explainCoachMove, explainMove, hintFor, type Arrow } from '../explain/explain'
import type { Opponent } from '../opponent/opponent'
import { accuracy } from '../ratings/accuracy'
import { rate, winChance } from '../ratings/rate'
import { Board, VALUE, other, type Color, type PieceType } from '../rules/board'
import { PIECE_NAME, colorName, plain, play } from '../rules/position'
import { parseTypedMove } from '../rules/typedMove'
import { saveGame, type Message, type SavedGame, type Settings, type Store } from './storage'

export type Phase =
  | 'mine' // my turn, nothing on the board yet
  | 'judging' // my faded move is being looked at
  | 'faded' // my faded move, with the coach's comment
  | 'finding' // looking for the coach's move
  | 'coachFaded' // the coach's move, faded
  | 'theirs' // the coach is choosing its reply
  | 'over'

export interface View {
  phase: Phase
  /** The position to draw, faded move included. */
  fen: string
  color: Color
  settings: Settings
  faded: string | null
  highlight: { from: string; to: string } | null
  /** The coach's reply slides in. */
  slide: boolean
  arrows: Arrow[]
  chat: Message[]
  offerCoachMove: boolean
  canTakeBack: boolean
  firstMove: boolean
  /** White's winning chance, 0 to 100, for the position on the board. */
  whiteWin: number
  accuracy: Record<Color, number | null>
  /** Pieces taken so far by color, most valuable first. Kept moves only. */
  taken: Record<Color, PieceType[]>
  /** My material minus the coach's, in pawns. */
  balance: number
}

export interface Services {
  judge: Pick<Judge, 'ponder' | 'judge' | 'bestMove' | 'stop' | 'onPosition'>
  opponent: Pick<Opponent, 'move' | 'stop'>
  store: Store
  random?: () => number
  /** A piece has just landed on a square: mine, the coach's idea, or the coach's reply. */
  onPieceMoved?: (captured: boolean) => void
}

const TITLE = {
  Blunder: '?? Blunder',
  Mistake: '? Mistake',
  Miss: '× Miss',
  Good: '✓ Good',
  Best: '★ Best',
  Brilliant: '!! Brilliant',
}
const ENGINE_TIMEOUT = 25000

export class GameController {
  private game = new Chess()
  private moves: string[] = []
  private phase: Phase = 'mine'
  private faded: string | null = null
  private arrows: Arrow[] = []
  private chat: Message[] = []
  /** On each turn I have to try a move of my own before I can see the coach's. */
  private offerCoachMove = false
  private hinted = false
  private judged: Judgement | null = null
  /** My win% after my last kept move. Tells what the opponent's reply cost them. */
  private winAfterMine: number | null = null
  /** My win% in the real position, and with the faded move on the board. */
  private win = 50
  private fadedWin: number | null = null
  /** What my win% was before a move I kept without waiting for its rating. */
  private winBeforeUnrated: number | null = null
  private losses: (number | null)[] = []
  private nextId = 1
  /** Changes on every action. A result that arrives with an old ticket is ignored. */
  private ticket = 0
  private listeners = new Set<() => void>()
  private view!: View

  private constructor(
    private services: Services,
    readonly settings: Settings,
    readonly color: Color,
  ) {
    services.judge.onPosition = (result) => this.evaluated(result)
  }

  static start(services: Services, settings: Settings): GameController {
    const random = services.random ?? Math.random
    const color: Color = settings.play === 'random' ? (random() < 0.5 ? 'w' : 'b') : settings.play === 'white' ? 'w' : 'b'
    const c = new GameController(services, settings, color)
    if (color === 'w') {
      c.say("You're White, so you go first. Make a move and I'll tell you what I think before you keep it.")
      c.myTurn()
    } else {
      c.say("You're Black, so I go first. After that, make a move and I'll tell you what I think before you keep it.")
      c.theirTurn()
    }
    c.save()
    return c
  }

  static resume(services: Services, saved: SavedGame): GameController {
    const c = new GameController(services, saved.settings, saved.color)
    for (const uci of saved.moves) c.push(uci)
    c.chat = saved.chat.filter((m) => !m.thinking)
    c.losses = saved.moves.map((_, ply) => saved.losses?.[ply] ?? null)
    c.win = saved.win ?? 50
    c.nextId = Math.max(0, ...c.chat.map((m) => m.id)) + 1
    if (saved.over) c.phase = 'over'
    else if (c.game.turn() === c.color) c.myTurn()
    else c.theirTurn()
    c.changed()
    return c
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
  getView = () => this.view

  /** Legal target squares for one of my pieces, while I am free to move. */
  targets(from: string): string[] {
    if (this.phase !== 'mine') return []
    return [...new Set(this.game.moves({ verbose: true }).filter((m) => m.from === from).map((m) => m.to as string))]
  }

  /** From the board. Returns 'promotion' when a piece must be chosen first. */
  tryMove(from: string, to: string, promotion?: string): 'ok' | 'illegal' | 'promotion' {
    if (this.phase !== 'mine') return 'illegal'
    const found = this.game.moves({ verbose: true }).filter((m) => m.from === from && m.to === to)
    if (!found.length) return 'illegal'
    if (found[0].promotion && !promotion) return 'promotion'
    this.showMine(from + to + (found[0].promotion ? promotion : ''))
    return 'ok'
  }

  /** From the move box. Says what is wrong when it isn't a move. */
  typeMove(text: string): { from: string; to: string } | null {
    if (!text.trim() || this.phase === 'over') return null
    if (this.phase === 'theirs') {
      this.tell(text, "It's my turn. One moment, please.")
      return null
    }
    if (this.phase !== 'mine') {
      this.tell(text, 'There is already a move on the board. Tap Keep Move or Make New Move first.')
      return null
    }
    const typed = parseTypedMove(text, this.game.fen())
    if (typed.kind === 'move') this.showMine(typed.uci)
    else if (typed.kind === 'promotion') return { from: typed.from, to: typed.to }
    else this.tell(text, typed.text)
    return null
  }

  private async showMine(uci: string) {
    const ticket = ++this.ticket
    const fen = this.game.fen()
    const played = play(fen, uci)!
    this.faded = uci
    this.arrows = []
    this.hinted = false
    this.judged = null
    this.phase = 'judging'
    this.chat = [...this.chat, { id: this.nextId++, who: 'me', text: played.san }]
    this.services.onPieceMoved?.(!!played.move.captured)
    this.think()
    try {
      const judged = await inTime(this.services.judge.judge(fen, uci))
      if (ticket !== this.ticket) return
      this.judged = judged
      this.fadedWin = winChance(judged.mine)
      const verdict = rate(judged, this.winAfterMine === null ? 0 : winChance(judged.best) - this.winAfterMine)
      const { text, arrows } = explainMove(judged, verdict, this.lastMove())
      const isGood = ['Good', 'Best', 'Brilliant'].includes(verdict.rating)
      this.arrows = arrows
      this.phase = 'faded'
      this.say(isGood && !this.settings.explainGood ? '' : text, { rating: verdict.rating, title: TITLE[verdict.rating] })
      // Keep looking, so the coach's move is ready if it's asked for.
      this.services.judge.ponder(fen)
    } catch (error) {
      this.failed(error, ticket, () => (this.phase = 'faded'))
    }
  }

  keep() {
    if (!this.faded || !['judging', 'faded', 'coachFaded'].includes(this.phase)) return
    this.ticket++
    this.services.judge.stop()
    const kept = this.faded
    const line = this.phase === 'coachFaded' ? this.coachLine : this.judged?.mine
    const best = this.judged ? winChance(this.judged.best) : null
    this.winAfterMine = line ? winChance(line) : null
    this.winBeforeUnrated = line ? null : this.win
    this.push(kept)
    if (this.winAfterMine !== null) {
      this.win = this.winAfterMine
      this.losses[this.moves.length - 1] = best === null ? 0 : Math.max(0, best - this.winAfterMine)
    }
    this.clearIdea()
    this.stopThinking()
    if (!this.finishIfOver()) this.theirTurn()
    this.save()
  }

  makeNewMove() {
    if (!this.faded) return
    const { move } = play(this.game.fen(), this.faded)!
    this.clearIdea()
    this.stopThinking()
    this.say(`Your ${PIECE_NAME[move.piece]} is back on ${move.from}. What would you like to play instead?`)
    this.offerCoachMove = true
    this.myTurn()
  }

  private coachLine: Line | null = null

  async coachMove() {
    if (!['judging', 'faded'].includes(this.phase) && !(this.phase === 'mine' && this.offerCoachMove)) return
    const fen = this.game.fen()
    const ticket = ++this.ticket
    const tried = this.judged?.fen === fen ? this.judged.mine : undefined
    const hintOnly = this.settings.hintFirst && !this.hinted
    this.offerCoachMove = true
    this.faded = null
    this.fadedWin = null
    this.arrows = []
    this.phase = 'finding'
    this.think()
    try {
      const line = await inTime(this.services.judge.bestMove(fen))
      if (ticket !== this.ticket) return
      if (hintOnly) {
        this.hinted = true
        this.offerCoachMove = true
        this.phase = 'mine'
        this.say(hintFor(fen, line.pv[0]))
        this.services.judge.ponder(fen)
        return
      }
      const { text, arrows } = explainCoachMove(fen, line, tried, this.lastMove())
      this.coachLine = line
      this.judged = null
      this.fadedWin = winChance(line)
      this.faded = line.pv[0]
      this.arrows = arrows
      this.phase = 'coachFaded'
      this.services.onPieceMoved?.(!!play(fen, line.pv[0])!.move.captured)
      this.say(text, { title: `Coach's move: ${plain(play(fen, line.pv[0])!.san)}` })
    } catch (error) {
      this.failed(error, ticket, () => this.myTurn())
    }
  }

  /** Undoes my last kept move together with the coach's reply. */
  takeBack() {
    if (!this.canTakeBack()) return
    const [mine, reply] = this.game.history().slice(-2)
    this.game.undo()
    this.game.undo()
    this.moves = this.moves.slice(0, -2)
    this.losses = this.losses.slice(0, -2)
    this.winAfterMine = null
    this.say(`Your move ${mine} and my reply ${reply} are taken back. What would you like to play instead?`)
    this.offerCoachMove = false
    this.myTurn()
    this.save()
  }

  resign() {
    if (this.phase === 'over') return
    this.leave()
    this.clearIdea()
    this.stopThinking()
    this.phase = 'over'
    this.say("You resigned, so I win this one. Good game. Want to play again?")
    this.save()
  }

  /** Stops all engine work. The saved game stays as it was at the last kept move. */
  leave() {
    this.ticket++
    this.services.judge.stop()
    this.services.opponent.stop()
  }

  private async theirTurn() {
    const ticket = ++this.ticket
    this.phase = 'theirs'
    this.offerCoachMove = false
    this.think()
    const fen = this.game.fen()
    this.services.judge.ponder(fen)
    try {
      const [uci] = await Promise.all([
        inTime(this.services.opponent.move(fen, this.settings.level, this.lastMove())),
        new Promise((r) => setTimeout(r, this.moves.length ? 350 : 700)),
      ])
      if (ticket !== this.ticket) return
      if (!uci) throw new Error('The engine returned no move')
      const text = announceReply(fen, uci)
      this.push(uci)
      this.services.onPieceMoved?.(!!this.lastMove()?.captured)
      this.stopThinking()
      if (this.finishIfOver(text)) return this.save()
      this.say(`${text} ${this.moves.length === 1 ? "What's your move?" : "What's your next move?"}`)
      this.myTurn()
      this.save()
    } catch (error) {
      this.failed(error, ticket, () => undefined)
    }
  }

  private myTurn() {
    this.ticket++
    this.phase = 'mine'
    this.judged = null
    this.services.judge.ponder(this.game.fen())
    this.changed()
  }

  private finishIfOver(before = ''): boolean {
    if (!this.game.isGameOver()) return false
    this.phase = 'over'
    this.services.judge.stop()
    this.win = !this.game.isCheckmate() ? 50 : this.game.turn() === this.color ? 0 : 100
    if (this.game.isCheckmate()) this.losses[this.moves.length - 1] = 0
    let text: string
    if (this.game.isCheckmate()) {
      text = this.game.turn() === this.color ? `${before} I win this one. Good game!` : 'Checkmate! You win. Well played.'
    } else {
      const why = this.game.isStalemate()
        ? `Stalemate. ${colorName(this.game.turn())} has no legal move and isn't in check, so it's a draw.`
        : this.game.isInsufficientMaterial()
          ? "It's a draw. There aren't enough pieces left to give checkmate."
          : this.game.isThreefoldRepetition()
            ? "It's a draw. The same position has come up three times."
            : "It's a draw. There have been 50 moves in a row without a capture or a pawn move."
      text = `${before} ${why}`
    }
    this.say(text.trim())
    return true
  }

  private push(uci: string) {
    this.game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
    this.moves = [...this.moves, uci]
    this.losses = [...this.losses, null]
  }

  /** News from the judge about the real position. Moves the evaluation bar and settles what the last move cost. */
  private evaluated({ fen, depth, lines }: SearchResult) {
    if (depth < SHOWN_DEPTH || fen !== this.game.fen() || this.phase === 'over') return
    const chance = winChance(lines[0])
    const mine = this.game.turn() === this.color ? chance : 100 - chance
    const last = this.moves.length - 1
    if (this.phase === 'theirs') {
      // Only needed when I kept my move before it was rated.
      if (this.winBeforeUnrated === null) return
      this.winAfterMine = mine
      this.losses[last] = Math.max(0, this.winBeforeUnrated - mine)
    } else if (this.winAfterMine !== null && last >= 0) {
      this.losses[last] = Math.max(0, mine - this.winAfterMine)
    }
    this.win = mine
    this.changed()
    if (this.phase === 'mine') this.save()
  }

  private lastMove() {
    const last = this.game.history({ verbose: true }).at(-1)
    return last && { to: last.to as string, captured: !!last.captured }
  }

  private canTakeBack() {
    return this.settings.takeBacks && this.phase === 'mine' && this.moves.length >= (this.color === 'w' ? 2 : 3)
  }

  private clearIdea() {
    this.faded = null
    this.fadedWin = null
    this.arrows = []
    this.hinted = false
    this.judged = null
    this.coachLine = null
  }

  private tell(mine: string, answer: string) {
    this.chat = [...this.chat, { id: this.nextId++, who: 'me', text: mine.trim() }]
    this.say(answer)
  }

  private say(text: string, extra: Partial<Message> = {}) {
    this.stopThinking()
    this.chat = [...this.chat, { id: this.nextId++, who: 'coach', text, ...extra }]
    this.changed()
  }

  private think() {
    this.stopThinking()
    this.chat = [...this.chat, { id: this.nextId++, who: 'coach', text: 'Coach is thinking...', thinking: true }]
    this.changed()
  }

  private stopThinking() {
    this.chat = this.chat.filter((m) => !m.thinking)
  }

  private failed(error: unknown, ticket: number, recover: () => void) {
    if (ticket !== this.ticket || error instanceof Superseded) return
    console.error(error)
    recover()
    this.say("Sorry, the chess engine didn't answer. Close the app and open it again. Your game is saved.")
  }

  private save() {
    const chat = this.chat.filter((m) => !m.thinking).slice(-200)
    saveGame(this.services.store, { settings: this.settings, color: this.color, moves: this.moves, chat, over: this.phase === 'over', losses: this.losses, win: this.win })
  }

  private changed() {
    const real = this.game.fen()
    const last = this.moves.at(-1)
    const shown = this.faded ?? last
    const win = this.fadedWin ?? this.win
    const board = Board.fromFen(real)
    const taken: Record<Color, PieceType[]> = { w: [], b: [] }
    for (const m of this.game.history({ verbose: true })) if (m.captured) taken[other(m.color)].push(m.captured)
    for (const list of Object.values(taken)) list.sort((a, b) => VALUE[b] - VALUE[a] || a.localeCompare(b))
    this.view = {
      phase: this.phase,
      fen: this.faded ? play(real, this.faded)!.after : real,
      color: this.color,
      settings: this.settings,
      faded: this.faded,
      highlight: shown ? { from: shown.slice(0, 2), to: shown.slice(2, 4) } : null,
      slide: !this.faded && this.game.turn() === this.color,
      arrows: this.settings.showThreats && this.faded ? this.arrows : [],
      chat: this.chat,
      offerCoachMove: this.offerCoachMove,
      canTakeBack: this.canTakeBack(),
      firstMove: this.moves.length < 2,
      whiteWin: this.color === 'w' ? win : 100 - win,
      accuracy: { w: accuracy(this.losses, 'w'), b: accuracy(this.losses, 'b') },
      taken,
      balance: board.material(this.color) - board.material(other(this.color)),
    }
    this.listeners.forEach((l) => l())
  }
}

function inTime<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error('The engine took too long')), ENGINE_TIMEOUT)))
  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}
