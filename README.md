# Chess Coach

A chess training app for the phone's browser. You play full games against a coach. Before each of your moves counts, the coach rates it, explains it in plain English, and lets you keep it, try again, or see the coach's move.

Everything runs in the browser. Stockfish judges the moves, and written rules turn its results into words. There is no server, no account and no AI model. Games are saved on the device.

## Run it

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
npm run dev
```

To open it on a phone on the same Wi-Fi, build it and serve it to the network:

```bash
npm run build
npm run phone
```

Run the tests with `npm test`. They play whole games against the real engine, so they take a few minutes.

## Move sound

The move sound is made for this app by `scripts/make-move-sound.mjs`, so it needs no license or credit. Change the numbers there and run `node scripts/make-move-sound.mjs` to try another one.

## Where things are

| Folder | What it does |
|---|---|
| `src/rules` | Board analysis and typed moves |
| `src/engine` | Talks to Stockfish, and the judge that rates moves |
| `src/opponent` | The coach's playing levels |
| `src/ratings` | Ratings and accuracy |
| `src/explain` | Written explanations and threat arrows |
| `src/game` | The game itself and saving |
| `src/screens` | What you see |
| `src/config.ts` | Every number worth tuning |

## License

Copyright (C) 2026 Lachin (lachinbro)

Chess Coach is free software under the [GNU General Public License, version 3](LICENSE). It comes with no warranty.

**The logo is not covered by that license.** `public/logo.svg`, `public/icon.svg` and `public/apple-touch-icon.png` are Copyright (C) 2026 Lachin (lachinbro), all rights reserved. If you publish your own version of this app, please use a different logo.

It includes these parts, each under its own license. The full texts and notices are in [`public/licenses.txt`](public/licenses.txt), which also ships with the app and is linked from its Credits panel.

| Part | License |
|---|---|
| [Stockfish.js 19.0.2](https://github.com/nmrugg/stockfish.js/tree/v19.0.2), based on [Stockfish](https://github.com/official-stockfish/Stockfish), unmodified, in `public/engine` | GPL-3.0 |
| Chess pieces by [Colin M.L. Burnett](https://en.wikipedia.org/wiki/User:Cburnett) (Cburnett), from [lichess](https://github.com/lichess-org/lila/tree/master/public/piece/cburnett), in `public/pieces` | GPLv2 or later |
| [chess.js](https://github.com/jhlywa/chess.js) | BSD-2-Clause |
| [Figtree](https://github.com/erikdkennedy/figtree) font | SIL Open Font License 1.1 |
| [Playfair Display](https://github.com/clauseggers/Playfair-Display) font | SIL Open Font License 1.1 |
| [React](https://github.com/facebook/react) | MIT |

After changing a dependency, run `node scripts/make-licenses.mjs` to update the notices.
