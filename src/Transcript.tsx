import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { MessageView, SubscribedRow, type RenderOpts } from './Message'
import type { Store } from './store'

const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

interface ListProps {
  count: number
  keyOf: (i: number) => string
  render: (i: number) => ReactNode
  virtual: boolean
  chunked: boolean
  scroller: React.RefObject<HTMLDivElement | null>
  scrollEl: HTMLDivElement | null
  contentRef: (el: HTMLDivElement | null) => void
}

// content-visibility goes on chunks of rows, not on each row: the browser checks every
// content-visibility element against the viewport each frame, and 10,000 checks cost more
// than the rendering they skip.
const CHUNK = 50

function PlainList({ count, keyOf, render, contentRef, chunked }: ListProps) {
  const rows: ReactNode[] = []
  for (let i = 0; i < count; i++) rows.push(<div key={keyOf(i)}>{render(i)}</div>)
  if (!chunked) {
    return (
      <div className="rows" ref={contentRef}>
        {rows}
      </div>
    )
  }
  const chunks: ReactNode[] = []
  for (let c = 0; c < count; c += CHUNK) {
    chunks.push(
      <div key={c} className="chunk">
        {rows.slice(c, c + CHUNK)}
      </div>,
    )
  }
  return (
    <div className="rows" ref={contentRef}>
      {chunks}
    </div>
  )
}

// The scroll element comes in as state, not a ref: React attaches a parent's ref after a child's
// layout effects run, so on first mount the virtualizer would read null and never render a row.
function VirtualList({ count, keyOf, render, scrollEl, contentRef }: ListProps) {
  const v = useVirtualizer({
    count,
    getScrollElement: () => scrollEl,
    estimateSize: () => 140,
    overscan: 6,
    getItemKey: keyOf,
  })
  return (
    <div className="rows" ref={contentRef} style={{ height: v.getTotalSize(), position: 'relative' }}>
      {v.getVirtualItems().map((item) => (
        <div
          key={item.key}
          data-index={item.index}
          ref={v.measureElement}
          className="vrow"
          style={{ transform: `translateY(${item.start}px)` }}
        >
          {render(item.index)}
        </div>
      ))}
    </div>
  )
}

function List(p: ListProps) {
  return p.virtual ? <VirtualList {...p} /> : <PlainList {...p} />
}

// Naive source: the whole message array, so any token re-renders every row.
function AllRows(p: Omit<ListProps, 'count' | 'keyOf' | 'render'> & { store: Store; opts: RenderOpts }) {
  const msgs = useSyncExternalStore(p.store.subscribeAll, p.store.getAll)
  return (
    <List
      {...p}
      count={msgs.length}
      keyOf={(i) => msgs[i].id}
      render={(i) => <MessageView msg={msgs[i]} opts={p.opts} />}
    />
  )
}

// Stage 1 source: only the id list; each row subscribes to its own message.
function IdRows(p: Omit<ListProps, 'count' | 'keyOf' | 'render'> & { store: Store; opts: RenderOpts }) {
  const ids = useSyncExternalStore(p.store.subscribeIds, p.store.getIds)
  const { store, opts } = p
  const keyOf = useCallback((i: number) => ids[i], [ids])
  const render = useCallback((i: number) => <SubscribedRow id={ids[i]} store={store} opts={opts} />, [ids, store, opts])
  return <List {...p} count={ids.length} keyOf={keyOf} render={render} />
}

export interface TranscriptProps {
  store: Store
  perRow: boolean
  memoBlocks: boolean
  offscreen: 'none' | 'cv' | 'virtual'
  extraWork: number
  smartPin: boolean
  footer: ReactNode
}

export function Transcript({ store, perRow, memoBlocks, offscreen, extraWork, smartPin, footer }: TranscriptProps) {
  const scroller = useRef<HTMLDivElement | null>(null)
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null)
  const scrollRef = useCallback((el: HTMLDivElement | null) => {
    scroller.current = el
    setScrollEl(el)
  }, [])
  const pinned = useRef(true)
  const [showPill, setShowPill] = useState(false)
  const opts = useMemo<RenderOpts>(() => ({ memoBlocks, extraWork, offscreen }), [memoBlocks, extraWork, offscreen])
  const smart = useRef(smartPin)
  smart.current = smartPin

  const toEnd = useCallback((smooth: boolean) => {
    const el = scroller.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior: smooth && !reduceMotion() ? 'smooth' : 'instant' })
  }, [])

  const setPinned = useCallback((v: boolean) => {
    pinned.current = v
    setShowPill(!v)
  }, [])

  // Content grows (tokens, new rows, measured virtual rows): keep the end in view while pinned.
  // Naive: always jump to the end, whatever the reader is doing.
  const observer = useRef<ResizeObserver | null>(null)
  const contentRef = useCallback(
    (el: HTMLDivElement | null) => {
      observer.current?.disconnect()
      if (!el) return
      observer.current = new ResizeObserver(() => {
        if (!smart.current || pinned.current) toEnd(false)
      })
      observer.current.observe(el)
    },
    [toEnd],
  )

  useLayoutEffect(() => {
    toEnd(false)
  }, [toEnd, perRow, offscreen])

  useEffect(() => {
    if (!smartPin) setPinned(true)
  }, [smartPin, setPinned])

  // Stage 4: the reader's own scroll-up lets go at once; reaching the end picks it up again.
  useEffect(() => {
    const el = scroller.current!
    const release = () => {
      // The wheel and keys arrive before the scroll moves, so this cannot wait to see a distance.
      if (smart.current && pinned.current) setPinned(false)
    }
    const onWheel = (e: WheelEvent) => {
      if (e.deltaY < 0) release()
    }
    const onKey = (e: KeyboardEvent) => {
      if (['ArrowUp', 'PageUp', 'Home'].includes(e.key)) release()
    }
    let touchY = 0
    const onTouchStart = (e: TouchEvent) => (touchY = e.touches[0].clientY)
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches[0].clientY > touchY) release()
    }
    const onPointer = (e: PointerEvent) => {
      if (e.target === el) release() // dragging the scrollbar
    }
    const onScroll = () => {
      if (smart.current && !pinned.current && el.scrollHeight - el.scrollTop - el.clientHeight < 8) setPinned(true)
    }
    el.addEventListener('wheel', onWheel, { passive: true })
    el.addEventListener('keydown', onKey)
    el.addEventListener('touchstart', onTouchStart, { passive: true })
    el.addEventListener('touchmove', onTouchMove, { passive: true })
    el.addEventListener('pointerdown', onPointer)
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('keydown', onKey)
      el.removeEventListener('touchstart', onTouchStart)
      el.removeEventListener('touchmove', onTouchMove)
      el.removeEventListener('pointerdown', onPointer)
      el.removeEventListener('scroll', onScroll)
    }
  }, [setPinned])

  const listProps = { scroller, scrollEl, contentRef, virtual: offscreen === 'virtual', chunked: offscreen === 'cv', store, opts }

  return (
    <section className="transcriptBox" aria-label="Transcript">
      <div className="scroller" ref={scrollRef} tabIndex={0} role="log" aria-live="off" aria-label="Messages">
        {perRow ? <IdRows {...listProps} /> : <AllRows {...listProps} />}
      </div>
      <button
        type="button"
        className={'pill' + (showPill ? ' show' : '')}
        tabIndex={showPill ? 0 : -1}
        aria-hidden={!showPill}
        onClick={() => {
          setPinned(true)
          toEnd(true)
        }}
      >
        ↓ Jump to latest
      </button>
      {footer}
    </section>
  )
}
