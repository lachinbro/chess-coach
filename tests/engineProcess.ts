import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import type { Transport } from '../src/engine/uci'

/** The same engine files the app ships, run by Node instead of a Web Worker. */
export function nodeTransport(): Transport {
  const child = spawn(process.execPath, [resolve('node_modules/stockfish/bin/stockfish-19-lite-single.js')], { stdio: ['pipe', 'pipe', 'ignore'] })
  let rest = ''
  let handler: (line: string) => void = () => {}
  child.stdout.on('data', (data) => {
    const lines = (rest + data).split('\n')
    rest = lines.pop()!
    lines.forEach((l) => handler(l.trim()))
  })
  return {
    send: (command) => void child.stdin.write(command + '\n'),
    onLine: (h) => (handler = h),
    close: () => void child.kill(),
  }
}
