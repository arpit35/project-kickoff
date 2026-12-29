# Brief: slices and milestones (the integrator)

Read [`_shared.md`](_shared.md) first; it holds for every brief here.

**Goal.** One plan out of the features of all areas: in which pieces it is built, in which order, and what somebody
can do after each stage.

**Read.** [`slicing.md`](slicing.md), whole: the reasons, rules and examples for the steps below. All
`features/*.json`, all notes in `research/reports/plan/`, `gaps.json`, and the `ours` part of
`competitor-matrix.json`. For the layout of the code: the decisions about the stack, and `README.md` or an ADR where
they name folders. If there is code already, look at its folders, so that write sets name real places. For a landing
page also the template your spawn message names.

**Yours, alone, because nobody else writes now.** All of `research/plan/*.json` except `research-digest.json`, and
`features/*.json` for links and repairs of seams; and `plan.sizing` in `research/delivery/delivery.config.json`. Your
note is `research/reports/plan/slices.md`. In `competitor-matrix.json` and `gaps.json` you fill only the fields named
below.

## Steps

1. **Close the seams.** Go through "needs from others" in every note: put the ids into `dependsOn`. If something is
   needed that nobody planned, add it to the area where it belongs, when a source carries it; otherwise it is a
   question for the coordinator. Where two areas planned the same thing, keep one and point the other to it.
2. **Take in proposed decisions.** Those that change something become entries in `decisions.json`, with status
   `default`, or `open` with `needsOwner` when only the owner can answer them. An open one says in `holdsUp`, once the
   milestones stand, which of them needs the answer first and what waits for it. Each gets `simple`: the choice in two or
   three short sentences for an owner who builds no software: what is chosen, what we recommend, what they would notice or
   pay if it went the other way. No ids; a technique only with what it does for them.
3. **Link the research.** In `gaps.json` fill `becomes` for each gap that is upheld or narrowed: the features, or the
   decision that says why not. Each of these features names the gap in `gapRefs`. In `competitor-matrix.json` fill
   `ours.<capability>.featureIds`; where we leave a capability out on purpose, `note` says why. What was accepted and is
   no feature, such as a paper the law asks for, becomes a slice, or a line for `owner-actions.md` in your note.
4. **Write the milestones as sentences first**: who can newly do what. Then their scenarios, where each result begins
   with the number of the step that brings it ("2: …"). Only then distribute features to them. The first of the project
   is the foundation with a walking skeleton; then the shortest path to real use.
5. **Cut the slices**, one milestone after the other, and save each one:
   - the foundation and shared code first (`sharedCode: true`), then the path to first use, then the rest by what
     belongs together;
   - what the scaffold already expects becomes a criterion of the first slices: the start commands, ports, health
     addresses and settings in `infra/docker/README.md` and in the workflows under `.github/`, and the scripts and
     test projects that the steps in `research/delivery/delivery.config.json` and `research/delivery/steps/` call,
     as far as these files exist;
   - so does every line of [`foundation-checklist.md`](foundation-checklist.md), or your note says why not;
   - vertical: each ends in something that can be used and proven;
   - `dependsOn` only for a real need;
   - `writeSet` as narrow as the work, so that slices of the same milestone can run side by side where that comes
     naturally, and complete: tests, migrations, `README.md` where the set-up or the running changes;
   - `scope.out` with the slice that brings what is left out;
   - for a slice with an interface `drawings`: the screens of `areas.json` it builds or changes, `[]` when it changes none.
     The first slice that names a screen draws it if the design has not, and its `writeSet` names the places of that
     drawing, so what people decide, pay or sign on is named by
     the slice that really builds it, and not by one that only adds a link to it;
   - the decisions it has to know in `decisionRefs`, and the slice in the `impact` of each: go through all decisions once
     for this. Whatever else its builder needs (a limit, a list, a table of values) stands in its features or its scope,
     a long one by its path, because the brief holds nothing more;
   - tests on the level where they prove the criterion most cheaply, and that run where the project's own checks run, in
     CI if there is one: in a fresh clone without history, on every system of the matrix;
   - risks: what could go wrong. Each trap that you, a feature or the notes on the code name gets a criterion or an entry
     in `tests` of the slice that can fall into it; a risk in words protects nothing;
   - `estimate.linesWritten`: code and tests, estimated by comparing with something you know;
   - a spike for each unproven belief that a later slice rests on.
6. **Size them.** Set `scale` as `slicing.md` says under "How large", with the reason in your note. Then
   `node research/plan/context-budget.mjs --write`; if it says "Sizes:", slices were measured already, and you follow it.
   Split what is over the limit. Merge only what belongs together, never because there is room. If a feature is split,
   give each criterion and each rule its owner (`featureSplits`, [how](slicing.md#a-feature-cut-in-two)).
   For a feature that comes in a later release see that `until` says what people do in the meantime.
7. **Look at the order as a whole.** What is the greatest risk, and when do we learn how it turns out? What is the
   first moment of use, and does anything come before it that could come later?
   `node research/plan/next-slices.mjs --lanes <maxAgents>` shows what could start together at the beginning. **When
   several people build** (§3.7), follow the longest chain of `dependsOn` as well, and look for milestones that are a
   single line: there all but one wait. Look for another cut, such as the interface between two areas first and then
   both beside each other, or say in your note what the others do meanwhile.
8. **For each release** the `releaseGate` in its last milestone: points that can each be proven. Where size or risk asks
   for it, an audit slice over the whole before it (layout, accessibility, security, leftovers). Accounts, keys, paid
   services and go-live come last; only a service the product stands or falls with is tried early, in one spike. The
   milestone that opens the product to its people also says how they hear of it, how they switch, and who tells them, and
   its gate has an item for each of these that applies. A tool for one person needs none of them:
   - a page for the first steps, kept true by every slice that changes what it shows;
   - a way to get help, and another to report a security hole in private: `SECURITY.md`, for a site also
     `/.well-known/security.txt`;
   - the legal texts that the research names (privacy, imprint, terms), which say the same as `docs/data-map.md`. A
     lawyer's look takes weeks: it is a line for `owner-actions.md` in your note now, not at the end;
   - where people have accounts: they can delete theirs and take their data along;
   - the licence of the code, also when it is "all rights reserved". Until the owner has chosen, every manifest says
     private and unlicensed; they choose before a repository becomes public.
9. **`matrix`** for each milestone: everything `plan.testMatrix` names, and what the people in the vision brief use
   besides. `--strict` asks for whatever is missing without a reason under `leftOut`; with `"on": "windows"` an entry
   leaves out one browser on one system, as every web project does with WebKit. No browser and no viewport for a
   product without a user interface. A trap you find here (another system, a clone without history) also goes into the
   slice that writes the test.
10. **The stories.** `examples.json`: a few people with different aims who go through the product and between them use
    every `must`. `recommended-flow.json`: the order in which a new user meets the parts, and the first minutes. Each step
    names the `screen` it happens on: a step without one, in a product with screens, is a screen nobody planned. When the
    owner named an order of their own, it stands beside in `ownerFlow` as they said it, and `changes` says what the plan
    does otherwise and why. The stories show whether the plan makes sense as a whole; if you cannot tell one without a
    gap, something is missing in the plan.

A later release may stay at the level of features if your spawn message says so: then it has no milestones yet.

A large plan does not fit into your head at once. Read the features of one release, cut them, save, and go on. Your
note says how far you are and why you cut as you did.

## Check

`node research/plan/build-roadmap.mjs --strict` ends with 0. Read its notes too: each one is either repaired or
explained in your note.
