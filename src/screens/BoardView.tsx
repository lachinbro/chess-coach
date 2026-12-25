import { useRef, useState, type PointerEvent } from 'react'
import { Board, toSquare, type Color } from '../rules/board'
import { PIECE_NAME, colorName } from '../rules/position'
import type { Arrow } from '../explain/explain'

interface Props {
  fen: string
  color: Color
  highlight: { from: string; to: string } | null
  fadedSquare: string | null
  slide: boolean
  arrows: Arrow[]
  targets: (from: string) => string[]
  onMove: (from: string, to: string) => void
}

const FILES = 'abcdefgh'

export function BoardView({ fen, color, highlight, fadedSquare, slide, arrows, targets, onMove }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [drag, setDrag] = useState<{ from: string; x: number; y: number; moved: boolean; wasSelected: boolean } | null>(null)
  const board = Board.fromFen(fen)

  /** Column and row on screen, from the top left. */
  const place = (sq: string) => {
    const f = FILES.indexOf(sq[0])
    const r = Number(sq[1]) - 1
    return color === 'w' ? { x: f, y: 7 - r } : { x: 7 - f, y: r }
  }
  const point = (e: PointerEvent) => {
    // The squares start inside the board's black edge.
    const el = root.current!
    const box = el.getBoundingClientRect()
    return { x: ((e.clientX - box.left - el.clientLeft) / el.clientWidth) * 8, y: ((e.clientY - box.top - el.clientTop) / el.clientHeight) * 8 }
  }
  const squareAt = ({ x, y }: { x: number; y: number }) => {
    const [f, r] = color === 'w' ? [Math.floor(x), 7 - Math.floor(y)] : [7 - Math.floor(x), Math.floor(y)]
    return f < 0 || f > 7 || r < 0 || r > 7 ? null : FILES[f] + (r + 1)
  }

  const active = selected && targets(selected).length ? selected : null
  const reachable = active ? targets(active) : []

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (drag || !e.isPrimary) return
    const at = point(e)
    const sq = squareAt(at)
    if (!sq) return
    if (active && reachable.includes(sq)) {
      setSelected(null)
      onMove(active, sq)
      return
    }
    if (!targets(sq).length) return setSelected(null)
    root.current!.setPointerCapture(e.pointerId)
    setDrag({ from: sq, ...at, moved: false, wasSelected: active === sq })
    setSelected(sq)
  }
  const move = (e: PointerEvent) => {
    if (!drag) return
    const at = point(e)
    const far = Math.hypot(at.x - drag.x, at.y - drag.y) > 0.15
    if (drag.moved || far) setDrag({ ...drag, ...at, moved: true })
  }
  const up = (e: PointerEvent) => {
    if (!drag) return
    const sq = squareAt(point(e))
    setDrag(null)
    if (!drag.moved) {
      if (drag.wasSelected) setSelected(null)
    } else if (sq && sq !== drag.from && targets(drag.from).includes(sq)) {
      setSelected(null)
      onMove(drag.from, sq)
    }
  }

  const squares = Array.from({ length: 64 }, (_, i) => {
    const sq = squareAt({ x: i % 8, y: Math.floor(i / 8) })!
    const dark = (FILES.indexOf(sq[0]) + Number(sq[1])) % 2 === 1
    const lit = highlight?.from === sq || highlight?.to === sq || active === sq
    return (
      <div key={sq} data-square={sq} className={`square ${dark ? 'dark' : 'light'} ${lit ? 'lit' : ''}`}>
        {i % 8 === 0 && <span className="rank">{sq[1]}</span>}
        {i >= 56 && <span className="file">{sq[0]}</span>}
        {reachable.includes(sq) && <i className={board.at(sq) ? 'ring' : 'dot'} />}
      </div>
    )
  })

  const pieces = board.cells.map((piece, i) => {
    if (!piece) return null
    const sq = toSquare(i)
    const held = drag?.moved && drag.from === sq
    const { x, y } = held ? { x: drag.x - 0.5, y: drag.y - 0.5 } : place(sq)
    const from = slide && highlight?.to === sq ? place(highlight.from) : null
    const style = {
      transform: `translate(${x * 100}%, ${y * 100}%)`,
      ...(from && { '--from': `translate(${from.x * 100}%, ${from.y * 100}%)` }),
    }
    const name = `${piece.color}${piece.type.toUpperCase()}`
    return (
      <img
        key={`${sq}${name}`}
        src={`${import.meta.env.BASE_URL}pieces/${name}.svg`}
        alt={`${colorName(piece.color)} ${PIECE_NAME[piece.type]} on ${sq}`}
        draggable={false}
        className={`piece ${held ? 'held' : ''} ${fadedSquare === sq ? 'faded' : ''} ${from ? 'slide' : ''}`}
        style={style}
      />
    )
  })

  return (
    <div ref={root} className="board" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDrag(null)}>
      {squares}
      {pieces}
      <svg className="arrows" viewBox="0 0 8 8" aria-hidden="true">
        {arrows.map((a) => (
          <path key={a.from + a.to} d={arrowPath(place(a.from), place(a.to))} fill="#C2410C" opacity={a.kind === 'reply' ? 0.62 : 0.42} />
        ))}
      </svg>
    </div>
  )
}

/** One closed shape, so the see-through color never doubles up where shaft and head meet. */
function arrowPath(a: { x: number; y: number }, b: { x: number; y: number }): string {
  const [ax, ay, bx, by] = [a.x + 0.5, a.y + 0.5, b.x + 0.5, b.y + 0.5]
  const length = Math.hypot(bx - ax, by - ay)
  const [ux, uy] = [(bx - ax) / length, (by - ay) / length]
  const at = (along: number, side: number) => `${(ax + ux * along - uy * side).toFixed(3)} ${(ay + uy * along + ux * side).toFixed(3)}`
  const [shaft, head, tip] = [0.085, 0.23, length - 0.08]
  const neck = tip - 0.4
  return `M${at(0.3, shaft)}L${at(neck, shaft)}L${at(neck, head)}L${at(tip, 0)}L${at(neck, -head)}L${at(neck, -shaft)}L${at(0.3, -shaft)}Z`
}
