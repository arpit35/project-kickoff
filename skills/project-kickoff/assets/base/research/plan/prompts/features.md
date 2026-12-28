# Brief: the features of your areas

Read [`_shared.md`](_shared.md) first; it holds for every brief here.

**Goal.** Everything your areas have to do, as features that a stranger can build and another stranger can prove.

**Yours.** `research/plan/features/<AREA>.json` for each area in your spawn message, the `screens` of these areas in
`research/plan/areas.json`, and `research/reports/plan/<AREA>.md` (one note for all of them, named after the first). Your
spawn message also lists the points of the vision, the gaps and the recommendations that were given to you. Each one ends in
a feature, in a proposed decision, under `parked`, or under "left out" with its reason. None may simply disappear.

**Not yours.** The areas themselves, releases, slices and decisions. Propose changes to them in your note. Others fill
`areas.json` beside you: read it again right before each edit, and change only the lines of your areas.

## Steps

1. **Walk through the area as its user**, from the first visit to the hundredth. Note what they want to do, in their
   words, and what stands in their way. Include the days when it goes wrong: nothing there yet, no permission, no
   connection, twice at once, too much, a mistake they want to take back.
2. **Cut it into features.** A feature is one thing a user can do or rely on, worth a line of its own in the release
   notes. Too small: "The save button is disabled while saving"; that is behaviour of another feature. Too large:
   "Team management"; that is an area. Order them so that each comes after what it needs.
3. **Write each feature completely**, every field, and save it before you begin the next one.
4. **Set priority and release honestly** (below).
5. **Name the screens**, when people look at the product, and give every feature its place on them (below).
6. **Read across.** Do two features contradict each other? Do they use the same word for the same thing?

## Say no in time

`must` means that the release is pointless without it: take it away and ask whether the first user would still come
back. `should` hurts without it and does not kill. `could` is welcome when there is room. A plan in which everything
is a `must` has not been thought through. Of each feature ask: which user in the brief misses it, and on which day?
What do they do instead? "Others have it" is a reason only when users leave because of it. Otherwise give it a later
release, or propose a decision that says why it is left out, so that nobody proposes it again next month. What this
project will not build, and somebody will ask for again, goes into `parked` of the file with its reason: it is in no count.

## What each field has to do

- `what`: what the user can do and what happens then. Exact enough that two builders would build the same thing.
- `why`: which user has which problem without it, and how we know, with the source.
- `simple`: the same in two sentences for somebody who does not work with software. The first one says what they get and
  stands alone: the owner's outline of the plan shows only that one.
- `example`: one named person, one concrete situation, real values.
- `behaviour`: the rules, limits and special cases, one for each line. Limits as numbers. If you choose a number, say
  on what it rests.
- `states`: all that can appear: empty, loading, partly loaded, error, offline, no permission, too much. For each:
  what the user sees and what they can do now. For a command: its output and its exit code.
- With a screen, `behaviour` also says what a phone, a tablet and a desktop can each do here, and what the screen says
  where something is left out. Tests at every size prove only what somebody has decided.
- `acceptance`: the criteria (below).
- `observability`: what would tell us in production that it is used and that it works. What is counted, never what
  somebody wrote.
- `security`: who may do this, what must be checked, which data is personal, how it could be abused.
- `risks`: what could turn out differently than planned, and what we would do then. A risk in words protects nothing:
  for a trap you know (a character that ends a line, a number nobody may round) write the criterion that would show it.
- `until`, for a feature of a later release: what the first users do in the meantime, in one sentence: "The shop writes the
  list by hand." If there is no answer, ask whether it can really come later.
- `openQuestions`: only what changes how it is built. Decide what you can decide, and note it as a rule in
  `behaviour`.
- `origin` and its references: `owner` with `visionRefs`, `research` with `researchRefs`, `gap` with `gapRefs`.

| Field | Weak | Good (example) |
|---|---|---|
| `what` | Customers can cancel | "Cancel" in the booking or in the email frees the time at once. Until the day before it needs no reason; on the day itself the shop is asked to call |
| `why` | It is important | Shops lose an hour a day to people who do not come and do not call (users.md, pain 2) |
| `behaviour` | Handles conflicts | When two people take the last free time at once, the first one gets it and the other sees the next three free times |
| `states` | Error state | Offline: the booking stays filled in, says that it was not sent, and offers to send it again |
| `acceptance` | Cancelling works correctly | Given a booking for tomorrow, when Mira cancels it, then the time can be booked by somebody else within ten seconds |

## The screens

The owner judges the plan by its screens, a designer draws them, and each slice names those it builds. All of them read
`screens` in `areas.json`; its form is in [`../README.md`](../README.md#shapes). So:

- **One screen is what stands in the window at one time.** Go through the area as its user and write one down whenever the
  address or the whole view changes. "The settings" with five pages are five screens. What opens above a screen for a moment
  is a part of it, with `at: "drawer"` or `"modal"`.
- **`regions` are the parts a user would point at**, a few for each screen, named in the user's words, in about 40 letters
  at most, because the page also draws them small. `at` says where each
  stands on a wide screen. A decision of the designer may move it later; without a place nothing can be drawn.
- **Every feature stands in a region**, on each screen where people use it. If one fits nowhere, a screen is missing, or it
  is no feature of this area. One that works unseen stands where people notice what it does, or in a region with
  `at: "full"`.
- `opens` leads on to the next screen. Follow it from the first screen: one that nothing opens and that has no address
  cannot be reached.
- `states` are those of the whole screen that look different: nothing there yet, waits for somebody, refused, run out. They
  become pictures, so name them in a few words and the same way everywhere.
- `route` starts with `/`. A screen without an address of its own has `null`, and so has every screen of a program that is
  not opened in a browser.
- An area that has no screen keeps `regions`, a list of its commands or parts, and `"route": null`.

## Acceptance criteria

They decide the quality of everything after them: the builder tests them, the validator proves them, the milestone
relies on them.

- One situation, one action, one result that can be seen: "Given … when … then …". A test, a command or a look decides
  it, without discussion.
- Numbers instead of adjectives. "Fast" becomes a time on a named device; "large files" becomes a size.
- Cover the normal case, each rule in `behaviour` that could be broken, and the states that matter. The unhappy ones
  too: no permission, wrong input, nothing there yet, twice at the same time, connection lost, too much.
- Say what the user gets, not how the code does it. "Uses a cache" is a decision, not a criterion.
- For a text that people read, name what it has to tell them, not its words: "says until when one can order for tomorrow".
  Words go into a criterion only when the owner has approved them; otherwise a weak sentence stays because a test holds it.
- Each one is built, tested and checked on its own, so each one costs. Two that no single defect could break apart
  are one. One that needs three "and" is three.

## Everything comes from somewhere

A feature without a source is somebody's taste. The other way round, every point of the vision must be found again,
and the check insists on it:

- a wish of the owner is taken up by a feature (`visionRefs`);
- a **constraint**, or something the product **must not become**, rarely is a feature. A decision that names it
  (`"sources": ["§4.1"]`) covers it, or a slice that puts it into practice for everybody;
- what waits, what is dropped and what the product already does stands in `visionDeferred` of `areas.json`, with the
  reason or with "there since …". Propose these in your note.

## A feature in two releases

When the first release needs the simple case and a later one the rest, write two features, not one with a promise. The first
holds all rules, also those that come later; the second names in `restOf` which lines of `behaviour` and `states` it brings
(the form is in [`../README.md`](../README.md#who-proves-which-criterion)), depends on the first, and has criteria of its
own. Sentences such as "its rules hold here as they stand there" or "the rest comes with the next release" are lost: whoever
builds a feature sees only the brief of their slice.

## Seams to other areas

You write beside others and do not know their ids. If their file is there already, use the id. Otherwise write into
your note, under "needs from others": which of your features needs what from which area. The integrator puts the ids
in. Do not write a feature for another area. If you think that nobody has it, say so.

## Check

`node research/plan/build-roadmap.mjs` reports the whole plan, also what is not finished yet. Look only at lines that
name your files or your areas in `areas.json`: no `error`, and no `todo` except references to things that do not exist
yet. It writes nothing while there are errors. If files of others are half written at that moment, their lines are not
your business.
