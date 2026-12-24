---
name: delegate-to-agents
description: "Research, planning and building go to spawned agents, at most maxAgents at once (delivery.config.json); the main session coordinates"
metadata:
  type: feedback
---

Work that reads or writes a lot goes to spawned agents, as a rolling queue of at most `maxAgents` at once. The main
session writes briefs, reads short summaries, keeps the ledger, commits and talks to the owner. It does not research or
build itself.

**Why:** the main session's context has to last for the whole project, and it is the only place that knows all of it.

**How to apply:** agents write to files and answer in a few lines. The number stands in
`research/delivery/delivery.config.json` and nowhere else; when the owner names another one, change it there. Related:
[[agents-inherit-the-session]], [[ledger-before-everything]].
