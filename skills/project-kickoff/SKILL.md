---
name: project-kickoff
license: MIT
metadata:
  version: "1.4.3"
description: Finds out whether an idea is worth building, then sets up the project before the first line of product code. Several spawned agents do market research, a critic attacks the gaps and recommendations, and the answer may be a ready tool instead. If the owner goes on, it writes the plan (features, decisions, slices, milestones) and leaves a repository ready to be built by agents - CLAUDE.md files, .claude agents, a research folder with ledger, briefs and test tools, GitHub CI, Docker, observability, a review page, and an optional landing page. Use it whenever someone starts a new product, app, SaaS, tool or library, asks "is this idea worth building?" or "does this exist already?", says "set up my project", "plan this idea", "do market research and make a roadmap", "divide this into slices and milestones", "scaffold the repo with agents", wants an existing repository to work this way, or wants a project of this skill on its newer version. Not for a single feature, one page, or a quick question about a market.
---

# Project kickoff

Takes an idea and leaves a repository in which agents can build the product slice by slice, with the research, the plan,
the rules, the records and the tools in place. It is used once, at the start. After the hand-over the project stands on
its own and does not need this skill again, except when it takes over a newer version of it: then
[references/upgrading.md](references/upgrading.md) is all you read.

`<skill>` below is the folder this file is in.

## How you work here

You are the **coordinator**. You talk to the owner (the user), start agents, read their short summaries, keep the ledger and
decide what comes next. You do not do the research, write the plan or fill the documents yourself. The reason is
your context: a kickoff reads hundreds of pages, and a session that has read them all has no room left to think.

- **Agents: at most 3 at once by default.** Keep a rolling queue: when one finishes, start the next. The user can change the number
  (`agents=6` when starting, or in plain words at any time); record it in `kickoff.json` as `maxAgents` and use that.
- Agents write to files and answer with a short summary. Read the summaries and the index files; open a full note only to settle a
  question.
- Two agents never write the same file. Agents never run git commands that change state and never start agents of their own.
- Agents inherit this session's model and effort. Set neither unless the user asks for it.
- Every step has a row in the ledger, `research/PROGRESS.md`, so that a crash or a usage limit loses nothing. During the kickoff only you edit the ledger; an agent reports its
  state in the first line of its output file (`Status: …`) and in its reply, because several agents editing one table overwrite each other.
- **The project decides, not this file.** How much to research, how many features, slices, milestones and releases, which stack and services: judge that from the project
  when you get there, and say why. Numbers in the guides are examples or settings with a default. Milestones are tested on Windows, Linux and macOS, in Chromium, Firefox and WebKit, from small phones to wide desktops, unless the product cannot run there. What is fixed are the safety rules, the separate checkers, and the file formats the scripts read.
- **No recommendation before its research.** A gap or a suggestion without a source is a guess, and the owner will build on it.

Before the first question read [references/working-with-the-owner.md](references/working-with-the-owner.md) and
[references/intake.md](references/intake.md), no more. Read [references/orchestration.md](references/orchestration.md)
before you start the first agent.

## Starting

The arguments may hold the idea, a path to a brief or an existing repository, `agents=N`, `modules=a,b`, a wish such as "keep it small" or "go deep", the word `verdict`, or a phase to start from (`from=K5`).

1. **Look first.** Is there a `research/PROGRESS.md`? Then this is a resume: follow its resume protocol from the first row that is not `done`,
   and do not repeat finished work. Is every row `done`, and does the gate's cell begin with `Ended:`? Then the owner ended this idea; `research/README.md` says how it is opened again. Is there code already? Then it is an existing project: nothing of it is overwritten, and the research
   includes an inventory of what is there.
2. **Size the work to the project, now, with your own judgement.** There is no fixed number of research tracks, agents, features or slices: a booking page for one shop
   and a medical product need very different amounts. How to judge it and how to propose it
   to the user is in [intake.md](references/intake.md#sizing-the-research). Adjust it again after each wave: the first notes tell you more than the idea did.
3. **Offer the short answer first**, unless the user said how far to go: only whether it is worth building, and nothing set up yet. It is this same kickoff up to the gate after K3 with the
   [fewest rows](references/intake.md#only-the-verdict), so nothing is done twice when they go on. `verdict`, "is this worth building?" or "does this exist already?" asks for just that. Say before the first agent starts that
   agents use up the allowance, and about how much: in trials the short answer took 4 agents and an hour, a small kickoff to its end 8 or 9 agents and two to three hours, one for a regulated product 23 agents.
4. A session loads its `CLAUDE.md`, agents and memory from the folder it was started in. When this one was started somewhere else, say that it is better to open the
   project's folder first; go on anyway if the user prefers.
5. Tell the user what will happen and where you will stop for them, in their words and not in the names below. For somebody who does not build software, for example: "I ask you a few questions. Then I look at what
   exists already and what people miss. You choose the direction, or we stop there. Then you get a plan to look at, and when you agree, everything is set up so that building can start."

## The phases

| | Phase | Who | Leaves behind | Read |
|---|---|---|---|---|
| K0 | Intake | you | the vision brief | [intake.md](references/intake.md) |
| K1 | Scaffold | you, by script | the research folder, the ledger | below |
| K2 | Research | `market-researcher` agents | notes and dossiers with sources | [research.md](references/research.md) |
| K3 | Gaps and recommendations | a synthesis agent, then a critic | the report, the matrix, the gaps | [research.md](references/research.md) |
| K4 | Decisions | you with the owner | the whole project tree, decisions with answers | [planning.md](references/planning.md) |
| K5 | Plan | `plan-writer` agents, then `plan-validator` | features, slices, milestones | [planning.md](references/planning.md); [going-live.md](references/going-live.md) with a server |
| K6 | Foundation | foundation agents | rules, stack, GitHub, Docker, design | the table under K6 |
| K7 | Review page | one agent | the page on which the owner reviews the plan, or in the lean form an outline in the chat | [review-artifact.md](references/review-artifact.md) |
| K8 | Hand-over | you | a green readiness check, the first brief | [delivery.md](references/delivery.md) |

Work stops for the owner's yes at three gates: after K3, when the direction is chosen (with K4's questions); after K7, when the plan is
approved; and before anything that costs money, needs an account, publishes something or changes the outside world. Write the owner's answer at a gate into the ledger
before you do anything else with it: a session that ends in that moment would otherwise lose the one thing no file holds.

**Commits.** When the owner agreed to them, commit after each phase, when no agent is writing (`docs(research): …`, or the way this repository writes its messages): it is the only way back when an agent
overwrites a file. For an owner who does not know git the question is "May I save every step on this computer, so that we can go back?"; a yes to that is a yes to commits, never to pushing. In a repository that has
history, and wherever a change needs somebody's approval or several people will build, work on a branch of its own from the first file on, in a new repository after one first commit with the
`README.md` on the default branch. It becomes the first pull request, and nobody takes a slice before that is merged.

### K0 Intake

Ask only what you cannot find out or sensibly decide, with a default for each; "you decide" is an answer. The questions, the vision brief and the sizing are in
[intake.md](references/intake.md). Show the owner the brief in short, together with the research you propose, so that a misunderstanding costs one message and not a
research run. The file itself is written in K1.

### K1 Scaffold

Before the research, so that every agent has a place to write and the ledger exists. An idea may end after its research, so the project gets only what the research needs for now; the rest comes in K4.

1. Look at this computer first. `node --version` must say 22 or newer; otherwise the current long-term-support version from nodejs.org is needed. Then `node <skill>/scripts/doctor.mjs --only machine` says
   whether git is there and has a name to commit with. Install something only with the owner's yes, and set a name for this repository only, never for the whole computer. Without git the research can go on; the commits wait.
2. Write the answers into `<project>/research/kickoff.json`. Three are enough now: `projectName`, `projectSlug` and `tagline`. Add `maxAgents` when the owner named a number, and `defaultBranch` when it is not `main`.
3. `node <skill>/scripts/scaffold.mjs --target <project> --stage research --dry-run`, look at the list, then run it without `--dry-run`. It never overwrites a file. Only `.gitignore` gets its missing lines at its
   end, before anything is committed, so that keys never get into git; a line that would hide files the repository tracks is left out and named.
4. Put the vision brief in `research/00-vision-brief.md`. If the folder is not a git repository, offer `git init`; make the first commit when the owner agrees to commits.
   Creating a repository on GitHub is a separate yes.
5. Fill the tracks table and its sections in `research/research_notes/README.md`, and the ledger by command, in the project:

   ```text
   node research/plan/ledger.mjs done K0
   node research/plan/ledger.mjs done K1
   node research/plan/ledger.mjs row R1 --step "<what>" --depends K1 --output research/research_notes/<file>.md      one for each research row
   node research/plan/ledger.mjs next "K2: start R1 and R2"
   ```
6. `node <skill>/scripts/doctor.mjs --target <project>` must have nothing to fix.

An owner who wants no research, or the whole set-up at once, gets it in one run: the answers of K4 first, then the scaffold without `--stage`.

### K2 Research

The rows were agreed in K0; `research.md` has their order, the message that starts an agent, and what to do with its answer. Start up to `maxAgents` `market-researcher` agents, each with its brief from
`<skill>/assets/prompts/research/` and its own output file, and the next one as each one ends. In the ledger that is `node research/plan/ledger.mjs start R1` before the agent starts, the same with `--agent <id>` once you have its id, and `done R1` when its note is complete; it
refuses one that is not. A row that may well end the project, such as a ready tool that does the job, runs before the others. The first wave is broad, the second goes deep: a dossier for each competitor that
matters, and the questions the first wave raised. Stop when new sources stop changing the picture.

If the agent definitions of the new project are not available as agent types in this session (they load at the start of a session), or a type of that name belongs to another project (its description says which), use a general-purpose agent and put the definition's path
at the top of its brief. The same holds in K3 and K5. K6 and K7 have no definition: there a general-purpose agent gets the brief alone.

### K3 Gaps and recommendations

The notes become the landscape report, the digest and the capability matrix; then come the gaps, in the market and in the owner's own plan. One agent does both when there is little to hold in mind, otherwise two. Then a different agent, always, the `research-critic`,
tries to refute every gap and every recommendation; what it refutes is dropped or narrowed. `node research/plan/check-research.mjs` must pass. Add the ledger rows of these steps first
(`G1`, `G2`, `G3` in `research.md`), each with `--depends` on the one before: a report whose critic is still to come can be closed only when the critic's row is there. Before `G3` is closed, the agent of `G1` reads the
verdicts once more, because it knows the notes; `research.md` says what it looks for.

**Gate.** First ask what only the owner knows and what could turn the recommendation. Then tell them in chat, briefly and complete without a file: what you recommend and what it cannot do where they will use it, what the
market looks like, the gaps worth taking, what you would drop from their idea and why, and the few questions left for them. The order is in [research.md](references/research.md#showing-it-to-the-owner).

Say also what "go on" puts into their repository, because it is much more than they expect: how many files and lines, in which folders, and which programs the set-up itself needs (Node, and what its checks call), whatever the product is written in.
`node <skill>/scripts/scaffold.mjs --target <project> --dry-run` ends with that count. There are two forms, and the owner picks one: **whole**, with everything, or **lean**, the same process and tools without the review page and the tools' own tests. Recommend lean
for a library or a command line tool, a plan of up to about ten slices, or a small repository that exists already; the rest can come later with one more run of the scaffold.

The owner picks one of five answers: go on; change the idea and research again only what that touches; build their own although a ready tool does it; try the finished thing first, which only
they can do; or **end here**, because a ready tool already does the job or nobody needs the product. Offer those that fit the evidence, the one you recommend first; recommending the end saves the owner months.
What each of them sets going is in [research.md](references/research.md#what-the-owner-can-answer). When it ends here: `node research/plan/ledger.mjs done GATE --ended --output "<date, the owner's words>"`. It writes the answer into the gate,
closes every row still open and sets the next step. Nothing has to be removed, because only the research was placed so far. What the owner gets, and how to end well, is in
[research.md](references/research.md#when-the-answer-is-do-not-build-it). Run the doctor once more, and this skill is finished.

### K4 Decisions

[planning.md](references/planning.md) is all you need to read for this phase; the files in `research/plan/prompts/` are for the agents of K5.

1. `node research/plan/ledger.mjs done GATE --output "<date, the owner's words>"`. It refuses while a row above is open; a step nobody will do ends with `done R4 --output "not needed: <why>"`.
2. Add to `research/kickoff.json` what the whole project needs. Look the versions up now; do not trust memory. Has the direction changed? Then change `tagline` first: the scaffold brings the files up to date that nobody has
   filled in, and the doctor names the others that still hold the old words.

   ```json
   {
     "projectName": "Tidepool",
     "projectSlug": "tidepool",
     "tagline": "A shared habit tracker for small groups",
     "defaultBranch": "main",
     "maxAgents": 3,
     "parts": ["screens", "server"],
     "form": "whole",
     "modules": ["docker", "github"],
     "pieces": ["database", "api-image", "releases"],
     "nodeVersion": "<current LTS>",
     "pythonVersion": "<current>",
     "githubOwner": "<account>"
   }
   ```

   `parts` says what the product consists of: `screens`, which people look at in a browser or an app, and `server`, which runs and answers others, and `remote`, a repository online with checks there (the module `github` brings it; with another host, name it). A command line tool or a library that is only here has none: `[]`. The process texts
   leave out what a missing part would need. `form` is what the owner picked at the gate: `whole` or `lean`; lean can become whole later, never the other way round. `nodeVersion` is always needed: it is the Node of the project's own scripts and CI, not of the product. `pythonVersion` only with `backend-python`, `githubOwner` only with `github`; is the account not known yet,
   leave `github` out and add it later. Modules: `frontend-react`, `backend-python`, `docker`, `observability`, `github`, `site`. They hold the default stack; for another stack take none of the first
   two, and K6 writes its rules instead. `observability` needs `docker`. Take only those that are already sure. `pieces` are the parts of Docker and CI: name what the first release needs, not what could be useful once, because each one is a service to run,
   to update and to merge; left out, all of them come. [docker.md](references/docker.md) has the table under "Fitting it to this project".
3. `node <skill>/scripts/scaffold.mjs --target <project> --dry-run`. It says what each piece would bring, and its notes name files this product may not need; put those into `leftOut`, each with its reason
   (`--leave-out <path> --why "…"`), and one that waits for its slice into `later` (`--until S-004`). Then run it without `--dry-run`. A file that exists gets a `.kickoff-new`
   neighbour, which an agent merges in K6. From here on `node research/delivery/tools/record.mjs` keeps the ledger, with the same commands.
4. Every choice becomes an entry in `decisions.json` with options and a recommendation. Ask the owner the ones marked `needsOwner`, recommendation first. Take the recommendation on the others and log it.
5. With a public page, ask whether its domain stays with today's provider, moves, or does not exist yet: the host and the framework follow from it ([hosting.md](landing-page/hosting.md)).
6. Then settle the modules and run the scaffold again for any that were added: `--modules <a,b>`. It can be run at any time. A part that comes later, such as a landing page, is added to `parts` the same way:
   untouched files are replaced, changed ones get a `.kickoff-new`.

### K5 Plan

The briefs are in the project, `research/plan/prompts/`: later releases are planned without this skill. Feature writers work by area, at most `maxAgents` at once; one integrator then cuts the slices and the milestones; the `plan-validator`, who wrote none of it, checks the whole and
fixes what it finds. How to size a slice, order the milestones and place the gates is in `research/plan/prompts/slicing.md`; [planning.md](references/planning.md) is your part of it.
A landing page beside a product is an area of its own, `SIT`. The integrator also gets [landing-page/brief-template.md](landing-page/brief-template.md) for it, and with a server [going-live.md](references/going-live.md) for the last milestone. When the page is the product, the areas are its own.
The integrator judges `plan.sizing.scale`, how large a slice of this product is, before it cuts the first one; after the first validated slices the scripts say how to correct it.
`node research/plan/build-roadmap.mjs --strict` must pass.

### K6 Foundation

Agents with separate files, briefs in `<skill>/assets/prompts/foundation/`; a small product needs only one or two of them, each with several parts. The guides are for them, not for you: together they would fill half your context. You read only "Setting it up in K6" in `stack.md` and
"K6" in `delivery.md`.

| Part | The agent reads |
|---|---|
| `CLAUDE.md` files, README, docs, agents, the approved-dependency list | [stack.md](references/stack.md), [delivery.md](references/delivery.md) |
| Stack, versions looked up now and not remembered, skills and MCP servers | [stack.md](references/stack.md) |
| Test and delivery tools, `delivery.config.json` | [tools.md](references/tools.md) |
| GitHub: workflows, scanners, minutes, branch rules | [github.md](references/github.md) |
| Docker and the local stack | [docker.md](references/docker.md) |
| Observability | [observability.md](references/observability.md) |
| Design direction, shown as pictures; as many as the look is still open; the owner picks | [stack.md](references/stack.md) |
| Landing page, only when wanted, in its own folder `site/` with its own skill | [landing-page/README.md](landing-page/README.md) |

In a repository that had files before, first show the owner the list of their own files that will change, with what is added to each and why, and wait for their yes. New files beside theirs need no list.

The order: stack first, with the design directions beside it; then GitHub, Docker, observability and the landing page; rules and documents last, because the README describes what is really there.
When the page is the product, one agent does `stack-and-tooling.md` and `site.md` in one run, and you tell it so. The design directions then start after the owner's answer about the design skill and the approved words; that message also names `site/CLAUDE.md` and `docs/design/site-copy.md`.
This phase writes the rules and the set-up, not the product. Product code starts with slice S-001.

**When people look at the product on a screen, ask about the design tools first**, in one message before the stack agent starts, and put the answers into the spawn messages: an agent sets up only what the message says the owner agreed to.

| For | Tool | What you ask |
|---|---|---|
| The app's own screens | the skill `ui-ux-pro-max` | nothing: it comes with the module `frontend-react`, into `.claude/skills/` |
| Public pages: home, pricing, about, legal | the skill `motionsites-web-builder`, only inside the separate folder `site/` | the yes to install it, after its agent has read it ([installing-motionsites.md](landing-page/installing-motionsites.md)) |
| References and components for both | the MCP server 21st.dev | whether they have an account or want a free one; the stack agent then writes `.mcp.json`, and each developer signs in once |

The two skills never mix: a slice works on the app or on the public pages, its brief names the one skill it uses, and a check fails when a skill turns up in the other's folder. Everything still works without 21st.dev and without `motionsites-web-builder`. Another stack or a native app takes other tools; [stack.md](references/stack.md#ui-skills-and-mcp-servers) says how to choose and review them.

No agent sees what another one replied, so between them you carry it on:

1. After the stack agent: put the decisions it proposes into `decisions.json`, and ask the owner once for the list of dependencies, the set-up's own programs included. For an owner who does not
   program that is one sentence, not a list of names: what these parts do for them, that they cost nothing, and what happens with a new one later.
2. Two agents stop for the owner's answer, and you continue the same agent with it: the one for the design, when the directions can be looked at, and the one for the landing page, for the yes to its design skill.
3. Put what it says the first slice has to provide into that slice's `scope.in` and `tests` in `slices.json`; `acceptance` is for what a user would notice, and each entry there counts against the slice's size. Where the layout it wrote down (ADR 0001) names other folders than the plan did, correct each `writeSet`.
   Put the parts it says are started or paid for by themselves, and what each one calls, into `system` in `areas.json`: the review page draws them. After the design agent `node research/plan/build-roadmap.mjs --strict` names every screen that nobody draws and every slice whose `writeSet`
   lacks the design's folder. Does the first slice still fit (`node research/plan/context-budget.mjs --write`)? If not, move a part into a new one right after it:
   `node research/delivery/tools/record.mjs slice <file> --after S-001`. Then `node research/plan/build-roadmap.mjs --strict`.
4. Fit the process, the standing rules and the templates to this project, as "K6" in `delivery.md` says.
5. Ask the owner once about all programs the tools agent found missing: install it, run a scanner from its image when Docker is there, or take its step out with a decision (`"off": "D04"`).
6. Only then start the agent for rules and documents, because it compares against all of these.

### K7 Review page

One agent, or you when the plan is small, fills the review page from the plan and builds it into `research/artifact/dist/`. Open it yourself, look at it, then show it to the owner. Publish it online only when the owner wants that.
The lean form has no page: give the owner the outline that `node research/plan/build-roadmap.mjs --outline` prints, in the chat. Read it first and put it into their language.

**Gate.** The owner approves the plan, or changes it; changes go back through K5's files, never into the page. Close it with
`node research/delivery/tools/record.mjs done GATE --output "<date, their words>"`.

### K8 Hand-over

1. `node <skill>/scripts/doctor.mjs --target <project>` until it is green. It finds left-over placeholders, dead links, a plan that does not build, records that disagree, and programs
   that a check calls and this machine does not have.
2. Offer the memory seeds in `<skill>/assets/memory/`: show the few that its README names for this owner, in plain words, and take only those they confirm. Memory belongs to the folder a session
   was started in. If that is not the project, write the confirmed texts to `research/delivery/memory-to-save.md` and make "save these as memory, then delete the file" the first step of the next session. Say in K8's `--output` what came of it ("memory: 2 saved", "memory: none wanted"); until then the doctor asks.
3. Render the first slice's brief with `node research/plan/make-brief.mjs S-001`. Agree with the owner how many slices may run at once: one at a time, a pair, or several in git
   worktrees; [parallel-slices.md](references/parallel-slices.md) says what each costs. It is the `lanes` setting in `delivery.config.json`.
   When a gate stands before the first slice, such as a trial of a finished service, the script refuses: read the brief with `--stdout` and leave its writing to the session that passes the gate.
4. If the owner has not agreed to commits yet, ask now, because building needs them: one on this machine for each slice, never pushed without a separate yes. Write the answer into the root `CLAUDE.md`. Without it the
   kickoff ends here and building waits. Then set the `K` rows to `done`, write the next step into the ledger (`node research/delivery/tools/record.mjs next "<words>"`), and commit.
5. Tell the owner, in a few lines: what was found, what will be built first, what they still have to supply (accounts and keys can wait until the end), and
   how to begin: open the project in a new session, so that its `CLAUDE.md` and agents load, and say "start building". Give somebody who has never done that each step, with the folder's full path. When a trial comes first, that is their next step, and the words to come back with are its result.

From here the project's own `CLAUDE.md`, `research/plan/delivery-process.md` and `research/delivery/running-slices.md` lead. This skill is finished.

## What always needs the owner's yes

Spending money, creating accounts or repositories, publishing or sharing anything, pushing for the first time, sending anything to other people, the product's name and its domain, whatever touches law or tax, a dependency outside the approved list,
installing a third-party skill or MCP server, changing permission settings, an exception in a security scanner, deleting anything the agents did not make themselves (with the exact list and the reasons first), and passing a gate. "You decide" does not cover these.
Ask for exactly one thing, name it plainly, and wait. The project's own `CLAUDE.md` carries the list on, under "Ask first, then build".

## When something goes wrong

- An agent stops or hits a limit: continue the same agent, so that its context is kept; a fresh one gets the same brief plus "continue from the partial file".
- Two sources disagree: record both with their dates, and let the critic decide which one the plan relies on.
- The owner changes the idea in the middle: update the vision brief first, then list what that makes invalid, then redo only that.
- The research says the idea should not be built as it stands: say so plainly at the K3 gate, with the evidence and the nearest version that does hold up. That is the most
  valuable thing this skill can find.

[references/lessons.md](references/lessons.md) holds what this way of working learned the hard way. Read it before K5 and again before the hand-over.
