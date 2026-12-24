---
name: review-page-on-request
description: "Rebuild the review page only when the owner asks, with all changes at once; the local copy is the real one"
metadata:
  type: feedback
---

The review page is not rebuilt or published after each slice. When the owner asks, bring in everything since the last
time at once. The local build in `research/artifact/dist/` is the source of truth; an online copy is exactly those
files.

**Why:** an update after every slice costs more than it tells anybody. With one source, an online copy that is lost can
be made again and is the same.

**How to apply:** build locally, open it and look, tell the owner the path. Publish only when asked, and never edit the
online copy.
