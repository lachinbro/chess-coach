// Turns engine results into short plain English. Nothing is said unless it was checked on the board
// or follows from the engine's own line.

import { Chess } from 'chess.js'
import { MAX_ARROWS, MAX_WORDS, RATING } from '../config'
import type { Judgement } from '../engine/judge'
import type { Line } from '../engine/uci'
import type { Verdict } from '../ratings/rate'
import { materialOffered } from '../ratings/rate'
import { Board, VALUE, other, toIndex, toSquare, type Color, type PieceType } from '../rules/board'
import { PIECE_NAME, colorName, mateInOne, passTurn, plain, play, turnOf, type Played } from '../rules/position'
import { threatsOf, type On, type Threat } from './threats'

export interface Arrow {
  from: string
  to: string
  kind: 'reply' | 'target'
}

export interface Explanation {
  text: string
  arrows: Arrow[]
}

export interface LastMove {
  to: string
  captured: boolean
}

/** Who is speaking about whose pieces. */
interface Voice {
  attacker: 'The' | 'My' | 'Your'
  victim: string
}

const an = (type: PieceType) => `a ${PIECE_NAME[type]}`
const words = (s: string) => s.split(/\s+/).filter(Boolean).length

/** Adds sentences in order of importance while they fit. */
function fit(sentences: (string | null | undefined | false)[], max = 3): string {
  const out: string[] = []
  for (const s of sentences) {
    if (!s || out.length >= max) continue
    if (words([...out, s].join(' ')) <= MAX_WORDS) out.push(s)
  }
  return out.join(' ')
}

/* ---------- my move ---------- */

export function explainMove(j: Judgement, verdict: Verdict, last?: LastMove): Explanation {
  const mine = play(j.fen, j.mine.pv[0])!
  if (mine.san.endsWith('#')) return { text: 'Checkmate! The king is attacked and has no way out.', arrows: [] }
  const weak = ['Blunder', 'Mistake', 'Miss'].includes(verdict.rating)
  return weak ? explainWeak(j, verdict, mine) : explainGood(j, verdict, mine, last)
}

function explainWeak(j: Judgement, verdict: Verdict, mine: Played): Explanation {
  const me = turnOf(j.fen)
  const opp = colorName(other(me))
  const reply = j.mine.pv[1] ? play(mine.after, j.mine.pv[1]) : null
  const plays = reply && `${opp} can play ${plain(reply.san)}${reply.move.captured ? ` and take your ${PIECE_NAME[reply.move.captured]}` : ''}`
  const chance = verdict.rating === 'Miss' && `${opp}'s last move gave you a chance, and this lets it slip.`
  if (!reply) return { text: fit([chance, endedText(mine)]), arrows: [] }

  const san = plain(reply.san)
  const lead = leadClause(mine)
  const threats = threatsOf(mine.after, reply.uci)
  const top = threats[0]
  const voice: Voice = { attacker: 'The', victim: 'your' }
  const change = materialChange(j.fen, j.mine.pv, me)
  const arrows = arrowsFor(reply, top)

  if (top?.kind === 'mate') {
    return { text: fit([`${lead}, but ${opp} can play ${san}, and that's checkmate.`, top.backRank && 'Your king is stuck behind its own pawns.']), arrows }
  }
  if (j.mine.mate !== undefined && j.mine.mate < 0) {
    return { text: fit([chance, `${lead}, but after ${san} ${opp} can force checkmate.`, top && top.kind !== 'capture' && threatSentence(top, voice)]), arrows }
  }
  if (top?.kind === 'capture') return { text: fit([chance, ...replyCaptures(mine, reply, top, lead, opp, me)]), arrows }

  const loses = change !== null && change <= -1 && 'If you both play well from there, you end up losing material.'
  if (top) {
    const enough = ['double', 'trapped', 'mateThreat', 'promotion'].includes(top.kind)
    return { text: fit([chance, `${lead}, but ${plays}.`, threatSentence(top, voice, true), !enough && loses]), arrows }
  }
  if (loses) return { text: fit([chance, `${lead}, but ${plays}.`, loses]), arrows }

  const keeps = change !== null && change >= 0
  const { winMine } = verdict
  const verdictText =
    winMine >= 55
      ? `You're still doing well, but this gives up a good part of your advantage.`
      : winMine >= 45
        ? `${keeps ? "This isn't losing anything, but" : 'After this,'} ${opp} gets a level game after ${san}.`
        : `${keeps ? "This isn't losing anything, but" : 'After this,'} ${opp} gets the easier game after ${san}.`
  return { text: fit([chance, specialCost(mine), verdictText.replace(/^After this, (.*) after (\S+)\.$/, 'After $2, $1.')]), arrows: [] }
}

function replyCaptures(mine: Played, reply: Played, top: Extract<Threat, { kind: 'capture' }>, lead: string, opp: string, me: Color): (string | false)[] {
  const san = plain(reply.san)
  const before = Board.fromFen(mine.before)
  const now = Board.fromFen(mine.after)
  const sq = toIndex(top.target.sq)
  const name = PIECE_NAME[top.target.type]
  const lost = VALUE[top.target.type]
  if (top.target.sq === mine.move.to && mine.move.captured) {
    const got = VALUE[mine.move.captured]
    const cost = !top.recaptured && got < lost && `You give up ${an(top.target.type)} and get only ${an(mine.move.captured)} for it.`
    return [`${lead}, but ${opp} can take back with ${san}.`, cost || (top.gain > got && 'You lose more there than you win.')]
  }
  const movedHere = top.target.sq === mine.move.to
  const wasGuarding = !movedHere && before.attacksFrom(toIndex(mine.move.from)).includes(sq) && !now.attackers(sq, me).includes(toIndex(mine.move.to))
  const already = !movedHere && before.exchange(sq, other(me)) > 0
  const reason = already
    ? 'It was already under attack, and this move leaves it there.'
    : wasGuarding
      ? `Your ${PIECE_NAME[mine.move.piece]} was protecting it before this move.`
      : top.undefended
        ? 'Nothing is protecting it.'
        : top.gain === lost - VALUE[top.attacker.type]
          ? `You would lose ${an(top.target.type)} for ${an(top.attacker.type)}.`
          : `${opp} comes out ahead in that exchange.`
  return [`${lead}, but ${opp} can play ${san} and take your ${name}.`, reason]
}

/** What my move does, as the start of a sentence. */
function leadClause({ move, before, after, san, uci }: Played): string {
  const name = PIECE_NAME[move.piece]
  if (move.isKingsideCastle() || move.isQueensideCastle()) return 'You castle'
  if (move.promotion) return `You get a new ${PIECE_NAME[move.promotion]}`
  if (move.captured) {
    const back = Board.fromFen(after).exchange(toIndex(move.to), move.color === 'w' ? 'b' : 'w')
    return back === 0 ? `You win ${an(move.captured)}` : `You take the ${PIECE_NAME[move.captured]} on ${move.to}`
  }
  if (losesCastling(before, move.piece)) return 'Moving your king gives up castling'
  if (san.endsWith('+')) return `Your ${name} gives check`
  const attack = threatsOf(before, uci).find((t) => t.kind === 'attack' || t.kind === 'double' || t.kind === 'trapped')
  if (attack) {
    const target = attack.kind === 'double' ? attack.targets[0] : attack.target
    return `Your ${name} attacks the ${PIECE_NAME[target.type]} on ${target.sq}`
  }
  return `Your ${name} goes to ${move.to}`
}

function losesCastling(fen: string, piece: PieceType): boolean {
  const rights = fen.split(' ')[2]
  return piece === 'k' && (turnOf(fen) === 'w' ? /[KQ]/ : /[kq]/).test(rights)
}

function specialCost({ move, before }: Played): string | false {
  if (move.isKingsideCastle() || move.isQueensideCastle()) return false
  return losesCastling(before, move.piece) && 'Moving your king means you can no longer castle.'
}

function endedText({ after }: Played): string {
  const game = new Chess(after)
  if (game.isStalemate()) return 'This is stalemate. The other side has no legal move, so the game is a draw.'
  return 'This ends the game in a draw.'
}

/* ---------- good moves ---------- */

function explainGood(j: Judgement, verdict: Verdict, mine: Played, last?: LastMove): Explanation {
  const me = turnOf(j.fen)
  const opp = colorName(other(me))
  const reply = j.mine.pv[1] ? play(mine.after, j.mine.pv[1]) : null
  if (!reply) return { text: endedText(mine), arrows: [] }
  const stronger = verdict.rating === 'Good' && verdict.loss >= RATING.strongerLoss
  const top = threatsOf(mine.after, reply.uci)[0]
  // After a sound move only something that needs an answer deserves an arrow.
  const serious = top && (stronger || ['mateThreat', 'double', 'trapped'].includes(top.kind))
  const reasons = whyItWorks(j.mine, mine, verdict, opp, last)
  const text = stronger
    ? fit([reasons[0] === NOTHING_SPECIAL ? null : reasons[0], 'This is good, but there was something stronger.', serious && `Watch out for ${plain(reply.san)}.`])
    : fit([reasons[0], reasons[1], serious ? `Watch out for ${plain(reply.san)}.` : `${opp}'s most likely reply is ${plain(reply.san)}.`])
  return { text, arrows: serious ? arrowsFor(reply, top) : [] }
}

const NOTHING_SPECIAL = 'This keeps your chances about as good as they were.'

/** True things in favor of a move, most important first. Never empty. */
function whyItWorks(line: Line, mine: Played, verdict: Verdict | null, opp: string, last?: LastMove): string[] {
  const { move, before, after } = mine
  const me = move.color
  const them = other(me)
  const was = Board.fromFen(before)
  const now = Board.fromFen(after)
  const from = toIndex(move.from)
  const to = toIndex(move.to)
  const name = PIECE_NAME[move.piece]
  const voice: Voice = { attacker: 'Your', victim: `${opp}'s` }
  const out: string[] = []
  const castled = move.isKingsideCastle() || move.isQueensideCastle()

  if (new Chess(before).moves().length === 1) out.push('This is your only legal move.')
  if (line.mate !== undefined && line.mate > 0) out.push('This leads to checkmate by force.')
  if (verdict?.rating === 'Brilliant') {
    const offered = now.loose(me).find(({ sq }) => now.exchange(sq, them) > was.exchange(sq, them))
    if (offered) {
      const piece = `${PIECE_NAME[now.cells[offered.sq]!.type]} on ${toSquare(offered.sq)}`
      out.push(`You offer your ${piece} on purpose, and ${verdict.winMine >= 60 ? 'you get the better game' : 'you are not worse'} even if ${opp} takes it.`)
    }
  }

  const threats = threatsOf(before, mine.uci)
  const tookBack = move.captured && last?.captured && last.to === move.to
  const win = threats.find((t) => t.kind === 'capture')
  if (tookBack) out.push(`You take back on ${move.to}, so you don't fall behind.`)
  else if (win?.kind === 'capture') {
    if (win.gain === VALUE[win.target.type]) out.push(`You win ${an(win.target.type)}${win.undefended ? ', because nothing was protecting it' : ''}.`)
    else if (win.gain === VALUE[win.target.type] - VALUE[win.attacker.type]) out.push(`You win ${an(win.target.type)} for ${an(win.attacker.type)}.`)
    else out.push(`The exchange on ${move.to} wins you material.`)
  } else if (move.captured && now.capturers(to, them).length && VALUE[move.captured] === VALUE[move.piece]) {
    out.push(`This trades your ${name} for ${opp}'s ${PIECE_NAME[move.captured]} on ${move.to}.`)
  } else if (move.captured && now.exchange(to, them) === 0) out.push(`You take the ${PIECE_NAME[move.captured]} on ${move.to}.`)

  const threat = threats.find((t) => t.kind !== 'capture')
  if (threat) out.push(threatSentence(threat, voice))
  if (move.promotion && threat?.kind !== 'promotion') out.push(`Your pawn becomes ${an(move.promotion)}.`)

  if (was.inCheck(me)) out.push('This gets you out of check.')
  const danger = was.inCheck(me) ? null : mateInOne(passTurn(before)!)
  if (danger && !mateInOne(after)) out.push(`This stops ${plain(danger.san)}, which would have been checkmate.`)
  if (!tookBack && !move.captured && move.piece !== 'k' && was.exchange(from, them) > 0 && now.exchange(to, them) === 0) out.push(`Your ${name} was under attack, and it's safe on ${move.to}.`)
  const saved = was.loose(me).find(({ sq }) => sq !== from && now.cells[sq] && now.exchange(sq, them) === 0 && now.attacksFrom(to).includes(sq))
  if (saved) out.push(`This protects your ${PIECE_NAME[now.cells[saved.sq]!.type]} on ${toSquare(saved.sq)}.`)
  else {
    const covered = was.loose(me).find(({ sq }) => sq !== from && now.cells[sq] && now.exchange(sq, them) === 0)
    if (covered) out.push(`Your ${PIECE_NAME[now.cells[covered.sq]!.type]} on ${toSquare(covered.sq)} was in danger, and now it's safe.`)
  }

  if (castled) out.push('Castling moves your king away from the center and brings your rook into play.')
  if (move.san.includes('+') && threat?.kind !== 'double') out.push(`Your ${name} gives check.`)
  if (move.piece === 'p' && now.isPassedPawn(to) && endgame(now)) out.push('No enemy pawn can stop this pawn, and it moves closer to becoming a queen.')

  const opening = Number(before.split(' ')[5]) <= 12
  const homeRank = me === 'w' ? '1' : '8'
  const homeFiles = move.piece === 'n' ? 'bg' : move.piece === 'b' ? 'cf' : ''
  if (opening && !move.captured && homeFiles.includes(move.from[0]) && move.from[1] === homeRank && homeFiles) out.push(`This brings a new piece into the game.`)
  if (opening && !castled && !move.promotion) {
    const center = [27, 28, 35, 36]
    if (move.piece === 'p' && center.includes(to)) out.push('The pawn takes space in the center.')
    else if ((move.piece === 'n' || move.piece === 'p') && now.attacksFrom(to).some((i) => center.includes(i))) {
      const sq = now.attacksFrom(to).filter((i) => center.includes(i)).map(toSquare)
      out.push(`Your ${name} helps control ${sq.join(' and ')} in the center.`)
    }
  }
  if (move.piece === 'r' && now.isOpenFile(to % 8) && move.from[0] !== move.to[0]) out.push(`Your rook takes the open ${move.to[0]}-file.`)

  if (!out.length) out.push(...quietReasons(mine, was, now))
  if (!out.length) out.push(NOTHING_SPECIAL)
  return out
}

/** Smaller plus points, for moves with nothing bigger to say. */
function quietReasons({ move }: Played, was: Board, now: Board): string[] {
  const out: string[] = []
  const me = move.color
  const from = toIndex(move.from)
  const to = toIndex(move.to)
  const name = PIECE_NAME[move.piece]
  const exits = (b: Board) => b.attacksFrom(b.king(me)).filter((i) => !b.cells[i] && !b.attackers(i, other(me)).length).length
  if (move.piece === 'p' && exits(was) === 0 && exits(now) > 0) out.push('This gives your king an escape square.')
  const opened = now.cells.findIndex((p, i) => {
    if (p?.color !== me || i === to || !['b', 'r', 'q'].includes(p.type)) return false
    return now.attacksFrom(i).length >= was.attacksFrom(i).length + 2
  })
  if (opened >= 0) out.push(`This opens a line for your ${PIECE_NAME[now.cells[opened]!.type]} on ${toSquare(opened)}.`)
  if (move.piece === 'k' && endgame(now) && fromCenter(to) < fromCenter(from)) out.push('With few pieces left, your king is stronger near the center.')
  if (!['p', 'k'].includes(move.piece) && now.attacksFrom(to).length >= was.attacksFrom(from).length + 2) out.push(`Your ${name} reaches more squares from ${move.to}.`)
  return out
}

const fromCenter = (i: number) => Math.max(Math.abs((i % 8) - 3.5), Math.abs(Math.floor(i / 8) - 3.5))

function endgame(b: Board) {
  return b.material('w') + b.material('b') - b.cells.filter((p) => p?.type === 'p').length <= 26
}

/* ---------- the coach's move ---------- */

/** `tried`: the move the player had on the board, with its line, so the text can say what is now avoided. */
export function explainCoachMove(fen: string, line: Line, tried?: Line, last?: LastMove): Explanation {
  const mine = play(fen, line.pv[0])!
  if (mine.san.endsWith('#')) return { text: `${plain(mine.san)} is checkmate. The king is attacked and has no way out.`, arrows: [] }
  const me = turnOf(fen)
  const opp = colorName(other(me))
  const reply = line.pv[1] ? play(mine.after, line.pv[1]) : null
  const reasons = whyItWorks(line, mine, null, opp, last)
  if (!reply) return { text: fit(reasons), arrows: [] }
  const san = plain(reply.san)

  const canCastle = new Chess(reply.after).moves({ verbose: true }).some((m) => m.isKingsideCastle() || m.isQueensideCastle())
  const takesBack = mine.move.captured && reply.move.captured && reply.move.to === mine.move.to
  const even = takesBack && VALUE[mine.move.captured!] === VALUE[mine.move.piece]
  const expected = takesBack && (canCastle || even)
    ? `After ${opp} takes back with ${san}, ${canCastle ? 'you can castle' : 'the trade is even'}.`
    : `Expect ${san} next.`
  return {
    text: fit([reasons[0], avoided(mine, tried, opp), expected, developmentLead(reply, me, opp), reasons[1]]),
    arrows: [{ from: reply.move.from, to: reply.move.to, kind: 'reply' }],
  }
}

/** The reply that spoiled the player's own idea, if the coach's move really takes it away. */
function avoided(mine: Played, tried: Line | undefined, opp: string): string | false {
  if (!tried?.pv[1] || tried.pv[0] === mine.uci) return false
  const theirs = play(mine.before, tried.pv[0])
  const spoiler = theirs && play(theirs.after, tried.pv[1])
  if (!spoiler) return false
  const was = threatsOf(theirs.after, tried.pv[1])[0]
  if (was?.kind !== 'double') return false
  const now = play(mine.after, tried.pv[1])
  const still = now && threatsOf(mine.after, tried.pv[1]).some((t) => t.kind === 'double' || t.kind === 'mateThreat' || t.kind === 'mate' || t.kind === 'capture')
  return !still && `Now ${opp}'s ${plain(spoiler.san)} no longer attacks two things at once.`
}

function developmentLead(reply: Played, me: Color, opp: string): string | false {
  if (Number(reply.after.split(' ')[5]) > 10) return false
  const board = Board.fromFen(reply.after)
  const them = other(me)
  const start = Board.fromFen(new Chess().fen())
  const out = board.cells.some((p, i) => p?.color === them && p.type !== 'p' && !(start.cells[i]?.color === them && start.cells[i]!.type === p.type))
  if (out || board.developed(me) < 1) return false
  return `You have a piece out already, and ${opp} has none.`
}

/** A clue that does not name the move. */
export function hintFor(fen: string, uci: string): string {
  const { move, san } = play(fen, uci)!
  if (san.endsWith('#')) return 'There is a checkmate here. Can you find it? Tap again to see it.'
  if (move.isKingsideCastle() || move.isQueensideCastle()) return "Here's a clue: think about your king's safety. Tap again to see the move."
  const what = move.captured ? 'Is there something it can take?' : san.endsWith('+') ? 'Can it give check?' : 'Is there a better square for it?'
  return `Here's a clue: look at your ${PIECE_NAME[move.piece]} on ${move.from}. ${what} Tap again to see the move.`
}

/* ---------- the opponent's own move ---------- */

/** "I play Qg5. My queen attacks your knight on e5 and your pawn on g2." */
export function announceReply(fen: string, uci: string): string {
  const played = play(fen, uci)!
  const san = plain(played.san)
  const { move } = played
  const threats = threatsOf(fen, uci)
  if (played.san.endsWith('#')) return `I play ${san}. That's checkmate.`
  const threat = threats.find((t) => t.kind !== 'capture')
  return fit([
    move.captured ? `I play ${san} and take your ${PIECE_NAME[move.captured]}.` : `I play ${san}.`,
    threat ? threatSentence(threat, { attacker: 'My', victim: 'your' }) : played.san.endsWith('+') && "You're in check.",
  ])
}

/* ---------- shared ---------- */

function threatSentence(t: Threat, v: Voice, then = false): string {
  const a = (on: On) => `${v.attacker} ${PIECE_NAME[on.type]}`
  const w = (on: On) => `${v.victim} ${PIECE_NAME[on.type]} on ${on.sq}`
  const now = then ? ' then' : ''
  switch (t.kind) {
    case 'mate':
      return "That's checkmate."
    case 'capture':
      return `${a(t.attacker)}${now} takes ${w(t.target)}.`
    case 'promotion':
      return `${v.attacker} pawn${now} becomes ${an(t.type)}.`
    case 'mateThreat':
      return `That threatens ${plain(t.san)}, which would be checkmate.`
    case 'double':
      if (t.check) return `${a(t.attacker)}${now} gives check and attacks ${w(t.targets[0])} at the same time.`
      return `${a(t.attacker)}${now} attacks ${w(t.targets[0])} and ${w(t.targets[1])}${v.attacker === 'My' ? '' : ' at the same time'}.`
    case 'trapped':
      return `${a(t.attacker)}${now} attacks ${w(t.target)}, which has no safe square to go to.`
    case 'discovered':
      return `That opens a line for the ${PIECE_NAME[t.attacker.type]} on ${t.attacker.sq}, which${now} attacks ${w(t.target)}.`
    case 'pin':
      return `${a(t.attacker)}${now} pins ${w(t.target)} to ${v.victim} ${PIECE_NAME[t.behind.type]}.`
    case 'skewer':
      return `${a(t.attacker)}${now} attacks ${w(t.target)}, with ${v.victim} ${PIECE_NAME[t.behind.type]} on ${t.behind.sq} right behind it.`
    case 'attack':
      return `${a(t.attacker)}${now} attacks ${w(t.target)}.`
  }
}

function arrowsFor(reply: Played, top?: Threat): Arrow[] {
  const out: Arrow[] = [{ from: reply.move.from, to: reply.move.to, kind: 'reply' }]
  if (top?.kind === 'double') out.push(...top.targets.map((t) => ({ from: top.attacker.sq, to: t.sq, kind: 'target' as const })))
  else if (top?.kind === 'mateThreat') out.push({ from: top.from, to: top.to, kind: 'target' })
  else if (top && 'target' in top && top.kind !== 'capture') out.push({ from: top.attacker.sq, to: top.target.sq, kind: 'target' })
  return out.slice(0, MAX_ARROWS)
}

/**
 * How much material `me` gains (or loses, below 0) along the engine's line, in pawns.
 * Read at the last quiet moment, when nothing is left hanging. Null when the line never settles.
 */
export function materialChange(fen: string, pv: string[], me: Color): number | null {
  const start = Board.fromFen(fen)
  const balance = (b: Board) => b.material(me) - b.material(other(me))
  let at = fen
  let result: number | null = null
  pv.forEach((uci, n) => {
    const played = at && play(at, uci)
    if (!played) return void (at = '')
    at = played.after
    const board = Board.fromFen(at)
    const side = turnOf(at)
    if (n >= 1 && !board.inCheck(side) && !board.loose(other(side)).length) result = balance(board) - balance(start)
  })
  return result
}

export { materialOffered }
