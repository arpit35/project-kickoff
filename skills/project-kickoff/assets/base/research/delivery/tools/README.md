# Delivery tools

Small Node scripts that agents and the coordinator use to check a slice, to share one computer and to keep the records. They need Node 22 or newer and git, and install nothing. They know no language and
no test runner: every command, folder and number is in [`../delivery.config.json`](../delivery.config.json) and in the files of `../steps/`, described [below](#settings). Each prints its own help with `--help`.
Wrong use gives one line and exit code 2.

| Tool | For | What it does |
|---|---|---|
| `verify.mjs` | Everyone who builds or tests | Runs the checks of a slice or a milestone, one JSON line for each step, whole output in a log |
| `machine-lock.mjs` | Everyone | One heavy command at a time on this computer, across all agents and worktrees |
| `prove.mjs` | Whoever fixes a test that fails only sometimes | Runs one test many times and names every failure |
| `check-records.mjs` | Agents before they hand back, the coordinator | Whether a report, or all the records together, are complete and agree |
| `conflict-markers.mjs`, `advisories.mjs`, `bundle-size.mjs` | Steps of `verify.mjs` | Conflict markers left in a file; which security advisories the slice brought in; how much the first page load weighs |
| `changed-coverage.mjs`, `generated.mjs` | Steps of `verify.mjs` | Coverage of what the slice wrote, and not of the old lines beside it; whether generated files are as their generator makes them |
| `matrix-report.mjs` | Milestone tester | Whether every cell of the milestone's matrix really ran and passed |
| `worktree.mjs` | Coordinator | Opens, checks and closes the worktrees of slices that are built side by side |
| `watch-stuck.mjs` | Coordinator | Says when a run stands still or an agent waits for something that is gone |
| `record.mjs`, `agent-time.mjs` | Coordinator | [Keep the records](#record-keeping) and measure where time went |

## verify.mjs

```bash
node research/delivery/tools/verify.mjs --slice S-001 --own --tests <files>    # the builder's own check
node research/delivery/tools/verify.mjs --slice S-001 --check --specs <files>  # the validator's check
node research/delivery/tools/verify.mjs --slice M0 --full                      # the milestone: everything
node research/delivery/tools/verify.mjs --slice S-001 --after-fix --specs <files>
node research/delivery/tools/verify.mjs --slice S-001 --resume
node research/delivery/tools/verify.mjs --slice S-001 --steps <step>,<step>
```

**Which tests run where, and why, is in [section 15 of the delivery process](../../plan/delivery-process.md#15-which-tests-run-where).** Here is how the tool carries it out.

- **Look first.** `--list-steps` with any of these prints what would run, why, and what is left to the milestone. It starts nothing. Its last line also names changed files that no step reads (`readByNoStep`), changed
  tests that no step runs (`testsOfNoStep`), and languages and lockfiles that no scan reads (`readByNoScan`): something new in the project needs a step of its own, or a reason under `notChecked` or `notScanned`.
- **What changed** is the difference between the base commit and the files on disk, new files too. The base is `--base`, else the line `Base commit: <commit>` in the slice's brief, else, in a
  worktree of its own, the commit where the lane's branch left the default branch, else `HEAD`. The first line of a run says which one. With `--full` everything counts as changed.
- **`--tests` and `--specs`** add test files by name, from the root or as the step's folder sees them. `none` stands for none. What the slice itself added or changed is found without naming it.
- **Cheap checks come first.** Then each long step takes the machine lock for itself. A step whose need (`needs`) is red waits, because it would only repeat that failure in other words. It is still owed.
- **Three ways on.** `--after-fix` runs what failed and what the fix reaches, and merges it into the newest run. `--resume` finishes a run that stopped, on the same tree. `--steps` runs named steps again;
  on an unchanged tree a red step may run `maxReruns` times more. Add `--own`, `--check` or `--full` to mean that run instead of the newest one.
- **Wrong versions stop it before it begins.** With `versions` in the settings a run asks each program for its version and compares it with the number the project pins. A run with another one proves nothing.
- **Start a long run in the background** and wait for its end; do not poll the log.

### Reading a run

Each step gives one line; the last line counts:

```json
{"step":"backend-tests","ok":false,"durationS":41.2,"tests":{"ran":212,"skipped":0,"failed":1},"failures":["backend/tests/unit/test_items.py › test_empty_name: assert 0 == 1"],"log":"…/backend-tests.log"}
{"done":true,"ok":false,"final":false,"slice":"S-001","mode":"check","green":9,"red":["backend-tests"],"notFinal":["red: backend-tests"],"next":"read every failure, fix them together, then …"}
```

| In the last line | Means |
|---|---|
| `final: true` | The run counts. Everything it owed was checked on the tree as it is now: each step has a green result or a stated reason, a test ran in each test file the slice wrote or named, coverage was judged, each changed file was read by a step and each changed test is run by one. Quote this line in the report |
| `notFinal` | Everything that keeps it from counting. For a changed file that no step reads: add a step that reads it, or a reason under `notChecked`. For a test that no step runs, such as those of a new shared package: `inputs` only say when a step runs, so it needs a step with a pattern for it under `tests`. For new code no test is known for: name its tests with `--specs`. When nothing has changed because the slice is committed: name its first commit's parent with `--base` |
| `stopped` | It ended early: a program is missing (`by: programs`, before the first step), a cheap check is red, or files changed while it ran. `next` gives the ways on |
| `unstable` | A step was red and then green without a change. That is a defect, not luck; see `prove.mjs` |
| `notInstalled`, `notSetUp`, `takenOut` | Nobody checked this: a program is missing ([Scanners](#scanners)), the folder is not there yet, or the owner has taken the step out, with the decision's id. A milestone's run cannot be final while a program is missing |
| `uncounted` | Steps without a test report: green, but nobody saw how many tests ran |
| `skippedTests`, `removedTests` | Tests that were skipped; failed tests that a fix deleted. Say why in the report |
| `noTestKnownFor` | Changed files that no test was found for. Name their tests with `--specs`, or write one |
| `complete` | Only with `--full`: whether it was one whole run, without fixes merged into it |
| `advisories` | A file with security advisories the slice did not bring in. Name it in the report |

Exit codes: 0 it counts, 1 it does not, 2 wrong use, 4 stopped early. A run of `--steps` alone never counts for the slice; there 0 means green. For a red run: read the `failures` of **all** red steps, open a log
only at the lines you need, fix everything together, then `--after-fix`.

Logs are in `research/delivery/logs/<slice>/` and git ignores them. `summary-<mode>.json` there holds the state of the run. A new run of a mode deletes the logs of the last one, so `record.mjs` copies the run that a
verdict rests on to `verdict/` beside it. A slice or milestone can be run again at any time, also after its verdict.

## The other tools

```bash
node research/delivery/tools/machine-lock.mjs run -- docker compose build    # also: status, leftovers
node research/delivery/tools/prove.mjs --slice S-001 "frontend/tests/unit/items.test.ts::keeps the order after a delete"
node research/delivery/tools/matrix-report.mjs --milestone M0
node research/delivery/tools/watch-stuck.mjs --once
node research/delivery/tools/worktree.mjs open S-002                         # also: status, check, close
```

- **Machine lock.** `verify.mjs` and `prove.mjs` take it by themselves. Use `run --` for any other heavy command, with the program and its arguments as separate words. It serves in the order of asking, and
  a holder that died is noticed, so nobody ever removes the lock by hand. `leftovers` lists test runs whose owner is gone, with the command that ends them; it ends nothing itself.
  With a Compose file at the root it also names this project's containers that nobody uses any more: a test stack left running takes memory from every later run.
- **prove.mjs** needs an entry for the runner under `prove`, with a JUnit report, because only the report shows that the test ran. `--times 50` changes the number of runs, `--load 4` keeps four processor cores
  busy beside it, for a test that fails only on a busy computer. It leaves `proof.json` in the slice's log folder.
- **matrix-report.mjs** holds what ran against the milestone's `matrix`: each system, with each browser at each size. It reads JUnit reports in `research/delivery/logs/M0/matrix/`, each named after its system: `windows.xml`,
  `linux.xml`, or a folder `macos-1/` with what CI kept. A cell without a report is "not run", and a pass on the second try is "flaky"; both leave it open. With Playwright, in the app's folder:
  `PLAYWRIGHT_JUNIT_INCLUDE_RETRIES=1 PLAYWRIGHT_JUNIT_OUTPUT_FILE=../research/delivery/logs/M0/matrix/linux.xml pnpm exec playwright test e2e/milestones/M0.spec.ts --reporter=line,junit`.
- **watch-stuck.mjs** runs in the background of the coordinator's session while agents work, and ends with one line when somebody has to look. `--once` is for the start of a session and after a restart: a
  restart ends the runs of agents, who then wait for ever. When an agent last wrote is read from Claude Code's own session files; if their form changes, that part says "unknown" and the rest goes on.
- **worktree.mjs** never merges, commits, pushes or forces. `open` branches from the *local* default branch and gives the lane its own ports and Compose project name. It refuses a slice that `next-slices.mjs` calls
  not ready, unless you add `--anyway`. `check` says whether a lane is ready to merge, and lists files outside its write set and conflicts. `close` removes a lane only when it is merged and clean and its containers are down, and keeps
  its logs. Files that git ignores and that are nowhere else, such as a typed-in key, stop it until you have copied what is needed and add `--discard-ignored`. The steps around it are in
  [running-slices.md](../running-slices.md#several-slices-at-once).
- **advisories.mjs** runs an audit and compares with the lockfiles at the base commit. A package the slice brought in blocks it; any other finding goes to `advisories.md` in the slice's log folder. In a milestone's run
  every finding blocks. It reads the reports of `trivy`, `pnpm audit`, `npm audit`, `pip-audit` and `uv audit`, and the lockfiles of pnpm, npm, uv, Poetry and Cargo; in any other lockfile it looks for name and version as text.
- **bundle-size.mjs** adds up what a built page loads at once, packed with gzip. Without limits it only tells the size. After the first real build give it `--max-js` and `--max-css`, a little above that.
  With `--manifest dist/.vite/manifest.json --pages src/pages/` (Vite, `build.manifest: true`) it holds the largest page to the limits, with everything that page loads at once: where pages are loaded lazily, `index.html` does not show one that pulls in a chart library.
- **changed-coverage.mjs** runs the tests, then reads the lcov report they wrote. A new file counts whole, an older one only in its changed lines, all of it together against the limit. Vitest, Jest, coverage.py and others write lcov:
  `["node", "../research/delivery/tools/changed-coverage.mjs", "--base", "{base}", "--lcov", "{logs}/{step}/lcov.info", "--limit", "{coverage}", "--", "pnpm", "vitest", …]`. A repair of three lines is let pass with a few open places in older files (`--spare`), and says so.
- **generated.mjs** answers whether an API client, a schema or a list was made anew after its source changed: `generated.mjs --writes "src/api/**" -- pnpm gen:api`. `git diff` cannot tell that in a slice, whose own changes are not committed. It puts
  the files back as they were, and `--keep <folder>` holds what the generator made. Where a generator has a check option of its own, use that one.

## Scanners

gitleaks (secrets), Semgrep (risky code) and Trivy (known holes) have to be on this machine, like Docker when the project builds images. Without one a slice's run says so and goes on. A milestone's run stops before
its first step, because nobody else checks it before the push; `--resume` collects the other results, but the run is not final until every step has run. So settle it before the first slice, in one of three ways for each program:

1. **Install it.** That needs the owner's yes: ask once, for all that are missing, with the command of their package manager.
2. **Run it from its image**, when Docker is here; see below.
3. **Take the step out**, when the owner decides that the project does without: `"off": "D04"` in the step, with the id of the decision. The decision is in `research/plan/decisions.json` with the owner's answer (status `approved` or
   `overridden`); without it every tool refuses the settings. The step stays in its file, and each run names it under `takenOut`.

**From an image**: take image and digest from `.github/workflows/security.yml`, so that CI finds the same; a project without it takes the scanner's own image, pinned to a digest. A scanner in a container sees only what is mounted, its settings too:

```json
"command": ["docker", "run", "--rm", "-v", "{root}:/repo:ro", "-v", "{root}/.github/scanners:/config:ro", "<image@digest>", "git", "/repo", "--redact", "--no-banner"],
"scoped": ["docker", "run", "--rm", "-v", "{changedDir}:/scan:ro", "-v", "{root}/.github/scanners:/config:ro", "<image@digest>", "dir", "/scan", "--redact", "--no-banner"],
"argsIf": { ".github/scanners/gitleaks.toml": ["--config", "/config/gitleaks.toml"] }
```

Semgrep and Trivy go the same way, with the repository mounted as the working folder (`-v {root}:/repo:ro -w /repo`), so that the paths in the command stay as they are. A step whose first word is not the scanner names it under
`program`: make that `docker` too. To audit an image that was built here, Trivy needs a file from `docker save`, or a real installation. The rule sets of Semgrep stand under `scan`: those for every language in `delivery.config.json`, those of a part, with the files they are for, in its steps file. CI joins the same list.

## Record keeping

`record.mjs` is the coordinator's bookkeeping. A step that starts or ends changes the ledger, the plan and `actuals.csv` together; written by hand each time, one of them gets forgotten, and after a crash
everything is decided from these files. Agents do not use it, and it refuses to run in a worktree.

| Command | What it does |
| --- | --- |
| `record.mjs start S-001 --role implement --agent <id>` | Ledger row and plan to `in_progress`, missing rows added, the start time noted. Also `--role validate`, `M0`, `T1`, `R1`. `--replace` when another agent takes over from a lost one |
| `record.mjs pause`, `record.mjs resume` | All running agents, or the named steps. Pauses are not counted as work |
| `record.mjs done S-001 --role implement` | Reads the report and the summary of its run, then writes ledger, plan and `actuals.csv` |
| `record.mjs done GATE --output "<date, the owner's words>"` | After their yes in the conversation: opens the first gate that is still shut, once every row it waits for has ended. `--ended` when they end the project there: it closes what is left |
| `record.mjs row GATE --step "<words>" --depends "<ids>"` | One more gate, below the last step of the kickoff, for example before the plan of the next release |
| `record.mjs milestone M0 --status done` | After a no-go was repaired and what failed ran once more (`--full --after-fix`, final), or the owner has signed. Also `in_progress` and `testing` |
| `record.mjs followup "<item>" --by S-001 --lands S-004` | Also `--move "<first words>" --lands …`, `--done "<first words>"`, `--list S-004` |
| `record.mjs decision "D01" --why "<text>"` | One line in the decisions log. `--status approved` or `overridden` needs `--answer "<the owner's words>"` |
| `record.mjs owner-action "<action>" --unblocks "<text>" --when "<heading>"` | The heading of `owner-actions.md` that says when it is needed; its first words are enough. `--move "<first words>" --when "<heading>"` when its time comes, `--done "<first words>"` closes it |
| `record.mjs row T1 --step "<words>"` | A ledger row for a step that is no slice, or new words in one. One that nobody will do ends with `done T1 --output "not needed: <why>"` |
| `record.mjs next "<words>"` | "Next step", the first thing a new session reads in the ledger |
| `record.mjs slice <file.json> --for S-001-R1-2` | A new slice with the next free id, in the plan and its milestone. The file has the fields of a slice in `slices.json`; what is missing is named and nothing is written. `--for` writes the id into the deferred defect it takes |
| `record.mjs after` | The formatter, if `records.format` names one, `context-budget.mjs`, `build-roadmap.mjs` and `check-records.mjs`, then the files that are ready to commit and a subject. A line that begins with `Sizes:` says that the plan's cost figures do not fit what was measured: follow it before the next slice starts |

- **It changes record files only**: the ledger, the plan and its pages, the lists in `research/delivery/`. Never git, never code. Only the owner opens a `GATE`: `done GATE` writes down their answer
  and refuses without one. While a gate is shut, nothing that waits for it can be started or ended.
- **It refuses instead of guessing**, and then no file has changed. Exit 0 done, 1 a report or a check is not complete, 2 refused.
- **Evidence is read, not believed.** `done` holds a report to the rules of `check-records.mjs` and opens the summary that `verify.mjs` left in `logs/`. When that run is red or not final, or when files
  changed since a validator's or a milestone's run, nothing is recorded. An agent never validates what it built itself.
- **A verdict keeps its evidence.** Once a slice is validated or a milestone is done, `check-records.mjs` reads the copy in `verdict/`, and a later run changes nothing. While a milestone has its go and
  waits to be closed, a later run counts too: a red one stands against the go until a green one follows, and one that was cut off with nothing red says nothing. A run never judges itself: when
  `check-records.mjs` is one of its steps, the run that is still going on is left out, and a `note:` says so.
- **`--incomplete "<reason>"`** records a step in spite of a gap: a lost agent's half report, a log that lies on another machine, an implementer's run that is red only outside its slice. The reason stays
  in the ledger. It never makes a red check a `PASS`, and a milestone takes it only for a missing log. A tester sees what is still missing with `record.mjs done M0 --dry-run`.
- **`--dry-run`** shows the change and writes nothing. Edits touch only the cell or value that changes.
- **While a check runs in this tree** a changed plan file would spoil its result, so such a command is refused. Add `--later`: it is put aside with the time of now, and `record.mjs apply` carries
  everything out in order when the check has ended. Files listed in `verify.records` of `delivery.config.json` may change at any time.
- **Figures are measured, never guessed.** Tokens, tool uses and compactions come from the agent's session file on this machine, or from `--tokens`, `--tools`, `--compactions`; what is unknown stays empty.
  If an agent stood still for long and no pause is recorded, `done` says so, and `--minus <minutes>` leaves that time out.

`check-records.mjs` reads the same files and changes nothing. Without a flag it checks everything; the agents run `--implementation S-001` or `--validation S-001` before they hand back.

`agent-time.mjs` shows where an agent's time went: test runs, reading, editing, containers, waiting. Use it before you change the process, because the cause is usually not the one that comes to mind first.

```bash
node research/delivery/tools/agent-time.mjs <agent id> --timeline    # one line for each thing it did
node research/delivery/tools/agent-time.mjs --slice S-001            # every run of a slice
node research/delivery/tools/agent-time.mjs --all                    # everything in actuals.csv, added up
```

`context … at the end` is the size of the agent's context after its last step, and `at most` the largest it had. After a compaction only the second one says how much a slice needed. Both tools read Claude
Code's own session files, whose form is not documented and may change; when they cannot be read, the tools say so and leave the figures empty.

Settings in `delivery.config.json`, all optional:

| Setting | Default | What it does |
| --- | --- | --- |
| `records.fold` | `true` | Folds the slice rows of a finished milestone into its own row. `false` keeps every row, for a trade that has to keep its records |
| `records.format` | none | The command that formats records, one word an entry, such as `["npx", "prettier", "--write", "{file}"]` |
| `commit.pattern`, `commit.maxSubject`, `commit.recordsPrefix` | Conventional Commits, `72`, `chore(delivery): ` | The form of a commit's subject, and how the subject of a records commit begins |
| `defectAreas` | the list in `templates/validation-report.md` | The areas a defect can have |
| `verify.watch.silentMinutes` | `15` | A silence longer than this counts as "nothing running", here and in `watch-stuck.mjs`. `agent-time.mjs --silent <minutes>` tries another value |

## Settings

`delivery.config.json` holds what fits the whole project. Each part of the project (the app, the services, the images, the site) brings its own checks in `research/delivery/steps/<part>.json`. Both are plain JSON, joined and
checked at the start of every tool: a mistake is named in one line, a step id used twice with both files. Files that end in `.ci.json` belong to CI. A setting you leave out has its default. Change a number for a reason,
and write the reason into the decisions log.

| At the top of `delivery.config.json` | Default | What it is |
|---|---|---|
| `project` | | `name`, `slug`, `tagline`. The slug is part of Compose project names and image names |
| `maxAgents` | 3 | The most agents at once |
| `lanes` | `single` | How many slices are built at once: `single` none beside the main tree, `paired` one worktree, `parallel` up to `maxAgents` |
| `defaultBranch` | `main` | |
| `worktrees` | | `root` (`.claude/worktrees`), `portBase` (20000), `portStep` (100). `ports`: names of environment variables, added to those of the parts; the second port of lane 3 is `portBase + 3 × portStep + 1`. `remade`: names of ignored folders that a command makes again, added to the usual ones (`node_modules`, `.venv`, `target` …), so that `close` does not ask about them |
| `uiSkills`, `plan` | | The design skill of each part with a user interface, `null` for none; and what the plan's scripts read: [plan/README.md](../../plan/README.md#settings) |
| `records`, `commit`, `defectAreas` | | See [Record keeping](#record-keeping) |
| `scan` | | `semgrepRules`, the rule sets for `{rule}` that fit every language. Those for one language are in the file of its part |
| `verify` | | The rest of this section |

| Only under `verify` | Default | What it is |
|---|---|---|
| `repeats` | 5 | How often a slice's own new tests run |
| `coverage` | 90 | The coverage limit in percent, given to commands as `{coverage}` |
| `maxReruns` | 2 | How often one red step may run again on an unchanged tree |
| `proofRuns` | 20 | How often `prove.mjs` runs a test |
| `wideFailure` | 3 | This many failed main flows ask for one complete run |
| `hubLimit` | 12 | A file that more tests than this depend on counts as shared code |
| `records` | the ledger, the lists beside it, reports, briefs, milestones | Files that may change while a check runs. The plan's files are not among them, because tests may read them |
| `env` | `{}` | Environment variables for every command |
| `parallel` | 2 | Steps at once within one `group` |
| `lock` | 1, 300 | `lookSeconds` between two looks at the lock; `goneAfterSeconds` without a sign of life, after which a holder counts as gone |
| `watch` | 20, 15, 5 | For `watch-stuck.mjs`: `stillMinutes`, `silentMinutes`, `everyMinutes` |

| Under `verify`, and at the top of a file in `steps/` | What it is |
|---|---|
| `steps` | The checks. Cheap ones run first, then by `order`, then as they are listed |
| `sharedCode` | Patterns of code that most of the product uses. A change there adds the main flows |
| `mainFlows` | Test files of the few flows that show the product works as a whole. A name that is not there is an error |
| `areas` | Which tests belong to which code, by name: `{ "code": "src/features/{area}/**", "tests": ["e2e/{area}*.spec.ts"] }`. The word in braces is yours. It chooses tests only in a step whose `inputs` hold that code |
| `imports` | To follow imports in JavaScript, TypeScript and Python: `code` (patterns), `aliases`, `pythonRoots` (folders that imports start from, `*` allowed) |
| `notChecked` | `[{ "files": [patterns], "why": "…" }]`: changed files that no step has to read, each with the reason. CI reads this list too |
| `notScanned` | `[{ "files": ["**/*.gd"], "why": "Semgrep has no rules for it" }]`: a language that no scan has rules for, or a lockfile that no audit reads, each with the reason. The doctor shows it as decided and stops asking |
| `leftovers` | Words by which a test runner is known in the process list, for `machine-lock.mjs leftovers` |
| `prove` | For `prove.mjs`: `tests`, `cwd`, `command`, `env`. Besides the words below, `{times}` when the runner repeats by itself, `{title}`, `{titlePattern}` |
| `scan` (only in `steps/`) | `{ "semgrepRules": ["p/python"], "files": ["**/*.py"] }`: rule sets of this part and the files they are for. A language that neither a part names here nor `notScanned` is told as `readByNoScan` |
| `versions` | `[{ "program": "uv", "pinnedIn": "backend/pyproject.toml", "field": "tool.uv.required-version" }]`: the file, and for JSON and TOML the field, where the project pins a program's version. `args` when the program is not asked by `--version`. A pin counts when a step of its part runs; a file that is not there yet is no error |
| `ports` (only in `steps/`) | Environment variables that hold a port of this part's servers and containers. Each lane gets its own numbers, and a `COMPOSE_PROJECT_NAME`. Name every port a lane really opens |

### A step

Only `id`, `kind` and a command are needed. A command is a list of words, one for each argument; there is no shell, so no `&&`, `|` or `*.ts`. For two commands make two steps, or a script.

| Setting | What it is |
|---|---|
| `kind` | See the next table. It decides in which runs the step takes part, unless `modes` says so |
| `command` | The form for the whole project. A step that runs in `full` needs it |
| `scoped` | The form for what changed. Without it the whole form runs, when one of the `inputs` changed |
| `rerun` | The form for single test files after a fix, when it differs from `scoped` |
| `coverageArgs` | Added to `scoped` when a changed file matches `sources`. Leave `rerun` and `scoped` out when a runner can only judge coverage over the whole suite |
| `argsIf` | Words added when a file exists: `{ "scan.toml": ["--config", "{root}/scan.toml"] }` |
| `cwd` | The folder it runs in. A step whose folder is not there is "not set up yet"; `onlyIf` names other files or folders to look for |
| `inputs` | What the step reads. When a slice changed none of it, the step does not run. Default: everything |
| `files`, `sources`, `tests` | Patterns: what `{file}` stands for, which of these count for coverage, which files are its tests |
| `proves` | `false` for a step that reads files without saying that they work, such as a formatter. It does not count as having read them. Scans never do |
| `wholeWhen` | Files after whose change the whole form runs, such as a manifest, a lockfile, the tool's own settings |
| `runIfMissing` | For an installer: run also when this is not there or was made from other `inputs`, for example `node_modules` |
| `needs` | Steps that must be green first |
| `browsers` | `{ "slice": ["chromium-desktop"], "full": ["*"] }`: what `{browser}` stands for in a slice and in a milestone |
| `modes` | Some of `own`, `check`, `full` |
| `cheap`, `lock` | Whether a red step stops the run before the long steps; whether it takes the machine lock (default: every step that is not cheap) |
| `order`, `group` | Smaller numbers first; neighbours with the same group run side by side |
| `program`, `ifMissing` | `"ifMissing": "note"` lets a slice pass without a program that is not installed; a milestone needs it all the same. `program` names it when it is not the first word |
| `off` | The id of the owner's decision that takes this step out; see [Scanners](#scanners) |
| `stopAfter` | A number for the runner's own limit of failures, given as `{stopAfter}`: hundreds of failures with one cause cost an hour and say no more than fifty. After a step reached it nobody knows the rest, so after a fix it runs whole again. Not below 50, or that costs more than it saves; 0 is no limit |
| `env`, `timeoutMinutes`, `note` | Its own environment; a limit, if you want one; a word for the reader |

| `kind`, in the order of a run | Runs in | What is special |
|---|---|---|
| `static` | all | Cheap: types, lint, format, guard tests |
| `build` | all | |
| `own-tests` | `own` | The slice's new, changed and named tests, repeated |
| `related-unit` | `check`, `full` | Tests that belong to the changed files. With `{file}` in `scoped` the runner finds them (`vitest related`, `jest --findRelatedTests`), otherwise we do, by `imports` and `areas` |
| `unit`, `custom`; after `e2e` also `docker`, `scan` | `check`, `full` | Whole when an input changed, or `scoped` |
| `e2e-own`, `e2e` | `own`; `check`, `full` | Like `own-tests`; then own, named and area tests, and the main flows for shared code |
| `parity` | `full` | For a check that is worth its time only once in a milestone |

- **Words in commands.** An argument with one of these is repeated for each value: `{file}`, `{source}`, `{browser}`, `{rule}`, and for a test file `{test}` (its path), `{testPattern}` (a regular expression for exactly it), `{testDir}`
  (its folder), `{testName}` (its name without an ending). These stand for one value: `{base}`, `{slice}`, `{root}`, `{logs}`, `{step}`, `{report}`, `{repeats}`, `{coverage}`, `{stopAfter}`, and `{changedDir}`, a folder with
  copies of the changed files for a scanner that reads folders only. Paths are written as the step's folder sees them.
- **Reports.** Let the runner write a JUnit XML file to `{report}`. Then a failure has a file and a title, a test file in which nothing ran is noticed, and after a fix only the failed files run again. Without it the step shows
  the failing lines of its output, runs whole again, and is listed under `uncounted`.
- **Patterns.** `*` stays within a folder, `**/` crosses folders, `{a,b}` is one of these, `folder/` everything in it, `!pattern` leaves out.

### Other stacks

Write a file of your own into `research/delivery/steps/`; the tools stay as they are. On the JVM make one step for each module, so that a slice tests the modules it changed: `["./gradlew", ":orders:check"]` with
`orders/**` and `gradle/**` as its `inputs`. A Go service, with `gotestsum` for the report:

```json
{
  "scan": { "semgrepRules": ["p/golang"], "files": ["**/*.go"] },
  "areas": [{ "code": "internal/{package}/**", "tests": ["internal/{package}/*_test.go"] }],
  "steps": [
    { "id": "vet", "kind": "static", "inputs": ["**/*.go", "go.mod"], "command": ["go", "vet", "./..."] },
    { "id": "own-tests", "kind": "own-tests", "tests": ["**/*_test.go"], "scoped": ["gotestsum", "--junitfile", "{report}", "--", "-count={repeats}", "{testDir}"] },
    { "id": "tests", "kind": "related-unit", "tests": ["**/*_test.go"], "inputs": ["**/*.go", "go.*"], "wholeWhen": ["go.*"],
      "command": ["gotestsum", "--junitfile", "{report}", "--", "-race", "./..."], "scoped": ["gotestsum", "--junitfile", "{report}", "--", "-race", "{testDir}"] }
  ]
}
```

A Rust tool. Its tests live inside the source files, so the pattern of tests covers the sources and the whole suite runs. `cargo` writes no report to a path you give it, so the steps are listed as `uncounted`:

```json
{
  "steps": [
    { "id": "lint", "kind": "static", "inputs": ["**/*.rs", "**/Cargo.*"], "command": ["cargo", "clippy", "--all-targets", "--", "-D", "warnings"] },
    { "id": "own-tests", "kind": "own-tests", "tests": ["**/*.rs"], "scoped": ["cargo", "test", "--workspace"] },
    { "id": "tests", "kind": "unit", "inputs": ["**/*.rs", "**/Cargo.*"], "command": ["cargo", "test", "--workspace"] }
  ]
}
```

A library in plain Node. Its suite is quick, so it always runs whole, and Node judges the coverage. The first reporter is for the reader, the second for the tool:

```json
{
  "imports": { "code": ["src/**/*.js", "test/**/*.js"] },
  "steps": [
    { "id": "lint", "kind": "static", "files": ["**/*.js"], "command": ["npx", "eslint", "."], "scoped": ["npx", "eslint", "{file}"] },
    { "id": "own-tests", "kind": "own-tests", "tests": ["test/**/*.test.js"],
      "scoped": ["node", "--test", "--test-reporter=spec", "--test-reporter-destination=stdout", "--test-reporter=junit", "--test-reporter-destination={report}", "{test}"] },
    { "id": "tests", "kind": "unit", "tests": ["test/**/*.test.js"], "inputs": ["src/**", "test/**", "package*.json"],
      "command": ["node", "--test", "--experimental-test-coverage", "--test-coverage-lines={coverage}", "--test-coverage-branches={coverage}", "--test-coverage-functions={coverage}",
        "--test-reporter=spec", "--test-reporter-destination=stdout", "--test-reporter=junit", "--test-reporter-destination={report}", "test/**/*.test.js"] }
  ]
}
```

A package that two parts share, `shared/price/`, with a manifest and a lockfile of its own. The app's steps read it, and none of them runs its tests. So it brings its own file, `shared-price.json`, in the slice that makes it:

```json
{
  "imports": { "code": ["shared/price/**/*.ts"] },
  "steps": [
    { "id": "price-install", "kind": "static", "cwd": "shared/price", "runIfMissing": "shared/price/node_modules",
      "inputs": ["shared/price/{package.json,pnpm-lock.yaml}"], "command": ["pnpm", "install", "--frozen-lockfile"] },
    { "id": "price-types", "kind": "static", "cwd": "shared/price", "needs": ["price-install"],
      "inputs": ["shared/price/**/*.{ts,json}"], "command": ["pnpm", "exec", "tsc", "--noEmit"] },
    { "id": "price-own-tests", "kind": "own-tests", "cwd": "shared/price", "needs": ["price-install"], "tests": ["shared/price/tests/**/*.test.ts"],
      "scoped": ["pnpm", "exec", "vitest", "run", "--reporter=default", "--reporter=junit", "--outputFile.junit={report}", "{test}"] },
    { "id": "price-tests", "kind": "unit", "cwd": "shared/price", "needs": ["price-install"], "tests": ["shared/price/tests/**/*.test.ts"], "inputs": ["shared/price/**"],
      "command": ["pnpm", "exec", "vitest", "run", "--reporter=default", "--reporter=junit", "--outputFile.junit={report}", "--coverage", "--coverage.include=src/**",
        "--coverage.thresholds.lines={coverage}", "--coverage.thresholds.branches={coverage}", "--coverage.thresholds.functions={coverage}"] }
  ]
}
```

With CI it also needs `shared-price.ci.json`, like those of the other parts.

After a change try `--list-steps` on a slice, then a run that you break on purpose: put one mistake into a source file and see that the right step finds it.

## Changing the tools

They have tests of their own, which use small repositories in the system's temporary folder and a stand-in for every program: `node --test "research/delivery/tools/**/*.test.mjs"`. `config.test.mjs` checks the project's own settings.
Are there none here? Then the set-up is the lean one. Before you change a tool, bring them: `"form": "whole"` in `research/kickoff.json`, and one more run of the scaffold of the skill `project-kickoff`.
State that all worktrees share (the lock, its queue, running commands, open lanes) is in the folder `delivery/` inside `.git`, and can be deleted when nothing runs. A tool is changed in a tooling step
of its own, never in the middle of a slice.

**Taking over a newer version of the skill** is such a step too, while no agent works. Update the skill, then run its scaffold with `research/kickoff.json`, first with `--dry-run`. It replaces the files that nobody changed. Beside one
that you changed the new one lies as `.kickoff-new`: merge each of these, the tools and their settings first, and delete it. Then the tools' tests, `verify.mjs --list-steps` on the last slice, `check-records.mjs`, and one line in the decisions log with both versions: the old one stands in the scaffold's record, `.kickoff-files.json` in the folder `research/`, until the scaffold ran, and the new one after it.
