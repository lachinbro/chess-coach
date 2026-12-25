// Talks to one Stockfish process. Knows nothing about judging or levels.

export interface Transport {
  send(command: string): void
  onLine(handler: (line: string) => void): void
  close(): void
}

/** Scores are from the side to move. `mate` is in moves: positive when the side to move mates. */
export interface Line {
  pv: string[]
  cp?: number
  mate?: number
}

export interface SearchResult {
  fen: string
  depth: number
  lines: Line[]
}

export interface SearchRequest {
  fen: string
  multiPv?: number
  depth?: number
  ms?: number
  only?: string[]
  /** Play at this Elo instead of full strength. */
  elo?: number
  onProgress?: (result: SearchResult) => void
}

interface Active {
  request: SearchRequest
  byDepth: Map<number, Line[]>
  best: SearchResult
  stopped: boolean
  resolve: (r: SearchResult & { bestMove: string | null }) => void
}

export class Engine {
  private active: Active | null = null
  private queue: Promise<unknown> = Promise.resolve()
  private waiters: { word: string; done: () => void }[] = []
  private options = new Map<string, string>()
  /** Goes up on every stop, so searches still waiting in line are dropped too. */
  private generation = 0
  private ready: Promise<void>

  constructor(private transport: Transport) {
    transport.onLine((line) => this.read(line))
    this.ready = this.ask('uci', 'uciok')
  }

  /** Runs after whatever is already running. Call stop() first to cut that short. */
  search(request: SearchRequest): Promise<SearchResult & { bestMove: string | null }> {
    const generation = this.generation
    const run = async () => {
      await this.ready
      const dropped = { fen: request.fen, depth: 0, lines: [], bestMove: null }
      if (generation !== this.generation) return dropped
      this.option('UCI_LimitStrength', request.elo ? 'true' : 'false')
      if (request.elo) this.option('UCI_Elo', String(request.elo))
      this.option('MultiPV', String(request.multiPv ?? 1))
      await this.ask('isready', 'readyok')
      if (generation !== this.generation) return dropped
      return new Promise<SearchResult & { bestMove: string | null }>((resolve) => {
        this.active = { request, byDepth: new Map(), best: { fen: request.fen, depth: 0, lines: [] }, stopped: false, resolve }
        this.transport.send(`position fen ${request.fen}`)
        let go = 'go'
        if (request.depth) go += ` depth ${request.depth}`
        if (request.ms) go += ` movetime ${request.ms}`
        if (request.only) go += ` searchmoves ${request.only.join(' ')}`
        this.transport.send(go)
      })
    }
    const result = this.queue.then(run)
    this.queue = result.catch(() => undefined)
    return result
  }

  stop() {
    this.generation++
    if (!this.active) return
    this.active.stopped = true
    this.transport.send('stop')
  }

  close() {
    this.transport.close()
  }

  private option(name: string, value: string) {
    if (this.options.get(name) === value) return
    this.options.set(name, value)
    this.transport.send(`setoption name ${name} value ${value}`)
  }

  private ask(command: string, word: string): Promise<void> {
    return new Promise((done) => {
      this.waiters.push({ word, done })
      this.transport.send(command)
    })
  }

  private read(line: string) {
    const waiter = this.waiters.findIndex((w) => line.startsWith(w.word))
    if (waiter >= 0) {
      this.waiters.splice(waiter, 1)[0].done()
      return
    }
    const active = this.active
    if (!active) return
    if (line.startsWith('bestmove')) {
      this.active = null
      const move = line.split(' ')[1]
      active.resolve({ ...active.best, bestMove: move && move !== '(none)' ? move : null })
      return
    }
    this.readInfo(line, active)
  }

  private readInfo(line: string, active: Active) {
    // The last lines after a stop mix two depths. Keep the last full set instead.
    if (active.stopped && active.best.lines.length) return
    const match = /^info depth (\d+) .*?multipv (\d+) score (cp|mate) (-?\d+) (.*?)pv (.+)$/.exec(line)
    if (!match || /upperbound|lowerbound/.test(match[5])) return
    const depth = Number(match[1])
    const index = Number(match[2]) - 1
    const lines = active.byDepth.get(depth) ?? []
    lines[index] = { pv: match[6].trim().split(' '), [match[3]]: Number(match[4]) }
    active.byDepth.set(depth, lines)
    // A depth counts only once every candidate has been scored at it.
    if (index === 0) active.byDepth.delete(depth - 2)
    const wanted = Math.max(active.best.lines.length, 1)
    const complete = lines.length >= wanted && !lines.includes(undefined as never) && Object.keys(lines).length === lines.length
    if (complete && depth >= active.best.depth) {
      active.best = { fen: active.request.fen, depth, lines: lines.slice() }
      active.request.onProgress?.(active.best)
    }
  }
}
