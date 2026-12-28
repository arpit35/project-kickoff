// The doctor's checks of what a choice or a merge leaves behind: files the project does without and still speaks of,
// scripts that need one of them, outside servers that nobody connected, protections that went with a replaced linter, and
// the memory nobody offered. All but the scripts are warnings: each may be meant that way.
import path from 'node:path';
import { readLedger } from '../../assets/base/research/plan/lib/ledger.mjs';
import { count } from './cli.mjs';
import { lineAt } from './files.mjs';
import { missingImports } from './imports.mjs';
import { ok, skip, verdict } from './verdict.mjs';

/** What was true when it was written stays as it is. */
const HISTORY = /(^|\/)(CHANGELOG|PROGRESS|decisions-log|followups)\.md$/;
const DONE = ['validated', 'done'];

/** Where the project's own texts name a file that it does without. */
function namesOfLeftOut(project) {
  const names = [...new Set([...project.leftOutFiles, ...project.leftOut])].filter((name) => !project.has(name));
  if (names.length === 0) return [];
  const escaped = names.map((name) => name.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`));
  const pattern = new RegExp(String.raw`(?<![\w./-])(${escaped.sort((a, b) => b.length - a.length).join('|')})(?![\w-])`, 'g');
  const texts = project.scaffolded.filter((file) => /\.md$/.test(file) && !HISTORY.test(file));
  return texts.flatMap((file) => {
    const text = project.text(file) ?? '';
    return [...text.matchAll(pattern)].map(
      ({ 0: name, index }) => `${file}:${lineAt(text, index)}  names ${name}, which this project does without`,
    );
  });
}

/** Files that wait for a slice or a milestone that is through, or that the plan does not know. */
function overdue(project) {
  const listed = (name) => project.json(`research/plan/${name}.json`).value?.[name];
  const steps = [listed('slices'), listed('milestones')].flatMap((list) => (Array.isArray(list) ? list : []));
  return Object.entries(project.later).flatMap(([file, until]) => {
    if (project.has(file)) return [`${file} is there, and "later" still names it`];
    if (!/^(S-\d+|M\d+)$/.test(until)) return [];
    const step = steps.find(({ id }) => id === until);
    if (!step) return steps.length > 0 ? [`${file} waits for ${until}, which the plan does not have`] : [];
    return DONE.includes(step.status) ? [`${file} waits for ${until}, which is ${step.status}`] : [];
  });
}

const filled = (project) =>
  project.files.filter(
    (file) =>
      path.posix.basename(file) === '.gitkeep' &&
      project.files.some((other) => other !== file && other.startsWith(`${path.posix.dirname(file)}/`)),
  );

export function checkLeftovers(project) {
  const items = [
    ...overdue(project),
    ...namesOfLeftOut(project),
    ...filled(project).map((file) => `${file}: the folder has files now, so nothing needs it`),
  ];
  return verdict(items, {
    status: 'warn',
    good: 'nothing speaks of files that are not here',
    bad: `${count(items.length, 'place')} that no longer ${items.length === 1 ? 'fits' : 'fit'} what the project has`,
    fix:
      'Correct the sentence. A file whose time has come: take it out of "later" in research/kickoff.json and run ' +
      'scaffold.mjs, or give the reason for doing without it with --leave-out <path> --why "…".',
  });
}

/** Scripts of the skill that cannot start, because a file that they import did not come or went. */
export function checkImports(project) {
  const there = project.scaffolded.filter((file) => project.has(file));
  const missing = missingImports(there, { textOf: (file) => project.text(file), has: (file) => project.has(file) });
  return verdict(
    missing.map(
      ({ file, needs }) =>
        `${file} imports ${needs}, which ${project.doesWithout(needs) ? 'this project does without' : 'is not there'}`,
    ),
    {
      good: 'every script finds what it imports',
      bad: `${count(new Set(missing.map(({ file }) => file)).size, 'script')} that cannot start`,
      fix:
        'Take the missing file out of "leftOut" or "later" in research/kickoff.json and run scaffold.mjs, or do without ' +
        'the script that needs it too.',
    },
  );
}

/** `mcp__<server>__<tool>`, as agents name the tools of a server. */
const SERVER = /\bmcp__([A-Za-z0-9-]+(?:_[A-Za-z0-9-]+)*)__/g;

/** Agents that use a server which the project does not bring along. */
export function checkServers(project) {
  const readers = project.files.filter((file) => /^\.claude\/agents\/[^/]+\.md$|(^|\/)CLAUDE\.md$/.test(file));
  const uses = new Map();
  for (const file of readers)
    for (const [, name] of (project.text(file) ?? '').matchAll(SERVER))
      uses.set(name, new Set([...(uses.get(name) ?? []), file]));
  if (uses.size === 0) return ok('the agents use no outside server');
  const held = project.has('.mcp.json') ? (project.json('.mcp.json').value?.mcpServers ?? {}) : {};
  const known = Object.keys(held).map((name) => name.replaceAll(/[^A-Za-z0-9_-]/g, '_'));
  const items = [...uses]
    .filter(([name]) => !known.includes(name))
    .map(([name, files]) => `${name}: ${[...files].join(', ')} ${files.size === 1 ? 'uses' : 'use'} it, and .mcp.json does not hold it`);
  return verdict(items, {
    status: 'warn',
    good: `.mcp.json holds ${count(uses.size, 'server')} that the agents use`,
    bad: `${count(items.length, 'server')} the agents use only where somebody has connected ${items.length === 1 ? 'it' : 'them'} by hand`,
    fix:
      'With the owner\'s yes write it into .mcp.json, and into the README how each developer signs in once. ' +
      'When the project does without it, take its tools out of the agents.',
  });
}

const LINTER = /(^|\/)(eslint\.config\.[cm]?[jt]s|\.eslintrc[^/]*|biome\.jsonc?|\.?oxlintrc\.jsonc?)$/;
/** What the linter's settings of the skill hold besides style. */
const PROTECTIONS = [
  { pattern: /innerHTML/i, what: 'text as HTML (dangerouslySetInnerHTML, innerHTML), which runs the scripts in it' },
  { pattern: /XMLHttpRequest/, what: 'requests past the one API client (fetch, XMLHttpRequest)' },
];

/** A project that brings its own linter file loses the rules of ours, and nothing turns red. */
export function checkLinter(project) {
  if (!project.modules.includes('frontend-react')) return ok('there is no web app of this skill');
  const files = project.files.filter((file) => LINTER.test(file));
  if (files.length === 0 && !project.files.some((file) => /\.tsx$/.test(file)))
    return skip('there is no app code yet, and no linter');
  const text = files.map((file) => project.text(file) ?? '').join('\n');
  const items = PROTECTIONS.filter(({ pattern }) => !pattern.test(text)).map(
    ({ what }) => `${files.join(', ') || 'no linter settings'}: nothing refuses ${what}`,
  );
  if (!project.files.some((file) => /(^|\/)lint-rules\.test\.[cm]?[jt]sx?$/.test(file)))
    items.push('lint-rules.test.ts is gone: a rule with a mistake in it finds nothing and stays green for ever');
  return verdict(items, {
    status: 'warn',
    good: 'the linter holds the rules that protect the app, and a test tries them',
    bad: `${count(items.length, 'protection')} lost with the linter's settings`,
    fix: 'frontend/CLAUDE.md lists what the linter refuses. Carry those rules into the linter this project uses, each with a bad sample.',
  });
}

const MEMORY_FILE = 'research/delivery/memory-to-save.md';

/** Between the plan's gate and the first slice: were the owner's preferences dealt with? */
export function checkMemory(project) {
  let rows = [];
  try {
    rows = readLedger(project.text('research/PROGRESS.md') ?? '');
  } catch {
    return skip('the ledger cannot be read');
  }
  const handOver = rows.find(({ id }) => id === 'K8');
  const slices = project.json('research/plan/slices.json').value?.slices;
  const hasBegun = Array.isArray(slices) && slices.some(({ status = 'planned' }) => status !== 'planned');
  if (!handOver || hasBegun) return ok('nothing to hand over');
  if (project.has(MEMORY_FILE)) return ok(`the next session saves what ${MEMORY_FILE} holds`);
  if (/\bmemor(y|ies)\b/i.test(handOver.output)) return ok('the hand-over says what was remembered');
  return verdict(['nothing says whether the owner was asked what a new session should remember about them'], {
    status: 'warn',
    bad: 'the memory of this project was not dealt with',
    fix:
      'Offer the few seeds that assets/memory/README.md of the skill names for this owner, save what they confirm, and ' +
      'say so in the output of K8: "memory: 2 saved", "memory: none wanted".',
  });
}
