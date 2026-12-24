---
name: flaky-tests-are-defects
description: "A test that fails only sometimes is repaired at the cause; there is no known-flaky list and no cure by longer timeouts"
metadata:
  type: feedback
---

A test that fails now and then is a defect. Whoever finds it repairs the cause, or records it so that it gets a fix. A
repeat that passes does not clear it.

**Why:** a list of known flaky tests only grows, hides real races in the product, and makes a red result mean nothing.

**How to apply:** wait for the state and not for a time, take a free port, share nothing between tests, run timing
checks alone. Show that the repair holds with `research/delivery/tools/prove.mjs`. Do not raise a timeout to get green.
