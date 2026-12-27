# Reports

| File | Answers | Written by |
|---|---|---|
| `landscape.md` | What is out there, and what does it mean for our idea? | the synthesis step, from the notes |
| `gaps-and-recommendations.md` | What is missing, in the market and in our own plan, and what should we do about it? | the gap analysis, then corrected by the critic |

When the project ended with the research, `first-steps.html` (or `.md`) holds what the owner does instead. The same content as the
two reports, for tools, is described [below](#the-files-for-tools).

Rules for both reports: the first line is the status, as in every note, and the gap report is finished only when it
says `complete, critic done`; then the answer comes first; every claim links its source or the note that holds it;
nothing appears here that is not in a note; plain words, because the owner reads these; and no more than a decision
needs, with the short version readable alone.

## The files for tools

Scripts read these three in [`../plan/`](../plan/), so their shape is fixed. `risks`,
`openQuestions`, `strengths`, `weaknesses` and `alternatives` are lists of plain texts. A `source` is one https link,
or for our own work the path of a file in the repository. After every change run
`node research/plan/check-research.mjs`; with `--before-critic` while gaps wait for a verdict.

- `research-digest.json`
  - `headline`: `whiteSpace` (what nobody offers), `positioning` (one sentence), `simple` (the same for somebody
    outside the trade), `topChanges` (`area`, `ownerPlan`, `recommended`, `why`).
  - `topics`: one for each note: `id`, `title`, `notesFile` (the path from the project's root, such as
    `research/research_notes/users.md`), `verdict` (`feasible`, `feasible-with-changes`, `not-now`), `simple`,
    `summary`, `recommendation`, `keyFindings` (`finding`, `confidence`: `verified`, `reported` or `inferred`,
    `source`), `risks`, `openQuestions`. Only findings that decide something.
  - `competitors`: every product worth showing: `id`, `name`, `category`, `status` (`active`, `stale`, `acquired`,
    `discontinued`), `whatItDoes`, `pricing`, `strengths`, `weaknesses`, `lesson`, `url`, and `notesFile` when it has a
    dossier: the page opens it from there.
- `competitor-matrix.json`
  - `asOf` (the date), `method` (two sentences on how the ratings were made), `levels`, `groups`, `capabilities`
    (`id`, `name`, `group`, `definition`).
  - `competitors`: one entry for each living product with a dossier (or, when there are no dossiers, with a rating
    table in the long list): `id` as in the digest, and `ratings` with **every** capability: `level`, `note`,
    `source`. Only `unknown` may lack a source.
  - `ours`: one entry for each capability: `featureIds`, the features that answer it, and a `note` on what we do or
    plan.
- `gaps.json`, for each gap: `id` (`G01`, never used again), `title`, `whoFeelsIt`, `whoServesItToday`, `evidence`
  (`claim`, `source`, `confidence` as for findings), and
  - `kind`: `market` (somebody is not served), `product` (missing, too much, or in the wrong order in our plan),
    `technical` (does not work as planned), `trust` (law, privacy, security, lock-in), `distribution` (reaching
    people, and earning).
  - `size`: `large` decides whether people choose or can use the product at all; `medium` decides whether they stay;
    `small` is pleasant to have.
  - `confidence`: `high` needs at least two independent sources, one of them verified; `low` when everything is
    inferred.
  - `recommendation`: one thing to do, concrete enough to become a feature or a decision.
  - `simple`: the gap and what we would do about it, in two or three short sentences for an owner who builds no
    software: what people cannot get today, what we propose, what the owner would notice. No ids, no terms of the
    trade. The critic rewrites it when its verdict changes the gap.
  - `alternatives`: a list of texts, one for each real alternative with the reason it loses, "do nothing" among them:
    `["Do nothing: teams go back to the spreadsheet after a holiday.", "A daily email: it is the first thing people switch off."]`.
  - `costOfIgnoring`: what happens then, and to whom. Not a threat; if nothing much happens, the gap is small.
  - `critic`: `null` until the critic has been there, then `verdict` (`upheld`, `narrowed`, `refuted`) and `note`. A
    narrowed gap also has `was`, the old text of each field that changed, and in `evidence` the claims struck out:
    `{ "size": "large", "evidence": ["Nobody offers this."] }`. The gap's own fields say what is true now; the check
    compares the two.
  - `becomes`: `featureIds` and `decisionIds`, filled when the plan takes the gap up. A refuted gap becomes nothing
    and stays in the file, so that it is not found again.

## Template: `landscape.md`

```markdown
Status: in progress | complete | blocked, <why>

# <The finding as a sentence, not a topic>

As of YYYY-MM-DD. Built from <n> notes and <n> dossiers.

## The short version

Five to eight lines: is the field empty, crowded or abandoned; who really competes for these users, including doing nothing;
is the idea feasible; what must change in it.

## The market and who is in it

Groups of products, not a list. For each group: what it does well, where it stops. Which products died, and why.

## The people and their problem

What they do today, what hurts, what they pay for now. How sure we are, and that desk research spoke to nobody.

## What holds and what does not, bullet by bullet

| Vision bullet | Verdict: feasible, feasible with changes, not now | Why | Note |
|---|---|---|---|

## Parts of the idea that should change

One short section each: the plan as the owner put it, what the evidence says, the better way, what it costs to switch.

## Money

What people pay, what running it costs, what must be true for the numbers to work.

## Rules and risks

Law, privacy, security, licences, dependence on one company.

## What we do not know

Open questions, and the cheapest way to answer each.
```

## Template: `gaps-and-recommendations.md`

```markdown
Status: in progress | complete, critic pending | in progress, critic | complete, critic done

# <The most important recommendation as a sentence>

As of YYYY-MM-DD. Critic: <n> upheld, <n> narrowed, <n> refuted.

## The short version

Up to ten lines the owner can decide on without reading further.

## Questions only the owner can answer

Few, because a long list is not read. Each with the recommended answer, the case against it, what changes in the plan either way, and what each answer asks of the owner: money at once and per month, their own work.

## Ranked list

| # | Gap | Kind | Size | Confidence | In the plan today | Cost to take | Critic |
|---|---|---|---|---|---|---|---|

"In the plan today": missing; there but too late; there but thin. "Cost to take", without time: a line in a feature, a new feature, a changed decision, a changed direction.

## G01. <Title>

- **What is missing:** …
- **Who feels it, and what they do today:** …
- **Evidence:** … (link, label), … (link, label)
- **Recommendation:** …
- **Other ways, and why not:** …
- **The case against:** …
- **If we ignore it:** …
- **Critic:** upheld | narrowed | refuted, because …

## What to leave out

Things others have that we should not build, and wishes we would drop, each with the reason and what speaks for it.

## Already right in the plan

Short. What the research confirms, so that nobody reopens it.

## Refuted

Gaps the critic refuted, one line each with the reason, so that they are not found again next month.

## What this rests on

Where the evidence is thin, what could not be read, what only talking to real users can settle.
```
