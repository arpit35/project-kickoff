# Updating the review page

For the coordinator, and **only when the owner asks** (`research/plan/delivery-process.md`, "Measured time, and the review
page"). One update brings in everything that changed since the last one.

**The local copy is the page.** `research/artifact/dist/` is the source of truth. It is not in git, because the build
makes it again from the records, and those are. An online copy is exactly those files. It is never edited by itself,
because the next update would undo it.

## The files

| In `dist/` | Holds | Comes from |
| --- | --- | --- |
| `index.html` | the page with its styles, scripts and fonts | `index.html` and `src/` here |
| `data.js` | the plan, and how the project works | `research/plan/roadmap.json` and the plan's other files, the notes that a topic names, `research/plan/delivery-process.md`, `research/delivery/delivery.config.json` |
| `screens/` | the drawings of the screens, and pictures of what was built | the design of record in `docs/design/`, `research/delivery/reports/` |
| `progress.js` | statuses, the ledger, the owner's to-do, the decisions log, follow-ups, what is new, measured time, defects, go or no-go | the statuses in `slices.json` and `milestones.json`, `research/PROGRESS.md`, `research/delivery/`, `docs/whats-new.md` |
| `index.standalone.html` | all of it in one file; of the pictures as many as `design.pictureLimitMB` in `delivery.config.json` allows | the four above |

Never edit a file in `dist/`. Change the plan, a record or `src/`, and build.

## 1. Build

`node research/artifact/build-data.mjs --check` writes nothing and says whether the page is behind, what changed since it was
built, and when that was. It ends with 1 when it is behind or missing.

- **The plan or the page changed:** `node research/plan/build-roadmap.mjs --strict --quiet`, then
  `node research/artifact/build-data.mjs`.
- **Only the progress changed:** `node research/artifact/build-data.mjs --progress-only`. For handing over
  `index.standalone.html` do the full build, because that file has the progress inside.

When something is wrong, the build names the file and the row and writes nothing. Correct the record; do not work around
the check. A note about an e-mail address or a path on somebody's computer does not stop it, but take those out before the
page goes online. When the plan was changed and not built, the build stops too: run `build-roadmap.mjs` first.

After a change in `build-data.mjs`, `lib/` or `src/`, also run `node --test "research/artifact/*.test.mjs"`.

## 2. Look at it

Open `dist/index.standalone.html` from disk. The time of the progress is on the Overview. After a change in `src/`, go
through all of "Checks before you show it" below. After new data only, look at the Overview, at the sheets that changed, and
at every screen whose drawing or picture is new: does it show what its line says, wide and on a phone?

### A forecast, when the owner asks for one

Off by itself. The owner's yes puts a number into `data-forecast` in the first lines of `index.html`: from how many measured
slices on the Roadmap shows what is left, for example `data-forecast="5"`. It is worked out from the measured time of
validated slices alone, always as a range, with their number and the date of the records. Below that number it says that not
enough is measured. Take it out of the page when the owner no longer wants it, and never copy its figures into a brief, a report or a
message to an agent: whoever sees an estimate works to fill it.

## 3. Commit

The coordinator commits the records, and `src/` when it changed; `dist/` stays out of git. Then tell the owner in a few
lines what is new, with the full path of the file.

## 4. Update the online copy, if there is one

Only when [FEEDBACK.md](FEEDBACK.md) names one. The owner's reviews and comments live in that artifact and a new one would
lose them, so always update it in place.

With the claude-artifacts tools:

1. Read the tools' own `guide` (topic `pages`) once in a session. Its rules may be newer than this file.
2. `get_artifact` with the slug: keep `version` and `read`. When `version` is not the one in FEEDBACK.md, somebody
   changed the copy since the last update. Stop and ask the owner.
3. Read what you are about to publish, and look for names, addresses, paths and keys.
4. `publish_files` with `slug`, `base_version` (the `version` you kept), `mode: "patch"` and only the files that changed,
   each as `{ "as": "progress.js", "path": "<full path>" }`. A picture keeps its folder: `"as": "screens/<name>"`. Files you
   leave out stay as they are. When `read` is not `owner`, add `shared_live` with its value.
5. `list_files`: size and `sha256` equal the local files. `read_declaration`: `comments`, `db` and `user` are still
   there. Write the new version and the date into FEEDBACK.md.

With a session's built-in Artifact tool: publish `dist/index.html` to the **same address**, with `data.js` and
`progress.js` and the pictures of `dist/screens/` as its extra files. When it takes no pictures, publish
`dist/index.standalone.html` there instead.

Never use `mode: "replace"` or `remove`, and never change the title, the icon or who may see the page. Sharing is the
owner's choice, made on claude.ai. When the tools say that your version is not the live one, somebody published in between:
start again at step 2.

If the online copy is gone, or belongs to another account, tell the owner. Only when they want a new one, publish the same
files as new and write its address and version into FEEDBACK.md.

## Checks before you show it

- No error in the browser's console, from disk and online.
- Light and dark, on a wide screen and on a phone's (360 px is the narrowest in common use). The page itself never scrolls
  sideways; only tables do, in their box.
- With the keyboard alone: "Skip to the sheet", the sheets, the search (`/`, arrows, Enter, Escape), the head-to-head table
  with the arrows, a verdict and a note. You always see where the focus is.
- A link to one item (`#feature-…`, `#decision-…`, `#slice-…`) opens its sheet with the item in view, also after a reload.
- Every screen on the sheet Product, "Screens": the picture is sharp and is the right one, the states switch, the parts of the
  plan filter the features below. A picture opened in large goes on with the arrows, closes with Escape, and the focus is back
  where it was. "Not drawn yet" names a reason and a slice for each.
- One Keep, one note and "Copy my review" work, and the review is still there after a reload. Take your test review back.
- The numbers on the Overview agree with what the build printed.
