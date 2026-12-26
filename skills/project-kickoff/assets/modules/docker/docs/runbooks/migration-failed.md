# A migration failed

The job `migrate` changes the database before the new version of the API starts. When it fails, the new version does not start, and the one before goes on serving.

- **Dashboard:** the database's: connections, waiting statements
- **Logs:** `docker compose logs migrate --tail 50`; the last error names the migration and the statement
- **Depends on:** the database, the role `migrator`

## The job ends with an error

**Alert:** a release stops at `migrate`, or CI's check of the stack does.

**Impact:** nobody notices, as long as the version before is running: every migration also fits that one. The release waits.

### First checks

1. `docker compose logs migrate --tail 50`. Which of the causes below is it?
2. Is anybody waiting? This shows who holds whom up:

   ```bash
   docker compose exec -T postgres psql -U monitor -d app -c "select pid, pg_blocking_pids(pid) as waits_for, state, now() - xact_start as since, left(query, 80) as query from pg_stat_activity where datname = 'app' and state <> 'idle' order by xact_start"
   ```

   Queries can hold what people typed. Do not copy them into a ticket.

3. How far did it get? `docker compose exec -T postgres psql -U postgres -d app -c "select * from alembic_version"` against the newest migration of the release. The same number as before means that nothing has changed: a migration is one transaction, whole or not at all.

### What to do

- **`canceling statement due to lock timeout`:** a table was in use, and the job gave up quickly, so that people did not have to wait behind it. Start the job again: `docker compose --profile app up -d --wait`. When it happens three times, look in the list above for the transaction that has been open for minutes.
  End that one, if it is a forgotten one: `select pg_terminate_backend(<pid>)`.
- **It waits and says nothing:** another deploy is migrating and holds the lock that lets them take turns. Let it finish. When no other is running, a lost connection still holds it: `select pid from pg_locks where locktype = 'advisory' and granted`.
- **The data does not fit** (a value is missing, a duplicate stands in the way of a unique index): the old version may have written it a minute ago. A new commit that first cleans the data and then tightens the rule; never a clean-up by hand that no file remembers.
- **`permission denied`:** something belongs to another role than `migrator`, mostly because somebody made it by hand. A new migration cannot mend that. Give it to `migrator` (`alter table … owner to migrator`), and write down who made it.
- **An index that was built `concurrently`** cannot be part of a transaction. When it breaks off, a broken index stays: `select indexrelid::regclass from pg_index where not indisvalid`. The next migration drops it and builds it again.
- **The disk is full:** make room first. Never delete files in the database's folder.

**Forward, never by hand.** The mend is a new commit with a corrected or a further migration, through the same checks as each change. Nobody changes the live tables or the number in `alembic_version` themselves: the next migration would meet a database that no file describes. Going back to an older version of the app is
in [release.md](release.md); it leaves the database as it is. A restore is the last way of all, because it loses everything since the copy: [backup-and-restore.md](backup-and-restore.md), and the owner decides.

### When it is over

`migrate` ended with 0, `/readyz` says `ready`, and a test holds the case that failed: with the data that was in the way, on the version before.
