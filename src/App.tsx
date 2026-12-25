import { useState } from 'react'
import { browserTransport } from './engine/browserTransport'
import { Judge } from './engine/judge'
import { Engine } from './engine/uci'
import { GameController, type Services } from './game/controller'
import { deviceStore, loadGame, loadSettings, saveGame, saveSettings, type Settings } from './game/storage'
import { Opponent } from './opponent/opponent'
import { Game } from './screens/Game'
import { NewGame } from './screens/NewGame'
import { allowSound, moveSound } from './sound'

// Two engines, so the opponent's level can never leak into the judge.
const services: Services = {
  judge: new Judge(new Engine(browserTransport())),
  opponent: new Opponent(new Engine(browserTransport())),
  store: deviceStore,
  onPieceMoved: moveSound,
}
allowSound()

function savedGame(): GameController | null {
  const saved = loadGame(deviceStore)
  if (!saved || saved.over) return null
  try {
    return GameController.resume(services, saved)
  } catch {
    saveGame(deviceStore, null)
    return null
  }
}
const resumed = savedGame()

export function App() {
  const [game, setGame] = useState(resumed)

  const start = (settings: Settings) => {
    saveSettings(deviceStore, settings)
    setGame(GameController.start(services, settings))
  }
  const newGame = () => {
    game?.leave()
    saveGame(deviceStore, null)
    setGame(null)
  }
  return game ? <Game game={game} onNewGame={newGame} /> : <NewGame initial={loadSettings(deviceStore)} onStart={start} />
}
