import { useState, useSyncExternalStore, type FormEvent } from 'react'
import type { GameController } from '../game/controller'
import { EvalBar, TakenPieces } from './Bars'
import { BoardView } from './BoardView'
import { Chat } from './Chat'
import { Sheet } from './Sheet'
import { SoundButton } from './SoundButton'

const CHOICES = [
  ['q', 'Queen'],
  ['r', 'Rook'],
  ['b', 'Bishop'],
  ['n', 'Knight'],
] as const

export function Game({ game, onNewGame }: { game: GameController; onNewGame: () => void }) {
  const view = useSyncExternalStore(game.subscribe, game.getView)
  const [text, setText] = useState('')
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null)
  const [leaving, setLeaving] = useState(false)
  const { phase } = view

  const move = (from: string, to: string) => {
    if (game.tryMove(from, to) === 'promotion') setPromotion({ from, to })
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const choose = game.typeMove(text)
    if (choose) setPromotion(choose)
    setText('')
    // On a phone, put the keyboard away once there is a move to look at.
    if (matchMedia('(pointer: coarse)').matches && game.getView().phase !== 'mine') (document.activeElement as HTMLElement | null)?.blur()
  }

  const coachButton = (
    <button className="button dark" onClick={() => game.coachMove()}>
      Coach's Move
    </button>
  )

  return (
    <main className="game">
      <header>
        <h1>Coach {view.settings.level}</h1>
        <button className="link" onClick={() => (phase === 'over' ? onNewGame() : setLeaving(true))}>
          New game
        </button>
        <SoundButton />
      </header>

      <EvalBar whiteWin={view.whiteWin} accuracy={view.accuracy} />
      <BoardView
        fen={view.fen}
        color={view.color}
        highlight={view.highlight}
        fadedSquare={view.faded ? view.faded.slice(2, 4) : null}
        slide={view.slide}
        arrows={view.arrows}
        targets={(sq) => game.targets(sq)}
        onMove={move}
      />
      <TakenPieces taken={view.taken} balance={view.balance} />

      {(phase === 'judging' || phase === 'faded') && (
        <div className="buttons">
          <button className="button" onClick={() => game.keep()}>
            Keep Move
          </button>
          <button className="button" onClick={() => game.makeNewMove()}>
            Make New Move
          </button>
          {coachButton}
        </div>
      )}
      {phase === 'coachFaded' && (
        <div className="buttons">
          <button className="button green" onClick={() => game.keep()}>
            Keep Move
          </button>
          <button className="button" onClick={() => game.makeNewMove()}>
            Make New Move
          </button>
        </div>
      )}
      {phase === 'mine' && view.offerCoachMove && <div className="buttons">{coachButton}</div>}
      {phase === 'over' && (
        <div className="buttons">
          <button className="button blue" onClick={onNewGame}>
            New game
          </button>
        </div>
      )}

      <Chat messages={view.chat} onTakeBack={view.canTakeBack ? () => game.takeBack() : undefined} />

      <form className="move-box" onSubmit={submit}>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={`Make move on board or type here, like ${view.firstMove ? (view.color === 'w' ? 'e4' : 'e5') : 'Nf3'}`}
          aria-label="Type your move"
          disabled={phase === 'over'}
          enterKeyHint="send"
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
        />
      </form>

      {promotion && (
        <Sheet title="Promote your pawn to" onClose={() => setPromotion(null)}>
          <div className="promotion">
            {CHOICES.map(([type, name]) => (
              <button
                key={type}
                onClick={() => {
                  setPromotion(null)
                  game.tryMove(promotion.from, promotion.to, type)
                }}
              >
                <img src={`${import.meta.env.BASE_URL}pieces/${view.color}${type.toUpperCase()}.svg`} alt="" />
                {name}
              </button>
            ))}
          </div>
        </Sheet>
      )}
      {leaving && (
        <Sheet title="Leave this game?" onClose={() => setLeaving(false)}>
          <p>If you start a new game, this one is gone. Resigning ends it here and keeps the comments on screen.</p>
          <button className="button blue" onClick={() => setLeaving(false)}>
            Keep playing
          </button>
          <button
            className="button"
            onClick={() => {
              setLeaving(false)
              game.resign()
            }}
          >
            Resign
          </button>
          <button className="button" onClick={onNewGame}>
            Leave and start a new game
          </button>
        </Sheet>
      )}
    </main>
  )
}
