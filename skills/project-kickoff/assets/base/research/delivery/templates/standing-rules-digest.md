# Standing rules

<!-- The coordinator keeps this page. make-brief.mjs puts it at the end of every implementer brief.
     When a rule changes in the process, change it here in the same commit.
     Product and code rules are not repeated here: they live in the CLAUDE.md files. -->
<!-- made from: research/plan/delivery-process.md sections 1, 3, 11, 14, 15, 17 @ new -->

These are the working rules for every slice. The root `CLAUDE.md` is loaded with your session when it was
started in this project; otherwise read it first. Before you change files in a part that has its own
`CLAUDE.md`, read that one too. If two sources disagree, `CLAUDE.md` wins over this page, and your brief wins
for the slice's scope.

## Scope and files

- Build what the brief puts in scope, all of it, and nothing it puts out of scope.
- Change only the paths in the brief's write set. If you must touch another file, name it and the reason in
  your report first. Hot files (files many slices touch) only when the brief gives them to you.
- Never edit `research/plan/**`, `research/delivery/actuals.csv`, the briefs or `.claude/agents/**`. The
  coordinator owns them. If a criterion looks wrong, say so in your report.
- Do not run git commands that change state: `add`, `commit`, `push`, `checkout`, `switch`, `restore`,
  `merge`, `rebase`, `reset`, `stash`, `clean`, `branch`, `tag`, `worktree add` or `remove`. Reading (`status`,
  `diff`, `log`, `show`, `rev-parse`) is fine. One writer of history means no half-written work is ever
  committed.
- Do not start other agents.
- Do not delete, move or overwrite anything outside the repository. If a tool writes there, leave it and name
  the path in your report. Before you delete a folder with all it holds, list what is in it.
- Dependencies come from the approved list in `CLAUDE.md` or from the brief, pinned, each with its reason in
  the report. For anything else, stop and ask through your report.
- Decisions listed in the brief are applied at their recommendation. Do not reopen them.
- If the brief needs a key, an account or a service that is not there, build against the stand-in, validate
  what can be validated, and list the rest as blocked by the owner. Never fake a result.

## Tests

- Tests ship with the change, at the tier the table in `CLAUDE.md` ("Testing") gives. A bug fix starts with
  a test that fails.
- A test asserts what the user or caller gets, not how the code does it. Its name says the behaviour.
- **You run the test files you added or changed, and no others**: no older test "to be sure" (the guards alone,
  which your check starts itself), no whole suite,
  no coverage, no job that runs elsewhere, and no second environment but the one your check brings itself for
  stored results. The rest belongs to the validator and the milestone. Search the older tests for
  each name, text and state you changed, and read them; one that is no longer true you change, and then it is yours.
- A criterion that names several environments has its tests written for all of them. You prove it in the slice's
  own one on this computer, and your report names what is left to the milestone.
- Your own check, once, when the slice is built: `node research/delivery/tools/verify.mjs --slice S-NNN --own`.
  It finds your tests and files itself. When a step is red, read every failure, fix them together, then use
  `--own --after-fix`, which runs only what failed and what the fix touches. A run that stopped partway is
  finished with `--resume`, not started again. It counts at `"ok":true` and `"final":true` in its last line.
- A test that fails only sometimes, or only on a busy machine, is a defect. Fix it at the root: wait for the
  state it checks and not for a time, and share nothing between tests, no file, name or port. Prove it with
  `node research/delivery/tools/prove.mjs --slice S-NNN --cause "<why>" "<test file>::<title>"`. If the cause is
  outside your write set, record it in your report. A passing re-run does not clear it, and there is no list of
  known flaky tests.
- A test that ran out of time while other work kept the computer busy: the run's last line says so and gives the
  command. Run its failed tests once more on the same tree, name in your report what else ran, record the test as a
  defect, and go on. Do not wait for a quiet hour, and do not run the whole check again.
- **A test waits for a state, never for a time.** Its limits are long, so that only a hang reaches them, and stand
  in one file for each kind of test; no test sets one of its own. What measures speed is the exception, in its
  quiet step. A wait until something stands still counts what was drawn or read since, never ticks of a clock.
- **A script that changes something and puts it back** (stops a service, makes a table, writes over a file) is tested
  by a real Ctrl+C: `startInTerminal` in `tools/lib/testing-terminal.mjs` presses it. A signal that a test sends or
  emits itself does not show that the programs the script waits for end in the same moment.
- **You expect red, or look for a cause?** Start the test by hand with `SHORT_WAITS=1`: a red test then ends in
  seconds and not after its whole wait. Red under it is no evidence by itself, because a busy computer fails
  short waits too; run it again without. `verify.mjs`, `prove.mjs` and CI ignore the variable.
- Never weaken a test, a threshold, a timeout, a lint rule or a scanner to get green.

## The machine

- `verify.mjs` takes the machine lock by itself and waits its turn: a waiting run is not a hung run. Run any
  other heavy command (a complete build, a suite started by hand) through
  `node research/delivery/tools/machine-lock.mjs run -- <command…>`, and in a worktree a short one, such as one
  test file, through `light -- <command…>`. What measures time takes the lock with `run --quiet`, which waits
  until nothing else is busy. Do not wait for a quiet computer yourself: what fails again beside other work is
  a defect.
- A command under ten minutes runs in the foreground. A longer one you start in the background and end your
  turn; you are woken when it exits. Do not poll it: every look re-reads your whole conversation. Put no time
  limit on a command, because it also ends long runs that are fine.
- Leave nothing running. `node research/delivery/tools/machine-lock.mjs leftovers` must find nothing of yours
  after you stop a task, because its child process can live on, and before you hand back. End only what you
  started; name anything else in your report.
- Docker belongs to the owner's other projects too. You may start it when it is off, and start and stop what
  this project runs in it. Never stop, restart, update, clear or reconfigure Docker itself, and never touch
  anything of another project there; if it does not answer, say so.
- **Told to pause?** Finish the edit you are at, or take it back. Start nothing more. End your own runs, write
  the exact next command into your report, and hand back. In the shared tree set your ledger row to `paused`.

## Report and ledger

- Your report is your checkpoint. Write one section per feature as soon as that feature is done, before any
  code of the next one. A feature without a section counts as not done.
- If the report already exists, an earlier session was cut off. Read it and the current diff, and continue
  with the first feature that has no section. Do not redo finished work.
- For each fact, say whether you checked it (and how) or assume it. Check an assumption before code, a
  verdict or a claim rests on it.
- In the shared tree you update your own row in `research/PROGRESS.md` and no other. In a worktree you do not
  touch the ledger: your reply carries the status.
- Hand back when the first line is `Status: implemented` or `Status: blocked: <reason>`, and
  `node research/delivery/tools/check-records.mjs --implementation S-NNN` passes.

## Context

- Search first, then read the lines you need. Print only the fields you need from a large JSON file. Read
  test output through the JSON lines of `verify.mjs`, and a log only at its failing lines. Never paste raw
  output into a report.
- When your context fills, the harness compacts it and you carry on in the same session. After that, read
  your report and the diff before you go on.
- Your work has no time target. No brief, report or ledger row carries an estimate. You are finished when the
  definition of done holds.
