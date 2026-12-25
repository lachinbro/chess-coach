// Makes public/sounds/move.wav from plain math, so the sound is our own and needs no license or credit.
// Run it with: node scripts/make-move-sound.mjs

import { mkdirSync, writeFileSync } from 'node:fs'

const RATE = 44100
const SECONDS = 0.08
const PEAK = 0.32

/** A tone that starts softly over `rise` seconds and then dies away. */
const tick = (t, { at, pitch, level, rise, fade }) => {
  const s = t - at
  if (s < 0) return 0
  const start = s < rise ? 0.5 - 0.5 * Math.cos((Math.PI * s) / rise) : 1
  return level * start * Math.exp(-s / fade) * Math.sin(2 * Math.PI * pitch * s)
}

const PARTS = [
  { at: 0, pitch: 1050, level: 0.14, rise: 0.001, fade: 0.003 }, // the piece touches the board
  { at: 0.011, pitch: 1750, level: 1, rise: 0.0016, fade: 0.0046 }, // and is set down
  { at: 0.011, pitch: 880, level: 0.35, rise: 0.002, fade: 0.007 }, // a little warmth underneath
]

const samples = Array.from({ length: Math.round(RATE * SECONDS) }, (_, i) => PARTS.reduce((sum, part) => sum + tick(i / RATE, part), 0))
const loudest = samples.reduce((max, v) => Math.max(max, Math.abs(v)), 0)

const wav = Buffer.alloc(44 + samples.length * 2)
wav.write('RIFF', 0)
wav.writeUInt32LE(36 + samples.length * 2, 4)
wav.write('WAVEfmt ', 8)
wav.writeUInt32LE(16, 16)
wav.writeUInt16LE(1, 20) // PCM
wav.writeUInt16LE(1, 22) // mono
wav.writeUInt32LE(RATE, 24)
wav.writeUInt32LE(RATE * 2, 28)
wav.writeUInt16LE(2, 32)
wav.writeUInt16LE(16, 34)
wav.write('data', 36)
wav.writeUInt32LE(samples.length * 2, 40)
samples.forEach((v, i) => wav.writeInt16LE(Math.round((v / loudest) * PEAK * 32767), 44 + i * 2))

mkdirSync('public/sounds', { recursive: true })
writeFileSync('public/sounds/move.wav', wav)
