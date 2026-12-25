// Every claim in every comment is checked with chess.js, which the explanations' own board code does not use.
import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js'
import { writeFileSync } from 'node:fs'
import { afterAll, expect, test } from 'vitest'
import { Judge } from '../src/engine/judge'
import { Engine } from '../src/engine/uci'
import { announceReply, explainCoachMove, explainMove, hintFor } from '../src/explain/explain'
import { chooseHuman } from '../src/opponent/opponent'
import { rate } from '../src/ratings/rate'
import { nodeTransport } from './engineProcess'

const engine = new Engine(nodeTransport())
const judge = new Judge(engine, { multiPv: 4, targetDepth: 12, waitMs: 60000, extraMs: 60000, ponderDepth: 12, ponderMs: 60000 })
const report: string[] = []
const counts: Record<string, number> = {}
afterAll(() => {
  engine.close()
  writeFileSync('tests/explanations-report.txt', JSON.stringify(counts) + '\n' + report.join('\n'))
})

function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }
}

/** Tactical and special positions, on top of the ones taken from games below. */
const SPECIAL = [
  'r1bqkbnr/pppp1ppp/8/4p3/2BnP3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4',
  'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4', // mate in one
  '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', // back rank
  '3r2k1/5ppp/8/8/8/8/3R1PPP/6K1 w - - 0 1', // my own back rank
  '4kb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4 w k - 1 16', // queen sacrifice
  'r3k2r/ppp2ppp/8/3N4/8/8/PPP2PPP/R3K2R w KQkq - 0 1', // knight fork
  '4k3/8/8/3q4/8/8/8/R3K2B w Q - 0 1', // hanging queen
  '4k3/4r3/8/8/8/8/4R3/R3K3 w Q - 0 1', // pins on the e-file
  '8/P6k/8/8/8/8/7K/8 w - - 0 1', // promotion
  '8/8/1k6/8/3P4/8/5K2/8 w - - 0 1', // passed pawn
  'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2', // fool's mate for Black
  'r2qkbnr/ppp2ppp/2np4/4p3/2B1P1b1/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 0 5', // Legal's trap
  '7k/8/8/8/8/5q2/8/7K w - - 0 1', // hardly any moves
]

/** Positions from quick, human-looking games with a fixed seed. */
async function fromGames(): Promise<string[]> {
  const out: string[] = []
  for (let g = 0; g < 6; g++) {
    const random = seeded(g + 1)
    const chess = new Chess()
    for (let ply = 0; ply < 70 && !chess.isGameOver(); ply++) {
      const { lines } = await engine.search({ fen: chess.fen(), multiPv: 12, depth: 5 })
      const uci = chooseHuman(chess.fen(), lines, 1000, random)
      chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
      if (ply % 6 === g && !chess.isGameOver()) out.push(chess.fen())
    }
  }
  return out
}

const TYPE: Record<string, PieceSymbol> = { pawn: 'p', knight: 'n', bishop: 'b', rook: 'r', queen: 'q', king: 'k' }
const P = '(pawn|knight|bishop|rook|queen|king)'

/** Checks each sentence. `me` is whoever "your" refers to. Boards: before my move, after it, after the reply. */
function check(text: string, boards: Chess[], me: Color) {
  const opp: Color = me === 'w' ? 'b' : 'w'
  const owner = (word: string): Color | null => (/^your$/i.test(word) ? me : /'s$/.test(word) ? opp : null)
  const seen = (sq: string, type: string, color: Color | null) =>
    boards.some((b) => {
      const p = b.get(sq as Square)
      return p && p.type === TYPE[type] && (!color || p.color === color)
    })
  const now = boards.at(-1)!

  // Every "<whose> <piece> on <square>" really stands there.
  for (const [all, who, type, sq] of text.matchAll(new RegExp(`(\\b[Yy]our|White's|Black's|[Tt]he|[Mm]y) ${P} on ([a-h][1-8])`, 'g'))) {
    expect(seen(sq, type, owner(who)), `"${all}" in: ${text}`).toBe(true)
  }
  // "The queen (then) attacks your A on x (and your B on y)."
  for (const m of text.matchAll(new RegExp(`(The|My|Your) ${P}(?: then)? (?:gives check and )?attacks (your|White's|Black's) ${P} on ([a-h][1-8])(?: and (?:your|White's|Black's) ${P} on ([a-h][1-8]))?`, 'g'))) {
    const attackerColor = m[1] === 'Your' ? me : opp
    const board = m[1] === 'Your' ? boards[1] : now
    for (const sq of [m[5], m[7]].filter(Boolean)) {
      const from = board.attackers(sq as Square, attackerColor)
      expect(from.some((s) => board.get(s)!.type === TYPE[m[2]]), `attack on ${sq} in: ${text}`).toBe(true)
    }
  }
  // Pins: take the pinned piece away and the piece behind it is attacked.
  for (const m of text.matchAll(new RegExp(`(The|My|Your) ${P}(?: then)? pins (?:your|White's|Black's) ${P} on ([a-h][1-8]) to (?:your|White's|Black's) ${P}`, 'g'))) {
    const attackerColor = m[1] === 'Your' ? me : opp
    const board = new Chess((m[1] === 'Your' ? boards[1] : now).fen())
    const victim = attackerColor === 'w' ? 'b' : 'w'
    board.remove(m[4] as Square)
    const behind = board.board().flat().filter((p) => p?.color === victim && p.type === TYPE[m[5]])
    expect(behind.some((p) => board.attackers(p!.square, attackerColor).length > 0), `pin in: ${text}`).toBe(true)
  }
  if (/Nothing is protecting it/.test(text)) {
    const sq = now.history({ verbose: true }).at(-1)?.to ?? lastTo(boards)
    expect(boards[1].attackers(sq as Square, me), text).toEqual([])
  }
  if (/give(s)? check/.test(text) && !/Can it/.test(text)) expect(boards.slice(1).some((b) => b.inCheck()), text).toBe(true)
  if (/that's checkmate|That's checkmate/.test(text)) expect(now.isCheckmate(), text).toBe(true)
  const threat = /That threatens (\S+), which would be checkmate/.exec(text)
  if (threat) {
    const mates = boards.slice(1).some((b) => {
      const parts = b.fen().split(' ')
      parts[1] = parts[1] === 'w' ? 'b' : 'w'
      parts[3] = '-'
      try {
        const c = new Chess(parts.join(' '))
        c.move(threat[1])
        return c.isCheckmate()
      } catch {
        return false
      }
    })
    expect(mates, text).toBe(true)
  }
  for (const [, type, sq] of text.matchAll(new RegExp(`Your ${P} helps control ([a-h][1-8])`, 'g'))) {
    expect(boards[1].attackers(sq as Square, me).some((s) => boards[1].get(s)!.type === TYPE[type]), text).toBe(true)
  }
  const stopped = /This stops (\S+), which would have been checkmate/.exec(text)
  if (stopped) expect(boards[1].moves().some((m) => m.endsWith('#')), text).toBe(false)
  if (/out of check/.test(text)) expect(boards[0].inCheck(), text).toBe(true)
  if (/open ([a-h])-file/.test(text)) {
    const file = /open ([a-h])-file/.exec(text)![1]
    expect(boards[1].board().flat().some((p) => p?.type === 'p' && p.square[0] === file), text).toBe(false)
  }
  if (/you can castle/.test(text)) expect(now.moves().some((m) => m.startsWith('O-O')), text).toBe(true)
  const has = /You have a piece out already, and (White|Black) has none/.test(text)
  if (has) expect(now.board().flat().filter((p) => p?.color === opp && p.type !== 'p').every((p) => p!.square[1] === (opp === 'w' ? '1' : '8')), text).toBe(true)
}

const lastTo = (boards: Chess[]) => boards[2].board().flat().find((p) => p && boards[1].get(p.square)?.color !== p.color)!.square

function shape(text: string) {
  expect(text.split(/\s+/).length, text).toBeLessThanOrEqual(40)
  expect(text.length).toBeGreaterThan(0)
  expect(text, 'no engine scores').not.toMatch(/[-+]?\d+\.\d|centipawn|%|undefined|null|NaN/)
  expect(text.match(/[.!?](\s|$)/g)!.length, text).toBeLessThanOrEqual(3)
}

const play = (fen: string, ...moves: (string | undefined)[]) => {
  const boards = [new Chess(fen)]
  for (const uci of moves) {
    if (!uci) break
    const next = new Chess(boards.at(-1)!.fen())
    next.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
    boards.push(next)
  }
  return boards
}

test('every comment is true for its position', { timeout: 600000 }, async () => {
  const fens = [...SPECIAL, ...(await fromGames())]
  expect(fens.length).toBeGreaterThanOrEqual(30)
  const random = seeded(99)

  for (const fen of fens) {
    const start = new Chess(fen)
    const me = start.turn()
    const legal = start.moves({ verbose: true }).map((m) => m.lan as string)
    const best = await judge.bestMove(fen)
    const tries = new Set([best.pv[0], ...Array.from({ length: 4 }, () => legal[Math.floor(random() * legal.length)])])
    report.push(`\n${fen}`)

    for (const uci of tries) {
      const j = await judge.judge(fen, uci)
      const v = rate(j)
      const { text, arrows } = explainMove(j, v)
      const boards = play(fen, uci, j.mine.pv[1])
      const san = start.moves({ verbose: true }).find((m) => m.lan === uci)!.san
      report.push(`  ${san} [${v.rating}] ${text}   ${arrows.map((a) => a.from + a.to).join(' ')}`)
      counts[v.rating] = (counts[v.rating] ?? 0) + 1
      shape(text)
      check(text, boards, me)
      expect(arrows.length).toBeLessThanOrEqual(3)
      if (arrows.length) expect(arrows[0].from + arrows[0].to).toBe(j.mine.pv[1].slice(0, 4))
      if (['Blunder', 'Mistake', 'Miss'].includes(v.rating)) {
        const better = start.moves({ verbose: true }).find((m) => m.lan === j.best.pv[0])!.san.replace(/[+#]/, '')
        const reply = boards[2] && boards[1].moves({ verbose: true }).find((m) => m.lan === j.mine.pv[1])!.san.replace(/[+#]/, '')
        // A pawn move looks like a square ("e5"), so there only a sentence that plays it counts.
        const named = /^[a-h][1-8]$/.test(better) ? new RegExp(`(play|after|reply|for) ${better}\\b`, 'i') : new RegExp(`(^|[\\s])${better}(?=[\\s,.]|$)`)
        if (better !== reply) expect(text, `names the better move ${better}`).not.toMatch(named)
      }
      if (uci !== best.pv[0]) {
        const coach = explainCoachMove(fen, best, j.mine)
        shape(coach.text)
        check(coach.text, play(fen, best.pv[0], best.pv[1]), me)
        if (tries.size && uci === [...tries][1]) report.push(`  COACH ${coach.text}`)
      }
    }
    const hint = hintFor(fen, best.pv[0])
    expect(hint).not.toContain(best.pv[0].slice(2, 4) + ' ')
    // The opponent's voice: "your" is the side that did not just move.
    const said = announceReply(fen, best.pv[0])
    check(said, [start, start, play(fen, best.pv[0])[1]], me === 'w' ? 'b' : 'w')
    report.push(`  REPLY ${said}`)
  }
})
