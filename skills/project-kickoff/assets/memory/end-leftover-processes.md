---
name: end-leftover-processes
description: "Look for test runs left behind before an agent starts and after one is stopped; no time limits on commands"
metadata:
  type: feedback
---

Before an agent starts that tests, and after a task is stopped, look for processes left behind with `node
research/delivery/tools/machine-lock.mjs leftovers`. While agents work, keep `watch-stuck.mjs` running in the
background.

**Why:** a hung test run makes no noise. It slows down everything beside it, for hours, until somebody asks.

**How to apply:** end only processes that this project started, after looking at their command line; ask the owner about
any other. Put no time limits on commands, because they also end long runs that are fine. Restarting or clearing Docker
needs the owner's yes each time, since other projects may use it.
