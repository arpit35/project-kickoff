---
name: restarts-strand-agents
description: "A restart ends the commands agents wait for; they look completed but are half done. Run watch-stuck.mjs --once afterwards"
metadata:
  type: feedback
---

When Claude Code restarts, the background commands of the agents are gone. An agent that was waiting for one is never
woken, and the list shows it as completed.

**Why:** a stranded agent looks finished, so half-built work can lie unnoticed for hours.

**How to apply:** at the start of a session, and after every restart, run `node research/delivery/tools/watch-stuck.mjs
--once` and continue each stranded agent from its report. What counts as done is the status in the output file, not the
list. When agents are continued, tell the owner that "completed" a few seconds later only means that they are waiting
for their own run.
