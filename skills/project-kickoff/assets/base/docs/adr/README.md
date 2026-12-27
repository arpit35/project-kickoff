# Architecture decision records

One file for each architectural decision, numbered in order. A record says what forced the choice, what was chosen, and what follows from it, so that nobody has to
guess later, or argue the same point twice.

Write one when a slice changes the repository layout, the stack, a public contract, how data is stored, how parts talk to each other, or how the product is
secured, observed or deployed. A choice inside one feature does not need one; the slice's report is enough.

- Copy [`0000-template.md`](0000-template.md) to the next free number, with a short name in the file name.
- Keep it under a page or two. Link to the research and to the entry in `research/plan/decisions.json` instead of repeating them.
- **A record is not rewritten.** When a decision changes, write a new record and set the old one's status to "superseded by NNNN". Only the status line of an old one may change.
- When two slices run side by side, the coordinator gives out the numbers in the briefs, so that they do not collide.

| Record                            | Decision          | Status   |
| --------------------------------- | ----------------- | -------- |
| [0001](0001-repository-layout.md) | Repository layout | accepted |
