import { afterAll, expect, test } from 'vitest'
import { Judge } from '../src/engine/judge'
import { Engine } from '../src/engine/uci'
import { announceReply, explainCoachMove, explainMove } from '../src/explain/explain'
import { rate } from '../src/ratings/rate'
import { nodeTransport } from './engineProcess'

const FEN = 'r1bqkbnr/pppp1ppp/8/4p3/2BnP3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4'
const engine = new Engine(nodeTransport())
const judge = new Judge(engine, { multiPv: 4, targetDepth: 16, waitMs: 60000, extraMs: 60000, ponderDepth: 16, ponderMs: 60000 })
afterAll(() => engine.close())

test('Nxe5 is a Mistake because of Qg5', async () => {
  const j = await judge.judge(FEN, 'f3e5')
  const v = rate(j)
  expect(v.rating).toBe('Mistake')
  expect(j.mine.pv[1]).toBe('d8g5')
  const { text, arrows } = explainMove(j, v)
  expect(text).toBe('You win a pawn, but Black can play Qg5. The queen then attacks your knight on e5 and your pawn on g2 at the same time.')
  expect(arrows).toEqual([
    { from: 'd8', to: 'g5', kind: 'reply' },
    { from: 'g5', to: 'e5', kind: 'target' },
    { from: 'g5', to: 'g2', kind: 'target' },
  ])
  expect(announceReply('r1bqkbnr/pppp1ppp/8/4N3/2BnP3/8/PPPP1PPP/RNBQK2R b KQkq - 0 4', 'd8g5')).toBe('I play Qg5. My queen attacks your knight on e5 and your pawn on g2.')
})

test("Nxd4 is the coach's move and expects exd4", async () => {
  const best = await judge.bestMove(FEN)
  expect(best.pv.slice(0, 2)).toEqual(['f3d4', 'e5d4'])
  const tried = (await judge.judge(FEN, 'f3e5')).mine
  const { text, arrows } = explainCoachMove(FEN, best, tried)
  console.log(text)
  expect(text).toContain('exd4, you can castle')
  expect(arrows).toEqual([{ from: 'e5', to: 'd4', kind: 'reply' }])
  expect(rate(await judge.judge(FEN, 'f3d4')).rating).toBe('Best')
})
