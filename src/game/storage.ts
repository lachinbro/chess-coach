import type { Level } from '../config'
import type { Rating } from '../ratings/rate'
import type { Color } from '../rules/board'

export interface Settings {
  level: Level
  play: 'white' | 'black' | 'random'
  showThreats: boolean
  explainGood: boolean
  hintFirst: boolean
  takeBacks: boolean
}

export const DEFAULTS: Settings = { level: 1200, play: 'white', showThreats: true, explainGood: true, hintFirst: false, takeBacks: true }

export interface Message {
  id: number
  who: 'coach' | 'me'
  text: string
  title?: string
  rating?: Rating
  thinking?: boolean
}

export interface SavedGame {
  settings: Settings
  color: Color
  /** Kept moves only, as from-to squares. A faded move is never in here. */
  moves: string[]
  chat: Message[]
  over: boolean
  /** Win% each kept move cost the side that played it. Null when not known. Older saves have none. */
  losses?: (number | null)[]
  /** My win% right now. */
  win?: number
}

export interface Store {
  get(key: string): string | null
  set(key: string, value: string): void
}

/** localStorage throws in some private modes. The game still works, it just isn't remembered. */
export const deviceStore: Store = {
  get: (key) => {
    try {
      return localStorage.getItem(key)
    } catch {
      return null
    }
  },
  set: (key, value) => {
    try {
      localStorage.setItem(key, value)
    } catch {
      // Nothing to do.
    }
  },
}

const GAME = 'chess-coach.game'
const SETTINGS = 'chess-coach.settings'

function read<T>(store: Store, key: string): T | null {
  try {
    return JSON.parse(store.get(key) ?? 'null') as T | null
  } catch {
    return null
  }
}

export const loadSettings = (store: Store): Settings => ({ ...DEFAULTS, ...read<Settings>(store, SETTINGS) })
export const saveSettings = (store: Store, s: Settings) => store.set(SETTINGS, JSON.stringify(s))
export const loadGame = (store: Store) => read<SavedGame>(store, GAME)
export const saveGame = (store: Store, game: SavedGame | null) => store.set(GAME, JSON.stringify(game))
