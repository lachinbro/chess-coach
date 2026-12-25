import type { Transport } from './uci'

export function browserTransport(): Transport {
  const worker = new Worker(`${import.meta.env.BASE_URL}engine/stockfish-19-lite-single.js`)
  return {
    send: (command) => worker.postMessage(command),
    onLine: (handler) => {
      worker.onmessage = (e) => String(e.data).split('\n').forEach((line) => handler(line.trim()))
    },
    close: () => worker.terminate(),
  }
}
