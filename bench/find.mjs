// Can find-in-page reach the first message? Chrome's window.find searches the page text the way
// Ctrl+F does. Runs both off-screen methods. Usage: node bench/find.mjs (needs `npm run preview`)

import { chromium } from 'playwright'

const FIRST = 'Above while table scroll prop style.' // the first message with the fixed seed
const browser = await chromium.launch({ headless: false, channel: 'chrome' })
for (const m of ['cv', 'virtual']) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  await page.goto(`http://127.0.0.1:4317/?m=${m}`)
  await page.waitForFunction(() => document.querySelectorAll('[data-row]').length > 0)
  await page.waitForTimeout(1000)
  const r = await page.evaluate((t) => ({
    mounted: document.querySelectorAll('[data-row]').length,
    found: window.find(t, false, false, true),
  }), FIRST)
  console.log(`${m}: ${r.mounted} rows mounted, first message found: ${r.found}`)
  await page.close()
}
await browser.close()
