import { describe, expect, test } from 'vitest'
import type { Judgement } from '../src/engine/judge'
import { materialOffered, rate, winChance } from '../src/ratings/rate'

const FEN = 'r1bqkbnr/pppp1ppp/8/4p3/2BnP3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4'
/** Centipawns that give this win chance. */
const cpFor = (win: number) => -Math.log(100 / win - 1) / 0.00368208
const judged = (best: number, mine: number, fen = FEN, move = 'a2a3'): Judgement => ({
  fen,
  best: { pv: ['f3d4'], cp: cpFor(best) },
  mine: { pv: [move], cp: cpFor(mine) },
})

test('win chance', () => {
  expect(winChance({ cp: 0 })).toBe(50)
  expect(winChance({ cp: 110 })).toBeCloseTo(59.99, 1)
  expect(winChance({ cp: -50 })).toBeCloseTo(45.41, 1)
  expect(winChance({ mate: 3 })).toBe(100)
  expect(winChance({ mate: -1 })).toBe(0)
})

describe('thresholds', () => {
  test.each([
    [60, 58.1, 'Best'],
    [60, 57.9, 'Good'],
    [60, 50.1, 'Good'],
    [60, 49.9, 'Mistake'],
    [60, 40.1, 'Mistake'],
    [60, 39.9, 'Blunder'],
  ])('%d to %d is %s', (best, mine, rating) => expect(rate(judged(best, mine)).rating).toBe(rating))
  test("the engine's top move is Best", () => expect(rate({ fen: FEN, best: { pv: ['f3d4'], cp: 100 }, mine: { pv: ['f3d4'], cp: 100 } }).rating).toBe('Best'))
  test('losing a forced mate to an even game is a Blunder', () =>
    expect(rate({ fen: FEN, best: { pv: ['f3d4'], mate: 2 }, mine: { pv: ['a2a3'], cp: 0 } }).rating).toBe('Blunder'))
})

describe('Miss', () => {
  test('a chance let go while still fine', () => expect(rate(judged(80, 55), 15).rating).toBe('Miss'))
  test('not when the opponent did nothing wrong', () => expect(rate(judged(80, 55), 9).rating).toBe('Blunder'))
  test('not when I end up in trouble', () => expect(rate(judged(80, 49), 15).rating).toBe('Blunder'))
})

describe('Brilliant', () => {
  // Morphy's 16.Qb8+ Nxb8 17.Rd8#
  const morphy = '4kb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4 w k - 1 16'
  const line = { pv: ['b3b8', 'd7b8', 'd1d8'], mate: 2 }
  test('a sound queen sacrifice', () => {
    expect(materialOffered(morphy, 'b3b8')).toBe(9)
    expect(rate({ fen: morphy, best: line, mine: line, second: { pv: ['b3b7'], cp: 300 } }).rating).toBe('Brilliant')
  })
  test('not when already winning easily', () => expect(rate({ fen: morphy, best: line, mine: line, second: { pv: ['b3b7'], cp: 900 } }).rating).toBe('Best'))
  test('an even trade is not a sacrifice', () => expect(materialOffered(FEN, 'f3d4')).toBe(0))
})
