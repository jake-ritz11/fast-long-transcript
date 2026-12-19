// Runs each stage in a real Chromium window at a 4x CPU slowdown and writes bench/results.json.
// Each run: load 10,000 messages, let the page settle, start a reply, type in the message box
// while it streams, then scroll up with the mouse wheel. Usage: npm run build && npm run bench
// Options: --only <substring> runs matching configs; --seconds <n>; --throttle <n>; --runs <n>.

import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import os from 'node:os'

const arg = (k, d) => {
  const i = process.argv.indexOf('--' + k)
  return i > 0 ? process.argv[i + 1] : d
}
const SECONDS = Number(arg('seconds', 10))
const THROTTLE = Number(arg('throttle', 4))
const RUNS = Number(arg('runs', 3))
const ONLY = arg('only', '')
const PORT = 4317

export const CONFIGS = [
  ['Naive baseline', 's1=0&s2=0&s3=0&s4=0'],
  ['+ 1 · only what changed renders', 's1=1&s2=0&s3=0&s4=0'],
  ['+ 2 · memoized markdown', 's1=1&s2=1&s3=0&s4=0'],
  ['+ 3 · content-visibility', 's1=1&s2=1&s3=1&m=cv&s4=0'],
  ['+ 3 · virtualized instead', 's1=1&s2=1&s3=1&m=virtual&s4=0'],
  ['+ 4 · pinning (all four, content-visibility)', 's1=1&s2=1&s3=1&m=cv&s4=1'],
]

function osName() {
  if (process.platform !== 'win32') return `${os.type()} ${os.release()}`
  const build = Number(os.release().split('.')[2])
  return `Windows ${build >= 22000 ? 11 : 10} (build ${build})`
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function serve() {
  // Reuse a preview already running (npm run preview); Vite allows one per project.
  try {
    if ((await fetch(`http://127.0.0.1:${PORT}/`)).ok) return null
  } catch {}
  const vite = new URL('../node_modules/vite/bin/vite.js', import.meta.url)
  const child = spawn(process.execPath, [vite.pathname.replace(/^\/([A-Za-z]:)/, '$1'), 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
    stdio: 'ignore',
  })
  for (let i = 0; i < 150; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${PORT}/`)).ok) return child
    } catch {}
    await sleep(200)
  }
  throw new Error('preview server did not start')
}

async function once(browser, query) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  const cdp = await page.context().newCDPSession(page)
  await page.goto(`http://127.0.0.1:${PORT}/?${query}`)
  await page.waitForFunction(() => !!window.__bench, null, { timeout: 120000 })
  await sleep(1500)
  page.setDefaultTimeout(180000)
  await page.evaluate(() => document.getElementById('composer').focus())
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE })
  await page.evaluate(() => {
    window.__bench.reset()
    window.__bench.startReply()
  })
  const end = Date.now() + SECONDS * 1000
  const typed = 'the quick reply streams while I type'
  let i = 0
  while (Date.now() < end - 3000) {
    await page.keyboard.type(typed[i++ % typed.length])
    await sleep(200)
  }
  await page.mouse.move(700, 450)
  while (Date.now() < end) {
    await page.mouse.wheel(0, -240)
    await sleep(120)
  }
  const snap = await page.evaluate(() => window.__bench.snapshot())
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
  await page.close()
  return snap
}

const server = await serve()
// Installed Google Chrome by default (a fresh temporary profile); --channel chromium for Playwright's build.
const CHANNEL = arg('channel', 'chrome')
const browser = await chromium.launch({ headless: false, channel: CHANNEL })
const runs = []
try {
  for (const [name, query] of CONFIGS) {
    if (ONLY && !name.includes(ONLY)) continue
    const snaps = []
    for (let r = 0; r < RUNS; r++) {
      const s = await once(browser, query)
      snaps.push(s)
      console.log(`${name} #${r + 1}: INP ${s.inp?.total ?? '-'} · p95 ${s.p95.toFixed(1)} · long ${s.longFrames}/${s.frames} · DOM ${s.domNodes}`)
    }
    // Report the whole run with the median INP, not a median per column: one run's numbers belong
    // together, and the naive baseline swings too far between runs for mixed medians to mean much.
    const byInp = [...snaps].sort((a, b) => (a.inp?.total ?? a.p95) - (b.inp?.total ?? b.p95))
    const m = byInp[Math.floor(byInp.length / 2)]
    runs.push({
      name,
      query,
      inp: m.inp?.total ?? null,
      p50: m.p50,
      p95: m.p95,
      p99: m.p99,
      frames: m.frames,
      longFrames: m.longFrames,
      longFrameMs: m.longFrameMs,
      domNodes: m.domNodes,
      rowsMounted: m.rowsMounted,
      heapMb: m.heapMb,
      samples: snaps,
    })
  }
} finally {
  const version = browser.version()
  await browser.close()
  server?.kill()
  if (!ONLY && runs.length) {
    const results = {
      machine: {
        cpu: os.cpus()[0].model.replace(/\s+/g, ' ').trim(),
        ram: Math.round(os.totalmem() / 2 ** 30) + ' GB',
        os: osName(),
        browser: `${CHANNEL === 'chrome' ? 'Chrome' : 'Chromium'} ${version}`,
        throttle: THROTTLE,
        count: 10000,
        seconds: SECONDS,
        runsPerStage: RUNS,
        date: new Date().toISOString().slice(0, 10),
      },
      runs,
    }
    writeFileSync(new URL('./results.json', import.meta.url), JSON.stringify(results, null, 2) + '\n')
    console.log('wrote bench/results.json')
  } else {
    console.log(JSON.stringify(runs.map(({ samples, ...r }) => r), null, 2))
  }
}
