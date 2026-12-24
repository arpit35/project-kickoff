---
name: pause-when-the-owner-needs-the-machine
description: "When the owner says that they need the machine, every agent stops now, nothing new starts, and all continue afterwards with their context"
metadata:
  type: feedback
---

When the owner needs the machine, all running agents pause at once. Nothing runs meanwhile, not even small checks, and
no new agent starts.

**Why:** builds and browser tests take the whole computer, and the owner's own use of it comes first.

**How to apply:** tell each agent to end its own runs, bring its report up to date with the waiting steps and their
commands, set its status to `paused` and hand back. Afterwards continue each one by its id. Editing records in the
meantime is fine.
