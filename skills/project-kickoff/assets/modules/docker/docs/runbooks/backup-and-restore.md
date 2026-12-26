# Backups, and the way back

`infra/docker/backup/backup.mjs` copies every database that `policy.json` names, encrypts it on this machine and puts it into a bucket of its own. `restore.mjs` brings a copy back, always into a new place and never over data. Nobody notices a missing backup until it is needed, so
the restore is tried as often as `restoreTestEveryDays` says.

- **Dashboard:** none; `node infra/docker/backup/backup.mjs --check` lists the copies and says whether the newest is young enough
- **Logs:** what the scripts print. They hold names, sizes and times, and no content and no secret
- **Depends on:** the database, the bucket of the backups, `BACKUP_ENCRYPTION_KEY`

## The promise

The owner chooses two numbers before the first real person's data arrives. They stand in `infra/docker/backup/policy.json`, beside how many copies are kept: `mayLoseHours`, how much work may be lost (26 is a copy each day and two hours to spare), and `mayTakeMinutes`, how long people may
wait for the restore. Minutes instead of hours need another tool that also sends every change as it happens (continuous archiving, for example with pgBackRest). That is a feature of its own.

The host's scheduler keeps it, for example cron:

```
15 2 * * *   cd <the repository> && node infra/docker/backup/backup.mjs
45 3 * * 0   cd <the repository> && node infra/docker/backup/restore.mjs --test
```

`--check` runs somewhere else, in whatever wakes people: a machine that is dead reports nothing. It needs the address of the bucket and a key that may list it, and never `BACKUP_ENCRYPTION_KEY`.

## No good backup

**Alert:** `backup.mjs --check` ends with 1: the newest whole copy is older than `mayLoseHours`, or there is none.

**Impact:** nobody notices anything yet. If the database is lost now, more is gone than was promised.

### First checks

1. `node infra/docker/backup/backup.mjs --check`. A copy "not finished" at the top means that the last run broke off.
2. `node infra/docker/backup/backup.mjs`, by hand. It names what is in the way, or it makes the copy and the alarm is over.
3. The scheduler's own record: did it start the script at all, and in the right folder?

### What to do

- **`password authentication failed for user "backup"`:** the role is missing or has another password, see [A database older than these files](#a-database-older-than-these-files).
- **The bucket refuses the key:** a new key for the backups only, and never the one of the product's storage. The script refuses that one.
- **`has no table`:** it looks at the wrong server. Compare `BACKUP_DB_HOST`.
- **It waits for a lock:** a migration holds a table. Let it finish, then run the script again.

## Bring everything back

**Impact:** the product is down from step 1 to step 5, and what was written after the copy is lost. So the owner says yes first, unless the database is gone anyway.

1. **Stop what writes**, and leave the database's volume alone. With a `worker`, name it here too:

   ```bash
   docker compose --profile '*' stop web api keycloak postgres
   ```

2. **Choose the copy.** `backup.mjs --check` lists them. When something destroyed data, take the last one from before.
3. **A new, empty volume.** Set another name in `.env`, for example `POSTGRES_VOLUME=postgres-data-2`, then:

   ```bash
   docker compose up -d --wait --force-recreate postgres
   node infra/docker/backup/restore.mjs --into-new-server                 # the newest whole copy
   node infra/docker/backup/restore.mjs --into-new-server --copy <time>   # or an older one
   ```

   Compose now warns that the old volume is not used and could be removed. Leave it: step 7 says how long.
   The restore stops before the first byte when a table is there. It ends with 0 only when every table has the rows that it had.
   For a managed database make a new, empty server with the roles of `infra/docker/postgres/`, and name it in `BACKUP_DB_HOST`, with a `BACKUP_DB_USER` that may create tables there.

4. **Sign-in, then the app:** `docker compose --profile auth up -d --wait`, then `docker compose --profile app up -d --wait`. The job `migrate` brings an older copy to today's version by itself.
5. **Look:** sign in, open something that was made before the copy, make something new.
6. **The files.** The bucket of the product is newer than the database now. Files without a row do no harm. Rows whose file was deleted since need the file's older version back (the bucket keeps versions). Jobs in the queue may name rows that are gone: they fail quietly, or the
   owner says yes to an empty queue.
7. **Make a backup at once.** Keep the old volume until the owner says that nothing in it is missing.

**Only some rows are gone:** do steps 2 and 3 in a second stack (another `COMPOSE_PROJECT_NAME` and other ports), and copy the rows from there. The product stays up.

### When it is over

A copy of today is there, `restore.mjs --test` ends with 0, and the [incident](incident-template.md) says how much was lost and how long it took. When that was more than the two numbers allow, one of them has to change.

## The key

Without `BACKUP_ENCRYPTION_KEY` no copy can be read, by nobody. It is kept in two places that do not fall together with the server, and the owner knows both. That the key kept there is the right one shows only when it is used: do one restore test a year with it.

To change it: set the new key, make a backup at once, and keep the old key until the last copy made with it is deleted (`keep` in `policy.json`). A copy from before is restored with the old one: put it into a file outside of the repository, run `BACKUP_ENCRYPTION_KEY_FILE=<the file> node infra/docker/backup/restore.mjs …`, and delete the file. Written on the command line itself, it would stay in the shell's history. When the key has leaked, whoever has it
still needs the bucket: change that key too, and delete the old copies once there are new ones.

## What the real bucket needs

`--make-bucket` works on this machine only. The real one is made by hand, once:

- another account than the product's, and another place, so that one mistake, one fire or one stolen password does not take both;
- a key that opens this bucket alone. The product never gets it;
- versions on, with a rule that deletes old versions after `keep.days`; and where the store has it, object lock for the same time: then nobody can delete the newest copies, not even with the key;
- no public access, and a rule that removes unfinished uploads after a day.

The product's own files are not in these copies. Their bucket keeps versions, and is copied by the store itself to a second place.

## A database older than these files

Roles are made on the first start of an empty volume. On an older one, start the stack with the new `.env`, open `docker compose exec postgres psql -U postgres`, and paste:

```sql
\getenv backup_password BACKUP_DB_PASSWORD
create role backup login bypassrls password :'backup_password' in role pg_read_all_data;
alter role backup set default_transaction_read_only = on;
grant connect on database app, keycloak to backup;

\getenv monitor_password MONITOR_DB_PASSWORD
create role monitor login password :'monitor_password' in role pg_monitor;
grant connect on database app to monitor;
\connect app
create extension if not exists pg_stat_statements with schema public;
grant usage on schema public to monitor;
```

## Drills

`restore.mjs --test` prints a line for this table. Before the first real person's data, and once a year, somebody who did not write this page also does "Bring everything back" in a second stack: on a machine of its own, or on this one while the first stack is stopped. The ports have to be the same, because the copy holds the addresses that sign-in accepts. The passwords of the people in it are the ones from then.

| Date | Copy | It took | Result |
| ---- | ---- | ------- | ------ |
