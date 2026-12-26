# Database and cache

Postgres holds everything that people made. Without it nothing works, sign-in neither. Valkey holds the queue of jobs and the limits; the product goes on without it, but later work waits.

- **Dashboard:** "Infrastructure", in Grafana
- **Logs:** `docker compose logs --tail 100 postgres`. Statements over half a second are written there, without their values
- **Depends on:** the disk

Look with the role that can change nothing. Only what is marked with **changes something** needs the administrator (`-U postgres`):

```bash
docker compose exec postgres psql -U monitor -d app
```

## DatabaseConnectionsHigh

**Alert:** more than 80% of the connections that the database allows are taken, for ten minutes.

**Impact:** none yet. At 100% requests fail, nobody can sign in, and no migration can start.

### First checks

1. Who holds them?

   ```sql
   select usename, application_name, state, count(*) from pg_stat_activity group by 1, 2, 3 order by 4 desc;
   ```

2. Many *active*: statements take long or wait for each other: [A statement blocks the others](#a-statement-blocks-the-others), [Slow statements](#slow-statements).
3. Many *idle in transaction*: code that keeps a transaction open while it does something else, for example while it calls another service. The role `app` ends them after 30 seconds, so this is happening again and again.
4. Many *idle*: the pools together are larger than the server. Instances × size of the pool, for the API and each worker, has to stay below `show max_connections`, with room for a release, during which the old and the new version run side by side.

### What to do

- **It came with a release:** go back: `docs/runbooks/release.md`, "Going back".
- **Too many instances or too large a pool:** make the pool smaller. That is quick, and more connections do not make a database faster.
- **The server is really too small:** raise `max_connections` in `compose.yaml` together with `POSTGRES_MEMORY`. That needs a restart of the database.

## A statement blocks the others

**What shows it:** some requests hang and then fail, others are fast. Often it began with a migration or with a statement somebody ran by hand.

1. Who waits, and for whom?

   ```sql
   select pid, pg_blocking_pids(pid) as waits_for, now() - query_start as since, left(query, 100) as query
   from pg_stat_activity where cardinality(pg_blocking_pids(pid)) > 0 order by since desc;
   ```

2. Who is at the end of that chain? Often it does nothing at all (*idle in transaction*):

   ```sql
   select pid, usename, application_name, state, now() - xact_start as open_for, left(query, 100) as query
   from pg_stat_activity where pid = <the number in waits_for>;
   ```

3. **Changes something:** end it, first gently. What it had not finished is undone, and nothing else. Never do this to a migration before you have read what it was doing.

   ```sql
   select pg_cancel_backend(<pid>);      -- ends the statement
   select pg_terminate_backend(<pid>);   -- ends the connection, when the first one did not help
   ```

Then find out who opened it. A lock that comes back every day is a defect.

## Slow statements

1. Which ones cost the most time in sum? These are worth it, not the slowest single one:

   ```sql
   select queryid, calls, round(mean_exec_time) as ms, round(total_exec_time / 1000) as seconds_in_all, left(query, 100) as query
   from pg_stat_statements order by total_exec_time desc limit 10;
   ```

2. Run it once with `explain (analyze, buffers)` before it, on a copy with as much data as the real one. *Seq Scan* over many rows where few come back: an index is missing. Many thousand calls: the code asks once for each row.
3. The index goes into a migration, made with `create index concurrently`, so that nobody waits while it grows.

## The disk is full

**What shows it:** `No space left on device` in the log. Postgres stops, rather than lose something.

1. How full is it, and what takes the room?

   ```bash
   docker compose exec postgres df -h /var/lib/postgresql
   docker system df
   ```

   ```sql
   select relname, pg_size_pretty(pg_total_relation_size(oid)) from pg_class where relkind = 'r' order by pg_total_relation_size(oid) desc limit 10;
   ```

2. First give it room: make the volume larger, or delete something else on that disk. Old versions of our images: `docker image ls --digests`, then `docker image rm <name>@<digest>`, and keep the two newest. Not `docker image prune`: a released version has a digest and no tag, so to Docker the one you may want to go back to is rubbish.
3. **Never delete a file in the database's folder.** What looks like a log there (`pg_wal`) is the data itself.
4. When it runs again: does the largest table hold what nobody needs any more? Then the product needs a rule for how long it keeps it, and a job that follows it. Deleted rows give their room back for new ones, not to the disk.

## CacheMemoryHigh

**Alert:** the cache uses more than 80% of what it may, for ten minutes.

**Impact:** none yet. A full one refuses to write rather than forget a job, so new jobs are refused, and what depends on them does not happen.

### First checks

1. Do the workers run? A queue that nobody empties is the most common reason: `docker compose ps --all`.
2. What is in it? The first line shows how many keys never end (`keys` minus `expires`), the second the largest ones. Both only read:

   ```bash
   docker compose exec valkey valkey-cli info keyspace
   docker compose exec valkey valkey-cli --bigkeys
   ```

### What to do

- **The queue is long:** start the workers, or more of them. It empties itself.
- **Keys that never end:** a cache entry without an end is a defect of the code that writes it.
- **It is really needed:** raise `VALKEY_MAX_DATA`, and `VALKEY_MEMORY` to twice as much.
- **Never `flushall`.** It deletes the waiting jobs too, and nobody knows afterwards which ones those were.

## When it is over

The alert has resolved, and the numbers on the dashboard have stayed down for an hour. If something had to be ended or deleted by hand, write down what and why ([incident template](incident-template.md)).
