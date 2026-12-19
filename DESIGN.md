# Fast long transcript design

Checked against [STANDARDS.md](https://github.com/jake-ritz11/ritz-interface-studies/blob/main/STANDARDS.md) in
ritz-interface-studies.

**Who it is for:** someone reading the case study who wants to see, not just read, why a chat transcript with
10,000 messages and a streaming reply gets slow, and what each fix buys. They turn fixes on and off one at a time
while a reply streams, type in the message box, scroll up and back, and read the live numbers change. Below the
demo they read the measured before/after table and what didn't work.

**Look:** the studies' tokens from `ritz-interface-studies/app.css`: `--bg`, `--paper`, `--ink`, `--sub`,
`--line`, `--muted`, `--stage`, one orange `--hot` for the live mark, focus and the primary button, `--ease`,
`--dur`, Helvetica Neue, and `ui-monospace` for numbers (tabular figures). Light and dark follow the system.

**Screens:** one page.

1. **Header:** title, one line on what it is, and a link down to the results.
2. **Metrics strip:** INP, frame times (p50 / p95 / p99), long frames, DOM nodes and heap, updated live.
3. **Demo:** the stage panel beside the transcript. The panel holds the four stage toggles, the off-screen
   method (`content-visibility` or virtualized), the stream speed, an "Extra render work" slider, and
   Record run / Reset. The transcript holds 10,000 seeded messages, a streaming reply and the message box.
4. **Results:** the benchmark table per stage, how it was measured (hardware, browser, CPU slowdown), and what
   didn't work.

**The stages** (each a toggle, on top of a naive baseline):

| Stage | Naive | Fixed |
| --- | --- | --- |
| 1 · Only what changed renders | One `messages` array in app state; every token re-renders every row, and the message box's text lives in app state too | Rows subscribe to their own message by id, token updates are batched once per frame, the message box owns its text |
| 2 · Memoized markdown | The whole message is re-parsed on every render | The message is split into blocks, each memoized by its source text, so only the last block re-parses |
| 3 · Off-screen rows | Every row is laid out and painted | `content-visibility: auto` with `contain-intrinsic-size` on chunks of 50 rows (on each row, the per-frame viewport checks cost more than they saved), or a virtualized list (TanStack Virtual); one or the other |
| 4 · Pin to bottom | `scrollTop = scrollHeight` on every update, so scrolling up while it streams is pulled back down | Follows only while within 150 px of the end, lets go the moment the reader scrolls up, and shows "Jump to latest" |

**Honest measuring:** the in-page "Extra render work" slider repeats each row's render work N times. It makes
render cost visible on a fast machine; it is not CPU throttling and is labelled as such. The results table
comes from `bench/run.mjs`, which drives Chromium with Playwright at a real 4× CPU slowdown (DevTools
`Emulation.setCPUThrottlingRate`) and names the machine, browser and version. INP only counts clicks, taps and
keys, so the bench types in the message box while the reply streams; scroll smoothness is read from frame times
and long animation frames, which INP does not cover.

**Screen readers:** the transcript is `role="log"` with `aria-live="off"`, so streamed tokens are not read out
one by one. A separate `role="status"` says "Responding" when a reply starts and "Reply finished" when it ends.
Each message is an `article` with a visually hidden "You said" / "Reply" heading. Focus stays in the message
box while a reply streams.

| # | Rule | Status | How, or why not |
| - | ---- | ------ | --------------- |
| 1 | A component lays out from its own width | met | The demo is a size container: the panel sits beside the transcript when the demo is 860 px or wider (`@container demo (min-width: 860px)`), above it otherwise. The metrics strip is its own container and wraps its tiles. Messages wrap long unbroken text (`overflow-wrap: anywhere`, `min-width: 0` on flex tracks); code blocks scroll sideways inside their own box. |
| 2 | Decide what keeps the last 300 pixels | met | Below 860 px the panel folds into a "Stages" disclosure above the transcript, so the transcript keeps the width; the metrics keep INP and long frames and move the rest into a "More" disclosure. The message box's draft lives above the layout switch, so it survives a resize. |
| 3 | Keep the next action in reach | met | The transcript owns its scroll; the message box and "Jump to latest" sit outside the scroller, so they stay put at message 5,000. `scroll-padding-bottom` keeps keyboard focus above the pill. |
| 4 | Layouts hold still as content changes | met | `scrollbar-gutter: stable` on the page and the transcript; metric values use tabular figures in fixed-width cells, so a number going from 8 to 480 does not move its neighbors; turning a stage on or off never moves the panel. Virtualized rows are measured as they mount, and TanStack Virtual corrects the scroll when a row above the viewport changes size, so reading back does not jump. |
| 5 | A filter keeps the other choices in view | not used | No filtering. |
| 6 | A number shows what it is made of | met | INP shows its three parts (input delay, processing, presentation) under the total; long frames shows "N of M frames"; DOM nodes shows how many rows are mounted out of 10,000. |
| 7 | Show what moves when one thing changes | not used | The stages do not depend on each other; each can be turned on alone. |
| 8 | Show the shape of what is coming | not used | Nothing is fetched: messages are generated in the page from a seed. The streaming reply keeps its cursor and the status region says when it starts and ends. |
| 9 | Say whether a save is a promise or a fact | not used | Send adds the message to the page; nothing is saved or sent anywhere. |
| 10 | Pick the curve for the job | met | "Jump to latest" fades and lifts in at `--dur` (190 ms) on `--ease`. With reduced motion on, jumping to the end does not smooth-scroll, the pill appears without moving, and the streaming cursor stops blinking. |
| 11 | Motion can be interrupted | met | The pill uses transitions on `opacity` and `transform`, so scrolling up and back mid-fade reverses from where it is. |
| 12 | A menu grows from its trigger | not used | No menus: the off-screen method is a two-button segmented control and the rest are toggles and sliders. |
| 13 | The second tooltip comes at once | not used | No icon-only buttons; every control has visible text. |
