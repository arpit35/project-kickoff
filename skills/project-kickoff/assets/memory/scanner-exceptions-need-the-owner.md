---
name: scanner-exceptions-need-the-owner
description: "Never add or widen an exception in a security scanner without the owner's yes to that exact entry"
metadata:
  type: feedback
---

An exception for a secret, code, dependency or image scanner is added only after the owner has approved that exact
entry. Each new one needs its own yes.

**Why:** an exception weakens a check that protects the owner, and a false positive looks just like a real finding to
someone in a hurry.

**How to apply:** first try to remove the cause (change the test data, update the package). If that is not possible, put
the exact entry, as narrow as it can be, on `research/delivery/owner-actions.md` with what it unblocks, tell the owner,
and go on with other work.
