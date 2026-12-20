# Fast long transcript

A chat transcript with 10,000 messages and a reply streaming in, built naive first and then fixed one stage at a
time. Each fix is a toggle in the live demo, and each one is measured in a real browser at a 4× CPU slowdown.

- `DESIGN.md`: who it is for, the screens, and the interface standards it meets.
- `src/`: the app (React, TypeScript, Vite). `store.ts` is the message store and the token streamer,
  `Message.tsx` the rows and markdown, `Transcript.tsx` the list, off-screen handling and pinning,
  `metrics.ts` the live numbers.
- `bench/run.mjs`: the benchmark that writes `bench/results.json`, which the page shows.
- `bench/profile.mjs`: traces a few seconds of one config and prints where main-thread time went.

## Run it

```sh
npm install
npm run dev            # the demo
npm run build && npm run preview   # what the bench measures, on port 4317
npm run bench          # needs the preview running; opens Chrome, about 10 minutes
```

The bench drives the installed Google Chrome through Playwright with a fresh, empty profile. Add
`--channel chromium` to use Playwright's own build, `--runs`, `--seconds` and `--throttle` to change the run.

## The stages

| Stage | Naive | Fixed |
| --- | --- | --- |
| 1 · Only what changed renders | One `messages` array in app state; every token re-renders every row, and the message box's text lives in app state too | Rows subscribe to their own message by id, token updates are batched once per frame, the message box owns its text |
| 2 · Memoized markdown | The whole message is re-parsed on every render | The message is split into top-level blocks, each memoized by its source text |
| 3 · Off-screen rows | Every row is laid out and painted on every change | `content-visibility: auto` on chunks of 50 rows, or a virtualized list (TanStack Virtual) |
| 4 · Pin to the end | `scrollTop = scrollHeight` on every change, so reading back is impossible while it streams | Lets go the moment the reader scrolls up, offers "Jump to latest", and picks up again at the end |

## Results

Measured on Intel(R) Core(TM) i9-9900K CPU @ 3.60GHz, 32 GB RAM, Windows 10 (build 19045), Chrome 159.0.8154.108 driven by Playwright at a 4× CPU slowdown; 10,000 messages, 10 s of streaming per run while typing, then scrolling up. Three runs per stage; each row is the run with the middle INP. Measured 2026-12-20.

| Stages on | INP (ms) | Frame p50 / p95 / p99 (ms) | Long frames | DOM nodes | Rows mounted | Heap (MB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Naive baseline | 1,528 | 3.6 / 232.1 / 1,553.8 | 31 of 168 | 80,638 | 10,001 | 63 |
| + 1 · only what changed renders | 608 | 3.6 / 246.6 / 450.2 | 43 of 312 | 80,638 | 10,001 | 42 |
| + 2 · memoized markdown | 600 | 3.6 / 300.0 / 467.9 | 37 of 249 | 93,141 | 10,001 | 48 |
| + 3 · content-visibility | 72 | 3.6 / 14.3 / 32.1 | 1 of 1,825 | 93,355 | 10,001 | 52 |
| + 3 · virtualized instead | 24 | 3.6 / 10.7 / 14.3 | 0 of 2,130 | 304 | 7 | 10 |
| + 4 · pinning (all four, content-visibility) | 48 | 3.6 / 14.3 / 28.5 | 1 of 1,893 | 93,353 | 10,001 | 55 |

The page shows the same table with what each stage did, what didn't work, and the caveats.
