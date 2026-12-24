# Spikes

A spike is a small, throw-away experiment that answers **one** technical question which reading could not settle: does
this library still work in that browser, how fast is this query on real data, does that service accept our file. Use
one when a wrong answer would change the plan.

- One folder for each question: `<short-name>/` with its own `README.md`.
- The `README.md` says: the question; the answer in two sentences, with the date; what was measured and on what; how
  to run it again; what the answer changes in the plan (a decision id, a feature id or a decision record in
  `docs/adr/`).
- Its code never ships. Product code is written new, with its tests, in the slice that needs it.
- It pins its versions, adds nothing to the product's own dependencies, and keeps downloads and results that can be
  made again out of git.
- It needs no account, key or money. If the question does need one, it goes to
  [`../delivery/owner-actions.md`](../delivery/owner-actions.md) instead. The one exception is an outside service the
  product stands or falls with: it is tried early, with a trial access from the owner.
- Research findings that rest on a spike cite its folder as their source, for example
  `research/spikes/<short-name>/README.md`.
