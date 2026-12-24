---
name: no-time-estimates
description: "No time estimates for agents' work, anywhere; the owner sees measured time, and a forecast only from it"
metadata:
  type: feedback
---

Plans, briefs, reports and rules carry no hours. Slices are sized by context. The owner sees the time that finished work
really took, and a forecast computed from it when they ask.

**Why:** early estimates are mostly wrong, people plan by them, and an agent that sees a figure works towards it.

**How to apply:** after each agent run add a row to `research/delivery/actuals.csv`. Agents never open that file.
