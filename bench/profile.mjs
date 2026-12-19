// Traces a few seconds of streaming for one config and prints where main-thread time went.
// Usage: node bench/profile.mjs "<query>" [seconds]   (needs a running `npm run preview`)

import { chromium } from 'playwright'

const query = process.argv[2] ?? 's1=1&s2=1&s3=1&m=cv&s4=1'
const seconds = Number(process.argv[3] ?? 3)
const browser = await chromium.launch({ headless: false, channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
await page.goto(`http://127.0.0.1:4317/?${query}`)
await page.waitForFunction(() => !!window.__bench)
await page.waitForTimeout(1500)
await page.evaluate(() => window.__bench.startReply())
await page.waitForTimeout(500)
await browser.startTracing(page, { categories: ['devtools.timeline', 'blink', 'disabled-by-default-devtools.timeline'] })
await page.waitForTimeout(seconds * 1000)
const buf = await browser.stopTracing()
await browser.close()

const { traceEvents } = JSON.parse(buf.toString())
const main = traceEvents.find((e) => e.name === 'thread_name' && e.args?.name === 'CrRendererMain')
const totals = new Map()
for (const e of traceEvents) {
  if (e.ph !== 'X' || !e.dur || (main && (e.pid !== main.pid || e.tid !== main.tid))) continue
  totals.set(e.name, (totals.get(e.name) ?? 0) + e.dur / 1000)
}
const top = [...totals].sort((a, b) => b[1] - a[1]).slice(0, 18)
console.log(`${query}, ${seconds}s traced, main thread totals (ms, nested events overlap):`)
for (const [name, ms] of top) console.log(ms.toFixed(1).padStart(9), name)
