# Going live: from the local stack to the people who use it

Read when the last milestone is planned (K5), by the integrator and by whoever writes the features of that part. The agents that build it later do not have this file, so what applies here becomes features with criteria, slices, and rows in `owner-actions.md`.

It is for a product with a server. A **library or a tool** goes live with its first public package (npm, PyPI, an app store, a release with files): the way back is the version before, still there to install.
A **static page** goes to a host for files: [../landing-page/hosting.md](../landing-page/hosting.md).

- [What the owner does, and when](#what-the-owner-does-and-when)
- [What the host must offer](#what-the-host-must-offer)
- [The first deployment](#the-first-deployment)
- [Every release after it](#every-release-after-it)
- [Sign-in on a real server](#sign-in-on-a-real-server)
- [Feature switches](#feature-switches)
- [Infrastructure as code](#infrastructure-as-code)
- [The gate](#the-gate)

## What the owner does, and when

Accounts, a domain, money and keys belong to the owner. An agent prepares each step so that it takes minutes, and opens, buys or signs nothing. Each is a row in `owner-actions.md`. Two kinds stand under "Now" long before this milestone: what an office takes weeks for, and what somebody else could take first.

| The owner's step | When | What the agents prepare |
|---|---|---|
| Choose the host | When this milestone begins | Two or three that fit, with the price for each month, what the owner has to look after there, and how one leaves again |
| The domain | Early, when the name is settled | The list of entries, one line each, and what already hangs on that domain. A wrong change can cost the owner their email |
| Payment, app stores, a sender of text messages | Early: approval takes weeks | The texts and addresses they ask for |
| An email service | Before the first real email | SPF, DKIM and DMARC as entries to copy, and a first message to two large providers that arrives and is not taken for spam |
| Keys | When the host is there | The name of each, where to get it, and the command or page where it goes in. A key goes from the owner into the secret store, never through a chat or a file |
| Privacy notice, contracts with those who process data, terms | Before the first stranger's data | `docs/data-map.md`, as the basis for somebody who knows the law |
| A limit on costs, with an alarm before it | The day the account opens | The number, from the prices and the expected use |
| Who is told when something breaks, and who is next | Before the gate | One alarm that really went off and reached them |

**`compose.yaml` is the local stack and never goes live.** Its sign-in runs in development mode with a person whose password is known, its store and its mail catcher are stand-ins, and its ports expect nobody else on the machine.

## What the host must offer

| It has to | Because |
|---|---|
| Run a container named by its digest | A tag can point to something else tomorrow. What was tested is what runs |
| Run one job to its end before the new version starts | The database changes first |
| Ask a health address, send people only where the answer is good, and run two versions side by side for a minute | Otherwise each release is a gap |
| Send the stop signal and wait | Work that was begun is finished |
| Keep secrets outside the image and the repository, and give them as variables or files | One image for all places |
| Look after TLS certificates by itself | They end when nobody thinks of them |
| Pass on logs, traces and metrics over OTLP | [observability.md](observability.md) |

A machine with Docker is enough, and so is nearly every service that runs containers. Take the database as a service unless somebody wants to look after one: its copies, updates and full disks are the part that wakes people.

- **One machine with Docker.** A Compose file of its own, in its own folder under `infra/`: only `image:`, never `build:`; a proxy in front that holds ports 80 and 443 and fetches the certificates; our services without a port on the machine, so that two versions fit beside each other; no
  stand-ins. Then `release.mjs` works as it is.
- **A service with its own command line or API.** Only `infra/docker/release-host.mjs` is written anew; its first lines say which four functions. The refusals, the order, the watching and the way back stay, and so do their tests; `release-host.test.mjs` goes with the old file.

**A second place for trying out (staging)** costs money, a set of secrets and care, and is worth it when customers must accept a version first, when an outside service can only be tried on a public address, or when several people release. Otherwise the local stack, a rehearsed way back and
[switches](#feature-switches) do the same. It never holds real people's data.

## The first deployment

In this order, because each step proves the next one can be trusted:

1. **The way back, on the local stack**: a second version, back, forward, and a broken version that returns by itself. The commands are in the project's `docs/runbooks/release.md`.
2. **The empty product on the host**: database, secrets, sign-in, domain, certificate. New secrets, none from anybody's `.env`; the app reaches the database as a role that may not change its structure. `check-live.mjs` is green.
3. **Every test that ran against a stand-in, against the real service** (marked `cloud`), with accounts made for it and cleaned up after. What differs becomes a defect or a line in the adapter.
4. **The way back on the host**, while nobody is there yet. The next time may be an emergency.
5. **A restore** of a real backup into an empty place ([docker.md](docker.md#backups-and-the-restore-drill)).
6. **Load**, once and by hand, never in CI: a few times the people the vision expects at once, with the limits taken from what was promised. It costs money and can look like an attack, so tell the host first when its rules ask for that.
7. **The first few people**, then the rest.

## Every release after it

A release is a set of digests that CI built, scanned and signed once; it is passed on, never built again, and an image without our signature is refused. `infra/docker/release.mjs` holds the order and goes back by itself; the steps for a person are in the runbook. To decide in the plan:

- **Who says yes.** The owner, or somebody they name, for each release. With GitHub this can be an environment with a required reviewer; in a private repository that needs GitHub Enterprise ([plans](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments), looked up 2026-12-25). Without it a person starts the workflow or the
  command, and that is the yes. One release at a time: in a workflow, a `concurrency` group that does not cancel.
- **Where the images are.** CI publishes and signs them only after the owner has turned it on ([github.md](github.md#images-and-releases)), and from then on each image when its files change. So the first release needs one push that builds them all: a change of a workflow does. Without GitHub whatever builds them pushes each to a registry as `<registry>/<owner>/<repository>-<image>:sha-<commit>` and signs it with a key of your own
  (`images.release.signer` in `docker.ci.json`).
- **The version before must work on the new database**, or there is no way back. So a migration adds first and removes in a later release, alone, when nobody wants to go back past it. Prove it: check out the commit that serves now, apply the new commit's migrations, and run the *old* commit's integration
  tests as the role the app uses. It belongs into CI for each change of a migration as soon as the product is live.
- **The page of the version before is still open** in people's browsers, for days. The API goes on answering it, and a page whose next script is gone loads itself again once and keeps what was typed.
- **What people installed** (a command line, an app) sends its version from the first release on. The server knows the oldest one it still serves and says in words what to do. Versions already out cannot learn that later.
- **The API's version** (`info.version`) becomes 1.0.0 before the first user. Until then the check of its document only notes what would break a client; from then on it refuses.
- **After the switch** `check-live.mjs` runs every few minutes, from another machine than the product's, because all other signals fall silent together with it. It also warns before a certificate ends.

## Sign-in on a real server

- **On the same site as the app**: `auth.example.com` beside `app.example.com`. Safari and Firefox withhold the cookie of another site inside a frame, and with tokens kept in memory every reload would then sign people out.
- Many products are better off with sign-in as a service. The app speaks OpenID Connect, so only settings change.

When you run Keycloak yourselves:

- An image of its own with the `build` step inside, started with `start --optimized`. `start-dev`, which the local stack uses, has insecure defaults ([containers](https://www.keycloak.org/server/containers)).
- Its real host name, TLS, and the proxy's headers trusted from the proxy only. The administration is not reachable from the internet.
- `app-users-0.json`, the local person, is not in the image and not in the realm. Look for `dev@example.test` before the gate.
- The first administrator is temporary: make one for each real person with a second factor, then delete it ([how](https://www.keycloak.org/server/bootstrap-admin-recovery)).
- A real email service, tried with "forgot password".
- **A change of `app-realm.json` never reaches a realm that exists**: the import is skipped ([import](https://www.keycloak.org/server/importExport)). Each later change is applied by a script or by hand, on every server, and the file is changed with it. Write down who did what and when.
- Its database is in the backup, or a restore brings the data back and nobody who may see it.

## Feature switches

Plan them for what is risky, not for everything: each doubles the states to test.

- Something risky goes out switched off, then on for a few people, then for all. Switching it off is the first line of its runbook, because that is quicker than any way back.
- All stand in one list, each with what it does, its owner, an end date and its value in each environment. A guard test turns red when a date has passed: then the switch goes, or somebody gives a reason.
- Both states are tested. A switch never replaces the check of a right: what is only hidden can still be called.

## Infrastructure as code

Worth it as soon as the host has an API and there is more than one thing to create; for a single machine, a script and a page that says how it was set up are enough. Then:

- the state is kept away from the repository, encrypted and locked while somebody changes it: it holds secrets;
- the versions of the tool and its providers are fixed, format and validation run in CI, and a scanner looks for open doors;
- the plan is shown in the pull request and read by a person; only an approved one is applied. Nothing is changed by hand, or the next plan takes it back;
- what holds data is protected against deletion, so that no plan can remove the database.

## The gate

The milestone ends with a `releaseGate`. Each point needs evidence, and the owner signs. Take out what this product does not have:

- [ ] Every scenario of the plan ran on the real address, on the whole matrix, and every `cloud` test against the real service
- [ ] `check-live.mjs` is green and runs on a timer; it was seen to raise an alarm
- [ ] An unsigned image was refused (`release.mjs check --control`)
- [ ] The way back was rehearsed on this host, with its time in the runbook
- [ ] A broken version came back by itself, on the local stack
- [ ] A backup was restored into an empty place, within the time the owner chose (`restore.mjs --test`), the schedule runs, and `backup.mjs --check` wakes somebody
- [ ] An alarm reached the person who has to act, and there is a next one
- [ ] No stand-in, no local person and no secret of the local stack is on the server
- [ ] The load test held the promised limits, and the cost alarm is set
- [ ] No row of the security register (`docs/security/README.md`) is partial or owed without the owner's yes
- [ ] An account can be deleted and its data taken out; the privacy notice says what `docs/data-map.md` says
- [ ] People know where to ask, and where to see that something is broken, on a page that does not fall together with the product
- [ ] Somebody who did not write the runbooks for release, restore and sign-in has followed them once
