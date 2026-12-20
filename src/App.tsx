import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Store, Streamer } from './store'
import { metrics, type Snapshot } from './metrics'
import { Transcript } from './Transcript'
import { Results } from './Results'

export interface Config {
  perRow: boolean
  memoBlocks: boolean
  offscreenOn: boolean
  method: 'cv' | 'virtual'
  smartPin: boolean
  speed: number
  work: number
}

function readConfig(): Config {
  const q = new URLSearchParams(location.search)
  const flag = (k: string, d: boolean) => (q.has(k) ? q.get(k) === '1' : d)
  return {
    perRow: flag('s1', true),
    memoBlocks: flag('s2', true),
    offscreenOn: flag('s3', true),
    method: q.get('m') === 'virtual' ? 'virtual' : 'cv',
    smartPin: flag('s4', true),
    speed: Number(q.get('speed')) || 60,
    work: Number(q.get('work')) || 1,
  }
}

const COUNT = Number(new URLSearchParams(location.search).get('n')) || 10000

declare global {
  interface Window {
    __bench?: {
      startReply: () => void
      reset: () => void
      snapshot: () => Snapshot
      streaming: () => boolean
    }
  }
}

function useNarrow(ref: React.RefObject<HTMLElement | null>, below: number): boolean {
  const [narrow, setNarrow] = useState(false)
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setNarrow(e.contentRect.width < below))
    ro.observe(ref.current!)
    return () => ro.disconnect()
  }, [ref, below])
  return narrow
}

const ms = (v: number) => (v < 10 ? v.toFixed(1) : Math.round(v).toLocaleString())

function MetricsStrip({ narrow }: { narrow: boolean }) {
  const s = useSyncExternalStore(metrics.subscribe, metrics.get)
  const inp = (
    <div className="stat">
      <span className="lab">INP</span>
      <span className="val">{s.inp ? ms(s.inp.total) + ' ms' : '—'}</span>
      <span className="parts">
        {s.inp
          ? `${ms(s.inp.inputDelay)} wait · ${ms(s.inp.processing)} run · ${ms(s.inp.presentation)} paint`
          : 'Type or click to measure'}
      </span>
    </div>
  )
  const long = (
    <div className="stat">
      <span className="lab">Long frames</span>
      <span className="val">{s.longFrames === null ? 'n/a' : s.longFrames.toLocaleString()}</span>
      <span className="parts">
        {s.longFrames === null ? 'Chrome only' : `of ${s.frames.toLocaleString()} frames, over 50 ms`}
      </span>
    </div>
  )
  const rest = (
    <>
      <div className="stat">
        <span className="lab">Frame p50 / p95 / p99</span>
        <span className="val">
          {ms(s.p50)} / {ms(s.p95)} / {ms(s.p99)}
        </span>
        <span className="parts">ms between frames</span>
      </div>
      <div className="stat">
        <span className="lab">DOM nodes</span>
        <span className="val">{s.domNodes.toLocaleString()}</span>
        <span className="parts">
          {s.rowsMounted.toLocaleString()} of {s.rowsTotal.toLocaleString()} rows mounted
        </span>
      </div>
      <div className="stat">
        <span className="lab">JS heap</span>
        <span className="val">{s.heapMb === null ? 'n/a' : Math.round(s.heapMb) + ' MB'}</span>
        <span className="parts">{s.heapMb === null ? 'Chrome only' : 'used'}</span>
      </div>
    </>
  )
  return (
    <div className="metrics" aria-label="Live measurements">
      {inp}
      {long}
      {narrow ? (
        <details className="more">
          <summary>More</summary>
          <div className="moreBody">{rest}</div>
        </details>
      ) : (
        rest
      )}
    </div>
  )
}

function Composer({
  value,
  onChange,
  onSend,
  onStop,
  streaming,
}: {
  value?: string
  onChange?: (v: string) => void
  onSend: (text: string) => void
  onStop: () => void
  streaming: boolean
}) {
  // Stage 1 off: the text lives in app state (value/onChange), so each key re-renders the app.
  const [own, setOwn] = useState('')
  const text = value ?? own
  const set = onChange ?? setOwn
  return (
    <form
      className="composer"
      onSubmit={(e) => {
        e.preventDefault()
        if (!text.trim()) return
        onSend(text.trim())
        set('')
      }}
    >
      <div className="composerBox">
        <label htmlFor="composer" className="sr">
          Message
        </label>
        <input
          id="composer"
          autoComplete="off"
          placeholder="Type while it streams…"
          value={text}
          onChange={(e) => set(e.target.value)}
        />
        {streaming ? (
          <button type="button" className="iconBtn stop" aria-label="Stop" onClick={onStop}>
            <span aria-hidden="true" />
          </button>
        ) : (
          <button type="submit" className="iconBtn send" aria-label="Send">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 19V5M5 12l7-7 7 7" />
            </svg>
          </button>
        )}
      </div>
    </form>
  )
}

function Toggle({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  )
}

function Panel({
  cfg,
  set,
  onRecord,
  onReset,
  streaming,
}: {
  cfg: Config
  set: (p: Partial<Config>) => void
  onRecord: () => void
  onReset: () => void
  streaming: boolean
}) {
  return (
    <div className="panelBody">
      <fieldset>
        <legend className="lab">Fixes</legend>
        <Toggle checked={cfg.perRow} onChange={(v) => set({ perRow: v })}>
          <b>1</b> Only what changed renders
        </Toggle>
        <Toggle checked={cfg.memoBlocks} onChange={(v) => set({ memoBlocks: v })}>
          <b>2</b> Memoized markdown blocks
        </Toggle>
        <Toggle checked={cfg.offscreenOn} onChange={(v) => set({ offscreenOn: v })}>
          <b>3</b> Skip off-screen rows
        </Toggle>
        <div className="seg" role="group" aria-label="How off-screen rows are skipped">
          {(['cv', 'virtual'] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={cfg.method === m}
              disabled={!cfg.offscreenOn}
              onClick={() => set({ method: m })}
            >
              {m === 'cv' ? 'content-visibility' : 'Virtualized'}
            </button>
          ))}
        </div>
        <Toggle checked={cfg.smartPin} onChange={(v) => set({ smartPin: v })}>
          <b>4</b> Pin to the end, let go on scroll-up
        </Toggle>
      </fieldset>
      <div className="sliders">
        <label htmlFor="speed" className="lab">
          Stream speed <span className="num">{cfg.speed} tokens/s</span>
        </label>
        <input id="speed" type="range" min={10} max={200} step={10} value={cfg.speed} onChange={(e) => set({ speed: +e.target.value })} />
        <label htmlFor="work" className="lab">
          Extra render work <span className="num">×{cfg.work}</span>
        </label>
        <input id="work" type="range" min={1} max={8} value={cfg.work} onChange={(e) => set({ work: +e.target.value })} />
        <p className="hint">Repeats each markdown parse, to make render cost visible on a fast machine. It is not CPU throttling.</p>
      </div>
      <div className="actions">
        <button type="button" className="primary" onClick={onRecord}>
          {streaming ? 'Restart run' : 'Record run'}
        </button>
        <button type="button" onClick={onReset}>
          Reset numbers
        </button>
      </div>
      <p className="hint">{COUNT.toLocaleString()} messages from a fixed seed. A run resets the numbers and streams one long reply.</p>
    </div>
  )
}

export function App() {
  const [cfg, setCfg] = useState<Config>(readConfig)
  const set = (p: Partial<Config>) => setCfg((c) => ({ ...c, ...p }))
  const [store] = useState(() => new Store(COUNT))
  const streamer = useRef<Streamer | null>(null)
  if (!streamer.current) streamer.current = new Streamer(store, cfg.speed, cfg.perRow)
  const [streaming, setStreaming] = useState(false)
  const [status, setStatus] = useState('')
  const [draft, setDraft] = useState('')
  const demo = useRef<HTMLDivElement>(null)
  const narrow = useNarrow(demo, 860)

  streamer.current.tokensPerSecond = cfg.speed
  streamer.current.batched = cfg.perRow

  useEffect(() => {
    const s = streamer.current!
    s.onEvent = (e) => {
      setStreaming(e === 'start')
      setStatus(e === 'start' ? 'Responding' : 'Reply finished')
    }
    metrics.rowsTotal = store.getIds().length
    const off = store.subscribeIds(() => (metrics.rowsTotal = store.getIds().length))
    metrics.start()
    window.__bench = {
      startReply: () => s.start(),
      reset: () => metrics.reset(),
      snapshot: () => metrics.now(),
      streaming: () => s.active,
    }
    return off
  }, [store])

  const record = () => {
    metrics.reset()
    streamer.current!.start()
    document.getElementById('composer')?.focus()
  }
  const send = (text: string) => {
    store.add('user', text, false, true)
    streamer.current!.start(900)
  }
  const stop = () => streamer.current!.stop()

  const panel = <Panel cfg={cfg} set={set} onRecord={record} onReset={() => metrics.reset()} streaming={streaming} />

  return (
    <>
      <header className="top">
        <p className="eyebrow">Case study · performance</p>
        <h1>Fast long transcript</h1>
        <p className="lede">
          A chat with {COUNT.toLocaleString()} messages and a reply streaming in. Turn the four fixes off one at a time, type
          while it streams, scroll up, and watch the numbers. <a href="#results">Measured results</a>
        </p>
      </header>
      <main>
        <div className="demo" ref={demo}>
          <MetricsStrip narrow={narrow} />
          <div className={'demoBody' + (narrow ? ' narrow' : '')}>
            {narrow ? (
              <details className="panel">
                <summary>Fixes and controls</summary>
                {panel}
              </details>
            ) : (
              <aside className="panel" aria-label="Fixes and controls">
                {panel}
              </aside>
            )}
            <Transcript
              store={store}
              perRow={cfg.perRow}
              memoBlocks={cfg.memoBlocks}
              offscreen={cfg.offscreenOn ? cfg.method : 'none'}
              extraWork={cfg.work}
              smartPin={cfg.smartPin}
              footer={
                cfg.perRow ? (
                  <Composer onSend={send} onStop={stop} streaming={streaming} />
                ) : (
                  <Composer value={draft} onChange={setDraft} onSend={send} onStop={stop} streaming={streaming} />
                )
              }
            />
          </div>
          <p className="sr" role="status">
            {status}
          </p>
        </div>
        <Results />
      </main>
    </>
  )
}
