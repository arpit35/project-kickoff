# Brief: gaps and recommendations (G2)

Read [`_shared.md`](_shared.md) first; it holds for every brief here.

**Goal.** What is missing, in the market and in the owner's own plan, and what to do about each. The owner will decide
on this page.

**Output.** `research/plan/gaps.json` and `research/reports/gaps-and-recommendations.md` (template in
`research/reports/README.md`).

**Read.** The vision brief, `research/reports/landscape.md`, `research/plan/competitor-matrix.json`, the table of
pains in the note that answers the users track (the table in `research/research_notes/README.md` says which file that
is), and "What this means for the plan" and "What to learn" in the other notes. **No gap without evidence that is
already in a note.** If you suspect one and find no evidence, look for it once; if there is none, it is not a gap.

## Where to look

Go through the whole list. Many places give nothing for a given product; go on.

1. **The matrix, by column.** Capabilities that no living product rates `full`, and that a real pain asks for.
2. **The matrix, by row.** What nearly every competitor has and the vision does not. That is no opportunity but an
   entry ticket.
3. **Jobs** nobody serves from start to finish: the steps before and after, where people copy by hand.
4. **Complaints** that repeat across several products and stay unfixed. Ask why they are not fixed.
5. **Ended products** whose users had to go somewhere, or whose cause of death no longer exists.
6. **Segments** nobody serves: too small, too poor, another language, another device, a special trade.
7. **Shifts** in technology, law or price that open a door now.
8. **Trust:** what users fear and nobody promises. Export, privacy, a fair price, a product that will still be there.
9. **Distribution:** a place where the users are and no competitor is.
10. **The owner's own plan.** This half is the more useful one:
    - *missing:* sign-up, roles, import, export, undo, notifications, billing, help, admin, moderation, accessibility,
      deletion of data;
    - *wrong order:* a payoff that comes too late, a login too early, something hard and unproven first or, worse,
      last;
    - *dead ends:* a mechanism that the technology track marks as not working;
    - *too much:* bullets without a pain behind them, and work that a bought or existing part would save;
    - *legal, cost and dependence:* a rule that applies on day one, a cost that grows faster than income, one supplier
      that could end it;
    - *unproven belief:* what must be true and nobody has checked. Propose the cheapest test.

## From gap to recommendation

Fill every field of `gaps.json` for each gap; `research/reports/README.md` says what each means, under "The files for
tools". `critic` is `null` and both lists in `becomes` are empty for now. A recommendation is one thing to do,
concrete enough to become a feature or a decision: "improve onboarding" is none. `simple` is what the owner reads
first: write it for somebody who builds no software.

**Walk through what people have to do themselves**, step by step and in their place: what must be in their hands
first, who has to agree, how long can they keep it up? Write the steps whole, because they are copied from here.

**Hold what you recommend against how and where it will be used**, a finished tool as well as a feature of ours: the
device, the place and the moment that the note on users names. Can the step that decides be done there, with what they
have in their hands? A list of functions does not show it; the maker's help for that device and its own list of wishes
and complaints do. What does not fit, and what has to be done twice because of it, stands in the short version.

**When you recommend a finished product, or a trial of one,** the second best goes into the short version too, with
its price and why it is second. Read in the product's own help what its trial allows without paying, for each point
that has to be tried, and write it beside the steps.

**Rank** by size, then confidence, then how close it is to the north star, then what it costs in the plan. There is no
right number: a gap belongs in the list when somebody would decide something because of it. "What to leave out" and
"Already right in the plan" keep the plan from growing without end. **Write the case against each large recommendation
yourself**, honestly. The critic comes next and will find what you hid.

Keep the questions to the owner few, because a long list is not read: only direction, money, law, brand and what they
are willing to give up. Every one has a recommended answer. All other choices take their recommendation.

**Answer.** First set the report's first line to `Status: complete, critic pending`. Then at most 15 lines: number of
gaps, the most important in one line each, the questions for the owner, and where your evidence is thinnest. The
coordinator runs `node research/plan/check-research.mjs --before-critic` after you.
