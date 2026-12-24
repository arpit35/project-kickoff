# Standing rules

<!-- The coordinator keeps this page. make-brief.mjs puts it at the end of every implementer brief.
     Source: research/plan/delivery-process.md. When a rule changes there, change it here in the same commit.
     Product and code rules are not repeated here: they live in the CLAUDE.md files. -->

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
  the path in your report.
- Dependencies come from the approved list in `CLAUDE.md` or from the brief, pinned, each with its reason in
  the report. For anything else, stop and ask through your report.
- Decisions listed in the brief are applied at their recommendation. Do not reopen them.
- If the brief needs a key, an account or a service that is not there, build against the stand-in, validate
  what can be validated, and list the rest as blocked by the owner. Never fake a result.

## Tests

- Tests ship with the change, at the tier the table in `CLAUDE.md` ("Testing") gives. A bug fix starts with
  a test that fails.
- A test asserts what the user or caller gets, not how the code does it. Its name says the behaviour.
- **You run the tests you added or changed**, plus older ones you have a reason to think you broke. The
  validator runs what the slice reaches. The milestone pass runs everything. Do not run whole suites.
- Your own check, once, when the slice is built:
  `node research/delivery/tools/verify.mjs --slice S-NNN --own --tests <files…>`. It repeats your own tests
  and adds the guard tests, the static checks and the build. When a step is red, read every failure, fix
  them together, then use `--own --after-fix`, which runs only what failed and what the fix touches. A run
  that stopped partway is finished with `--resume`, not started again.
- A test that fails only sometimes, or only on a busy machine, is a defect. Fix it at the root: wait for the
  state it checks and not for a time, and share nothing between tests, no file, name or port. Prove it with
  `node research/delivery/tools/prove.mjs --slice S-NNN "<test file>::<title>"`. If the cause is outside your
  write set, record it in your report. A passing re-run does not clear it, and there is no list of known
  flaky tests.
- Never weaken a test, a threshold, a timeout, a lint rule or a scanner to get green.

## The machine

- `verify.mjs` takes the machine lock by itself and waits its turn: a waiting run is not a hung run. Run any
  other heavy command (a whole suite, a complete build, a coverage run) through
  `node research/delivery/tools/machine-lock.mjs run -- <command…>`.
- Start a long command in the background and end your turn; you are woken when it exits. Do not poll it in a
  loop: every check re-reads your whole conversation.
- Leave nothing running. Before you hand back, `node research/delivery/tools/machine-lock.mjs leftovers` must
  find none. End only what you started; name anything else in your report.
- When the coordinator says to pause: end your own runs, bring the report up to date with the exact next
  command, set your ledger row to `paused` and hand back.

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
