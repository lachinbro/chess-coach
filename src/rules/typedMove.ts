import { Chess, type Move } from 'chess.js'
import { Board, toIndex, type PieceType } from './board'
import { PIECE_NAME, turnOf } from './position'

export type TypedMove =
  | { kind: 'move'; uci: string }
  | { kind: 'promotion'; from: string; to: string }
  | { kind: 'question'; text: string }
  | { kind: 'problem'; text: string }

const WORDS: [RegExp, string][] = [
  [/\ba (?=(knight|horse|bishop|rook|queen|king|pawn))/gi, ''],
  [/\b(knight|horse)s?\b/gi, 'N'],
  [/\bbishops?\b/gi, 'B'],
  [/\brooks?\b/gi, 'R'],
  [/\bqueens?\b/gi, 'Q'],
  [/\bkings?\b/gi, 'K'],
  [/\bpawns?\b/gi, 'P'],
  [/\b(takes?|captures?|capturing|x)\b/gi, 'x'],
  [/\b(promotes?|promoting|becomes?|equals)\b/gi, '='],
  [/\b(moves?|goes|to|on|from|at|the|my|into|and|please|play|check|checkmate|mate)\b/gi, ' '],
]

const NOT_UNDERSTOOD = 'I couldn\'t read that as a move. Try something like "Nf3", "e4" or "knight to f3".'

export function parseTypedMove(input: string, fen: string): TypedMove {
  const text = input.trim().replace(/[+#!?.,]/g, '').replace(/\s+/g, ' ').trim()
  if (!text) return { kind: 'problem', text: NOT_UNDERSTOOD }
  const legal = new Chess(fen).moves({ verbose: true })

  const castle = parseCastle(text.toLowerCase())
  if (castle) return castling(castle, legal, fen)

  const coordinates = /^([a-h][1-8])\s*-?\s*(?:to\s+)?([a-h][1-8])\s*=?\s*([qrbn])?$/i.exec(text)
  if (coordinates) {
    const [from, to, promo] = [coordinates[1].toLowerCase(), coordinates[2].toLowerCase(), coordinates[3]?.toLowerCase()]
    const piece = Board.fromFen(fen).at(from)
    if (!piece) return { kind: 'problem', text: `There's no piece on ${from}.` }
    if (piece.color !== turnOf(fen)) return { kind: 'problem', text: `The ${PIECE_NAME[piece.type]} on ${from} isn't yours.` }
    return settle(legal.filter((m) => m.from === from && m.to === to), promo, () => whyNot(fen, piece.type, to, from))
  }

  // Words become letters. A capital typed by the person is kept, so "Bxc6" and "bxc6" stay different.
  let short = text
  for (const [word, letter] of WORDS) short = short.replace(word, letter)
  short = short.replace(/\be\s?p\b/i, '').replace(/[\s-]+/g, '')
  // Only the piece letter needs its capital: "E4" and "NF3" are fine too.
  short = (/^[KQRBNP]/.test(short) ? short[0] : short.slice(0, 1).toLowerCase()) + short.slice(1).toLowerCase()

  const san = /^([KQRBNP]|[kqrnp])?([a-h])?([1-8])?([xX:])?([a-h])([1-8])(?:=?([QRBNqrbn]))?$/.exec(short)
  const asBishop = /^b([a-h])?([1-8])?([xX:])?([a-h])([1-8])$/.exec(short)
  if (san) {
    const [, letter, file, rank, takes, toFile, toRank, promo] = san
    const type = (letter?.toLowerCase() ?? 'p') as PieceType
    const found = select(legal, type, toFile + toRank, file, rank)
    // "bc4" or "bxc6" in lower case is a b-pawn capture if that is legal, and a bishop move otherwise.
    if (found.length || !asBishop) {
      return finish(found, type, toFile + toRank, !!takes, promo?.toLowerCase(), fen, file, rank)
    }
  }
  if (asBishop) {
    const [, file, rank, takes, toFile, toRank] = asBishop
    return finish(select(legal, 'b', toFile + toRank, file, rank), 'b', toFile + toRank, !!takes, undefined, fen, file, rank)
  }
  return { kind: 'problem', text: NOT_UNDERSTOOD }
}

function select(legal: Move[], type: PieceType, to: string, file?: string, rank?: string) {
  return legal.filter(
    (m) => m.piece === type && m.to === to && !(m.isKingsideCastle() || m.isQueensideCastle()) && (!file || m.from[0] === file) && (!rank || m.from[1] === rank),
  )
}

function finish(found: Move[], type: PieceType, to: string, takes: boolean, promo: string | undefined, fen: string, file?: string, rank?: string): TypedMove {
  if (takes && found.length && !found.some((m) => m.captured)) {
    return { kind: 'problem', text: `There's nothing to take on ${to}.` }
  }
  const origins = [...new Set(found.map((m) => m.from as string))]
  if (origins.length > 1) {
    const list = origins.sort()
    const last = list.pop()
    return { kind: 'question', text: `Which ${PIECE_NAME[type]}, the one on ${list.join(', ')} or ${last}?` }
  }
  return settle(found, promo, () => whyNot(fen, type, to, undefined, file, rank))
}

function settle(found: Move[], promo: string | undefined, reason: () => string): TypedMove {
  if (!found.length) return { kind: 'problem', text: reason() }
  if (!found[0].promotion) return { kind: 'move', uci: found[0].lan }
  if (!promo) return { kind: 'promotion', from: found[0].from, to: found[0].to }
  return { kind: 'move', uci: found[0].from + found[0].to + promo }
}

/** Only says things that are true of the position. */
function whyNot(fen: string, type: PieceType, to: string, from?: string, file?: string, rank?: string): string {
  const board = Board.fromFen(fen)
  const me = turnOf(fen)
  const name = PIECE_NAME[type]
  const target = board.at(to)
  const mine = board.cells
    .map((p, i) => ({ p, i }))
    .filter(({ p, i }) => {
      if (p?.color !== me || p.type !== type) return false
      const sq = String.fromCharCode(97 + (i % 8)) + (Math.floor(i / 8) + 1)
      return (!from || sq === from) && (!file || sq[0] === file) && (!rank || sq[1] === rank)
    })
    .map(({ i }) => i)

  if (!mine.length) return `You don't have a ${name} ${file || rank ? `on ${file ? `the ${file}-file` : `rank ${rank}`}` : 'on the board'}.`
  if (target?.color === me) return `Your own ${PIECE_NAME[target.type]} is on ${to}, so your ${name} can't go there.`

  const t = toIndex(to)
  const reaching = mine.filter((i) => (type === 'p' ? pawnReaches(board, i, t) : board.attacksFrom(i).includes(t)))
  if (reaching.length) {
    if (type === 'k') return `Your king can't go to ${to}, because it would be in check there.`
    if (board.inCheck(me)) return `You're in check, and moving your ${name} to ${to} doesn't stop it.`
    return `Your ${name} is pinned. Moving it to ${to} would leave your king in check.`
  }
  if (type === 'p') return `You don't have a pawn that can move to ${to}.`
  if (mine.length === 1) return `Your ${name} can't reach ${to} from where it is.`
  return `None of your ${name}s can reach ${to}.`
}

function pawnReaches(board: Board, from: number, to: number): boolean {
  const pawn = board.cells[from]!
  const dir = pawn.color === 'w' ? 8 : -8
  if (board.cells[to]) return board.attacksFrom(from).includes(to)
  if (to === from + dir) return true
  const start = pawn.color === 'w' ? 1 : 6
  return to === from + 2 * dir && Math.floor(from / 8) === start && !board.cells[from + dir]
}

type Side = 'k' | 'q' | 'either'

function parseCastle(text: string): Side | null {
  const compact = text.replace(/[\s-]/g, '')
  if (/^(ooo|000)$/.test(compact)) return 'q'
  if (/^(oo|00)$/.test(compact)) return 'k'
  if (!/^castl(e|es|ing)/.test(compact)) return null
  if (/queen|long/.test(compact)) return 'q'
  if (/king|short/.test(compact)) return 'k'
  return 'either'
}

function castling(side: Side, legal: Move[], fen: string): TypedMove {
  const k = legal.find((m) => m.isKingsideCastle())
  const q = legal.find((m) => m.isQueensideCastle())
  if (side === 'either') {
    if (k && q) return { kind: 'question', text: 'Which way, kingside or queenside?' }
    if (k || q) return { kind: 'move', uci: (k ?? q)!.lan }
    side = 'k'
  }
  const move = side === 'k' ? k : q
  if (move) return { kind: 'move', uci: move.lan }

  const me = turnOf(fen)
  const board = Board.fromFen(fen)
  const rights = fen.split(' ')[2]
  const letters = me === 'w' ? 'KQ' : 'kq'
  const where = side === 'k' ? 'kingside' : 'queenside'
  if (board.inCheck(me)) return { kind: 'problem', text: "You can't castle while you're in check." }
  if (!rights.includes(letters[side === 'k' ? 0 : 1])) {
    return { kind: 'problem', text: `You can't castle ${where} any more, because your king or that rook has moved.` }
  }
  const home = me === 'w' ? 0 : 56
  const between = (side === 'k' ? [5, 6] : [1, 2, 3]).map((f) => home + f)
  const blocker = between.find((i) => board.cells[i])
  if (blocker !== undefined) {
    return { kind: 'problem', text: `You can't castle ${where} yet, because there's a ${PIECE_NAME[board.cells[blocker]!.type]} in the way.` }
  }
  return { kind: 'problem', text: `You can't castle ${where} now, because your king would pass through or land in check.` }
}
