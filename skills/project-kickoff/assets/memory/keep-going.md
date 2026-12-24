---
name: keep-going
description: "After a validated slice or a pushed milestone start the next step at once; an owner review never holds finished work"
metadata:
  type: feedback
---

A validated slice is committed and the next one starts, without a report that waits for an answer. The same holds after
a milestone's push.

**Why:** time between steps is lost, and the owner would rather have something changed later than have the work stand
still.

**How to apply:** a review the owner would like to do goes on their list, "before the next gate". Stop only at a `GATE`
row, a rejected push, a review that the project's rules demand, or something only the owner can give. If one milestone
is blocked by such a thing, go on with work that does not depend on it. Related: [[take-recommendations]],
[[keys-come-last]].
