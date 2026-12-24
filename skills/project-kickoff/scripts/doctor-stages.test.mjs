import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { diagnose, formatResult } from './doctor.mjs';
import { listTree } from './lib/files.mjs';
import { newProject, read, runScript, writeFiles } from './lib/testing.mjs';

const SCRIPT = fileURLToPath(new URL('./doctor.mjs', import.meta.url));
const LEDGER = 'research/PROGRESS.md';
const LATER = { nodeVersion: '24', parts: [], githubOwner: 'tidepool-app' };
const NOT_NEEDED = 'not needed, ended at the gate';

/** A project at the research stage in which every marker is filled in. */
function atResearch(t, options) {
  const project = newProject(t, options);
  project.run({ stage: 'research' });
  fillIn(project.target);
  return project;
}

function fillIn(target) {
  for (const file of listTree(target).files.filter((name) => name.endsWith('.md'))) {
    const text = read(target, file);
    if (text.includes('[[FILL:')) writeFiles(target, { [file]: text.replaceAll(/\[\[FILL:[^\]]*\]\]/g, 'x') });
  }
}

/** Sets rows of the ledger: `{ K3: ['done'], 'GATE 1': ['done', 'Ended: …'] }`; a gate is named by its number. */
function setRows(target, rows) {
  let gate = 0;
  const lines = read(target, LEDGER)
    .split('\n')
    .map((line) => {
      const cells = line.split(' | ');
      const id = cells[0].replace('| ', '');
      const wanted = rows[id === 'GATE' ? `GATE ${(gate += 1)}` : id] ?? (/^[A-Z]\d+$/.test(id) ? rows.others : null);
      if (!wanted || cells.length !== 6) return line;
      const [status, output] = wanted;
      return [...cells.slice(0, 2), status, ...cells.slice(3, 5), output ? `${output} |` : cells[5]].join(' | ');
    });
  writeFiles(target, { [LEDGER]: lines.join('\n') });
}

const REPORTS = {
  'research/reports/landscape.md': '# Landscape\n',
  'research/reports/gaps-and-recommendations.md': '# Gaps\n',
};
const ENDED = {
  K0: ['done'],
  K1: ['done'],
  K2: ['done'],
  K3: ['done'],
  'GATE 1': ['done', 'Ended: a tool does it already'],
};
const GAPS = 'research/reports/gaps-and-recommendations.md';
const FIRST_STEPS = 'research/reports/first-steps.html';
/** What a project that ended owes its owner. */
const writeResult = (target) =>
  writeFiles(target, {
    'README.md': read(target, 'README.md').replace('none yet', `do not build it, see [the steps](${FIRST_STEPS})`),
    [GAPS]: '# Gaps\n\n## Decided\n\nBy the owner: a tool does it already.\n',
    [FIRST_STEPS]: '<p>First steps</p>\n',
  });
const checkOf = (result, id) => result.checks.find((check) => check.id === id);
const notOk = ({ checks }) => checks.filter(({ status }) => status !== 'ok').map(({ id, items }) => [id, items]);

test('at the research stage it looks only at what the research has, and says so', (t) => {
  const { target } = atResearch(t);
  const result = diagnose(target);
  assert.deepEqual(notOk(result), []);
  assert.deepEqual([result.stage, result.ready], ['research', true]);
  assert.equal(checkOf(result, 'plan'), undefined);
  assert.equal(checkOf(result, 'config'), undefined);
  assert.match(formatResult(result), /In order so far\. The project is at the research stage\.$/);
  assert.equal(diagnose(target, ['plan']).checks[0].status, 'skip', 'also when it is asked for');
});

test('finds what is wrong with the small set', (t) => {
  const { target, run } = newProject(t);
  run({ stage: 'research' });
  rmSync(path.join(target, 'research/plan/ledger.mjs'));
  writeFiles(target, { 'research/plan/gaps.json': { gaps: [{ id: 'x' }] } });
  const result = diagnose(target);
  assert.deepEqual(checkOf(result, 'files').items, ['research/plan/ledger.mjs']);
  assert.match(checkOf(result, 'placeholders').items[0], /^research\/00-vision-brief\.md:\d+/);
  assert.equal(checkOf(result, 'research').status, 'fail');
  assert.match(formatResult(result), /Not in order: 3 checks to fix\.$/);
});

test('a repository with files of its own is not judged by them', (t) => {
  const long = `# Ours\n${'line\n'.repeat(400)}`;
  const { target } = atResearch(t, {
    files: {
      'README.md': '# Ours\n',
      'CLAUDE.md': long,
      'docs/x.md': '{{PROJECT_NAME}} [[FILL: ours]]\n',
      'a.py': '1\n',
    },
    isRepository: true,
  });
  writeFiles(target, { 'docs/x.md': '{{PROJECT_NAME}} [[FILL: ours]]\n' });
  assert.deepEqual(notOk(diagnose(target)), []);
});

test('says when the owner has to choose, and what comes after a yes', (t) => {
  const { target } = atResearch(t);
  setRows(target, { K0: ['done'], K1: ['done'], K2: ['done'], K3: ['done'] });
  const missing = diagnose(target);
  assert.deepEqual(
    checkOf(missing, 'files').items,
    Object.keys(REPORTS).map((file) => `${file}: the research phase (K3) did not write it`),
  );
  writeFiles(target, REPORTS);
  const result = diagnose(target);
  assert.deepEqual(notOk(result), [['gates', ['the direction: go on, change the idea, or end here']]]);
  assert.match(formatResult(result), /the owner now chooses whether and how to go on\.$/);
  setRows(target, { 'GATE 1': ['done', '2030-01-02: go on, without the phone app'] });
  assert.match(formatResult(diagnose(target)), /The owner goes on: run scaffold\.mjs without --stage/);
});

test('a project that rightly ended at its first gate is in order, and misses nothing', (t) => {
  const { target } = atResearch(t);
  writeFiles(target, REPORTS);
  setRows(target, ENDED);
  writeResult(target);
  const result = diagnose(target);
  assert.deepEqual(notOk(result), []);
  assert.match(formatResult(result), /In order\. The project ended at its gate/);
});

test('a project that ended without its decision, its next steps or its result is not in order: the owner has nothing', (t) => {
  const { target } = atResearch(t);
  writeFiles(target, REPORTS);
  setRows(target, ENDED);
  const owed = () => checkOf(diagnose(target, ['gates']), 'gates').items.map((item) => item.split(':')[0]);
  assert.deepEqual(owed(), [GAPS, FIRST_STEPS, 'README.md']);
  const result = diagnose(target);
  assert.deepEqual([result.stage, result.ready], ['ended', false]);
  assert.match(formatResult(result), /Not in order: 1 check to fix\.$/);
  writeResult(target);
  assert.deepEqual(owed(), []);
  // Each of them alone is noticed too; a word in a sentence is not the section, and a file without words is no page.
  writeFiles(target, { [GAPS]: '# Gaps\n\nNothing is decided.\n', [FIRST_STEPS]: '\n' });
  assert.deepEqual(owed(), [GAPS, FIRST_STEPS]);
  for (const line of ['**Decided** on 2030-01-02: no.', '### Decided: no app', '**Decided:** no'])
    assert.deepEqual((writeFiles(target, { [GAPS]: `# Gaps\n\n${line}\n` }), owed()), [FIRST_STEPS], line);
});

test('the next steps may be a page or a text file, whichever their owner works with', (t) => {
  const { target } = atResearch(t);
  writeFiles(target, REPORTS);
  setRows(target, ENDED);
  writeResult(target);
  const asText = FIRST_STEPS.replace('.html', '.md');
  rmSync(path.join(target, FIRST_STEPS));
  writeFiles(target, { [asText]: '# First steps\n' });
  writeFiles(target, { 'README.md': read(target, 'README.md').replaceAll(FIRST_STEPS, asText) });
  assert.deepEqual(notOk(diagnose(target)), []);
});

test('the README that a repository had before is not asked for the result of an idea', (t) => {
  const { target } = atResearch(t, { files: { 'README.md': '# Ours\n' }, isRepository: true });
  writeFiles(target, { ...REPORTS, [GAPS]: '# Gaps\n\n## Decided\n\nNo.\n', [FIRST_STEPS]: '# Steps\n' });
  setRows(target, ENDED);
  assert.deepEqual(notOk(diagnose(target)), []);
});

test('names the rows that are still open although the project ended', (t) => {
  const { target } = atResearch(t);
  writeFiles(target, REPORTS);
  setRows(target, { ...ENDED, K2: ['in_progress'] });
  const [item, ...others] = checkOf(diagnose(target), 'ledger').items;
  assert.match(item, /PROGRESS\.md:\d+ {2}K2 is still open, but the project ended at its gate/);
  assert.deepEqual(others, []);
});

test('a project that has all files and ended at its gate is judged by its research alone', (t) => {
  const { target, answer, run } = atResearch(t);
  writeFiles(target, REPORTS);
  writeResult(target);
  answer(LATER);
  run();
  // The rows below the gate are closed with these words; the answer itself has none that a script knows.
  const closed = { others: ['done', NOT_NEEDED], 'GATE 1': ['done', 'We stop here'], 'GATE 2': ['done', NOT_NEEDED] };
  setRows(target, { ...ENDED, ...closed });
  rmSync(path.join(target, 'research/delivery'), { recursive: true });
  rmSync(path.join(target, 'README.md.kickoff-new'));
  const result = diagnose(target);
  assert.equal(result.stage, 'ended');
  assert.deepEqual(checkOf(result, 'files').items, []);
  assert.deepEqual(checkOf(result, 'ledger').items, []);
  assert.equal(checkOf(result, 'placeholders').status, 'ok');
  assert.equal(checkOf(result, 'plan'), undefined);
});

test('an ended idea that was opened again has not ended', (t) => {
  const { target } = atResearch(t);
  writeFiles(target, REPORTS);
  setRows(target, ENDED);
  writeResult(target);
  const again =
    '| R9 | Prices once more | pending | — | — | `research/research_notes/prices.md` |\n' +
    '| GATE | Direction, second round | GATE | R9 | owner | — |\n';
  writeFiles(target, { [LEDGER]: `${read(target, LEDGER).trimEnd()}\n${again}` });
  const open = diagnose(target);
  assert.equal(open.stage, 'research');
  assert.match(open.next, /^In order so far/, 'the new round is not done, although K3 is');
  setRows(target, { R9: ['done'] });
  assert.match(diagnose(target).next, /the owner now chooses/);
  setRows(target, { 'GATE 2': ['done', 'Go on'] });
  assert.match(diagnose(target).next, /The owner goes on/);
  setRows(target, { 'GATE 2': ['done', 'Ended: nothing has changed'] });
  assert.equal(diagnose(target).stage, 'ended');
});

test('the full set is judged as before, and its files are asked for', (t) => {
  const { target, answer, run } = atResearch(t);
  answer(LATER);
  run();
  const result = diagnose(target);
  assert.equal(result.stage, 'full');
  assert.equal(checkOf(result, 'files').status, 'warn', 'only what later phases write is missing');
  assert.equal(checkOf(result, 'plan').status, 'fail');
  assert.match(formatResult(result), /Not ready: \d+ checks to fix\.$/);
});

test('the command ends with 0 for a project that ended', (t) => {
  const { target } = atResearch(t);
  writeFiles(target, REPORTS);
  setRows(target, ENDED);
  writeResult(target);
  const result = runScript(SCRIPT, ['--target', target]);
  assert.equal(result.code, 0, result.out);
  assert.equal(JSON.parse(runScript(SCRIPT, ['--target', target, '--json']).out).stage, 'ended');
});
