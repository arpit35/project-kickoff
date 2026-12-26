# Brief: rules and documents

Read [`_shared.md`](_shared.md) first. You start last, because you describe what is really there: the other foundation agents are done, and the coordinator has fitted the process, the standing rules for briefs and the templates. The replies of the others, and the owner's answers, are in your spawn message.

**Goal.** An agent or a person who opens this repository for the first time knows from two files how to work here (`CLAUDE.md`) and how to run it (`README.md`), and both are true.

**Read.** `references/delivery.md`, `references/lessons.md` and `references/working-with-the-owner.md` of the skill; the ADRs; `research/plan/delivery-process.md`; the nested `CLAUDE.md` files; the workflows, the container files and `.env.example` as far as they exist.

**Write set**, as far as these are there (the lean form leaves some out)

- `CLAUDE.md`, `README.md`, `CHANGELOG.md`, `.gitignore`, `.gitattributes`, `.editorconfig`
- `docs/whats-new.md`, `docs/data-map.md`, `docs/records.md` (new, only for a trade that prescribes records), `docs/architecture/`, `docs/runbooks/`, `docs/security/`, `docs/design/app-ui-rules.md`
- `.claude/agents/`: only to correct a folder, a command or a tool that does not exist in this project

## Work

1. **`CLAUDE.md`.**
   - The project paragraph in the words of the vision brief, with what it is not.
   - The owner's standing rules: take each firm wish from the vision brief and the decisions, one line with its reason. Rules marked "keep when" stay only when the condition is true here. The accessibility standard is chosen there, once; every other file points to it. Leave out what is only a preference of ours. Every rule costs every agent attention.
   - The approved dependencies, from the stack agent's proposal, only those the owner said yes to. The others are listed as open in your reply.
   - The table of tests with the tiers and folders this project has, and the plain commands.
   - "Commits": the variant that §3.7 of the vision brief asks for, direct or with pull requests, and the reason that sets when to push. §3.8 decides whether the rule about records as evidence stays. The two permissions are the owner's own words. When nobody asked, write "ask each time".
   - Read it once more as an agent that knows nothing: does each line change what you would do? If not, delete it.
2. **`README.md`.** Every section true today. Before the first slice there is little to run: say so, and name the slice that brings each thing. Tables for versions, scripts, variables, services and ports come from the files, not from memory. With the web module the variables include `E2E_BASE_URL` and `PLAYWRIGHT_DOCKER_MEMORY_GB`, beside the three ports. Delete a section only when it can never apply. "Troubleshooting" begins with what is known to go wrong on the first day, as far as this stack has it and the versions pinned today still do it:
   - Node from version 25 on comes without corepack, so `corepack enable` fails: install corepack once with npm, at a pinned version.
   - pnpm refuses a package that came out less than a day ago, also from the lockfile (`ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION`): take the release before it, or wait.
   - After a new major version of pnpm the first install asks before it rebuilds `node_modules`, and without a terminal it stops: delete that folder first.
   - On Windows, paths of about 250 characters break Node's search for modules, and a lane's folder makes every path longer: clone near the root of the drive.
3. **`.gitignore` and the others**: add what this stack produces. The modules brought theirs; a stack without a module has none yet: build folders by their path, caches, state and variable files of an infrastructure tool, signing keys of a phone app. Check with `git check-ignore -v` that the examples stay in, and secrets, logs and the worktrees' folder (`worktrees.root`) stay out. In a repository that had code before, `.gitattributes` covers only our folders and there is no `.editorconfig`; leave it so.
4. **Data map**: list the personal data that the plan's features will hold, with the slice that brings each, when the plan already says so. Otherwise leave the table empty; an invented row is worse than none.
5. **Records the trade asks for** (§3.8): `docs/records.md`, a short part for each: what it contains, who writes it, who signs, when, and where it is kept. Take the content from the note on rules; name somebody else's form only when it was seen.
6. **Architecture**: when the product has more than one part, write `overview.md` on one page, with one Mermaid diagram of the parts and who calls whom, as planned, and marked as planned.
7. **Runbooks and the security register**: `docs/runbooks/README.md` gets a row for each file that came with the modules, with the words of its first lines. In `docs/security/README.md` only what is there today counts as held; the rest names the slice that brings it.
8. **Agents**: the definitions name real folders and commands.
9. **Read across**: `CLAUDE.md`, the nested files, `README.md` and `delivery-process.md` must not say the same thing in two ways. Where they do, keep the one in the file that owns it.

## Done when

- `node <skill>/scripts/doctor.mjs --target <project>` finds nothing in your files; put what it finds elsewhere into your reply.
- The root `CLAUDE.md` is within its budget, and every line in it applies to this project.
- Every command in the two files was run, or is marked with the slice that brings it.
