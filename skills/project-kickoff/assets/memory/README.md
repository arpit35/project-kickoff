# Memory seeds

Texts for the memory of a new project: who its people are, and how they want the work done. They are **suggestions, not
facts about this owner**. A memory says "this is how you want it", so nothing is saved before the owner has seen it.

## How to use them (K8, by the main session)

1. **Choose the few that fit this owner**, from the table under [Which to offer](#which-to-offer). First come the
   preferences they showed themselves during the kickoff ("keep it small", "never call me on weekends"): these are worth
   more than any seed. Write them in the same form, with what they said as the reason.
2. **Show them in this owner's words**, one line each, and ask one question: "Shall I remember these, and is anything
   different for you?" Offer nothing that they could not judge; a yes to a sentence they did not understand is not a
   yes. "You decide" takes the list as it was shown. Change the seeds to their words, fill every `<…>`, and remove links
   to seeds that are not saved.
3. **Save it where it belongs.** A memory belongs to the folder in which a session was started, and this session's own
   instructions name that folder.
   - *Started in the project's folder:* read the existing `MEMORY.md` first, leave out what it already says, and
     overwrite no file. Then write the seeds and add the line of each from [`MEMORY.md.tmpl`](MEMORY.md.tmpl).
   - *Started somewhere else:* save nothing here, it would become another project's memory. Write the confirmed texts to
     `research/delivery/memory-to-save.md` in the project, in the form below, and make it the ledger's next step.
   - *No memory in this session:* skip all this; the rules in `CLAUDE.md` are enough.

This README and the template are never copied.

**Rules or memory?** `CLAUDE.md` and `delivery-process.md` hold the project's rules, and every agent sees them. Memory
holds what this owner prefers and why; only the main session reads it, and only on this person's computer. So a rule
needs no memory, and what a whole team has to know belongs in `CLAUDE.md`. Where the two disagree, `CLAUDE.md` wins, and
the memory is corrected.

## The hand-over file

`research/delivery/memory-to-save.md` has to explain itself, because the session that reads it knows neither this skill
nor its seeds:

````markdown
# Memory to save

The owner <confirmed these, or saw them and left the choice to the coordinator> on <date>. First session in this folder: save each block as a file of this project's memory under the name
above it, add its line to `MEMORY.md`, leave out what is there already, then delete this file.

## plain-words.md

Line for `MEMORY.md`: - [Plain words](plain-words.md): everyday words, few questions at a time

```markdown
<the whole confirmed text, with its frontmatter>
```
````

## The form of a memory

One fact for each file, short, with the reason: without it, nobody can tell later whether the fact still holds.

```markdown
---
name: short-name-with-hyphens
description: "One line that lets a later session decide whether to open the file"
metadata:
  type: feedback
---

The fact or preference.

**Why:** the reason.

**How to apply:** what to do, and where it stops.
```

`type` is `user` (who the owner is), `feedback` (how they want the work done), `project` (goals and limits the
repository does not show) or `reference` (where something is). Never store a password, a key, or the path of a file that
holds one.

## Which to offer

| Seed | Type | Owner who does not program | Developer alone | Team |
|---|---|---|---|---|
| `who-is-who` | user | yes: who else uses it, who stands in | yes: what needs no explanation | yes: what this person does and knows; who decides and who approves stands in `CLAUDE.md` |
| `plain-words` | feedback | yes | no | for the member who does not program |
| `pause-when-the-owner-needs-the-machine` | feedback | when agents run on their computer | the same | the same |
| `review-page-on-request` | feedback | when the page was built | the same | the same |
| `ci-minutes` | project | no | when GitHub Actions has limited minutes; a product for Apple devices needs a Mac before the gate | the same |

**Not offered, because the project says it already.** Take one of these only when the project's own file does not say
it, for example an existing repository that kept its `CLAUDE.md`, or as the text for a preference that the owner showed
themselves.

| Seed | Type | Stands in |
|---|---|---|
| `take-recommendations` | feedback | `CLAUDE.md`, "Ask first, then build" |
| `deletion-needs-approval` | feedback | the same |
| `scanner-exceptions-need-the-owner` | feedback | the same |
| `keys-come-last` | feedback | `CLAUDE.md`, "Owner standing rules" |
| `no-time-estimates` | feedback | the same |
| `any-cloud` | project | the same, when there is a server |
| `one-design-skill-per-part` | feedback | the same, when there are screens |
| `delegate-to-agents` | feedback | `CLAUDE.md`, "Delivery" |
| `agents-inherit-the-session` | feedback | the same |
| `keep-going` | feedback | the same |
| `single-pass-validation` | feedback | the same |
| `ledger-before-everything` | feedback | the same, "The ledger" |
| `restarts-strand-agents` | feedback | the same, "The ledger" |
| `slices-test-what-they-changed` | feedback | `CLAUDE.md`, "Verification" |
| `flaky-tests-are-defects` | feedback | `CLAUDE.md`, "Testing" |
| `push-per-milestone` | feedback | `CLAUDE.md`, "Commits" |
| `end-leftover-processes` | feedback | `research/delivery/running-slices.md` |
| `never-enter-worktrees` | feedback | the same |
