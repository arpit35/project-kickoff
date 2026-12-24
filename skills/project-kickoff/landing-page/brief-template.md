# Briefs for the landing site

The work goes in this order: words, direction, build, each by an agent of its own. Words and direction are one-off prompts; in K6 they are saved in the project as `research/delivery/briefs/site-words.md` and `site-direction.md`, with what stands in `<…>` filled in. The build is normal slices, planned in K5, briefed by `make-brief.mjs` and validated like any other.

## 1. The words

> Fill in the copy worksheet for the landing page of <product>.
>
> Read `site/CLAUDE.md`, then the worksheet in `docs/design/site-copy.md`, then the sources that it lists. Do not search the web for new facts; a question the research cannot answer goes to part H.
>
> Fill in the worksheet where it is and write nothing else. Every factual sentence has its row in the claims table with a source. No invented customers, numbers, ratings or quotations, not as examples either. Mark what is true only after a later milestone.
>
> Write section by section, so that the file is useful when you are interrupted. If it exists, continue it. No git commands that change state, no other agents.
>
> Answer in at most fifteen lines: the headline you recommend and why, the one action, the weakest claim, the questions for the owner.

Then the owner reads the text, corrects it and approves it. The date goes under the worksheet.

## 2. The direction

For a landing page beside a product. When the page is the product itself, this prompt is not used or saved: `design-directions.md` of the foundation briefs leads, and its record is `docs/design/<name>/` ([README](README.md#when-the-page-is-the-product)).

> Make <how many, by how open the look still is> design directions for the landing page of <product>, so that the owner can choose one from pictures.
>
> Read `site/CLAUDE.md`, `docs/design/site.md`, the approved `docs/design/site-copy.md`, and the skill at `site/.claude/skills/motionsites-web-builder/SKILL.md` with `references/craft.md`. Use the 21st.dev `find` tool for references: one section a search, sections of real sites. Unlock code only for what you will use.
>
> For each direction build the hero and one more section with the approved words, the product's own tokens and real screenshots: `<folder outside site/src, for example site/.directions/a/index.html>`. These pages are thrown away afterwards. The directions differ in composition, type and the one signature moment, not only in colour.
>
> Take screenshots at the smallest and the largest size of the milestones' `matrix`, look at each one yourself, and fix what is broken before you show it. Everything `site/CLAUDE.md` says about hosts, claims and contrast holds here too.
>
> Write only in that folder. No package installs, no git commands that change state, no other agents.
>
> Answer with, for each direction: a name, one sentence on its idea, the reference with its link, what it is strong and weak at, the paths of the pictures. Recommend one.

The coordinator shows the pictures, the owner picks, and the choice is written into `docs/design/site.md`.

## 3. In the plan: the area and its slices

For the plan writer of the area and for the integrator (K5). Ids, milestones and paths are examples.

For a landing page beside a product. When the page is the product, the plan has the product's own areas, and from here come only the criteria that are true of its pages, the questions about the slices and the notes at the end.

**The area** in `areas.json` is `SIT`, "Landing site", used by people who do not have the product yet. Its features are the pages, or groups of pages, that visitors need: the home page (`SIT-01`), prices, legal pages and contact, the way into the docs, the changelog. What is true of a page is a criterion of its feature. Criteria to start from for the home page:

```json
[
  "Given a first-time visitor, when the home page opens, then the first screen says what the product is, for whom, and offers the one main action",
  "Given the page, when its text is compared with docs/design/site-copy.md, then it is the approved text and every claim has its row",
  "Given the main action, when a new visitor uses it, then they arrive where the words next to it say",
  "Given a browser without JavaScript, when the page opens, then all its text, pictures and links are there",
  "Given a visitor who asks for reduced motion, when they go through the page, then every section shows its finished state and nothing moves by itself",
  "Given each size of the milestone's matrix, when the page opens, then nothing scrolls sideways and axe finds nothing",
  "Given the built page, when Lighthouse runs with the site's configuration, then every budget holds"
]
```

**How many slices** follows from the size limits of the plan and from these questions:

- Is it one page with little on it? Then the project and the page are one slice.
- Do the project with its checks and the designed page exceed the limits together? Then cut them as below.
- Do prices, legal pages, contact, docs or a changelog need work of their own, or wait for something else (the plans, the lawyer)? Each such group is a slice that depends on the first.

The first slice comes after the one that settles the app's tokens. The home page comes after the milestone that gives it screens to show, and after the approved words and direction. A test page waits for neither the app nor its screens.

**The project and its checks:**

```json
{
  "id": "S-012",
  "title": "The landing site: project and checks",
  "milestone": "M3",
  "featureIds": [],
  "kind": "frontend",
  "validationTier": "full",
  "summary": "site/ is a project of its own that builds one plain page in the product's tokens, with every check in place before the design comes.",
  "scope": {
    "in": [
      "Manifest with the scripts check, build, test and test:e2e, lockfile, configuration, layout record in docs/adr/",
      "site/scripts/sync-tokens.mjs, which copies the app's tokens, and its --check",
      "Layout with header, footer, head data, sitemap, robots, host file; a plain home page and the 404 page",
      "Browser checks that go over every page of the build, and the Lighthouse configuration with the budgets of site/CLAUDE.md"
    ],
    "out": [
      "The designed sections (the next slice)",
      "Any screen or component of the app",
      "Publishing: it waits for the owner"
    ]
  },
  "dependsOn": [
    "S-009"
  ],
  "acceptance": [
    "Given a fresh clone, when the site is installed, checked and built inside site/, then all of it passes without the app being installed",
    "Given a token changed in the app, when check runs, then it fails until the tokens are synced",
    "Given an import from the app, when check runs, then it fails and names the file and the line",
    "Given any page of the build, when it loads, then no request leaves the origin, no cookie is set and the content policy blocks nothing",
    "Given a page with a broken link, a missing title or a second h1, when the browser checks run, then they fail"
  ],
  "tests": {
    "unit": [
      "Token sync and its check"
    ],
    "component": [],
    "integration": [],
    "contract": [],
    "visual": [],
    "e2e": [
      "Requests, cookies, content policy, links and head data on every page"
    ],
    "a11y": [
      "axe on every page"
    ],
    "other": [
      "Lighthouse budgets"
    ]
  },
  "observability": [
    "The site's address in the uptime check, once it is published"
  ],
  "security": [
    "Content policy with hashes and the headers of the host file, tested on the built site",
    "No secret and no third-party script"
  ],
  "uiTooling": "site",
  "decisionRefs": [],
  "writeSet": [
    "site/",
    "docs/adr/",
    "README.md",
    "CHANGELOG.md"
  ],
  "estimate": { "linesWritten": 900 },
  "risks": [
    "The scripts must fit the steps in research/delivery/steps/site.json"
  ],
  "sharedCode": false,
  "status": "planned"
}
```

**The home page.** Its criteria are those of `SIT-01`, so `acceptance` stays empty:

```json
{
  "id": "S-013",
  "title": "The landing site: home page",
  "milestone": "M3",
  "featureIds": [
    "SIT-01"
  ],
  "kind": "frontend",
  "validationTier": "full",
  "summary": "The home page in the approved words and direction, with real screenshots of the product.",
  "scope": {
    "in": [
      "Every section of docs/design/site-copy.md, in the direction of docs/design/site.md",
      "Product screenshots, taken by a script from the example project",
      "Card picture and structured data of the home page"
    ],
    "out": [
      "Prices, legal pages, contact and counting visits",
      "Any screen or component of the app",
      "Publishing: it waits for the owner"
    ]
  },
  "dependsOn": [
    "S-012"
  ],
  "acceptance": [],
  "tests": {
    "unit": [],
    "component": [],
    "integration": [],
    "contract": [],
    "visual": [
      "Every section at the smallest and the largest size"
    ],
    "e2e": [
      "The main action, the menu by keyboard, no JavaScript, reduced motion"
    ],
    "a11y": [
      "axe at every size, contrast over pictures"
    ],
    "other": [
      "Lighthouse budgets"
    ]
  },
  "observability": [
    "None of its own: the uptime check watches the page and its main action"
  ],
  "security": [
    "No new request leaves the origin"
  ],
  "uiTooling": "site",
  "decisionRefs": [],
  "writeSet": [
    "site/src/",
    "site/scripts/",
    "site/tests/",
    "docs/design/site.md",
    "CHANGELOG.md"
  ],
  "estimate": { "linesWritten": 1300 },
  "risks": [
    "The skill's recipes load libraries and fonts from CDNs: use pinned packages and own files",
    "Inline styles from references are blocked by the content policy"
  ],
  "sharedCode": false,
  "status": "planned"
}
```

`node research/plan/context-budget.mjs --write` adds the context figure, as for every slice.

### Notes for the brief

They are what the slice's data cannot say. In K6 both notes are saved at the end of `docs/design/site.md`, and from there every brief of the site brings them by itself:

> This is the landing site, not the app. Your rules are `site/CLAUDE.md`. Design tools: the skill in `site/.claude/skills/motionsites-web-builder` and 21st.dev. Never `ui-ux-pro-max`, also if your session lists it. If your session does not list the site's skill, read its `SKILL.md` as a file.
>
> The words are approved in `docs/design/site-copy.md`: use them as they stand. If a text does not fit, change the layout; if it is wrong, say so in the report. The direction is approved in `docs/design/site.md`. Build the whole page, not only the hero.
>
> The skill refers to `examples/`, `media/` and `scripts/shoot.py`. They are left out on purpose. References come from 21st.dev, pictures from the product, screenshots from the site's Playwright run.
>
> Libraries: only those on the approved list. For any other, write its name, version, size and licence and what it is for in your report, and build without it.
>
> Look at every screenshot yourself before you finish. Fix the weakest things you see, then stop: polish has one round.

### Notes for its validator

> Also check what a build agent tends to miss: each claim against its source; the five-second test on the first screen; the page with JavaScript off; contrast over pictures; the real text at 200% zoom; the first tab stops; what is requested from where; `noindex` only on previews; the phone version as its own design and not a shrunken desktop.
