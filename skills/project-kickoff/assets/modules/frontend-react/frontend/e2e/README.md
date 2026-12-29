# The browser tests

They open the built app, never the dev server, in each browser at each size of `plan.testMatrix`. `playwright.config.ts` says how to start them.

A run by hand beside another one, or beside a run of `verify.mjs`, takes a folder of its own: `pnpm test:e2e --output=node_modules/.cache/by-hand`. Playwright empties its folder when it starts, so two
runs in one folder, or one inside the other, delete each other's traces and pictures, and good tests turn red.

## Start here: `screens.ts`

It is the one list of the app's screens. These specs go through it, so a new screen gets their checks with one entry. Until the list is filled in they fail and say so, and
`tests/guards/e2e-screens.test.ts` fails when an address in `src/lib/routes.ts` is missing from it.

In a slice these specs open its own screens only: those whose `page` uses what changed, and those whose entry is new or another. A screen without a `page` is opened in every slice, and in doubt all are, as at a milestone. To see all of them in a slice, name the spec: `--specs frontend/e2e/layout.spec.ts`.

| File                       | What it holds the screens to                                                                  | Runs at                                      |
| -------------------------- | --------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `layout.spec.ts`           | nothing is cut off, covered, too small or too wide; again at 320 px and with text at 200%     | every size                                   |
| `a11y.spec.ts`             | axe; on one screen of each frame also Tab, a visible focus, forced colours, less motion       | axe at every size, the rest at the full ones |
| `security-headers.spec.ts` | the headers are there, and a planted script does not run                                      | the full sizes                               |
| `planted.spec.ts`          | not the screens, but the checks above: one planted fault for each, and a page of false alarms | the full sizes                               |

What a screen opens later (a dialog, a menu, a full list, an error) belongs into the spec of its area, with the same helpers:

```ts
await page.getByRole('button', { name: 'Delete' }).click()
await expectGoodLayout(page, { within: '[role="dialog"]' }) // helpers/layout.ts
await expectAccessible(page) // helpers/axe.ts
```

Tag such a test `@sizes`, or it runs at the full sizes only. The layout check moves the focus, so call it last, or with `focus: false` for something that closes when it loses the focus.

## The layout check

It measures the page as the browser has drawn it. A picture says that something changed; this says what is wrong, on a page that nobody has looked at yet.

| Rule              | A fault is                                                                                                         | Mend it with                                                       |
| ----------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| `text-cut`        | words cut by an edge or running out of their button; "…" without a title, a name or a tooltip that gives the whole | wrapping, `min-width: 0`, a title                                  |
| `covered`         | something lies over a control, or it takes the focus where nobody sees it                                          | order, `inert` for what is closed                                  |
| `overlap`         | one control lies over another                                                                                      | a gap; for a larger target padding, not a layer over the neighbour |
| `sideways-scroll` | the page itself scrolls sideways, if only by one pixel                                                             | a scroller round the wide part                                     |
| `target-size`     | a press reaches less than 24 px, or 44 px where people use fingers                                                 | padding, or a pseudo-element                                       |
| `focus-ring`      | an edge cuts the ring                                                                                              | an inner gap, or a ring that is drawn inside                       |

- It does not see: the text in a field or its placeholder, words in pictures and on a canvas, what `aria-hidden` covers, the ring of a tab that is not chosen, and frames of other pages. Look at these yourself.
- 24 px is asked for even where WCAG lets a gap round the target count. A link in a sentence is let be.
- Is it wrong about a page? Mend the check, and add the case to `planted.spec.ts`. Only a fault that has to stay goes into `layout-exceptions.ts`, with an id and a reason.

## What every test does without asking

Each spec takes `test` and `expect` from `helpers/test.ts`; a guard holds it to that. So each one also fails when the content policy refuses something, when nobody catches an error, and when the
page calls something that the OpenAPI document does not have (`helpers/api-guard.ts`). Mend the app, and do not open the policy. A test that provokes such a thing says
`await faults.expected(/…/)`. A second person in a test gets a `browser.newContext()`, which is prepared the same way.

- **Everybody has been here before.** What the app remembers of a returning visitor (tour seen, tips off, consent answered) stands in `RETURNING_VISITOR` in that file. Otherwise the first tour breaks every
  older test at once. A test about the first visit says `test.use({ firstVisit: true })`.
- **What telemetry really sends** is looked at, not assumed: a test types words that exist nowhere else and looks for them in what left the browser (`helpers/telemetry.ts`).

## Traps

Each cost somebody a day. A test that fails only sometimes usually has one of them, and trying it again hides it.

- **Windows, WebKit: the run is green and does not end.** A helper process of a browser that has gone holds it open. `helpers/webkit-leftovers.ts` ends those of its own run. Never end them by
  name: another run may be using them.
- **A limit of its own, or a pause.** Both say how busy the computer is and nothing about the app. All limits stand in `limits.ts`, and the linter refuses others. To see a red test in seconds, start its file by hand with `SHORT_WAITS=1`.
- **"It stands still", told by a clock.** On a busy computer nothing is drawn for a second, and nothing has moved. Wait for the state itself. Where only stillness tells it, count drawn frames (`requestAnimationFrame`), never ticks of `setTimeout`,
  with one end for a browser that draws no more: WebKit on Windows does that at times.
- **Windows, Chromium: `ERR_NO_BUFFER_SPACE` or `ERR_ADDRESS_IN_USE`.** The machine has no local ports left, after thousands of short connections. Try the connection again, not the test, and use fewer workers.
- **WebKit runs in the Linux container**: `node frontend/scripts/playwright-docker.ts test --project='webkit-*'`, with a file, `-g` and `--repeat-each` as you need them. A milestone does it by itself (`frontend-e2e-webkit`), on Windows never, because nobody uses it there
  and it has faults of its own. What this list says about WebKit on Windows is for somebody who tries it by hand. Who works on a Mac has the better one at hand: there `frontend-e2e` may take `webkit-*` as well, and `frontend-e2e-webkit` goes.
- **Windows, WebKit or Firefox: a test runs out of time while every step of its trace is only slow.** Too many browsers at once. `frontend/scripts/lib/workers.ts` holds a whole run to a quarter of the processors as soon as one of the two is asked for, at however many sizes. `--workers`
  takes that away, and so do two runs side by side.
- **WebKit for Windows is not Safari.** Codecs, storage and touch differ. Ask the engine what it can (`'x' in window`), never its name. Safari itself needs a Mac.
- **WebKit on a Mac** steps over buttons and links with Tab. `tabKey(page)` in `helpers/run.ts` gives the right key.
- **Windows, Firefox: nothing moves for seconds**, soon after the browser has started: it writes a cache, and everything waits. `FIREFOX` in `playwright.config.ts` stops that. A script that starts
  Firefox itself needs the same setting.
- **Firefox** needs several times the processor, so it has one worker. With touch it does not always finish a change of the size of an open page: set the size before the page opens.
- **The first page of a run is slow**, because the browser is still starting, in a fresh container for half a minute. `awake` in `helpers/test.ts` opens one before a worker's first test. Never measure time on it.
- **The clipboard belongs to the machine**, not to the test. Two tests that copy at the same time read each other's text: use the page's own `copy` and `paste` events.
- **A large file for a test** is written once in a run and shared. Written by each test, it fills the disk and the time.
- **A blank page and "invalid hook call" on Windows**: Vite was started from `c:\` and finds a package under `C:\`, so React is there twice. Start it from the path as Windows writes it.
