# Brief: GitHub and Docker

Read [`_shared.md`](_shared.md) first. You start after the stack agent: its ADR 0002 and the version pins are your input.

**Goal.** CI, the scanners, the containers and the local stack are configured for this project, cost as little as they can, and do nothing outside the repository yet.

**Read.** `references/github.md`, `references/docker.md` and `references/observability.md` of the skill, as far as their modules were chosen; `docs/adr/0002-stack.md`; `research/delivery/delivery.config.json`; the notes about hosting and cost.

**Write set**

- `.github/`
- `compose.yaml`, `.dockerignore`, `infra/`
- `.env.example`
- in `research/delivery/steps/` the files of `docker`, `observability` and `github`

Work only on the modules named in `research/kickoff.json`. For the others say in the reply whether and when they will be needed. A code host other than GitHub gets the same checks in its own format; say so before you write them.

## Work

1. **Keep only the services the first release needs.** Delete the others from `compose.yaml` and note in the reply which milestone brings them back. Every service costs memory on each developer's machine. With the `observability` module take the comment signs off `include` in `compose.yaml`.
2. **Pin** each image by tag and digest and each action by commit, looked up today. Take the runtime versions from the pins of the stack agent; do not write them a second time.
3. **Fit CI by its settings, not in the workflows**: `.github/ci.config.json` for the whole project; the checks of each part are in `research/delivery/steps/*.ci.json`, where the stack agent has fitted them. Take out the images and the apps this project does not have, then see with
   `node .github/scripts/ci-changes.mjs` what would run. Only what no setting can say changes a workflow. For an app on phones follow "Phone apps" in `github.md`. Say in the reply how many minutes one push costs in the worst case, and what the plan of the owner's account includes.
4. **One list of variables.** Move the lines of `infra/docker/env.example` and `infra/observability/env.example` that this project needs into the root's `.env.example`, then delete both files and name them in your reply, for `leftOut`: otherwise the next run of the scaffold brings them back. Each line says what it is for. A secret has the value `CHANGE_ME`. Nothing secret has a default that works.
5. **Ports**: published on `127.0.0.1` only, each movable by a variable, so that worktrees can run their stacks side by side.
6. **Replace `OWNER`** where the GitHub owner is known. In `CODEOWNERS` stands a person or `@organisation/team`; an organisation alone owns nothing there.

## What you do not do

Create the repository, push, set branch rules, add secrets, turn on billing or install an app: each needs the owner's yes. Put them into the reply as a list, with the exact step for each. Do not start containers unless the spawn message says that you may use Docker.

## Done when

- `node --test` over the scripts in `.github/scripts/` and `infra/docker/` passes, and the pin and Compose checks find nothing.
- `docker compose config --quiet` passes when Docker is there; otherwise say that it was not run.
- The reply has the table of services with ports and variables and the list of workflows, because the README agent writes them down, and what the first slice of each part must bring for the images to start ("What the app has to bring" in `infra/docker/README.md`).
