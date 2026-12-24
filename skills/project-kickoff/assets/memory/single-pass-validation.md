---
name: single-pass-validation
description: "One validation pass for each slice and one test pass for each milestone; whoever checks also repairs; no second round"
metadata:
  type: feedback
---

A slice is validated once, by a different agent than its builder. That agent repairs the defects it finds and records
each as fixed or deferred. A milestone gets one tester, who works the same way. Validation is never skipped.

**Why:** every round of reject, rework and validate again is another long agent session.

**How to apply:** a defect that is too large, or needs the owner, becomes a follow-up slice, and that slice's validator
closes it. Do not plan a second round. Related: [[slices-test-what-they-changed]].
