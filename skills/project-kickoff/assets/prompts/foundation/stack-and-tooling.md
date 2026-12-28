# Brief: stack and tooling

Read [`_shared.md`](_shared.md) first.

**When the page is the product itself** there is one part, so one agent sets it up. With the module `site` alone you do this brief and then [`site.md`](site.md) in the same run, with both write sets. With `frontend-react` alone `site.md` does not apply; copy the skill's `landing-page/copy-worksheet.md` and `checklist.md` into `docs/design/`.
Either way the key of the part that is not there goes out of `plan.folders` and `uiSkills` in one edit, because briefs and checks read both.

**Goal.** The stack is written down once, with versions that were looked up today, and the delivery tools know this project's commands.

**Read.** `references/stack.md` and `references/tools.md` of the skill; `research/research_notes/stack.md` and `technology.md`; the decisions about technology.

**Write set**

- `docs/adr/`: `0001-repository-layout.md`, a new `0002-stack.md` from the template, the index
- the nested `CLAUDE.md` of each part: the modules' ones, renamed when the folder has another name, and one you write for a part that no module covers. For a landing page beside a product never anything in `site/`: [`site.md`](site.md) is the brief of another agent
- the settings files of the checks, which a module brings into its part (lint, types, tests, coverage) with `tests/guards/`
- `research/delivery/delivery.config.json`, and in `research/delivery/steps/` the files of your parts (not those of `site`, `docker`, `observability` and `github`)
- the version pins that the tools, CI and containers read (for example `.nvmrc` or `.python-version`), in the project folder they belong to
- `.mcp.json`, only when the spawn message says that the owner agreed to a server; for a product with screens that is 21st.dev by default. Says the message nothing about it, ask in your answer

## Work

1. **Settle the versions.** The note that answers the stack track may have a version table. Look up every row that is more than a few days old, and every layer it lacks. Take the newest line with support, check the pairs that must fit together (runtime and framework, linter and language, driver and database),
   and prefer long-term support for runtimes. Correct the versions of `kickoff.json` in your own files, and report every other file that still shows an old one.
   With the web module `frontend/playwright.Dockerfile` gets the tag and the digest of the Playwright version you chose (`docker buildx imagetools inspect mcr.microsoft.com/playwright:v<version>-noble`).
2. **Write ADR 0002**: the table of layers with choice, version, licence, supported until, source and date; why each choice fits this product, in a line; what was rejected and why; what would make us change it.
3. **Finish ADR 0001**: the shape and the folders this product really has. One library or tool may stay at the root; several parts each get a folder. Parts of one language that share packages may be one workspace with one lockfile (`references/stack.md`, "Repository layout", says when and what follows). In an existing repository, describe its layout; do not move files. When the product is delivered as a package, say what goes into it and check it by building one: `research/`, `.claude/` and the tools stay in the repository and out of the package.
   Put into your reply the list `system` for `research/plan/areas.json`, in the form `research/plan/README.md` shows: each part that is started or paid for by itself, and what it calls. The review page draws the system from it, and draws nothing without it. The coordinator writes it into the file.
4. **Fill the nested `CLAUDE.md` files.** Remove rules for things this product does not have (for example a queue, sign-in, uploads), because a rule about nothing costs every agent attention. Add the rules that this product's hard parts need, and only those, each with its reason from
   the research. For a part without a module follow "A part that has no module" in `references/stack.md`. Do the same with the settings files: hold the names of rules and options against the versions
   of step 1, and take out what guards something this product does not have (no database: the migration lint and `research/delivery/templates/migrations/`; no API: the step and the CI check of its document). Name those files in your reply, for `leftOut`.
5. **Fill `delivery.config.json`**: `plan.folders` and `uiSkills`, `areas` and `imports`, the rules for static analysis in the languages of this project, the names of the port variables. Keep a default (coverage limit, repeats) unless the project gives a reason. `references/tools.md` and the tools' README explain each setting.
6. **Fit or write the steps.** A module brings `research/delivery/steps/<module>.json` for `verify.mjs` and `<module>.ci.json` for CI: correct folders and commands. For a part without a module **write both yourself**, `<name>.json` and, when the project has CI on GitHub, `<name>.ci.json`; take the files
   of a module in `<skill>/assets/modules/` as the pattern. Without them every check is green because it checks nothing. A good set of steps
   - looks for each kind of mistake this stack can show: compiler or types, lint, format, the build of what is shipped, the slice's own tests, the tests of the changed code with coverage, tests against the real database or device where there is one, a flow from end to end in the form the product has, known holes in dependencies;
   - reads every source file: each one is in the `inputs` of a step, or in `verify.notChecked` with its reason. A run does not count while a changed file is read by nobody. A package in `shared/` gets steps of its own: as an input of the app's steps its files count as read, and its own tests run nowhere;
   - has a short form for what changed (`scoped`, with `{test}` where it has tests, or a slice pays for the whole suite), names the files that all of it depends on (`wholeWhen`), and writes a JUnit report, so that after a fix only the failed tests run again. A runner that writes none gets a small wrapper of your own, with a test: one `testcase` for each test, with its file and name, and a `failure` where it failed;
   - names `sharedCode`, the code most of the product uses. `mainFlows` stays empty until those tests exist, and then stands for all tests where a change reaches too many to name them. `areas` leads from files that no code imports (a migration, a stored document) to their tests;
   - uses each step id once in the whole project, and the same commands in CI as here;
   - leaves out a check for which the language has no tool, and says so in ADR 0002 (for a language that no scanner reads, also in `notScanned` of the settings), instead of a step that is always green.

   The commands describe what the first slice will create, so take the names from its entry in the plan, and say in your reply what it must provide.
7. **Propose the approved dependencies**: one line each with name, purpose and licence, in the groups of the root `CLAUDE.md`. The coordinator asks the owner, and the agent for rules and docs writes them there.

## Done when

- Every version in your files has a source and a date in ADR 0002, and no two files disagree.
- `node research/delivery/tools/verify.mjs --slice <the first slice> --check --list-steps` prints the steps you expect for every part, those of code that is not there yet as "not set up yet".
- No `[[FILL:` is left in your files.
- One line in the reply says what the first formatter run over the whole repository will touch: it should be a commit of its own at the start of the first slice, never mixed with product code.
