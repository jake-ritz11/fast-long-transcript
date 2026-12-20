// Seeded transcript content: the same 10,000 messages on every load, so runs compare.

export type Role = 'user' | 'assistant'

export interface Msg {
  id: string
  role: Role
  text: string
  streaming: boolean
  /** Sent during this visit, so it animates in; the seeded history does not. */
  fresh?: boolean
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const WORDS = (
  'the a an this that it its we you they file function value state render list row message token ' +
  'stream frame layout paint style script event handler update change test build server client cache ' +
  'request response error retry queue batch scroll height width offset index key prop hook memo ' +
  'parse block table code line column number string array object map set loop call return type ' +
  'when then after before while because so and or but if not only each every some most first last ' +
  'fast slow small large new old same other next previous inside outside above below between'
).split(' ')

const IDENTS = ['items', 'rows', 'cache', 'result', 'total', 'node', 'entry', 'queue', 'buffer', 'index']

function pick<T>(r: () => number, xs: readonly T[]): T {
  return xs[Math.floor(r() * xs.length)]
}

function sentence(r: () => number, plain = false): string {
  const n = 6 + Math.floor(r() * 14)
  const w: string[] = []
  for (let i = 0; i < n; i++) w.push(pick(r, WORDS))
  if (!plain && r() < 0.25) w.splice(Math.floor(r() * w.length), 0, '`' + pick(r, IDENTS) + '`')
  if (!plain && r() < 0.12) w.splice(Math.floor(r() * w.length), 0, '**' + pick(r, WORDS) + '**')
  const s = w.join(' ')
  return s[0].toUpperCase() + s.slice(1) + '.'
}

function paragraph(r: () => number): string {
  const n = 1 + Math.floor(r() * 4)
  const out: string[] = []
  for (let i = 0; i < n; i++) out.push(sentence(r))
  return out.join(' ')
}

function codeBlock(r: () => number): string {
  const a = pick(r, IDENTS)
  const b = pick(r, IDENTS)
  const lines = [
    '```ts',
    `function update(${a}: number[]) {`,
    `  const ${b} = ${a}.filter((x) => x > ${Math.floor(r() * 100)})`,
    `  return ${b}.map((x) => x * ${1 + Math.floor(r() * 9)})`,
    '}',
    '```',
  ]
  return lines.join('\n')
}

function list(r: () => number): string {
  const n = 2 + Math.floor(r() * 4)
  const out: string[] = []
  for (let i = 0; i < n; i++) out.push('- ' + sentence(r))
  return out.join('\n')
}

function table(r: () => number): string {
  const rows = ['| Name | Count | Note |', '| --- | ---: | --- |']
  const n = 2 + Math.floor(r() * 3)
  for (let i = 0; i < n; i++) {
    rows.push(`| ${pick(r, IDENTS)} | ${Math.floor(r() * 1000)} | ${pick(r, WORDS)} ${pick(r, WORDS)} |`)
  }
  return rows.join('\n')
}

export function assistantText(r: () => number, blocks: number): string {
  const out: string[] = []
  for (let i = 0; i < blocks; i++) {
    const k = r()
    if (i > 0 && k < 0.15) out.push(codeBlock(r))
    else if (i > 0 && k < 0.27) out.push(list(r))
    else if (i > 0 && k < 0.33) out.push(table(r))
    else out.push(paragraph(r))
  }
  return out.join('\n\n')
}

export function userText(r: () => number): string {
  return r() < 0.8 ? sentence(r, true) : sentence(r, true) + ' ' + sentence(r, true)
}

export function makeTranscript(count: number, seed = 7): Msg[] {
  const r = mulberry32(seed)
  const out: Msg[] = []
  for (let i = 0; i < count; i++) {
    const role: Role = i % 2 === 0 ? 'user' : 'assistant'
    const text = role === 'user' ? userText(r) : assistantText(r, 1 + Math.floor(r() * 4))
    out.push({ id: 'm' + i, role, text, streaming: false })
  }
  return out
}

// A long reply with every block kind, split into word-sized tokens.
export function replyTokens(seed: number): string[] {
  const r = mulberry32(seed)
  const text = [
    paragraph(r),
    codeBlock(r),
    paragraph(r),
    list(r),
    table(r),
    paragraph(r),
    codeBlock(r),
    paragraph(r),
  ].join('\n\n')
  return text.match(/\s*\S+/g) ?? []
}
