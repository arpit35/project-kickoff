# The product is down, wrong or slow

People get errors, wait, or see nothing at all. Begin here when you do not know yet which part it is.

- **Dashboards:** "Services" (what people get), "Infrastructure" (what it stands on), in Grafana
- **Logs:** "Newest warnings and errors" on the first of them. Every line has a `trace_id` that opens its trace
- **Depends on:** everything below

The commands are for the local stack. For a server of your own choose its Docker in this one terminal (`export DOCKER_CONTEXT=<host>`; `docker context use` would stay for your next command at home) and add the Compose file of the release (`-f <file>`).

**Before you look for the cause:** did it begin with a release? Then go back first: `docs/runbooks/release.md`, "Going back". Working again matters more than knowing why, and the logs stay.

| Part | What people notice when it is gone | Its own state |
|---|---|---|
| `web` | The page does not open | `docker compose logs --tail 50 web` |
| `api` | The page opens, and everything in it fails | `docker compose logs --tail 50 api` |
| `postgres` | The same, and nobody can sign in | [database.md](database.md) |
| `valkey` | Later things do not happen: emails, imports, other jobs. Limits do not count | [database.md](database.md#cachememoryhigh) |
| `storage` | Files cannot be opened or sent | `docker compose logs --tail 50 storage`; elsewhere the provider's status page |
| `keycloak` | Whoever is signed in goes on for some minutes; nobody else gets in | `docs/runbooks/sign-in-failures.md` |

## ServiceDown

**Alert:** a part that answered in the last three days has not answered for two minutes. The label `service` names it.

**Impact:** the table above.

### First checks

1. `docker compose --profile '*' ps --all`. *Restarting* or *Exited*: it dies at the start, look at its last lines (`docker compose logs --tail 50 <service>`). *Up (unhealthy)*: it runs and waits for something it needs. *Up (healthy)*: it works, and only the way from
   the collector to it is broken.
2. Exit code 137 there means that it reached its memory limit: `docker inspect --format '{{.State.OOMKilled}}' <container>` says `true`.
3. More than one part? Then it is what they share: the disk (`df -h`), the machine's memory (`free -h`), the network, or Postgres.

### What to do

- **A setting or a secret is missing or wrong:** the last lines name it. It came with a release or with a change in the secret store. Put the old value back.
- **It reached its memory limit:** start it again (`docker compose up -d <service>`), and look at its curve before you raise the limit. A leak only takes longer then.
- **It waits for another part:** that one is the fault. Start with it.
- **The machine itself is gone:** a new one, `release.mjs` for the version that ran, and the newest backup when the data went with it. This needs the owner.

### When it is over

The alert resolves within a minute, and `node infra/docker/check-live.mjs --url <address>` says that all is well. Write down why nothing caught it before.

## ServerErrorsHigh

**Alert:** more than 5% of a service's answers were server errors, for five minutes.

**Impact:** people see failures. The page says at which step.

### First checks

1. Dashboard "Services", with the service from the alert: which route, which status, since when? One route: our code or its data. All of them: something they share.
2. Open one of "Newest failed requests". The last span with an error shows whether it is our code, the database or another service.
3. Dashboard "Infrastructure": does every part answer, and is the database or the cache full?

### What to do

- **A part it needs is gone or full:** its own section here, or [database.md](database.md).
- **Another company's service fails:** turn the feature off when it has a switch, and say so on the page. Their status page says how long.
- **Our code, and not the newest release:** something new came in, for example a kind of data nobody had before. Find it in the trace, and mend it with a test that fails first.

### When it is over

The share is below the limit again. An error that people could cause themselves (a wrong value) should have been a 4xx: correct that too, or it wakes you again.

## SlowAnswers

**Alert:** one answer in twenty took longer than a second, for ten minutes, with at least twenty requests in five minutes.

**Impact:** people wait. When it gets worse, requests are given up, and it becomes ServerErrorsHigh.

### First checks

1. "Time to answer by route" on the dashboard "Services": one route, or all of them? Click on a high point: its trace shows where the time went.
2. Many database calls of the same kind in one trace: the code asks once for each row. One long call: a [slow statement](database.md#slow-statements).
3. All routes, and the traces show gaps without a span: the processor is busy (`docker stats`), or requests wait for a [connection](database.md#databaseconnectionshigh).

### What to do

- **More people than before:** a second instance of the service, if the database has connections left for it.
- **One route:** make that one faster. Until then a limit on it protects the others.
- **A route that is slow by nature** (an export, an answer that comes piece by piece): make it a job, or leave it out of the alert's query. Do not raise the limit for everybody.

## TelemetrySilent

**Alert:** the collector has said nothing for five minutes, or the store does not answer.

**Impact:** nobody notices, and that is the danger: until this is mended, no other alert can fire. Look at the product yourself now: `node infra/docker/check-live.mjs --url <address>`.

### First checks

1. `docker compose --profile observability ps --all`: do `alloy` and `prometheus` run? In production: does the store's status page say something?
2. `docker compose logs --tail 50 alloy`. *401* or *403*: the key of the store has ended. *429*: more data than the plan allows. *no such host*, *timeout*: the network. An error with a file and a line: somebody changed a file in `alloy/`.

### What to do

- **The collector stopped:** `docker compose --profile observability up -d alloy`. The apps go on in the meantime and drop their telemetry.
- **The key ended:** a new one ([secrets-and-keys.md](secrets-and-keys.md)).
- **Too much data:** dashboard "Infrastructure", "What arrives": which kind has grown? Mostly it is a new label with too many values, or a log line in a loop.
