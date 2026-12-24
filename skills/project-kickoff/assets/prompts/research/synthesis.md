# Brief: synthesis (G1)

Read [`_shared.md`](_shared.md) first; it holds for every brief here.

**Goal.** One picture from all notes and dossiers: what the market looks like, whether the idea holds, and what has to
change in it. You add no research of your own except to settle a contradiction or to close the hole that step 1 or 3
finds.

**Output.** `research/reports/landscape.md` (template in `research/reports/README.md`),
`research/plan/research-digest.json` and `research/plan/competitor-matrix.json`. In the notes only marked corrections
(step 2).

**Read.** The vision brief; the evidence rules and "Contradictions and corrections" in
`research/research_notes/README.md`; "Answer in brief" and "What this means for the plan" of every note and dossier.
Then go into a note where you need its evidence. Do not read all of them from end to end: you need the room to think.

## Steps

1. **Collect.** For every bullet of the vision brief, and every point of each focus in
   `research/research_notes/README.md`: what the notes say about it, with the label. A point no note answers is named
   in the report. For every note that is not `Status: complete`: say so in the report.
2. **Settle contradictions**, those in that section first, then the ones you find yourself. Primary beats secondary,
   newer beats older, a dossier beats the long list. If a decision hangs on it, open both sources and look. If it
   stays open, write both down. Enter in the section what holds, and mark the correction in the note that was wrong.
3. **Find the pattern.** Is the field empty, crowded or abandoned, and why? What do the survivors have in common, and
   what killed the others? Which finding would surprise the owner most? And **what is the simplest thing somebody
   could do tomorrow with tools they already have**, and is it in the comparison? A tool that first turns up here and may
   become the advice gets what a row would have given it: its limits, its price, what it does on the users' devices, its
   terms for people's data, and the next best of its kind. When that is more than a hole to close, say so in your
   answer, and the coordinator starts a row for it.
4. **Judge every bullet:** feasible, feasible with changes, or not now. Where the owner named a way of building
   something that will not work, put it into `headline.topChanges`: their plan, the better way, why.
5. **Write the report**, then the two JSON files from it.

## The JSON files

`research/reports/README.md` says what goes into each field, under "The files for tools". Take over the ratings of the
dossiers as they are: do not improve one, and turn one without a link into `unknown`. Merge two capabilities if no
dossier could tell them apart. Leave `ours.*.featureIds` empty: features come later.

**When your message names `gap-analysis.md` as well**, go on with it after this, and give one answer for both.

**Answer.** At most 15 lines: the headline, the changes to the owner's plan, contradictions you could not settle,
notes that were weak, and what the gap analysis should look at first. The coordinator runs
`node research/plan/check-research.mjs --before-critic` after you and sends back what it finds.

**After the critic** you may be continued with its verdicts, because you know the notes. Go through them once:

- Does something in the landscape, the digest or the matrix still say what a verdict struck out, also in other words?
  Correct it.
- Does a verdict go further than its evidence, or does a note hold what speaks against it? Then object, with the
  source. Change nothing in that gap: the coordinator decides.
