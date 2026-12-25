// The move sound: public/sounds/move.wav. Made by scripts/make-move-sound.mjs.

import { deviceStore } from './game/storage'

const KEY = 'chess-coach.sound'

let context: AudioContext | null = null
let file: Promise<ArrayBuffer | null> | null = null
let sound: AudioBuffer | null = null
let on = deviceStore.get(KEY) !== 'off'

export const isSoundOn = () => on

/** Remembered on this device, for every game. */
export function setSoundOn(value: boolean) {
  on = value
  deviceStore.set(KEY, on ? 'on' : 'off')
}

/** Browsers only allow sound after a tap or key press, and iPhones pause it again in the background. */
export function allowSound() {
  // Fetched right away, so the first move is not silent.
  file = fetch(`${import.meta.env.BASE_URL}sounds/move.wav`)
    .then((r) => (r.ok ? r.arrayBuffer() : null))
    .catch(() => null)
  const wake = () => {
    try {
      if (!context) {
        context = new AudioContext()
        void load(context)
      }
      if (context.state !== 'running') void context.resume()
    } catch {
      // No sound on this device. Everything else still works.
    }
  }
  for (const event of ['pointerdown', 'pointerup', 'touchend', 'keydown']) window.addEventListener(event, wake, { capture: true, passive: true })
}

async function load(audio: AudioContext) {
  const data = await file
  if (data) sound = await audio.decodeAudioData(data).catch(() => null)
}

export function moveSound() {
  if (!on || !context || !sound) return
  const source = context.createBufferSource()
  source.buffer = sound
  source.connect(context.destination)
  source.start()
}
