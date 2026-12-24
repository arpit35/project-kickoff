---
name: push-per-milestone
description: "Commit each validated slice locally, push once for each milestone; only the main session uses git; never wait for CI"
metadata:
  type: feedback
---

One commit for each validated slice, on the default branch. One push when the milestone's pass is finished, carrying all
of them. Only the main session commits and pushes; it never forces, never skips hooks and never rewrites a pushed
commit.

**Why:** every push runs the whole CI and costs minutes, and half-written work must not get out.

**How to apply:** check `git status` for secrets and stray files, run `node research/delivery/tools/check-records.mjs`,
then push. Start the next slice without waiting for CI; what fails there is repaired before the next milestone's push.
If the push is rejected, stop and ask. Related: [[ci-minutes]].
