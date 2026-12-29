# The delivery tools

Read in K6, when `delivery.config.json` is filled, and later when a check is missing or a tool gets in the way. The tools come with the scaffold, in `research/delivery/tools/`. Every flag and every setting is in
their [README](../assets/base/research/delivery/tools/README.md); this file says why they exist, how to fit them to a project, and what to add when.

- [Why there are tools at all](#why-there-are-tools-at-all)
- [Fitting the settings in K6](#fitting-the-settings-in-k6)
- [What the first slices have to provide](#what-the-first-slices-have-to-provide)
- [Programs the machine needs](#programs-the-machine-needs)
- [Does it work? On a repository that is still empty](#does-it-work-on-a-repository-that-is-still-empty)
- [After the first slices](#after-the-first-slices)
- [What to add later, and when](#what-to-add-later-and-when)
- [When the tools get in the way](#when-the-tools-get-in-the-way)

## Why there are tools at all

Each one replaces something that agents do differently every time, and that went wrong before the tool existed.

| Tool | What happens without it |
|---|---|
| `verify.mjs` | Every agent decides for itself what "tested" means, runs everything three times, or forgets the check that matters. Whole test logs fill its context. After a crash it starts from the beginning |
| `machine-lock.mjs` | Two agents test on one computer, and each sees failures that are not its own. Hung runs of a lost agent slow down everybody for hours |
| `prove.mjs` | A test that fails sometimes is run again until it is green, nobody says why, and it comes back in the milestone |
| `advisories.mjs` | An advisory published this morning stops a slice that has nothing to do with it, or all of them are ignored |
| `bundle-size.mjs` | The page gets a little heavier with every slice, and nobody notices until it is slow |
| `matrix-report.mjs` | "Tested on every system and in every browser" stands in the report, and nobody notices the cell that never ran |
| `changed-coverage.mjs` | One changed line in an old file without tests turns a slice red for code it never touched |
| `generated.mjs` | The API client is older than the API, and only CI finds out |
| `worktree.mjs` | A worktree starts from the remote branch and lacks today's work; two lanes share a port; a folder with unmerged work is deleted |
| `watch-stuck.mjs` | An agent waits a whole night for a run that ended with a restart |
| `check-records.mjs`, `record.mjs` | The ledger, the plan and the reports each tell another story, and a new session believes the wrong one |
| `agent-time.mjs` | The process is changed because of a guess about where the time goes |

Which tests run in a slice and which at the milestone is the most valuable rule among them. It is in the project's `research/plan/delivery-process.md`, section 15, and the numbers in it are settings.

## Fitting the settings in K6

The agent for stack and tooling does this ([its brief](../assets/prompts/foundation/stack-and-tooling.md)). `research/delivery/delivery.config.json` holds what fits any project: the numbers, the scans, the
checks of plan and records. Every module you chose brings the checks of its part in `research/delivery/steps/<module>.json`, so nothing is there for parts the project does not have. A step whose folder
is not there yet is told as "not set up yet". So:

1. **Same stack, other folders.** Replace the folder names in the steps files, and set `plan.folders`. Then the same names in the `.ci.json` files beside them, `site/boundaries.json` and the nested `CLAUDE.md` files.
2. **Another stack.** Leave the module out and write `steps/<part>.json` yourself. The README of the tools has examples for Go, for Rust and for a plain Node library. The steps in `delivery.config.json` stay; the
   rule sets for your language go under `scan` in the new file.
3. **Existing project.** Take the commands its developers and its CI use today, not better ones. If the whole repository is below the coverage limit, set the limit of the full form to today's value and keep the normal one for what a slice writes. A runner that writes lcov can be judged by `changed-coverage.mjs`: then an old file counts only where the slice changed it.
4. **For each check ask five things**: which command checks everything, which one only the changed files, which files it reads (`inputs`), which files all of it depends on (`wholeWhen`), and how it writes a JUnit report. If there is
   no form for changed files, leave `scoped` out: the step then runs whole when its inputs changed. A step with tests takes `{test}` in `scoped`, so that only the tests of the changed names run, or `{file}` for a runner that finds related tests by the file, or each slice pays for the whole suite. Tests that are too heavy for a slice are a step of their own with
   `"modes": ["checkpoint", "full"]`; stored pictures and results go under `golden`.
5. **Shared code** (`sharedCode`): what most of the product uses. Ask "if I break this, how many screens or commands break?" Leave ordinary features out, or every slice becomes a large one. A change there never brings a whole suite: the tests that are known to use it run, and the main flows.
6. **Tests of the code's users** (`areas`, `imports`): if the browser tests carry the name of the feature they test, one line under `areas` connects them. Agree on that naming now, because it costs nothing at the start. Files that no code imports need such a line too (a migration, a table of settings), or each slice that changes one is asked for its tests.
7. **Files that nobody has to check** (`notChecked`): a changed file that no step reads, or a changed test that no step runs, keeps a run from being final. Documents and records are excused already. Before you excuse anything else, ask which step should read it.
8. **Lanes** (`lanes`, `ports`): the names of the port variables that servers, tests and containers read. A name that nothing reads does no harm; a server with a fixed port does.
9. **Numbers.** Keep the defaults unless this project gives a reason: money, health or data that cannot be restored is one for more `repeats` and `coverage`; a prototype that is thrown away is one for less. Write the reason into the decisions log.
10. **Versions** (`versions`): one line for each program whose version decides the result, with the file that pins it. A run with another version is refused before it starts.

Leave `mainFlows` empty until the tests exist: a name or pattern that finds nothing is an error, so that a renamed test cannot drop out unnoticed.

## What the first slices have to provide

The commands of the modules expect these names. The first slice of each part creates them, or changes the command in the same slice. Put this list into its acceptance criteria.

| Part | Expected |
|---|---|
| App | The module brings the settings (types, lint, format, tests, browser tests); each names at its top what it expects. The slice brings, in `package.json`, `"type": "module"` and these scripts: `dev`, `build`, `preview`, `typecheck` (`tsc -b`), `lint` (`eslint . --max-warnings=0`), `test` (`vitest run`), `test:coverage`, `test:e2e` (`playwright test`), `test:visual` (`node ./scripts/playwright-docker.ts pictures`), `test:visual:update` (the same with `--update`), and `format:check`: `cd .. && prettier --check --config frontend/.prettierrc.json --ignore-path .gitignore --ignore-path frontend/.prettierignore .` With an API also `gen:api`, which writes into `src/lib/api/`. `vite.config.ts` takes `root: APP_ROOT` from `./scripts/lib/app-root.ts`, the ports from `./ports.ts` and the plugins `webImage()` from `./scripts/lib/web-image.ts` and `builtModules()` from `./scripts/lib/built-modules.ts` (each import with its `.ts`, or Vite warns in every run), and sets the alias `@/` (`resolve(APP_ROOT, 'src')`) and `build.manifest: true`. A tsconfig, an `eslint.config.js` or an `index.css` that a generator wants to write does not replace the module's |
| Its packages | `react`, `react-dom`; for the build `vite`, `@vitejs/plugin-react`, `tailwindcss`, `@tailwindcss/vite`; for the checks `typescript`, `@types/{node,react,react-dom}`, `eslint`, `@eslint/js`, `typescript-eslint`, `eslint-plugin-react-hooks`, `eslint-plugin-react-refresh`, `prettier`, `vitest`, `@vitest/coverage-v8`, `jsdom`, `@testing-library/{react,dom,jest-dom,user-event}`, `@playwright/test` and `@axe-core/playwright` |
| Playwright | The projects come from `plan.testMatrix` by themselves, named `<browser>-<size>`; the slices use one (`chromium-desktop` in the steps file). The slice fills `e2e/screens.ts` with every screen and the file that draws it (`page`): the layout, accessibility and header checks are red until then, and a slice opens only the screens it touches. `playwright.Dockerfile` and `@playwright/test` are one version |
| Services | A uv workspace with ruff, pyright, pytest and pytest-cov; tests named `test_*.py`; tests that need Postgres or a cache take their address from the environment; every member of the workspace stands in the `dev` group of the root, and `[tool.uv]` has a `required-version`; `backend/.python-version` with the exact version, the image's; `python -m api.openapi` prints the API's document, which is committed as `backend/apps/api/openapi.json`. The module brings the settings of Ruff, pyright, pytest and coverage |
| Landing site | Scripts `check`, `build`, `test` and `test:e2e` |
| Every part | A folder for **guard tests** (`tests/guards` in the steps files): quick tests that hold a list to the code. The first ones: every route is declared once, every setting is documented, the generated API client is the one the API's description gives |

## Programs the machine needs

Node, git and the project's own package managers are needed from the start. Three scanners and Docker are used when they are there: gitleaks (secrets), Semgrep (risky code) and Trivy (known holes). Without one, a slice's run
says so and goes on; a milestone's run stops before its first step, because nobody else checks it before the push. `doctor.mjs` is not green until each one is installed, runs from its image, or has its step taken out by
a decision of the owner (`"off": "D04"`). Ask once, in K6, for all of them: a program on their machine needs their yes. The other way, the images that CI uses, is in the README of the tools under
[Scanners](../assets/base/research/delivery/tools/README.md#scanners). **Install gitleaks as a program at least**: it is one file and runs in every slice, and in a container its start is added every time, which on a slow disk can take longer than the scan. Semgrep in a container is worth it on Windows; Trivy runs only at checkpoints and milestones, so its container does no harm.

## Does it work? On a repository that is still empty

Before the first slice, from the project's root, after the first commit:

```bash
node --test "research/delivery/tools/**/*.test.mjs"
node research/delivery/tools/verify.mjs --slice <first slice> --check --list-steps
node research/delivery/tools/machine-lock.mjs status
```

- The tests are green. They check the tools on this machine and the settings of this project.
- `--list-steps` names every step you expect, most of them "not set up yet: there is no …", and none with a folder you do not know. `notSetUp` in its last line is the list of what the first slices will bring to life, and `readByNoStep` is empty.
- The lock is free.

Then, in the first slice that has code, one check that people skip: **break something on purpose** in a source file and see the right step turn red. A command that ends with 0 without looking at anything is green for ever.

## After the first slices

Some settings can only be filled when there is a product:

- **`mainFlows`**, with the slice that finishes the first flow from beginning to end: open the product, do the main thing, save it, find it again. Add a flow when a break got past the ones you have, not before.
- **The limits of `first-load`**. The step only tells the size until you add `--max-js` and `--max-css` after the first real build: that size plus a little. The same command with `--keep` writes `frontend/first-load.json`, the committed record of what the load holds: over the limit the step then names the import that made it grow. They may be raised with a reason in the report, never in silence.
- **`sharedCode`**, once it is clear what everybody uses. `--list-steps` on a change there should show the main flows.
- **Steps for a new shared folder** (`shared/<name>/`), in the slice that makes it: types, its own tests, coverage. The tools' README has an example under "Other stacks".

After each milestone look at what its run found that no slice had found. Each such failure asks one question: was a test not connected to the code (`areas`), was a file not known as shared, or was there no test at all?

## What to add later, and when

These belong to a mature product. Each costs care for ever, so wait for the signal. Each is a tooling step of its own, with tests, and most are a step plus a script.

| Tool | Add it when | What it does |
|---|---|---|
| Visual baselines | The design is settled and a change of style has broken a screen nobody looked at | With the web module the tools are there: write a `*.visual.spec.ts` and run `pnpm test:visual:update` once. From then on the step and the CI check compare the pictures, made in one pinned container, because fonts differ between systems. A changed picture is looked at before it is accepted |
| Spec-area mapping | Names under `areas` no longer say which browser tests a change can break | Records which source files each browser test really loads, and chooses by that |
| Load and speed measurements | A goal of the plan names a number, or users complain | Measures in a run of its own, alone on the machine, against a stored figure with a tolerance. Never a clock inside an ordinary test |
| Evidence packs | A release gate has so much to show that the owner cannot find it | Collects screenshots, transcripts and result files of a milestone into one page, by scenario |
| Parity crawl | The same actions exist in the interface, the API and a tool for assistants | Walks through every screen, lists each action, and fails when one has no equal on the other side. Use the kind `parity` |
| Boot check | A build that passed all tests did not start in production | Starts the built image with production settings and asks for its health address |
| Several shards | The milestone's browser run takes longer than the owner accepts, and the machine has cores to spare | Splits the browser tests over several processes, each with its own server and port |
| Migration rehearsal | There is data that nobody may lose | Runs every migration forward on a copy with realistic amounts, and measures the locks it takes |

## When the tools get in the way

- **A step is red and nobody is to blame**: a scanner's false alarm, an advisory without a fix. It is not silenced by an agent. The coordinator brings the exact entry to the owner; exceptions have a reason and an end.
- **Slices take long.** Measure first: `agent-time.mjs --all`. Usually one step runs whole although it could run scoped, or `inputs` is missing and it runs in every slice. `runsWhole` in the last line of `--list-steps` names the suite and the
  file that brings it: a line under `imports` or `areas` that leads from that file to its tests ends it.
- **Another project runs on the same computer.** Its commands are told as `unsure` or `otherRepositories` and never ended, and a slice does not wait for them. A run waits only for containers that hold the memory it needs. A milestone's whole run does not start beside them (`by: beside`): ask the owner which goes first. The same before a measurement.
- **A red run for a reason that is only the machine's** (no memory, no disk, a second program): settle that, then `--resume` or `--steps`. Do not raise the limits of tests.
- **A very small project** uses `verify.mjs`, `check-records.mjs` and `record.mjs` and never notices the rest. Do not delete the others: they cost nothing, and their tests run only when a tool changed and at the milestone.
- **A tool is wrong.** Fix it in a tooling step with a test that shows the mistake, not inside a slice. Its defaults are meant to be changed in the settings; if you have to change the code for that, a setting is missing.
