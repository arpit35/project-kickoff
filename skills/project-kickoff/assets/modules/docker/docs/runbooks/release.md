# Releasing, and going back

`infra/docker/release.mjs` puts a version on the host and brings the one before back when something is wrong. A version is the digest of each image: CI built, scanned and signed it once, and it is never built again.
While a release runs, people notice nothing, or for some seconds an error where a service holds a port of the machine itself.

- **Dashboard:** the product's own: errors, response times and restarts, looked at from the moment of the switch
- **Logs:** what the script prints, each line with its time. When a container never becomes ready, its last lines are there too
- **Depends on:** the host's Docker, the registry, cosign, the database. The way back needs only the host's Docker

| It ends with | What is true now                                                                   | What to do                                                           |
| ------------ | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| 0            | The new version serves, and was watched                                            | "After" below                                                        |
| 1            | It was refused. Nothing has changed                                                | Read the reason; never work around it                                |
| 2            | The command or a setting is wrong. Nothing has changed                             | `--help`                                                             |
| 3            | It failed, and the version before serves                                           | Nobody is waiting for you. Find the cause, then release a new commit |
| 4            | It failed, and the way back too, or there was none; or the script itself broke off | [Stuck](#stuck), now                                                 |

## Before

1. **Where it runs from.** A clone with its whole history, Docker that speaks to the host in this one terminal (`export DOCKER_CONTEXT=<host>`, in PowerShell `$env:DOCKER_CONTEXT = '<host>'`), cosign, and a sign-in to the registry that may only read. Which Compose file, branch and address are meant stands
   under `images.release` in `research/delivery/steps/docker.ci.json`. Not `docker context use <host>`: that stays after the release, and the next `docker compose down` meant for your own stack ends the product.
2. **CI is green for this commit**, and the person who approves releases said yes to it.
3. **Does its migration take something away** that the version now serving still uses (a column, a table, a value)? Then read [When there is no way back](#when-there-is-no-way-back) first.
4. **There is a backup from today** (`node infra/docker/backup/backup.mjs --check`), and a way back was rehearsed since the host or the Compose file last changed.
5. **Nobody else is releasing.** Two at once undo each other. The script notices it, but only after the switch.
6. Ask what would change. It looks at every image and signature, and changes nothing:

   ```bash
   node infra/docker/release.mjs check --to <commit> --control <name>@sha256:<digest>
   ```

   `--control` is an image that we never signed, for example Postgres as `compose.yaml` names it. It has to be refused; when it is not, the check of signatures lets anything through, and its yes about our own images is worth nothing.

## The release

```bash
node infra/docker/release.mjs release --to <commit> --url https://<the product's address>
```

It migrates the database, starts the new version, waits until it is ready, switches, watches it for two minutes from inside and outside, and removes the old one. Let it finish. Ctrl+C counts as a failed release: the version before comes back. A second Ctrl+C ends the script
where it is, and then two versions can serve side by side, or the new one stands there without having started: `rollback`, or the same release once more, leaves one of them.

**Only a secret or a setting changed?** A container keeps the values it started with, and the version that serves is otherwise left alone. So name its commit once more, with `--again`:

```bash
node infra/docker/release.mjs release --to <the commit that serves> --again
```

## After

1. `node infra/docker/check-live.mjs --url https://<the product's address>` says that all is well.
2. Do the one thing people come for, once, with the account made for this.
3. Look at the dashboard after ten minutes and again after an hour. A leak or a slow query does not show in two minutes.
4. Tell the people who wait for it, and write the date and the commit where releases are noted.

## Going back

**Alert:** errors or slow answers that began with a release, or a report that something people had is gone.

**Impact:** whoever uses what broke. Data that the new version wrote stays; the version before may not show it.

1. Does the new part have a switch? Switch it off. That takes seconds and leaves everything else of the release in place.
2. Otherwise go back first, and look for the cause afterwards:

   ```bash
   node infra/docker/release.mjs rollback                  # to what the newest release replaced
   node infra/docker/release.mjs rollback --to <commit>    # to an older version; its images and signatures are checked again
   ```

   The database stays as it is. That is why every migration must also fit the version before.

3. Look with `check-live.mjs` and with your own eyes, then write down what happened ([incident template](incident-template.md)).

## When there is no way back

After a migration that removed something, the version before meets a database it does not know. So such a migration ("contract") goes out alone: in a release that changes nothing else, and only when nobody wants to go back past the version that stopped using the old part.

```bash
node infra/docker/release.mjs release --to <commit> --no-way-back
```

Make a backup right before it (`node infra/docker/backup/backup.mjs`). The script then remembers this commit as the oldest one to go back to, and refuses what lies before it. When this release fails, the answer is a new release that mends it. Restoring the backup ([backup-and-restore.md](backup-and-restore.md)) loses everything written since; that is the owner's decision.

## Stuck

**Impact:** probably nobody can use the product. Tell people first, in one sentence, then go on.

1. What is there? `docker compose --profile '*' -f <file> ps --all`, and for a container `docker logs --tail 50 <name>`.
2. What was there before? The containers say it themselves: `docker inspect --format '{{json .Config.Labels}}' <name>` shows `release.commit`, and in `release.previous` the version it replaced.
3. Then the first of these that fits:
   - **The old container still exists, stopped:** `docker start <name>`; when it is healthy, `docker rm --force <the new one>`.
   - **It is gone:** `rollback --to <the last good commit>`.
   - **A new value in the secret store is wrong:** put the old one back, then the same release with `--again`.
   - **The disk is full, or the database does not answer:** neither version can start. Mend that first, then `rollback`.
   - **The migration failed under `--no-way-back`:** look into the database before you start anything. A migration that ran in one transaction left nothing behind, and the version before goes on serving.
   - **The migration went through and cannot go back:** a new release with the smallest fix.
4. When you do not know after a quarter of an hour, stop changing things and ask the next person on the list.

**When it is over:** `check-live.mjs` is green, the incident is written down, and the way back is rehearsed again, because it was the part that failed.

## The rehearsal

A way back that was never used is a hope. Rehearse it on the local stack in every milestone that changes the Compose file or an image, and on the real host before the first people come and after each change of the host:

```bash
node infra/docker/release.mjs rehearse      # back to the version before and forward again, with the time it took
```

It needs one release that was made with the script. On the local stack, images built here will do; they are allowed nowhere else:

```bash
docker image inspect --format '{{.Id}}' <image>                                 # sha256:<id> of a second build
node infra/docker/release.mjs release --local --image api=sha256:<id>           # must end with 0
node infra/docker/release.mjs rehearse                                          # must end with 0
node infra/docker/release.mjs release --local --image api=sha256:<broken id>    # must end with 3, and the old one serves
```

The broken image is one that starts and never gets ready, for example the same code with a wrong name of its database.

| Date | Where | From and to | The way back took | Who |
| ---- | ----- | ----------- | ----------------- | --- |
