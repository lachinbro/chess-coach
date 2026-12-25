// A small static board: who attacks what, and what a series of captures is worth.
// chess.js stays in charge of the rules; this only answers questions about a position.

export type Color = 'w' | 'b'
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k'
export interface Piece {
  color: Color
  type: PieceType
}

export const VALUE: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 }

export const other = (c: Color): Color => (c === 'w' ? 'b' : 'w')
export const toIndex = (sq: string) => sq.charCodeAt(0) - 97 + 8 * (Number(sq[1]) - 1)
export const toSquare = (i: number) => String.fromCharCode(97 + (i % 8)) + (Math.floor(i / 8) + 1)

const DIAGONAL = [[1, 1], [1, -1], [-1, 1], [-1, -1]]
const STRAIGHT = [[1, 0], [-1, 0], [0, 1], [0, -1]]
const ALL = [...DIAGONAL, ...STRAIGHT]
const KNIGHT = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]
const SLIDES: Partial<Record<PieceType, number[][]>> = { b: DIAGONAL, r: STRAIGHT, q: ALL }

function step(i: number, [df, dr]: number[]): number {
  const f = (i % 8) + df
  const r = Math.floor(i / 8) + dr
  return f < 0 || f > 7 || r < 0 || r > 7 ? -1 : f + 8 * r
}

export class Board {
  constructor(readonly cells: (Piece | null)[]) {}

  static fromFen(fen: string): Board {
    const cells: (Piece | null)[] = Array(64).fill(null)
    fen.split(' ')[0].split('/').forEach((row, n) => {
      let f = 0
      for (const ch of row) {
        if (/\d/.test(ch)) f += Number(ch)
        else {
          const type = ch.toLowerCase() as PieceType
          cells[f + 8 * (7 - n)] = { color: ch === type ? 'b' : 'w', type }
          f++
        }
      }
    })
    return new Board(cells)
  }

  at(sq: string) {
    return this.cells[toIndex(sq)]
  }

  /** Squares a piece attacks, including the first piece it runs into. */
  attacksFrom(i: number): number[] {
    const piece = this.cells[i]
    if (!piece) return []
    if (piece.type === 'p') {
      const dr = piece.color === 'w' ? 1 : -1
      return [step(i, [-1, dr]), step(i, [1, dr])].filter((x) => x >= 0)
    }
    if (piece.type === 'n') return KNIGHT.map((d) => step(i, d)).filter((x) => x >= 0)
    if (piece.type === 'k') return ALL.map((d) => step(i, d)).filter((x) => x >= 0)
    const out: number[] = []
    for (const d of SLIDES[piece.type]!) {
      for (let x = step(i, d); x >= 0; x = step(x, d)) {
        out.push(x)
        if (this.cells[x]) break
      }
    }
    return out
  }

  attackers(target: number, by: Color): number[] {
    const out: number[] = []
    this.cells.forEach((p, i) => {
      if (p?.color === by && this.attacksFrom(i).includes(target)) out.push(i)
    })
    return out
  }

  king(color: Color): number {
    return this.cells.findIndex((p) => p?.color === color && p.type === 'k')
  }

  inCheck(color: Color): boolean {
    const k = this.king(color)
    return k >= 0 && this.attackers(k, other(color)).length > 0
  }

  moved(from: number, to: number): Board {
    const cells = this.cells.slice()
    cells[to] = cells[from]
    cells[from] = null
    return new Board(cells)
  }

  without(i: number): Board {
    const cells = this.cells.slice()
    cells[i] = null
    return new Board(cells)
  }

  /** Attackers that can really capture: a pinned piece or a king walking into check does not count. */
  capturers(target: number, by: Color): number[] {
    const checkedBefore = this.inCheck(by)
    return this.attackers(target, by)
      .filter((i) => {
        const after = this.moved(i, target).inCheck(by)
        return !after || (checkedBefore && this.cells[i]!.type !== 'k')
      })
      .sort((a, b) => VALUE[this.cells[a]!.type] - VALUE[this.cells[b]!.type])
  }

  /** What `by` wins, in pawns, by starting captures on this square. Never below 0: they can decline. */
  exchange(target: number, by: Color): number {
    const victim = this.cells[target]
    if (!victim || victim.color === by) return 0
    const [first] = this.capturers(target, by)
    if (first === undefined) return 0
    return Math.max(0, VALUE[victim.type] - this.moved(first, target).exchange(target, other(by)))
  }

  /** Pieces of `color` that can be won by a capture right now, most valuable first. Kings excluded. */
  loose(color: Color): { sq: number; gain: number }[] {
    const out: { sq: number; gain: number }[] = []
    this.cells.forEach((p, sq) => {
      if (p?.color !== color || p.type === 'k') return
      const gain = this.exchange(sq, other(color))
      if (gain > 0) out.push({ sq, gain })
    })
    return out.sort((a, b) => b.gain - a.gain)
  }

  /** For a line piece: each enemy piece in sight and the enemy piece straight behind it. */
  lineUps(i: number): { front: number; behind: number }[] {
    const piece = this.cells[i]
    const out: { front: number; behind: number }[] = []
    for (const d of (piece && SLIDES[piece.type]) ?? []) {
      let front = -1
      for (let x = step(i, d); x >= 0; x = step(x, d)) {
        const p = this.cells[x]
        if (!p) continue
        if (p.color === piece!.color) break
        if (front >= 0) {
          out.push({ front, behind: x })
          break
        }
        front = x
      }
    }
    return out
  }

  material(color: Color): number {
    return this.cells.reduce((sum, p) => (p?.color === color && p.type !== 'k' ? sum + VALUE[p.type] : sum), 0)
  }

  /** Knights and bishops that have left their starting squares (or were traded: those do not count). */
  developed(color: Color): number {
    const home = color === 'w' ? 0 : 56
    const start: [number, PieceType][] = [[1, 'n'], [6, 'n'], [2, 'b'], [5, 'b']]
    const minors = this.cells.filter((p) => p?.color === color && (p.type === 'n' || p.type === 'b')).length
    const atHome = start.filter(([f, t]) => {
      const p = this.cells[home + f]
      return p?.color === color && p.type === t
    }).length
    return minors - atHome
  }

  isPassedPawn(i: number): boolean {
    const pawn = this.cells[i]
    if (pawn?.type !== 'p') return false
    const file = i % 8
    const rank = Math.floor(i / 8)
    return !this.cells.some((p, x) => {
      if (p?.type !== 'p' || p.color === pawn.color || Math.abs((x % 8) - file) > 1) return false
      const r = Math.floor(x / 8)
      return pawn.color === 'w' ? r > rank : r < rank
    })
  }

  /** No pawns of either color on this file. */
  isOpenFile(file: number): boolean {
    return !this.cells.some((p, x) => p?.type === 'p' && x % 8 === file)
  }
}
