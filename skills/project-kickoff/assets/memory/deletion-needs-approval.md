---
name: deletion-needs-approval
description: "Before deleting files or sections the agents did not make, show the exact list with reasons and wait for a yes"
metadata:
  type: feedback
---

Before deleting files, or removing sections from rules and documents, give the owner the exact list, each with its
reason, and wait. Delete only what they approved, in a commit of its own.

**Why:** what may go is the owner's decision, even though git keeps the history.

**How to apply:** the same goes for branches, containers, volumes and anything online. Not for scratch files our own
agents left behind: look first, delete, and mention it. This goes before [[take-recommendations]].
