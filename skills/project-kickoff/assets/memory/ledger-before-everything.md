---
name: ledger-before-everything
description: "Every step is a row in research/PROGRESS.md with its agent id, so a limit, a crash or a restart loses nothing; no timer to resume"
metadata:
  type: feedback
---

Each step has its row in `research/PROGRESS.md` before it starts: status, dependencies, agent id, output. Agents write
their output section by section. At the start of a session the ledger is read first and unfinished work is resumed.

**Why:** usage limits, crashes and closed windows are normal in a long project, and doing work twice is the expensive
part.

**How to apply:** continue an interrupted agent by its id, so that it keeps its context; if it cannot be reached, start
a new one with the same brief plus "continue from the partial file". Never pass a `GATE` row while resuming. Set no
timer that wakes the session: each wake reads the whole conversation again. Related: [[restarts-strand-agents]].
