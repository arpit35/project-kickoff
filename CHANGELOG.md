# Changelog

What is new in the skill, and what a project that is already set up has to do by hand. How such a project takes over a newer version is in its `research/delivery/tools/README.md`, under "Taking over a newer version of the skill".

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
