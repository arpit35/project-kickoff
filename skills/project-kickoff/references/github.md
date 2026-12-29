# GitHub: repository, CI, scanners, costs

Read in K1 when the owner wants a repository online, in K6 when the `github` module is set up, and later whenever a push, a red run, a scanner or an update raises a question.

- [What the module brings](#what-the-module-brings)
- [Fitting it to this project](#fitting-it-to-this-project)
- [Phone apps](#phone-apps)
- [Creating the repository](#creating-the-repository)
- [Rules for the default branch](#rules-for-the-default-branch)
- [Who touches git, and when to push](#who-touches-git-and-when-to-push)
- [What CI costs](#what-ci-costs)
- [A red run](#a-red-run)
- [Scanners and exceptions](#scanners-and-exceptions)
- [Updates](#updates)
- [Images and releases](#images-and-releases)
- [Tokens](#tokens)

## What the module brings

Everything lands in `.github/`. Do not add a `README.md` there: GitHub would show it on the front page instead of the root's.

| File | What it does |
|---|---|
| `ci.config.json` | **The settings that fit any project**: runner, time limits, blocking severities, the owner's plan and GitHub's prices |
| `workflows/ci.yml` | On each push and pull request: finds out what changed, runs the checks of those parts, and ends in one job, `ci-gate` |
| `workflows/security.yml` | Called by `ci.yml`, one job: secrets in the whole history, pins, permissions, the quick checks of each part, the delivery records, known holes in dependencies; risky code and the tests of the delivery tools when their files changed (`security.when`) |
| `workflows/compose-smoke.yml` | Called by `ci.yml`: starts the local stack from nothing, asks each app whether it is ready, and runs the commands under `stack.after` |
| `workflows/images.yml` | Called by `ci.yml`: builds and scans the images. Publishes and signs them only once the owner has turned that on |
| `workflows/e2e-matrix.yml` | By hand only: a milestone's scenarios on the systems and browsers of its `matrix`. Each job keeps its JUnit report under its system's name, for `matrix-report.mjs` |
| `scripts/` | What the workflows run, each with a test: `ci-changes`, `ci-gate`, `e2e-cells`, `ci-image`, `actions-pinned`, `images-pinned`, `workflow-permissions`, `scanner-exceptions`, `minutes`, `run-commands`. No dependencies; each explains itself with `--help`. `own-rules.test.mjs` holds the workflows to what the owner decided |
| `scanners/` | The settings of the secret and dependency scanners, and the list of accepted risks (empty) |
| `renovate.json`, `CODEOWNERS`, templates | Updates as pull requests; who must review the files that decide how all others are checked; forms for issues and pull requests |

**The checks come from the modules**, one file for each part of the project: `research/delivery/steps/*.ci.json`, with its folders, languages, commands, browsers, shards and images. The workflows hold none of these.

- One Node version for the scripts: `versions.node` in `ci.config.json`, or a `.nvmrc` in the root once there is one.
- A check runs only when its project exists and its files changed. So the first push is green although there is no code, and a push of records alone runs the security checks and nothing else.
- "Changed" means since the last push whose CI was green. What a red push broke stays due until it is green, also when the next push touches something else.
- `ci-gate` fails when a job that had to run was skipped, **and when a changed file is read by no check**. Otherwise a new folder, or a renamed one, would be green for ever.

## Fitting it to this project

**First the pieces**, in the same list as Docker's ([docker.md](docker.md#fitting-it-to-this-project)): `dependency-scan` (Trivy, the accepted risks), `update-bot` (Renovate), `pull-requests` (`CODEOWNERS` and the form for a request), `python` and `go` (their set-up in the checks). The jobs for the stack and the images follow from the module `docker` and its
pieces. Secrets, pins, permissions, risky code and records are always there.

Then the settings, and a workflow only for what no setting can say. `.github/scripts/ci-config.mjs` explains every one, and `node .github/scripts/ci-changes.mjs` shows on your machine what would run and which files no check reads.

| The project | What to change |
|---|---|
| **Has a part, or a stack, that no module brings** | Write `research/delivery/steps/<name>.ci.json` beside its `<name>.json` for `verify.mjs`, after the example below. A chosen module that does not fit is changed in its own file |
| Has no frontend, no backend or no Docker | Nothing: without the module and its pieces there is no file and no job. A check whose project does not exist yet is skipped; that costs nothing. Who takes a job away later deletes its workflow and its job in `ci.yml` with its line under `needs` of `ci-gate`. The scanners run in containers on GitHub's machines, not on yours |
| **Has one workspace in the root**, for several parts | `"lockfile"` and `"manifest"` of each check name the root's files, `"folder"` stays the part. An example is in the delivery tools' README, "Other stacks" |
| Has decisions about CI that must not be passed over | `ownRules` in `ci.config.json`: what may start a run (no clock), on which systems a push may cost minutes, which secrets a workflow may read. `own-rules.test.mjs` holds the workflows to them; put your own beside them |
| **Is an app for phones** | [Phone apps](#phone-apps) |
| Other folder names | `folder`, `exists`, `changes`, `lockfile` in the module's file, and the folders under `stack` and `images` in `docker.ci.json` |
| Is one package in the root | `"folder": "."`, and `changes` that name its source folders and manifests |
| Uses another package manager | `packageManager` and the commands. `npm`, `yarn` and `pnpm` have their cache built in |
| Has files that need no check | Name them under `verify.notChecked` in `delivery.config.json`, as `{ "files": [patterns], "why": "the reason" }`. CI and `verify.mjs` read the same list |
| Has scenarios without a browser (a command line tool, a service) | `scenarios` in the part's file, without `{browser}`, and with the JUnit file its commands write as `report`. `e2e-matrix.yml` then has one job for each system of the milestone's matrix |
| Has a check that compares with an earlier commit (an API's document, the size of a bundle) | `"compares": true` in that check, and `$BASE_COMMIT` in its command. Every other check has only the newest commit |
| Compares pictures | Only in one pinned image, started by the check itself, as `Frontend: pictures` does: fonts differ between a runner, a Windows and a Mac. On all systems the rest of the tests runs |
| Has no runners from GitHub | `runner`, and the repository variable `CI_RUNNER` for the jobs that start before the settings are read. The runner needs Docker, Node and `jq` |
| Tests on more browsers or needs more shards | `browsers` and `shards` of the check. Each one is a job, and each job is rounded up to a whole minute |
| Has other languages to scan | `scan` in the steps file of that part: `semgrepRules` from Semgrep's registry, and `files`, the language they are for. CI and `verify.mjs` both read it |
| **Is not on GitHub** | Leave the module out. The checks themselves are the steps of `verify.mjs`, which runs on any machine. For another host write one file in its own format with four parts: what changed, the checks, the secret and dependency scan, and one final job. The scripts for pins and exceptions work anywhere |
| Has no online repository at all | Leave the module out: the process texts then say nothing of pushes and CI. A backup somewhere else is then the owner's to arrange. Say so |

```json
{
  "module": "cli",
  "checks": [
    {
      "name": "Command line tool", "folder": ".", "exists": "Cargo.toml",
      "changes": ["src/**", "tests/**", "Cargo.*"], "lockfile": "Cargo.lock",
      "toolchain": "none", "install": ["rustup toolchain install stable --profile minimal --component clippy,rustfmt"],
      "run": ["cargo fmt --check", "cargo clippy --all-targets -- -D warnings", "cargo test"]
    }
  ]
}
```

The commands in `<name>.ci.json` and in `<name>.json` are the same ones. When they differ, "green here, red there" costs a day. The coverage limit stands once, as `verify.coverage`.

## Phone apps

No module brings them, so they get a steps file of their own, with `toolchain: "none"` or, for React Native, `"node"`. As of 2026-12, from GitHub's pages:

- **Android builds and tests on Linux**, the cheapest runner. The Android SDK, Gradle and several JDKs are installed there; `JAVA_HOME_21_X64` and its neighbours say where. The emulator works on the standard Linux runner once its user may
  open `/dev/kvm` (three lines, in GitHub's changelog of 2024-04-02), but not on the Macs with Apple's processor.
- **An iPhone app needs a Mac runner**, at about ten times the price of Linux: the amount in the free plan is 2,000 minutes on Linux or 193 on a Mac. `macos-26` and `xcode-27` are standard ones; a name that ends in `-large` or `-xlarge`
  costs more again. At most five Mac jobs run at once.
- So everything that needs no Mac is checked on Linux: the shared code, lint, unit tests. The Mac job has narrow `changes` and one simulator, and the older systems and other sizes wait for the milestone (`e2e-matrix.yml`).
- A test in the simulator needs no signature. Signing and sending to a store need the owner's accounts and keys: a job of its own, late in the plan, in an environment that asks for approval.
- **Without a Mac here** `verify.mjs` cannot run the iPhone steps. The owner decides to take them out of it (`off`, in the delivery tools' README), and then CI is the only proof: such a slice is pushed before it counts as checked.

```json
{
  "module": "phone",
  "checks": [
    {
      "name": "Android", "folder": "android", "exists": "android/gradlew", "changes": ["android/**"],
      "toolchain": "none", "lockfile": "android/gradle/libs.versions.toml", "cache": "~/.gradle/caches",
      "install": ["echo \"JAVA_HOME=$JAVA_HOME_21_X64\" >> \"$GITHUB_ENV\""],
      "run": ["./gradlew lint testDebugUnitTest assembleDebug"]
    },
    {
      "name": "iPhone", "folder": "ios", "exists": "ios/App.xcodeproj/project.pbxproj", "changes": ["ios/**"],
      "toolchain": "none", "runner": "macos-26", "timeoutMinutes": 25,
      "run": ["xcodebuild test -project App.xcodeproj -scheme App -destination 'platform=iOS Simulator,name=<one that the image has>'"]
    }
  ]
}
```

## Creating the repository

The owner's yes comes first. A repository is public to somebody from its first minute, even when that is only the owner's organisation. Propose **private**; it can be opened later, and what was public once
stays copied somewhere.

1. The owner signs in themselves, in their own terminal: `gh auth login`, or an SSH key they add to their account. You check with `gh auth status` that it is the account they mean.
2. Look at the address in the commits: `git config user.email`. Many people do not want their private one in a public history. GitHub offers each account a `noreply` address.
3. Scan before the first push, because afterwards it is too late: run the gitleaks command of `security.yml` on your machine, and read `git ls-files` once.
4. Create it without pushing: `gh repo create <owner>/<name> --private --source . --remote origin`
5. Allow workflows to read only, unless a job asks for more: `gh api --method PUT repos/<owner>/<name>/actions/permissions/workflow -f default_workflow_permissions=read -F can_approve_pull_request_reviews=false`
6. The first push is a second yes: `git push -u origin <default branch>`. Ask in the same message whether later pushes at each milestone may go without asking.
7. Open the run and read it. Until somebody has looked at a green run, CI is a file and not a check.

## Rules for the default branch

Which ones fit depends on who writes to it. Rules for private repositories need a paid plan at GitHub; look up what the owner's plan has before you promise them.

- **One person and their agents push to it directly** (the default way of working here): forbid deleting it and rewriting it, and nothing else. A required check would refuse every direct push, because a check can only run after the push.

  ```bash
  gh api --method POST repos/<owner>/<name>/rulesets --input - <<'JSON'
  { "name": "default branch", "target": "branch", "enforcement": "active",
    "conditions": { "ref_name": { "include": ["~DEFAULT_BRANCH"], "exclude": [] } },
    "rules": [{ "type": "deletion" }, { "type": "non_fast_forward" }] }
  JSON
  ```
- **A team, or a public repository**: the same, and changes only through pull requests, each with an approval and a green `ci-gate`:

  ```bash
  gh api --method POST repos/<owner>/<name>/rulesets --input - <<'JSON'
  { "name": "default branch", "target": "branch", "enforcement": "active", "bypass_actors": [],
    "conditions": { "ref_name": { "include": ["~DEFAULT_BRANCH"], "exclude": [] } },
    "rules": [{ "type": "deletion" }, { "type": "non_fast_forward" },
      { "type": "pull_request", "parameters": { "required_approving_review_count": 1, "require_code_owner_review": true,
          "dismiss_stale_reviews_on_push": true, "require_last_push_approval": false,
          "required_review_thread_resolution": true, "allowed_merge_methods": ["merge"] } },
      { "type": "required_status_checks", "parameters": { "strict_required_status_checks_policy": false,
          "required_status_checks": [{ "context": "ci-gate" }] } }] }
  JSON
  ```

What these settings do, and what to watch in a team (GitHub's pages, read on 2026-12-25):

- **`ci-gate` is the only required check.** Never require the single checks by name: one that did not have to run would block the merge for ever.
- **Merge commits only**, and no rule for a linear history. The records name commits, squash and rebase give them new ids, and then `check-records.mjs` finds commits that git does not know.
- **A push after the approval cancels it**, because nobody has seen what came. That is also so when the push only brings the default branch in, by hand or with "Update branch". So bring it in before you ask for the approval, and afterwards only
  to solve a conflict. For the same reason a branch need not be up to date (`strict…` is false): the push after the merge checks the result. While there is a conflict, CI does not run at all.
- **A request that builds on another one** has that one's branch as its base (`gh pr create --base slice/s-003`), and CI runs for it too. After the lower one is merged and its branch deleted, GitHub moves it to the default branch, without a new run;
  its approval may be gone then, because what it is compared with has changed. Do not use GitHub's own stacks for this: they rebase the upper branches after each merge, and the commits get new ids.
- **`CODEOWNERS` fails in silence.** An owner is a person or `@organisation/team` with write access; the name of an organisation alone is none, and a wrong line is skipped. See what GitHub reads:
  `gh api repos/<owner>/<name>/codeowners/errors`. The file on the base branch counts, and one approval by any of a file's owners is enough.
  Name two at least, or a team: a single owner could never merge a request of their own that touches these files.
- **Nobody approves their own request.** Where only one person has an account, the number of approvals is 0, or nothing can be merged. An agent never approves: it would do so with that person's account.
- **A merge queue** needs one more line in `ci.yml`, `merge_group:` under `on:`. Without it the queue waits for a check that never comes.

How the team works with it, from taking a slice to its merge, is in the project's `research/delivery/pull-requests.md`.

## Who touches git, and when to push

- **Only the coordinator** commits, merges and pushes. Every other agent writes files and says in its report which ones. Two agents that both commit take each other's half-written files along, and nobody can say later which
  commit belongs to which slice.
- **Commit each validated slice**, and stage its files by name. How often to push depends on what a push costs:
  - *CI minutes are limited* (a private repository on GitHub's runners): **once for each milestone**, after its pass, and at a gate. The work is safe in the local history.
  - *CI is free* (a public repository, runners of your own) or there is none: after each validated slice. Then the work is also safe somewhere else.
  - *A team with pull requests*: each slice, on its own branch. That is at least two runs for each slice, one for the request and one for the merge; a push to a branch without a request runs nothing.
- Never force, never rewrite what is pushed, never skip a hook. When a push is rejected, somebody else's work is there: stop and ask.
- Do not wait for CI. `verify.mjs` ran the same commands before the commit. Start the next slice and look at the run later.
- **No nightly run by default.** It costs the same on the days when nothing changed, and its red mornings teach everybody to look away. Add one only for something that changes without a commit (an outside service, a new release
  of a dependency), and let it end at once when nothing did.

## What CI costs

Public repositories and your own machines cost nothing. For a private one GitHub includes an amount of money each month, shared by all private repositories of the account, and then either stops the runs or charges the card.
Look both up when you set the project up, and correct `prices` in `ci.config.json`, with the month under `asOf`. `.github/scripts/minutes.mjs` calculates with them, names the two pages, and says when the numbers are old.

What matters more than the exact price:

- Linux is the cheapest system, and a Mac costs about ten times as much. `prices` in `ci.config.json` has the numbers.
- A runner whose name is not in `prices` is listed without a price, and then `minutes.mjs` never says that something fits. Add it to `prices.otherRunners`, with 0 for a machine of your own.
- Each job is rounded up to a whole minute and repeats its set-up. Five checks of twenty seconds are cheaper as one job. The jobs that only decide something run on the smallest machine, `ubuntu-slim`, at a third of the price.
- A new push stops the run before it. Nothing goes unchecked: the next one is compared with the last green push. Once images are published, a run on the default branch finishes first.
- A job that hangs costs up to its time limit. So every job has one (`timeoutMinutes`).
- A re-run is paid again: `gh run rerun <id> --failed` repeats only what failed.

```bash
node .github/scripts/minutes.mjs                            # used this month, and what is left
node .github/scripts/minutes.mjs --like ci.yml              # would another push like the last ones fit?
node .github/scripts/minutes.mjs --add linux=90,macos=40    # would this matrix fit?
```

It counts only this repository unless you name the others with `--repo`. Ask before every run on several systems. If it does not fit, make it smaller: one browser on the expensive system, only the scenarios and not the whole suite, only at a
release. What was left out waits and is named; by the release every cell has run. A public repository has GitHub's standard runners free, the Mac too, so there every milestone runs on all systems. A run that stops halfway because the month is used up costs the same and proves nothing. Turning on payment or raising a limit is the owner's decision; without it, plan within the free amount.

## A red run

1. Read it: `gh run view <id> --log-failed`. The check's report is kept with the run for seven days.
2. **It fails here too**: a defect that `verify.mjs` should have caught. Find out why it did not, and close that hole as well.
3. **"No check reads …"**: a file came in that nothing looks at. Write the check, in the same file as its neighbours, and its twin for `verify.mjs`. Excuse it only when it really needs none.
4. **It fails only there**: a file that is not committed, another system's paths or fonts, a slower machine, a missing service. Fix the cause. Do not raise a time limit before you know what took the time.
5. **It fails now and then**: a defect of the test. A re-run that passes does not make it go away.
6. Write it into `followups.md`, fix it within the next milestone, and let it go up with that push. A red run is urgent only when it stands between the owner and a release, or when it found a secret.

## Scanners and exceptions

| Scanner | Finds | Blocks |
|---|---|---|
| gitleaks | Secrets, in every commit | Always |
| Semgrep | Risky patterns in our own code | The severities in `security.blocks`. `verify.mjs` asks for the same, except HIGH and CRITICAL, two newer names that Semgrep's own option does not know: such a finding shows first in CI |
| Trivy | Known holes in dependencies and images, risky settings in container and infrastructure files | Serious ones that have a fix |
| actionlint | Mistakes in the workflows: an output that nobody writes, a wrong expression, a fault in a shell line | Always |
| Renovate's own check | A mistake in `renovate.json`, which would stop all updates in silence | Always |
| The scripts here, and `compose-lint.mjs` of the docker module | Unpinned actions and images, permissions nobody uses, Compose files against the rules | Always |

Each of these is also a step of `verify.mjs`, at the latest in the milestone's pass, so that no push turns red for something nobody looked at before. `ci-image.mjs` runs actionlint and Renovate's check in the image that `security.yml` names. A test holds the two
to each other: a scanner that you add to the workflow needs its step.

A slice answers for what it brought in. A hole that was published overnight in an old dependency is a note for the coordinator, who has it fixed before the milestone's pass, where everything blocks.

**An exception needs the owner's yes**, for one finding in one place, with a reason, and for a risk also with an end date (at most `security.exceptionDays` away, 90 by default). No agent adds one alone. First try to make it unnecessary: take the fixed version,
leave the package out, write the test's made-up key so that it does not look like one. Then show the owner the exact lines you want to add. The two files in `scanners/` say how an entry looks.

**A real secret was committed**: tell the owner at once. They revoke it where it was made. Only then clean up. Removing it from the file helps nothing, because the history keeps it, and rewriting a pushed history needs its own yes.

## Updates

Everything is pinned: actions to a commit, images to a digest, packages in lockfiles. A tag can be moved by whoever owns it, or by whoever stole their account. Pins grow old, so a bot has to move them. `renovate.json` groups updates by kind once a week,
gives a major its own pull request, and waits a few days after each release, because a release with malicious code is usually found within days.

**The pins that came with the set-up are as old as this skill's release.** So look each one up on the first day ([stack.md](stack.md#versions-come-from-live-sources)), the actions in `workflows/` and the images in their `env`, and the same images in the steps of `verify.mjs`. A bot does this only after somebody has switched it on.

Installing the Renovate app gives a third party access to the repository, so it needs the owner's yes. Until then the file does nothing. Without it, look for updates by hand at each milestone. Afterwards check that the first pull request really arrives, and
that GitHub's own security alerts are on: a guard that was never switched on looks the same as one that finds nothing. For the same reason try the scanners once, on a branch that is thrown away: an old package with a known hole, and a
made-up key. Both have to turn `ci-gate` red.

An update gets the checks of a slice before it is merged. Nothing merges by itself.

## Images and releases

- **Publishing is off.** The images are built, tried and scanned on the runner and thrown away. The owner turns it on with the repository variable `PUBLISH_IMAGES` set to `true`. Tell them first: signing without a key of their own writes the
  repository's name and the image's digest into a public log, also for a private repository.
- An image gets its tag only after it was pulled back, checked, scanned and signed. A deployment names the digest, never the tag: `infra/docker/release.mjs` finds it, and refuses an image without our signature ([going-live.md](going-live.md)).
- **A release** is a tag on a commit whose gate the owner signed: `git tag -a v1.0.0 -m "<one line>"`, then `gh release create v1.0.0 --notes-file <file>`. The notes are the release's part of `docs/whats-new.md`. Both are visible to others, so they are part of
  the question at the gate. Never move a tag that is out; make a new one.

## Tokens

- The token stays where `gh` or the SSH agent keeps it. Never print it (`gh auth token`, `git config --list` with a token in an address), never write it into a file, a remote's address, a prompt or a report.
- When a tool needs one, give it through the environment for that one command. Use a token that can do only this, for only this repository, with an end date.
- Workflows use the token GitHub makes for each run, with rights given job by job. `workflow-permissions.mjs` fails when a job holds a right that no step uses.
- Secrets of the product live in the deployment's secret store. In GitHub belongs only what a workflow itself needs, in an environment that asks for approval before it is used in production.
