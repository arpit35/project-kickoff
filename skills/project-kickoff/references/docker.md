# Docker: the local stack and the images

Read in K6 when the `docker` module is set up, and later when a service is added, the machine runs out of memory, or somebody asks where the product will run.

- [Why there is a local stack](#why-there-is-a-local-stack)
- [What the module brings](#what-the-module-brings)
- [Fitting it to this project](#fitting-it-to-this-project)
- [What an agent may do](#what-an-agent-may-do)
- [Memory](#memory)
- [Slow disks and first starts](#slow-disks-and-first-starts)
- [Several stacks side by side](#several-stacks-side-by-side)
- [Stand-ins behind adapters](#stand-ins-behind-adapters)
- [Any cloud](#any-cloud)
- [Images](#images)
- [Backups and the restore drill](#backups-and-the-restore-drill)
- [Windows](#windows)

## Why there is a local stack

It simulates production: the same database in the same version, the same protocols, the same images, on one machine and without an account. So the whole product can be built, tested and accepted
before the owner chooses or pays for a host, and an outage or a missing key never stops a slice. Going live is then a milestone of its own, the last one. It repeats against the real services every test that ran against a stand-in.

It is worth its cost when the product has a server or needs a service. A library, a command-line tool, a static site or an app that keeps its data in the browser needs none of this: leave the module out.

## What the module brings

| File | What it is |
|---|---|
| `compose.yaml` | The services with the profiles `core` (Postgres, Valkey, object storage, mail catcher), `auth` (Keycloak), `app` (our images) and `backup` (a second store) |
| `.dockerignore` | Lets in only the folders an image needs, and of these no test and no report. Everything new stays out until somebody lets it in |
| `infra/docker/web.Dockerfile`, `web/` | The web app as files behind nginx, with security headers and settings that arrive when the container starts. With a wrong one it does not start |
| `infra/docker/api.Dockerfile` | Any service of the Python workspace |
| `infra/docker/postgres/`, `keycloak/` | The first start: roles and databases, sign-in settings, one local person |
| `infra/docker/init-env.mjs`, `env.example` | Writes `.env` with random secrets; the list of variables. A stack without secrets needs neither |
| `infra/docker/stack.mjs` | From a fresh clone to a running stack: finds what is in the way (Docker, ports, old data), then starts and waits. `reset` deletes only this project's data. Only a developer calls it, so a project that does without it leaves out `stack.mjs` and its test; what it shares with `stack-try.mjs` is in `stack-docker.mjs` and `stack-ports.mjs` |
| `infra/docker/backup/` | An encrypted copy of every database, and the restore that proves it, with the numbers in `policy.json` |
| `infra/docker/stack-try.mjs` | Starts everything once from nothing beside your own stack, asks each app, runs what `stack.after` names, and takes it all away again. The step `stack-starts` of `verify.mjs` |
| `infra/docker/stack-smoke.mjs` | Takes the database and the cache away from the running stack and brings them back: what has to go on goes on |
| `infra/docker/keycloak/sign-in-check.mjs` | Signs the local person in without a browser, and tries what has to be refused |
| `infra/docker/release.mjs`, `release-images.mjs`, `release-host.mjs` | Puts signed digests on a host and goes back by itself. The second says which images and whether they may; a managed host replaces only the third |
| `infra/docker/check-live.mjs` | Looks at the running product from outside |
| `docs/runbooks/` | Releasing, backup and restore, a migration that failed, sign-in that fails |
| `infra/docker/compose-lint.mjs` | Holds the Compose files to their rules: ports, names, digests, memory, health checks, secrets |
| `research/delivery/steps/docker.json`, `docker.ci.json` | What `verify.mjs` and CI check of all this |
| `infra/docker/README.md` | How to start it, what the app has to bring, and what to do when something fails |

**That it still starts is checked**: by `stack-starts` at every milestone, at a checkpoint where the project has them, and in a slice that changed the stack, and with the `github` module also in CI. A stack that only grows on machines where it already runs is broken for the next person, and nobody notices.

## Fitting it to this project

Do this in K6, and again when a milestone brings a new service.

1. **Choose the pieces the first release needs**, best before the full stage is written: `"pieces": ["database", "api-image"]` in `research/kickoff.json`. Files, services, variables, CI jobs and texts follow from it. Without that answer everything comes, which is more than most first releases need, and every service costs memory on every
   developer's machine. Write down which milestone brings the next one: then its name joins the list, and a run of the scaffold adds it.
2. **Look up the images again**, with tag and digest: `docker buildx imagetools inspect <image>:<tag>`. A tag that was right when this skill was written may point to another image today, because base images are published again under the same tag. When Docker is not running, the registry's page shows the digest.
3. **Move the variables** of `infra/docker/env.example` (and of `infra/observability/env.example`) into the root's `.env.example`, delete those two files, and name them under `leftOut` in `research/kickoff.json`: otherwise the next run of the scaffold brings them back. There is one list for the project. Each module keeps its lines apart only because two modules cannot write the same file.
4. **With the `observability` module**, take the comment signs off the `include` lines in `compose.yaml`.
5. **Set the Node and Python of the images.** The versions in `web.Dockerfile` and `api.Dockerfile` are only examples, because a digest cannot be filled in from an answer. Take the version that the project pins (`.nvmrc`, `.python-version` in the folder of the uv project, or `research/kickoff.json`), look up the digest of that tag as in step 2, and write both. With two versions the tests run on something else than what is delivered; `compose-lint.mjs` and the doctor report it.
6. Run `node infra/docker/compose-lint.mjs`. It needs the `docker` program, but no running engine.

| Piece | Brings | Needs |
|---|---|---|
| `database` | Postgres with a role for each task | |
| `cache` | Valkey, which speaks the Redis protocol | |
| `storage` | The stand-in for S3 | |
| `mail` | The mail server that keeps every email here | |
| `sign-in` | Keycloak with its realm, one local person, the check that signs in, a runbook | `database`, `mail` |
| `backups` | The encrypted copy, a second store for it, the restore test, a runbook | `database` |
| `api-image` | `api.Dockerfile`, the services `migrate` and `api`, `stack-smoke.mjs` | |
| `web-image` | `web.Dockerfile`, `web/`, the service `web` | |
| `releases` | Publishing and signing in CI, `release.mjs`, `check-live.mjs`, a runbook | one of the two images |

What a piece needs comes by itself, and the module `observability` brings `database`, `cache` and `mail`, which its collector and its alerts use. The pieces of CI are in [github.md](github.md#fitting-it-to-this-project). With the module and no piece at all the scripts come, and `compose.yaml` is written with your first service.

| The project | What to change |
|---|---|
| **Does not need a piece that it has** | The scaffold takes nothing away. Take the name out of `pieces`, delete the files that `assets/pieces.json` of the skill lists for it, and its lines in `compose.yaml`, the list of variables and the two steps files. If only `web` is left, a Compose file is hardly worth it: keep the image file alone |
| Other folder names | `APP_DIR` in the two image files, the lines with `!` in `.dockerignore`, the paths in the two steps files |
| Has a server in another language | Write its image file after the list in `infra/docker/README.md`, "Changing the stack". `compose.yaml` needs the path, and `backup/policy.json` the question that its own table of migrations answers |
| Uses another database, cache or store | Leave the piece out and write the service. The rules stay: digest, port on `127.0.0.1` with a variable, memory limit, health check |
| **Has no GitHub** | Nothing. The module needs nothing of the other one |
| Lets strangers make their own account | `registrationAllowed: true` in `keycloak/app-realm.json`. It is off, because for an inside or a health product it would be a hole that nobody chose |
| **Has no Docker**, but services | Run them natively or in a free tier of a host, with the versions written into the README. Tests against a real database are then slower to set up, and "works on my machine" comes back. Say so to the owner before they decide |
| Uses Podman or another engine | The files are the same. Check `docker compose version` or its counterpart: the health checks use `start_interval`, which older engines do not know |

## What an agent may do

Docker belongs to the owner's machine. Other projects of theirs may be running in it.

| Without asking | Only after a yes, each time |
|---|---|
| Start Docker when it is off and the work needs it | Restart, update, reconfigure or stop it |
| Start and stop the containers of this project | Touch a container, volume, image or network of another project |
| Remove containers and volumes that the agent's own test made, by their names | Any `prune`; `down --volumes` on the project's own stack; moving Docker's data |

A yes covers one time, unless the owner says that it stands; then it is written into the root `CLAUDE.md`. An agent that finds Docker broken reports what it saw. It does not repair it.

Before a hand-back an agent stops what it started. A forgotten stack takes the memory that the next agent's tests need, and those then fail for no reason one can see in their code.

## Memory

On Windows and macOS all containers share one virtual machine. When it runs out of memory it swaps, and then nothing dies, but everything takes minutes, health checks fail, and tests time out. This looks like twenty different defects and is one.

- **Every container has a limit**, and the same limit for memory and swap together (`mem_limit` = `memswap_limit`). Then the one that takes too much is stopped, with its name in the log.
- The limits are ceilings and not what the services use; at rest it is a fraction. They are the `*_MEMORY` variables: add up those of the profiles that run together, and give the virtual machine that much plus room for a build. On a machine with little memory, stop the
  observability profile when nobody looks at it.
- Java and Go must be told: Java sizes its heap by the machine, so the heap has its own setting; Go collects late, so it gets a soft limit below the hard one (`GOMEMLIMIT`).
- Set a limit from a measurement: `docker stats` under load, then about double. Write the reason beside a surprising one.
- Two heavy things at a time are too much for many machines: a build beside a browser run, or two stacks. The delivery tools' machine lock (`machine-lock.mjs run -- <command>`) puts them in a row.

## Slow disks and first starts

A database's first start writes thousands of small files. On a fast disk it takes seconds, on a slow one minutes.

- **Wait for a state, never for a time.** `up --wait` returns when the health checks pass. A `sleep` is too short on one machine and wasted on the others.
- A health check has a long `start_period` with a short `start_interval`: a slow machine is not called broken, and a fast one is ready at once.
- Do not start everything after a restart of the machine at the same moment. The disk is the queue they all stand in.
- A check that makes a stack and deletes it again keeps slow data in memory: a second Compose file, used by checks only, mounts `tmpfs` where the volume was. A dashboard server that writes for six minutes on a slow disk then starts in seconds. Never do it for the restore test, which has to measure the disk.
- Where Docker keeps its data is the owner's choice. When the disk is what holds the work up, propose a faster one, with the measured difference.

## Several stacks side by side

Each worktree needs its own database, or two slices change the same tables. For this the stack has no fixed names: `COMPOSE_PROJECT_NAME` separates containers, networks and volumes, and every published port has a variable ending in `_HOST_PORT`. List those that this project uses under `worktrees.ports` in
`research/delivery/delivery.config.json`; `worktree.mjs` then gives each lane its own. Whether to have lanes is decided with [parallel-slices.md](parallel-slices.md); the steps of a round are in the project's `research/delivery/running-slices.md`. Two full stacks need twice the memory, so tests should start only the services they need.

## Stand-ins behind adapters

| Production needs | Stand-in | What it does not prove |
|---|---|---|
| Object storage (S3) | SeaweedFS | Rights and lifecycle rules of the real one, and its speed |
| Email | Mailpit, which catches everything | That mail arrives and is not taken for spam |
| Sign-in | Keycloak itself, with a local realm | The real domain, real providers such as Google |
| Payment | The provider's test mode; without an account, recorded answers | Everything until go-live. Plan the check early, because approval takes weeks |
| Any other outside service | A small server in the tests that answers like the contract | Limits, prices and errors nobody wrote down |

- The code speaks to a narrow interface of its own. Behind it is one adapter for the stand-in's protocol and, when it differs, one for the provider. Settings choose. No provider's library is called outside its adapter.
- **A missing key or account never stops a slice.** Build all of it against the stand-in, check what can be checked without the key, and write the rest into `owner-actions.md`. Mark the tests that must run again (`cloud` in the backend's rules), so that go-live finds them.
- **Keycloak after its database was away.** Java remembers for ten seconds that a name was not found, and the pool hands out connections that are dead, so sign-in goes on failing while the database is back. The two files in `infra/docker/keycloak/conf/` end that. Production needs the same two settings.
- A stand-in never goes to production, and its data never holds real people. Nothing that is released imports it; a guard test holds that.

**A stand-in of your own**, for an outside service, is worth as much as it can go wrong. It is told to be away, to answer slowly, to refuse, to leave a field out or change it, and to deliver the same message twice, and a test does each of these to our code. It keeps what was sent to it, so that a test can look. At its top stand the maker's
page it was written from, with the date, and what nobody has compared with the real service yet: that list is what go-live tries first.

## Any cloud

The default is to depend on protocols and not on a provider: containers, Postgres, the Redis protocol, S3, OpenID Connect, SMTP, OTLP. The gain is that the owner can choose late, compare prices, and leave. The price is some convenience that only one cloud offers. When the research shows that the product stands on such a
service, use it, and write the decision with its cost of leaving into an ADR.

Whatever a client uploads or downloads goes straight to the object storage over a short-lived signed address. The API checks who asks, how much and how often, signs the address, and records the finished file. So a large file costs the API nothing.

Secrets reach a container as environment variables or files. Which store fills them is the deployment's business. How the product gets there is in [going-live.md](going-live.md).

## Images

- **A tag for people, a digest for the machine**: `name:1.2.3@sha256:…`. `images-pinned.mjs` finds one without it.
- Two stages: one builds, the other runs and holds no compiler, package manager or source. An ordinary user, a read-only file system with `/tmp` as the one place to write, no extra rights.
- The lockfile is copied before the code, so a change of the code does not install everything again.
- One image for all environments. What differs arrives when it starts, never when it is built. No secret as a build argument: it stays readable in the image's history.
- Liveness and readiness are two questions. A database that is away must not make the platform restart a healthy API, so liveness asks for the process alone. Readiness fails only for what the API cannot answer without: the database, and while it shuts down. Without the cache it is **degraded** and still ready;
  otherwise a slower product becomes none. `stack-smoke.mjs` holds the API to both.
- The process itself gets the stop signal (`CMD ["program"]`, not a shell line) and finishes its work.
- CI scans each image. Both runtime images install what their distribution has repaired since the base image was built, so most holes are gone with a new build. CI never takes that stage from its cache, a local build may.
- **A floor for one package**, when the scan names a hole that the build must never have again: say the lowest version, not only "upgrade" (the names and numbers here are examples). Without a number an old layer or a mirror that is behind passes the build in silence.
  - Alpine: `RUN apk upgrade --no-cache && apk add --no-cache 'libexpat>=2.8.1-r0'`. It fails when that version is not there.
  - Debian, in the same `RUN` after the upgrade: `&& dpkg --compare-versions "$(dpkg-query -W -f '${Version}' libexpat1)" ge 2.8.1-1`.
  - Above it a comment with the number of the hole and when the line goes: once the base image itself brings that version (`docker run --rm --entrypoint sh <base image with its digest> -c 'apk list -I libexpat'`, or `dpkg-query -W libexpat1`). Look at the floors each time the digest changes. When the scan names a newer fix for the same package, raise the number.
- **Never change the system below a filled database**: Alpine and Debian, and two releases of one of them, sort text differently, and lookups silently miss rows until every index is built again.
- `stack-try.mjs` starts everything from nothing, as a new developer would. An existing volume hides a broken first start for months.

## Backups and the restore drill

Local data needs none. The scripts are there from the start, so the milestone that takes the first real person's data has to do only what a script cannot:

- the owner chooses how much may be lost and how long a restore may take, before anything is stored; the two numbers go into `backup/policy.json`;
- a bucket in another account and another place, with a key of its own, versions, and object lock where the store has it;
- the scheduler that runs `backup.mjs` each day and `restore.mjs --test` each week, and something elsewhere that wakes people when `backup.mjs --check` fails;
- the encryption key, kept outside of the servers by the owner;
- **a restore that was really done by the runbook**, into an empty stack, by somebody who did not write it. Until then there is no backup, only files.

A dump each day suits a small database and hours of possible loss. Whoever needs minutes, or has a database whose dump takes an hour, needs continuous archiving, for example pgBackRest: a full copy now and then, and every change sent as it happens. It is a feature of its own, with two traps. While the bucket
is away the changes pile up on the database's disk until it is full, so there has to be a limit and an alarm (`archive-push-queue-max`). And the database needs a stop time that is long enough to send the last ones. A managed database has this built in; then the restore test is still ours.

## Windows

- Docker Desktop runs in WSL. Its memory is set in the user's `.wslconfig` and changes only after `wsl --shutdown`, which stops every Linux program on the machine: the owner's yes, and never while an agent is running.
- Files mounted from a Windows folder are slow and send no change events. Named volumes are fast. Do not mount `node_modules` or a database's folder from Windows.
- Shell scripts that go into an image need Unix line ends. `.gitattributes` takes care of that; check it when a container says "not found" about a file that is there.
- A script that stops, changes or creates something and puts it back listens to Ctrl+C, a stop signal and a closed window, ends what runs, and puts back what it changed; a second Ctrl+C does not cut that off. A real Ctrl+C in a test shows it (`research/delivery/tools/lib/testing-terminal.mjs`): without a listener the script dies at once, and `finally` never runs.
- A script never starts `bash` by its name from Node or Python. Windows may find the one of WSL first, which sees other files and another PATH, and starts a virtual machine by the way. Start the program itself, or a Node script.
- In Git Bash, `/data` as an argument is turned into a Windows path. Write `//data`, or set `MSYS_NO_PATHCONV=1` for that command.
- Ports that seem free can be reserved by the system: `netsh interface ipv4 show excludedportrange protocol=tcp`. Move the port with its variable.
