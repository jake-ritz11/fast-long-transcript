import results from '../bench/results.json'

interface Run {
  name: string
  inp: number | null
  p50: number
  p95: number
  p99: number
  frames: number
  longFrames: number | null
  longFrameMs: number | null
  domNodes: number
  rowsMounted: number
  heapMb: number | null
}

interface Results {
  machine: { cpu: string; ram: string; os: string; browser: string; throttle: number; count: number; seconds: number; date: string } | null
  runs: Run[]
}

const data = results as Results
const n = (v: number | null, d = 0) => (v === null ? 'n/a' : v.toLocaleString(undefined, { maximumFractionDigits: d }))

export function Results() {
  return (
    <section id="results" className="results" aria-labelledby="results-h">
      <h2 id="results-h">Measured results</h2>
      {data.machine ? (
        <>
          <p className="method">
            {data.machine.cpu}, {data.machine.ram} RAM, {data.machine.os}. {data.machine.browser} driven by Playwright at a{' '}
            {data.machine.throttle}× CPU slowdown, {data.machine.count.toLocaleString()} messages, {data.machine.seconds} s of streaming
            per run while typing in the message box, then scrolling up. Measured {data.machine.date}.
          </p>
          <div className="tableBox">
            <table>
              <thead>
                <tr>
                  <th scope="col">Stages on</th>
                  <th scope="col">INP (ms)</th>
                  <th scope="col">Frame p50 / p95 / p99 (ms)</th>
                  <th scope="col">Long frames</th>
                  <th scope="col">DOM nodes</th>
                  <th scope="col">Rows mounted</th>
                  <th scope="col">Heap (MB)</th>
                </tr>
              </thead>
              <tbody>
                {data.runs.map((r) => (
                  <tr key={r.name}>
                    <th scope="row">{r.name}</th>
                    <td>{n(r.inp)}</td>
                    <td>
                      {n(r.p50, 1)} / {n(r.p95, 1)} / {n(r.p99, 1)}
                    </td>
                    <td>
                      {n(r.longFrames)} of {n(r.frames)}
                    </td>
                    <td>{n(r.domNodes)}</td>
                    <td>{n(r.rowsMounted)}</td>
                    <td>{n(r.heapMb)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p className="method">Not measured yet: run <code>npm run bench</code>.</p>
      )}
      <p className="method">
        Each stage ran three times; the table shows the run with the middle INP. Frame times are the gaps between animation
        frames, so when nothing is slow the p50 is the display's own refresh interval. Long frames are frames over 50 ms.
      </p>

      <h3>What each stage did</h3>
      <ul>
        <li>
          <strong>Naive.</strong> Every token re-rendered and re-parsed all 10,000 messages. A keystroke waited about a
          second and a half to show up, and 31 of 168 frames took over 50 ms.
        </li>
        <li>
          <strong>1 · Only what changed renders.</strong> INP went from 1,528 to 608 ms, and the heap from 63 to 42 MB. But each token
          still made the browser lay out and paint 10,000 rows, so frames stayed slow.
        </li>
        <li>
          <strong>2 · Memoized markdown.</strong> Nothing I could measure here. Once only the streaming row renders, its
          parse is small next to laying out the list. It adds a wrapper per block, about 12,500 more DOM nodes. It stays as a
          toggle because it's the fix the AI SDK and Streamdown docs lead with, and the numbers say it isn't the one that
          mattered for this transcript.
        </li>
        <li>
          <strong>3 · Skip off-screen rows.</strong> This was the one that mattered. <code>content-visibility</code> on
          chunks of 50 rows took INP to 72 ms and the p95 frame to 14 ms, with all 10,000 rows still in the page, so
          Ctrl+F finds the first message. Virtualizing went further (INP 24 ms, p95 11 ms, 10 MB of heap instead of 52), but
          only about 10 rows exist at a time and find-in-page can't reach the rest.
        </li>
        <li>
          <strong>4 · Pinning.</strong> No real change in the numbers, and none expected: it fixes behavior. Stage 3's
          own three runs ranged from 48 to 472 ms of INP. Naive pinning sets
          the scroll to the end on every change, so scrolling up while it streams snaps back. The fixed version lets go on
          the first scroll-up and offers Jump to latest.
        </li>
      </ul>

      <h3>What didn't work</h3>
      <ul>
        <li>
          <strong><code>content-visibility</code> on every row.</strong> My first version put it on each message. In one run
          it barely helped (INP 1,304 ms, p95 832 ms). A trace showed why: Chrome checks every <code>content-visibility</code>{' '}
          element against the viewport each frame, and 10,000 of those checks took 1,172 ms of a 3-second trace, more
          than the rendering they skipped. Grouping rows 50 to a chunk cut the checks to 200.
        </li>
        <li>
          <strong>A flex column for the list.</strong> With the rows in a flex column, one row changing height relaid out the
          whole list, 33 ms in a single measurement without throttling. A plain block layout doesn't.
        </li>
        <li>
          <strong>A virtual list that rendered nothing.</strong> On load, the virtualized list showed zero rows until
          something else re-rendered it. React attaches a parent's ref after the child's layout effects run, so the
          virtualizer read a null scroll container on mount. Passing the element in as state fixed it.
        </li>
        <li>
          <strong>Letting go of the pin by distance.</strong> I first released the pin only once the reader was away from
          the end. A wheel event arrives before the scroll moves, so at the end it never let go. Any upward wheel, key or
          touch now releases it.
        </li>
      </ul>

      <h3>Caveats</h3>
      <ul>
        <li>CPU throttling slows the main thread only, not the GPU, so a real low-end device will differ.</li>
        <li>One machine and one browser: Chrome on a desktop. Long frames come from the Long Animation Frames API, which only Chrome has.</li>
        <li>
          The find-in-page check uses Chrome's <code>window.find</code> in <code>bench/find.mjs</code>, which searches the
          page text the way Ctrl+F does. It isn't the browser's own find bar.
        </li>
      </ul>
    </section>
  )
}
