# Containers and the local stack

`compose.yaml` in the root starts, on one machine, what the product needs in production. This folder holds what it uses: the image files, the database's first start, the sign-in settings, and the scripts that start,
check, back up and release. Each explains itself with `--help`.

## Start, look, stop

```bash
node infra/docker/stack.mjs           # checks, writes .env, builds, starts, waits, and shows the addresses
node infra/docker/stack.mjs check     # only looks for what is in the way
docker compose --profile '*' ps
docker compose --profile app watch    # builds our own images again after each change, and starts them
node infra/docker/stack.mjs down      # stops everything and keeps the data
node infra/docker/stack.mjs reset     # lists the data it would delete, and stops there
```

`reset --confirm <project name>` deletes the data of this stack and of no other. That needs the owner's yes, like every other deletion. `down --volumes` asks nobody, so leave it alone.

| Service          | Profile         | Address on this machine | What it stands for in production                                                   |
| ---------------- | --------------- | ----------------------- | ---------------------------------------------------------------------------------- |
| `postgres`       | core, auth, app | `127.0.0.1:5432`        | Any managed or self-run Postgres                                                   |
| `valkey`         | core, app       | `127.0.0.1:6379`        | Any server that speaks the Redis protocol                                          |
| `storage`        | core, app       | `http://localhost:8333` | Any S3 store. The stand-in itself never goes to production                         |
| `backup-storage` | backup          | `http://localhost:8334` | A bucket for the backups, in another account and another place                     |
| `mail`           | core, auth, app | `http://localhost:8025` | An SMTP service. Here every email stops in this inbox                              |
| `keycloak`       | auth            | `http://localhost:8180` | Keycloak, or another OpenID Connect provider                                       |
| `migrate`        | app             |                         | The step of a deploy that changes the database                                     |
| `api`            | app             | `http://localhost:8000` | The same image                                                                     |
| `web`            | app             | `http://localhost:8080` | The same image; `/api` leads to `api` here                                         |
| `pg-client`      | tools           |                         | The database's own programs. The backup scripts run them; nobody starts it by hand |

Each port, memory limit and image is a variable with a default. The list with its explanations is in the root's `.env.example`, or in `env.example` here until it is merged.

**A second stack**, for example of another worktree, needs another `COMPOSE_PROJECT_NAME` and other `*_HOST_PORT` values, as environment variables or in its own `.env`. The delivery
tools set both for each lane when the names are listed under `worktrees.ports` in `research/delivery/delivery.config.json`.

## What the app has to bring

The images are ready before the app is. The first slice of each part keeps to these agreements, or changes them here in the same slice.

**Web** (`web.Dockerfile`): `pnpm build` writes to `dist/`, with hashed names under `dist/assets/`. Before its first render the app reads `/config/runtime.json`, which the container
writes when it starts from `WEB_ENVIRONMENT`, `WEB_API_URL`, `WEB_SIGN_IN_URL`, `WEB_SIGN_IN_CLIENT_ID` and `WEB_TELEMETRY_URL` (`web/templates/`). The build works without a commit in reach and
reads `GIT_SHA` for the version.

**API** (`api.Dockerfile`, for every Python service):

- Package `api` in the uv workspace has two scripts. `api` starts the server on port 8000, for all addresses inside the container.
- `migrate` brings the database to the newest version and ends. It first waits for an advisory lock, so two deploys take turns, and then sets a short `lock_timeout` (two seconds, say), so a change that has to wait for a table does not stop every query behind it.
  It also creates the bucket when it is missing: with its CORS rules, no public access, versions kept, and a rule that removes uploads nobody finished.
- `/livez` answers while the process runs, whatever else is away.
- `/readyz` answers 503 only for what the service cannot answer without: the database (away, or older than this version expects), and while it is shutting down. Otherwise it answers 200 with `{"status": "ready"}`. Without the cache that is `{"status": "degraded"}`, and still 200, because a 503 would take the whole
  product out of service for a part it can do without: limits then count in each process, costly calls answer 503, and jobs wait in their outbox. [`stack-smoke.mjs`](#what-is-tried-on-the-running-stack) holds the API to both.
- Its settings have the names that `compose.yaml` passes: `DATABASE_URL`, `VALKEY_URL`, `STORAGE_*`, `SMTP_*`, `OIDC_*`, `WEB_ORIGIN`, and OpenTelemetry's own `OTEL_*`.
- It writes to `/tmp` and nowhere else. After a stop signal it takes no new work and finishes what is running, within its `stop_grace_period` in `compose.yaml`.

**A worker** is the same image file with another package. It stands ready in `compose.yaml` behind comment signs. While it works it touches `/tmp/alive` every few seconds, because it has no port that anybody could ask.

**Sign-in.** On the first start Keycloak reads `keycloak/app-realm.json`: one public client `web` (code flow with PKCE) whose tokens name `api` as their audience, coming back to
`/auth/callback`. `keycloak/app-users-0.json` adds one person for local use, `dev@example.test`, whose password is `SEED_USER_PASSWORD` in `.env`. That second file must never reach a real server. Nobody can make an account of their own
until `registrationAllowed` in `app-realm.json` is `true`. A role that the API asks for reaches the token only when the client's scope names it (`scopeMappings`), because `fullScopeAllowed` is off: a token carries what this app needs, and not every right of the person.

## What is tried on the running stack

CI does this after each change of these files (`stack.after` in `research/delivery/steps/docker.ci.json`). By hand, with the stack running:

```bash
node infra/docker/stack-smoke.mjs                # stops the database, then the cache, and looks at what the API says
node infra/docker/keycloak/sign-in-check.mjs     # signs the local person in, and tries what has to be refused
```

Which services the first one tries, and what each can do without, is `stack.smoke` in the same file.

## Backups

```bash
docker compose --profile backup up -d --wait
node infra/docker/backup/backup.mjs --make-bucket    # only here; a real bucket is made by hand
node infra/docker/backup/backup.mjs                  # a copy of every database, encrypted
node infra/docker/backup/restore.mjs --test          # brings it back into a throwaway database and compares
```

The numbers (how much may be lost, how long a restore may take, how many copies stay) are in `backup/policy.json`. The real case, the schedule and what a real bucket needs are in `docs/runbooks/backup-and-restore.md`. Two others belong
to this folder: `migration-failed.md` and `sign-in-failures.md`.

## Releasing

`release.mjs` puts a version on a host and goes back when it fails, `check-live.mjs` looks at it from outside. The steps are in `docs/runbooks/release.md`.

## Changing the stack

- **Another folder name**: `APP_DIR` in the image file (or as `build.args` in `compose.yaml`), the lines with `!` in `.dockerignore`, and the paths in `research/delivery/steps/docker.json` and `docker.ci.json`.
- **A part that this project does not have**: delete its service, its variables and its image file, and its entries in the same two files. Without sign-in also `keycloak/`,
  `postgres/02-keycloak.sql`, the `OIDC_*` lines, the line of `sign-in-check.mjs` under `stack.after`, the database `keycloak` in `backup/policy.json` and `docs/runbooks/sign-in-failures.md`. Without an API also the line of `stack-smoke.mjs` under `stack.after`: with nothing left under `stack.smoke` it fails, because it would prove nothing.
- **Another language**: keep what the image files do, whatever the language is: versions by digest, lockfile first, two stages, an ordinary user, nothing written outside `/tmp`, a health check,
  and the service itself as the process that gets the stop signal. When its migrations are not Alembic's, `backup/policy.json` needs another question than `alembic_version`, or every backup fails.
- **Another service**: use a tag with its digest (`docker buildx imagetools inspect <image>:<tag>`), a port on `127.0.0.1` with its own `*_HOST_PORT`, a memory limit, a health check, and its variables in `.env.example`.
  `node infra/docker/compose-lint.mjs` checks all of that.
- **Another Postgres image**: a newer tag of the same major version starts on the volume you have, as long as the system below stays the same. Between the Debian and the Alpine image, or two releases of Debian, text sorts differently: the database starts, at best with a
  warning in its log, and lookups over text silently miss rows until `reindex database` and `alter database … refresh collation version` have run in each. So never switch the system under a filled volume. That, and a new major version, go through a backup and a new volume.
- **Another Node or Python**: the tag and its digest at the top of the image file, together with the version that the project pins. The tests have to run on what is delivered.

## When something does not work

- **"run node infra/docker/init-env.mjs"**: `.env` is missing or older than the stack. The script adds what is new and changes nothing else.
- **"password authentication failed" after a new `.env`**: Postgres and Keycloak took their passwords when their volume was new. Put the old values back, or, with the owner's yes, start with empty volumes.
- **`password authentication failed for user "backup"`**: the volume is older than that role. `docs/runbooks/backup-and-restore.md` has the lines that make it.
- **A port is taken**: `stack.mjs` names who holds it. Set the variable of that port in `.env`. The first number in `docker compose ps` is the one on your machine.
- **`web` stops at once with "check-settings: …"**: that `WEB_*` value would break the pages or open their policy. The line says what it has to be (`web/10-check-settings.envsh`).
- **It takes minutes the first time**: the database and Keycloak write their first files. On a slow disk that is normal; `--wait` returns when they are ready.
- **A container stops with code 137**: it reached its memory limit, or it did not end in time after the stop signal. Look at `docker stats` before you raise the limit, because the sum has to fit into Docker's virtual machine.
