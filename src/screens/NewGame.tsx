import { useState } from 'react'
import { LEVELS } from '../config'
import type { Settings } from '../game/storage'
import { Sheet } from './Sheet'

const COLORS = [
  ['white', 'White'],
  ['black', 'Black'],
  ['random', 'Random'],
] as const

const SWITCHES = [
  ['showThreats', 'Show threats on the board', 'Arrows for what your opponent can do'],
  ['explainGood', 'Explain good moves too', 'Not only mistakes'],
  ['hintFirst', 'Hint before the answer', "A clue first, then the coach's move"],
  ['takeBacks', 'Allow take-backs', 'Undo a move after you play it'],
] as const

const CREDITS = [
  ['Stockfish and Stockfish.js', 'GPL-3.0', 'https://github.com/nmrugg/stockfish.js'],
  ['Chess pieces by Colin M.L. Burnett (Cburnett)', 'GPLv2 or later', 'https://commons.wikimedia.org/wiki/Category:SVG_chess_pieces'],
  ['chess.js', 'BSD-2-Clause', 'https://github.com/jhlywa/chess.js'],
  ['Figtree font', 'SIL Open Font License', 'https://github.com/erikdkennedy/figtree'],
  ['Playfair Display font', 'SIL Open Font License', 'https://github.com/clauseggers/Playfair-Display'],
  ['React', 'MIT', 'https://github.com/facebook/react'],
] as const

export function NewGame({ initial, onStart }: { initial: Settings; onStart: (s: Settings) => void }) {
  const [settings, setSettings] = useState(initial)
  const [credits, setCredits] = useState(false)
  const set = (change: Partial<Settings>) => setSettings({ ...settings, ...change })

  return (
    <main className="new-game">
      <div className="brand">
        <img src={`logo.svg`} alt="" />
        <span>
          Chess
          <br />
          Coach
        </span>
      </div>
      <h1>Play Chess with Coach</h1>

      <section>
        <h2 id="level">Coach level (Elo)</h2>
        <div className="choices four" role="radiogroup" aria-labelledby="level">
          {LEVELS.map((level) => (
            <button key={level} role="radio" aria-checked={settings.level === level} onClick={() => set({ level })}>
              {level}
            </button>
          ))}
        </div>
      </section>

      <section>
        <h2 id="play">You play</h2>
        <div className="choices three" role="radiogroup" aria-labelledby="play">
          {COLORS.map(([value, name]) => (
            <button key={value} role="radio" aria-checked={settings.play === value} onClick={() => set({ play: value })}>
              {name}
            </button>
          ))}
        </div>
      </section>

      <section>
        <h2>Coaching</h2>
        <div className="switches">
          {SWITCHES.map(([key, name, note]) => (
            <label key={key}>
              <span>
                {name}
                <small>{note}</small>
              </span>
              <input type="checkbox" role="switch" checked={settings[key]} onChange={(e) => set({ [key]: e.target.checked })} />
            </label>
          ))}
        </div>
      </section>

      <button className="button blue start" onClick={() => onStart(settings)}>
        Start game
      </button>
      <button className="link credits-link" onClick={() => setCredits(true)}>
        Credits
      </button>

      {credits && (
        <Sheet title="Credits" onClose={() => setCredits(false)}>
          <p>
            Chess Coach © 2026 Lachin (lachinbro). Free software under the GPL-3.0 license, with no warranty.{' '}
            <a href="https://github.com/lachinbro/chess-coach" target="_blank" rel="noreferrer">
              Source code
            </a>
            {' · '}
            <a href={`${import.meta.env.BASE_URL}licenses.txt`} target="_blank" rel="noreferrer">
              Full license texts
            </a>
          </p>
          <ul className="credits">
            {CREDITS.map(([name, license, url]) => (
              <li key={name}>
                <a href={url} target="_blank" rel="noreferrer">
                  {name}
                </a>
                <small>{license}</small>
              </li>
            ))}
          </ul>
          <button className="button" onClick={() => setCredits(false)}>
            Close
          </button>
        </Sheet>
      )}
    </main>
  )
}
