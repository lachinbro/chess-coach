import { describe, expect, test } from 'vitest'
import { parseTypedMove } from '../src/rules/typedMove'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const CASTLE = 'r3k2r/pppq1ppp/2npbn2/2b1p3/2B1P3/2NPBN2/PPPQ1PPP/R3K2R w KQkq - 0 1'
const PROMOTE = '3r3k/4P3/8/8/8/8/8/4K3 w - - 0 1'
const TWO_KNIGHTS = '4k3/8/8/8/8/5N2/8/1N2K3 w - - 0 1'
const TAKE_C6 = 'r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 1'

const uci = (text: string, fen = START) => {
  const r = parseTypedMove(text, fen)
  return r.kind === 'move' ? r.uci : r
}
const says = (text: string, fen: string) => {
  const r = parseTypedMove(text, fen)
  return 'text' in r ? r.text : r
}

test.each(['Nf3', 'nf3', 'N f3', 'g1f3', 'G1F3', 'g1-f3', 'g1 to f3', 'knight to f3', 'Knight f3', 'move the knight to f3', 'Nf3!', 'horse to f3'])('%s is g1f3', (t) =>
  expect(uci(t)).toBe('g1f3'),
)
test.each(['e4', 'pawn to e4', 'e2e4', 'pawn e4', 'E4'])('%s is e2e4', (t) => expect(uci(t)).toBe('e2e4'))
test.each(['O-O', '0-0', 'o-o', 'oo', 'castle kingside', 'castles king side', 'castle short', 'O-O+'])('%s castles kingside', (t) => expect(uci(t, CASTLE)).toBe('e1g1'))
test.each(['O-O-O', '0-0-0', 'castle queenside', 'castle long'])('%s castles queenside', (t) => expect(uci(t, CASTLE)).toBe('e1c1'))
test('castle alone asks which way', () => expect(says('castle', CASTLE)).toBe('Which way, kingside or queenside?'))

test.each(['Bxc6', 'bxc6', 'bishop takes c6', 'bishop captures c6', 'Bc6', 'bc6'])('%s takes on c6', (t) => expect(uci(t, TAKE_C6)).toBe('b5c6'))

describe('b is a pawn or a bishop', () => {
  const both = '4k3/8/2p5/1P1B4/8/8/8/4K3 w - - 0 1'
  test('lower case is the pawn', () => expect(uci('bxc6', both)).toBe('b5c6'))
  test('upper case is the bishop', () => expect(uci('Bxc6', both)).toBe('d5c6'))
  test('b4 is a pawn move', () => expect(uci('b4')).toBe('b2b4'))
})

describe('promotion', () => {
  test.each(['e8=Q', 'e8Q', 'e7e8q', 'e8 queen', 'pawn to e8 promotes to queen'])('%s', (t) => expect(uci(t, PROMOTE)).toBe('e7e8q'))
  test('capture and underpromote', () => expect(uci('exd8=N', PROMOTE)).toBe('e7d8n'))
  test('asks for the piece', () => expect(uci('e8', PROMOTE)).toEqual({ kind: 'promotion', from: 'e7', to: 'e8' }))
})

describe('two pieces can go there', () => {
  test('asks', () => expect(says('Nd2', TWO_KNIGHTS)).toBe('Which knight, the one on b1 or f3?'))
  test.each(['Nbd2', 'N1d2', 'knight on b1 to d2', 'b1d2', 'knight b to d2'])('%s', (t) => expect(uci(t, TWO_KNIGHTS)).toBe('b1d2'))
})

test('en passant', () => expect(uci('exd6', '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1')).toBe('e5d6'))

describe('says why a move is not possible', () => {
  test.each([
    ['Nd5', START, "None of your knights can reach d5."],
    ['Ne2', START, "Your own pawn is on e2, so your knight can't go there."],
    ['e5', START, "You don't have a pawn that can move to e5."],
    ['e7e5', START, "The pawn on e7 isn't yours."],
    ['e4e5', START, "There's no piece on e4."],
    ['O-O', START, "You can't castle kingside yet, because there's a bishop in the way."],
    ['Nxf3', START, "There's nothing to take on f3."],
    ['Nc3', '4k3/8/8/8/1b6/8/3N4/4K3 w - - 0 1', "Your knight can't reach c3 from where it is."],
    ['Nf3', '4k3/8/8/8/1b6/8/3N4/4K3 w - - 0 1', 'Your knight is pinned. Moving it to f3 would leave your king in check.'],
    ['a3', '4k3/8/8/8/4r3/8/P7/4K3 w - - 0 1', "You're in check, and moving your pawn to a3 doesn't stop it."],
    ['Kd2', '3rk3/8/8/8/8/8/8/4K3 w - - 0 1', "Your king can't go to d2, because it would be in check there."],
    ['O-O', '4kr2/8/8/8/8/8/8/4K2R w K - 0 1', "You can't castle kingside now, because your king would pass through or land in check."],
    ['O-O', '4k3/8/8/8/8/8/8/4K2R w - - 0 1', "You can't castle kingside any more, because your king or that rook has moved."],
    ['Qd4', '4k3/8/8/8/8/8/8/4K2R w - - 0 1', "You don't have a queen on the board."],
  ])('%s', (text, fen, answer) => expect(says(text, fen)).toBe(answer))
  test.each(['hello', 'z9', 'i want to win', ''])('"%s" is not a move', (t) => expect(says(t, START)).toContain("couldn't read that"))
})
