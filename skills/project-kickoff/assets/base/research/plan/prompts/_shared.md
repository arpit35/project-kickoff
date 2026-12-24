# Shared part of every planning brief

An agent reads [its part](#for-the-agent) only.

## For the coordinator: a new area or the next release

1. **Wishes first** into the vision brief, as new points. If the market may have moved, a round of research comes
   before the plan (`research/README.md`).
2. **Areas and release** by you: `areas.json`, and `releases` in `milestones.json`. Give every new point, gap and
   recommendation, and every feature that was left for this release, to exactly one area. What nobody gets is lost.
3. **Ledger:** a `P…` row for each agent (`record.mjs row P7 --step "…"`).
4. **Agents**, at most `maxAgents` at once: a `plan-writer` with [`features.md`](features.md) for each area or group
   of areas; one with [`slices-and-milestones.md`](slices-and-milestones.md); then a `plan-validator` with
   [`validate-plan.md`](validate-plan.md), always an agent that wrote none of it. Tell each one the release and what
   you gave it.
5. **The owner's yes**, on the review page or in the chat, where `build-roadmap.mjs --outline` prints the
   plan in short. Before the slices are cut, add its gate:
   `record.mjs row GATE --step "Plan of v1: the owner approves it" --depends "<the P… rows>"`. Until it is `done`
   (`record.mjs done GATE --output "<date, their words>"`) the scripts start no slice at all, so finish what is being
   built first.

What is built stays: closed slices and finished milestones are not touched, and ids go on from the last one.

## For the agent

You work on one planning row of the project's ledger. Your spawn message names the row's id, the project's folder,
your brief and what is yours. Read in this order, then start:

1. Your agent definition in the project's `.claude/agents/` (`plan-writer.md` or `plan-validator.md`), unless you
   already run as that agent. It says how you work, what you never do and how you answer.
2. `research/00-vision-brief.md`, whole. Cite its points as §2.1.
3. `research/plan/README.md`: the shape of every file, the ids, who proves which criterion, the commands.
4. Your brief.

Then, as far as they touch your part:

- `research/plan/decisions.json`: what has been decided. The recommendation holds where the owner has not answered.
- `research/reports/gaps-and-recommendations.md`: gaps that are upheld or narrowed belong in the plan. Refuted ones do
  not.
- `research/reports/landscape.md` and the notes it links to: open a note only for a question you really have.

If the research was skipped, some of these are missing. Then the vision brief and the owner's own list are your only
sources, and nothing is added to them; what you think is missing is a proposal in your note.

**Your hand-over note** lies in `research/reports/plan/`. For a later release its name ends in the release
(`CAL-V1.md`, `slices-V1.md`, `validation-V1.md`), because the earlier ones stay. Its first line is its status, then
follow, as short lists: what is finished; what you need from others; decisions you propose, each with options, a
recommendation and its reason; what you left out and why; questions for the owner, with your recommendation.
