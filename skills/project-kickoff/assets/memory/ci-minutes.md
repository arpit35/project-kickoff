---
name: ci-minutes
description: "GitHub Actions minutes are limited: macOS and full-matrix runs only at release gates, no nightly runs unless the owner asks"
metadata:
  type: project
---

CI has to fit into the minutes of the owner's plan: <how many a month, and when that was looked up>. Windows and above
all macOS runners use up the minutes many times faster than Linux ones.

**Why:** when the minutes are gone, every job fails without having run, until the next month.

**How to apply:** macOS and the full matrix run only at release gates, and only after counting what is left of the month
(`node .github/scripts/minutes.mjs`). Everything else is tested locally. Scheduled runs and anything that costs money
wait for the owner's yes. Related: [[push-per-milestone]].
