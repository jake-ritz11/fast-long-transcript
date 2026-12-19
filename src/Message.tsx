import { memo, useMemo, useSyncExternalStore } from 'react'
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

export function MessageView({ msg, opts }: { msg: Msg; opts: RenderOpts }) {
  const Md = opts.memoBlocks ? BlockMarkdown : WholeMarkdown
  return (
    <article className={'msg ' + msg.role} data-row="">
      <h3 className="sr">{msg.role === 'user' ? 'You said' : 'Reply'}</h3>
      {msg.role === 'user' ? (
        <p className="bubble">{msg.text}</p>
      ) : (
        <div className="reply" aria-busy={msg.streaming || undefined}>
          <Md text={msg.text} extraWork={opts.extraWork} />
          {msg.streaming && <span className="caret" aria-hidden="true" />}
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
