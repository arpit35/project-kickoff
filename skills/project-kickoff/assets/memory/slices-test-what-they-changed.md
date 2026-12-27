---
name: slices-test-what-they-changed
description: "A slice runs its own tests, a checkpoint every few slices and the milestone run everything once; after a fix only what failed and what the fix touches"
metadata:
  type: feedback
---

Builders and validators run the tests the slice added or changed, and no others. After every few slices a checkpoint run
takes every test in one browser. Everything, in all browsers, sizes and systems, runs once at the milestone. After a fix,
only the failed tests and those of the code the fix touched run again, also at the milestone.

**Why:** waiting for complete runs takes most of the time and finds little that the next checkpoint would not find.

**How to apply:** never ask a slice's agent for a wider run "to be safe", and never narrow the milestone's first run. The
settings and commands are in `research/plan/delivery-process.md`, "Which tests run where".
