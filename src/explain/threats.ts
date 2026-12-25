// What one move does to the other side. Every fact here is read off the real position.

import { Chess } from 'chess.js'
import { Board, VALUE, other, toIndex, toSquare, type PieceType } from '../rules/board'
import { mateInOne, passTurn, play, turnOf, type Played } from '../rules/position'

export interface On {
  type: PieceType
  sq: string
}

export type Threat =
  | { kind: 'mate'; backRank: boolean }
  | { kind: 'capture'; attacker: On; target: On; gain: number; undefended: boolean; recaptured: boolean }
  | { kind: 'promotion'; type: PieceType }
  | { kind: 'mateThreat'; san: string; from: string; to: string }
  | { kind: 'double'; attacker: On; targets: On[]; check: boolean }
  | { kind: 'trapped'; attacker: On; target: On }
  | { kind: 'discovered'; attacker: On; target: On }
  | { kind: 'pin'; attacker: On; target: On; behind: On }
  | { kind: 'skewer'; attacker: On; target: On; behind: On }
  | { kind: 'attack'; attacker: On; target: On }

/** Threats made by a move, most important first. Empty when it threatens nothing concrete. */
export function threatsOf(fen: string, uci: string): Threat[] {
  const played = play(fen, uci)
  if (!played) return []
  const { move, after } = played
  const me = turnOf(fen)
  const them = other(me)
  const was = Board.fromFen(fen)
  const now = Board.fromFen(after)
  const on = (i: number): On => ({ type: now.cells[i]!.type, sq: toSquare(i) })
  const to = toIndex(move.to)
  const mover = on(to)
  const out: Threat[] = []

  if (played.san.endsWith('#')) return [{ kind: 'mate', backRank: isBackRankMate(played, now) }]

  if (move.captured && !move.isEnPassant()) {
    const gain = VALUE[move.captured] - now.exchange(to, them)
    if (gain > 0) {
      const defenders = was.attackers(to, them)
      out.push({
        kind: 'capture',
        attacker: { type: move.piece, sq: move.from },
        target: { type: move.captured, sq: move.to },
        gain,
        undefended: defenders.length === 0,
        recaptured: now.capturers(to, them).length > 0,
      })
    }
  }
  if (move.promotion && now.exchange(to, them) === 0) out.push({ kind: 'promotion', type: move.promotion })

  const safe = now.exchange(to, them) === 0
  const check = now.inCheck(them)
  const again = passTurn(after)
  if (again) {
    const mate = mateInOne(again)
    // It has to be this move that made it possible.
    if (mate && !hadMate(fen)) out.push({ kind: 'mateThreat', san: mate.san, from: mate.from, to: mate.to })
  }

  const direct = now.attacksFrom(to).filter((i) => isTarget(now, i, them) && takesWithProfit(now, to, i))
  direct.sort((a, b) => VALUE[now.cells[b]!.type] - VALUE[now.cells[a]!.type])
  if (safe) {
    if (direct.length > 1 || (check && direct.length && now.attacksFrom(to).includes(now.king(them)))) {
      out.push({ kind: 'double', attacker: mover, targets: direct.slice(0, 2).map(on), check: check && now.attacksFrom(to).includes(now.king(them)) })
    }
    for (const i of direct) {
      if (VALUE[now.cells[i]!.type] >= 3 && !check && noSafeSquare(after, toSquare(i))) out.push({ kind: 'trapped', attacker: mover, target: on(i) })
    }
  }

  // Lines opened by moving away.
  now.cells.forEach((p, i) => {
    if (p?.color !== me || i === to || !['b', 'r', 'q'].includes(p.type)) return
    const before = was.attacksFrom(i)
    for (const t of now.attacksFrom(i)) {
      if (!before.includes(t) && isTarget(now, t, them) && was.cells[t]?.type === now.cells[t]!.type && takesWithProfit(now, i, t)) {
        out.push({ kind: 'discovered', attacker: on(i), target: on(t) })
      }
    }
  })

  if (safe) {
    for (const { front, behind } of now.lineUps(to)) {
      const f = now.cells[front]!
      const b = now.cells[behind]!
      if (f.color !== them || b.color !== them) continue
      if (f.type !== 'p' && f.type !== 'k' && (b.type === 'k' || (VALUE[b.type] > VALUE[f.type] && VALUE[b.type] > VALUE[mover.type]))) {
        out.push({ kind: 'pin', attacker: mover, target: on(front), behind: on(behind) })
      } else if (VALUE[f.type] > VALUE[b.type] && b.type !== 'p' && (f.type === 'k' || VALUE[f.type] > VALUE[mover.type])) {
        if (now.without(front).exchange(behind, me) > 0) out.push({ kind: 'skewer', attacker: mover, target: on(front), behind: on(behind) })
      }
    }
    for (const i of direct) if (!check) out.push({ kind: 'attack', attacker: mover, target: on(i) })
  }
  return out
}

function isTarget(board: Board, i: number, color: 'w' | 'b') {
  const p = board.cells[i]
  return p?.color === color && p.type !== 'k'
}

/** This very piece can take on `target` and come out ahead. */
function takesWithProfit(board: Board, from: number, target: number): boolean {
  const mover = board.cells[from]!
  const after = board.moved(from, target)
  if (after.inCheck(mover.color)) return false
  return VALUE[board.cells[target]!.type] - after.exchange(target, other(mover.color)) > 0
}

function hadMate(fen: string): boolean {
  return mateInOne(fen) !== null
}

/** The attacked piece has no move that avoids losing material on it. Side to move is the piece's owner. */
export function noSafeSquare(fen: string, sq: string): boolean {
  const me = turnOf(fen)
  const board = Board.fromFen(fen)
  if (board.exchange(toIndex(sq), other(me)) === 0) return false
  return new Chess(fen)
    .moves({ verbose: true })
    .filter((m) => m.from === sq)
    .every((m) => {
      const won = m.captured ? VALUE[m.captured] : 0
      return Board.fromFen(m.after).exchange(toIndex(m.to), other(me)) > won
    })
}

/** Rook or queen on the king's own back rank, with the king's own pawns taking away the squares in front. */
function isBackRankMate({ move }: Played, now: Board): boolean {
  const them = other(move.color)
  const king = now.king(them)
  const rank = Math.floor(king / 8)
  if (rank !== (them === 'w' ? 0 : 7) || Math.floor(toIndex(move.to) / 8) !== rank) return false
  const type = move.promotion ?? move.piece
  if (type !== 'r' && type !== 'q') return false
  const front = [-1, 0, 1].filter((d) => (king % 8) + d >= 0 && (king % 8) + d <= 7).map((d) => king + d + (them === 'w' ? 8 : -8))
  return front.every((i) => now.cells[i]?.color === them && now.cells[i]!.type === 'p')
}
