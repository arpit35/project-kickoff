---
name: pause-when-the-owner-needs-the-machine
description: "When the owner says that they need the machine, every agent stops now, nothing new starts, and all continue afterwards with their context"
metadata:
  type: feedback
---

When the owner needs the machine, all running agents pause at once. Nothing runs meanwhile, not even small checks, and
no new agent starts.

**Why:** builds and browser tests take the whole computer, and the owner's own use of it comes first.

**How to apply:** tell each agent to finish the edit it is at or take it back, start nothing more, end its own runs,
write the exact next command into its report and hand back. Wait for each reply; never end an agent by force, because
its half-made change stays behind. Then record the pause. Afterwards continue each one by its id. Editing records in the
meantime is fine.
