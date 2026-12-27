# Planning: from findings to slices and milestones (K4, K5)

For the main session. It decides with the owner (K4), then lets agents write the plan (K5). How to run agents is in
[orchestration.md](orchestration.md). The rest stands in the project, because later releases are planned without this
skill: the shape of every file in `research/plan/README.md`, the briefs in `research/plan/prompts/`, what makes a
feature good in `features.md` there, and how to cut slices, milestones and releases in `slicing.md`. For K4 this file is
enough; those are for the agents of K5.

Contents: [K4 decisions](#k4-decisions) · [K5 who does what](#k5-who-does-what) · [Areas](#areas) ·
[The independent check](#the-independent-check) · [Changing the plan later](#changing-the-plan-later)

How many features, slices, milestones and agents there are follows from this project.

## K4 Decisions

A choice belongs in `decisions.json` when another answer would change a feature, a slice, the cost or what users see,
and a sensible person could answer it differently. Look for them in the critic's upheld and narrowed recommendations,
in the notes' open questions, in the vision's sections on constraints and on what the product must not become, and in
the stack and the hosting.

- **Give real options.** Two or more that somebody would choose, each with its strongest argument for and against. One
  option is often "leave it out".
- **Recommend one**, with the reason and its sources. Write it so that it can be built as it stands: "Sign in by email
  link", not "Consider an email link".
- **`needsOwner` is true only for** direction, money, accounts, law, brand, hardware, and what the owner would be
  angry to find out later. Everything else gets the status `default`: the recommendation holds, and the owner can
  still change it.
- **Ask in one message**, the most far-reaching first, each question with the recommended answer and what changes
  either way.
- **An unanswered question need not hold the plan.** Leave it `open`, plan the recommendation, and put the part that
  depends on it behind one seam, so that another answer changes one place. Only a question of direction stops K5.
- **A date that cannot move** (§3.9) needs an entry "What falls first": the parts of the first release in the order in
  which they would go. It is the owner's, because their people do without it.
- **Where is the second copy?** Without GitHub or another remote, everything lies on one computer. Ask once: a private
  repository, or a copy on another disk or service after each phase. Whatever the owner picks is a decision like the rest.

An entry in `research/plan/decisions.json`:

```json
{ "id": "D01", "title": "How people sign in", "question": "How do people sign in?", "context": "Nobody wants another password.",
  "simple": "People type their email address and get a link that lets them in. We recommend this. With passwords, some would forget theirs and call you.",
  "options": [{ "name": "Email link", "pros": "…", "cons": "…" }, { "name": "Password", "pros": "…", "cons": "…" }],
  "recommendation": "Sign in by email link.", "why": "…", "impact": [], "sources": ["§2.1"],
  "status": "open", "ownerAnswer": null, "date": null, "needsOwner": true }
```

`simple` is the choice in two or three short sentences for an owner who builds no software: what is chosen, what we
recommend, what they would notice or pay if it went the other way. No ids; a technique only with what it does for them.

`impact` names areas, features and slices, so it often stays empty until the integrator fills it in K5. After an answer
one command writes the status, the answer, the date and the line in the log. For a default leave out `--status` and
`--answer`.

`node research/delivery/tools/record.mjs decision D01 --why "<reason>" --status approved --answer "<the owner's words>"`

`approved`, also for "you decide", means that the recommendation is built. `overridden` means that the answer is built
instead, so it has to say what. `node research/plan/build-roadmap.mjs` checks the file; what it says about the others is
the work of K5.

Then write into the vision brief what the answers changed, and settle the modules.

## K5 Who does what

1. **You: areas, releases and who gets what.** Write `areas.json` and the releases in `milestones.json`; the features
   need their ids. Then give every point of the vision, every upheld gap, every recommendation and every row of the
   table in the note on rules to exactly one area. What is given to nobody gets lost; what is given to two is written
   twice. With more than one writer keep the list in a file in `research/reports/plan/`, one line for each point with
   its writer: every spawn message is copied from it, and the validator checks the plan against it. What is no feature,
   such as a paper the law asks for, goes to the integrator as a slice or into `owner-actions.md`; what you leave out,
   the owner hears. In a repository with code, what the product already does goes into `visionDeferred` as "there since
   …". With a landing page: an area `SIT`. Set `plan` in `research/delivery/delivery.config.json` to this project: its
   `folders`, its `kinds` of slices, its `testMatrix` (all systems, browsers and screen sizes unless the product cannot
   run there), and `sizing.limit`, about 0.7 of the agents' context window. The default assumes 1M tokens; the owner
   sees the size of the window when they type `/context`. `sizing.scale` is the integrator's.

   ```json
   { "areas": [{ "id": "CAL", "name": "Calendar", "order": 1, "purpose": "See and change bookings.", "whoUsesIt": "The shop",
                 "screens": [{ "id": "week", "name": "The week", "route": "/calendar", "access": "The shop",
                               "states": [], "regions": [] }] }],
     "system": [], "visionDeferred": [{ "ref": "§5.3", "why": "After the first release." }] }
   ```

   You name the screens you already know, each with its address or `null`; the feature writer of the area completes them,
   with the parts, their place and the features on each. An area that has no screen, such as a group of commands, gets
   `"route": null` and `"regions": ["…"]` instead of `screens`. An owner who came with an order of their own ("first they pay,
   then …") finds it again beside the recommended one: write it into `ownerFlow` of `recommended-flow.json`, in their words.

   ```json
   { "releases": [{ "id": "V1", "title": "First version", "goal": "A customer books a repair." }], "milestones": [] }
   ```

2. **Feature writers**, `plan-writer` agents with `research/plan/prompts/features.md`, side by side, each with its own
   areas.
3. **One integrator**, a `plan-writer` with `slices-and-milestones.md` from the same folder: links between areas, slices
   with the screens each one builds, milestones, examples. One head, because the order of a whole product cannot be cut
   in parallel. It starts when every feature file is finished. With a landing page name
   `<skill>/landing-page/brief-template.md`, part 3, in its spawn message and in that of the writer of `SIT`. With a
   server name `<skill>/references/going-live.md` in the message to the integrator and to whoever writes the features of
   the last milestone.
4. **The `plan-validator`** with `validate-plan.md`: always a fresh agent that wrote none of it.
5. **You:** `build-roadmap.mjs --strict` is green, read the validator's verdict and the first milestone, set the
   ledger's rows. The owner sees the plan on the review page (K7), or, in the lean form and whenever they prefer it, in the
   chat: `build-roadmap.mjs --outline` prints it in short. Read it first, put it into the owner's language, and replace
   what they would not understand. A sentence that is unclear there is unclear in the plan, so correct it in the plan too.

**How many feature writers?** Ask how much one agent must read to write an area well, and how strongly areas hang
together. Areas that share objects and words go to one writer. An area with its own field of knowledge (payments, a
file format, a protocol) deserves its own. When the whole product fits in one agent's head, one writer does the
features and the slices too; the validator stays separate. If the owner brings a finished list of features, a writer
only brings it into shape and adds nothing: what seems to be missing goes to the owner as a suggestion.

Each writer leaves a short hand-over note, `research/reports/plan/<AREA>.md`, with what it needs from other areas, the
decisions it proposes and what it left out. The integrator works from these notes, because a JSON file has no place
for doubts.

## Areas

An area is a place in the product as its user would name it: a few screens that belong together, a group of commands, a
part of an API, a module of a library. A screen is what stands in the window at one time, so a site with seven pages is one
area with seven screens. The owner judges the plan by its screens, the designer draws them, and each slice names those it
builds; an area that hides ten of them behind one name cannot be judged. Things that every area needs and no user visits (sign-in, billing, administration, the installer) are
areas too when they have features of their own. Work on the project itself (build, CI, deployment) is no area: it goes
into slices of kind `infra` or `tooling` without features.

Two areas that always change together are one. An area whose purpose needs an "and" is often two.

What the owner wants to remember but not build in this project goes into `parked` of the area's feature file with its reason,
not into an invented last release: it is in no count, and the page shows it folded.

## The independent check

The `plan-validator` gets the files and the vision, not your opinion. It repairs what it can, once, and reports the
rest. `build-roadmap.mjs --strict` checks ids, links, cycles, sizes and coverage. The validator judges what no script
sees: whether this is what the owner meant, whether a stranger could build it, whether something of use comes early
and the greatest risk is tried early.

If the validator doubts the direction or the cut as a whole, bring it to the owner or back to the integrator. Do not
have it polished over.

## Changing the plan later

The plan is changed all the time, but never renumbered: commits, tests and reports name the ids. The steps are in the
project's `research/plan/README.md` and in `delivery-process.md`, sections 4 and 9. What the owner should know from
the start: a wish goes into the vision brief first, then into features, then into slices, and you tell them what it
moves. Once slices are validated, `next-slices.mjs` and `context-budget.mjs` compare the predicted sizes with the measured
ones and say which setting to change; then the slices still planned are looked at again.
