# Observability: seeing what the product does

Read in K6 when the `observability` module is set up, in planning when a feature needs numbers, and before go-live.

- [What it is for](#what-it-is-for)
- [What the module brings](#what-the-module-brings)
- [Fitting it to this project](#fitting-it-to-this-project)
- [What each slice owes](#what-each-slice-owes)
- [Dashboards and alerts as code](#dashboards-and-alerts-as-code)
- [What is promised](#what-is-promised)
- [Privacy](#privacy)
- [Going to production](#going-to-production)

## What it is for

It answers these questions. A measurement that answers none of them is left out:

1. **Is it working for people right now?** Alerts and one dashboard.
2. **Why did this one thing fail?** The trace and its log lines.
3. **Is it worth what it costs, and is it used?** A few counters.

The choice that lasts is the format, not the tool. The code speaks OpenTelemetry and sends OTLP to a collector. The collector cleans the data and passes it on to whatever store the owner has. Changing the store is then a change of one file, and no app ever holds the store's key.

It is for something that runs as a service. A library, a command-line tool or a static site without a server leaves the module out. A tool that wants to know how it is used asks its users first, and sends nothing until they agree.

## What the module brings

`infra/observability/`, a part of the local stack with the Compose profile `observability`:

| File | What it is |
|---|---|
| `compose.yaml`, `env.example` | Alloy (the collector), Loki (logs), Tempo (traces), Prometheus (metrics) and Grafana, each with a memory limit and a digest; the variables |
| `alloy/pipeline.alloy` | Receive, hold back, clean, send in batches. The same file runs in production |
| `alloy/browser.alloy` | Errors and loading times from browsers |
| `alloy/infrastructure.alloy` | Asks the web app, the API, the database, the cache, the storage and sign-in whether they answer, and how full they are |
| `alloy/exporters.alloy` | Where it goes. The one file that production replaces |
| `grafana/` | Data sources; the dashboards "Services" (what people get) and "Infrastructure" (what it stands on); a handful of alerts, which send an email into the local mail catcher |
| `check.mjs`, `tests/` | Every alert has a runbook that exists, every panel a store that exists; the masks against a list of secrets and of ordinary texts, first in plain Node and then through the running stack (`tests/probe.mjs`) |
| `README.md` | How to start it, **the conventions** (names, labels, personal data, one click is one trace), the tables of metrics and alerts |
| `docs/runbooks/` | `service-down.md`, `database.md`, `secrets-and-keys.md`: written before the first night, and corrected after it |

It needs the `docker` module and brings three of its pieces, `database`, `cache` and `mail`: it runs in the same project, asks the first two how full they are, and sends its alerts to the third. What it says of storage, sign-in, the images and releases comes only with those pieces ([docker.md](docker.md#fitting-it-to-this-project)).

## Fitting it to this project

1. Take the comment signs off the `include` lines in the root's `compose.yaml`, and move the lines of `env.example` as [docker.md](docker.md) says.
2. Decide what the first release really needs. Often it is logs with a trace id and the alerts that are there; profiles, funnels and more dashboards come with the milestone that asks for them.
3. CI reads the files on every push, and starts this profile only when one of them changed (`observability.ci.json`): a mistake in a file that only Grafana or Loki reads shows nowhere else.
4. Check that the dashboard finds data as soon as the first service answers. Its queries use the current OpenTelemetry names of HTTP measurements, which some libraries send only after a switch (`OTEL_SEMCONV_STABILITY_OPT_IN=http`, set in `compose.yaml`).
5. Delete what this project does not have and no piece decided: its block in `infrastructure.alloy`, its password in this folder's `compose.yaml` (without it nothing starts), its alert, its panel, its row in `service-down.md`. Add the secrets of other companies' services to `secrets-and-keys.md`.

| The project | What to change |
|---|---|
| Has no frontend | Delete `alloy/browser.alloy`, its port and `BROWSER_ORIGINS`, `loki.write "browser"` in `exporters.alloy`, and the row "In the browser" of the dashboard |
| Signs people in elsewhere than with Keycloak | Without the piece `sign-in` its block and its alert do not come. Write an alert of the same kind over the provider's own numbers |
| Has a frontend and no backend | Keep only the collector and the browser part, or use a hosted service for browser errors. The rest has nothing to show |
| Has no Docker | Leave the module out. Send OTLP to a hosted store, or to the console, and keep the conventions |
| Uses another store (hosted or your own) | Replace `exporters.alloy`, the data sources, the dashboards and the alerts. The conventions and the cleaning stay |
| Has little memory | Start the profile only when somebody looks. The apps send nothing while `OTEL_SDK_DISABLED` is `true` |

The default store in production is Grafana Cloud, because the local stack is the same software and it has a free tier. It is a default: the owner chooses, and the account is theirs to open.

## What each slice owes

It is in the definition of done, so a brief does not repeat it:

- For behaviour that users see: the spans, log lines and metrics that show whether it works, with the names of the conventions.
- **One click is one trace**: the action was done once on the local stack, and its trace shows every service it went through, also the job that ran later. The report says which spans were there.
- A panel, or an alert when somebody has to act, as a file.
- A new metric has its row in the README's table, and each of its labels has few values and is on the list in `pipeline.alloy`.
- A new sensitive field has a test that shows it does not get out.

A slice without behaviour at run time (a document, a tool, a refactoring) owes none of it, and says so in one line.

## Dashboards and alerts as code

They are files in the repository, reviewed like code. Grafana shows them read-only. What somebody clicks together by hand is lost with the next machine, and nobody knows why it was so.

- **Start from the reader.** The first row answers "is it working": how much, how often wrong, how fast. Details come below. Two dashboards that somebody opens are worth more than ten.
- **An alert stands for something people feel**, now, that somebody can do something about. CPU load is a panel. "One in twenty requests fails" is an alert.
- **An alarm nobody acts on is worse than none**, because it teaches everybody to look away. Before you add one: what does the person do who gets it? No answer: a panel. An answer that can wait until morning: `severity: ticket`.
- Each alert has a runbook: what it means, the first three things to look at, how to end it. Write it with the alert, not in the night when it fires. `check.mjs` refuses one without.
- **Fire it once** on the local stack before it counts: cause the fault, get the email, end the fault, see it resolve.
- "No data" needs a decision for each alert (`noDataState`): nothing to report, or the sender is dead? For the template's own the second is TelemetrySilent, and only there silence raises the alarm. A part that never answered, or a stack that is only starting, raises none.

## What is promised

The limits in the template are a start. When real people use the product, the owner decides what it promises, and the limits follow from that:

1. **One sentence for each thing people come for**, measured where they feel it: "In 30 days 99.5% of the requests are answered without a fault of ours, and 95% within a second." Two or three of these, not ten. Never 100%: nobody could release any more.
2. **The rest is the budget.** 0.5% of 30 days is 3.6 hours of outage, or that share of failed requests. A release, a risk, a trial may use it up.
3. **The alarm looks at how fast it is used up**, over a long and a short window together, so that it neither sleeps through a fault nor goes on after it. In place of ServerErrorsHigh and SlowAnswers:

   | Uses the budget | Over | Then |
   |---|---|---|
   | 14.4 times as fast as allowed (2% of it in an hour) | 1 hour and 5 minutes | wake somebody |
   | 6 times (5% in six hours) | 6 hours and 30 minutes | wake somebody |
   | as fast as allowed, for days | 3 days and 6 hours | a ticket |

   For 99.5% the first one fires when more than 7.2% of the requests fail (14.4 × 0.5%), in both windows.
4. **When the budget is gone**, the next slices are those that make it steadier, until it has recovered. Agree on that with the owner before it happens; afterwards it is a quarrel.

Below some hundred requests a day a single failure decides, and these numbers mean nothing: keep the simple limits.

## Privacy

Telemetry is copied, kept, searched and often given to another company. So the rule is stricter than for the database: **what is not there cannot leak.**

- Two layers. The code sends only fields from a list. The collector masks what looks like a password, token, address or email, in every text, field and name. The second layer is for mistakes, not a reason to relax the first.
- A secret of a new form (a key of another service, a field with a telling name) gets a line in `tests/cases.mjs` first, and then the mask that catches it. A filter in the code is held to the same list in whatever language it is written, and to a time that grows in proportion to the text: an expression that begins to look at each letter can stop a server with one long word.
- Never: request and response bodies, form input, file names, addresses with their values, query strings, emails, IP addresses, the text of an exception that quotes input.
- An account's id only as a keyed hash, only on spans and log lines, never on a metric.
- Set how long each kind is kept, and write the store into `docs/data-map.md` as a place where data lives.
- In a report or an issue goes the shape of a trace (its spans and times), not a screenshot with somebody's data.
- Browser telemetry follows what visitors agreed to, where the law asks for that. Which law applies is a question for the owner.

## Going to production

Belongs into the go-live milestone:

1. The owner opens the account and puts the key into the deployment's secret store. It goes to the collector alone.
2. The collector runs beside the apps with the same files, another `exporters.alloy`, `DEPLOYMENT_ENVIRONMENT`, the real `BROWSER_ORIGINS`, and in `infrastructure.alloy` the addresses that the parts have there. The alerts go to the store as they are; put the repository's address in front of each `runbook_url`.
3. Keep every trace that has an error and a share of the rest. Put a ceiling on the monthly cost and an alert before it is reached: one label with too many values can cost more than the servers.
4. Decide who is woken, how, and who is next when nobody answers. For one person this can be an email and an honest sentence about the hours in which nobody looks.
5. One check from outside, every few minutes, from another machine: `infra/docker/check-live.mjs`. All other telemetry falls silent together with the product.
6. Fire one alert in production and follow it to the person. Then stop the collector for ten minutes: TelemetrySilent has to arrive too.
