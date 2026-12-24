---
name: never-enter-worktrees
description: "The main session never changes its folder into a slice's worktree; use git -C and absolute paths"
metadata:
  type: feedback
---

The main session stays in the repository's main folder. For a slice's worktree it uses `git -C <path>` and absolute
paths, never a plain `cd`.

**Why:** a `cd` into a worktree moves the whole session there, and running agents with it.

**How to apply:** open, check and close worktrees with `node research/delivery/tools/worktree.mjs`. They are made from
the local default branch, since the remote one lacks the commits that are not pushed yet.
