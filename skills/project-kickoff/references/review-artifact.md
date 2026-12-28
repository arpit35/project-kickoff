# K7: the review page

The plan is now many files of JSON and Markdown. Nobody approves that by reading it, so the owner gets one page that shows
all of it: the research, the product, the decisions, the roadmap, and later the progress. They mark what they want
different, and the gate after K7 is their yes to the plan.

The scaffold has already put the page into the project. K7 fills it with this project's data, gives it the project's
colour, checks it and walks through it with the owner.

| In the project | What it is |
| --- | --- |
| `research/artifact-requirements.md` | what the owner wants from the page |
| `research/artifact/index.html`, `src/` | the page: plain HTML, CSS and JavaScript, no libraries |
| `research/artifact/build-data.mjs`, `lib/` | checks the plan and the records and writes `dist/` |
| `research/artifact/theme.md` | the look, and its one colour setting |
| `research/artifact/UPDATE.md` | how to update it, how the online copy follows, the checks before you show it |
| `research/artifact/FEEDBACK.md` | where the owner's review is kept, how you read it, what each answer changes |
| `research/artifact/dist/` | the built page; never edited, and not in git, because the build makes it again |

## 1. Before you start

- `node research/plan/build-roadmap.mjs --strict` and `node research/plan/check-research.mjs` are green. The page can only
  be as good as the plan.
- The plan validator's findings are settled (K5). The owner should not find what an agent could have found.
- **Can the owner see the product?** For one with screens, the design of record is there with its `screens.json` (K6), and the
  screens of the first release on which somebody decides, pays, gives something away or arrives have a drawing. If one is
  missing, send the design agent back for it before you build the page: an owner who sees no picture judges words.
- **Does the owner build software?** If not, set `data-words="plain"` in the first lines of `index.html`: the page then says
  step, stage and checked instead of slice, milestone and validated. And every gap and decision needs its `simple`, because
  these are what the owner is asked about. Write the missing ones before you build. A word of the trade that this owner uses
  themselves stays when `data-keep` names it: `data-keep="milestone release"`.
- Is there a colour? Take it from the design direction (K6) or from the owner's brand. Without one the default stays; do
  not ask only for this.

**Who does it.** The build itself is a command. What takes work is reading the page as the owner would. For a large plan
give that to one general-purpose agent, so that the page's text does not fill your context. There is no agent definition
for it: the brief below is all it gets. For a small plan do it yourself.

## 2. The brief for the agent

Fill in the angle brackets. Its ledger id is `A1`, and its part of the tree is `research/artifact/` alone.

```text
Build the review page of <project>, and check that its owner can judge the plan from it.

Read first: research/artifact-requirements.md, research/artifact/theme.md, research/artifact/UPDATE.md.

1. Set --accent-from in research/artifact/src/tokens.css to <colour, or: leave it as it is>, and in
   research/artifact/index.html data-words to <plain, for an owner who builds no software; otherwise project>
   <and data-keep to the words of the trade this owner uses themselves>.
2. Run: node research/artifact/build-data.mjs
   It names every row that is wrong. You do not change the plan or the records: list what is wrong, with file, id
   and what you would write instead.
3. Read the page as the owner, who <what the owner knows, from the vision brief>. In a browser or in dist/data.js,
   look for:
   - a feature, gap or decision whose plain-words text (simple) is missing, full of jargon, or says something else than its
     detail
   - an empty section where the plan should have something
   - a decision that needs the owner but does not say what each option means for them
   - a claim without a source
   List them the same way. Do not fill a hole with invented text.
4. Open every screen on the page (Product, Screens). Does the owner see how it will look, wide and on a phone, in each
   state? Lay the picture beside the criteria of its features. A screen without a drawing shows the plan of its parts:
   does that make sense, or does a part stand where it cannot? List the screens of the first release that have no
   drawing at the top of your reply, with the slice that draws each, and then what does not fit.
5. Change index.html, src/, lib/ or build-data.mjs only for a need in artifact-requirements.md, inside the rules of
   theme.md, with a test. Then run: node --test "research/artifact/*.test.mjs"
6. Go through "Checks before you show it" in UPDATE.md in a real browser: <the browser tool of this session>.
   Without one, say which checks are left.

Write only under research/artifact/. No git command that changes state. Publish nothing. Start no other agents.
Reply in at most 30 lines: built or not, the screens from 4, the list from 2 and 3, the checks done and those left, the full path of
dist/index.standalone.html.
```

Then correct the plan yourself, or send the list to the plan writer of that area, and build again. Look at the page
yourself before the owner does: open the file, or look at the agent's screenshots.

## 3. The data

The page draws what it gets and knows nothing about the project by itself. To change what it says, change the source and
build.

- **`data.js`, `window.ROADMAP`**: `research/plan/roadmap.json` as `build-roadmap.mjs` writes it, without the slices' size
  figures; what each slice proves (`proves`), which states are closed (`closedSlices`), the points of the brief that the plan
  names (`vision`) and those left for later (`visionDeferred` in `areas.json`); `screens`: every screen of `areas.json` with
  its pictures from the design's `screens.json` and those of what was built; what stands beside the plan: `parked`,
  `ownerFlow`, `changes`, `system`, the notes that a topic or a competitor names in `notesFile`, and the project's words, from
  the table `| Word | Meaning |` in the vision brief, which may have a third column, `Not`, for the word nobody should
  use; and `process`: the sections of `delivery-process.md` and the settings of `delivery.config.json`.
- **`dist/screens/`**: the pictures, copied. The one-file page takes them inside up to `design.pictureLimitMB`, one wide
  picture of every screen first, and says on the page which it left out.
- **`progress.js`, `window.PROGRESS`**: what changes while building. Without this file the page shows everything as
  planned.

| Field of `PROGRESS` | From |
| --- | --- |
| `status.slices`, `status.milestones` | the plan's status fields and the ledger; whichever is further on wins |
| `status.goNoGo` | `gonogo.json` of each milestone: the verdict, and the owner's signature where one is needed |
| `next` | `next-slices.mjs`: what can start, or the gate that holds it |
| `ledger` | the tables of `research/PROGRESS.md` |
| `ownerActions` | `owner-actions.md`: what stands under its first heading is for now, the rest is folded |
| `decisionsLog`, `followups` | the tables of those names in `research/delivery/` |
| `whatsNew` | the bullets under each heading of `docs/whats-new.md` |
| `actuals` | `actuals.csv`: minutes by role, for each slice, each milestone and overall |
| `quality` | the `defects` in the validators' and testers' JSON records |

The build stops with exit code 1, names file and row, and writes nothing when: a list is missing or an id is there twice, a
field has another form than the page can show (an object where a text belongs; the forms are in `lib/shapes.mjs`), a link
leads to something the plan does not have, a picture is missing or belongs to no screen, `roadmap.json` is older than the
plan, a table row has the wrong number of cells, a date is not a date, a colour pair is
too weak to read, or something looks like a secret key. Exit code 2 means wrong use, for example no `roadmap.json` yet.
Notes do not stop it. `build-data.mjs --check` writes nothing and ends with 1 when the page is missing or older than its
sources, and says what changed; ask it before you show a page that was built earlier.

A dropped or rejected slice stays in the list of slices but counts in no total, and a fix slice does not make a built
feature unbuilt. Any number of releases, areas, milestones or competitors works, also none. A status, priority or kind that
the page has no word for is shown as the project wrote it.

## 4. Show it to the owner

Give the full path of `research/artifact/dist/index.standalone.html`. It is one file and opens with a double click. Say in
a few lines:

- what to look at first. An owner who builds software: the gaps, then the decisions that need their answer, with how many
  there are. Any other: "What the research changed in your plan" on the Overview, the decisions that need their answer, then
  the Product sheet; the rest is there when they want to know why. With screens, for both: "How it will look" on the Overview,
  because it is the quickest way to see whether this is what they meant; say which screens are not drawn yet;
- that they can mark a feature Keep, Change or Cut, and that whatever they do not mark stays as planned;
- that from disk the review stays in their browser until they press "Copy my review" and paste it here.

Do not read the plan out in the chat. The page is there so that they can take their time.

Ask one more thing, with your recommendation: do they want a **forecast** later? The page shows none by itself. When they do,
it says from the fifth measured slice on (or the number they choose) how many hours of the agents' work are left, as a range
worked out from the measured ones. A yes is `data-forecast="5"` in `index.html` and a line in the decisions log. Recommend it
to an owner who has to tell others a date, and leave it out for one who only wants to see progress.

## 5. Online, only if the owner wants it

From disk everything works except comments and your reading the review by yourself. When the session has artifact tools,
offer the online copy in one line: "I can also put it on claude.ai, private to you, so that you can read it on your phone
and I can read your marks directly." Wait for their yes, because it sends the whole plan to a service. Without such tools
do not mention it.

With the **claude-artifacts** tools (search for them if they are not loaded):

1. Read `guide` (topic `pages`), and `describe_capabilities` for `db`, `user` and `comments`. They are newer than this text;
   where they differ, they win.
2. Look through `data.js` and `progress.js` for what should not leave the computer: names, addresses, customers, prices,
   keys, paths. The build warns about addresses and paths, but it does not know what is confidential.
3. `publish_files` without a slug: `title` "<project> <the page's name>", one plain word as `icon`, and `index.html`,
   `data.js`, `progress.js` and every picture of `screens/` (as `screens/<name>`) from `dist/` with their full paths. A new
   artifact is private to its owner.
4. `declare_capabilities` with the slug, the new version and
   `{ "comments": { "composer_only": true }, "db": {}, "user": {} }`, so that reviews and comments are kept with the page.
5. Write address, slug, version and date into `research/artifact/FEEDBACK.md`, before anything else can interrupt you. A session that
   does not find them there makes a second page, and the reviews are split.
6. Open the address and check that the Overview says "Your review is saved with this page".

With only the built-in Artifact tool: publish `dist/index.html` with the two data files and the pictures as extra files, or
`dist/index.standalone.html` when it takes no pictures. Without a declared
database the review works as it does from disk.

Say that the page is private, and that they alone can share it, on claude.ai. If they do, everybody who can open it can
also read their marks and notes.

## 6. The review round

Follow "Reading it back" and "What each answer does" in `FEEDBACK.md`. In short: read the marks, sum up what you will
change, change the plan, check it, say what became of each point, and build again if they want to see it. A change that
touches many slices goes through the plan validator once more.

Repeat while the owner has changes. Then ask for their yes to the plan in the conversation, and close the gate with `node research/delivery/tools/record.mjs done GATE --output "<date, their words>"`. Silence is not a yes, and neither is a page without marks.

## 7. Later

While the project is built, the page is updated only when the owner asks, with everything new at once. `UPDATE.md` in the
project has all of it, so the skill is not needed any more.

## What goes wrong

- **A second artifact.** Always update in place by the slug in `FEEDBACK.md`. The reviews hang on the old one.
- **An edit of the online copy or of `dist/`.** It is gone after the next build. Change the source.
- **Text in the page that belongs in the plan.** It is wrong as soon as the plan moves.
- **A redesign.** The look is settled so that the owner looks at the plan. Take the project's colour and leave the rest.
- **A picture made for the page.** Drawings belong into the design of record, where the next builder finds them.
- **A page nobody opened.** Tests draw every sheet without a browser. They do not see overlapping text, a blocked font or
  a colour that is hard to read.
