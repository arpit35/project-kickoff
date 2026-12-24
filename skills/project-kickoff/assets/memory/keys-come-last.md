---
name: keys-come-last
description: "Never hold a slice for a key, an account or an outside service: build all of it with a stand-in, check the real one when the key comes"
metadata:
  type: feedback
---

Work that needs a key, an account or an outside service starts without it. The whole feature is built, the real adapter
included, and tested against a local stand-in. The check against the real service runs when the owner hands over the
key.

**Why:** waiting for accounts stops the building, although little of the work depends on them.

**How to apply:** record what only the real service can prove as owed, in `research/delivery/owner-actions.md`, with the
exact command. Never call it passed before that. Never use the owner's own logins instead. One exception: when the
product stands or falls with an outside service, ask early for a trial access to that one, and try it in a spike.
Related: [[any-cloud]].
