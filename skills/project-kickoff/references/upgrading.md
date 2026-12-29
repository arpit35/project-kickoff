# Taking over a newer version of this skill

For a project that an older version set up. The project goes on working without it: its rules, tools and settings are its
own files. So this is a choice, and it costs one agent run and a merge. Do it when the newer version has something the
project needs, not because there is one.

`<skill>` is the folder of the newer version, `<project>` the repository.

## Who decides, and when

- **When:** between two slices, or between two rounds of lanes. No other agent works while the tools change under it. It is a tooling step of the process (`delivery-process.md`, section 9) with a brief, a report and
  one line in the project's `CHANGELOG.md`.
- **The coordinator** says what the new version brings and what it leaves out, in a few lines, before the step begins.
- **The owner** says yes to whatever the project's "Ask first" names: a new dependency, a program to install, a service, a
  changed permission, a rule of theirs that the new version would replace, and every file that goes.
- **The agent of the step** takes the rest at the skill's recommendation, except where the project decided otherwise on
  purpose. A rule that the project corrected for itself stays; the reason stands in its decisions log, its reports or in
  `git log <file>`.

## 1. Look, before anything is written

1. Commit or finish what is open. The whole upgrade is then one diff, and `git` is the way back.
2. Which version is the project on? `skillVersion` in `<project>/research/.kickoff-files.json`. Take over versions through the
   scaffold, in their order, and never by hand alone: a file or a rule that came in by hand leaves `skillVersion` where it
   was, and nobody sees what else is missing. The dry run and `doctor.mjs` name such files, when they are as this version has
   them, and the versions that never came.
3. Read [CHANGELOG.md](../CHANGELOG.md) from that version up to the new one, above all "By hand".
4. Get a copy of the project's version of the skill, in a folder outside the project. The project keeps only a hash of each
   file it was given, so without this copy nobody can tell the skill's changes from its own:

   ```bash
   git clone --quiet --depth 1 --branch v1.3.0 https://github.com/arpit35/project-kickoff <old>
   ```

5. The dry run writes nothing:

   ```bash
   node <skill>/scripts/scaffold.mjs --target <project> --previous <old> --dry-run
   ```

| In its answer | What it means | What you do |
| --- | --- | --- |
| updated | Nobody had changed the file, or only the formatter had | nothing; it is replaced |
| joined | Both changed it, in different places | it gets the skill's change; read the difference afterwards |
| beside, with a number | Both changed the same lines, so many times | a person or an agent decides |
| beside, without a number | The older text cannot be told: the project had a file of its own there, took it over by hand between two versions, or changed an answer in it | compare the two yourself, with the older text beside them (step 3) |
| kept | The project changed it, the skill did not | nothing |
| kept, but the form has news | It holds what is yours: the plan, the brief, the logs. An empty form is nothing to merge | the table of your version, below, says what the form has gained |
| created, in groups | New files, by the piece or the folder they belong to | decide for each group whether the project wants it |

What a formatter did, yours or the skill's, is no change: the run looks past it, and a file it joined that way may need
your formatter again. Only where every line was laid out anew right beside an edit does it still count as a collision.

6. `--diff <path>` with the same command shows for one file what the skill changed and where that collides with your edits.
   Look at the files that steer agents (`CLAUDE.md`, `.claude/agents/`, `delivery-process.md`, the standing rules) and at
   the settings before the run, because a changed rule there changes every later slice.

## 2. Say what does not come

A project that does without a file says so once, with the reason, and is never asked again:

```bash
node <skill>/scripts/scaffold.mjs --target <project> --leave-out "docs/<page>.md" --why "the site has this page"
node <skill>/scripts/scaffold.mjs --target <project> --leave-out "docs/design/<page>.md" --until S-004
```

The dry run proposes this itself for new files whose neighbours the project left out before. `pieces` in
`research/kickoff.json` does the same for Docker and CI: with it only the named parts come
([docker.md](docker.md) and [github.md](github.md) say what each is for).
A file that waits comes when its entry is taken out of `later` and the scaffold runs once more; `doctor.mjs` names it when
its slice is through.

## 3. Run it

1. The same command without `--dry-run`. It deletes nothing and overwrites no file with edits of yours; where both sides
   changed the same lines, the new version lies beside the file as `<name>.kickoff-new`.
2. Merge those, in this order: the tools and their settings, then the rules and agents, then the rest. For each one:
   the skill's change, your own change, and one file that holds both. Then delete the `.kickoff-new`. `--diff` is gone now,
   so get the older text as it was written for this project, in an empty folder:

   ```bash
   mkdir -p <then>/research && cp research/kickoff.json <then>/research/
   node <old>/scripts/scaffold.mjs --target <then>
   git merge-file -p --diff3 <file> <then>/<file> <file>.kickoff-new > <merged>
   ```

   Only what both changed stands in it between marks, with the older text in the middle. If your formatter lays files out in
   another way than the skill, run it over the older text and the `.kickoff-new` first, so that you compare words and not
   lines (`prettier --stdin-filepath <name> < <name>.kickoff-new`).
3. **Take nothing away without saying so.** A file that is thinned out, such as a linter's settings or a list of tests, may
   hold a protection that no other file names. The report lists each rule, check and test of the skill that did not come
   along, with the reason.
4. Do the "By hand" points of each version in between. Files that the new version no longer has stay where they are: show
   the owner the list before any goes.
5. Run your formatter over the files that came, if your settings differ from the skill's.

## 4. Prove it

```bash
node <skill>/scripts/doctor.mjs --target <project>
node --test "research/**/*.test.mjs"
node research/plan/build-roadmap.mjs --strict
node research/delivery/tools/check-records.mjs
node research/delivery/tools/verify.mjs --slice <the last validated slice> --check --list-steps
```

The last one only prints what the next slice's check would run: read whether that is what the new rules say. With changed
CI or Docker files run their own tests too. A project whose form is lean has no tests of the tools; there the next
milestone's pass is the proof.

Then one line in the decisions log with both versions, and a commit of its own. The first slice after an upgrade is worth
a closer look: its brief is the first one that the new rules wrote.

## 1.4.3 → 1.4.4

Take it over while no run of `verify.mjs` goes on, and begin an open `--check` anew afterwards. A plan, a brief and a record of 1.4.3 stay valid. If a rule of this version came into the project by hand already, take the version through the scaffold all the same: the dry run names those files.

| What | Without doing anything | To use it |
| --- | --- | --- |
| `verify.chooseBy` | A missing setting means `"name"` now: the older tests of a slice are those that use what changed. Files in other languages than JavaScript, TypeScript and Python are taken whole, as before | `"file"` for the old way. Check once on a change you know: `verify.mjs --slice S-001 --check --list-steps` |
| A step whose runner finds related tests itself (`vitest related … {file}`) | It works as before, by the whole file | `vitest run … {test}` in `scoped`, and `verify.imports.code` with every folder that holds code or tests, also the files beside `src/` and the shared packages. The steps file of the web module has both |
| `verify.repeats` | A number, such as 5, still means that many runs of each test the slice wrote. It counts for steps of the kind `own-tests` too now, which ran once before | `{ "least": 3, "most": 5, "minutes": 10 }`. `"repeats": 1` at a step whose command takes no single tests; `"repeats": true` there is not needed any more |
| Steps of the kind `guards` | They run in the builder's check too, first | nothing. A guard that takes minutes belongs under another kind |
| Limits of tests | The project's own files stay. The new guards (`limits.test.ts`, `test_waits.py`) and the new lint rule are red for a limit or a pause that stands in a test | Take over `limits.ts` or `limits.py`, give the settings of the runners their limits from it, and let tests wait for a state. What measures speed moves to `tests/perf/` or `e2e/perf/`. Nothing in a shell's profile sets `SHORT_WAITS` |
| Scans of your own | As before | `filesRead`: the pattern of the line where the program says how many files it read. And in the step's `files` leave out what the whole scan leaves out |
| Steps that start containers | As before | `dockerMemoryGB`, the most that they take together. Then a run waits for room, and says who has it |
| A milestone that starts beside another project's tests | It stops before the first step (`by: beside`) | Wait, or ask the owner which goes first; `--resume` goes on all the same |
| WebKit on Windows | The matrix of an open milestone still asks for it. With the new steps file nothing runs it: `frontend-e2e` leaves WebKit to `frontend-e2e-webkit`, which works in the Linux container | `{ "what": "webkit", "on": "windows", "why": "nobody uses it there" }` under `leftOut` of each open milestone |
| New steps for the milestone's pass | They come with the steps files, and each is a note when Docker or Trivy is missing: `frontend-e2e-webkit`, `frontend-e2e-linux` (only on Windows and macOS), `ci-workflows`, `update-bot-settings`, `risky-settings` | Run them once by name before the next milestone (`--slice M1 --full --steps <id>`). A scanner that you added to `security.yml` gets a step too: `ci-image.test.mjs` asks for it |
| `playwright.config.ts` that you have changed | It works as before | The number of workers from `frontend/scripts/lib/workers.ts`, the limits from `limits.ts`; the fixture `awake` in `e2e/helpers/test.ts` |
| Specs that open every screen | They open all of them in every slice, as before | `page` for each entry of `e2e/screens.ts`, `e2e/helpers/own-screens.ts`, and `"E2E_REACHED": "{reached}"` in the `env` of `frontend-e2e` |
| `--checkpoint` with `checkpointEvery: 0` | Refused, in one sentence | nothing, or a number |
| The validator's JSON record | `check-records.mjs --validation S-NNN`, at the hand-over only, asks for `testsLeftOut` and `testsToName` when the run had some, and for the line "Tests that failed only sometimes:" when a step was red and then green on one tree | The new template, the checklist and the validator's agent file say so. Records from before are not asked |
| The first load | As before. The step takes `--modules` and `--record` and says nothing of them within the limit | `builtModules()` from `frontend/scripts/lib/built-modules.ts` in the plugins of `vite.config.ts`, a build, and the step's command once with `--keep`. Commit `frontend/first-load.json` |
| `.dockerignore` | The steps `image-web-imports` and `image-api-imports` are red while tests, reports or other files that git ignores go into the build | Take over the list. With a test folder of another name add it. `context.test.mjs` names what git ignores and Docker does not |
| `backend/.python-version` | The guard `test_python_version.py` is red without the file, with a version that has no patch number, or on another Python. `compose-lint.mjs` is red when it stands in the root alone or the image has another version | Write the image's exact version into `backend/.python-version` and run `uv sync`. When uv does not know that version yet, raise uv |
| Limits for callers | As before | Count a caller who is refused against their address, after the token was judged. A test for each way to be refused, and one that a person signed in at the same address goes on |
| Filters for secrets that you have changed | They keep their gaps: an address that is escaped twice hides the `@` of an email address | `%(25)*40` in place of `%40`, and the two new cases. A filter in the code reads the list that `node infra/observability/tests/cases.mjs` prints |
| Scripts of your own that stop, change or create something for a time | As they are. Without a listener Ctrl+C ends a script at once, and its `finally` never runs | Listen, end what runs, put it back; test it with `startInTerminal` from `research/delivery/tools/lib/testing-terminal.mjs` |
| `machine-lock.mjs`, `prove.mjs`, `matrix-report.mjs` | Used as before | nothing |

## 1.4.2 → 1.4.3

Take it over while no run of `verify.mjs` goes on. A plan, a report and a brief of 1.4.2 stay valid.

| What | Without doing anything | To use it |
| --- | --- | --- |
| `verify.sliceTests` | What the settings say counts. A setting that is missing means `"reached"` now and meant `"own"` before. The set-up writes the line into `delivery.config.json`, and where the project never touched it, it changes with the file | For the old way put `"own"` back after the run of the scaffold. Before the first slice with `"reached"`: a step with tests needs `{test}` or `{file}` in `scoped`, and `imports` or `areas` that lead from the code to its tests. `verify.mjs --slice S-001 --check --list-steps` names under `runsWhole` the steps that cannot choose |
| `verify.checkpointEvery` | As above: a missing setting means 0 now, no checkpoint, and meant 5 before | 5, or the number you had. Without checkpoints the milestone's pass is the first to run everything, and the long proofs that wait (`prove.mjs --waiting`) come there |
| Files under `wholeWhen` of a step with tests | A change of one no longer brings the whole suite into a slice. The main flows run, or the last line asks for its tests (`testsToName`) and the run is not final without an answer | `mainFlows`, also with a few tests of the services when they have no browser tests. `areas` for files that no code imports: a migration, a stored document, a table of settings. The validator answers with `--specs <files>` or `--specs none` |
| A step of tests without `scoped`, or whose `scoped` takes no single files | It runs whole in every slice that changes an input, as before | A `scoped` with `{test}`; the tools' README has it for each example |
| A runner that finds related tests itself (`{file}`) | It no longer gets files of `wholeWhen`, because some take them for a change of everything | Put the runner's own settings, the lockfile and the file that prepares every test under `wholeWhen` |
| A step with a coverage limit, after a fix to a file of its `wholeWhen` | What was measured before counts no longer. A slice measures again with its own list of tests, and a milestone asks for `--steps <id>` when the last fix is in: the whole step, once | `coverageSettings` with the one file that says what the coverage counts, such as `vitest.config.ts`. Then a new dependency or a set-up file leaves the figures alone |
| A command that writes to a folder of its own making, and not to `{logs}/{step}` | As before: when a step needs two commands, the second may empty the folder of the first | `{logs}/{step}` and `{report}`: each command gets its own. The second is `<step>-part-2` |
| Steps files of the parts that you have changed | They work as before | From the new files: `areas` and the `inputs` of `backend-tests` and `backend-coverage`; `imports`, `files` and the `inputs` of `frontend-e2e`; `coverageSettings` of `frontend-tests` and `backend-coverage`; `wholeWhen` of `site-tests` |
| Texts of your own that speak of the checkpoint run, or of a whole suite in a slice | They stay as they are | "Verification" in the root `CLAUDE.md`, section 15 of the process, the three agents, the short rules for agents and the validator's checklist have the new words. Then `check-records.mjs --digest` |
| A checkpoint that is due, or red, while you take this over | With 0 nobody asks for it any more | Bring a red one to green first |
| A run of `--check` that is open while the tools change | Its `--after-fix` may ask for tests of files that the older run had taken whole | Begin the check anew |

## 1.4.1 → 1.4.2

Nothing has to be done first. A plan, a report or a setting of 1.4.1 stays valid.

| What | Without doing anything | To use it |
| --- | --- | --- |
| Slices that draw screens | They keep their write sets, and two of them wait for each other when both name the whole folder; a note says so | `<design of record>/drafts/<area>-<screen>.html` and `<design of record>/screens/<area>-<screen>/**` in the write set of each open one. Drawings that exist keep their names |
| `screens.json` of the design of record | It is always a record that only grows, also with an `appendOnly` of your own | nothing |
| Screenshots of what is built | The build of the review page names those whose name it cannot place; before, they were missing without a word | Rename them: `S-001-<AREA>-<screen>[-<state>]-<width>.png` |
| Parked features | They show as they are | `asPlanned`: the feature as it stood under `features` |
| "Words we use" in the vision brief | "Means" counts as "Meaning" | A third column "Not" |
| The tests of the review page | They bring settings of their own; one reads yours | nothing |
| Scripts of your own that import `ROOT`, `isMain`, `valuesOf`, `examplesOf`, `merge` or `PLACEHOLDER` from `infra/docker/init-env.mjs` | They work as before | Take the names from `infra/docker/common.mjs` before you delete `init-env.mjs` |
| Ports in the Compose files | Every variable in the place of the machine's port counts, whatever its name | Names given only for these scripts can go back to your own |
| A stack without secrets | It works as before | Delete `init-env.mjs`, its test and the example files, and name them under `leftOut` in `research/kickoff.json` |
| Filters for secrets that you have changed (`alloy/*.alloy`, `tests/cases.mjs`) | They keep their gaps | Take over the new address and field masks, and put names of your own into `NAMES` in `cases.mjs`: the tests then try them in every form |
| The web server's log (`web/default.conf`) | A query that an app escaped once more stays in it, until you take the new file | The `map` with `without_query` |
| `PYTHON…` variables of your shell | `verify.mjs` and `prove.mjs` no longer hand them on | `"verify": { "env": { "PYTHONUTF8": "1" } }` in `delivery.config.json` for one that the project needs |
| The Python image | It asks for no plugins of Pydantic | Name the ones you do not want in `PYDANTIC_DISABLE_PLUGINS`, in place of `__all__`, when you use one |
| The alert `RefusalsSpike` | It comes with `rules.yaml` and `service-down.md` when you have not changed them | Otherwise take over the rule, its section in the runbook and the two rows of the README. Compare its 30% with your own usual share, then try it once |

## 1.4.0 → 1.4.1

Take it over while no run of `verify.mjs` goes on. Without `"sliceTests": "reached"` a slice runs what it ran before.

| What | Without doing anything | To use it |
| --- | --- | --- |
| `"sliceTests": "reached"` | The validator's check now has the slice's own tests and those of the code that uses what changed in one list, each once; the builder's has the slice's own alone | `--list-steps` names under `runsWhole` each suite that still runs whole, and why. A step with tests needs `{test}` or `{file}` in `scoped`, and `imports` or `areas` that lead from the code to its tests. What every test depends on goes under `wholeWhen` |
| From `own` to `reached` | | The setting, then the texts: the first line of "Verification" and the validator's row in the root `CLAUDE.md`, section 15 of the process, step 5 of the validator's definition and the second step of its checklist. The new versions hold for both settings; correct sentences of your own |
| Steps files you have changed | They work as before | From the new files of the parts: `scoped` with `{test}` and `wholeWhen` for the services' tests, `golden` for the app's pictures, `scoped` for the site's tests |
| Coverage in a slice | After a red run the suite is measured anew, unless the runner writes its report for red tests too | The command goes through `changed-coverage.mjs`, and Vitest gets `--coverage.reportOnFailure=true` |
| Tests too heavy for a slice | With `reached` they run when a slice changes what they use | `"modes": ["checkpoint", "full"]` in their step, and an `own-tests` step beside it for the slice that changes one |
| A second `--full` or `--checkpoint` | Refused, and so is `--steps` for a suite that has run in it | `--after-fix`, or `--again "<why>"`. Correct scripts of your own that start a run twice |
| `prove.mjs` in a slice | It asks for `--cause "<why>"`. A brief written before names the command without it | Tell the agent, or write the brief anew |
| `research/delivery/proofs-waiting.json` | It comes with the first proof of a slice, and no run counts it as a change | Commit it with the slice; `prove.mjs --slice M0 --waiting` at each checkpoint and in the milestone's pass |
| Slices of a cut feature without `rules` | `next-slices.mjs` and `build-roadmap.mjs --strict` name them in a line `to do:`; nothing is red | `rules` for each half in `featureSplits`, before the slice's turn |
| Test runs that nobody can place | They are shown as `unsure` and stop no run any more | nothing |
| The standing rules for agents | `check-records.mjs` says that the process has changed since | Take over the new page, compare it with the process, then `check-records.mjs --digest` |

## 1.3.0 → 1.4.0

Everything of 1.3.0 is still read. What changes by itself, and what it needs:

| What | Without doing anything | To use it |
| --- | --- | --- |
| A slice runs only its own tests | It does from now on: `verify.sliceTests` is `"own"` when nothing is set | `"reached"` also runs the older tests of the code that uses what changed. Correct sentences of your own rules that ask for more |
| The checkpoint run | Due after so many validated slices (`verify.checkpointEvery`, 5) | 0 turns it off; then what a slice breaks in older code is found at the milestone |
| Steps of your own in `research/delivery/steps/` | A step for `check` and `full` runs at the checkpoint too, one for `["full"]` alone does not. A changed test that no step runs now keeps a run open | Every part needs a step of the kind `own-tests`, and `e2e-own` when it has browser tests: a slice runs nothing else. Guard tests get `"kind": "guards"` |
| Repeats and proofs | New tests of an `own-tests` step run once. A plain number in `verify.proofRuns` counts for slices and milestones | `"repeats": true` in a step whose tests use a real service; `{ "slice": 5, "milestone": 20 }` |
| The milestone's run | It stops at once on a busy computer and says with what; `--resume` goes on all the same. After a fix nothing whole runs again | `verify.quiet` holds the limits |
| Unit and guard tests of the app | They run in Node's environment when you take the new Vitest settings | `// @vitest-environment jsdom` on top of one that needs a page |
| A feature built by several slices | A note, until such a slice gets its brief: `make-brief.mjs` then refuses | `rules` for each half in `featureSplits`; `restOf` for a feature of a later release that takes over the rest. The message says how |
| Follow-ups that land only in steps that are done | `check-records.mjs` is red and gives the two commands for each | Settle or move them |
| Reports already written | They stay valid; nothing in them is read as a question to the owner | The new form has a last section, "For others" |
| The standing rules for agents | Nothing is said when the process they come from changes | The line "made from" at the top of the page, then `check-records.mjs --digest` |
| A `plan.sizing.limit` that was lowered because agents were compacted | It stays | The owner may raise it: compaction costs nothing worth a smaller slice |
| `research/00-vision-brief.md` | It stays as it is | A section "Words we use" with a table `\| Word \| Meaning \|`: the review page shows the words |
| `research/plan/recommended-flow.json` | It stays as it is | `ownerFlow`, the order the owner had in mind, and `changes`, what the plan does otherwise and why |
| Drawings on the review page | Areas in the old form stay valid once a slice is validated: a note names them, the page lists their parts and draws nothing. While nothing is built yet, `--strict` asks every area with an address for its `screens` | `system` (the parts that run by themselves) and `screens` in `areas.json`, `drawings` in the slices still planned and the design's `screens.json`. From the first area with `screens` on, `--strict` asks for all of them, and for a drawing or a reason |
| The folder that the bundler starts in | The guard test `app-root.test.ts` is red, because on Windows a drive with a small letter gives a blank page | Three lines in `vite.config.ts`: `import { APP_ROOT } from './scripts/lib/app-root.ts'`, `root: APP_ROOT,` and the alias `` '@': `${APP_ROOT}/src` `` |
| The keyboard check of the app's frames | The browser tests that open every screen are red until the list names a frame, and say so | `frame: '<what it is>'` in `frontend/e2e/screens.ts`, on one screen for each frame: the one before a sign-in is another than the one behind it |
| Commands of your own under `stack.prepare` and `stack.after` | CI runs them as before. The new `stack-try.mjs`, the step `stack-starts`, uses no shell and refuses a line with `&&`, `$NAME` or `*`, before it starts anything | Put such a line into a script and name that |
| Pieces of Docker and CI | All of them, as before | `pieces` in `research/kickoff.json` |
| The alert about sign-in | It comes as `sign-in.yaml` beside your `rules.yaml`. If you changed that one, the rule is there twice, and `infra/observability/check.mjs` says so | Take the rule out of your `rules.yaml` |
| One Node for all | `compose-lint.mjs` is red when an image's Node is not that of `.nvmrc` | Set both to one version |
| One security job in CI | Branch protection asks only for `ci-gate`, so nothing changes there | `security.when` and `ownRules` in `.github/ci.config.json` |
| A container that cannot start | It gives up after three tries | `STACK_RESTART` in `.env` |
| `leftOut` | A list of paths, as before | `{ "path", "why" }`, and `later` for what waits |
| The scaffold's record | It gets a second hash for each file: `sha256:<text>:<text without its layout>` | nothing |
| Another skill for the app's design | The rules named the default skill | `uiSkills` in `delivery.config.json`, and the table in `.claude/skills/README.md` |
