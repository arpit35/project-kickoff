# Containers and the local stack

`compose.yaml` in the root starts, on one machine, what the product needs in production. This folder holds what it uses: the image files, the database's first start, the sign-in
settings, the script that writes `.env`, and the one that checks the rules of the stack.

## Start, look, stop

```bash
node infra/docker/init-env.mjs                              # once: .env with random secrets
docker compose --profile core --profile auth up -d --wait   # the services; returns when they are healthy
docker compose --profile '*' ps
docker compose --profile app up -d --build --wait           # our own images, once they exist
docker compose --profile '*' down                           # stop, and keep the data
```

`down --volumes` deletes the data of the local stack. That needs the owner's yes, like every other deletion.

| Service | Profile | Address on this machine | What it stands for in production |
|---|---|---|---|
| `postgres` | core, auth, app | `127.0.0.1:5432` | Any managed or self-run Postgres |
| `valkey` | core, app | `127.0.0.1:6379` | Any server that speaks the Redis protocol |
| `storage` | core, app | `http://localhost:8333` | Any S3 store. The stand-in itself never goes to production |
| `mail` | core, auth, app | `http://localhost:8025` | An SMTP service. Here every email stops in this inbox |
| `keycloak` | auth | `http://localhost:8180` | Keycloak, or another OpenID Connect provider |
| `migrate` | app | | The step of a deploy that changes the database |
| `api` | app | `http://localhost:8000` | The same image |
| `web` | app | `http://localhost:8080` | The same image; `/api` leads to `api` here |

Each port, memory limit and image is a variable with a default. The list with its explanations is in the root's `.env.example`, or in `env.example` here until it is merged.

**A second stack**, for example of another worktree, needs another `COMPOSE_PROJECT_NAME` and other `*_HOST_PORT` values, as environment variables or in its own `.env`. The delivery
tools set both for each lane when the names are listed under `worktrees.ports` in `research/delivery/delivery.config.json`.

## What the app has to bring

The images are ready before the app is. The first slice of each part keeps to these agreements, or changes them here in the same slice.

**Web** (`web.Dockerfile`): `pnpm build` writes to `dist/`, with hashed names under `dist/assets/`. Before its first render the app reads `/config/runtime.json`, which the container
writes when it starts from `WEB_ENVIRONMENT`, `WEB_API_URL`, `WEB_AUTH_URL`, `WEB_AUTH_CLIENT_ID` and `WEB_TELEMETRY_URL` (`web/templates/`). The build works without a commit in reach and
reads `GIT_SHA` for the version.

**API** (`api.Dockerfile`, for every Python service):

- Package `api` in the uv workspace has two scripts: `api` starts the server on port 8000, for all addresses inside the container, and `migrate` brings the database to the newest version, creates the bucket
  with its CORS rules when it is missing, and ends.
- `/livez` answers while the process runs. `/readyz` answers when its dependencies do.
- Its settings have the names that `compose.yaml` passes: `DATABASE_URL`, `VALKEY_URL`, `STORAGE_*`, `SMTP_*`, `OIDC_*`, `WEB_ORIGIN`, and OpenTelemetry's own `OTEL_*`.
- It writes to `/tmp` and nowhere else, and finishes its work after a stop signal within ten seconds, or `compose.yaml` gives it a longer `stop_grace_period`.

**A worker** is the same image file with another package. Copy the service `api` in `compose.yaml`, set `build.args.APP: worker`, drop the port, and replace the health check, for example by one that looks
at the age of a file the worker touches.

**Sign-in.** On the first start Keycloak reads `keycloak/app-realm.json`: one public client `web` (code flow with PKCE) whose tokens name `api` as their audience, coming back to
`/auth/callback`. `keycloak/app-users-0.json` adds one person for local use, `dev@example.test`, whose password is `SEED_USER_PASSWORD` in `.env`. That second file must never reach a real server. Nobody can make an account of their own
until `registrationAllowed` in `app-realm.json` is `true`.

## Changing the stack

- **Another folder name**: `APP_DIR` in the image file (or as `build.args` in `compose.yaml`), the lines with `!` in `.dockerignore`, and the paths in `research/delivery/steps/docker.json` and `docker.ci.json`.
- **A part that this project does not have**: delete its service, its variables and its image file, and its entries in the same two files. Without sign-in also `keycloak/`,
  `postgres/02-keycloak.sql` and the `OIDC_*` lines.
- **Another language**: keep what the image files do, whatever the language is: versions by digest, lockfile first, two stages, an ordinary user, nothing written outside `/tmp`, a health check,
  and the service itself as the process that gets the stop signal.
- **Another service**: use a tag with its digest (`docker buildx imagetools inspect <image>:<tag>`), a port on `127.0.0.1` with its own `*_HOST_PORT`, a memory limit, a health check, and its variables in `.env.example`.
  `node infra/docker/compose-lint.mjs` checks all of that.
- **Another Node or Python**: the tag and its digest at the top of the image file, together with the version that the project pins. The tests have to run on what is delivered.

## When something does not work

- **"run node infra/docker/init-env.mjs"**: `.env` is missing or older than the stack. The script adds what is new and changes nothing else.
- **"password authentication failed" after a new `.env`**: Postgres and Keycloak took their passwords when their volume was new. Put the old values back, or, with the owner's yes, start with empty volumes.
- **A port is taken**: set the variable of that port in `.env`. The first number in `docker compose ps` is the one on your machine.
- **It takes minutes the first time**: the database and Keycloak write their first files. On a slow disk that is normal; `--wait` returns when they are ready.
- **A container stops with code 137**: it reached its memory limit. Look at `docker stats` before you raise the limit, because the sum has to fit into Docker's virtual machine.
