// Live measurements, collected outside React so measuring costs almost nothing.
// INP from Event Timing, frame times from requestAnimationFrame, long frames from the
// Long Animation Frames API, DOM size from a count every half second.

export interface Inp {
  total: number
  inputDelay: number
  processing: number
  presentation: number
  interactions: number
}

export interface Snapshot {
  inp: Inp | null
  p50: number
  p95: number
  p99: number
  frames: number
  longFrames: number | null
  longFrameMs: number | null
  domNodes: number
  rowsMounted: number
  rowsTotal: number
  heapMb: number | null
  seconds: number
}

interface EventEntry extends PerformanceEntry {
  interactionId?: number
  processingStart: number
  processingEnd: number
}

const FRAME_CAP = 60 * 120

class Metrics {
  private frames: number[] = []
  private lastFrame = 0
  private longFrames = 0
  private longFrameMs = 0
  private loafSupported = PerformanceObserver.supportedEntryTypes?.includes('long-animation-frame') ?? false
  private worst = new Map<number, EventEntry>()
  private since = performance.now()
  private domNodes = 0
  private rowsMounted = 0
  rowsTotal = 0
  private listeners = new Set<() => void>()
  private snap: Snapshot = this.compute()

  private started = false

  start(): void {
    if (this.started) return
    this.started = true
    const tick = (t: number) => {
      if (this.lastFrame) {
        this.frames.push(t - this.lastFrame)
        if (this.frames.length > FRAME_CAP) this.frames.shift()
      }
      this.lastFrame = t
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)

    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as EventEntry[]) {
          if (!e.interactionId || e.startTime < this.since) continue
          const prev = this.worst.get(e.interactionId)
          if (!prev || e.duration > prev.duration) this.worst.set(e.interactionId, e)
        }
      }).observe({ type: 'event', buffered: false, durationThreshold: 16 } as PerformanceObserverInit)
    } catch {
      /* Event Timing not supported: INP stays empty. */
    }

    if (this.loafSupported) {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (e.startTime < this.since) continue
          this.longFrames++
          this.longFrameMs += e.duration
        }
      }).observe({ type: 'long-animation-frame', buffered: false })
    }

    window.setInterval(() => {
      this.domNodes = document.getElementsByTagName('*').length
      this.rowsMounted = document.querySelectorAll('[data-row]').length
      this.snap = this.compute()
      this.listeners.forEach((f) => f())
    }, 500)
  }

  reset(): void {
    this.frames = []
    this.lastFrame = 0
    this.longFrames = 0
    this.longFrameMs = 0
    this.worst.clear()
    this.since = performance.now()
    this.snap = this.compute()
    this.listeners.forEach((f) => f())
  }

  private compute(): Snapshot {
    const sorted = [...(this.frames ?? [])].sort((a, b) => a - b)
    const at = (q: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : 0)
    // INP: the worst interaction, or the 98th percentile once there are 50 or more.
    const all = [...(this.worst?.values() ?? [])].sort((a, b) => b.duration - a.duration)
    const e = all.length ? all[Math.min(all.length - 1, Math.floor(all.length / 50))] : null
    const mem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory
    return {
      inp: e
        ? {
            total: e.duration,
            inputDelay: Math.max(0, e.processingStart - e.startTime),
            processing: Math.max(0, e.processingEnd - e.processingStart),
            presentation: Math.max(0, e.startTime + e.duration - e.processingEnd),
            interactions: all.length,
          }
        : null,
      p50: at(0.5),
      p95: at(0.95),
      p99: at(0.99),
      frames: sorted.length,
      longFrames: this.loafSupported ? this.longFrames : null,
      longFrameMs: this.loafSupported ? this.longFrameMs : null,
      domNodes: this.domNodes,
      rowsMounted: this.rowsMounted,
      rowsTotal: this.rowsTotal,
      heapMb: mem ? mem.usedJSHeapSize / 1048576 : null,
      seconds: (performance.now() - (this.since ?? 0)) / 1000,
    }
  }

  get = (): Snapshot => this.snap

  now = (): Snapshot => {
    this.domNodes = document.getElementsByTagName('*').length
    this.rowsMounted = document.querySelectorAll('[data-row]').length
    return (this.snap = this.compute())
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
}

export const metrics = new Metrics()
