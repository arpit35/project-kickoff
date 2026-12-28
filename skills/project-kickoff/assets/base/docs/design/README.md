# Design

How this product looks, and how that was decided. A product that speaks instead has a design too: its voice, its words, its pace, shown in recordings instead of pictures. A project without a user interface has nothing to add here.

**Design of record:** none chosen yet.

## How a direction is chosen

A design that nobody chose drifts: every agent adds its own taste. So the direction is picked once, by the owner, on pictures and not on adjectives, before screens are built on it.

1. **Write a short brief**: what the product is about, who looks at it and where, the one job of its main screen, how it should feel, and what must not change (a logo, a brand colour, light or dark).
2. **Decide how open the look still is.** That sets how many directions are worth drawing:
   - A brand or an existing product settles it: draw none. Write the design of record from what is there, and show the owner one real screen in it.
   - Some of it is settled (a logo, a colour, a typeface): vary only what is open.
   - All of it is open: draw enough directions that the owner has a real choice, and few enough to compare at a glance. Stop when the next one would only be a variation of one you have.
3. **Draw directions that differ in idea**, not only in colour. Each one gets a folder in `docs/design/directions/` with:
   - one sentence for the idea, and the element that people will remember
   - the palette with roles, the type with roles, spacing and density, motion
   - **the same real screens in each direction**: those that carry the product's character and its hardest layout, an empty or error state among them, also at the smallest size it has to work at. Realistic
     content, never placeholder text, in the form the product has: plain HTML for a web page, else pictures at the size of the device
   - a screenshot of each screen, looked at by the agent before anyone else sees it
4. **Check before showing**: the accessibility standard named in the root `CLAUDE.md` (for WCAG 2.2 AA: text at 4.5:1, boundaries and focus at 3:1), nothing told by colour alone, nothing cut off at the smallest size.
5. **The owner picks**, side by side, with a recommendation and its reason. Mixing directions is fine: draw the mix again before calling it decided.
6. **The winner becomes the design of record** (below). The others are removed when the owner agrees; a short note about each and why it lost stays in the record, so nobody proposes them again.

The landing page may have its own direction, but it shares the logo, the name and usually the type and palette. Its rules are in `docs/design/site.md` when the project has one.

## The design of record

One folder with one name, `docs/design/<name>/`:

| File           | Holds                                                                                                                                                                                                                                                                                            |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `README.md`    | The idea, the audience, the element people remember, layout and density, motion, words; what was turned down; how to build the next screen                                                                                                                                                       |
| `tokens.md`    | Every token with its value, its role and its measured contrast. A test compares it with the app's stylesheet, so the two cannot drift apart. The web module brings its form, `docs/design/tokens-template.md`: move it into the folder and fill it in; the test reads its two tables             |
| `screens.json` | Every screen of the plan, with its pictures or with the reason why it has none yet. The form is in `research/plan/README.md`, under "Drawing"                                                                                                                                                    |
| `screens/`     | The pictures it names, and no other: a folder for each screen, wide and on a phone, one for each state (`aaa-price/waits-1440.webp`)                                                                                                                                                             |
| `drafts/`      | What the pictures were taken from: for a web page plain HTML, one file for a screen, whose address opens each state (`aaa-price.html?state=waits`), all telling the same invented example                                                                                                        |
| `surfaces/`    | Optional, for a product with many screens: one picture for each surface and size of the real build, and where there is none, why, made before a gate. The owner looks at one page instead of clicking through the product. The slice that wants it writes the script; none comes with the set-up |

What it should settle, so that no agent has to guess:

- **What each colour means**, and what it is never used for. Two meanings for one colour confuse, and so do two colours for one meaning.
- **What an action looks like**, and the difference between the main one, the others and a destructive one.
- **What separates things**: space, a line, a surface or a shadow. Choose one and keep to it.
- **Which typeface has which job**, and where numbers or code use a fixed width.
- **Light, dark or both.** Each theme has its own tokens and tests; an automatic inversion breaks contrast and pictures.

Two parts at the end of its `README.md` are for the agent who comes next:

- **Turned down**: what was tried and why not, so that nobody proposes it again.
- **Building the next screen**: which drawn screen to start from for a list, a form, a detail, a question; what is always the same; the mistakes that were made before.

Which screens are drawn, what a builder may not lose of each, and which are still missing stands in `screens.json` alone, because a second list in words would be wrong after the next slice.

An invented example, to show how precise a record should be and not what to choose: "A bright kitchen table. White cards with round corners on pale blue, parted by soft shadows, never by lines. One strong orange, for the main action and
nothing else; other actions are plain text. Status is a filled pill with a word in it. One rounded typeface in two weights. Things land with a small bounce. Light only."

## A screen that has no drawing

The first slice that builds it draws it before it writes code: in the look of the record, with the parts and states that `research/plan/areas.json` names, at both widths. It puts the draft (`drafts/<area>-<screen>.html`), the pictures (`screens/<area>-<screen>/`) and the entry in `screens.json` into the record, looks at them beside the criteria, and then builds. So the owner sees on the review page what is coming, the validator has
something to compare with, and the next slice finds the screen. `node research/plan/build-roadmap.mjs --strict` says it when a screen, a picture or the slice for it is missing.

What was built is photographed too, by the slice, into `research/delivery/reports/`. The review page shows it beside the drawing when its name says what it is: slice, screen, state if it is not the normal one, width of the window: `S-004-AAA-price-waits-1440.webp`.

## Changing it

A change of the identity is a decision of the owner. It is one slice that changes the tokens, the record and the screenshots together. Everyday UI work extends the identity and does not start a second one:
the rules for that are in `docs/design/app-ui-rules.md` when the project has a web app.
