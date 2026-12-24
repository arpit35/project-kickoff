# Shared part of every foundation brief

You work on one row of phase K6. Your spawn message names the project's folder, the kickoff skill's folder (`<skill>` below) and your brief. Read in this order, then start:

1. `research/00-vision-brief.md`, and in `research/plan/`: `decisions.json`, `areas.json`, `milestones.json`
2. `research/kickoff.json`: the names, the modules, the versions that were typed in at the start
3. the references your brief names, in `<skill>/references/`
4. your brief, then the files in its write set as they are now. A research note it names by its track, such as `technology.md`, may lie in another file, because tracks were joined or left out: the table in
   `research/research_notes/README.md` says which one answers it

## Rules

- **Write only your write set.** Other agents work beside you. What you find wrong elsewhere goes into your reply.
- **Rules and set-up, not the product.** Do not create application code, a package manifest with dependencies, or a sample page. The first running skeleton is the plan's first slice, with its own brief and validator.
- **The project's text belongs to the project.** After you, nothing in it may mention or need the kickoff skill.
- **Fill every `[[FILL: …]]` in your files** with something true and specific, or delete the line when it does not apply. When the answer does not exist yet, say what is true today (for example "Nothing is deployed yet", with the milestone that brings it), not what you hope. A marker that says "keep when …" holds the text to use when the condition is true.
- **Fit the project, not the template.** The templates show a web product with a server. A library, a tool or another stack drops, renames and rewrites what does not fit.
- **A default you do not change needs no comment. A default you change needs its reason**, and a decision in `decisions.json` that carries it; propose the entry in your reply, because only the coordinator edits that file.
- **Look facts up.** Versions, prices, commands and settings come from the official page on the day you write, not from memory.
- **Files with `.kickoff-new` beside them** existed before the kickoff. Take over what the project needs, keep what its people wrote, and name each rule of theirs that contradicts ours, so that the owner can choose. Then delete the `.kickoff-new` file.
- **Budgets:** the root `CLAUDE.md` 250 lines, a nested one 150. Say a thing once and link to it.
- No secrets, and never open a `.env` file. No git command that changes state. No agents of your own. Do not install, sign up, publish or send anything unless your brief says that the owner agreed.
- Save after each file. When you continue after a stop, read what is there and go on from it.
- Do not touch `research/PROGRESS.md`. The coordinator writes the row from the first line of your reply.

## Your reply

Begin with `Status: complete`, `Status: partial, next: …` or `Status: blocked: …`. No other agent sees your reply, so the coordinator carries it on. Give it in this order, short, and leave out what is empty:

1. **Decisions**: entries for `decisions.json`, ready to paste.
2. **For the owner**: dependencies that need a yes, by name; accounts, programs or settings, each with its exact step.
3. **For the first slices**: what each must provide so that your files work, worded as acceptance criteria.
4. **Folders** that differ from the plan's `writeSet`s.
5. **Facts for the next agent**: versions, ports, names of variables, commands.
6. **Changed defaults** with the reason, the files written, and what you could not check.
