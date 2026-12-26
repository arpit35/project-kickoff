# Observability

Every part of the product sends logs, metrics and traces in one format (OpenTelemetry's, OTLP) to one address, Grafana Alloy. Alloy cleans them and passes them on: on this machine to the
stack in this folder, in production to the store the owner chose. So the apps never know which store it is, and only Alloy holds its credentials.

```
browser (Faro SDK) ──┐                          ┌─ logs    → Loki ───────┐
API, workers (OTLP) ─┼─→ Alloy: hold back, ─────┼─ metrics → Prometheus ─┼─→ Grafana: dashboards, alerts
sign-in, others ─────┘   clean, send in batches └─ traces  → Tempo ──────┘
                            │ asks every 15 s: web, API, database, cache, storage, sign-in
```

## Start it

1. Take the comment signs off the `include` lines in the root's `compose.yaml` (once).
2. Set `OTEL_SDK_DISABLED=false` and, for the browser, `WEB_TELEMETRY_URL=http://localhost:12347/collect` in `.env`.
3. `node infra/docker/init-env.mjs`, then `docker compose --profile observability up -d --wait`, and start the apps again.
4. Grafana is on `http://localhost:3000`, user `admin`, password `GRAFANA_ADMIN_PASSWORD` in `.env`. Alloy shows on `http://localhost:12345` what passes through it.

Stop the profile when you do not look at it: at rest it needs little, but its memory limits add up. Ports, limits (`*_MEMORY`), images and how long data is kept are variables (`env.example`).

After a change in this folder:

```bash
node infra/observability/check.mjs --images     # alerts, runbooks, dashboards; Alloy and Prometheus read their files
node --test "infra/observability/tests/*.test.mjs"
node infra/observability/tests/probe.mjs        # sends secrets through the running stack and looks for them in the stores
```

## Conventions

**Names.** Use OpenTelemetry's names where there is one (`http.route`, `db.system.name`). An attribute of our own starts with the project's short name and a dot. A metric is called after what it counts, with its unit:
`<project>_orders_total`, `<project>_import_duration_seconds`.

**One click is one trace.** The browser starts the trace and passes it to the API in the `traceparent` header; the API passes it on to its database calls, to other services, and with each job to the worker. The answer
to an error carries the trace id, so that a person can send it to us.

**A span carries the route's template** (`/orders/{id}`), never the address with its values.

**No personal data**, in none of the three: no name, email, address, free text, file name, token or query string. The id of an account may be on a span or a log line when it is needed, as a keyed hash; never on a metric. The code decides
what it sends, by a list of allowed fields. `alloy/pipeline.alloy` is the second net: it deletes fields with a telling name and masks secrets inside texts. What it catches and what it leaves alone is the list in `tests/cases.mjs`; a new kind of secret
gets a line there first.

**A metric's label has few values.** Each value makes a new series that is stored and paid for. Allowed labels are the list in `alloy/pipeline.alloy`; whatever else arrives is dropped there without a sound, so add a label there first.

**Logs are JSON with a `trace_id`.** `error` means that somebody should look, `warning` that something was handled, `info` what happened. An expected refusal (a wrong password, a missing page) is not an error.

| Metric                                 | Kind      | Labels                                                                           | Who looks at it                                               |
| -------------------------------------- | --------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `http_server_request_duration_seconds` | histogram | `service_name`, `http_route`, `http_request_method`, `http_response_status_code` | Dashboard "Services", alerts ServerErrorsHigh and SlowAnswers |

`infrastructure.alloy` brings those of the parts underneath (`probe_success`, `pg_*`, `redis_*`, `keycloak_user_events_total`, `otelcol_*`), shown on the dashboard "Infrastructure".

A slice that adds a metric adds its row here.

## What a slice brings

- The spans, log lines and metrics that show whether its feature works, with the names above.
- For behaviour that users see: a panel, or an alert when a person has to act. Both are files: `grafana/dashboards/*.json`, `grafana/provisioning/alerting/*.yaml`. An alert names its runbook.
- Proof that it arrives: do the action once, open its trace in Grafana, and see each service in it. Name the trace's shape in the report, not a picture with data in it.
- A test that a new sensitive field does not get through.

## Alerts

An alert stands for something that users feel now, or will feel in some hours, and that somebody can do something about. The rest is a panel. Few of them, because an alarm that nobody acts on teaches everybody to look away.

| Alert                   | Severity | What people notice                                               | Runbook                                                                 |
| ----------------------- | -------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------- |
| ServerErrorsHigh        | page     | Things fail                                                      | [service-down.md](../../docs/runbooks/service-down.md#servererrorshigh) |
| ServiceDown             | page     | A part does not answer                                           | [service-down.md](../../docs/runbooks/service-down.md#servicedown)      |
| TelemetrySilent         | page     | Nothing yet, but no other alert can fire                         | [service-down.md](../../docs/runbooks/service-down.md#telemetrysilent)  |
| SignInFailuresSpike     | page     | Nothing, or they cannot sign in: somebody tries stolen passwords | `docs/runbooks/sign-in-failures.md`                                     |
| SlowAnswers             | ticket   | They wait                                                        | [service-down.md](../../docs/runbooks/service-down.md#slowanswers)      |
| DatabaseConnectionsHigh | ticket   | Nothing yet; then everything fails                               | [database.md](../../docs/runbooks/database.md#databaseconnectionshigh)  |
| CacheMemoryHigh         | ticket   | Nothing yet; then jobs are refused                               | [database.md](../../docs/runbooks/database.md#cachememoryhigh)          |

`page` wakes somebody, `ticket` waits for the working day; production's contact points decide how. `check.mjs` refuses an alert without a runbook, or without a decision on what silence means.

**Try each one once** on the local stack: cause the fault, wait for the email in the mail catcher, end the fault, and see it resolve. An alert that nobody has seen fire is a guess. For ServiceDown wait until the collector has run for ten
minutes, then `docker compose stop api`; for TelemetrySilent `docker compose stop alloy`.

## In production

- The same files run there. `exporters.alloy` is replaced by one with the addresses and credentials of the store, which come from the deployment's secrets, and `infrastructure.alloy` gets the addresses the parts have there. Set `DEPLOYMENT_ENVIRONMENT`,
  `BROWSER_ORIGINS`, `MONITOR_DATABASE_URL` and `VALKEY_PASSWORD`. A provider that runs the database for you shows its numbers itself: then take that block out.
- `grafana/provisioning/alerting/local-mail.yaml` stays here. Production has its own way to reach a person.
- Keep every trace with an error and a share of the others, and set a limit on what the store may cost per month.

**Another store than Grafana's**: replace `exporters.alloy`, and the datasources, dashboards and alerts. The apps, the conventions and the cleaning stay as they are. **No web app**: delete `alloy/browser.alloy` with its port, `loki.write "browser"` in `exporters.alloy`, and the row "In the browser" of the dashboard. **No accounts**: delete the block for Keycloak in `infrastructure.alloy` and the alert SignInFailuresSpike.
**No local Grafana stack at all**: leave this folder out; the apps can write their telemetry to the console (`OTEL_TRACES_EXPORTER=console`).
