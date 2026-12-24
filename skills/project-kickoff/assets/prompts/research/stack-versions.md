# Brief: stack and versions

Read [`_shared.md`](_shared.md) first; it holds for every brief here.

**Goal.** The stack this project should start with, with versions that are current today, and the approved list of
dependencies the owner can say yes to once.

**Output.** `research/research_notes/stack.md`

**Read first.** `technology.md`; section 3 of the vision brief (what the owner requires or rules out);
`references/stack.md` in the skill's folder, which your spawn message names: it holds the default stack. The default
stands unless this product gives a reason against it. This track runs late, because versions age.

## Questions

1. **Does the default stack fit this product?** Go through its parts. For each: keep, change or leave out, with the
   reason from the vision or from `technology.md`. A command-line tool needs no frontend, and a small site needs no
   job queue.
2. **What does the owner already know and run?** A stack the owner cannot read or host is a cost.
3. **The current stable version of every part**, read today from its release page or registry: version, date, support
   end, licence. Note majors that are weeks old, and parts that do not work together yet: read the peer requirements
   and the open compatibility issues.
4. **Which extra libraries does the product need**, beyond the default? For each the serious candidates: what it saves
   us, last release, size, licence, known security problems, and what we would do without it. Prefer few, maintained
   and boring.
5. **What is about to end?** Runtimes near the end of support, deprecated services, announced breaking changes.
6. **Which licences are a problem** for how the owner wants to earn or publish?

## In the note as well

- **Version table:** `Part | Version | Released | Supported until | Licence | Source`.
- **Approved-dependency proposal:** `Name | Used for | First needed in which area | Licence | Instead of`. The owner
  approves this list once; anything outside it needs a new yes.
- **Decisions to put to the owner:** only real choices, each with its options and a recommendation. Everything else
  takes the recommendation.
