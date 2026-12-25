import { describe, expect, test } from 'vitest'
import { Superseded, type Judgement } from '../src/engine/judge'
import { GameController, type Services } from '../src/game/controller'
import { DEFAULTS, loadGame, type SavedGame, type Settings } from '../src/game/storage'
import { Chess } from 'chess.js'

/** A judge and opponent that answer only when told to. */
function setup(replies: string[] = []) {
  const data = new Map<string, string>()
  const store = { get: (k: string) => data.get(k) ?? null, set: (k: string, v: string) => void data.set(k, v) }
  const waiting: { uci: string; answer: (j?: Partial<Judgement>) => void; drop: () => void }[] = []
  const services: Services = {
    store,
    judge: {
      ponder() {},
      stop() {},
      judge: (fen, uci) =>
        new Promise((resolve, reject) =>
          waiting.push({
            uci,
            answer: (j) => {
              const c = new Chess(fen)
              c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
              const reply = c.moves({ verbose: true })[0]?.lan
              const mine = { pv: reply ? [uci, reply] : [uci], cp: 0 }
              resolve({ fen, mine, best: mine, ...j })
            },
            drop: () => reject(new Superseded()),
          }),
        ),
      bestMove: async (fen) => {
        const c = new Chess(fen)
        const m = c.moves({ verbose: true })[0]
        c.move(m)
        return { pv: [m.lan, c.moves({ verbose: true })[0].lan], cp: 10 }
      },
    },
    opponent: { stop() {}, move: async () => replies.shift() ?? null },
  }
  return { services, waiting, saved: () => loadGame(store) as SavedGame }
}
const settle = (ms = 0) => new Promise((r) => setTimeout(r, ms))
const from = (fenMoves: string[], extra: Partial<Settings> = {}, color: 'w' | 'b' = 'w'): SavedGame => ({
  settings: { ...DEFAULTS, ...extra },
  color,
  moves: fenMoves,
  chat: [],
  over: false,
})
const last = (g: GameController) => g.getView().chat.at(-1)!

describe('a faded move is only an idea', () => {
  test('nothing is saved until Keep Move', async () => {
    const { services, waiting, saved } = setup(['e7e5'])
    const g = GameController.start(services, DEFAULTS)
    expect(g.tryMove('e2', 'e4')).toBe('ok')
    waiting[0].answer()
    await settle()
    expect(g.getView().faded).toBe('e2e4')
    expect(saved().moves).toEqual([])
    g.keep()
    expect(saved().moves).toEqual(['e2e4'])
    await settle(400)
    expect(saved().moves).toEqual(['e2e4', 'e7e5'])
    expect(last(g).text).toContain("What's your next move?")
  })

  test.each([
    ['a capture', ['e2e4', 'd7d5'], 'e4', 'd5'],
    ['en passant', ['e2e4', 'a7a6', 'e4e5', 'd7d5'], 'e5', 'd6'],
    ['castling', ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5'], 'e1', 'g1'],
    ['a king move', ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5'], 'e1', 'e2'],
  ])('Make New Move restores everything after %s', (_, moves, a, b) => {
    const { services } = setup()
    const g = GameController.resume(services, from(moves))
    const before = g.getView().fen
    expect(g.tryMove(a, b)).toBe('ok')
    expect(g.getView().fen).not.toBe(before)
    g.makeNewMove()
    expect(g.getView()).toMatchObject({ fen: before, faded: null, arrows: [], phase: 'mine', offerCoachMove: true })
    expect(g.tryMove(a, b)).toBe('ok')
  })

  test('late results are ignored', async () => {
    const { services, waiting } = setup()
    const g = GameController.start(services, DEFAULTS)
    g.tryMove('e2', 'e4')
    g.makeNewMove()
    waiting[0].answer()
    await settle()
    expect(g.getView().phase).toBe('mine')
    expect(last(g).text).toBe('Your pawn is back on e2. What would you like to play instead?')
    expect(g.getView().chat.some((m) => m.rating)).toBe(false)
  })

  test("Coach's Move takes my own idea back first", async () => {
    const { services, waiting } = setup()
    const g = GameController.start(services, DEFAULTS)
    g.tryMove('e2', 'e4')
    waiting[0].answer()
    await settle()
    const asked = g.coachMove()
    expect(g.getView().faded).toBeNull()
    await asked
    expect(g.getView()).toMatchObject({ phase: 'coachFaded', faded: 'a2a3' })
    expect(last(g).title).toBe("Coach's move: a3")
  })
})

describe("the coach's move comes only after a try of my own", () => {
  const locked = async (g: GameController) => {
    expect(g.getView()).toMatchObject({ phase: 'mine', offerCoachMove: false })
    await g.coachMove()
    expect(g.getView()).toMatchObject({ phase: 'mine', faded: null })
  }
  test('at the start, after each reply and after a take-back', async () => {
    const { services } = setup(['e7e5', 'b8c6'])
    const g = GameController.start(services, DEFAULTS)
    await locked(g)
    g.tryMove('e2', 'e4')
    g.makeNewMove()
    expect(g.getView().offerCoachMove).toBe(true)
    g.tryMove('e2', 'e4')
    g.keep()
    await settle(400)
    await locked(g)
    g.tryMove('g1', 'f3')
    await g.coachMove()
    g.keep()
    await settle(400)
    await locked(g)
    g.takeBack()
    await locked(g)
  })
})

describe('switches', () => {
  test('hint first, then the move', async () => {
    const { services } = setup()
    const g = GameController.resume(services, from(['e2e4', 'e7e5'], { hintFirst: true }))
    g.tryMove('g1', 'f3')
    await g.coachMove()
    expect(g.getView()).toMatchObject({ phase: 'mine', faded: null })
    expect(last(g).text).toContain("Here's a clue")
    await g.coachMove()
    expect(g.getView().phase).toBe('coachFaded')
  })
  test('good moves show only their rating', async () => {
    const { services, waiting } = setup()
    const g = GameController.resume(services, from([], { explainGood: false }))
    g.tryMove('e2', 'e4')
    waiting[0].answer()
    await settle()
    expect(last(g)).toMatchObject({ rating: 'Best', text: '' })
  })
  test('threats off hides arrows', async () => {
    const { services } = setup()
    const g = GameController.resume(services, from([], { showThreats: false }))
    g.tryMove('e2', 'e4')
    await g.coachMove()
    expect(g.getView().phase).toBe('coachFaded')
    expect(g.getView().arrows).toEqual([])
  })
  test('take back undoes my move and the reply', () => {
    const { services, saved } = setup()
    const g = GameController.resume(services, from(['e2e4', 'e7e5', 'g1f3', 'b8c6']))
    g.takeBack()
    expect(saved().moves).toEqual(['e2e4', 'e7e5'])
    expect(last(g).text).toBe('Your move Nf3 and my reply Nc6 are taken back. What would you like to play instead?')
    g.takeBack()
    expect(g.getView().canTakeBack).toBe(false)
  })
  test("as Black, the coach's first move can't be taken back", () => {
    const { services } = setup()
    expect(GameController.resume(services, from(['e2e4'], {}, 'b')).getView().canTakeBack).toBe(false)
    expect(GameController.resume(services, from(['e2e4', 'e7e5', 'g1f3'], {}, 'b')).getView().canTakeBack).toBe(true)
    expect(GameController.resume(services, from(['e2e4', 'e7e5'], { takeBacks: false })).getView().canTakeBack).toBe(false)
  })
})

describe('the end of the game', () => {
  test('I give checkmate', () => {
    const { services, saved } = setup()
    const g = GameController.resume(services, from(['e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4', 'g8f6']))
    g.tryMove('h5', 'f7')
    g.keep()
    expect(g.getView().phase).toBe('over')
    expect(last(g).text).toBe('Checkmate! You win. Well played.')
    expect(saved().over).toBe(true)
  })
  test('the coach gives checkmate', async () => {
    const { services } = setup(['d8h4'])
    const g = GameController.resume(services, from(['f2f3', 'e7e5']))
    g.tryMove('g2', 'g4')
    g.keep()
    await settle(400)
    expect(last(g).text).toBe("I play Qh4. That's checkmate. I win this one. Good game!")
  })
  test('threefold repetition', async () => {
    const { services } = setup(['f6g8'])
    const g = GameController.resume(services, from(['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6']))
    g.tryMove('f3', 'g1')
    g.keep()
    await settle(400)
    expect(last(g).text).toContain('The same position has come up three times.')
  })
  test('resigning', () => {
    const { services } = setup()
    const g = GameController.start(services, DEFAULTS)
    g.tryMove('e2', 'e4')
    g.resign()
    expect(g.getView()).toMatchObject({ phase: 'over', faded: null })
  })
})

test('playing Black, the coach moves first', async () => {
  const { services } = setup(['e2e4'])
  const g = GameController.start(services, { ...DEFAULTS, play: 'black' })
  expect(g.getView().phase).toBe('theirs')
  await settle(750)
  expect(g.getView()).toMatchObject({ phase: 'mine', color: 'b' })
  expect(last(g).text).toBe("I play e4. What's your move?")
})

test('a closed app picks up at the last kept move', () => {
  const { services, saved } = setup()
  const g = GameController.resume(services, from(['e2e4', 'e7e5']))
  g.tryMove('g1', 'f3')
  g.keep()
  const again = GameController.resume(services, saved())
  expect(again.getView().fen).toBe(new Chess('rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2').fen())
  expect(again.getView().phase).toBe('theirs')
})

describe('evaluation, accuracy and taken pieces', () => {
  const deep = (fen: string, cp: number) => ({ fen, depth: 12, lines: [{ pv: ['a2a3'], cp }] })

  test('a rated move and the reply each count for their own side', async () => {
    const { services, waiting, saved } = setup(['e7e5'])
    const g = GameController.start(services, DEFAULTS)
    expect(g.getView()).toMatchObject({ whiteWin: 50, accuracy: { w: null, b: null } })
    g.tryMove('e2', 'e4')
    waiting[0].answer({ best: { pv: ['d2d4'], cp: 100 }, mine: { pv: ['e2e4', 'e7e5'], cp: 0 } })
    await settle()
    expect(g.getView().accuracy.w).toBeNull()
    g.keep()
    const mine = g.getView().accuracy.w!
    expect(mine).toBeGreaterThan(60)
    expect(mine).toBeLessThan(75)
    await settle(400)
    services.judge.onPosition!(deep(g.getView().fen, 300))
    expect(g.getView().whiteWin).toBeGreaterThan(70)
    expect(g.getView().accuracy.b).toBeLessThan(50)
    expect(g.getView().accuracy.w).toBe(mine)
    expect(GameController.resume(services, saved()).getView().accuracy).toEqual(g.getView().accuracy)
  })
  test('a move kept before its rating is counted once the judge has looked', () => {
    const { services } = setup()
    const g = GameController.start(services, DEFAULTS)
    g.tryMove('e2', 'e4')
    g.keep()
    expect(g.getView().accuracy.w).toBeNull()
    // Black to move and 100 ahead, so I am behind.
    services.judge.onPosition!(deep(g.getView().fen, 100))
    expect(g.getView().whiteWin).toBeLessThan(50)
    expect(g.getView().accuracy.w).toBeLessThan(75)
  })
  test('news about another position, or too shallow, is ignored', () => {
    const { services } = setup()
    const g = GameController.start(services, DEFAULTS)
    services.judge.onPosition!(deep('8/8/8/8/8/8/8/K1k5 w - - 0 1', 900))
    services.judge.onPosition!({ ...deep(g.getView().fen, 900), depth: 4 })
    expect(g.getView().whiteWin).toBe(50)
  })
  test('taken pieces and balance follow kept moves and take-backs', () => {
    const { services } = setup()
    const moves = ['e2e4', 'd7d5', 'e4d5', 'd8d5', 'b1c3', 'd5a5', 'c3b5', 'a5b5', 'f1b5', 'c7c6']
    const g = GameController.resume(services, from(moves))
    expect(g.getView()).toMatchObject({ taken: { w: ['n', 'p'], b: ['q', 'p'] }, balance: 6 })
    g.tryMove('b5', 'c6')
    expect(g.getView().balance).toBe(6)
    g.makeNewMove()
    g.takeBack()
    expect(g.getView()).toMatchObject({ taken: { w: ['n', 'p'], b: ['p'] }, balance: -3 })
    expect(GameController.resume(services, from(moves.slice(0, 9), {}, 'b')).getView().balance).toBe(-6)
  })
  test('accuracy goes back with a take-back', () => {
    const { services } = setup()
    const g = GameController.resume(services, { ...from(['e2e4', 'e7e5', 'g1f3', 'b8c6']), losses: [0, 0, 30, 30] })
    expect(g.getView().accuracy.w).toBeLessThan(70)
    g.takeBack()
    expect(g.getView().accuracy.w).toBeCloseTo(100, 2)
    expect(g.getView().accuracy.b).toBeCloseTo(100, 2)
  })
})

test('a sound for every piece that lands, and none for putting one back or keeping it', async () => {
  const { services } = setup(['d8d5'])
  const heard: boolean[] = []
  services.onPieceMoved = (captured) => void heard.push(captured)
  const g = GameController.resume(services, from(['e2e4', 'd7d5']))
  g.tryMove('g1', 'f3')
  g.makeNewMove()
  g.tryMove('e4', 'd5')
  expect(heard).toEqual([false, true])
  g.keep()
  expect(heard).toHaveLength(2)
  await settle(400)
  expect(heard).toEqual([false, true, true])
})

test('typing and the board do the same thing', () => {
  const { services } = setup()
  const a = GameController.resume(services, from(['e2e4', 'e7e5']))
  const b = GameController.resume(services, from(['e2e4', 'e7e5']))
  a.typeMove('knight to f3')
  b.tryMove('g1', 'f3')
  expect({ ...a.getView(), chat: a.getView().chat.map((m) => m.text) }).toEqual({ ...b.getView(), chat: b.getView().chat.map((m) => m.text) })
})
