# Competitors

| File | Holds |
|---|---|
| `long-list.md` | Every product found, one row each, alive or dead, with the reason it matters. It also proposes which ones deserve a dossier |
| `<product>.md` | One dossier for each chosen competitor, named in lowercase with hyphens |

The capabilities that dossiers rate are in [`../../plan/competitor-matrix.json`](../../plan/competitor-matrix.json),
under `capabilities`; the evidence and access rules are in [`../README.md`](../README.md).

## How to rate

Rate the product as it can be used today, not its roadmap and not its marketing.

| Level | Meaning |
|---|---|
| `full` | Shipped, and does what the definition asks, under conditions our users meet. You read those as well: plan, limits, terms, who needs an account |
| `partial` | Does part of it, or only on some plans, platforms or conditions. The note says which |
| `none` | You looked where it would be documented, and it is not there |
| `unknown` | You could not tell. The only level without a source, and never a guess |

**Similar and dangerous are two different things.** A product can look nothing like ours and still take our users: a
spreadsheet, a general AI assistant, a feature inside a tool they already pay for. So a dossier answers both questions
separately.

## Dossier template

Keep what a rating, a gap or a decision can rest on; leave a part out when there is nothing to say.

```markdown
Status: in progress | complete | blocked, <why>

# <Product>

As of: YYYY-MM-DD
Id: <same id as in competitor-matrix.json>
Link: https://…
State: active | stale | acquired | discontinued (last release and its date, with a link)

## In brief

Three lines: what it really is, who uses it, and the one thing the owner must know about it.

## How it works, step by step

What a user does from the first visit to the result, next to our planned way. Where is it shorter or longer than ours?

| Step | There | Our vision |
|---|---|---|

## How deep it goes

Real limits: sizes, platforms, languages, integrations, what is missing.

## Traction

Users, customers, funding, team, release rhythm. What is attention and what is use.

## What users say

- **Praise:** … (link)
- **Complaints:** … (link)
- **What they keep asking for:** … (link)

## Price

Every plan, what is free, where the limits bite, date read.

## Capabilities

| Capability id | Level | Note | Source |
|---|---|---|---|

## Similar, and dangerous?

- Similar in: … Different in: …
- Danger: high | medium | low, for which users, and why. Could it grow into our space, and what would that take?
- Who should pick them over us, and why. Who should pick us, and why.

## What to learn

| Idea | Take it or avoid it | Vision bullet | Source |
|---|---|---|---|

## For a dead product: why it ended

The cause, and how you know it. Is it a verdict on the idea, on how it was run, or on who bought it?

## Seen first hand

What you read in documentation or source code or tried in a public demo; or "nothing".
```
