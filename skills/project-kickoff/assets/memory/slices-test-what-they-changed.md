---
name: slices-test-what-they-changed
description: "A slice runs its own tests and the older ones its change can have affected, never a whole suite; the milestone runs everything once; after a fix only what failed and what the fix touches"
metadata:
  type: feedback
---

Builders run the tests the slice added or changed, validators also the older ones that are known to use what changed, and
the main flows for shared code. No slice runs a whole suite, not for shared code or a new dependency either, and nothing
runs everything between two slices unless the project has turned on `checkpointEvery`. Everything, in all browsers, sizes
and systems, runs once at the milestone. After a fix, only the failed tests and those of the code the fix touched run
again, also at the milestone.

**Why:** waiting for complete runs takes most of the time and finds little that the milestone's pass would not find.

**How to apply:** never ask a slice's agent for a wider run "to be safe", and never narrow the milestone's first run. A break in an unexpected place is found there, and that is accepted. The
settings and commands are in `research/plan/delivery-process.md`, "Which tests run where".
