// A normalized message store: ids in order, messages by id. Rows can subscribe to the whole
// list (the naive way) or to one id (stage 1), so the cost of a token is a choice, not a given.

import { makeTranscript, replyTokens, type Msg } from './data'

type Listener = () => void

export class Store {
  private ids: string[] = []
  private byId = new Map<string, Msg>()
  private all: Msg[] = []
  private allDirty = false
  private listListeners = new Set<Listener>()
  private allListeners = new Set<Listener>()
  private idListeners = new Map<string, Set<Listener>>()
  private next = 0

  constructor(count: number) {
    for (const m of makeTranscript(count)) {
      this.ids.push(m.id)
      this.byId.set(m.id, m)
    }
    this.all = this.ids.map((id) => this.byId.get(id)!)
    this.next = count
  }

  getIds = (): string[] => this.ids
  getMsg = (id: string): Msg => this.byId.get(id)!

  // The naive snapshot: a fresh array after any change, so every subscriber sees "everything changed".
  getAll = (): Msg[] => {
    if (this.allDirty) {
      this.all = this.ids.map((id) => this.byId.get(id)!)
      this.allDirty = false
    }
    return this.all
  }

  subscribeIds = (fn: Listener): (() => void) => {
    this.listListeners.add(fn)
    return () => this.listListeners.delete(fn)
  }

  subscribeAll = (fn: Listener): (() => void) => {
    this.allListeners.add(fn)
    return () => this.allListeners.delete(fn)
  }

  subscribeMsg = (id: string, fn: Listener): (() => void) => {
    let set = this.idListeners.get(id)
    if (!set) this.idListeners.set(id, (set = new Set()))
    set.add(fn)
    return () => set!.delete(fn)
  }

  add(role: Msg['role'], text: string, streaming = false, fresh = false): string {
    const id = 'm' + this.next++
    this.byId.set(id, { id, role, text, streaming, fresh })
    this.ids = [...this.ids, id]
    this.allDirty = true
    this.listListeners.forEach((f) => f())
    this.allListeners.forEach((f) => f())
    return id
  }

  patch(id: string, text: string, streaming: boolean): void {
    const prev = this.byId.get(id)!
    this.byId.set(id, { ...prev, text, streaming })
    this.allDirty = true
    this.idListeners.get(id)?.forEach((f) => f())
    this.allListeners.forEach((f) => f())
  }
}

export type StreamEvent = 'start' | 'end'

// Plays a reply into the store at a set speed. Unbatched, every token is its own update;
// batched, tokens wait for the next animation frame and land as one update.
export class Streamer {
  private timer = 0
  private wait = 0
  private raf = 0
  private pending = ''
  private replyId = ''
  private text = ''
  private replies = 0
  onEvent: (e: StreamEvent) => void = () => {}

  constructor(
    private store: Store,
    public tokensPerSecond: number,
    public batched: boolean,
  ) {}

  get active(): boolean {
    return this.timer !== 0 || this.wait !== 0
  }

  // `delay` holds the reply empty for a moment first, the way a model thinks before its first token.
  start(delay = 0): void {
    this.stop()
    const tokens = replyTokens(1000 + this.replies++)
    this.text = ''
    this.replyId = this.store.add('assistant', '', true, true)
    this.onEvent('start')
    if (delay > 0) {
      this.wait = window.setTimeout(() => {
        this.wait = 0
        this.run(tokens)
      }, delay)
    } else this.run(tokens)
  }

  private run(tokens: string[]): void {
    let i = 0
    let last = performance.now()
    let owed = 0
    this.timer = window.setInterval(() => {
      const now = performance.now()
      owed += ((now - last) / 1000) * this.tokensPerSecond
      last = now
      const n = Math.floor(owed)
      if (n === 0) return
      owed -= n
      const chunk = tokens.slice(i, i + n).join('')
      i += n
      if (this.batched) this.queue(chunk)
      else this.flush(chunk)
      if (i >= tokens.length) this.finish()
    }, 8)
  }

  stop(): void {
    if (this.timer) window.clearInterval(this.timer)
    if (this.wait) window.clearTimeout(this.wait)
    if (this.raf) cancelAnimationFrame(this.raf)
    const wasActive = this.timer !== 0 || this.wait !== 0
    this.timer = 0
    this.wait = 0
    this.raf = 0
    if (wasActive) {
      this.flush('')
      this.onEvent('end')
    }
  }

  private queue(chunk: string): void {
    this.pending += chunk
    if (!this.raf) {
      this.raf = requestAnimationFrame(() => {
        this.raf = 0
        this.flush('')
      })
    }
  }

  private flush(chunk: string): void {
    this.text += this.pending + chunk
    this.pending = ''
    this.store.patch(this.replyId, this.text, this.timer !== 0)
  }

  private finish(): void {
    window.clearInterval(this.timer)
    this.timer = 0
    if (this.raf) cancelAnimationFrame(this.raf)
    this.raf = 0
    this.flush('')
    this.store.patch(this.replyId, this.text, false)
    this.onEvent('end')
  }
}
