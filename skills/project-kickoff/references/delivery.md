# Delivery: fitting the process to the project, and handing it over

For the main session. Read it in K6, when the rules are fitted to this project, and in K8, when the building phase is handed
over. It repeats neither the rules, which are in the project's `research/plan/delivery-process.md` (its section numbers are used
below), nor the steps of building, which are in the project's `research/delivery/running-slices.md`.

- [What the scaffold put there](#what-the-scaffold-put-there)
- [K6: fit it to this project](#k6-fit-it-to-this-project)
- [K8: before you hand over](#k8-before-you-hand-over)

## What the scaffold put there

The plan is cut into **slices** that one agent session can build with its tests. One agent builds a slice, another one that has
not seen the work checks and repairs it once, and when all slices of a **milestone** are through, a third tests everything
together and says go or no-go. The main session coordinates, commits and talks to the owner. Files carry the state, so any session
can stop at any moment.

| Files | What for |
|---|---|
| `research/plan/delivery-process.md` | The rules: roles, order, definition of done, tests, commits, lanes |
| `research/delivery/running-slices.md` | The steps, with commands: one slice, a milestone, several slices at once, records, recovery |
| `.claude/agents/slice-implementer.md`, `slice-validator.md`, `milestone-tester.md` | The three building roles |
| `research/PROGRESS.md` | The ledger, with the protocol for resuming |
| `research/delivery/` | Briefs, reports, templates, lists, settings and tools; its `README.md` names each |

## K6: fit it to this project

The scaffold has already left out what needs a screen, a server or a remote (a repository online, with its checks) when `parts` in
`kickoff.json` does not name it, and `form: lean` the review page and the tools' own tests. The rest fits any product, so it is not yet about this one. A rule about something that does not exist costs every agent attention, and an agent that
finds one untrue rule trusts the others less. So go through the files once, with the plan in mind. The agent for rules and docs corrects folders, commands and tools in `.claude/agents/`;
the process file, the standing rules and the templates are a few small edits of your own.

Ask of each rule: *can this ever happen here?* If not, take it out. *Would breaking it hurt more here than elsewhere?* Then make it
stricter. Signals, and what they usually change:

| The project | Change |
|---|---|
| Has an interface that is not a web page (a game, a native app) | The accessibility standard in the root `CLAUDE.md`; the box Accessibility follows it. `plan.testMatrix` names devices instead: the oldest and the newest system of each kind of phone as `systems`, the smallest and the largest phone and a tablet as `viewports`, no `browsers`. A screenshot has the size of the device. Rules about browsers go |
| Has other design tools, or other parts with an interface than app and site | One key for each part (one design, also when it is several programs) in `plan.folders` of `delivery.config.json`, and its skill under the same key in `uiSkills` (`null` for none). Then the texts that tell how the skill is used: `docs/design/app-ui-rules.md`, the nested `CLAUDE.md` files, and its row in `.claude/skills/README.md` |
| Is a library or a command-line tool | The box Used: a small program that uses it from outside, or the command in a real terminal. The box Interface: what counts as public (functions, options, exit codes, what goes to which stream), with semantic versions. "Going live" in section 8 is the first public package, or nothing when it stays with the owner. The matrix names Windows, Linux and macOS, and the oldest and newest runtime |
| Is only a service, used through its API | `plan.testMatrix.systems` is what its container runs on, usually `linux` alone; the machines of the people who build it are not users |
| Keeps no data, or calls no other service | Take out the boxes Stored data or Outside services |
| Is small, with one owner who wants it quick | As few slices as the context budget allows, a short list of main flows, `lanes: single`. The plan decides how many milestones it has; one can be enough |
| Handles money, health, children's data or anything that can hurt somebody | Every slice `full`, never `light`. A checkpoint after every few slices (`checkpointEvery`, for example 3), more main flows, higher `coverage`, more `repeats`. Extra release-gate items, for example an outside security review. Say in section 11 which reports the owner reads |
| Has a trade that prescribes how software is made (§3.8 of the vision brief) | Each demanded record becomes a box with its own name at the end of section 6, and its form (content, who writes it, who signs, where it is kept) goes on one page, `docs/records.md`, which the agent for rules and docs writes and the briefs name. A sign-off that a person must give is a step in section 4, between `PASS` and the commit, and sections 3 and 11 say which work waits for it. Where the trade demands independence, another agent or person checks the validator's own repairs before that commit; add it to sections 4 and 7. `records.fold` is `false`, so that the ledger keeps every row (section 14). Section 2 says where the logs of each release are kept |
| Has code already | Its own rules win over ours. Commands as they are today. The coverage limit for the repository starts at today's value and may only rise. Tests that fail today become the first fix slices. Hot files are the ones `git log --name-only` shows most often |
| Has an approver, a protected default branch, or several people who build (§3.7) | Copy `<skill>/assets/team/pull-requests.md` to `research/delivery/`, add its line to the `README.md` there, and fill in who approves and who leads: it holds the whole way from taking a slice to its merge, and what each person's session sees of the others. Several people without an approver work the same way, and the holder merges on a green CI. Keep the texts that point to it (process, section 13; `running-slices.md`; root `CLAUDE.md`), `lanes: single`, and one line in section 18. How the host is set up for it: [github.md](github.md#rules-for-the-default-branch). For everybody else delete those markers. A person's own half-finished work is committed or stashed before an agent works in the same folder |
| Has a remote with free CI (a public repository, own runners), or with none | "Commits" in the root `CLAUDE.md`, sections 13 and 15. Free: a push for each validated slice. None: take out what speaks of CI; `verify.mjs` is the only check |
| Runs on a weak or shared machine | `lanes: single`, light suites, and the pause rule of section 3 told to the owner |

How to change it safely:

- **Keep the section numbers.** Briefs, agents and tools refer to them. Boxes go by their names: delete, add or rename one in section 6,
  and `check-records.mjs` asks for exactly those. The list for the `light` tier in section 7 and the validator's checklist name some too.
- **Numbers belong in `delivery.config.json`**, not in the text.
- **Change a rule everywhere on the same day**: process, steps, standing rules, checklist, agent definition, `CLAUDE.md`. Search for the
  old wording.
- **Do not cut these**, whatever the size, because each one pays for itself the first time something goes wrong: a validator who did not
  build the slice; a report that grows feature by feature; the ledger; one writer for each file; evidence for every claim; the owner's own
  words at a gate.

## K8: before you hand over

`SKILL.md` lists the steps of K8. These checks belong to them:

```bash
node research/plan/build-roadmap.mjs --strict
node research/delivery/tools/check-records.mjs
node research/plan/next-slices.mjs
node research/delivery/tools/verify.mjs --slice S-001 --check --list-steps
```

- **The first slice makes the others provable**: the product starts, does one trivial thing from end to end, and its checks run. Until it
  exists, some of the listed steps have nothing to run. Its criteria must say that they do when it is done.
- **Commits.** Building needs them on this machine: one for each slice, never pushed without a separate yes. Ask for that now; without it,
  stop after the hand-over.
- **A new session.** The building agents load only when a session starts, so the owner opens one in the project's folder. Building in the
  kickoff session works too, but your context is full of research by then.
- **The next step** goes into the first section of the ledger, with its command: `node research/delivery/tools/record.mjs next "<words>"`. The new session
  reads it, and nothing you say here.
- **What takes the owner weeks** and not minutes (a domain, a payment provider's check, an app store account, a legal text) goes into
  `owner-actions.md` under "Now". No slice waits for it.
- **Read the project's `running-slices.md` once** as if you were that new session. What does not hold in this project, correct there now:
  afterwards nobody has this guide.
