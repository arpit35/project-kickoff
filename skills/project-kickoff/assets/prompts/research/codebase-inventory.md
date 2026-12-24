# Brief: inventory of the existing code

**Goal.** What is in this repository, what works, and how far it is from the vision. Only when the repository already
has code. It runs first, because every other track and the plan depend on it.

**Output.** `research/research_notes/codebase.md`

The evidence labels and the shape of the note are in `research/research_notes/README.md`. This brief is for a general
agent with a shell, not for the market researcher: it reads the repository and needs no web.

**Change nothing in the repository and install nothing.** `git log`, `git status` and `git ls-files` are fine. Never
open `.env` files, keys or credentials; note that they exist, and whether git tracks them.

**You may run code** that needs no installation, no network, no keys and no running service, and that writes only into
a temporary folder: the existing tests, and small snippets that call the code. Read it before you run it, and when it
leaves files beside itself, such as caches, run it on a copy in the temporary folder. Trying the main functions on odd
input (empty, broken, very large, another language or time zone) often shows more than reading does. The note says
what you ran and what came out.

## Questions

1. **State of the repository.** Branch, last commits, how active, uncommitted or untracked work, size by folder.
2. **Stack.** Languages, frameworks, versions as pinned, package managers, build, how it is run. What is out of
   support?
3. **What does the product do today?** Every feature a user can reach, with the files that hold it. Go by the code and
   not by the README, and mark where they disagree.
4. **How is it built?** Parts, data model, where state lives, the API, sign-in, outside services. The few ideas that
   shape everything.
5. **Tests and checks.** What is there, what it covers, what CI does. Would the tests notice if a central function
   returned something wrong?
6. **What will hurt?** Half-finished parts, copies, missing error handling, security problems, secrets in the history
   (say where, never the value), licences.
7. **Rules that already exist:** `CLAUDE.md`, contribution guides, linters, commit style, `.claude/`. The kickoff must
   fit them, not flatten them.

## In the note as well

- **Coverage of the vision:** `Vision bullet | done, partly, not there, in conflict | Files | Remark`.
- **Keep, change, replace:** for each large part, with the reason. Prefer keeping what works and has tests.
- **What the scaffold will meet:** files of the kickoff that already exist here, and how to merge each.
- Every statement about the code carries a file path, and says whether you read it or ran it. "Done" means at least
  that you saw it in the code.
