// Collects the license of everything the app ships into public/licenses.txt, which the Credits panel links to.
// Run it after changing a dependency: node scripts/make-licenses.mjs

import { readFileSync, writeFileSync } from 'node:fs'

const read = (path) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n').trim()
const version = (name) => JSON.parse(read(`node_modules/${name}/package.json`)).version

const PARTS = [
  {
    name: `Stockfish.js ${version('stockfish')} (Stockfish 19, lite single-threaded build)`,
    note: `Stockfish.js 19 (c) 2026, Chess.com, LLC
Based on Stockfish (c) T. Romstad, M. Costalba, J. Kiiski, G. Linscott and other contributors.
Nets by Chris Bao (sscg13).
License: GNU General Public License, version 3. The full text is at the end of this file.
The engine files are unmodified. Source code for this version:
https://github.com/nmrugg/stockfish.js/tree/v${version('stockfish')}
https://github.com/official-stockfish/Stockfish`,
  },
  {
    name: 'Chess pieces (Cburnett)',
    note: `By Colin M.L. Burnett, https://en.wikipedia.org/wiki/User:Cburnett
License: GNU General Public License, version 2 or any later version. Used here under version 3.
The files are unmodified copies from https://github.com/lichess-org/lila/tree/master/public/piece/cburnett`,
  },
  { name: `chess.js ${version('chess.js')}`, note: read('node_modules/chess.js/LICENSE') },
  { name: `Figtree font ${version('@fontsource-variable/figtree')}`, note: read('node_modules/@fontsource-variable/figtree/LICENSE') },
  { name: `Playfair Display font ${version('@fontsource-variable/playfair-display')}`, note: read('node_modules/@fontsource-variable/playfair-display/LICENSE') },
  { name: `React ${version('react')}, React DOM ${version('react-dom')}, Scheduler ${version('scheduler')}`, note: read('node_modules/react/LICENSE') },
]

const line = '='.repeat(72)
const section = ({ name, note }) => `${line}\n${name}\n${line}\n\n${note}\n`

writeFileSync(
  'public/licenses.txt',
  `Chess Coach
Copyright (C) 2026 Lachin (lachinbro)

This program is free software: you can redistribute it and/or modify it
under the terms of the GNU General Public License, version 3, as published
by the Free Software Foundation.

This program is distributed in the hope that it will be useful, but WITHOUT
ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or
FITNESS FOR A PARTICULAR PURPOSE. See the license for details.

The logo (logo.svg, icon.svg and apple-touch-icon.png) is not covered by that
license. Copyright (C) 2026 Lachin (lachinbro), all rights reserved.

Source code: https://github.com/lachinbro/chess-coach

Chess Coach includes the parts listed below, each under its own license.

${PARTS.map(section).join('\n')}
${section({ name: 'GNU General Public License, version 3', note: read('LICENSE') })}`,
)
