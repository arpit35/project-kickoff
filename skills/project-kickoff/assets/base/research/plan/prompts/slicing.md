# Slices, milestones and releases

How the features become pieces that can be built one after the other, or side by side. For the agent that cuts the
plan, and for the coordinator who changes it later. The shapes are in [`../README.md`](../README.md). Numbers here are
settings, with their name, or examples.

Contents: [Dividing the features into slices](#dividing-the-features-into-slices) ·
[Milestones and releases](#milestones-and-releases) · [Worked examples](#worked-examples)

## Dividing the features into slices

A **slice** is a group of closely related features that one agent can build in one session, with tests, and hand back
finished. This step decides how well the building goes. In this order:

1. **Lay the foundation.** Whatever every later slice stands on: the project's skeleton, the checks, the data store,
   sign-in, the way errors and telemetry work.
2. **Find the shortest path** from nothing to the first moment of use. Those features come first; everything else is
   hung onto this path.
3. **Group** the remaining features by what belongs together.
4. **Size** each group, and split or merge.
5. **Order** by dependency and risk.
6. **Write the write sets** and look at what can run side by side; cut again where it pays.

### Cut vertically

A slice goes through all layers and ends in something that can be used: stored, served, shown, tested. Not "all
tables", then "all endpoints", then "all screens". Horizontal slices cannot be proven until the last one is done, and
by then the first one turns out to be wrong. The exception is something many slices stand on, such as a design
system's basic parts or an engine: it is a slice of its own if its criteria can be proven without the later ones.

### What belongs together

Features are closely related when one session would open the same files for both, when they share an object and its
rules, or when one cannot be shown without the other. Together they cost one start, one brief, one validation. Being
small is no reason to be together: two small things from different corners make the agent learn two corners.

### How large

What limits a slice is context, not time: everything the agent reads, writes and tests has to fit into one session,
with room for repairs. `context-budget.mjs` predicts it from the number of features and criteria, the planned lines
and the large files to read, and compares it with limits. All of this is `plan.sizing`; the defaults and their reasons
are in the script. The number of criteria predicts best, because each one is built, tested and proven.

**The limit is a ceiling, not a target.** Cut by what belongs together, then look whether it fits. Room that is left is
no reason to add a feature: the validator reads the whole difference, and finds less in a large one.

**Leave room in the first slices.** The project's set-up is finished after the plan is cut, and gives them more to
provide. One that is planned up to the limit is over it before it begins.

**`scale` moves all figures to your kind of project.** Before the first slice nothing is measured, so judge it by what
an agent has read before it writes its first line (rules, brief, existing code, design documents) and by how much its
tests print. Two examples of the range, not presets: two slices of a small command line tool in a new repository, 11
criteria each, ended at 202,000 and 243,000, which is about 0.3; a large web product with long rules, much code and tests
in browsers is 1, the default. In doubt take the higher one. From the first validated slice on the script compares, and
names the value to set.

| Split when | How |
|---|---|
| It is over a limit | Move out the feature that shares the least with the others |
| A single feature is too large | Along its use: first the simple case from end to end, then the special ones ([below](#a-feature-cut-in-two)) |
| One part waits for something (a key, a decision, another slice) and the rest does not | Cut there, so that nothing waits in vain |
| Half of it is unproven | A spike first (below) |
| It has a user interface in two of the parts in `plan.folders` | Always: each part has its own design rules. Two systems with one design, such as the native apps for two kinds of phone, are one part and one slice; if that is too large, cut along the use. One system before the other is the owner's decision |

| Merge when | Leave apart when |
|---|---|
| One session would open the same files for both, nobody needs one before the other, and together they fit | They only have in common that they are small |
| One cannot be proven without the other | One of them waits for the owner |

A slice far below the limits is fine when it stands for itself. Each one that does not wastes a start and a validation.

### A feature cut in two

Whoever builds one half reads the brief of that half and nothing else. A rule that no half names is built by nobody, and
no criterion misses it. So the entry in `featureSplits` shares out all three:

- **each criterion** to exactly one slice, in that slice's `acceptance` (`"AAA-02 #1"`);
- **each line of `behaviour` and of `states`** to at least one, in `rules`, by its number. A rule that both halves have to
  keep ("no amount is ever rounded") stands in both. The first half gets what its simple case shows to a user, the states
  "empty" and "error" among it; a state that only the later half can reach goes there;
- when a line belongs half to each, write it as two lines in the feature, before you count.

A later **release** takes over a part in another way: it is a feature of its own, with `restOf`
([features.md](features.md#a-feature-in-two-releases)).

### Order

- `dependsOn` names what must be **validated** before: a real need, not a custom. Each one too many takes away a
  chance to run two slices side by side.
- **Shared code first and alone.** What most of the product uses (the stored format, the shell, the router, the
  tokens, the public interface) changes early, in a slice of its own with `sharedCode: true`. Nothing runs beside it.
  Later slices then add to it in their own files.
- **Risk early.** What could sink the product or turn the plan over comes as soon as it can be tried. A **spike** is a
  small slice of kind `tooling` that answers one question with a throw-away experiment under `research/spikes/`: "Does
  the sync hold with a hundred people in one room?" Its criterion is the written answer, with numbers, and what the
  plan does in either case.
- **Tools before the many.** A check that every slice should pass (layout, accessibility, size, API contract) belongs
  before the slices it watches. Added late, everything built before it has to be opened again.
- **Outside services stand behind an adapter** with a local stand-in. So a missing key never holds a slice; the real
  service is checked at the end.

### When somebody signs or an office answers

A signature, an approval or an authority's answer comes from outside, and no agent can bring it about. So it is never a
criterion: the validator judges the slice before anybody signs or is asked.

- **The slice ends when the paper is complete and ready to sign or to send.** It has a kind of its own in `plan.kinds`,
  and its criteria name the content that can be checked. Somebody else's form is named only when it was seen; until
  then the criterion lists what the authority asks for.
- **The brief is enough for it**: each list, form and record it needs stands there by its path. How this project's own
  records look is on one page under `docs/`, which the first of these slices finds there or writes.
- **The signature or the answer is a line in `owner-actions.md`**, with what waits for it. A sign-off that every slice needs
  is a step in section 4 of the process instead.
- **An answer that has not come counts as no.** Plan what the release is without it. What cannot be built without it is a
  slice of its own, whose feature holds the question in `openQuestions`: its brief waits, and nothing else does.

### Write sets, and slices that run side by side

`writeSet` lists the paths a slice may create or change. It keeps two agents out of each other's way, and it shows the
validator what was not asked for. `next-slices.mjs` works out from it which slices may run at the same time. So:

- Give each feature its own folder, and prefer slices of different areas in the same milestone.
- **Hot files**, which everybody wants to change (routes, navigation, exports, translations, settings, one large style
  sheet), hold slices up. Let the foundation arrange that each feature registers itself in its own file.
- Database changes need an order. If two neighbouring slices both change the schema, let one of them bring both
  changes.
- Write paths as narrow as the slice (`src/reports/**`), never `src/**`: a path that covers everything collides with
  everything.
- Name `README.md` where the slice changes how the project is set up, run or configured. Nearly every early one does.
- Do not cut a good slice in two only to run more at once. Each one costs a start, a validation and a merge.

### What a slice entry needs

`scope.out` names what a builder would be tempted to add, with the slice that brings it. What no slice brings stands
there without one, in words for the owner, who reads it in the outline of the plan. `drawings` names the screens of
`areas.json` that the slice builds or changes, and its brief shows their pictures. A screen that has none is drawn by
the first slice that names it, before it is built: in the look of the design of record, in every state, wide and on a
phone. For that its `writeSet` holds the places of that screen, `docs/design/<name>/drafts/<area>-<screen>.html` and
`docs/design/<name>/screens/<area>-<screen>/**`, as soon as there is a design, and never the whole folder, or no two
slices that draw could run side by side. Drawing is also a reason to give the slice less of the rest. `tests` say on which level each criterion is proven. A risk in words
protects nothing: each trap you name has a criterion, a test, or a fault built in on purpose that a test must notice.
`acceptance` holds only what no feature says. `validationTier` is `light` for pure documents and configuration and
`full` for everything else. No hours, no sizes in words: a builder who sees an estimate works to fill it.

## Milestones and releases

A **milestone** is the smallest group of slices after which somebody can newly do something from start to finish. Its
goal is a sentence about that person: "A customer books a repair and the shop sees it", not "Backend finished". Its
scenarios are the proof: what somebody does step by step, what they see, with the real product. If you cannot write
the scenario, the milestone is not one.

- **The first milestone is the foundation, proven end to end.** A walking skeleton: the thinnest version that goes
  through every part (interface, logic, store, build, checks, start on a clean machine), with one real action in it.
  It also contains everything the definition of done expects from each later slice, because otherwise the second slice
  cannot be finished. It holds nothing that only a later release needs.
- **The next one is the shortest path to real use**: the north star in its smallest form. After it every milestone
  makes the product more useful, and the owner could stop after any of them and have something.
- **How long is a milestone?** Its pass tests everything, once. Too short, and testing costs more than building; too
  long, and defects between slices are found late. End it where a new thing can be done, not after a number of slices.
- **The matrix** says where the scenarios run: systems, browsers, screen sizes. It starts from the whole
  `plan.testMatrix` in `delivery.config.json`: Windows, Linux and macOS; Chromium, Firefox and WebKit; phones, tablets,
  laptops and desktops. **Every milestone takes all of it.** Add what the people in the vision brief have besides (an
  old phone, a till, a newer runtime). Leave something out only when nobody can use the product there, with the reason
  under `leftOut`; "it takes long" is none. With browsers one pair goes from the start: `{ "what": "webkit", "on":
  "windows", "why": "nobody uses Safari's engine there" }`. It runs in Linux, and on a Mac by the release. A command line tool has systems only, a phone app its devices. What the
  machine here cannot run is not left out: it waits, and has run by the release ([process, section 8](../delivery-process.md)).

A **release** is what reaches people outside: a group of milestones that ends in a gate. Its last milestone has a
`releaseGate`, a list of points that each need evidence, and stops until the owner signs. How many releases there are
and what they are called depends on when somebody else can use the result and learn something from it. A later release
may stay at the level of features, without milestones, until the first one has been used; the check only notes it. Cut
everything only if the owner wants to approve the whole.

**A date that cannot move** (vision §3.9) decides what the first release leaves out, not how fast anybody works: put
what the first real person needs first, and name what waits for the next release. The decision "What falls first" lists
the parts that can go after that, in their order. Each is a whole slice or more that nothing else depends on, and it
comes late, so that dropping it wastes no finished work. Say in your note how much of the release that is: when little
can fall, the owner should hear it now. No estimate follows from any of this.

**An audit slice before a release** goes over everything together: layout at all sizes, accessibility, security, and
what the slices left behind. It looks for what no single slice can see. Without a user interface it covers messages,
exit codes and documentation instead. Whether a release needs one depends on its size and on what a miss would cost;
in a plan of a few slices the milestone's pass does this.

**Go-live comes last.** Everything is built and tested on a local stack with stand-ins. Real accounts, keys, paid
services, the domain and the deployment come in a milestone of their own, right before the product is put online,
together with a run against the real services. The owner then pays for nothing that is not needed yet. It begins with the
way back to the version before, tried while nobody is there yet, and its gate has a point for each of these that the
product has: the way back, a restored backup, an alarm that reached somebody, the real services.

One exception: an outside service the product stands or falls with (speech recognition in a rare language, a telephone
provider) is the greatest risk, so it is tried early, in one spike, with a trial access from the owner.

## Worked examples

Examples, not targets. Other products divide differently.

**A booking tool for a repair shop** (web app and API). Its features: sign-in by email link, the calendar, booking a
repair, a second mechanic, reminders.

| | First idea | What is wrong | Better |
|---|---|---|---|
| Layers | S1 database, S2 API, S3 screens | Nothing can be tried until S3 | Each slice brings its table, its endpoint and its screen |
| Foundation | S1 "set-up" with sign-in, calendar, CI and design system | Far over the limit, and everything waits for it | S-001 walking skeleton (a page, an endpoint, a stored value, CI, telemetry), shared code, alone. S-002 sign-in on top |
| Grouping | S3 "calendar", S4 "booking", S5 "reminders" | S3 shows an empty calendar, S4 opens the same files again | S-003 calendar and booking together. S-004 a second mechanic and reminders: a reminder goes to the one who does the work, so it cannot be proven with only one |
| Milestones | M0 "backend", M1 "frontend" | No user can do anything after M0 | M0: a person signs in to a running, tested, observed app. M1: a customer books a repair, and the shop sees it |

If the second mechanic and the reminders had been too large together, the reminders would have become the slice after.
A later milestone with invoices and a monthly report can build both at once: each has its own folder, and both only
read the bookings.

**A command line tool that finds duplicate photos.** The skeleton is one command that reads one folder, names two
identical files with the right exit code, and is built and tested for each system. Then slices follow the user's work,
not the program's modules: also find the same picture in another size; show what would be deleted and take it back;
work through a whole disk and go on after a stop. The second picture format is a slice that proves the format
interface; every further one is small and can run beside the others, because each lives in its own folder. The risk,
whether "looks the same" is right often enough, gets a spike before the slice that rests on it. There is no
`uiTooling` and no browser in the matrix, and the scenarios are commands with their output.

**A slice that had to be split.** "Import" with a file picker, three formats, a preview, column matching, undo and an
error report came out far over the limit. Along the use: first the simplest format from choosing the file to seeing
the data, with its errors; then matching columns with preview and undo; then the two other formats, which touch only
their own files. After the first slice people can import; before, they could only have looked at a picker.
