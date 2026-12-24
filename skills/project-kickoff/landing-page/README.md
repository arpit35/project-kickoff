# Landing page

How to give a project a landing page: when, with which tools, in which steps, and how to know that it is good. The page is a project of its own, in `site/`, built with its own design skill. When the page is the product itself, read [that part of section 1](#when-the-page-is-the-product) first. Files here:

| File | For |
|---|---|
| this one | the whole way, from positioning to launch |
| [copy-worksheet.md](copy-worksheet.md) | the questions that turn the research into words |
| [stack.md](stack.md) | what to build it with, compared, with versions |
| [hosting.md](hosting.md) | where it runs, decided by where the domain is managed and by what has to answer |
| [installing-motionsites.md](installing-motionsites.md) | getting the design skill in safely, and only into `site/` |
| [brief-template.md](brief-template.md) | the area and the slices in the plan, and the prompts for the agents |
| [checklist.md](checklist.md) | what must be true before it goes live |

The `site` module (`<skill>/assets/modules/site/`) gives the project `site/CLAUDE.md`, `site/README.md`, `docs/design/site*.md`, the site's steps for `verify` and CI, and the check that keeps site and app apart.

Facts that change (versions, licences, free tiers) carry the date they were looked up, 2026-12-24, and a source. Look them up again before you rely on them.

## 1. Does this project need one, and when

| The project | Landing page |
|---|---|
| People must find it, understand it and decide to try it | Yes |
| An open-source library or a command-line tool | Start with a good README. A site when documentation outgrows it or the audience does not live on GitHub |
| An internal tool | No. A help page inside the tool does more |
| Something people find and get in a store (an app, a game, an extension) | The store page comes first: its words and pictures are made with the steps below. A site only as far as the store asks for one (support, privacy), or when people come from elsewhere |
| One local business with one offer that people only read about | Yes, and the site may be the whole first release |
| **The page is the product**: a booking page, an order form, one calculator | No second project. The page is built as the product: [below](#when-the-page-is-the-product) |

There are two moments for it. Choose one on purpose:

- **A test page, early.** One page, one promise, one way to say "tell me when it is ready". Right when the research says that *demand* is the biggest unknown. It has no product pictures yet and says plainly that the product is not out. It collects email addresses, which is personal data: it needs a privacy page, a place to keep them and a way to be deleted.
- **The real page, before the first public release.** The default. It needs real screens to show, so its slices come after the milestone that makes the product usable, and before the release gate that lets people in.

In the plan it is an area of its own, `SIT`, cut into slices like the rest, each with `uiTooling: "site"` and never mixed with app screens. Its way through the kickoff:

| Phase | What happens | Who |
|---|---|---|
| K4 | A page or not, and which of the two moments. The `site` module is added to the scaffold | the owner, the main session |
| K5 | The area `SIT` and its slices, from [brief-template.md](brief-template.md) | the plan writer of the area, the integrator |
| K6 | The rules, the design skill, the worksheet, the checklist and the prompts are put in place, so that the project does not need this skill later. Nothing is built | one agent with `<skill>/assets/prompts/foundation/site.md` |
| K6 for a test page, later for the real one | The words and the direction (steps 1 and 13 below) | one agent each, with the saved prompts |
| Building | The slices | implementer and validator, as always |

### When the page is the product

One part, one agent for its set-up, one brief that leads the look, one record of it:

| | The page is the product | A landing page beside a product |
|---|---|---|
| Module | One of the two. `site` when people mostly read and then do one thing. `frontend-react` when the same people come back and work in it, such as an order form they use every week | `site`, beside those of the product |
| Areas in the plan | The page's own: what it shows, ordering, looking after it. Not `SIT` | `SIT` |
| `plan.folders` and `uiSkills` in `delivery.config.json` | The page's key only, in both. The other key goes out of both in one edit, or briefs and checks name a part that is not there | Both keys |
| Set-up in K6 | One agent, one run: `stack-and-tooling.md`, then `site.md` | The stack agent, then the one with `site.md` |
| The brief that leads the look | `design-directions.md`. Its agent starts after the owner's answer about the design skill, and also reads `site/CLAUDE.md` and the approved words | `site-direction.md`, saved from [brief-template.md](brief-template.md) |
| The design of record | `docs/design/<name>/`, as for every product. `docs/design/site.md` points to it and keeps only the sections with their jobs, what never to do, and the notes for a brief | `docs/design/site.md` |

An existing service may take the booking, or one small endpoint of the page's own ([hosting.md](hosting.md), section 2). The rest of this guide, from section 5 on, holds for both; "beside the app" does not apply. With `frontend-react` alone there is no `site/` and `site.md` is not used: the page follows the app's rules, and the agent for the stack copies the worksheet and the checklist into `docs/design/`.

## 2. The tools, and only these

- **The `motionsites-web-builder` skill** (`Motionsites-AI/claude-skill`, "the motionsites skill" in these guides) for composition, type, motion and the review of the result.
- **The 21st.dev MCP server** for references and components: sections of real landing pages, pricing tables, footers.

**Never the app's skill, `ui-ux-pro-max`.** Two design skills give two different answers to the same question, and an agent that hears both mixes them. An app is used every day and mostly wants density, calm and consistency. A landing page is read once and mostly wants one idea on a screen, large type and one memorable moment. Each skill is right in its own place.

If the review of the skill turns something up, or the owner says no to it, build with 21st.dev and `site/CLAUDE.md` alone.

**Installing it safely**, in short; the commands are in [installing-motionsites.md](installing-motionsites.md):

1. Clone it at a pinned commit into a temporary folder, and read it before any session loads it.
2. Tell the owner what it is and what it may do, and ask for a yes. It is third-party text that steers an agent.
3. Copy the allowed parts into `site/.claude/skills/`, and nowhere else. Not as a plugin and not into the personal skills folder: both make it visible in every project on the machine, the app included.
4. Run `node site/scripts/check-boundaries.mjs --machine`.

**Its licence is split** (checked 2026-12-24, [LICENSE](https://github.com/Motionsites-AI/claude-skill/blob/main/LICENSE)). The instructions, references and scripts are MIT. The `examples` and `media` folders, and the videos and images they link to, belong to MotionSites: you may use them to build sites, but not redistribute them as a collection. A public repository redistributes whatever is in it, and a private one may become public later. So those two folders are never copied into the project, and this kickoff skill does not contain them. The references they would give come from 21st.dev instead, the pictures from the product.

**21st.dev** has free search and, on its free plan, two unlocks of a component's code a day ([pricing](https://21st.dev/pricing.md), checked 2026-12-24). Look at many, unlock few. How to connect it is in [stack.md of the references](../references/stack.md). Take structure and behaviour from them, never another company's look, words, logo or pictures.

**Who wins when they disagree:** the project's `CLAUDE.md` files, then the `motionsites` skill, then a 21st.dev reference.

## 3. Why the site is its own project

`site/` has its own package manifest, lockfile, checks, `CLAUDE.md` and deploy. The reasons:

- A visitor must not download the app to read a headline, and an app release must not be able to break the front door.
- Animation libraries and marketing pictures stay out of the app's bundle and its dependency audits.
- Words change often. They should go live without the app's whole test suite.
- The host can build the one folder, and the design skill has a folder in which it is the only one that counts.

**Neither project imports from the other.** What both need is shared in one of two ways:

1. **Copied by a script (the default).** `site/scripts/sync-tokens.mjs`, written by the site's first slice, reads the app's token file and writes `site/src/styles/tokens.css`. With `--check` it fails when the two differ. The site still builds from its own folder. It is the one file that may read across, so it stands under `mayCross` in `site/boundaries.json`.
2. **A shared file** in `shared/` that both read. Better when the repository already has a `shared/` folder with a build of its own.

Prices, plans and limits follow the same rule: exported from the product's own source of truth and read when the site is built, so that the page cannot promise what the product does not do.

`site/scripts/check-boundaries.mjs` checks this: imports, dependencies, both skills, third-party hosts, the lockfile. It takes the app's folders from `plan.folders` in the delivery settings; what stands elsewhere is named in `site/boundaries.json`. Its last line says what it compared.

A new top-level folder is a layout change: write its record in `docs/adr/`.

## 4. What the page inherits from the app

The page and the app are one brand. From the app: the name and mark, the colour tokens, the typefaces, the corner and line style, the icon set, the tone of voice, dark or light. The page's own: the type scale (much larger), the spacing, the composition, the motion.

When someone clicks "Start" and lands in the app, it must feel like the same place. Where the skill suggests a palette or a typeface, the project's own tokens win.

No app (a library, an API, a shop)? Then the site sets the brand. Show the owner directions as pictures first (as many as the question is open; one when a brand already exists), and record the choice in `docs/design/site.md`.

## 5. From positioning to launch

The main session coordinates. Agents do the steps, within the same limit of agents at once as everywhere else. The owner is asked about the words, the design direction and the go-live, and about anything that needs money or an account.

### Step 1: the message, from the research

An agent fills [the worksheet](copy-worksheet.md) in `docs/design/site-copy.md` from the vision brief, the digest, the gaps, the matrix and the notes on users. It settles:

- **Who it is for**, narrow enough that the right person says "that is me", and who it is not for.
- **The headline**: the result they get, in their words. Test: could a competitor put its own name above it? Then it says nothing yet.
- **The proof**: what makes it believable. The product itself on screen, a number that was measured, a method that can be checked, a guarantee that is kept.
- **The objections**: every reason not to try it that came up more than once in the reviews of competitors and the critic's notes, each with an honest answer.
- **The one action** the page asks for.

A claim without a source line in the worksheet does not go on the page. **The owner approves the words before anything is designed**, because changing a sentence costs nothing and changing a finished section does.

### Step 2: the structure

Every section has one job. If its job is already done, leave it out. A short page that answers everything beats a long one.

| Section | Its job | What is in it |
|---|---|---|
| Header | Orientation | Mark, the few links a first visitor needs, the one action |
| Hero | "What is it, is it for me, what do I do?" within one screen | Headline, one or two sentences, the action, a real picture of the product |
| Proof strip | A reason to go on | Real facts only. Left out when there are none yet |
| The problem | "They understand my situation" | How it is done today and what that costs, in the users' own words |
| How it works | "I could do that" | The real steps, as few as are true, each with a screen |
| What you get | Reasons to want it | As many results as the page can prove, not a feature list; each with a screen or a small demonstration |
| Compared with today | Help to decide | The honest alternative, often a spreadsheet. Say where the other choice is better |
| Price | No surprise later | The plans in short, a link to the price page, "free" explained exactly |
| Trust | Remove fear | Where data is kept, who can see it, how to leave and take it along |
| Questions | The remaining objections | The real ones that no section has answered yet, answered directly |
| Last call | The decision | The same action, the same words |
| Footer | Finding the rest | Docs, changelog, contact, legal pages, status |

### Step 3: copy rules

- Write to one person. "You", present tense, short sentences, the words they use themselves.
- A headline that can be read in one glance, a short line under it, short paragraphs. As a guide: under ten words, one or two sentences, three lines.
- Say the result first and the feature after it. "See who needs help before Friday", then how.
- Concrete beats grand. Leave out: revolutionary, seamless, effortless, powerful, next-generation, unlock, supercharge, "in today's world".
- **One call to action.** One main button, with the same words everywhere on the page. A second, quieter link may help those who are not ready ("See an example"). Two equal buttons halve the attention for both.
- Say next to the button what happens after the click: "Free, no card" when that is true.
- No Lorem ipsum at any stage. The words come before the design, so there is no reason for it.
- Every sentence is real text in the page, never inside a picture: it must be read by screen readers, translators and search engines.

### Step 4: honest claims

No invented customers, numbers, logos, ratings, reviews or testimonials, also not as "placeholders": they get forgotten, and in many countries they are illegal. No countdown that restarts, no "only 3 left", no crossed-out price that never was. A new product has honest proof to offer: a live demo, an open example, the method, the changelog, who builds it.

A quotation needs the person's written yes to the exact words. A customer's logo needs their permission. A comparison with a competitor names the date it was checked and links the source.

In some trades the law says what may be promised at all: health, money, food, products for children. There the research note on rules (`security-and-rules.md`) is read before the first sentence is written, and the words are approved by the person who answers for them, not only by the owner.

### Step 5: pictures

Real screenshots of the product instead of stock pictures. They answer "what is it?" and nothing else does. Take them with the product's own end-to-end tests, from an example project with believable data and no real person in it, at double resolution, so that they can be taken again after every release. Crop to the part that matters: a whole window shrunk to a third shows nothing.

Before there is a product: a type-led hero, or a drawing that explains the idea. Never a mock-up shown as if it were the product. No picture is loaded from another company's server.

### Step 6: motion

One signature moment on the page, and quiet everywhere else. Motion shows something (how the product works, what belongs together) or it goes.

- `prefers-reduced-motion: reduce` shows the finished state at once, without scrolling effects or autoplay.
- The page is complete without JavaScript. Nothing waits at zero opacity for a script. The headline and the main picture do not fade in, because the browser counts them as loaded only once they are visible.
- Anything that moves by itself for more than five seconds can be paused (WCAG 2.2.2). No flashing. Scrolling stays the visitor's: no hijacking.
- CSS first, a library only for what CSS cannot do.

### Step 7: speed

Core Web Vitals, at the 75th percentile of real visits, mobile and desktop apart: LCP within 2.5 s, INP within 200 ms, CLS at most 0.1 ([web.dev](https://web.dev/articles/vitals), checked 2026-12-24). They need real visitors. Before launch, hold a budget in CI instead. These are starting values for the home page, compressed; change one with a reason. The first slice writes them into the Lighthouse configuration, and from then on that file counts:

| | Budget |
|---|---|
| JavaScript in the first load | 50 KB |
| CSS | 30 KB |
| Fonts | 100 KB |
| The largest picture on the first screen | 150 KB |
| Everything before scrolling | 500 KB |
| Lighthouse on mobile, each of the four categories | 90 or more |

A video comes after its poster picture, without sound, and not on a small screen, with reduced motion or with data saving on.

### Step 8: accessibility

The standard named in the root `CLAUDE.md`, like the app. For a page like this it means: one `h1`, headings in order, landmarks, a skip link, visible focus, 4.5:1 contrast for text (measured over the picture or video behind it), targets of at least 24 px and better 44 px, alternative text that says what a screenshot shows, usable at 200% zoom and 320 px width, a menu that works by keyboard and closes with Escape. Large faint type and glass surfaces, which the design skill likes, are where contrast usually fails.

### Step 9: search and sharing

- A `title` and a description for each page, unique, written for the person who reads the result.
- `rel="canonical"`, `sitemap.xml`, `robots.txt`, one address for each page (with or without `www`, with or without a final slash) and permanent redirects for the others.
- Open Graph and card pictures of 1200 × 630 for each page, with the text large enough for a phone.
- Structured data that says only what the page shows: `Organization` on the home page, `BreadcrumbList` on deeper pages, `Product` or `SoftwareApplication` with a real price, `LocalBusiness` for a shop. Google shows the software result only with a rating or a review ([source](https://developers.google.com/search/docs/appearance/structured-data/software-app)): without real ones, do without.
- Google no longer shows question-and-answer results (since May 2026), and says that `llms.txt` is not needed for its search ([updates](https://developers.google.com/search/updates), checked 2026-12-24). Write the questions for people.
- Preview deployments carry `noindex`. Production must not: check it, this is the classic launch mistake.
- More than one language: one address for each, `hreflang`, and a person who speaks it reads the translation.

### Step 10: the pages beside it

| Page | Note |
|---|---|
| Pricing | Generated from the product's plan data. Tax, currency, billing period, what happens at a limit, how to cancel |
| About | Who is behind it and how to reach them. For a small product this is strong proof |
| Privacy | Written from `docs/data-map.md`, so that it describes what the product really does |
| Terms, and a legal notice or refund rules where the law asks for them | Drafted by an agent, marked as a draft, checked by a lawyer or accepted by the owner in writing before it goes live |
| Docs front | The way in: start here, common tasks, reference |
| Changelog | From `docs/whats-new.md`. Shows that the product is alive |
| Contact, 404 | A useful 404 with the way back |

### Step 11: counting visits, and consent

Count what a decision depends on: visits, where they came from, the main action. Nothing about persons. Three ways:

1. **Nothing**, or the server's own logs with shortened addresses. Enough for a first launch.
2. **A cookieless counter you host.** [Umami](https://github.com/umami-software/umami) is MIT, runs in one container on Postgres, and can be served from your own domain. The default when there is a server anyway.
3. **A free service from a provider**, such as Cloudflare Web Analytics. Its script is a third party's: name it in the privacy page and allow it in the headers on purpose.

Whether a counter without cookies needs consent differs by country. The safe build loads nothing that is not needed before consent where the law asks for it, makes refusing as easy as accepting, and honours Global Privacy Control. The least work is to have nothing that needs a banner.

### Step 12: contact, forms and spam

The simplest start is an address and no form. Publish role addresses only (support, privacy, security), never a person's. Harvesters read the HTML, so carry the address encoded and let a few lines of script turn it into real, selectable text with a `mailto:` link; without JavaScript, show the form. Never a picture of an address: screen readers cannot read it and nobody can copy it. Where the law asks for a legal notice, its address stays in plain text.

A form needs: an endpoint with validation on the server, a rate limit, a hidden trap field, clear errors, a success message, and a line in the privacy page. Add a challenge only when spam arrives, or when nothing else protects the form. Cloudflare Turnstile is free for up to 20 widgets with unlimited checks ([plans](https://developers.cloudflare.com/turnstile/plans/), checked 2026-12-24); load it on the form's page only. A waitlist confirms the address with a second click (double opt-in).

### Step 13: the design direction

An agent with the skill picks references through 21st.dev `find`, and builds the hero and one section for each direction (as many directions as the look is still open; an existing brand may need only one) with the approved words and the project's tokens, as plain pages that are thrown away afterwards. The owner looks at screenshots, desktop and phone, and picks one. The choice goes into `docs/design/site.md`, or into the product's record when the page is the product. Only then is the page built, by a slice with a brief from [brief-template.md](brief-template.md).

## 6. Hosting

The site is a folder of files and moves easily; the owner's domain does not. So the host follows from where the domain is managed (it stays, it moves, there is none yet) and from what has to answer (files only, a form, pages made for each request). [hosting.md](hosting.md) goes through the cases, with what each host gives for free. Settle it before the framework: pages made for each request run only where the framework is supported.

An account, a domain and a paid plan are the owner's to decide and create: put each in `research/delivery/owner-actions.md`. Build and test everything locally first; the page does not wait for them.

## 7. Being found, cheaply

The page alone brings nobody. In the order of effort against effect:

1. **Personal messages** to people who have the problem, one by one, until the answers repeat themselves. They also tell you which sentence does not work.
2. **Where the users already talk**: forums, communities, newsletters. Answer questions first and follow each place's rules on self-promotion.
3. **Pages that answer one real question each**: how to do the job, an honest comparison, a template to take away. The research notes hold the questions people really ask.
4. **Directories, app stores and integration listings** of the tools the product works with.
5. **A launch post** where the audience is (Product Hunt, Show HN, a trade newsletter), once a stranger can use the product without help.
6. A short screen recording that shows one job done from start to finish.

Agents may research the places and draft the posts. The owner posts, in their own name. No bought links, no fake accounts, no automated messages. Paid advertising only after the page has turned some free visitors into users.

## 8. How to test it

The site has its own checks. The module brings the steps with which `verify` and CI call them; they expect the scripts `check`, `build`, `test` and `test:e2e` in `site/package.json`:

- build, types, lint, format, `check-boundaries.mjs`, `sync-tokens.mjs --check`;
- unit tests for whatever computes something: the price table, the address decoder, the feed;
- in a browser, on the built site: every internal link and anchor, the main action, the menu by keyboard, the form with its errors, axe on each page, no sideways scrolling at the sizes of the milestone's `matrix`, at 320 px (what a zoomed page comes down to), and on both sides of every width at which the layout changes;
- the same pages with JavaScript off and with reduced motion on;
- the requests: none leaves the site's own origin, no cookie is set, nothing optional loads before consent;
- the head of every page: title, description, canonical, card picture, structured data that parses;
- the budgets of step 7 with Lighthouse CI;
- screenshots at each size, looked at by the agent before anyone else has to.

The slice runs them in one browser, the milestone in all, as everywhere in the project.

## 9. How to review it with the owner

Short looks, each with something to see:

1. **Words** (after step 1): the page as plain text from top to bottom. Ask: is anything untrue? What would your customer not understand?
2. **Direction** (step 13): the directions as pictures, desktop and phone. Ask for a choice, not for a list of changes.
3. **The finished site**, on a preview address or the local machine. Tell the owner what to try: read only the headlines, then use the phone, then click the action.

Before the last look, do the **five-second test**: show the first screen to someone, or to a fresh agent that knows nothing of the project, for a moment. Ask what it is, whom it is for and what to do next. If the answers are wrong, fix the hero and not the animation.

Then go through the checklist. The owner gives the yes to publish. That is a gate.
