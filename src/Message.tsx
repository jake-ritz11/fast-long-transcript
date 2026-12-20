import { memo, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { marked, type Token } from 'marked'
import type { Msg } from './data'
import type { Store } from './store'

marked.use({ gfm: true, async: false })

export interface RenderOpts {
  memoBlocks: boolean
  extraWork: number
  offscreen: 'none' | 'cv' | 'virtual'
}

function parse(src: string, extraWork: number): string {
  // "Extra render work": repeat the parse to make render cost visible on a fast machine.
  for (let i = 1; i < extraWork; i++) marked.parse(src)
  return marked.parse(src) as string
}

// Naive: the whole message is parsed again on every render.
function WholeMarkdown({ text, extraWork }: { text: string; extraWork: number }) {
  return <div className="md" dangerouslySetInnerHTML={{ __html: parse(text, extraWork) }} />
}

// Stage 2: one memoized block per top-level markdown token, keyed by position and compared by
// source text, so a streaming reply re-parses only its last block.
const Block = memo(
  function Block({ raw, extraWork }: { raw: string; extraWork: number }) {
    return <div dangerouslySetInnerHTML={{ __html: parse(raw, extraWork) }} />
  },
  (a, b) => a.raw === b.raw && a.extraWork === b.extraWork,
)

function splitBlocks(text: string): string[] {
  const tokens: Token[] = marked.lexer(text)
  const out: string[] = []
  for (const t of tokens) {
    if (t.type === 'space') continue
    out.push(t.raw)
  }
  return out
}

function BlockMarkdown({ text, extraWork }: { text: string; extraWork: number }) {
  const blocks = useMemo(() => splitBlocks(text), [text])
  return (
    <div className="md">
      {blocks.map((raw, i) => (
        <Block key={i} raw={raw} extraWork={extraWork} />
      ))}
    </div>
  )
}

const REVEAL_MS = 90
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

// New text sharpens in from a blur, each arrival in its own span. Markdown re-renders replace the
// HTML, so after every render the arrivals from the last 90 ms are wrapped again, with a negative
// delay that resumes each one where it was. Only the end of the reply is walked.
function useReveal(root: React.RefObject<HTMLDivElement | null>, text: string, streaming: boolean) {
  const seen = useRef(0)
  const arrivals = useRef<{ from: number; t: number }[]>([])
  useLayoutEffect(() => {
    const el = root.current
    if (!el || !streaming || reduceMotion()) {
      seen.current = 0
      arrivals.current = []
      return
    }
    const now = performance.now()
    const total = el.textContent!.length
    if (total > seen.current) arrivals.current.push({ from: seen.current, t: now })
    seen.current = total
    arrivals.current = arrivals.current.filter((a) => now - a.t < REVEAL_MS)
    if (!arrivals.current.length) return
    const start = arrivals.current[0].from
    let last: Node = el
    while (last.lastChild) last = last.lastChild
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    walker.currentNode = last
    let node: Node | null = last.nodeType === Node.TEXT_NODE ? last : walker.previousNode()
    let end = total
    while (node && end > start) {
      const len = node.textContent!.length
      const nodeStart = end - len
      const prev = walker.previousNode()
      // Whitespace between table cells or list items can't hold a span; it has nothing to show anyway.
      if (/\S/.test(node.textContent!) && !(node.parentElement as HTMLElement).classList.contains('rv')) {
        // Split this text node at each arrival boundary inside it, last piece first.
        let piece = node as Text
        for (let i = arrivals.current.length - 1; i >= 0; i--) {
          const a = arrivals.current[i]
          const cut = Math.max(a.from, nodeStart) - nodeStart
          if (a.from >= end || cut >= piece.length) continue
          const tail = cut > 0 ? piece.splitText(cut) : piece
          const span = document.createElement('span')
          span.className = 'rv'
          span.style.animationDelay = -(now - a.t) + 'ms'
          tail.replaceWith(span)
          span.append(tail)
          if (cut === 0) break
        }
      }
      end = nodeStart
      node = prev
    }
  })
}

export function MessageView({ msg, opts }: { msg: Msg; opts: RenderOpts }) {
  const Md = opts.memoBlocks ? BlockMarkdown : WholeMarkdown
  const reply = useRef<HTMLDivElement>(null)
  useReveal(reply, msg.text, msg.streaming)
  const fresh = msg.fresh ? ' fresh' : ''
  return (
    <article className={'msg ' + msg.role} data-row="">
      <h3 className="sr">{msg.role === 'user' ? 'You said' : 'Reply'}</h3>
      {msg.role === 'user' ? (
        <p className={'bubble' + fresh}>{msg.text}</p>
      ) : msg.streaming && !msg.text ? (
        <p className={'thinking' + fresh}>
          <span className="tdot" aria-hidden="true" />
          <span className="shim">Thinking</span>
        </p>
      ) : (
        <div className="reply" ref={reply} aria-busy={msg.streaming || undefined}>
          {msg.text ? <Md text={msg.text} extraWork={opts.extraWork} /> : <p className="stopped">Stopped</p>}
        </div>
      )}
    </article>
  )
}

// Stage 1: a row that reads its own message from the store, so a token re-renders this row only.
export const SubscribedRow = memo(function SubscribedRow({
  id,
  store,
  opts,
}: {
  id: string
  store: Store
  opts: RenderOpts
}) {
  const msg = useSyncExternalStore(
    (f) => store.subscribeMsg(id, f),
    () => store.getMsg(id),
  )
  return <MessageView msg={msg} opts={opts} />
})
