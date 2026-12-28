<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/hero-dark.png">
    <img src="assets/hero-light.png" width="880" alt="project-kickoff: find out if your idea is worth building, then get a repository that agents can build in. Idea, research, gaps, your yes, plan, foundation, your yes, build. At the first yes you can also stop, because a ready tool already does it.">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/arpit35/project-kickoff/actions/workflows/test.yml"><img src="https://github.com/arpit35/project-kickoff/actions/workflows/test.yml/badge.svg?branch=main" alt="Tests"></a>
  <a href="https://github.com/arpit35/project-kickoff/releases/latest"><img src="https://img.shields.io/github/v/release/arpit35/project-kickoff" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/arpit35/project-kickoff" alt="MIT licence"></a>
</p>

A Claude Code skill for the day you start a project. Describe an idea and it interviews you, then sends agents to research the market, with a source for every claim. A separate critic tries to refute each finding. You get a recommendation, and sometimes it is "use this ready tool instead". If you go on, it writes the plan and sets up the repository.

```bash
claude plugin marketplace add https://github.com/arpit35/project-kickoff
claude plugin install project-kickoff@arpit35
```

Then open Claude Code in an empty folder and ask for the short answer first:

```text
/project-kickoff:project-kickoff verdict: an app that plans the rehearsals of my amateur choir
```

This one was a trial: 4 agents, about an hour, 325,000 output tokens, and the answer was "do not build it, try a shared sheet for four rehearsals". Without `verdict` it is the whole kickoff. That stops at the same point, shows you what it found, and goes on only after your yes.

<p align="center">
  <a href="https://arpit35.github.io/project-kickoff/outgo/"><img src="assets/walkthrough.gif" width="880" alt="The review page of a planned migraine diary: the overview, a finding with what the critic said about it, the decisions with their recommendations, the product area by area, and the roadmap with nine milestones"></a>
</p>
<p align="center"><sub>The review page on which you approve the plan, here for an invented migraine diary: 14 competitors, 21 gaps, 61 features, 9 milestones.<br><a href="https://arpit35.github.io/project-kickoff/outgo/">Open the page of a smaller run in your browser</a></sub></p>

## What a run found

Another trial asked for "a command line tool that shows what I spend, from my banks' CSV files". The first line of its report:

> **Try hledger on one real month before you build anything**

A free tool already did what was asked, by its manual. The critic searched again in four more languages, found no second one, and let the finding stand. The rest of the report says when building is still right, and what the plan was missing:

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/gap-dark.png">
    <img src="assets/gap-light.png" width="880" alt="A finding: a ready tool, hledger, already does it by its manual. Recommendation: before anything is built, put one real month of both banks through hledger, and build only if something about it bothers you. Below it: who feels it, who serves it today, what happens if it is ignored, and what the critic says.">
  </picture>
</p>

[Read the whole run](examples/outgo): the brief, the sources, the findings and the plan.

## How it works

| | Step | What happens |
|---|---|---|
| 1 | **Interview** | A few questions, each with a default. "You decide" is an answer. |
| 2 | **Research** | Agents look at competitors, users, technology, rules and prices. How many depends on the project: two for a small tool, twelve topics for the medical diary. |
| 3 | **Gaps** | One agent finds what the market and your own plan are missing. Another one, which wrote none of it, tries to refute every point. |
| ◆ | **Your yes** | Go on, change the idea, try the ready tool first, or end here. |
| 4 | **Plan** | Features with acceptance criteria, decisions with options and a recommendation, then slices one agent can build in one session, grouped into milestones. |
| 5 | **Foundation** | Rules, stack, CI, containers and design directions, fitted to the project. |
| ◆ | **Your yes** | You approve the plan, on the page above or as a short outline in the chat. |

More ideas to try it with:

```text
/project-kickoff:project-kickoff verdict: a browser extension that hides prices ending in .99
/project-kickoff:project-kickoff an order page for my bakery, pickup only, keep it small
/project-kickoff:project-kickoff set up this repository so that agents can build it slice by slice
```

At most three agents work at once. Say `agents=6` for more, "keep it small" or "go deep" for less or more research.

## What you get

A repository that needs no further help from this skill. Say "start building" in a new session, and it goes on slice by slice:

```text
CLAUDE.md                  rules every session loads, one more for each part
.claude/agents/            implementer, validator, milestone tester, researcher, critic, planner
research/
  research_notes/          every source, with its date
  reports/                 the market, the gaps, the recommendations
  plan/                    features, decisions, slices and milestones, as data and as text
  PROGRESS.md              the ledger: a crash or a usage limit loses nothing
  delivery/tools/          checks, records, worktrees, a lock so that test runs do not collide
  artifact/                the review page, with a picture or a plan of every screen
.github/  infra/  docs/    CI, containers, dashboards, decision records; only what you chose
site/                      a landing page as its own project, if you want one
```

**What most projects have to build themselves is already in it**, as files you own and can change. Each part comes only when you choose it:

| Part | What comes with it |
|---|---|
| App | Settings for types, lint and tests. Browser checks of every screen for layout, accessibility, keyboard and changed pictures |
| Server | Settings for its checks, one that finds an API change that would break a client, and one for risky database migrations |
| Docker | One command to a running stack: database, cache, file storage, mail and sign-in. Encrypted backups with a restore that is tried. A release script that goes back by itself |
| GitHub | Checks for each change, signed images, scans for secrets and known holes, and the tests on every system |
| Operations | Logs, traces and metrics in Grafana, alarms that each have a runbook, a security register, and a guide for going live |

Three habits are built in. Whoever builds a slice never checks it: a second agent does, and repairs what it finds. A slice runs its own tests and the older ones that its change can have affected, never a whole suite, and the milestone runs everything in every environment. Several slices can run side by side in git worktrees. A team works with pull requests instead: a pushed branch says who has which slice.

**Each milestone is tested where its users are**: on Windows, Linux and macOS, in Chromium, Firefox and WebKit (Safari's engine), at seven sizes from a small phone to a wide desktop. That is the default, one setting changes it, and the plan's check refuses a milestone that leaves something out without a reason. A slice tests in one browser at one size, which keeps building quick. macOS needs a Mac or a rented runner; what cannot run on your machine waits and is named, and by the release it has to have run.

There are two forms. **Lean** is for libraries and small tools (about 135 files). **Whole** adds the review page and the tools' own tests (about 235 files, up to 500 with every module). It tells you the count before it writes anything, and it never overwrites a file of yours.

## When to use it, and when not

Use it to start a product, an app, a library or a site, or to put an existing repository on this way of working.

Use something else for a single feature in a project that already runs: [Superpowers](https://github.com/obra/superpowers) and [OpenSpec](https://github.com/Fission-AI/OpenSpec) are made for that. If you know what to build and want a specification first, look at [Spec Kit](https://github.com/github/spec-kit), which also has a step that assesses the idea.

## Evidence and limits

It was tried on five invented projects, and separate AI agents that had not worked on them checked the results against the sources. People have not reviewed them yet.

| Project | What came out |
|---|---|
| Command line tool for bank files | Recommended a ready tool first. Then built two slices: 209 tests pass, and the checker's 15,000 random bookings came out right. It also found two odd file formats that give a wrong sum without a warning. |
| Order page for a bakery | Recommended an afternoon with a finished service before building. The checker found a cheaper service the summary had not named. |
| An existing Python library of 62 lines | Found a case in which the library loses lines without a word. The set-up was far too large for it, which is why the lean form exists. |
| Migraine diary for two countries | Took "finds your triggers" out of the first release, because the evidence and the medical-device rules were against it. Planned as 65 slices in 9 milestones; nothing built. The checker opened the sources of 27 claims: 25 held, one fee came from a rule that had ended, and one new law was missing. The plan was weak for six people building at once. |
| Rehearsal planner for a choir | Said "do not build it" and wrote the steps for a shared sheet. The checker opened 41 sources, and all held. But the owner was not told that this sheet can hardly be edited on a phone. |

In all five, the critic let 22 findings stand and narrowed 35; it threw none out. What the checkers found wrong with the skill itself is corrected in this version. The corrections have been tested by its programs, not yet by another whole run. Since then a first real product was set up with it, and version 1.4.0 corrects what a file-by-file comparison with that project showed.

The files that come with an app, a server and Docker were tried on their own, with a small sample product on GitHub's machines: its browser tests in every combination of system, browser and size from the list above, and with real Docker the start of the stack, backups that were brought back, releases that were broken off or went wrong, and every alarm. Publishing signed images was not tried, because that would have made them public.

The process comes from a real product that agents are building this way. No project started with this skill has reached a public release yet.

## Cost, permissions and privacy

- **It is not a quick prompt.** The short answer took about an hour, 4 agents and 325,000 output tokens on Claude Opus 5.6. The two small kickoffs we measured to their end took 2 to 3 hours, 8 or 9 agents and 530,000 to 900,000 output tokens. The medical one took four and a half hours, 23 agents and 2 million. These are single runs, so take them as a rough size.
- **It asks first** before anything that costs money, needs an account, installs a third-party skill, pushes, or publishes. Commits on your machine need one yes at the start.
- **Search words made from your idea go to search engines.** Say so in the interview if the idea is confidential; the searches then use general words.
- It needs [Node.js](https://nodejs.org) 22 or newer and git, whatever your product is written in.
- It follows the open [Agent Skills](https://agentskills.io) format, but it is made for Claude Code and tried only there: the agents and rules it sets up are Claude Code's.

## Other ways to install

<details>
<summary>Inside a session, as a plain skill, update, remove</summary>

Inside Claude Code: `/plugin marketplace add https://github.com/arpit35/project-kickoff`, then `/plugin install project-kickoff@arpit35`.

As a plain skill, which you then call with `/project-kickoff`:

```bash
git clone --depth 1 https://github.com/arpit35/project-kickoff.git
mkdir -p ~/.claude/skills
cp -R project-kickoff/skills/project-kickoff ~/.claude/skills/
```

Update: `claude plugin marketplace update arpit35`, then `claude plugin update project-kickoff@arpit35`.
A project that is set up already goes on working without it. To take the newer version over there, follow [upgrading.md](skills/project-kickoff/references/upgrading.md); what is new, and what has to be done by hand, is in the [changelog](skills/project-kickoff/CHANGELOG.md).
Remove: `claude plugin uninstall project-kickoff@arpit35`.

</details>

## Help and contributing

Questions and problems: [open an issue](https://github.com/arpit35/project-kickoff/issues/new/choose). Did you finish a run, or give up on one? [Tell us how it ended](https://github.com/arpit35/project-kickoff/issues/new?template=how-it-ended.yml). The skill sends nothing home, so this is the only way we learn where it fails.

For a change, run the checks first:

```bash
node skills/project-kickoff/scripts/check-skill.mjs
node --test "skills/project-kickoff/scripts/*.test.mjs"
```

## Licence

[MIT](LICENSE). The bundled design guidance and typefaces are the work of others, under their own licences: [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
