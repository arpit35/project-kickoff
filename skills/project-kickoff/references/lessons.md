# Lessons this way of working paid for

This way of working comes from long use, and from audits of this skill itself. Nearly every lesson below cost something
real; the few that were caught in time say "can". Read this before K5, when the plan is cut, and before the hand-over.
In every group the most valuable lesson comes first.

If you read only eight: 1, 2, 6, 9, 10, 15, 21 and 31.

## Tests and time

Measured over many slices, tests took more of a builder's time than reading, thinking and writing together. So this
group saves the most.

1. **A slice runs its own tests and those its change can have affected; the milestone runs everything, once.**
   Without it: every builder and every validator ran the older suites too, for hours, and that almost never found
   anything that a later run would not have found. And a milestone's pass repeated its whole run after each fix, and took
   several times as long as the pass itself. Later a change of shared code, a lockfile or a test helper still brought the
   whole suite, in most slices, and a complete run after every few slices came on top.
   Now: `verify.mjs --own` for the builder, `--check` for the validator, with the older tests that are known to use what
   changed, and `--full` once for the milestone. Where a change reaches more than anybody can name, the main flows stand
   for the rest. A break in an unexpected place is found at the milestone, and that is cheaper. Nobody widens a slice's
   run "to be safe", and the computer belongs to the milestone's pass alone.
2. **Validate once, by someone else, who repairs what they find.**
   Without it: reject, rework, validate again. Every round was another long agent session.
   Now: one pass by a fresh agent that distrusts the report, fixes with a failing test first, and records each defect as
   fixed or deferred. A deferred one becomes a slice.
3. **After a late fix, run only what failed and what the fix touches.**
   Without it: a one-line repair at the end cost another complete run, several times for one slice.
   Now: `--after-fix` joins the small run to the big one, in a slice and at the milestone, also when the fix is in shared
   code, and a suite that has run is refused without a reason that stays in the record. `--resume` finishes a run that
   was interrupted.
4. **A test that fails only sometimes is a defect.**
   Without it: a "known flaky" list grew, a red result stopped meaning anything, and some of the entries were real races
   in the product.
   Now: whoever finds it repairs the cause: wait for the state and not for a time, take a free port, share nothing
   between tests. Limits are so long that only a hang reaches them, because a runner's own few seconds turned good tests
   red by the dozen beside other work; a guard refuses one of a test's own, and `SHORT_WAITS=1` is for a test started by
   hand that is expected to be red. `prove.mjs` asks for that cause and repeats the test a few times; the long proof comes once for all
   repaired tests, in the milestone's pass. There is no list.
5. **Cheap checks first, and the first red one stops the run.**
   Without it: a long run ended red because of one badly formatted file, and had to be repeated.
   Now: `verify.mjs` starts with types, lint and format, and stops early with its own exit code. A test step stops after
   `stopAfter` failures: hundreds of red tests with one cause say no more than fifty.

## Checks that tell the truth

6. **A check that reads nothing is green.**
   Without it: a folder had another name than the settings expected, a test title had a typing error, every test of a
   file was skipped, a shared package had tests that no step ran. Each time the run was green, and nothing had been tested.
   Now: a run is not final while a step picked no test, a limit was not judged, or no step read a changed file or runs a
   changed test. Read the counts in the last line, not only the colour, and see each new check fail once before you
   trust it.
7. **A step that did not run is owed until it ran.**
   Without it: a step that waited behind a red one was forgotten when the red one was repaired, and the run called
   itself complete.
   Now: `verify.mjs` keeps a list of what it owes and names it. The same holds for a scanner that is not installed and a
   service without its key: owed, by name, never passed.
8. **A result that was filled in beforehand is a claim nobody made.**
   Without it: a template came with `"ok": true` in it. Handed in unchanged, it turned a red run into a "go".
   Now: templates say `[[FILL: …]]`, the record tools refuse what is not filled in, and they read the run's own summary
   instead of the report about it.

## Planning

9. **Size a slice by what one agent can hold in its context, never by hours.**
   Without it: slices that were too small each paid again for a brief, a start and a validation, and tore related work
   apart; slices that were too large needed a second session.
   Now: `context-budget.mjs` computes the size, and `plan.sizing` in `delivery.config.json` says from where on a slice
   is split. Below that, keep together what belongs together.
10. **No recommendation before research, and no research without the whole vision brief.**
    Without it: agents that got two sentences about the product brought back results that would have fitted any product,
    and the round had to be done again.
    Now: every research agent reads the vision brief whole, and every gap and recommendation names its sources.
11. **Whoever finds a gap may not be the one who confirms it.**
    Without it: an agent that is handed a theory tends to return it confirmed, in the same firm voice as its facts.
    Now: `research-critic` tries to refute each gap and each recommendation, and `plan-validator` checks a plan it did
    not write.
12. **Outside accounts must not sit in the middle of the dependency chain.**
    Without it: one early slice needed an account, and on paper nearly every later slice waited for it.
    Now: every outside service stands behind a port with a local stand-in, and the real services come last. Only one the
    product stands or falls with is tried early, in a spike.
13. **Say what will not be built.**
    Without it: a scope without limits stays in the plan until somebody looks closely, and planned work has to come out
    again.
    Now: the intake asks what the product must not become, and the gaps report lists what to drop from the idea, with
    the reason.
14. **Build the checks that watch every screen early.**
    Without it: overlapping, clipped or mismatched controls pile up, and each screen has to be gone through again.
    Now: layout, accessibility and first-load size checks belong to the first milestones, and every later slice adds its
    screens to them.

## Agents

15. **The main session does no research and builds nothing.**
    Without it: its context fills with details, and the one place that knows the whole forgets it.
    Now: agents write files, the main session reads summaries. See [orchestration.md](orchestration.md).
16. **"Completed" does not mean done.**
    Without it: a restart ended the commands that agents were waiting for. The agents were never woken, the list showed
    them as completed, and work lay half built for hours.
    Now: the output file's status line decides, and `watch-stuck.mjs --once` runs after every restart. Files grow
    section by section, so whoever takes over starts at the first one that is missing.
17. **A hung run makes no noise.**
    Without it: test processes that would never end ran for hours and slowed everything beside them, until somebody
    asked why it took so long.
    Now: `machine-lock.mjs leftovers` (it names forgotten containers too) before an agent starts, `watch-stuck.mjs` while one works. A command that
    may be another project's is shown, and only its owner ends it. No time limits on commands: they break long runs that are fine.
18. **An agent is asked to pause, never ended.**
    Without it: half an edit stays in the files when an agent is stopped in the middle of a change. It looks like
    finished work, and the next agent can build on it.
    Now: it finishes the edit it is at or takes it back, writes the next command into its report and hands back. The
    coordinator waits for that reply.
19. **An agent knows its brief and nothing else.**
    Without it: a hand-written brief forgot to name the tool versions, and two long runs failed for that reason alone.
    Now: briefs come from a script or from one skeleton, with the inputs, the write set, the versions and the stop
    conditions. `verify.mjs` refuses to start with another version than the project pins (`versions` in the settings).
20. **Never look at a running command in a loop.**
    Without it: one agent spent almost a quarter of its context asking whether its tests had finished.
    Now: start it in the background, end the turn, be woken.
21. **Keep the rule files small, and say each rule once.**
    Without it: rule files grew to hundreds of kilobytes, with their own history inside. Every agent paid for them in
    every session, and old and new versions of a rule stood side by side.
    Now: size budgets for every file. A rule lives in one place and others link to it; when it changes, the old text
    goes, and the history stays in the decisions log.
22. **Standing text lives in one template, and a changed rule is changed in every copy on the same day.**
    Without it: notes copied from the last brief carried old rules into the next, and agents followed a dropped rule
    faithfully, because a generator still said so.
    Now: the plan is data, and briefs and pages are made from it. After a change, search the whole repository for the
    old wording: `CLAUDE.md` files, agent definitions, templates, generators, memory.
23. **A summary turns a guess into a fact.**
    Without it: a licence that an agent had assumed from memory came through four summaries as settled.
    Now: notes and reports mark what was checked and what was assumed. A full context as such is no problem: agents work
    on through compaction.
24. **Measure the time, and keep it from the agents.**
    Without it: the talk was about cheaper models and faster search, while the logs showed waiting and re-reading. An
    agent that sees a figure works towards it. And silence that nobody recorded, such as a pause, counts as work.
    Now: `actuals.csv` has one row for each agent run, pauses are recorded, agents do not open the file, and a change to
    the process starts from it.

## Several slices at once

25. **On one machine, more lanes speed up building, not testing.**
    Without it: several slices ran side by side, their suites broke each other's timing, and each took far longer than
    alone.
    Now: heavy commands take turns through the machine lock, and timing steps hold it alone. More lanes only for slices
    that hardly test together.
26. **Finish the round before you start the next one.**
    Without it: slices pile up on others that nobody has validated, and one late defect can mean changing all of them.
    Now: validate, commit, bring the default branch into the next lane, merge with `--no-ff`, remove the worktree, and
    only then open new ones.
27. **Open a worktree from the local default branch, and keep the main session out of it.**
    Without it: the built-in isolation starts from the remote branch, which lacks what was not pushed yet. And a single
    `cd` into a worktree moved the main session there, with the folder of an agent that was running.
    Now: `worktree.mjs open`, `git -C <path>` and absolute paths. Git, lint, tests and scanners leave the worktrees'
    folder out; otherwise each of them walks through every lane.
28. **Every lane has its own ports, its own Compose project and its own installed packages, and none of them writes the
    ledger.**
    Without it: a browser run can test the build of the neighbouring lane and come out green, and stale copies of the
    ledger collide in the merge.
    Now: `worktree.mjs` hands out the ports, agents in a worktree report in their reply, and the coordinator writes the
    records. Generated files are generated again after a merge, never merged by hand.

## Records, commits and CI

29. **Do not touch the shared tree while a check runs in it.**
    Without it: a record, a brief or a commit written by the coordinator in the middle of a run made the result
    worthless, several times.
    Now: `verify.mjs` notices and says so. The coordinator keeps its records aside until the agent has handed back.
30. **Generate, format, check the records, commit: in this order.**
    Without it: a missing section in a report, or a generated file that nobody had formatted, turned the main branch red
    for everyone.
    Now: `record.mjs after` makes the pages and checks the records; the project's formatter runs before the commit. A
    script of your own that edits text has to fail unless it finds its place exactly once; otherwise it changes nothing,
    or the wrong line, and says "done".
31. **Where CI minutes are limited, push once for each milestone, and never wait for CI.**
    Without it: every slice was pushed, each push ran the whole CI, and the month's minutes were gone before the month
    was. Finished work stood still behind a red job that had nothing to do with it.
    Now: a commit for each slice, a push for each milestone; a failed job becomes a follow-up. macOS runners cost many
    times as much (`.github/scripts/minutes.mjs` counts them) and run only at release gates.
32. **A follow-up needs a home that is still open.**
    Without it: an item handed to a slice that was already finished is lost, because nobody opens that slice again.
    Now: `record.mjs followup` asks where an item lands, and refuses a slice or a milestone that is closed.
33. **Records need limits too.**
    Without it: the ledger and the decisions log grew until no agent could read them any more.
    Now: a ledger row is one line, a decision a few; the detail stays in the slice's report.

## Machine and Docker

34. **Give every container a memory limit.**
    Without it: a test container beside the local stack used up the virtual machine's memory. It began to swap to disk,
    and Docker did not answer for an hour.
    Now: limits in `compose.yaml`, and health checks instead of waiting times. Docker is shared with the owner's other
    work: the coordinator may start it once the owner has agreed; nobody restarts, clears or reconfigures it without
    asking.
35. **On Windows, `bash` may be another one than you think.**
    Without it: a script that starts `bash` by name from Node or Python can reach the launcher of the Linux subsystem
    instead of Git Bash, with other paths and other programs.
    Now: start programs directly, without a shell; where a shell is needed, give its full path.

## Design

36. **The owner sees a direction in pictures before anything is built on it.**
    Without it: screens are built on a look that nobody approved, and all of them are made again when the owner sees it.
    Now: directions as pictures in K6 (as many as the look is still open), one yes, and only then screens.
37. **One design skill for each part, held apart by the folder and not by good intentions.**
    Without it: with two design skills side by side, agents pick the wrong one.
    Now: each part names its skill in `uiSkills`, a skill that belongs to one part is installed only in that part's
    folder, and each brief names exactly one.

## Working with the owner

38. **If you can write "recommended" next to an option, do not ask.**
    Without it: a stream of questions, all answered with the recommended option, and finished work waiting for reviews
    that changed nothing.
    Now: take it, log it, mention it. What really needs a yes is a short list in
    [working-with-the-owner.md](working-with-the-owner.md), and deleting and scanner exceptions are on it.
39. **Say only what you have checked.**
    Without it: a safeguard was reported as on because its settings file was there. Nobody had switched it on.
    Now: "configured", "running" and "tested" are three different words.
