# Secrets and keys

Every secret of the product: what it opens, who has it, how to change it without an outage, and what to do when one got out. Values never stand here, nor in a ticket, a chat or a command line that is kept.

- **Where they are:** in the deployment's secret store: [[FILL: its name, and who can open it]]. On a developer's machine in `.env`, made by `node infra/docker/init-env.mjs`, with other values
- **Depends on:** two people who can open the store. With one, an illness is an outage

| Secret | Opens | Used by | Change it |
|---|---|---|---|
| `POSTGRES_PASSWORD` | The whole database server | People, in an emergency | At once, nobody waits for it |
| `APP_DB_PASSWORD`, `MIGRATOR_DB_PASSWORD`, `KEYCLOAK_DB_PASSWORD` | The data | API and workers, migrations, sign-in | [A database role](#a-database-role) |
| `BACKUP_DB_PASSWORD`, `MONITOR_DB_PASSWORD` | Everything, to read; only numbers | Backup, collector | A database role, without a second one: a missed run is no outage |
| `VALKEY_PASSWORD` | Jobs and limits | API, workers, collector | [The cache](#the-cache) |
| `STORAGE_ACCESS_KEY_ID` with `STORAGE_SECRET_ACCESS_KEY` | People's files | API, workers | Two at once: a store allows a second key pair |
| `BACKUP_STORAGE_*` | The copies | Backup | The same |
| `BACKUP_ENCRYPTION_KEY` | Every copy made with it | Backup, restore | A new one for new copies. **Keep the old one as long as a copy from its time**, outside of the servers too: without it that copy is worth nothing |
| `KEYCLOAK_ADMIN_PASSWORD` | Every account | People | In Keycloak's console; better a named account with a second factor for each person |
| Sign-in's signing keys | Whoever has one can be anybody | Keycloak | [Signing keys](#signing-keys) |
| `GRAFANA_ADMIN_PASSWORD`, the store's key | Telemetry | People, the collector | Two at once; the local one in Grafana |
| [[FILL: a row for each service of another company: payment, email, registry, DNS]] | | | |

Each has a date by which it is changed, in [[FILL: calendar or tracker]]: once a year, when somebody leaves who knew it, and at once when it may have got out.

## Changing one without an outage

There is always a time when both are valid. Whoever leaves that out has an outage as long as the release takes.

1. **Make the new one beside the old one.** Both work.
2. **Give it to everybody who uses it**, through the secret store, and release. A container that runs never sees a new value, so without new code the version that serves is started anew: `node infra/docker/release.mjs release --to <its commit> --again`. Old and new instances run side by side for a while, so this is where one alone is not enough.
3. **See that the old one is not used any more**: the store's own "last used", or the log.
4. **Take the old one away.** Now something that still used it fails, while you are looking and not at night.
5. Correct the date in the calendar.

### A database role

A role has only one password. Open connections stay when it changes, but no new one comes in with the old password until the release is through. For most products those seconds are fine: `alter role app password '…'` (in `psql`, with `\password app`, so that it stands in no
log), then release at once.

Without that gap: a second role with the rights of the first, `create role app_b login password '…' in role app`. It does not take over the limits set with `alter role app set …`: set them again. Release with the new name, then change the password of `app`. Next time it goes back.

### The cache

It takes a second password beside the first. Open `docker compose exec valkey valkey-cli` and type there, not behind the command, where the shell would keep it: `acl setuser default ><new>`. Put the new one into the store and release. Then `docker compose up -d valkey`, and the collector with it: the server starts again within seconds, with its jobs and with the new password alone. Taking the old one away by hand (`acl setuser default <<old>`) is not enough: the server's own health check still asks with it, and the next release would wait for that.

### Signing keys

In Keycloak's console, **Realm settings, Keys, Add provider**, with a higher priority: new tokens carry the new key, and old ones stay valid, because the API fetches the list of keys by itself. When the longest token has ended, set the old one to disabled.

## One got out

It is in a commit, a log, a screenshot, a chat, or on a lost computer. Count from the moment it was there, not from now.

**The first ten minutes:**

1. **Make it worthless, where it was made.** From the internet it opens something (a cloud, a payment service, the storage)? Revoke it now, also when something stops. Only inside our own network? Change it in the order above, today.
2. **Tell the owner**, in two sentences: which one, since when, where it could be seen.
3. **What could it open, and did somebody?** The provider's access log since that moment: other addresses, other hours, downloads.
4. **End what was made with it:** sessions, tokens, other keys. In Keycloak: **Sessions, Sign out all active sessions**. A signing key that got out is disabled at once; everybody signs in again.

**Then:**

- Clean the place where it was. This comes last, because it helps nothing: a copy is made in seconds.
- Were people's data in reach? In many countries an authority has to hear of it within days (in the EU 72 hours). The owner decides that, with advice, and not alone at night.
- Write it down ([incident template](incident-template.md)), with the way it got out. That way is closed by a check and not by a promise.
