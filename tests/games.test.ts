import { Chess } from 'chess.js'
import { afterAll, expect, test } from 'vitest'
import { LEVELS, type Level } from '../src/config'
import { Judge } from '../src/engine/judge'
import { Engine } from '../src/engine/uci'
import { GameController, type Services } from '../src/game/controller'
import { DEFAULTS, loadGame } from '../src/game/storage'
import { chooseHuman, dropsQueen, Opponent } from '../src/opponent/opponent'
import { winChance } from '../src/ratings/rate'
import { nodeTransport } from './engineProcess'

const engines: Engine[] = []
const engine = () => {
  const e = new Engine(nodeTransport())
  engines.push(e)
  return e
}
afterAll(() => engines.forEach((e) => e.close()))

const LIMITS = { multiPv: 4, targetDepth: 8, waitMs: 1000, extraMs: 1000, ponderDepth: 9, ponderMs: 2000 }

async function wholeGame(level: Level, play: 'white' | 'black') {
  const data = new Map<string, string>()
  const store = { get: (k: string) => data.get(k) ?? null, set: (k: string, v: string) => void data.set(k, v) }
  const services: Services = { judge: new Judge(engine(), LIMITS), opponent: new Opponent(engine()), store }
  const g = GameController.start(services, { ...DEFAULTS, level, play })
  const until = async (...phases: string[]) => {
    while (!phases.includes(g.getView().phase)) await new Promise((r) => setTimeout(r, 10))
  }
  for (let turn = 0; turn < 250; turn++) {
    await until('mine', 'over')
    if (g.getView().phase === 'over') break
    const real = g.getView().fen
    // Now and then try something else first, and put it back.
    if (turn % 4 === 1) {
      const m = new Chess(real).moves({ verbose: true }).at(-1)!
      g.tryMove(m.from, m.to, m.promotion)
      if (turn % 8 === 1) await until('faded')
      g.makeNewMove()
      expect(g.getView().fen).toBe(real)
    }
    const own = new Chess(real).moves({ verbose: true })[0]
    g.tryMove(own.from, own.to, own.promotion)
    await g.coachMove()
    await until('coachFaded')
    g.keep()
  }
  const saved = loadGame(store)!
  const replay = new Chess()
  for (const uci of saved.moves) replay.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
  expect(g.getView().phase).toBe('over')
  expect(replay.isGameOver()).toBe(true)
  expect(g.getView().chat.some((m) => m.text.startsWith('Sorry'))).toBe(false)
  return `${level} me as ${play}: ${saved.moves.length} half-moves, ${g.getView().chat.at(-1)!.text}`
}

test('whole games as White and as Black at 1000, 1400 and 2000', { timeout: 900000 }, async () => {
  const games = ([1000, 1400, 2000] as const).flatMap((l) => [wholeGame(l, 'white'), wholeGame(l, 'black')])
  for (const line of await Promise.all(games)) console.log(line)
})

test('lower levels err more, and still look human', { timeout: 900000 }, async () => {
  // The same middlegame positions for every level.
  const e = engine()
  const fens: { fen: string; last: { to: string; captured: boolean } }[] = []
  let seed = 7
  const random = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296
  while (fens.length < 240) {
    const c = new Chess()
    for (let ply = 0; ply < 60 && !c.isGameOver(); ply++) {
      const { lines } = await e.search({ fen: c.fen(), multiPv: 8, depth: 5 })
      const uci = chooseHuman(c.fen(), lines, 1200, random)
      const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
      if (ply > 7 && ply % 3 === 0 && !c.isGameOver()) fens.push({ fen: c.fen(), last: { to: m.to, captured: !!m.captured } })
    }
  }
  const average: Record<number, number> = {}
  const opponents = LEVELS.map((level) => ({ level, o: new Opponent(engine(), random) }))
  await Promise.all(
    opponents.map(async ({ level, o }) => {
      const check = engine()
      let total = 0
      let queens = 0
      for (const { fen, last } of fens) {
        const uci = (await o.move(fen, level, last))!
        const best = winChance((await check.search({ fen, depth: 10 })).lines[0])
        const mine = winChance((await check.search({ fen, depth: 10, only: [uci] })).lines[0])
        total += Math.max(0, best - mine)
        if (dropsQueen(fen, uci) && best - mine > 10) queens++
      }
      average[level] = total / fens.length
      console.log(`${level}: average loss ${average[level].toFixed(1)}, queen given away ${queens} times in ${fens.length}`)
      expect(queens).toBeLessThanOrEqual(fens.length * 0.02)
    }),
  )
  // Neighbors are too close for one sample to separate, so compare a few steps apart.
  expect(average[1000]).toBeGreaterThan(average[1200])
  expect(average[1100]).toBeGreaterThan(average[1300])
  expect((average[1200] + average[1300]) / 2).toBeGreaterThan((average[1400] + average[1600]) / 2)
  expect(average[1400]).toBeGreaterThan(average[2000])
})
