# Brief: technology and feasibility

Read [`_shared.md`](_shared.md) first; it holds for every brief here.

**Goal.** Which parts of the idea work as the owner describes them, which need another way, and which do not work at
all. The most valuable thing this track can find is a mechanism that cannot work, before it is planned.

**Output.** `research/research_notes/technology.md`

## Questions

1. **List the mechanisms.** Go through the vision brief bullet by bullet and write down what each one needs to be true
   technically. Mark those that carry the product: if one of them fails, the idea changes.
2. **Does each of those work today?** Find the official documentation, the known limits, and somebody who has done it.
   Look for the reason it fails: size, speed, browser or device support, offline, third parties that forbid it,
   quotas, accuracy.
3. **Where the owner named a way of building it, is it the right one?** Say what the owner wrote, what the evidence
   says, the better way, and what changes for the user. Be exact and kind.
4. **What exists already?** Libraries, open standards, open data, services. For each: maintained or not, last release,
   licence, who depends on it, what happens if it stops.
5. **Which outside services does it depend on**, and what do their terms allow? Rate limits, resale, storing their
   data, approval processes, prices, a way out.
6. **What is hard here even for good engineers?** Synchronising, offline work, time zones, money, search, permissions,
   live updates, imports from messy files, model quality. How do the best products solve it?
7. **What should be tried and not argued?** Name a spike only for a question that reading cannot settle and that would
   change the plan: the question, the smallest experiment, and what each answer would change.

## In the note as well

A verdict for every mechanism:
`Vision bullet | What it needs | Verdict: feasible, feasible with changes, not now | Evidence | Better way`. For AI
features: the task, how it could be measured, the cost of one use with current prices, what happens when the answer is
wrong, and the simple version without AI.
