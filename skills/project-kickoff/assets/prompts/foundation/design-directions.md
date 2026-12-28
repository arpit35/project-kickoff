# Brief: design directions

Read [`_shared.md`](_shared.md) first. Only for a product with a user interface.

**Goal.** The look is decided by the owner on pictures, then written down as the design of record, with a drawing of the first release's most important screens and an honest list of those that have none yet.

**Read.** `docs/design/README.md` (the method and the files; follow it), and `docs/design/app-ui-rules.md` when it exists; section "UI skills" of `references/stack.md` of the skill; `research/research_notes/ux.md` when it exists; the areas, the screens and the first milestone's scenarios.

**Write set.** `docs/design/`, except `app-ui-rules.md` and `site*.md`; and in part 2 the two marked places in `frontend/src/index.css`, when it is there.

## Part 1: the directions

1. **Write the short brief** from the vision and the research: subject, audience and where they look at it, the one job of the main screen, how it should feel, what must not change. Name what the competitors all look like.
2. **Judge how open the look still is**, as `docs/design/README.md` describes, and say in your reply how many directions you draw and why. An existing brand or product may need none: then go to part 2 with one real screen to confirm it.
3. **Search before drawing.** Use the project's design skill to look for a direction (with `ui-ux-pro-max`: its `--design-system` search with different queries, and its `color`, `typography` and `style` domains). Look at real products of this kind, through
   21st.dev when it is connected. Take ideas, never a finished look, and note what you took.
4. **Choose directions that differ in idea.** The same layout in other colours is the same direction. Vary what is open: the density, the type, how things are separated, the element people will remember. Let them span the range from calmer to bolder than you would choose yourself,
   and let at most one look like the competitors.
5. **Draw them** in `docs/design/directions/<letter>-<name>/`, in the form the product has. For a web page that is plain HTML and CSS with the tokens as variables at the top, no build step and no external requests; for another screen pictures at the size of the device, which may be drawn with HTML too; for a product that speaks, the same conversations as recordings or as scripts with the pauses written in. The same real screens in each, chosen as `docs/design/README.md` says. Use the product's
   real words and believable data from the vision brief's example, and system fonts or fonts with a free licence, kept as files with their licence.
6. **Measure** against the accessibility standard in the root `CLAUDE.md` (while that line is still open: the default it names for this kind of product). Nothing is told by colour alone, and nothing is cut off at the smallest size in the milestones' `matrix`. Write the lowest value of each in the direction's `README.md`.
7. **Take a screenshot of every screen and look at each one**, at the largest and the smallest size. Fix what you see: crooked edges, crowded rows, clipped text, a weak hierarchy. Use the browser tool of your session. Without one, say so in the reply, so that the coordinator
   takes the pictures; do not claim that you saw them.
8. Write `docs/design/directions/index.html`, which shows the screenshots side by side, with one sentence and your recommendation for each.

Reply with the path of that page, the names with a sentence each, and which one you recommend and why. The owner chooses; you do not go on until the answer comes.

## Part 2: after the pick

The coordinator continues you with the owner's words.

1. Work the wishes in, and show the changed screens again if they changed how it looks.
2. Write the design of record, `docs/design/<name>/README.md`, `tokens.md`, `screens/` and `screens.json`, as `docs/design/README.md` describes, precise enough that an agent who never saw the discussion builds the next screen in the same hand.
   Include the states of a button, a field, a row and a dialog.
   When `docs/design/tokens-template.md` is there, move it to `docs/design/<name>/tokens.md` and fill it in, and write the same tokens and the fonts with their fallbacks into the marked places of `frontend/src/index.css`. Name the moved template in your reply, for `leftOut`.
3. Name it in the line "Design of record" of `docs/design/README.md`: `**Design of record:** [Name](name/README.md)`. The review page and the briefs find the drawings through this line.
4. **Draw the screens the first release stands or falls with**, in the look that was chosen. `areas.json` has them all (`screens`); of those of the first release take first the ones on which somebody decides, pays, gives something away or arrives for the first time, then the
   one people use every day. How many follows from the product; a drawing that only repeats another one can wait.
   - Draw what the plan says: the parts of `regions` at their place, the states of `states`, words from the features. Where the plan cannot be drawn as it stands, draw what works and say in the reply what to change in `areas.json`.
   - As HTML in `docs/design/<name>/drafts/`, one file for a screen, named by its area and its id, and an address opens each state: `aaa-price.html?state=waits`. All of them tell the same invented example, with the same people and numbers, so that the owner can walk from one to the next. For another kind of
     screen, pictures at the size of the device.
   - A picture of every state in `screens/`, in a folder for each screen, at about 1440 and 390 pixels wide, or the two sizes most people of this product use: `aaa-price/1440.webp`, `aaa-price/waits-390.webp`. WebP, under 600 KB each, and all together under 10 MB, because the review page carries them in one file. PNG when your tool makes nothing else.
   - Look at each picture beside the criteria of its features. What does one of them ask for that the picture does not show?
5. **Write `screens.json`**, in the form that `research/plan/README.md` shows under "Drawing": every screen of `areas.json` is in it, with its pictures and a sentence for each that says what it shows, or with `"drawn": false` and the reason; the pages of a landing site whose look is chosen later have that reason. Then run `node research/plan/build-roadmap.mjs --strict`:
   it names each picture that is missing or left over, each screen without a drawing that no slice draws, and each slice whose write set needs the places of its screens. The last two go into your reply, because only the coordinator edits the slices.
6. List the folders of the directions that lost. They are the agents' own drawings: the coordinator removes them and tells the owner. Keep a short note about each in the record: what it was, and why not.

## Done when

- An agent who builds a screen can answer from the record: which colour, which size, which spacing, which words, and what it must never do.
- Every screen of the plan stands in `screens.json`, and your reply names those of the first release that have no drawing, with the slice that draws each.
