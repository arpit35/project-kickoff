# Choosing the stack and the UI tools

Read in K4 (the stack is a decision) and K6 (it is set up). The research has had its say by then: the technology track in `research/research_notes/` tells you what the product
needs, and this file tells you what to use unless something there speaks against it.

- [How to decide](#how-to-decide)
- [The default stack, and why](#the-default-stack-and-why)
- [When the default does not fit](#when-the-default-does-not-fit)
- [A part that has no module](#a-part-that-has-no-module)
- [Versions come from live sources](#versions-come-from-live-sources)
- [Licences](#licences)
- [Any cloud: ports and adapters](#any-cloud-ports-and-adapters)
- [Repository layout](#repository-layout)
- [API first, and parity as an option](#api-first-and-parity-as-an-option)
- [UI skills and MCP servers](#ui-skills-and-mcp-servers)
- [Before you install a third-party skill or server](#before-you-install-a-third-party-skill-or-server)
- [Setting it up in K6](#setting-it-up-in-k6)

## How to decide

1. **What already exists wins.** In an existing repository, or for a team with a language they know, keep it. A rewrite is a product decision, not a set-up step.
2. **Let the product's hardest requirement choose, not fashion.** Ask the vision brief:
   - Where does it run: browser, phone, desktop, terminal, inside someone else's program?
   - Does it need accounts, shared data or a server at all? Many tools do not.
   - What is the hardest thing it does: live collaboration, heavy computation, large files, offline work, search, money?
   - Is there a library that does this hard thing far better in one language?
   - Must it be self-hosted, stay in one country, or fit a budget?
   - Who maintains it afterwards?
3. **Everything else is boring on purpose.** Agents write better code for tools with many years of public examples and good types, and a boring part rarely blocks a slice.
4. **As few parts as possible.** Each service costs memory on a laptop, an upgrade path and a runbook. Start with the database, and add a cache or a queue in the slice that needs it.

Each choice that is not obvious becomes an entry in `decisions.json`, with real options and one recommendation. Compare them on the same points:

| Point | What counts as evidence |
|---|---|
| Fits the hardest requirement | A note of the technology track, or a spike in `research/spikes/` with numbers |
| Alive | Release dates, open security issues, more than one maintainer |
| Agents can work with it | Types, documentation, a test story without a paid service |
| Runs locally | In a container or as a stand-in, without an account |
| Licence and price | The licence file and the price page, with the date you read them |
| Cost of leaving | What has to be rewritten if it is dropped |

A **spike** (a throwaway program that answers one question) is worth it only when a wrong guess would change the plan: "does this library handle 10,000 rows in the browser". Write the answer down and throw the code away.

## The default stack, and why

For a web product with accounts and a server. It is the set this way of working was proven with, and a default, not a rule: use a row when the project has that layer and neither the research nor the owner says anything against it.
No tool in the project assumes any of it.

| Layer | Default | Why | Choose another when |
|---|---|---|---|
| Web app | React, strict TypeScript, Vite | The largest pool of examples; strict types catch what agents get wrong; quick builds; a static bundle that any server can deliver | Public pages must be found by search engines and change all the time: a framework that renders on the server |
| Styling and components | Tailwind CSS, shadcn/ui | Design tokens in one file; the component source lives in the repository, so it can follow the design | The team has a component library already |
| Server data, client state | TanStack Query, Zustand | They separate two problems that are usually mixed up; both are small | Little state: Query and `useState` are enough |
| App checks | ESLint with typescript-eslint, Prettier | The rules know TypeScript and React's hooks, so an effect that forgets a dependency is found; nobody talks about line breaks | The repository has another pair already |
| App tests | Vitest, Testing Library, Playwright with axe | One runner that shares the build; real browsers for layout, accessibility and pictures | |
| API | FastAPI with Pydantic, Python | The OpenAPI contract comes from the types; first choice for data and AI work | One language is worth more: a TypeScript API. Very many open connections: Go |
| Database | Postgres, SQLAlchemy, Alembic | One store for relations, documents, search and queues at small scale | Data on one device: SQLite |
| Cache, limits, queue transport | Valkey, through the Redis protocol | Open licence, and every host offers something that speaks it | Not needed yet: leave it out |
| Files | S3-compatible storage with signed URLs | Bytes never pass through the API, and every cloud speaks the protocol | Small files only: the database |
| Sign-in | OpenID Connect; Keycloak on the local stack | The app knows a standard, not a provider | One small team: a hosted provider that speaks the same standard |
| Telemetry | OpenTelemetry over OTLP; Grafana's open stack locally | The backend can change without touching the code | A library or a CLI: none |
| Command-line programs people download | Go | One file, no runtime to install, builds for every system | The users have Python or Node anyway |
| Packages | pnpm, uv | Strict, quick, with real lockfiles | |
| Containers | Docker Compose | The same services on every machine and in CI | Nothing to run |

"Strict" is part of the choice: the strictest compiler and linter settings from the first commit. Turning them on later is a slice of its own that nobody plans.

## When the default does not fit

These are examples of how to think, not a list to pick from. Name the layers that this product really has, and take the modules that fit them.

| The product is | Start from | Leave out | Modules that may fit |
|---|---|---|---|
| A static site or a blog | A static site generator and plain HTML/CSS with little script | API, database, sign-in | `github`, `site` |
| A web app without accounts | The web part alone; data in the browser's own storage with a versioned format | Backend, until sharing or accounts are planned | `frontend-react`, `github` |
| A shop, a booking or a content product | An established platform or framework with its extensions. Building a checkout again is rarely the point | Most of the default | `github`, by need `docker` |
| A mobile app | React Native with Expo when the team knows React; native when the platform's own features are the product. Its checks need [other runners](github.md#phone-apps) | The web app, unless both are wanted | `backend-python`, `github` |
| A desktop app | Tauri (small, uses the system's web view) or Electron (the same browser everywhere) around the web part | Usually the server | `frontend-react`, `github` |
| A command-line tool | Go or Rust for a single file to download; Python or Node when its users have them | UI, containers, observability | `github` |
| A library | The language of its users; a small public API, documented examples that run as tests, semantic versions | All services | `github` |
| A data pipeline or ML work | Python with uv, plain functions, Parquet, an orchestrator only when jobs depend on each other | The web app, unless people must look at results | `backend-python`, `docker`, `observability` |
| A game | The engine the team knows, or the one the research found for this kind of game and its target devices. Large binary files go into Git LFS from the first commit, builds for each store are part of CI, and tests play scenes without a screen | The web app, containers; a server until players share something | `github` |
| Firmware or another device | The toolchain and the language that the chip's maker supports, with the logic apart from the hardware, so that it is tested on a computer. A real board is an owner action, like a key | UI, containers, most of the default | `github` |
| An extension or plugin | What the host demands. Its store's rules are a requirement and belong in the research | Most of the default | `github` |

`base` alone is a complete way of working: slices, milestones and records do not depend on a language, a host for the code or a container.
The folder names of the modules are a default too. Rename them before the first slice, and with them every place that a search for the old name finds: `plan.folders` in `delivery.config.json`, the module's files in `research/delivery/steps/`, the containers, `.vscode/`, scripts in the folder itself, and ADR 0001.

## A part that has no module

The app is in Svelte, the service in Go, the product is a Swift app or a Terraform provider: the stack agent writes that part's `CLAUDE.md` itself, in the folder of the part.

1. **Take the headings, not the content**, of the nearest module's file: stack, structure, code, errors, state or data, interfaces to other parts, configuration, telemetry, testing, commands. Leave out a heading when the part has no such thing.
2. **Fill each from three sources**, in this order: the decisions and the research notes of this project; the official style guide and the current documentation of the language and the framework; what an existing code base already does.
3. **Write only rules that change what an agent would do.** "Write clean code" changes nothing. "Return errors, never panic outside `main`" does. Give the reason in a clause.
4. **Carry over what holds in any language**: strictest checks from the first commit, parsing at the boundary, one place that reads the configuration, designed error states, ports and adapters for outside services, tests against the real thing in a container
   where there is one, generated contracts, no personal data in logs. **For a server** go through the headings API, Database, Jobs, Other services and Observability of the Python module's file (`assets/modules/backend-python/backend/CLAUDE.md.tmpl`), and take over every rule that names no Python tool: who may call each route, one form of error with an id that leads to the log line,
   keys for requests that are sent twice, deadlines, how money and time are written, a closed list of the fields in a log.
5. **Name the tools for each check** (types, lint, format, unit tests, coverage, end-to-end tests, build), and put their commands into `research/delivery/steps/<name>.json`, and for CI into `<name>.ci.json` beside it.
   The modules bring such files; this part has none until the agent writes them, and without them every check is green because it checks nothing. When a language has no tool for one of them, leave the step out and say so in ADR 0002, and for a language that no scanner reads in `notScanned` of `delivery.config.json`.
6. Keep it within the budget of a nested file (150 lines), because every agent in that part reads it every time.

**Code that several parts share** (`packages/`, `shared/`) gets a file of its own too, a short one: a changed export is changed in every place that uses it, in the same slice, and the types of all users are checked; a fault in it is mended there, with its test there, and not in the part that noticed it; nothing in it imports a part; what comes in has two users
today, not one and an idea.

The first slice proves the file: what its implementer and validator had to guess is added, what nobody needed is deleted.

## Versions come from live sources

**Never write a version from memory.** Your knowledge has an end date, and a version that sounds right may be old, insecure or invented. Look each one up on the day of the set-up and note the source and date in the stack's ADR.

| What | Where |
|---|---|
| npm packages | `npm view <name> version engines peerDependencies license time.modified` |
| Python packages | `https://pypi.org/pypi/<name>/json` (`info.version`, `info.requires_python`, `info.license_expression`) |
| Languages, databases, systems | `https://endoflife.date/<product>` and the project's own release page |
| Container images | The registry's tag page; the digest with `docker buildx imagetools inspect <image>:<tag>` |
| GitHub Actions | `gh api repos/<owner>/<repo>/releases/latest --jq .tag_name`, then `gh api repos/<owner>/<repo>/commits/<tag> --jq .sha` |

Then choose:

- **The newest stable line that has support left**, and for runtimes the one with long-term support. Not a release candidate, not a major that is a few days old.
- **Check the pairs.** Most trouble comes from two right versions that do not work together: the TypeScript major and the linter's parser, the framework and its component library, the database and its driver,
  the test runner and the browser image. Read the peer dependencies, install once, run every check once.
- **Wait a few days before taking a release** (pnpm and uv have a setting for it, Renovate too), because a compromised package is usually found in its first days. Security fixes do not wait.
- **Pin**: the exact runtime, its patch version too, in the file and the folder where the package manager looks for it (`.nvmrc`; `.python-version` in the uv project's own folder, because uv looks in none above it), with a check that holds the images to it, the package manager (`packageManager`), a committed lockfile in each project, images by tag and digest, actions by commit. Then CI, containers and laptops run the same thing.
- **Name one place for each pin**, and let an update bot open the pull requests ([github.md](github.md)).

## Licences

Read the licence of every package, image, font, icon set, data set and skill before it goes on the approved list; the registry's field is a hint, the file in the repository decides.

- **Fine in general:** MIT, BSD, Apache-2.0, ISC, PostgreSQL, and OFL for fonts. Keep the notice.
- **Look closer:** MPL and LGPL (changes to the library itself stay open), GPL and AGPL (fine as a separate service you run unchanged, usually not inside a product you sell; Grafana's servers are AGPL), source-available licences
  such as BSL, SSPL and "community" editions (they may forbid what you plan), and "non-commercial" data, models and fonts.
- **No licence means no permission**, also for a repository that everyone copies from.
- A change of licence is a reason to have an alternative in the ADR. Doubt goes to the owner with the exact clause; an agent does not give legal advice.

## Any cloud: ports and adapters

The product is built and tested on the local stack, and the owner picks the cloud before the go-live milestone, which comes last ([going-live.md](going-live.md)). That works only when no code knows a provider:

- **Talk to protocols**: containers, Postgres, the Redis protocol, S3, OpenID Connect, SMTP, OTLP. Every serious host offers each of them.
- **Everything else goes behind a port**: a small interface in the product's own words ("send this message", "wrap this key"), with one adapter for the local stand-in and one for the real service, chosen by settings.
  A provider's SDK is imported in its adapter and nowhere else. A lint rule or a guard test holds that.
- **Test against both.** The same integration tests run on the stand-in every day and, marked `cloud`, on the real service at go-live.
- **Secrets arrive as environment variables or mounted files**, whichever store fills them.

The price is one thin layer for each outside service. The gain: no slice ever waits for an account, and the bill can be negotiated. When the product is about one provider (a tool for its customers), drop this rule and write down why.

Local stand-ins are in [docker.md](docker.md).

## Repository layout

One repository, and in it standalone projects: each has its own manifest, lockfile and checks in its own folder, and the root holds none. The image files are together in `infra/docker/`. The template of ADR 0001 describes it.

- Why one repository: a slice changes the contract, both of its sides and the documents in one commit, and an agent sees all of it.
- Why no workspace at the root by default: each project installs, builds and ships alone, CI runs only what changed, and write sets for slices are simply folders.
- **One workspace is right when several parts in the same language share packages**, for example a contract that the app, the server and the site all import: one lockfile, one version of each package, and no copy to keep equal. The price: a change of the lockfile concerns every part. Then the installation is one step for all, each check names the root's `lockfile` and `manifest`
  (examples in the delivery tools' README, "Other stacks"), `versionFile` is the root's `.nvmrc`, and the packages that the landing page may use stand under `mayImport` in `site/boundaries.json`. Write the choice into ADR 0001 before the first installation.
- Name a folder after what it holds, for example `frontend/`, `backend/`, `shared/<package>/`, `infra/`, `site/`. Create it when its first slice comes.
- A single library or tool can stay at the root, where its language's tools expect it.
- Choose separate repositories when parts have different owners, visibility or release rhythms.
- An existing repository keeps its layout. Record it in ADR 0001 instead of moving files; a move is a decision with its own slice.

## API first, and parity as an option

**API first** is the default as soon as there is a server: the contract is designed before the screen, the web app is one client of it, clients are generated, and CI refuses a change that breaks one.

**When two languages share something**, for example a TypeScript interface and a Python server, it is written once:

- The shape of an API's answers is in the OpenAPI document. Any other shape that both read (a file format, a message, a settings file) is one JSON Schema; the types of both sides are generated from it and committed, and a check turns red when they are older than it.
- Generated code is less strict than the schema: one side takes `1` for `true`, the other does not. So one file of accepted and refused cases is read by the tests of both sides.
- A rule that really has to exist twice, such as a price shown at once and charged later, has one file of cases with their answers, and both sides must give them. Better is to have it once, on the server.
- A released version of a stored format is frozen. A check compares and asks for a new version, with a conversion, when something would no longer open.

**Parity** goes further: whatever a person can do in the UI can also be done through the public API, the command line and an AI assistant (an MCP server with a skill). Offer it when developers or assistants are among the users, or when the
research shows that the competitors' APIs lag behind their UI. How it is built:

- One registry of actions. Each has an ID, its input and output, who may do it, and its effect: it reads, writes, destroys, costs money or reaches somebody outside. Whether a person has to confirm, and the hints for an assistant, follow from the effect.
- What only changes the view, and what is left out on purpose, stands in the same list with its reason. A reason that is no longer true fails the test. An endpoint that comes later names its slice.
- The UI runs its actions through the registry, and the endpoint and the assistant's tool are generated from it or checked against it.
- A test fails when an action exists in one place and not in the others. Each action has an example that a test sends through every way in, and the results have to be the same.
- Actions that cost money or cannot be undone wait for a person's approval in the browser, whoever asks.
- An assistant gets a short list of tools and a search among the rest. A hundred tools fill its context before it has begun.

It costs something in every slice, so it is the owner's decision. Yes: it becomes a standing rule in `CLAUDE.md`, and the registry is in the first milestone, because adding it later touches every screen. No: API first is enough.

## UI skills and MCP servers

**One skill for each part, never mixed.** They have opposite aims: an app is used every day and should be calm and quick, a landing page is seen once and should be remembered. An agent with both in reach mixes them.

| | The app (`frontend/`) | The landing page (`site/`) |
|---|---|---|
| Skill | `ui-ux-pro-max` | `motionsites-web-builder` |
| Where it is installed | `.claude/skills/ui-ux-pro-max/`, by the `frontend-react` module | `site/.claude/skills/` only ([../landing-page/README.md](../landing-page/README.md)) |
| References | 21st.dev | 21st.dev |
| Rules | `docs/design/app-ui-rules.md` | `docs/design/site.md` |
| Slices | `uiTooling: "app"` | `uiTooling: "site"` |

A slice with UI in both parts is split. These tools are the default for web interfaces. The owner may choose others, and a native app or a terminal needs others anyway; what stays is one source of guidance for each part.
The parts and their folders are `plan.folders` in `delivery.config.json`, and `uiSkills` names the skill of each. When the page is the product itself (a booking page), there is one part with one skill: take the other key out of `plan.folders` and of `uiSkills`. Its areas are those of the page (what it shows, ordering, looking after it), not `SIT`.

**`ui-ux-pro-max`** is a searchable library of interface guidance (accessibility, forms, layout, charts, notes for each framework). It comes with this skill: a reviewed copy at a pinned commit, MIT licence, its `LICENSE` file beside it. It needs Python 3 and nothing
else, and it makes no network calls. Keep its bytes as they are (`.gitattributes` and the formatter's ignore file do that), keep the app's CSS build from scanning it (the frontend rules say how), and never run it with `--persist`.
A session in `site/` can still see it, because skills at the root count everywhere below, so `site/CLAUDE.md` and the briefs there say not to use it.

**21st.dev** is an MCP server with components and sections of real pages: `find` searches and fetches code, `show` puts options in front of the owner, `check` reviews UI code. It needs an account, so ask the owner first. Searching is free, fetching code is limited on the free plan, and `create` spends credits, so agents use only the three above.
When it is already connected in the owner's Claude, there is nothing to install. For the whole project, put this in `.mcp.json` at the root:

```json
{
  "mcpServers": {
    "21st": {
      "type": "http",
      "url": "https://21st.dev/api/mcp"
    }
  }
}
```

Each developer signs in once with `/mcp` in Claude Code; no key is needed. Where nobody can sign in, for example in a script, add `"headers": { "x-api-key": "${API_KEY_21ST}" }` and keep the key in the environment, never in the file.
Check the address and the sign-in against <https://21st.dev/mcp.md> on the day you add it; if that page has gone, look for "MCP" in their documentation. Without 21st.dev everything still works: the agents design from the skill and the design of record, and an agent definition that names its tools does no harm.

**Other servers and skills**: only for a job the plan really has (a documentation server for a fast-moving library, a design tool the owner uses). Each one adds text to every agent's context and one more party to trust.

## Before you install a third-party skill or server

A skill is instructions and scripts that run with the agent's permissions. Treat it like a dependency from a stranger. One agent does the review, and the owner says yes by name before anything is installed.

1. **Find the original.** Popular skills have copies with nearly the same name. Follow the link from the author's own site.
2. **Pin a full commit** and download that archive into an empty folder outside the project. Do not run its installer or its marketplace command: they fetch more than the one skill, and later something else.
3. **Read all of it**: `SKILL.md`, every reference, every script, the data. Look for network calls, `eval` and subprocesses, reads of the environment or the home folder, writes outside its own folder, invisible characters, and sentences that tell the
   agent to skip checks, hide something or send data.
4. **Check the licence**, and that it allows a copy in this repository. Media and examples often have another licence than the code.
5. **Copy only what is needed**, with the `LICENSE` file and a comment that names the source, the commit and each local change.
6. **Try it** without network and secrets, on a harmless query, and look at what it wrote to disk.
7. **Write down what clashes** with the project's own rules. `CLAUDE.md` wins, and the UI rules file says so.
8. **An update is a new review** of the difference, never an automatic pull.

An MCP server sees whatever is sent to it, so check besides who runs it, what it keeps, which rights its key has, and whether each of its tools only reads.

## Setting it up in K6

The briefs are in `../assets/prompts/foundation/`. Which ones run, and how many agents that takes, follows from the project: a library needs one agent for stack, rules and workflows together, a product with several parts may need the stack brief once
for each part. Leave out what does not apply. Never more than `maxAgents` at once, and every file has one writer:

- [`stack-and-tooling.md`](../assets/prompts/foundation/stack-and-tooling.md) comes first, because the others need its versions and folders.
- [`design-directions.md`](../assets/prompts/foundation/design-directions.md) can run beside it, when the product has a user interface.
- [`github-and-docker.md`](../assets/prompts/foundation/github-and-docker.md) follows the stack, when at least one of its modules was chosen.
- [`rules-and-docs.md`](../assets/prompts/foundation/rules-and-docs.md) comes last. It describes what is really there: versions, ports, workflows, folders.

- [`site.md`](../assets/prompts/foundation/site.md) is for a landing page, after the stack and beside any of the others. It alone writes in `site/`; the guide is [../landing-page/README.md](../landing-page/README.md).

Every agent ends with what the next one needs. You carry that over before you start the next, as K6 in `SKILL.md` says.

This phase writes rules, pins and configuration, not the product. The first running skeleton is the plan's first slice, built and validated like every other.
