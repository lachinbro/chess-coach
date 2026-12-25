import type { View } from '../game/controller'
import type { Color, PieceType } from '../rules/board'
import { PIECE_NAME } from '../rules/position'

const percent = (n: number | null) => (n === null ? '–' : `${Math.round(n)}%`)

/** Who is ahead, White from the left and Black from the right, with each side's accuracy at its end. */
export function EvalBar({ whiteWin, accuracy }: Pick<View, 'whiteWin' | 'accuracy'>) {
  const said = whiteWin > 55 ? 'White is ahead' : whiteWin < 45 ? 'Black is ahead' : 'The game is about even'
  return (
    <div className="eval">
      <span title="White's accuracy" aria-label={`White's accuracy: ${percent(accuracy.w)}`}>
        {percent(accuracy.w)}
      </span>
      <div className="eval-bar" role="img" aria-label={said}>
        {/* Always leave a sliver of each color. */}
        <i style={{ width: `${Math.min(97, Math.max(3, whiteWin))}%` }} />
      </div>
      <span title="Black's accuracy" aria-label={`Black's accuracy: ${percent(accuracy.b)}`}>
        {percent(accuracy.b)}
      </span>
    </div>
  )
}

function Taken({ color, pieces }: { color: Color; pieces: PieceType[] }) {
  return (
    <div className="taken-side">
      {pieces.map((type, i) => (
        <img
          key={i}
          className={pieces[i - 1] === type ? 'same' : ''}
          src={`${import.meta.env.BASE_URL}pieces/${color}${type.toUpperCase()}.svg`}
          alt={`${color === 'w' ? 'White' : 'Black'} ${PIECE_NAME[type]}`}
        />
      ))}
    </div>
  )
}

/** White pieces taken on the left, Black pieces taken on the right, my material balance in the middle. */
export function TakenPieces({ taken, balance }: Pick<View, 'taken' | 'balance'>) {
  const text = balance > 0 ? `+${balance}` : balance < 0 ? `−${-balance}` : '='
  const said = balance > 0 ? `You are ahead by ${balance}` : balance < 0 ? `You are behind by ${-balance}` : 'Material is even'
  return (
    <div className="taken">
      <Taken color="w" pieces={taken.w} />
      <strong className={balance > 0 ? 'ahead' : balance < 0 ? 'behind' : ''} title={said} aria-label={said}>
        {text}
      </strong>
      <Taken color="b" pieces={taken.b} />
    </div>
  )
}
