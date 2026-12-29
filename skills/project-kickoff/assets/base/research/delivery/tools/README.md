# Delivery tools

Small Node scripts that agents and the coordinator use to check a slice, to share one computer and to keep the records. They need Node 22 or newer and git, and install nothing. They know no language and
no test runner: every command, folder and number is in [`../delivery.config.json`](../delivery.config.json) and in the files of `../steps/`, described [below](#settings). Each prints its own help with `--help`.
Wrong use gives one line and exit code 2.

| Tool | For | What it does |
|---|---|---|
| `verify.mjs` | Everyone who builds or tests | Runs the checks of a slice or a milestone, one JSON line for each step, whole output in a log |
| `machine-lock.mjs` | Everyone | One heavy command at a time on this computer, across all agents and worktrees |
| `prove.mjs` | Whoever repairs a test that fails only sometimes | Runs the repaired tests many times, and keeps the list of those that still wait for their long proof |
| `check-records.mjs` | Agents before they hand back, the coordinator | Whether a report, or all the records together, are complete and agree |
| `conflict-markers.mjs`, `advisories.mjs`, `bundle-size.mjs` | Steps of `verify.mjs` | Conflict markers left in a file; which security advisories the slice brought in; how much the first page load weighs |
| `image-imports.mjs` | A step of `verify.mjs` | Whether an image gets every file that its code imports, in a second and without building it |
| `changed-coverage.mjs`, `generated.mjs` | Steps of `verify.mjs` | Coverage of what the slice wrote, and not of the old lines beside it; whether generated files are as their generator makes them |
| `matrix-report.mjs` | Milestone tester | Whether every cell of the milestone's matrix really ran and passed |
| `worktree.mjs` | Coordinator | Opens, checks and closes the worktrees of slices that are built side by side |
| `watch-stuck.mjs` | Coordinator | Says when a run stands still or an agent waits for something that is gone |
| `record.mjs`, `agent-time.mjs` | Coordinator | [Keep the records](#record-keeping) and measure where time went |

## verify.mjs

```bash
node research/delivery/tools/verify.mjs --slice S-001 --own --tests <files>    # the builder's own check
node research/delivery/tools/verify.mjs --slice S-001 --check                  # the validator's check
node research/delivery/tools/verify.mjs --slice M0 --full                      # the milestone: everything, once
node research/delivery/tools/verify.mjs --slice S-001 --after-fix              # after a repair, in every one of these runs
node research/delivery/tools/verify.mjs --slice S-001 --resume
node research/delivery/tools/verify.mjs --slice S-001 --steps <step>,<step>
node research/delivery/tools/verify.mjs --slice M0 --load-table                # how long each step took, and how busy the computer was
```

**Which tests run where, and why, is in [section 15 of the delivery process](../../plan/delivery-process.md#15-which-tests-run-where).** Here is how the tool carries it out.

- **Look first.** `--list-steps` with any of these prints what would run and why, and starts nothing. Its last line has every step under `runs`, or under who runs it in this one's place: `leftToValidator`,
  `leftToMilestone`. `testsToName` has the changed files whose tests nobody can tell, and `runsWhole` each step of tests that cannot run single files. It also names changed files that no step reads (`readByNoStep`) or only a later run does (`readLater`), changed tests that no step runs (`testsOfNoStep`) or none of this run (`ownTestsLeftOut`), and languages
  and lockfiles that no scan reads (`readByNoScan`): something new in the project needs a step of its own, or a reason under `notChecked` or `notScanned`.
- **The builder runs the slice's own tests**, several times each (`repeats`): the ones it added or changed, those whose stored picture or result it changed (`golden`), and those that `--tests` or `--specs` name. The `guards` run first, once.
- **The validator's `--check` runs more**, once each and in one browser: also the older tests that are known to use what changed, by `imports` and `areas`, and for shared code the main flows. With `"sliceTests": "own"` it runs
  the slice's own tests and no older one. Tests that are too heavy for a slice are a step with `"modes": ["checkpoint", "full"]`, beside an `own-tests` step for the slice that changes one of them.
- **A slice never runs a whole suite of tests**, whatever it changed. Where a change reaches more tests than anybody can name (a dependency, a setting of the build or the tests, a helper that all tests share, a migration, all in `wholeWhen`; a file that
  more tests than `hubLimit` use; one that no import and no area leads to), the main flows stand for them, beside the tests that are known. What breaks in an unexpected place all the same is found by the milestone's pass, which runs everything.
- **Older tests are chosen by the name that changed.** A slice that changes `save()` in a file of ten functions runs the tests that use `save()`, themselves or through other files, and not those of the other nine. A comment or a type alone brings
  none, because the type check reads those. In doubt the whole file counts, as it does with `"chooseBy": "file"`: when it now does something else as it is loaded, when a changed name is used there (a call at the top of the file, a decorator that keeps the function in a list), when the file is new or gone, when nobody is
  seen to use a changed name, and when the file cannot be taken apart. JavaScript, TypeScript and Python can be; a splitter for another language goes into `lib/parts.mjs`. `--list-steps` says of each test why it is there.
- **What nobody can tell, the run asks.** When no main flow stands for such a file, it is under `testsToName`, and the run is not final before somebody has answered: `--specs <files>` with tests that use it, or `--specs none` when a search has found
  none. Give the answer with `--check` when `--list-steps` has shown the question, or later with `--after-fix`. An entry under `areas` or `mainFlows` answers it for good. Code that no test imports is no question: it stands under `noTestKnownFor`.
- **A step of tests runs whole in a slice only when its commands cannot take single test files.** So give each one a `scoped` form with `{test}`, or with `{file}` for a runner that finds the related tests itself. Such a runner gets no file
  of `wholeWhen`: some take a manifest or their own settings for a change of everything. A list of tests that is too long for one command goes in parts, and the coverage is judged with the last one.
- **`--leave-out <files> --why "<reason>"`**, with `--check` and its `--after-fix`, leaves out older tests that the tool chose and that prove nothing here, such as one that calls the changed function only to get its data ready. The reason stays in the record,
  and the last line has it under `testsLeftOut`. It refuses the slice's own tests, a guard, and a test that is red in this run. Naming the test with `--specs` brings it back.
- **A checkpoint** is one run more, and only for a project that has set `checkpointEvery`: `verify.mjs --checkpoint` runs every test in one browser, for the milestone in work (`--slice` may name another). Its state is `summary-checkpoint.json` in that milestone's log folder, and
  `--list-steps` has `leftToCheckpoint`. While the setting is 0, `--checkpoint` is refused, and neither the help nor the list speaks of it.
- **What changed** is the difference between the base commit and the files on disk, new files too. The base is `--base`, else the line `Base commit: <commit>` in the slice's brief, else, in a
  worktree of its own, the commit where the lane's branch left the default branch, else `HEAD`. The first line of a run says which one. With `--checkpoint` and `--full` everything counts as changed.
- **`--tests` and `--specs`** add test files by name, from the root or as the step's folder sees them. `none` says that a search has found none. What the slice itself added or changed is found without naming it.
- **Cheap checks come first.** Then each long step takes the machine lock for itself. A step whose need (`needs`) is red waits, because it would only repeat that failure in other words. It is still owed.
- **Three ways on.** `--after-fix` runs the failed tests, the tests of the repaired code and the cheap checks, never a whole suite, and merges them into the newest run. A linter or a scan reads only what changed since it was green last. `--resume` finishes a run that stopped, on the same tree. `--steps` runs named steps again;
  on an unchanged tree a red step may run `maxReruns` times more. Add the run (`--check`, `--full` …) to mean that one instead of the newest.
- **A whole run is whole once, and has one record.** `--full --steps <some>` first and `--full` after it are two parts of one run: what the first has shown on these files is not run again. After a fix in a checkpoint or a milestone,
  `--after-fix` runs the failed tests in the browsers where they failed; a fix in shared code adds the main flows in every browser of the matrix. `--list-steps --after-fix` names under `notRunAgain` what does not run a second time.
  When the project has changed its sizes or browsers since (`plan.testMatrix`), a failed test does not run again at a size that is gone.
  A second whole run is refused, and so is `--steps` for a suite that has run. `--again "<why>"` lets it through, and the reason stays in the record and in the last line. It needs none for the next checkpoint, nor for the complete run
  before a release.
- **What CI runs is a step of the pass as well**, with `"modes": ["full"]` when it is too long for a slice, such as the browser tests in Linux while you work on Windows. Otherwise the push finds what the pass did not look at. It has a name like every step: `--full --steps <it>` runs it alone, before
  or after the others, and it belongs to the one record.
- **Coverage is kept over a red run.** After a repair the few tests that run again add to what was measured, so no suite runs twice for its figure: only a file that the repair changed is measured again, and a repaired test runs without the tests of all the code it loads. The runner has to write its report for red tests too, such as Vitest with
  `--coverage.reportOnFailure=true`. A deleted test makes it measure anew, and so does a file that says what counts (`coverageSettings`): figures by two rules are never added up.
- **A milestone has the computer for itself.** Its whole run first looks for the tests of other projects, those that wait for their turn too, and stops with `by: beside`. Then it looks at the load, and stops with `by: load` when more is in use than `quiet` allows, with the programs that use it. Every run ends test runs whose owner is gone, and
  stops with `by: others` when one is there that nobody can place. A command that may be another project's is only told, as `unsure`: no run counts it, waits for it or ends it.
- **Containers need memory.** Before a step with `dockerMemoryGB` the run looks at what Docker's machine has left. While another project's containers hold it, the run waits without the lock, says who holds how much, and goes on by itself. For this
  project's own it stops with `by: containers` and the command that ends them, because nobody else will.
- **Wrong versions stop it before it begins.** With `versions` in the settings a run asks each program for its version and compares it with the number the project pins. A run with another one proves nothing.
- **The long waits stay long.** A test that is truly red costs its whole wait, so `SHORT_WAITS=1` makes the waits short for a test that somebody starts by hand. The project's files of limits read it. `verify.mjs`, `prove.mjs` and the commands of CI drop it and say so in one line,
  because a red test under it may only mean that the computer was busy.
- **Start a long run in the background** and wait for its end; do not poll the log.

### Tests that open the whole app

A test file that goes over every screen (its layout, its accessibility) belongs to every slice that changes a screen, and grows with the app. It can take the slice's part by itself. Give its step `"env": { "E2E_REACHED": "{reached}" }`, and the run writes a
file and puts its path there: `{ "changes": [{ "path", "was", "reaches" }], "whole": [] }`. `reaches` lists the files that a changed file concerns, or is null when nobody can say (shared code, a style, a file that is gone): then all of it counts. `was` is the older text of a file that a test imports, such as the list of
screens. `whole` names the test files of which all counts, because they are the slice's own, were named by hand, or were red. Outside a slice the variable is empty. In the browser tests of the app `helpers/own-screens.ts` reads it, and opens the screens whose `page` uses what changed.

### Reading a run

Each step gives one line, a red one with the `load` while it ran, and with `beside`, what else kept the computer busy, when all its failures are tests that ran out of time. Then `next` runs those once more on the same tree. The last line counts:

```json
{"step":"backend-tests","ok":false,"durationS":41.2,"tests":{"ran":212,"skipped":0,"failed":1},"failures":["backend/tests/unit/test_items.py › test_empty_name: assert 0 == 1"],"log":"…/backend-tests.log"}
{"done":true,"ok":false,"final":false,"slice":"S-001","mode":"check","green":9,"red":["backend-tests"],"notFinal":["red: backend-tests"],"next":"read every failure, fix them together, then …"}
```

| In the last line | Means |
|---|---|
| `final: true` | The run counts. Everything it owed was checked on the tree as it is now: each step has a green result or a stated reason, a test ran in each test file the slice wrote or named, coverage was judged where this run measures it, and each changed file is read by a step of this run or a later one. Quote this line in the report |
| `notFinal` | Everything that keeps it from counting. For a changed file that no step reads: add a step that reads it, or a reason under `notChecked`. For a test that no step runs, such as those of a new shared package: `inputs` only say when a step runs, so it needs a step with a pattern for it under `tests`. When coverage was not judged for all that the slice wrote: name the tests of that code with `--specs`. For a file whose tests nobody can tell: `--specs`, with their names or `none`. When nothing has changed because the slice is committed: name its first commit's parent with `--base` |
| `stopped` | It ended early. `by: programs` one is missing, `others` a test run is there that nobody can place, `beside` another project tests on this computer, `load` the computer is busy: all four before the first step. `containers` ours hold the memory that a step needs, `checks` a cheap check is red, `files` some changed while it ran. `next` gives the ways on |
| `again` | The reasons why this whole run was made a second time |
| `unstable` | A step was red and then green without a change. That is a defect, not luck; see `prove.mjs`. The report names the test, or `check-records.mjs` refuses it |
| `notInstalled`, `notSetUp`, `takenOut` | Nobody checked this: a program is missing ([Scanners](#scanners)), the folder is not there yet, or the owner has taken the step out, with the decision's id. A milestone's run cannot be final while a program is missing |
| `uncounted` | Steps without a test report: green, but nobody saw how many tests ran |
| `skippedTests`, `removedTests` | Tests that were skipped; failed tests that a fix deleted. Say why in the report |
| `noTestKnownFor` | Changed files that no test was found for. Name their tests with `--specs`, or write one |
| `goneCells`, `newCells` | Browsers at sizes that `plan.testMatrix` no longer has since the run began, and those that came in. No test has run in a new one: run its step again with `--again "<why>"`, or leave it to the next milestone and say so |
| `testsLeftOut` | Older tests that `--leave-out` left out, each with its reason. They go into the validator's JSON record, and so does the answer for each file under `testsToName`: `check-records.mjs --validation` asks for both |
| `readLater` | Changed files that no step of this run reads, and one of the milestone, or of a checkpoint, does. Nothing to do |
| `codeNotChecked` | Changed code that `notChecked` excuses: nothing here says that it works. Say in the report what does |
| `complete` | Only with `--full`: whether it was one whole run, without fixes merged into it. A release gate asks for that |
| `advisories` | A file with security advisories the slice did not bring in. Name it in the report |

Exit codes: 0 it counts, 1 it does not, 2 wrong use, 4 stopped early. A run of `--steps` alone never counts for the slice; there 0 means green. For a red run: read the `failures` of **all** red steps, open a log
only at the lines you need, fix everything together, then `--after-fix`.

Logs are in `research/delivery/logs/<slice>/` and git ignores them. `summary-<mode>.json` there holds the state of the run. A new run of a mode deletes the logs of the last one, so `record.mjs` copies the run that a
verdict rests on to `verdict/` beside it. A slice or milestone can be run again at any time, also after its verdict.

## The other tools

```bash
node research/delivery/tools/machine-lock.mjs run -- docker compose build    # also: run --quiet, light, status, leftovers
node research/delivery/tools/prove.mjs --slice S-001 --cause "it read the list before it was saved" "frontend/tests/unit/items.test.ts::keeps the order after a delete" [more tests]
node research/delivery/tools/prove.mjs --slice M0 --waiting                  # in the milestone's pass, and at a checkpoint
node research/delivery/tools/matrix-report.mjs --milestone M0
node research/delivery/tools/watch-stuck.mjs --once
node research/delivery/tools/worktree.mjs open S-002                         # also: status, check, close
```

- **Machine lock.** `verify.mjs` and `prove.mjs` take it by themselves. Use `run --` for any other heavy command, with the program and its arguments as separate words. It serves in the order of asking, and
  a holder that died is noticed, so nobody ever removes the lock by hand. `status` also names the locks that repositories beside this one hold or wait for (`otherRepositories`): they share the computer. Only a milestone's whole run does not start beside them.
  `leftovers` lists test runs whose owner is gone, with the command that ends them; it ends nothing itself. A line with `"unsure": true` may be another project's: ask before anybody ends it. With a Compose file at the root it also names this project's containers that nobody uses any more: a test stack left running takes memory from every later run.
- **A measurement needs quiet.** A figure of time taken beside another agent's tests says how busy the computer was, and nothing else. `run --quiet --` takes the lock, waits until the commands of the others have ended and the load
  is under `quiet`, and says so when it stays above. A step with `"quiet": true` does the same. Meanwhile the others wait: whoever takes the lock, and every short command under `light --`. So an agent in a lane runs its
  tests by hand as `machine-lock.mjs light -- <command>`: it takes no turn, and disturbs no measurement. Both take `--slice <id>` for somebody outside a lane.
- **prove.mjs** runs each test once alone, then all of them again and again, as often as `proofRuns` says for a slice or a milestone, and stops at the first failure: one is enough. A slice says with `--cause` why the test failed. The test
  then waits in `research/delivery/proofs-waiting.json`, which is committed, for the long proof: `--waiting` proves all that wait in one call, in the milestone's pass or at a checkpoint before it, and empties
  the list. A milestone gets no `go` while a test of its slices waits. `--beside <step>` runs a step of `verify.mjs` beside it, a real load with its disk and memory; `--load 4` only keeps four processor cores busy. `--browsers` names the ones the tests failed in. With `--times` below the
  setting `proof.json` says `"enough": false`, and that is no proof. It needs an entry for the runner under `prove`, with a JUnit report, because only the report shows that the test ran.
- **matrix-report.mjs** holds what ran against the milestone's `matrix`: each system, with each browser at each size. It reads JUnit reports in `research/delivery/logs/M0/matrix/`, each named after its system: `windows.xml`,
  `linux.xml`, or a folder `macos-1/` with what CI kept. A cell without a report is "not run", and a pass on the second try is "flaky"; both leave it open. With Playwright, in the app's folder:
  `PLAYWRIGHT_JUNIT_INCLUDE_RETRIES=1 PLAYWRIGHT_JUNIT_OUTPUT_FILE=../research/delivery/logs/M0/matrix/linux.xml pnpm exec playwright test e2e/milestones/M0.spec.ts --reporter=line,junit`.
- **watch-stuck.mjs** runs in the background of the coordinator's session while agents work, and ends with one line when somebody has to look. `--once` is for the start of a session and after a restart: a
  restart ends the runs of agents, who then wait for ever. An agent whose turn has ended while its run goes on is told from one that works: the end of that run wakes it, and if it stays silent then, continue it. When an agent last wrote is read from Claude Code's own session files; if their form changes, that part says "unknown" and the rest goes on.
- **worktree.mjs** never merges, commits, pushes or forces. `open` branches from the *local* default branch and gives the lane its own ports and Compose project name. It refuses a slice that `next-slices.mjs` calls
  not ready, unless you add `--anyway`. `check` says whether a lane is ready to merge, and lists files outside its write set and conflicts. `close` removes a lane only when it is merged and clean and its containers are down, and keeps
  its logs. Files that git ignores and that are nowhere else, such as a typed-in key, stop it until you have copied what is needed and add `--discard-ignored`. The steps around it are in
  [running-slices.md](../running-slices.md#several-slices-at-once).
- **advisories.mjs** runs an audit and compares with the lockfiles at the base commit. A package the slice brought in blocks it; any other finding goes to `advisories.md` in the slice's log folder. In a milestone's run
  every finding blocks. It reads the reports of `trivy`, `pnpm audit`, `npm audit`, `pip-audit` and `uv audit`, and the lockfiles of pnpm, npm, uv, Poetry and Cargo; in any other lockfile it looks for name and version as text.
- **image-imports.mjs** reads `COPY`, `ADD` and `.dockerignore`, follows the imports of the files you name, and says which lead to a file that stays outside the image, and which of the named ones `.dockerignore` leaves out. It also names tests, and files that git ignores, which the image would get: each run would make it again. So a slice needs no build to know that it has not broken
  one: `image-imports.mjs --dockerfile infra/docker/web.Dockerfile --files "frontend/src/**"`. It sees imports only, not files that the code reads while it runs.
- **bundle-size.mjs** adds up what a built page loads at once, packed with gzip. Without limits it only tells the size. After the first real build give it `--max-js` and `--max-css`, a little above that, and write the record of what the load holds: the step's command with `--keep`. Over the limit the step then names the import that made it grow, with all it brought, and packages that grew. Write the record again with a new limit and at a milestone, not in each slice: an older one only names more.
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
`program`: make that `docker` too.
A scan says how many files it has read (`filesRead`), because one that read none finds nothing either. A slice's own list leaves out what CI leaves out: `security.skip` of `.github/ci.config.json`, `files` and `--exclude` of the step, and the folders that Semgrep leaves out by itself, such as `tests/`. Do you want such a file read once? Name it by hand, with an empty `.semgrepignore` in the folder you start from, and look at the number. To audit an image that was built here, Trivy needs a file from `docker save`, or a real installation. The rule sets of Semgrep stand under `scan`: those for every language in `delivery.config.json`, those of a part, with the files they are for, in its steps file. CI joins the same list.

## Record keeping

`record.mjs` is the coordinator's bookkeeping. A step that starts or ends changes the ledger, the plan and `actuals.csv` together; written by hand each time, one of them gets forgotten, and after a crash
everything is decided from these files. Agents do not use it, and it refuses to run in a worktree.

| Command | What it does |
| --- | --- |
| `record.mjs start S-001 --role implement --agent <id>` | Ledger row and plan to `in_progress`, missing rows added, the start time noted. Also `--role validate`, `M0`, `T1`, `R1`. `--replace` when another agent takes over from a lost one |
| `record.mjs pause`, `record.mjs resume` | All running agents, or the named steps. Pauses are not counted as work |
| `record.mjs done S-001 --role implement` | Reads the report and the summary of its run, then writes ledger, plan and `actuals.csv`. Refused while the report asks the owner for something that no list holds, and while a follow-up that lands in the step is open; the command that settles it is shown |
| `record.mjs done S-001 --role implement --again` | The line in `actuals.csv` is wrong, because a pause was not recorded or a question came later: measures that run once more, changes nothing else. `--finished`, `--minus` and the figures as with `done` |
| `record.mjs done GATE --output "<date, the owner's words>"` | After their yes in the conversation: opens the first gate that is still shut, once every row it waits for has ended. `--ended` when they end the project there: it closes what is left |
| `record.mjs row GATE --step "<words>" --depends "<ids>"` | One more gate, below the last step of the kickoff, for example before the plan of the next release |
| `record.mjs milestone M0 --status done` | After a no-go was repaired and what failed ran once more (`--full --after-fix`, final), or the owner has signed. Also `in_progress` and `testing` |
| `record.mjs followup "<item>" --by S-001 --lands S-004` | Also `--move "<first words>" --lands …`, `--done "<first words>"`, `--list S-004` |
| `record.mjs decision "D01" --why "<text>"` | One line in the decisions log. `--status approved` or `overridden` needs `--answer "<the owner's words>"` |
| `record.mjs owner-action "<action>" --unblocks "<text>" --when "<heading>"` | The heading of `owner-actions.md` that says when it is needed; its first words are enough. `--move "<first words>" --when "<heading>"` when its time comes, `--done "<first words>"` closes it |
| `record.mjs row T1 --step "<words>"` | A ledger row for a step that is no slice, or new words in one. One that nobody will do ends with `done T1 --output "not needed: <why>"` |
| `record.mjs next "<words>"` | "Next step", the first thing a new session reads in the ledger |
| `record.mjs slice <file.json> --for S-001-R1-2` | A new slice with the next free id, in the plan and its milestone. The file has the fields of a slice in `slices.json`; what is missing is named and nothing is written. `--for` writes the id into the deferred defect it takes |
| `record.mjs after` | The formatter, if `records.format` names one, `context-budget.mjs`, `build-roadmap.mjs` and `check-records.mjs`, then the files that are ready to commit and a subject. A line that begins with `Sizes:` says that the plan's cost figures do not fit what was measured: follow it before the next slice starts. One with `to do:` waits for somebody, such as slices whose brief would be refused |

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
- **While verify.mjs runs or waits in this tree** a changed plan file would spoil its result, so such a command is refused. A measurement or a proof reads no plan and stops nothing. Add `--later`: it is put aside with the time of now, and `record.mjs apply` carries
  everything out in order when the check has ended. Files listed in `verify.records` of `delivery.config.json` may change at any time.
- **Figures are measured, never guessed.** Tokens, tool uses and compactions come from the agent's session file on this machine, or from `--tokens`, `--tools`, `--compactions`; what is unknown stays empty.
  If an agent stood still for long and no pause is recorded, `done` says so, and `--minus <minutes>` leaves that time out.

`check-records.mjs` reads the same files and changes nothing. Without a flag it checks everything; the agents run `--implementation S-001` or `--validation S-001` before they hand back. `--message <file>` looks at a commit message and at the files it names. A line that begins with `to do:` is no fault and waits for somebody: when it says that the short rules for agents are older than the process, compare both and run it with `--digest`, which notes the text they were compared with.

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
| `design` | | The design of record and the weight of its pictures on the review page: [plan/README.md](../../plan/README.md#settings) |
| `worktrees` | | `root` (`.claude/worktrees`), `portBase` (20000), `portStep` (100). `ports`: names of environment variables, added to those of the parts; the second port of lane 3 is `portBase + 3 × portStep + 1`. `remade`: names of ignored folders that a command makes again, added to the usual ones (`node_modules`, `.venv`, `target` …), so that `close` does not ask about them |
| `uiSkills`, `plan` | | The design skill of each part with a user interface, `null` for none; and what the plan's scripts read: [plan/README.md](../../plan/README.md#settings) |
| `records`, `commit`, `defectAreas` | | See [Record keeping](#record-keeping) |
| `scan` | | `semgrepRules`, the rule sets for `{rule}` that fit every language. Those for one language are in the file of its part |
| `verify` | | The rest of this section |

| Only under `verify` | Default | What it is |
|---|---|---|
| `sliceTests` | `reached` | Which tests the validator's check of a slice runs: `reached`, the ones it added, changed or named, the older ones that are known to use what it changed, once each, and the main flows for shared code; `own`, the first of these only |
| `checkpointEvery` | 0 | 0 is no checkpoint: the milestone's pass is the first to run everything. With 5 every test runs once after five validated slices of a milestone, and no slice starts before that. Turn it on where a break in an unexpected place may not wait for the milestone |
| `repeats` | `{ "least": 3, "most": 5, "minutes": 10 }` | How often the builder runs the slice's own tests: each of them `least` times, however long that takes, and up to `most` while the next run would still end within `minutes` of the step's start. `notMore` in the step's line says that the time was up. One number counts for both. The validator runs them once |
| `coverage` | 90 | The coverage limit in percent, given to commands as `{coverage}` |
| `maxReruns` | 2 | How often one red step may run again on an unchanged tree |
| `proofRuns` | `{ "slice": 5, "milestone": 20 }` | How often `prove.mjs` runs a repaired test. A plain number counts for both |
| `wideFailure` | 3 | After this many failed main flows in a slice its last line says that they have one cause: repair it in this slice, run `--after-fix`, and tell the coordinator. With checkpoints it asks for one instead |
| `hubLimit` | 12 | A file that more tests than this depend on counts as shared code: a slice runs the main flows and the nearest of the tests, as many steps away as stay within this number |
| `chooseBy` | `name` | How the validator's check finds the older tests of a changed file: `name`, those that use the function, the setting or the fixture that changed, and in doubt those of the whole file; `file`, always those of the whole file |
| `records` | the ledger, the lists beside it, reports, briefs, milestones | Files that may change while a check runs. The plan's files are not among them, because tests may read them |
| `env` | `{}` | Environment variables for every command. Those of Python (`PYTHON…`) never come from your shell, because `PYTHONOPTIMIZE` there would switch off every `assert`: one that the project needs stands here, for everybody |
| `parallel` | 2 | Steps at once within one `group` |
| `lock` | 1, 300 | `lookSeconds` between two looks at the lock; `goneAfterSeconds` without a sign of life, after which a holder counts as gone |
| `quiet` | 40, 90, 5, 10 | When the computer counts as quiet: at most `processor` percent and `memory` percent in use, over `lookSeconds`. An editor and an open browser stay below 40 percent of the processor; above it something else is at work, and above 90 percent of the memory the system begins to swap. A measurement waits `waitMinutes` for it, then runs and says that it was not quiet. On macOS only the processor counts |
| `watch` | 20, 15, 5 | For `watch-stuck.mjs`: `stillMinutes`, `silentMinutes`, `everyMinutes` |

| Under `verify`, and at the top of a file in `steps/` | What it is |
|---|---|
| `steps` | The checks. Cheap ones run first, then by `order`, then as they are listed |
| `sharedCode` | Patterns of code that most of the product uses. A change there adds the main flows to the tests that are known to use it |
| `mainFlows` | Test files of the few flows that show the product works as a whole, by name or pattern (`e2e/main/**`), of any step of tests. They stand for all others where a change reaches too many, so choose them well. One that finds nothing is an error, and `config.test.mjs` says so before a run does |
| `areas` | Which tests belong to which code, by name: `{ "code": "src/features/{area}/**", "tests": ["e2e/{area}*.spec.ts"] }`. The word in braces is yours. It chooses tests only in a step whose `inputs` hold that code. Give one to files that no code imports and tests depend on: a migration, a table of settings, a stored document |
| `imports` | To follow imports in JavaScript, TypeScript and Python: `code` (patterns), `aliases`, `pythonRoots` (folders that imports start from, `*` allowed) |
| `notChecked` | `[{ "files": [patterns], "why": "…" }]`: changed files that no step has to read, each with the reason. CI reads this list too |
| `notScanned` | `[{ "files": ["**/*.gd"], "why": "Semgrep has no rules for it" }]`: a language that no scan has rules for, or a lockfile that no audit reads, each with the reason. The doctor shows it as decided and stops asking |
| `leftovers` | Words by which a test runner is known in the process list. A run ends those whose owner is gone, and stops before its first step when one is left that nobody can place |
| `prove` | For `prove.mjs`: `tests`, `cwd`, `command`, `env`, `browsers` when it has `{browser}`. Besides the words below, `{times}` when the runner repeats by itself, `{title}`, `{titlePattern}` |
| `scan` (only in `steps/`) | `{ "semgrepRules": ["p/python"], "files": ["**/*.py"] }`: rule sets of this part and the files they are for. A language that neither a part names here nor `notScanned` is told as `readByNoScan` |
| `versions` | `[{ "program": "uv", "pinnedIn": "backend/pyproject.toml", "field": "tool.uv.required-version" }]`: the file, and for JSON and TOML the field, where the project pins a program's version. A program that the project installs itself is a path from the folder of that file, such as `node_modules/.bin/tsc`. `args` when the program is not asked by `--version`. A pin counts when a step of its part runs; a file that is not there yet is no error |
| `ports` (only in `steps/`) | Environment variables that hold a port of this part's servers and containers. Each lane gets its own numbers, and a `COMPOSE_PROJECT_NAME`. Name every port a lane really opens |

### A step

Only `id`, `kind` and a command are needed. A command is a list of words, one for each argument; there is no shell, so no `&&`, `|` or `*.ts`. For two commands make two steps, or a script.

| Setting | What it is |
|---|---|
| `kind` | See the next table. It decides in which runs the step takes part, unless `modes` says so |
| `command` | The form for the whole project. A step that runs in `full` needs it |
| `scoped` | The form for what changed. Without it the whole form runs, when one of the `inputs` changed. With `{test}` in it a step of any kind runs the tests of the changed code, not all of them; a step of tests without it runs whole in every slice that changes an input |
| `rerun` | The form for single test files after a fix, when it differs from `scoped` |
| `coverageArgs` | Added at the end of `scoped` when a changed file matches `sources`, and the sign that this step judges coverage. An empty list when `scoped` measures by itself, as Node's runner has to: it reads no option after the files |
| `coverageSettings` | The files that say what the coverage counts, such as the runner's own settings with their list of what is left out. Default: `wholeWhen`. After a repair of one the figures of before hold no longer. A slice measures again with its own list of tests. In a milestone and at a checkpoint the repair runs without coverage, and the last line asks for `--steps <id>`, once, when the last fix is in: only all tests of the step can measure it. With an empty `coverageArgs` they run at once, because there a few tests are judged by the limit too. A step without `tests`, which only reads what another has measured, runs again |
| `argsIf` | Words added when a file exists: `{ "scan.toml": ["--config", "{root}/scan.toml"] }` |
| `cwd` | The folder it runs in. A step whose folder is not there is "not set up yet"; `onlyIf` names other files or folders to look for |
| `inputs` | What the step reads. When a slice changed none of it, the step does not run. Default: everything |
| `files`, `sources`, `tests` | Patterns: what `{file}` stands for, which of these count for coverage, which files are its tests |
| `golden` | Patterns of stored pictures and results that the tests compare with. When a slice changes one, the test it belongs to runs, and no other: a part of its path begins with the test file's name, as in `items.spec.ts-snapshots/list.png` |
| `proves` | `false` for a step that reads files without saying that they work, such as a formatter. It does not count as having read them. Scans never do |
| `wholeWhen` | Files that all of the step depends on, such as a manifest, a lockfile, the tool's own settings. After a change of one a step without tests runs its whole form. A step of tests does not in a slice: it adds the main flows, and `testsToName` asks where there are none |
| `runIfMissing` | For an installer: run also when this is not there or was made from other `inputs`, for example `node_modules` |
| `needs` | Steps that must be green first |
| `systems` | For a step that only some computers need: `["windows", "macos"]` for one that runs in a Linux container what Linux runs anyway. Elsewhere it is no part of the run, and `--list-steps` says why |
| `browsers` | `{ "slice": ["chromium-desktop"], "full": ["*"] }`: what `{browser}` stands for in a slice and a checkpoint, and in a milestone |
| `modes` | Some of `own`, `check`, `checkpoint`, `full`. A step in both `check` and `full` is in the checkpoint too; `["full"]` alone is for the milestone only |
| `repeats` | Only for `own-tests` and `e2e-own`, and only when this step is to differ from `verify.repeats`: a whole number, such as 1 where no command takes single tests |
| `filesRead` | For a scanner: a pattern with one group, the number of files that it says it has read, such as `"on (\\d+) files"`. The step's line shows the number. A scan of the whole project that read none is red. One of a slice's files is `skipped` then, with the reason, and never green |
| `dockerMemoryGB` | What the containers of this step take of the memory of Docker's machine at the most. See "Containers need memory" [above](#verifymjs) |
| `quiet` | `true` for a step that measures time: see "A measurement needs quiet" [above](#the-other-tools). It holds the machine lock and has no `group` |
| `cheap`, `lock` | Whether a red step stops the run before the long steps; whether it takes the machine lock (default: every step that is not cheap) |
| `order`, `group` | Smaller numbers first; neighbours with the same group run side by side |
| `program`, `ifMissing` | `"ifMissing": "note"` lets a slice pass without a program that is not installed; a milestone needs it all the same. `program` names it when it is not the first word |
| `off` | The id of the owner's decision that takes this step out; see [Scanners](#scanners) |
| `stopAfter` | A number for the runner's own limit of failures, given as `{stopAfter}`: hundreds of failures with one cause cost an hour and say no more than fifty. After a step reached it nobody knows the rest, so after a fix it runs whole again. Not below 50, or that costs more than it saves. In a milestone's run it is always 0, no limit: it runs once and has to show all failures |
| `env`, `timeoutMinutes`, `note` | Its own environment, where `{report}` is the path of the report and `{reached}` that of a file for [tests that open the whole app](#tests-that-open-the-whole-app); a limit, if you want one; a word for the reader |

| `kind`, in the order of a run | Runs in | What is special |
|---|---|---|
| `static` | all | Cheap: types, lint, format |
| `guards` | all | Cheap: tests that hold lists and files to each other, in every language that has such tests. All of them, whatever changed, before the long steps and again after a repair. With `sliceTests` on `own` only in `checkpoint` and `full` |
| `build` | all | |
| `own-tests` | `own`, `check` | The slice's new, changed and named tests, and nothing else. In `check` those that another step runs are left to it, so that no test runs twice |
| `related-unit` | `check`, `checkpoint`, `full` | In `check` the tests that belong to the changed files; with `own` it is not in `check`. Whole in the others. The tests: with `{test}` in `scoped` we find them, by `imports`, `areas` and the name that changed. With `{file}` the runner does (`vitest related`, `jest --findRelatedTests`), always by the whole file and without `hubLimit` |
| `unit` | `check`, `checkpoint`, `full` | Like `related-unit` when `scoped` takes `{test}`. Otherwise whole when an input changed |
| `custom`; after `e2e` also `docker`, `scan` | `check`, `checkpoint`, `full` | Whole when an input changed, or `scoped`. So a slice builds an image or audits a lockfile only when it changed that itself, and its validator does it, once |
| `e2e-own` | `own`, `check` | Like `own-tests`, in a browser |
| `e2e` | `check`, `checkpoint`, `full` | In `check`, if `scoped` takes `{test}`, the tests of the changed code by `areas` and `imports`, and the main flows for shared code, in the slices' browser; with `own` it is not in `check`. Then all of them, at the milestone in all of the matrix |
| `parity` | `full` | For a check that is worth its time only once in a milestone, such as a measurement |

- **Words in commands.** An argument with one of these is repeated for each value: `{file}`, `{source}`, `{browser}`, `{rule}`, and for a test file `{test}` (its path), `{testPattern}` (a regular expression for exactly it), `{testDir}`
  (its folder), `{testName}` (its name without an ending). These stand for one value: `{base}`, `{slice}`, `{root}`, `{logs}`, `{step}`, `{report}`, `{repeats}` (the least number in the first command, 1 in each one after it), `{coverage}`, `{stopAfter}`, and `{changedDir}`, a folder with
  copies of the changed files for a scanner that reads folders only. Paths are written as the step's folder sees them. A step may need several commands, for a long list or for tests that run again in fewer browsers than others.
  Then each has a `{step}` and a `{report}` of its own, the second `web-e2e-part-2`: write what a runner leaves behind to `{logs}/{step}`, and no command empties the folder of another. The record counts them together.
- **Reports.** Let the runner write a JUnit XML file to `{report}`. Then a failure has a file and a title, a test file in which nothing ran is noticed, and after a fix only the failed files run again. Without it the step shows
  the failing lines of its output, runs whole again, and is listed under `uncounted`.
- **Patterns.** `*` stays within a folder, `**/` crosses folders, `{a,b}` is one of these, `folder/` everything in it, `!pattern` leaves out.

### Other stacks

Write a file of your own into `research/delivery/steps/`; the tools stay as they are. Every part with tests needs two steps for them: one of the kind `own-tests` or `e2e-own`, or no slice ever runs its own tests, and one for all of
them, with a `scoped` form for single test files, or it runs whole in every slice that changes an input. On the JVM make both for each module: `["./gradlew", ":orders:test", "--tests={testName}"]` is the `scoped` of both, `["./gradlew", ":orders:check"]` the `command`
of the second, with `orders/**` and `gradle/**` as its `inputs`, and an area such as `orders/src/main/**/{name}.kt` with the tests `orders/src/test/**/{name}Test.kt`. A Go service, with `gotestsum` for the report:

```json
{
  "scan": { "semgrepRules": ["p/golang"], "files": ["**/*.go"] },
  "areas": [{ "code": "internal/{package}/**", "tests": ["internal/{package}/*_test.go"] }],
  "steps": [
    { "id": "vet", "kind": "static", "inputs": ["**/*.go", "go.mod"], "command": ["go", "vet", "./..."] },
    { "id": "own-tests", "kind": "own-tests", "tests": ["**/*_test.go"], "scoped": ["gotestsum", "--junitfile", "{report}", "--", "-count=1", "{testDir}"] },
    { "id": "tests", "kind": "related-unit", "tests": ["**/*_test.go"], "inputs": ["**/*.go", "go.*"], "wholeWhen": ["go.*"],
      "command": ["gotestsum", "--junitfile", "{report}", "--", "-race", "./..."], "scoped": ["gotestsum", "--junitfile", "{report}", "--", "-race", "{testDir}"] }
  ]
}
```

A Rust tool. Its tests live inside the source files, so the pattern of tests covers the sources and the whole suite runs, in every slice: the one case where nothing can choose. In a workspace of several crates make these two steps for each crate, with
`-p <crate>` in the commands and the crate's folder as `inputs`; tests in `tests/<name>.rs` can be chosen with `--test={testName}`. `cargo` writes no report to a path you give it, so the steps are listed as `uncounted`:

```json
{
  "steps": [
    { "id": "lint", "kind": "static", "inputs": ["**/*.rs", "**/Cargo.*"], "command": ["cargo", "clippy", "--all-targets", "--", "-D", "warnings"] },
    { "id": "own-tests", "kind": "own-tests", "repeats": 1, "tests": ["**/*.rs"], "scoped": ["cargo", "test", "--workspace"] },
    { "id": "tests", "kind": "unit", "inputs": ["**/*.rs", "**/Cargo.*"], "command": ["cargo", "test", "--workspace"] }
  ]
}
```

A library in plain Node. A slice runs the tests that import what it changed, and `changed-coverage.mjs` judges what the slice wrote; the milestone runs all of them. The first reporter is for the reader, the others for the tools:

```json
{
  "imports": { "code": ["src/**/*.js", "test/**/*.js"] },
  "steps": [
    { "id": "lint", "kind": "static", "files": ["**/*.js"], "command": ["npx", "eslint", "."], "scoped": ["npx", "eslint", "{file}"] },
    { "id": "own-tests", "kind": "own-tests", "tests": ["test/**/*.test.js"],
      "scoped": ["node", "--test", "--test-reporter=spec", "--test-reporter-destination=stdout", "--test-reporter=junit", "--test-reporter-destination={report}", "{test}"] },
    { "id": "tests", "kind": "related-unit", "tests": ["test/**/*.test.js"], "sources": ["src/**/*.js"], "coverageArgs": [],
      "inputs": ["src/**", "test/**", "package*.json"], "wholeWhen": ["package*.json"],
      "command": ["node", "research/delivery/tools/changed-coverage.mjs", "--base", "{base}", "--lcov", "{logs}/{step}/lcov.info", "--limit", "{coverage}", "--",
        "node", "--test", "--experimental-test-coverage", "--test-reporter=spec", "--test-reporter-destination=stdout", "--test-reporter=junit", "--test-reporter-destination={report}",
        "--test-reporter=lcov", "--test-reporter-destination={logs}/{step}/lcov.info", "test/**/*.test.js"],
      "scoped": ["node", "research/delivery/tools/changed-coverage.mjs", "--base", "{base}", "--lcov", "{logs}/{step}/lcov.info", "--limit", "{coverage}", "--",
        "node", "--test", "--experimental-test-coverage", "--test-reporter=spec", "--test-reporter-destination=stdout", "--test-reporter=junit", "--test-reporter-destination={report}",
        "--test-reporter=lcov", "--test-reporter-destination={logs}/{step}/lcov.info", "{test}"] }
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
    { "id": "price-tests", "kind": "related-unit", "cwd": "shared/price", "needs": ["price-install"], "tests": ["shared/price/tests/**/*.test.ts"], "inputs": ["shared/price/**"],
      "files": ["shared/price/{src,tests}/**/*.ts"], "sources": ["shared/price/src/**/*.ts"], "wholeWhen": ["shared/price/{package.json,pnpm-lock.yaml,vitest.config.ts}"],
      "command": ["pnpm", "exec", "vitest", "run", "--reporter=default", "--reporter=junit", "--outputFile.junit={report}", "--coverage", "--coverage.include=src/**",
        "--coverage.thresholds.lines={coverage}", "--coverage.thresholds.branches={coverage}", "--coverage.thresholds.functions={coverage}"],
      "scoped": ["node", "../../research/delivery/tools/changed-coverage.mjs", "--base", "{base}", "--lcov", "{logs}/{step}/lcov.info", "--limit", "{coverage}", "--",
        "pnpm", "exec", "vitest", "run", "--reporter=default", "--reporter=junit", "--outputFile.junit={report}", "{test}"],
      "coverageArgs": ["--coverage", "--coverage.include={source}", "--coverage.reporter=lcovonly", "--coverage.reportsDirectory={logs}/{step}", "--coverage.reportOnFailure=true"],
      "rerun": ["pnpm", "exec", "vitest", "run", "--reporter=default", "--reporter=junit", "--outputFile.junit={report}", "{test}"] }
  ]
}
```

With CI it also needs `shared-price.ci.json`, like those of the other parts.

**One workspace for the whole repository**: one manifest and one lockfile in the root, and packages below it. What is there once has its steps once, in a file of the project's own, `workspace.json`. Take the installing steps out of
the parts' files; the steps of every part need `install` instead:

```json
{
  "versions": [{ "program": "node", "pinnedIn": ".nvmrc" }],
  "steps": [
    { "id": "install", "kind": "static", "runIfMissing": "node_modules", "inputs": ["{package.json,pnpm-lock.yaml,pnpm-workspace.yaml}", "{apps,packages}/*/package.json"],
      "command": ["pnpm", "install", "--frozen-lockfile"] },
    { "id": "lint", "kind": "static", "needs": ["install"], "files": ["**/*.{ts,tsx}"], "wholeWhen": ["eslint.config.js"],
      "command": ["pnpm", "exec", "eslint", "."], "scoped": ["pnpm", "exec", "eslint", "{file}"] },
    { "id": "audit", "kind": "scan", "inputs": ["pnpm-lock.yaml"],
      "command": ["node", "research/delivery/tools/advisories.mjs", "--format", "pnpm", "--base", "{base}", "--lockfile", "pnpm-lock.yaml", "--notes", "{logs}/advisories.md", "--", "pnpm", "audit", "--json"] }
  ]
}
```

```json
{
  "imports": { "code": ["apps/web/**/*.{ts,tsx}"], "aliases": { "@/": "apps/web/src/" } },
  "steps": [
    { "id": "web-types", "kind": "static", "cwd": "apps/web", "needs": ["install"], "inputs": ["apps/web/**/*.{ts,tsx,json}", "packages/**"], "command": ["pnpm", "exec", "tsc", "--noEmit"] },
    { "id": "web-own-tests", "kind": "own-tests", "cwd": "apps/web", "needs": ["install"], "tests": ["apps/web/tests/**/*.test.ts"],
      "scoped": ["pnpm", "exec", "vitest", "run", "--reporter=default", "--reporter=junit", "--outputFile.junit={report}", "{test}"] },
    { "id": "web-tests", "kind": "related-unit", "cwd": "apps/web", "needs": ["install"], "tests": ["apps/web/tests/**/*.test.ts"], "inputs": ["apps/web/**", "packages/**", "pnpm-lock.yaml"],
      "files": ["apps/web/{src,tests}/**/*.{ts,tsx}", "packages/*/src/**/*.ts"], "wholeWhen": ["{package.json,pnpm-lock.yaml}", "apps/web/{package.json,vitest.config.ts}"],
      "command": ["pnpm", "exec", "vitest", "run", "--reporter=default", "--reporter=junit", "--outputFile.junit={report}"],
      "scoped": ["pnpm", "exec", "vitest", "related", "--run", "--reporter=default", "--reporter=junit", "--outputFile.junit={report}", "{file}"] }
  ]
}
```

In each part's `.ci.json` the folder stays the part's, and `lockfile` and `manifest` name the root's files:

```json
{
  "checks": [
    { "name": "Contract", "folder": "packages/contract", "exists": "packages/contract/package.json",
      "changes": ["packages/contract/**", "pnpm-lock.yaml", "pnpm-workspace.yaml"], "toolchain": "node", "packageManager": "pnpm",
      "versionFile": ".nvmrc", "lockfile": "pnpm-lock.yaml", "manifest": "package.json",
      "install": ["pnpm install --frozen-lockfile"], "run": ["pnpm exec tsc --noEmit"] }
  ]
}
```

A change of the root's lockfile concerns every part, so it stands in the `changes` and the `wholeWhen` of each.

After a change try `--list-steps` on a slice, then a run that you break on purpose: put one mistake into a source file and see that the right step finds it.

## Changing the tools

They have tests of their own, which use small repositories in the system's temporary folder and a stand-in for every program: `node --test "research/delivery/tools/**/*.test.mjs"`. `config.test.mjs` checks the project's own settings. A test of a tool waits with `until` of `lib/testing.mjs`, for a state and never for a time.
Are there none here? Then the set-up is the lean one. Before you change a tool, bring them: `"form": "whole"` in `research/kickoff.json`, and one more run of the scaffold of the skill `project-kickoff`.
State that all worktrees share (the lock, its queue, running commands, open lanes) is in the folder `delivery/` inside `.git`, and can be deleted when nothing runs. A tool is changed in a tooling step
of its own, never in the middle of a slice.

**Taking over a newer version of the skill** is such a step too, while no agent works. The page `upgrading.md` among the skill's references leads through it: what changed since your version
(`skillVersion` in the scaffold's record, `.kickoff-files.json` in the folder `research/`), a dry run that shows where your edits and its own collide, what to leave out, and the proof afterwards.
