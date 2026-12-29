# The plan

What will be built, in which order, and why. The JSON files are the plan. The Markdown pages beside them and
`roadmap.json` are made from it, so never edit those. How the plan becomes a product is in
[`delivery-process.md`](delivery-process.md).

| File | Holds |
| --- | --- |
| `areas.json` | The areas of the product with their screens, the points of the vision that are left out on purpose, and the parts the product runs on |
| `features/<AREA>.json` | The features of one area: what each does, why, and how to prove it; and what is parked |
| `decisions.json` | Every choice, with its options, the recommendation and the owner's answer |
| `slices.json` | The units of building: one slice is built, tested and handed back in one agent session |
| `milestones.json` | The releases, and the milestones with their end-to-end scenarios |
| `examples.json`, `recommended-flow.json` | Stories that use the product, and the order in which a new user meets it |
| `prompts/` | The briefs for planning an area or a release: [features](prompts/features.md), [slices and milestones](prompts/slices-and-milestones.md) with their [rules](prompts/slicing.md), [the check](prompts/validate-plan.md) |
| `gaps.json`, `research-digest.json`, `competitor-matrix.json` | What the research found; checked by `check-research.mjs` |
| Generated | `roadmap.json`, `feature-catalogue.md`, `features/<AREA>.md`, `decisions.md`, `slices.md`, `milestones.md`, `flow-and-examples.md`, `traceability.md` |

## Commands

Each one has `--help`.

| Command | What for |
| --- | --- |
| `node research/plan/build-roadmap.mjs --strict` | Checks everything and writes the generated files. Run it after every change. With `--check` it writes nothing and fails when a generated file is out of date |
| `node research/plan/build-roadmap.mjs --outline` | Prints the plan in short, for an owner who reads it in a chat: what each stage brings, what is not in it, what only they can answer. It takes titles, goals and the first sentence of `simple`, and writes nothing |
| `node research/plan/context-budget.mjs --write` | Works out how large each planned slice is, and stores it. Run it first when a slice changed. Once slices are validated, it compares its figures with the measured ones and names the setting to change |
| `node research/plan/next-slices.mjs` | Which slices are ready or taken on the remote, which may run at the same time, the longest chain of the milestone, and whether the sizes still fit what was measured |
| `node research/plan/make-brief.mjs S-001` | The implementer's brief. `make-validator-brief.mjs` and `make-milestone-brief.mjs` write the other two. A brief that was changed by hand is written over only with `--force` |
| `node research/plan/check-research.mjs` | Checks the three research files |
| `node research/plan/ledger.mjs` | Kept the ledger during the research. Now it only passes its commands on to `record.mjs` ([delivery tools](../delivery/tools/README.md#record-keeping)) |

`build-roadmap.mjs` knows three kinds of finding. An **error** is a contradiction and always fails. A **todo** is
something unfinished; it fails with `--strict`. A **note** is worth a look and never fails. When it fails, nothing is
written. While the owner has not passed a gate of the kickoff in `../PROGRESS.md`, `next-slices.mjs` proposes nothing and no
brief is written.

## Ids

`AAA` an area (three capitals) · `AAA-01` a feature · `AAA-01 #2` its second criterion · `S-001` a slice · `S-001 #1`
its first criterion of its own · `M0` a milestone · `M0-1` a scenario · `D01` a decision · `G01` a gap · `§2.1` a
point of the vision brief. No id is ever used again or renumbered: commits, tests and reports name them.

## Shapes

`…` stands for text, `[]` for a list. Every key is there, also when its list is empty. The plan is written in English,
unless `plan.language` says otherwise; the texts of the product itself are in the languages of its users.

**Area** (`areas.json`, key `areas`): a place of an app with its screens, a group of commands, a part of an API or a
library.

```jsonc
{ "id": "AAA", "name": "…", "order": 1, "purpose": "…", "whoUsesIt": "…",
  "screens": [{
    "id": "price", "name": "…",       // everything else names it AAA/price
    "route": "/jobs/:id/price",       // starts with "/"; null when it has no address of its own
    "access": "…",                    // who may see it
    "states": ["waits", "accepted"],  // what it can look like besides the normal case
    "regions": [{ "name": "…", "at": "center", "featureIds": ["AAA-01"],
                  "opens": "payment" }] }] }     // the screen it leads to; BBB/payment in another area; may be left out
```

- One screen is what stands in the window at one time. Seven pages are seven screens, not seven parts of one.
- `at` is where the part stands on a wide screen: `top`, `left`, `center`, `right`, `bottom`; `drawer` and `modal` lie above
  the rest; `full` is the whole screen, or what works behind it and has no place. The review page draws the plan of a
  screen from it, never from the name.
- Every feature of an area with screens stands in at least one region. One that nobody sees is named where people notice
  what it does, or with `full`.
- An area without a screen has `"route": null` and `"regions": ["…"]`, a list of its parts, instead of `screens`. A plan from
  before there were screens may keep that form for every area: the page then lists the parts and draws nothing.

Beside `areas` stands `system`: `[{ "id": "api", "name": "…", "kind": "service", "what": "…", "calls": [{ "to": "store",
"what": "…" }] }]`, the parts the product runs on and who calls whom, in words for the owner. The review page draws it. It
stays short: what is started or paid for on its own, not every module. The architecture itself is described under `docs/`.

Beside it stands `visionDeferred`: `[{ "ref": "§3.3", "why": "…" }]`, the points of the vision that no feature,
decision, slice or milestone takes up, each with its reason: "after the first release", or "there since …" for what an
existing product already does. A point that only says "none", "none known" or "—", also after a label, needs no home; one
that is still "undecided" needs the decision that settles it.

**Drawing** (`docs/design/<name>/screens.json`, beside the pictures of the design of record): every screen of `areas.json`
stands there, with its pictures or with the reason why it has none yet.

```jsonc
{ "screens": [
  { "screen": "AAA/price", "state": "waits",        // no state: the normal case
    "shows": "…",                                   // one sentence, also for somebody who cannot see the picture
    "pictures": { "1440": "screens/aaa-price/waits-1440.webp", "390": "screens/aaa-price/waits-390.webp" },   // width of the window: file
    "source": "drafts/aaa-price.html?state=waits",  // what it was taken from; may be left out
    "keep": "…" },                                  // what a builder may not lose; may be left out
  { "screen": "AAA/payment", "drawn": false, "why": "…" }] }
```

Who draws a screen that has no picture is not written down: it is the first open slice that names it in `drawings`. Its
write set holds the places of that screen alone, `drafts/aaa-price.html` and `screens/aaa-price/**`, so that several slices
can draw at the same time. `screens.json` needs no line there: it is one of the records in `appendOnly`, and in a merge
each screen keeps the entry of the slice that drew it. The check says it when that slice may not write pictures, when no
slice draws a screen, when a picture is missing, and when one lies in `screens/` that nothing names. The page finds pictures of what was really built by their
name, in `research/delivery/reports/`: `S-001-AAA-price-1440.webp`, or with a state `S-001-AAA-price-waits-1440.webp`. A
state with several words is written with hyphens.

**Feature** (`features/<AREA>.json`: `{ "area": "AAA", "changeLog": [], "features": [], "parked": [] }`)

```jsonc
{ "id": "AAA-01", "title": "…", "oneLiner": "…",
  "origin": "owner",         // owner, research or gap; the matching …Refs list below must not be empty
  "priority": "must",        // must, should or could
  "release": "…",            // a release id of milestones.json
  "dependsOn": [],           // features it cannot work without
  "what": "…", "why": "…", "simple": "…", "example": "…",
  "behaviour": ["…"],        // the rules, one for each line
  "states": ["…"],           // empty, loading, error, offline, no permission: what the user sees and can do
  "acceptance": ["Given … when … then …"],
  "observability": "…", "security": "…",
  "risks": [],
  "openQuestions": [],       // a brief waits until each one says "Answered: …", with this word in every language
  "until": "…",              // in a later release: what the first users do instead until it comes; may be left out
  "restOf": [],              // rules it takes over from an earlier feature, see "Who proves which criterion"
  "visionRefs": ["§2.1"], "researchRefs": ["…"], "gapRefs": ["G01"] }
```

`parked` holds what this project does not build now and nobody wants to forget: `[{ "id": "AAA-09", "title": "…",
"simple": "…", "why": "…" }]`. It is in no count, no slice and no release, and its id stays its own when it comes back. For a
feature that was planned completely before it was parked, `asPlanned` keeps it whole, criteria and all, as it stood under
`features`; the page leaves that out.

`changeLog` gets `{ "date": "…", "id": "AAA-01", "change": "…", "why": "…" }` for every change after the plan was
approved.

**Decision** (`decisions.json`, key `decisions`)

```jsonc
{ "id": "D01", "title": "…", "question": "…", "context": "…",
  "simple": "…",                      // what is chosen, what we recommend, what the owner would notice or pay otherwise:
                                      // two or three short sentences for somebody who builds no software, without ids
  "options": [{ "name": "…", "pros": "…", "cons": "…" }],   // two or more
  "recommendation": "…", "why": "…",
  "impact": ["AAA-01", "S-002"],      // features, slices or areas; one that is not planned yet is only a note
  "sources": [],                      // links, notes, "§4.1"
  "status": "default",                // open; default or approved: the recommendation is built; overridden: the answer is
  "ownerAnswer": null, "date": null,  // both filled when approved or overridden
  "needsOwner": false,
  "holdsUp": { "milestone": "M2", "what": "…" } }   // for an open question of the owner: from when it is needed, and what waits
```

**Slice** (`slices.json`, key `slices`)

```jsonc
{ "id": "S-001", "title": "…", "milestone": "M0",
  "featureIds": [],                   // empty for work on the project itself
  "kind": "product",                  // what it mostly is: a name in plan.kinds, or fix
  "validationTier": "full",           // light only for documents and plain configuration
  "summary": "…",
  "scope": { "in": ["…"], "out": ["… (S-004)"] },   // without a slice's id: nobody builds it, and the outline says so
  "dependsOn": [],
  "acceptance": [],                   // see "Who proves which criterion"
  "tests": { "unit": [], "component": [], "integration": [], "contract": [], "e2e": [], "a11y": [], "visual": [], "other": [] },
  "observability": [], "security": [],
  "uiTooling": false,                 // with a user interface: the part, a name in plan.folders; never two in one slice
  "drawings": [],                     // with a user interface: the screens it builds or changes, such as "AAA/price"
  "decisionRefs": [],                 // only these decisions reach its brief; "impact" of a decision names the slice too
  "writeSet": ["src/reports/**"],      // what it may create or change: folders, files, * and **
  "estimate": { "linesWritten": 900, "filesToRead": 2, "contextTokens": 0 },
  "risks": [],
  "sharedCode": false,                // true when it changes what most of the product uses
  "status": "planned" }               // in_progress, implemented, validated; blocked, rejected, dropped
```

`estimate.linesWritten` counts code and tests. `filesToRead` counts large existing files the work rests on, and may be
left out. `contextTokens` is written by `context-budget.mjs`. There are no estimates of time.

**Milestone** (`milestones.json`: `{ "releases": [{ "id": "…", "title": "…", "goal": "…" }], "milestones": [] }`, both
in order)

```jsonc
{ "id": "M0", "title": "…", "release": "…",
  "goal": "…",                        // what somebody can do afterwards
  "sliceIds": ["S-001"],              // in the order of building
  "e2eScenarios": [{ "id": "M0-1", "title": "…", "steps": ["…", "…"],
                     "expected": ["2: …", "…"] }],   // "2: " is what step 2 brings; without a number: holds at the end
  "matrix": { "browsers": [], "os": ["…"], "viewports": [{ "name": "…", "width": 0, "height": 0 }],
              "leftOut": [{ "what": "macos", "why": "…" }, { "what": "webkit", "on": "windows", "why": "…" }], "policy": "…" },
  "releaseGate": [],                  // filled in the last milestone of a release
  "status": "planned",                // in_progress, testing, done
  "goNoGo": null }                    // { "verdict": "go", "record": "research/delivery/milestones/M0/gonogo.json" }
```

`matrix` holds everything `plan.testMatrix` in `delivery.config.json` names, by the same names; what a milestone cannot
use stands under `leftOut` with its reason: a system, a browser or a size, or with `on` one browser on one system, which
stays in the lists because the other systems have it. An entry of `os` begins with the system's name, because CI finds its runner by
it: `windows`, or `windows (Python 3.13)`. `browsers` and `viewports` stay empty for a product without a user interface.

**Stories** (`examples.json` and `recommended-flow.json`)

```jsonc
{ "examples": [{ "id": "A", "title": "…", "persona": { "who": "…", "goal": "…", "experience": "…" },
                 "steps": [{ "n": 1, "title": "…", "what": "…", "featureIds": ["AAA-01"], "screen": "AAA/price" }] }] }
```

```jsonc
{ "flow": [{ "n": 1, "title": "…", "area": "AAA", "what": "…", "why": "…", "featureIds": ["AAA-01"], "screen": "price" }],
  "first5Minutes": [{ "time": "…", "what": "…" }],    // time in the user's visit, such as "minute 1"
  "ownerFlow": [{ "n": 1, "title": "…", "what": "…" }],              // the order the owner had in mind, when they named one
  "changes": [{ "from": "…", "to": "…", "why": "…" }] }              // what the plan does otherwise
```

A step names the `screen` it happens on, when the area has screens; the page shows its small picture beside the step.

## Who proves which criterion

A slice proves every criterion of its features. So its own `acceptance` holds only what no feature says, such as
"Given a clean checkout, when the check runs, then it is green". Three cases are different:

- **A feature is built by several slices.** `featureSplits` in `slices.json` says so:
  `{ "featureId": "AAA-02", "sliceIds": ["S-003", "S-005"], "reason": "…", "rules": { "S-003": { "behaviour": [1, 2],
  "states": [1] }, "S-005": { "behaviour": [2, 3] } } }`. Each of these slices names its share of the criteria in
  `acceptance`: `"AAA-02 #1"`. Every criterion has exactly one owner. `rules` shares out the lines of `behaviour` and
  `states`, counted from 1: every line has at least one slice, and one that holds in both halves stands in both. The brief
  of a slice prints its own lines in full and says which are built elsewhere, because its agent sees nothing else.
- **A feature is cut between two releases.** Then it is two features. The first keeps its text; the later one depends on it
  and names the lines it takes over: `"restOf": [{ "featureId": "AAA-02", "behaviour": [3, 4], "states": [2] }]`. A sentence such as "the
  other rules come later" names nothing, and no brief can follow it.
- **A fix slice** (`kind: "fix"`) repairs a feature that others built. It names the criteria it proves again the same
  way.

How to divide the work into slices, milestones and releases: [`prompts/slicing.md`](prompts/slicing.md).

## Settings

Under `plan` in `research/delivery/delivery.config.json`. Every one has a default, so name only what differs.

| Setting | Default | What it does |
| --- | --- | --- |
| `folders` | `{ "app": "frontend", "site": "site" }` | The parts with a user interface and design rules of their own, any number, each with its folder; `"."` is the whole repository. A part is one design, not one program: two native apps that look the same are one, with the folder above both. A slice with `uiTooling` for one may not write in another. `uiSkills`, beside `plan`, names the design skill of each. When `docs/design/<part>.md` has a section "Notes for a brief", every brief of that part brings its notes |
| `testMatrix` | none; the scaffold writes Windows, Linux and macOS, Chromium, Firefox and WebKit, and sizes from a small phone to a wide desktop | Where every milestone is tested. `--strict` asks each milestone's `matrix` for all of it, or for a reason under `leftOut`. WebKit on Windows is the one pair to leave out in every web project: nobody uses it there. Change it here when the whole product differs, for example `systems` of `android` and `ios` for a phone app. `tests` of a size: `all` runs every browser test there, `layout` only what the width can break |
| `design`, beside `plan` | `{ "record": null, "pictureLimitMB": 10 }` | `record` is the folder of the design of record; `null` finds it through the line "Design of record" of the design's README. `pictureLimitMB` is how much of the pictures the review page takes into its one file; the page beside it has them all |
| `kinds` | `infra`, `frontend`, `backend`, `fullstack`, `product`, `docs`, `tooling` | What a slice mostly is. `product` fits a tool, a library or a game. `docs` needs no tests, and `fix` always exists |
| `language` | `en` | The language of the plan's texts. Another one switches off the checks for "Given … when … then …" and for vague words, which know English only |
| `appendOnly` | those of `CHANGELOG.md`, `docs/whats-new.md` and `docs/data-map.md` that are there | Records every slice adds a line to. They do not keep two slices from running together. The `screens.json` of the design of record is always one of them |
| `migrationFolders` | `migrations`, `migration`, `migrate`, `alembic` | Folder names of database migrations; add the one your tool uses. Two slices with one each never run together |
| `sizing` | in `context-budget.mjs`, with reasons | What a slice costs in context, and its limits. Two of them are yours to set. `scale` moves all costs to your kind of project ([how to judge it](prompts/slicing.md#how-large)). `limit` is about 0.7 of the agents' context window; the default is for 1M tokens |

## Changing the plan

1. Change the JSON files. New things get the next free id. What is no longer wanted stays: a slice gets the status
   `dropped`, a decision `overridden`, a point of the vision is struck through. A feature that is given up, or that waits
   for a time nobody has planned, moves from `features` to `parked` of its file, with the reason and its whole text under
   `asPlanned`. When a feature gets another
   place, its region in `areas.json` and the `drawings` of the slices move with it.
2. After approval, a changed feature gets a line in its file's `changeLog`, and a changed decision one in
   `../delivery/decisions-log.md`.
3. A rejected slice stays `rejected`. Other slices with new ids take over what it had to prove: the criteria of its
   features, and its own ones with their text or a mention such as "(S-004 #1, narrower)". A decision that names such a
   criterion lets it go, with the owner's yes. Every `dependsOn` on it names its successor.
4. Run `context-budget.mjs --write`, then `build-roadmap.mjs --strict`.
5. Do it between two runs: a file that changes while a check runs in the same folder stops that check.

A new area or release: a `plan-writer` for each area, one integrator, then a `plan-validator`, with the briefs in
[`prompts/`](prompts/_shared.md). Follow-ups, fix slices and who may change what:
[`delivery-process.md`](delivery-process.md), section 9.
