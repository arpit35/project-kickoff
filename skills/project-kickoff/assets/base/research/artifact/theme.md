# The look of the review page

The page is a **drafting set**: a ruled sheet of graph paper, white sheets of paper on it, and a title block that says which
sheet you are on. A plan is a drawing that people mark up, so it should look like one: calm, exact, and easy to write on.
Read this before you change anything you can see. The product's own look is something else, in `docs/design/`.

## Give it the project's colour

One setting, in `src/tokens.css`:

```css
--accent-from: #0862c1;
```

Take the main colour of the project's brand or design direction, then run `node research/artifact/build-data.mjs`. The build
keeps the hue and works out the rest for the light and the dark theme: the accent itself, the words on it, its soft ground
and its edge. It makes the colour darker or lighter until words on it can be read.

A note in the build's output means that the hue already has a meaning on the page (teal, violet, green, amber, red) or is
nearly grey. The page still works, but a neighbouring hue is easier to tell apart. Drafting blue stays when the project has
no colour yet.

## Five ideas that hold it together

1. **Colour has a job.** The accent marks only what you can act on: links, buttons, focus, the chosen thing. Teal is the
   owner's idea, violet a suggestion. Green, amber and red are states. Nothing is coloured to look nice, because then no
   colour would mean anything.
2. **Never colour alone.** A status is a dot and a word; an origin is a shape and a word. A reader who cannot tell the
   colours apart loses nothing.
3. **Progress is ink.** The bars grow darker as work moves on, and turn green only when it is validated. Half-done work
   must not look like success.
4. **One voice for facts, one for words.** Ids, counts, dates and small labels are in the mono face; what you read is in
   the text face.
5. **Quiet until asked.** Cards are flat with a thin line, details are folded away, and the only movement is a short
   highlight on the item a link leads to.

## Colours

All in `src/tokens.css`, one line each: `--name: light-dark(<light>, <dark>)`. The page follows the reader's system, or
`data-theme="light"` or `"dark"` on the root element where the host sets one. It has no switch of its own, so it never
disagrees with the frame around it.

| Token | Use it for | Not for |
| --- | --- | --- |
| `--paper`, `--grid-minor`, `--grid-major` | the ground and its ruling | a card |
| `--sheet`, `--sheet-2` | a card; a quiet block, a table's hover, code | large areas side by side |
| `--rule`, `--rule-soft` | the edge of a card or field; lines inside a card | emphasis |
| `--ink`, `--ink-2`, `--muted` | headings and key words; running text; labels and side notes | `--muted` for text you must not miss |
| `--accent`, `--on-accent`, `--accent-soft`, `--accent-line` | acting and the chosen thing: the colour, the words on it, its ground, its edge | headings, decoration, charts |
| `--idea`, `--idea-ink`, `--idea-soft` | the owner's own ideas: the mark, the words, the ground | success |
| `--sugg`, `--sugg-ink`, `--sugg-soft` | what research suggested, and what fills a gap | anything else |
| `--veil` | the ground behind a picture that is open in large | a shadow |
| `--good`, `--warn`, `--crit`, each with `-ink` and `-soft` | states and verdicts: keep, change, cut | decoration |
| `--prog-1` to `--prog-4`, `--track` | how far work is, and the empty part of a bar | text |

A new colour needs a new meaning. Whoever changes one of these keeps its contrast: the build measures the pairs in
`lib/theme-check.mjs`, words at 4.5 to 1 and marks at 3 to 1 (WCAG 2.2 AA), in both themes, and writes nothing while one is
too weak. Never loosen that check to keep a colour.

## Type

Both faces are inside the page, with their licences (OFL) in `src/fonts/`, so nothing is fetched and the page looks the
same from disk.

| Role | Class | Face and size |
| --- | --- | --- |
| Sheet title | `.h1` | Archivo 720, a little expanded, 28 to 40 px |
| Section | `.h2` | Archivo 680, 23 px |
| Item | `.h3` | Archivo 640, 17 px |
| Opening line | `.lede` | Archivo 400, 17 px, second ink |
| Running text | | Archivo 400, 15 px on 1.55, lines of about 70 characters |
| Side note | `.small` | 13 px; nothing you must read is smaller |
| Label | `.label` | IBM Plex Mono 500, 11 px, capitals, spaced out |
| Id, count, code | `.mono`, `.k`, `code` | IBM Plex Mono 500 or 600 |

Numbers that stand under each other are tabular (`.num`). The faces hold Latin letters only. A project in another script
adds a face that has it, as a `woff2` in `src/fonts/` with its licence, and names it first in `--f-body`.

## Space and shape

- Steps of 4 px. Inside a card 18 and 20 px, between a heading and its content 14 px, between sections 44 px.
- `.stack` and `.row` set the gaps (`--gap` changes one). A child never carries an outer margin of its own.
- Corners 4 px, cards 6 px. A shadow only on what floats: the search results, a message, an open detail.
- On a phone buttons grow to 40 px and fields use 16 px text, because a phone zooms in on smaller ones.
- Only a table scrolls sideways, inside its own box. The page itself never does.

## Components

| What | Class | Rule |
| --- | --- | --- |
| Card | `.sheetbox`, `.pad` | One subject. Never a card inside a card: use `.note-box` |
| Tag | `.tag` with `.t-idea`, `.t-sugg`, `.t-good`, `.t-warn`, `.t-crit`, `.tag-mono` | A fact in one to three words; it is not a button |
| Link to an item | `.chip` | The id and the start of its title. Everything with an id is linked |
| Status | `.sp` with `data-s` | Dot and word. The words are in `STATE` in `core.js`; one it does not know is shown as written |
| Buttons | `.btn`, `.btn-primary`, `.btn-ghost` | At most one primary on a sheet |
| Choice of a few | `.seg` | Real buttons with `aria-pressed`, or links with `aria-current` |
| Fold | `xp()` in `core.js` | A native `details` with a count, so the reader knows what is inside |
| Name and value | `kv()` | Leaves empty rows out by itself |
| Nothing here yet | `empty()` | Says what will come, never only "No data" |
| Table | `.tbl` in `.tbl-wrap` | The box can take the focus, so that a keyboard can scroll it |
| Picture of a screen | `shotFigure()` in `screens.js` | Always with what it shows, its state and its width; a press opens it large, where arrows go on and Escape closes |
| Plan of a screen | `planOf()` in `screens.js` | Its parts at the places the plan gives, the size of each by its number of features. Never drawn from the meaning of a name |
| Not drawn yet | `undrawnSection()` | Says why and which slice draws it. It stands below the screens, and the line on top of them leads to it |
| Parts of the system | `systemSection()` in `system.js` | Boxes and arrows, and the same in sentences below them |

## Do and don't

- Do put the answer first and the evidence in a fold below it.
- Do write for someone who has not read the plan: short sentences, no code words, the plain version of a feature on top.
- Do reach everything with the keyboard, with a focus ring you can see. Never skip a heading level.
- Do let the data decide how many there are of anything. A layout made for a fixed number breaks at the next one.
- Don't write facts about the project or its process into `src/`. They belong in the plan or the records, where they are
  kept true.
- Don't load anything from outside: no font, script, picture or map. The page must open from disk.
- Don't add gradients, glass, emoji or a chart where a number says it, and no picture except drawings and screenshots of
  the product. Those are what the owner judges, so they get room, and nothing else on the page competes with them.
- Don't write a colour into `page.css`, `sheets.css` or a script, because nobody checks it there.
