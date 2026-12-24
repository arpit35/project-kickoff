// The files that building in slices stands on: its roles, its records and its tools. They are the same
// in every project. What else belongs to a project comes from the templates of the base and of the
// modules it chose; those are read from their folders, never from a list in the code.
// A path that ends in "/" is a folder that must hold at least one file.
export const CORE = [
  'CLAUDE.md',
  'README.md',
  '.gitignore',
  '.claude/agents/slice-implementer.md',
  '.claude/agents/slice-validator.md',
  '.claude/agents/milestone-tester.md',
  'research/README.md',
  'research/PROGRESS.md',
  'research/00-vision-brief.md',
  'research/plan/areas.json',
  'research/plan/decisions.json',
  'research/plan/slices.json',
  'research/plan/milestones.json',
  'research/plan/examples.json',
  'research/plan/recommended-flow.json',
  'research/plan/research-digest.json',
  'research/plan/competitor-matrix.json',
  'research/plan/gaps.json',
  'research/plan/delivery-process.md',
  'research/plan/prompts/slicing.md',
  'research/plan/build-roadmap.mjs',
  'research/plan/check-research.mjs',
  'research/plan/context-budget.mjs',
  'research/plan/next-slices.mjs',
  'research/plan/make-brief.mjs',
  'research/plan/make-validator-brief.mjs',
  'research/plan/make-milestone-brief.mjs',
  'research/delivery/README.md',
  'research/delivery/running-slices.md',
  'research/delivery/followups.md',
  'research/delivery/decisions-log.md',
  'research/delivery/owner-actions.md',
  'research/delivery/actuals.csv',
  'research/delivery/delivery.config.json',
  'research/delivery/templates/',
  'research/delivery/tools/verify.mjs',
  'research/delivery/tools/machine-lock.mjs',
  'research/delivery/tools/prove.mjs',
  'research/delivery/tools/record.mjs',
  'research/delivery/tools/watch-stuck.mjs',
  'research/delivery/tools/worktree.mjs',
  'research/delivery/tools/check-records.mjs',
  'research/artifact-requirements.md',
  'research/artifact/build-data.mjs',
];

/** What the phases leave behind. A small project may skip a phase, so these are only warnings. */
export const EXPECTED_OF_RESEARCH = {
  'research/reports/landscape.md': 'the research phase (K3) did not write it',
  'research/reports/gaps-and-recommendations.md': 'the research phase (K3) did not write it',
};
export const EXPECTED = {
  'research/artifact/dist/index.html':
    'the review page is not built here (K7, or a fresh copy: git does not keep it): node research/artifact/build-data.mjs',
};

/** Line budgets: a rule file is read by every agent, so each line of it is paid for many times. */
export const BUDGETS = [
  { pattern: /^CLAUDE\.md$/, max: 250 },
  { pattern: /(^|\/)CLAUDE\.md$/, max: 150 },
  { pattern: /^\.claude\/agents\/[^/]+\.md$/, max: 160 },
  { pattern: /^research\/plan\/delivery-process\.md$/, max: 450 },
];

export const budgetOf = (file) => BUDGETS.find(({ pattern }) => pattern.test(file))?.max;
