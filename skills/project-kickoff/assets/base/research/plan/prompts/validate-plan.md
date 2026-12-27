# Brief: check the plan

Read [`_shared.md`](_shared.md) first; it holds for every brief here.

**Goal.** Find what would go wrong if building started tomorrow, and repair it while it still costs only a sentence.

**Yours.** All of `research/plan/*.json` and `features/*.json`, for repairs, and
`research/reports/plan/validation.md`. Nobody else writes in them now. The notes of the writers in
`research/reports/plan/` are worth reading after you have your own picture: they name their doubts.

**Sample or everything?** Every point of the vision, every `must` with all its criteria, every slice up to the first
moment of use and everything about shared code, sign-in, money and personal data: whole. The rest: enough of it from
every area that you could say how good it is; if a sample shows the same mistake twice, look at all of that area.

## Checklist

**Vision and research**

- [ ] Every point is fulfilled in its meaning, stands in `visionDeferred` with its reason, or is covered by a decision
  that names it. Constraints and "must not become" too.
- [ ] No feature without a source. Nothing in the plan that a gap marked as refuted had asked for.
- [ ] Each gap that is upheld or narrowed has become a feature or a decision, in the form the critic left it in.
- [ ] Every recommendation the owner accepted, and every row of the table in the note on security and rules, stands in a
  slice or in `research/delivery/owner-actions.md`. For each that does not, your report tells the owner that it is not in
  the plan.
- [ ] The owner's answers are followed everywhere, also where they overrode a recommendation.

**Features**

- [ ] Each one could be built from its entry alone. Terms mean the same in all areas.
- [ ] Each criterion can be proven, has one result, and names numbers where it matters. The unhappy cases are there.
  A text on a screen is held by what it tells people, and by its words only when the owner has approved them.
- [ ] States, security and observability say something about this feature, and not what could stand under any other.
- [ ] `must` is really a must. Open questions are answered or go to the owner.
- [ ] No sentence sends the reader away for a rule ("as it stands there", "the rest comes later"). A feature cut in two
  shares out every criterion and every line of `behaviour` and `states`, and each half makes sense by itself.

**Screens** (only when people look at the product)

- [ ] Each screen is one that stands in the window at one time, and each can be reached: follow `opens` and the addresses
  from the first one. The steps of the examples walk through them without a jump.
- [ ] The parts of a screen are those a user would point at, and they stand where they can stand. Count the features in a
  part: one that holds most of its area is a screen nobody cut.
- [ ] Name three screens of the first release, one on which somebody decides or pays among them. Lay the drawing of each
  beside the criteria of its features, or its plan while there is no drawing: what does a criterion ask for that has no
  place there, and what stands there that no criterion asks for?
- [ ] Every screen of the first release has a drawing, or a slice that draws it before it builds it. The most important ones
  do not wait for that: your report names those that a designer should draw first.

**Slices** (the rules: [`slicing.md`](slicing.md))

- [ ] Each one ends in something that can be used and proven, and its features belong together, not only because there
  was room.
- [ ] The first slice can start now: no missing account, no open question, no decision it lacks.
- [ ] Dependencies are complete and real. Shared code comes first and alone. The greatest risk is tried early, with a
  spike where a belief is unproven.
- [ ] Write sets are as narrow as the work and name every place the work needs, tests, migrations and `README.md` too.
  No slice has a user interface in two parts.
- [ ] The first slices bring what the scaffold expects: start commands, ports, health addresses, test projects.
- [ ] `scope.out` names what a builder would be tempted to add.
- [ ] Tests fit the criteria: nothing that needs a browser is planned as a unit test, nothing simple only through the
  browser.
- [ ] Each planned test runs where the project's own checks run, in CI if there is one: in a fresh clone without
  history, on every system of the matrix, without files or programs that only this computer has.
- [ ] Each trap that somebody named (a feature, a slice's `risks`, a milestone's matrix, the notes on the existing code)
  stands in the slice that can fall into it, and a criterion, a test or a fault built in on purpose would show it there.
- [ ] What the definition of done asks of every slice (`research/plan/delivery-process.md`, section 6) is made
  possible by the first milestone.
- [ ] No criterion waits for a signature or for an answer from outside, and the plan says what happens after a no and when
  nothing comes ("When somebody signs or an office answers" in `slicing.md`).
- [ ] The briefs are enough. Print those of the first two slices (`node research/plan/make-brief.mjs S-001 --stdout`) and
  read them as the one who builds, with nothing else open: every question you would have to ask (which limits, which
  list, where the photos lie) is a fault of the plan. Repair it there, and look for the same fault in the other slices.

**The foundation, as a step of its own.** When the rest is done, take [`foundation-checklist.md`](foundation-checklist.md)
and go through it line by line with nothing else in mind, because the one who cut the slices had the features in mind:

- [ ] For each line write down the criterion that asks for it, with its slice, or the reason why this product does not need
  it. A line that only sounds familiar is missing: the point is what it says, not its topic.
- [ ] What is missing you write as a finished sentence, "Given … when … then …", into the slice that builds its part. Then
  look at the sizes again.

**Milestones**

- [ ] After each one, somebody can newly do something. Its scenarios prove exactly that, step by step, with what is to
  be seen, and each result names the step that brings it.
- [ ] The first moment of use comes as early as it can. When several people build, no milestone is a single line without a
  word on what the others do.
- [ ] With a date that cannot move, the parts in "What falls first" can really be dropped alone, and they come late.
- [ ] The matrix fits the people in the vision brief. Each release ends in a gate with points that can be proven, and
  has an audit slice before it when its size or risk asks for one. The gate that opens the product to others asks for the
  first steps, a way to get help and to report a security hole, the legal texts and the licence, as far as they apply.
- [ ] Accounts, keys, paid services and go-live come last, and nothing earlier waits for them. An outside service the
  product stands or falls with is tried early, in one spike.

**As a whole**

- [ ] The worked examples can be told from start to finish without a gap.
- [ ] The people it is for hear of it: the milestone that opens it to them says who tells them, where, and how somebody
  who does it the old way today switches.
- [ ] An exception you accept is written into every text that claims the opposite: the feature, its criteria, the
  changelog that is planned. If a report claims it, name the sentence for the coordinator.
- [ ] No estimate of time anywhere.
- [ ] No secret, no private data about the owner, no name of a real person in an example.

## Report

`research/reports/plan/validation.md`, saved after each part of the checklist:

```markdown
Verdict: ready | not ready

## In short
Three to six lines: how good is the plan, and what was its greatest weakness?

## Repaired
| Where | What was wrong | What stands there now |

## For the owner or the coordinator
| What | Why it matters | Recommendation |

## Accepted
Risks that stay, each with what would show us that they come true.

## What I checked
Whole: … Samples: … Not checked: …
```

`Verdict: not ready` only when something is left that you could not repair and that would turn the plan over.
