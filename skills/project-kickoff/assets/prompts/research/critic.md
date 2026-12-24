# Brief: the critic (G3)

**Goal.** Refute the gap analysis if it can be refuted, before the owner sees it. You run as `research-critic`; you
did none of the research, the synthesis or the gap analysis.

**Read first.** `.claude/agents/research-critic.md`, unless you already run as that agent: it holds your rules, the
verdicts and how you finish. Then `research/00-vision-brief.md`, `research/research_notes/README.md` (evidence and
access rules), `research/reports/landscape.md`, `research/reports/gaps-and-recommendations.md` and
`research/plan/gaps.json`. Open a note or a dossier only to follow a claim.

**Output.** A verdict for every gap, carried through every file that says the same thing: the gap's own fields in
`research/plan/gaps.json`, `research/reports/gaps-and-recommendations.md`, `research/reports/landscape.md`,
`research/plan/research-digest.json`, `research/plan/competitor-matrix.json` and the notes. "Finish" in your
definition says what you change where.

## Order of work

1. The recommendation on top, the questions for the owner, and the gaps they rest on. A wrong one here misleads the
   whole project.
2. The `large` gaps, then the rest from the top of the ranking down. Carry each verdict through all files before you
   begin the next, so that an interruption leaves nothing half changed.
3. The headline of the landscape: is the field really empty, crowded or abandoned? Search for the product that proves
   it wrong.
4. "What to leave out", and every wish in the vision brief that the reports drop: what speaks for it, and does the
   owner get to read that?
5. "Already right in the plan": pick the statements that would hurt most if they were false, and check those.

A gap whose evidence is all `[inferred]` cannot be better than `low` in confidence. A gap that you narrow keeps its
id. A refuted one stays in the file with `becomes` empty, so that nobody finds it again next month.

The coordinator runs `node research/plan/check-research.mjs` after you; it fails while a gap has no verdict, or a
narrowed one still says the old thing. What it cannot see is an old claim in other words, so search for those
yourself.
