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
| 4 · Pin to the end | `scrollTop = scrollHeight` on every change, so reading back is impossible while it streams | Follows only while at the end, lets go the moment the reader scrolls up, and offers "Jump to latest" |

## Results

Measured on Intel(R) Core(TM) i9-9900K CPU @ 3.60GHz, 32 GB RAM, Windows 10 (build 19045), Chrome 159.0.8154.108 driven by Playwright at a 4× CPU slowdown; 10,000 messages, 10 s of streaming per run while typing, then scrolling up. Three runs per stage; each row is the run with the middle INP. Measured 2026-12-19.

| Stages on | INP (ms) | Frame p50 / p95 / p99 (ms) | Long frames | DOM nodes | Rows mounted | Heap (MB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Naive baseline | 1,856 | 64.2 / 1,828.7 / 2,053.8 | 25 of 53 | 80,602 | 10,001 | 91 |
| + 1 · only what changed renders | 704 | 3.6 / 460.9 / 703.7 | 30 of 145 | 80,602 | 10,001 | 38 |
| + 2 · memoized markdown | 792 | 3.6 / 507.2 / 689.3 | 32 of 142 | 93,086 | 10,001 | 45 |
| + 3 · content-visibility | 48 | 3.6 / 14.3 / 35.7 | 2 of 1,826 | 93,287 | 10,001 | 48 |
| + 3 · virtualized instead | 24 | 3.6 / 7.1 / 10.7 | 0 of 2,552 | 304 | 12 | 13 |
| + 4 · pinning (all four, content-visibility) | 40 | 3.6 / 14.2 / 32.1 | 2 of 1,917 | 93,287 | 10,001 | 51 |

The page shows the same table with what each stage did, what didn't work, and the caveats.
