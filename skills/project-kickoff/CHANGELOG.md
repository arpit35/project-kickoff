# Changelog

What is new in the skill, and what a project that is already set up has to do by hand. How such a project takes over a newer version: [references/upgrading.md](references/upgrading.md).

## 1.4.4

**The older tests of a slice are those that use what changed, and no longer those of the whole file**

- The tools take a changed file apart and compare its statements with those before the change. They follow the names that differ (a function, a setting, a fixture, a table) through other files to the tests. In a file that many tests reach, a slice used to run none of them or all; now it runs those of the changed name. JavaScript, TypeScript and Python can be taken apart, without a new package.
- In doubt the choice is wider, never narrower: a file that cannot be split, that does something else as it is loaded, or whose changed name nobody is seen to use counts whole, as before. `"chooseBy": "file"` keeps the old choice for everything.
- A test file that opens the whole app opens only the slice's own screens. A run writes down which files a change reaches (`{reached}` in a step's `env`), and the list of screens says which file each one shows (`page`).
- The validator's committed record says why each test was left out and which tests stand for each file that the tool could not place. Before, that stood only in a log that git ignores.

**A test waits for a state, with one limit that only a hang reaches**

- Each kind of test takes its limits from one file (Vitest, Playwright, pytest, the tools' own), and a guard refuses one of a test's own. Limits of a few seconds had failed good tests by the dozen on a busy computer. What measures speed keeps its limits, in its quiet step.
- `SHORT_WAITS=1` makes the waits short for a test that somebody starts by hand and expects to be red. Runs of record and CI ignore it, and say so.
- A test that ran out of time while other work kept the computer busy is named together with that work. The last line gives the command that runs it once more on the same tree; the report names the work, and the test stays a defect. `check-records.mjs` refuses a report that is silent about a test that was red and then green.

**What runs, and when**

- The builder's check runs each of the slice's own tests three times at least, and five times where the next run still ends in ten minutes. Unit tests repeat too. The guards run first in every slice's check, in every language.
- A scan says how many files it read, and one that read none is no pass.
- A run waits while another project's containers hold the memory of Docker that a step needs (`dockerMemoryGB`), without the lock. For containers of the project itself it stops and gives the command that ends them.
- A milestone's whole run stops before it starts beside another project's test run, also beside one that only waits for its turn.
- What only CI looked at is a step of the milestone's pass: the browser tests in Linux while you work on another system, the workflows, the update bot's settings, risky settings in Dockerfiles.

**The matrix**

- One browser can be left out on one system, with its reason (`"on"` in `leftOut`). WebKit runs in the pinned Linux container and on a Mac at a release, and no longer on Windows, where nobody uses it.
- One limit of workers counts for a whole run with a slow browser, however many sizes it has.
- After a change of the sizes a failed test does not run again at a size that is gone, and the last line names the sizes that went and those that nobody has run.
- `--checkpoint` is refused while the project has none, and the help is silent about it.

**The web app and its image**

- When the first load passes its limit, the step names the import that made it grow, with all that it brought, and packages that grew. It compares with a small committed record (`bundle-size.mjs --record`, written with `--keep`).
- No test, no report and nothing that git ignores goes into the build of an image: each run of the tests made it again. The steps `image-*-imports` hold `.dockerignore` to that, and also say when it leaves out a file that the build needs.

**Security and data**

- A caller who is refused counts against the limit of their address, once the token was judged: nobody can guess without end, and whoever is signed in at the same address goes on.
- An email address in an address inside another address is masked. A filter that the code has as well is held to the collector's list of cases in whatever language it is written, and to a time that grows in proportion to the text.
- `stack-smoke.mjs` brings the database back after Ctrl+C. Before, it left the stack without one. A script that changes something and puts it back is now tested by a real Ctrl+C, and `terminal.mjs` presses it.
- The exact Python stands in `backend/.python-version`, where uv looks for it. A guard holds the tests to it, and `compose-lint.mjs` holds the images to it, as it does with Node.

**Corrected**

- After a crash on Windows, `--resume` could refuse because the killed run "is going on". Windows gives the number of a process out again within seconds, and the tools took the next program with that number for the run, even the new run itself. For the same reason a program of somebody else could be ended as a leftover. Whoever began later is now somebody else.
- On Linux the tools read processor time to a hundredth of a second. `ps` tells whole seconds there, so a program that kept the computer busy looked idle in most short looks, and a run did not name it.
- When a command ends and a program that it started goes on, the step said that this was ended too. On Linux and macOS that was not so for a program that had made itself a process group of its own. The step says now that it runs on.
- The web image no longer serves Vite's manifest (`/.vite/manifest.json`), which names every file of the source. The first load's check reads it from the build, as before.
- The backend's rules name the empty `py.typed` that a new member of its workspace needs. Without it the strict pyright is red at the first import of that member.
- When a tool under test prints no line of JSON, the test's failure shows what the tool said instead.

**A project that took something over by hand**

- The scaffold's dry run and the doctor (check `version`) name files of a newer version than the project's own number says, and the versions in between that never came.
- Two modules of one name in different folders: a Python test gets the one beside it, and for any other file both count.
- What a project has to do by hand: [references/upgrading.md](references/upgrading.md), "1.4.3 → 1.4.4".

## 1.4.3

**A slice runs the tests that its change can have affected, and never a whole suite**

- Shared code, a lockfile, a setting of the build or the tests, a helper that all tests share, a migration: none of them brings every test into a slice any more. The validator's check runs the slice's own tests, the older ones that are known to use what changed, the guards, and the main flows where a change reaches more than anybody can name.
- Where nobody can tell which tests use a file and no main flow stands for it, the run asks instead of running everything: `testsToName` lists the file, and the run is not final before `--specs <files>`, or `--specs none` when a search has found none.
- `--leave-out <files> --why "<reason>"` leaves out an older test that the tool chose and that proves nothing here. The reason stays in the record. It never leaves out one of the slice's own, a guard or a red one.
- A list of tests that is too long for one command goes in parts, with one coverage for all of them. Before, it brought the whole suite.
- This is the default now (`sliceTests` is `"reached"`), and there is no checkpoint run unless a project turns it on (`checkpointEvery` is 0). A break in a place nobody expected is found by the milestone's pass, which runs everything as before.
- When several main flows fail in a slice, the last line says to repair their common cause there and to tell the coordinator.

**After a repair, less runs again**

- A linter or a scan that was green once and is red now reads only what changed since it was green.
- A test holds that a repaired test file does not bring the tests of all the code it loads, and that coverage is measured again only for what the repair changed.
- A repaired test that a runner finds by itself (`{file}`) runs once and no longer twice.

**Corrected**

- After a fix the browser tests may need two commands: some tests run again only in the browsers where they failed, the main flows in all. The second emptied the folder with the first one's traces and wrote over its report. Each command of a step has a `{step}` and a `{report}` of its own now.
- After a change of what the coverage counts, the figures of before are no longer added to the new ones. The new setting `coverageSettings` names the files that say so. A slice measures again with its own list of tests; a milestone asks for `--steps <id>` once, when the last fix is in.
- A file that code imports and that is no code itself, such as a JSON or a CSS file, leads to its tests.
- `coverageArgs` may be an empty list, for a runner that measures by itself. The example for a plain Node library uses it, and all examples but Rust's take single test files.
- The services' coverage step no longer runs, and fails, when only a lockfile or a setting changed.
- The guard test for lint rules has 300 seconds for its first call: it ran out of 60 on a full computer.
- The tools' own tests wait and try again when Windows still holds a folder they delete.
- What a project has to do by hand: [references/upgrading.md](references/upgrading.md), "1.4.2 → 1.4.3".

## 1.4.2

**The review page says what is there, and what is not**

- Every drawn screen shows on the first page, up to ten of them, and a screen that nobody has drawn yet names the slice that draws it.
- An area outside this build says so and shows its list. A feature that was cut and is done in another way until then stands apart from one that only comes on top later.
- A feature that was parked can keep its first form (`asPlanned`), and the table of words can say what a word does not mean ("Not").
- Long names, phone pictures of any width under 700, and the two verdicts of a slice fit on a phone.
- The build names a screenshot whose name nobody can place, with the right form.
- Slices that draw different screens can run at the same time: each names its own draft and its own folder of pictures, and the list of screens is a record that both may add to.

**Secrets stay out of telemetry, however an address is escaped**

- One list of forms (`tests/cases.mjs`) holds every way to write the signs around a secret: escaped once or twice in another address, or in JSON. The collector's two filters and their tests all use it, and the running stack is asked with an example of each. The web server's log ends at an escaped `?` or `#` too.
- New alert `RefusalsSpike` with its runbook: a service that refuses everybody (401, 403) is well by every other measure.

**The set-up scripts fit more projects**

- A port may be moved by a variable of any name, and a stack without secrets needs neither `init-env.mjs` nor example files.
- The doctor and the scaffold name a script whose import leads to a file that the project does not have.
- An upgrade names a line that both sides had added, when it stands in the file twice afterwards.
- A test run is started without the `PYTHON…` variables of the shell: one of them switches off every `assert`. The Python image no longer looks for plugins of Pydantic at each start.
- The Docker reference says how a lowest version for one system package is kept, and when it goes.
- What a project has to do by hand: [references/upgrading.md](references/upgrading.md), "1.4.1 → 1.4.2".

## 1.4.1

**A slice can run the tests of the code it touches, and still be quick**

- With `"sliceTests": "reached"` the validator's check runs the slice's own tests and the older ones of the code that uses what changed, each once and in one browser. For code that most of the product uses it adds the main flows. The builder runs only the slice's own. A whole suite runs only where nobody can tell which of its tests use a file, and `--list-steps` names that file.
- After a repair only the failed tests, those of the repaired code and the cheap checks run. Coverage that was measured before is kept, so no suite runs twice for its figure.
- When a slice changes a stored picture or result, the test it belongs to runs, and not all of them.
- `mainFlows` takes patterns, and the tools' own tests say when one finds nothing.

**Once really means once**

- The whole run of a milestone or a checkpoint has one record, also when it is made of several commands. A second one, or a suite that has run already, is refused. `--again "<why>"` lets it through and keeps the reason.
- A slice that repairs a test which failed only sometimes says why it failed and proves it with a few runs. The long proof comes once for all of them, at the next checkpoint or in the milestone's pass (`prove.mjs --waiting`), and no milestone gets its `go` before that.
- `next-slices.mjs` counts in one line how far the next checkpoint is.

**Two projects on one computer leave each other alone**

- A command that may be another project's is shown, and never counted, waited for or ended. `machine-lock.mjs status` names the locks that other repositories hold.
- Whether the program that started a run still lives is known by when it began, and not only by its number, which another program may have by now.

**The records say more, and stop you less**

- Slices whose brief would be refused, because nobody has said which part of a cut feature builds which rule, are named long before their turn.
- `record.mjs` asks for `--later` only while a check reads the tree. A measurement or a proof stops nothing, and a check that waits for the machine lock counts too.
- `watch-stuck.mjs --once` tells an agent that ended its turn while its run goes on from one that works.

**Corrected**

- The short rules for agents forbade what the process asks: starting Docker when it is off, and pictures made in an image.
- The order of a milestone's pass had every browser test run twice where its whole run already used all browsers.
- The builder's definition now says when a run counts.
- After a red run the way on is `--after-fix` alone, as the briefs say.
- One of the tools' own tests could wait for ever, and one was red in a project that had shortened the tools' README.
- With `"sliceTests": "reached"` one changed delivery tool runs its own tests and no longer those of all tools. `config.test.mjs` names a step with tests that cannot take single files, and a delivery tool that a step of a part calls and that is not there.
- What a project has to do by hand: [references/upgrading.md](references/upgrading.md), "1.4.0 → 1.4.1".

## 1.4.0

A first real product was set up with 1.3.0. Every file it was given was compared with what its agents had to change, and this version takes that in.

**The review page shows every screen**

- Each screen of the plan has a sheet: its picture, wide and on a phone and in each state, or a plan of its parts while there is no picture. "Not drawn yet" lists the rest, with the slice that draws each one. After a slice is built, its screenshots stand beside the drawing.
- The Overview begins with what you have to decide and by when. What the project does not build now has a place of its own, the parts the product runs on are drawn, and the research notes open on the page.
- The plan's check is red when a picture is missing, belongs to no screen, or no slice draws a screen. `build-data.mjs --check` says whether the page is out of date.

**A slice is quicker, and nothing goes unseen**

- A slice runs the tests it added or changed, and no others. After every fifth validated slice a checkpoint (`verify.mjs --checkpoint`) runs all of them in one browser, starts the local stack and scans everything. `sliceTests` and `checkpointEvery` change both.
- A milestone runs everything exactly once. After a repair only what failed runs again, with the tests of the code that changed, and for shared code the main flows. Only a release's last run is complete again.
- `--list-steps` says for each kind of run what runs and what is left to whom. A big run says at the start when the computer is busy, and with what.
- Static analysis reads the changed files among the first checks. An app that does not open is found after seconds, and an image that would lack a file is found without a build.
- In paired lanes the next slice may build on the one that is still being validated.
- Tests that no step runs are found. Before, one of the skill's own steps hid them.

**Docker and CI come in pieces**

- The new answer `pieces` names what the project needs, for example `["database", "mail"]`. Without it everything comes, as before; `[]` brings only what holds for every stack.
- `node infra/docker/stack-try.mjs` starts a second stack from nothing beside yours, asks each app, and takes it away again, also after Ctrl+C. The commands you add to it run without a shell: a line with `&&` or `$NAME` goes into a script. A container that cannot start gives up after three tries.
- CI costs less: one security job, the smallest runner for small jobs, and a new push stops the run before it unless images are published. What you decided about CI is held by a test (`ownRules`).
- One workspace with one lockfile is supported.

**Nothing gets lost on the way**

- When a feature is built in two parts, the plan says which rules belong to which part, and the agent of each part reads its own in full.
- A step is recorded only when each question to the owner in its report stands in a list. Follow-ups are settled or moved before the slice they land in is closed.
- An agent that is told to pause finishes its edit or takes it back first. Nobody ends one by force.
- The rules name everything that needs the owner's yes while the product is built.
- Full contexts are counted, and are never a reason to cut slices smaller.

**Taking over a newer version**

- With `--previous` the scaffold compares three versions of each file: the one it brought then, the one it brings now, and yours. What does not collide goes into your file; for the rest it says how many places collide. `--diff <file>` shows both.
- What only a formatter touched no longer counts as changed, whole files and single lines alike. A file that you took over by hand is known again, and a place that you filled in no longer collides with a new hint for it.
- The plan, the brief and the logs that you filled in stay as they are; the run names those whose form has news. Once a slice is validated, `--strict` asks nothing of a plan in the old form.
- New files come in groups by what they are for. `--leave-out <file> --why "…"` keeps one out for good, `--until S-004` until that slice, whose brief then names it.
- This changelog lies in the skill's folder, with a guide for the steps.

**The readiness check finds more**

- Texts that name a file the project does without, and files whose slice is through and that nobody brought.
- An outside server that the agents use and nobody connected.
- A linter whose settings were replaced and that no longer refuses text as HTML or requests past the API client.

**Corrected**

- All files have the layout that the project's own formatter wants, so its first run no longer changes them.
- In a repository with files of its own, skills of others and Windows command files keep the line ends they need, and the run names each rule that it held back.
- Finished drawings under `docs/` no longer make the scaffold leave out `.editorconfig`.
- On Windows the app could be built into a blank page, with React in it twice, when the terminal spelt the drive with a small letter. The bundler now starts in the folder as the disk spells it, and a guard test holds `vite.config.ts` to that.
- The rules for the server name how long it keeps an idle connection. One that closes it before its callers do loses a request once in a while, and a large upload with it.
- A check that stopped early no longer says of files that no step reads them, when their step had only not run yet.
- The skill's own CI runs static analysis over a new project, as that project's first push will.

**By hand in a project that is set up**

- `vite.config.ts` needs `root: APP_ROOT` from `./scripts/lib/app-root.ts`; until then the guard test is red and says so.
- What changes by itself and what needs a setting: [references/upgrading.md](references/upgrading.md), "1.3.0 → 1.4.0".

## 1.3.0

The set-up now brings what nearly every product needs sooner or later and what each project used to build again.

**New for an app with screens**

- The settings for types, lint, format, unit tests and browser tests, with guard tests that hold the design's colours, the routes and the settings to the code.
- Browser checks that run on every screen in the list `e2e/screens.ts`: layout faults (cut off, overlapping, too small to tap, sideways scrolling, also with text at 200%), accessibility, the keyboard, and the page's security headers.
- Screenshot comparison in one pinned container, so that a picture does not depend on whose machine made it.

**New for a server**

- Settings for Ruff, pyright, pytest and coverage; a check that the API's document is up to date and breaks no client; a check that a database migration can be taken back and locks nothing for long.

**New for Docker**

- `stack.mjs`: one command from a fresh clone to a running stack. It finds what is in the way first, and `reset` deletes only this project's data.
- `stack-smoke.mjs` takes the database and the cache away and looks at how the services behave. `sign-in-check.mjs` signs a person in.
- Encrypted backups with a plan for how long they are kept, and a restore that is really tried.
- `release.mjs` puts signed images on a server, watches them, and goes back by itself. With `--again` it brings a changed secret or setting there. `check-live.mjs` looks at the product from outside.

**New for operations**

- Dashboards and alarms for the services, the database, the cache and sign-in. Each alarm has a runbook and a way to try it on purpose, and a check holds them to that.
- A security register: each protection with the test that holds it.
- A guide for going live: what the owner does and when, the first deployment, the gate.

**New in the process**

- `matrix-report.mjs` shows whether each system, browser and size really ran. `changed-coverage.mjs` judges only the lines a slice changed. `generated.mjs` finds a generated file that is out of date.
- A run is refused when Node or another program has the wrong version, and containers that a lost agent left behind are found.
- A foundation checklist with what a first version usually forgets: the first page, sign-in, saved data, files, jobs, limits.

**Corrected**

- A password in the form `password=…` could pass the filter of the logs, and so could a code or a signature in an address inside JSON.
- CI's scan of the images and Dockerfiles was red on a new project: names that look like secrets, a picture container that ran as root, and system packages that nginx's image did not have repaired yet.
- The server's image takes the newer system packages when it is built, as the web image does.
- A long error in a trace was cut off at its end, where the cause stands.
- CI compared screenshots outside the pinned container, so they could differ for no reason.
- `worktree.mjs check` counted files that belong to another slice as part of this one.
- Browser tests in Firefox on Windows failed now and then: the browser stands still for seconds soon after its start. It no longer writes the cache that causes this.
- The secret scan was red on the first push of every new project: it took a checksum in the set-up's own record for a key.

**By hand in a project that is set up**

- `WEB_AUTH_URL` and `WEB_AUTH_CLIENT_ID` of the web container are now called `WEB_SIGN_IN_URL` and `WEB_SIGN_IN_CLIENT_ID`. Rename them where you deploy.
- Settings: `versions` names the programs whose version counts and the file that pins each. `stopAfter` ends a browser run that is broken as a whole.
- A changed test that no step runs now keeps a run open. Give it a step, or take it out.
- `scenarios.report` in `frontend-react.ci.json` names the report of the browser tests. Without it the matrix does not start.

## 1.2.0

- Every milestone is tested on Windows, Linux and macOS, in Chromium, Firefox and WebKit, at seven sizes from a small phone to a wide desktop. `plan.testMatrix` holds the list, and the plan's check refuses a milestone that leaves something out without a reason.
- By hand: nothing. Without the setting a project goes on as before.

## 1.1.0

- `verdict:` gives the short answer first, before a whole kickoff.
- Teams: pull requests, and a pushed branch that says who has which slice.
- Corrections from two more trial projects. The plugin installs only the skill's folder.

## 1.0.0

- First public version.
