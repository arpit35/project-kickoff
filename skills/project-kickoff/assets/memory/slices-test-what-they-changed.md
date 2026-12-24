---
name: slices-test-what-they-changed
description: "A slice runs the tests of what it changed, the milestone runs everything; after a fix only what failed and what the fix touches"
metadata:
  type: feedback
---

Builders run their own new tests, validators the tests related to the change. The complete run, in all browsers and
sizes, belongs to the milestone. After a fix, only the failed tests and those of the code the fix touched run again.

**Why:** waiting for complete runs takes most of the time and finds little that the milestone would not find.

**How to apply:** never ask a slice's agent for a wider run "to be safe", and never narrow the milestone's. The commands
are in `research/plan/delivery-process.md`, "Which tests run where".
