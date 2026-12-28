// The skill as a whole, with its real templates: scaffold a project in its two stages, do the research and
// the plan with the sample's files, and run every script a new project depends on. No network, no browser,
// no container.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { diagnose } from './doctor.mjs';
import { listTree } from './lib/files.mjs';
import { Project } from './lib/project.mjs';
import { MODULE_NEEDS, SKILL_DIR, listModules } from './lib/templates.mjs';
import { commitAll, read, tempDir, writeFiles } from './lib/testing.mjs';
import { scaffold } from './scaffold.mjs';

const SAMPLE = path.join(SKILL_DIR, 'scripts/fixtures/sample');
const CONFIG = 'research/delivery/delivery.config.json';
/** What the intake knows, and what is added when the owner goes on. */
const INTAKE = {
  projectName: 'Tidepool',
  projectSlug: 'tidepool',
  tagline: "A habit tracker for small teams: it's calm",
};
const ANSWERS = {
  ...INTAKE,
  defaultBranch: 'main',
  maxAgents: 3,
  modules: [],
  parts: [],
  nodeVersion: '24',
  pythonVersion: '3.14',
  githubOwner: 'example',
};

/** A project at the research stage, as the scaffold leaves it. */
function researchProject(t) {
  const target = path.join(tempDir(t), 'tidepool');
  writeFiles(target, { 'research/kickoff.json': INTAKE });
  scaffold({ target, stage: 'research' });
  return target;
}

/** The same project after its owner went on; `form` is the one they picked. */
function newProject(t, modules, form = 'whole') {
  const target = researchProject(t);
  writeFiles(target, { 'research/kickoff.json': { ...ANSWERS, modules, form } });
  return { target, report: scaffold({ target }) };
}

/** What the doctor finds in a fresh project, without what later phases have to do and what this machine lacks. */
const defects = (target) =>
  diagnose(target)
    .checks.filter(({ id, status }) => status === 'fail' && !['placeholders', 'plan', 'next', 'programs'].includes(id))
    .map(({ title, items }) => [title, items]);

for (const [name, modules, form] of [
  ['the base alone', []],
  ['every module', listModules()],
  ['the lean base alone', [], 'lean'],
  ['the lean form with every module', listModules(), 'lean'],
]) {
  test(`${name}: a fresh project has all its files, valid links, agents and settings`, (t) => {
    const { target, report } = newProject(t, modules, form);
    const { created, updated, unchanged } = report.counts;
    assert.equal(created + updated + unchanged, report.files.length, 'nothing to merge, nothing left out');
    assert.equal(diagnose(target, ['answers']).stage, 'full');
    assert.deepEqual(defects(target), []);
    const again = scaffold({ target });
    assert.equal(again.counts.unchanged, again.files.length, 'a second run changes nothing');
  });
}

test('the README of the tools shows a steps file for every kind of part, and the tools judge each of them', () => {
  const readme = readFileSync(path.join(SKILL_DIR, 'assets/base/research/delivery/tools/README.md'), 'utf8');
  const examples = [...readme.matchAll(/^```json\r?\n(\{\r?\n[\s\S]*?\n\})\r?\n```/gm)].filter(([, text]) => JSON.parse(text).steps);
  assert.ok(examples.length > 4, `found ${examples.length}: units.test.mjs of the tools finds them by the same form`);
});

const LEDGER = 'research/PROGRESS.md';
const REPORT = 'research/reports/gaps-and-recommendations.md';

test('an idea can go through its research and end there, with the small set alone', (t) => {
  const target = researchProject(t);
  const project = new Project(target);
  const ledger = (...args) => {
    const { ok, lines } = project.runNode('research/plan/ledger.mjs', args);
    assert.ok(ok, `ledger.mjs ${args.join(' ')}: ${lines.join('\n')}`);
  };
  const inOrder = (only) => {
    const { stage, checks } = diagnose(target, only);
    assert.deepEqual(
      checks.filter(({ status }) => status === 'fail').map(({ title, items }) => [title, items]),
      [],
    );
    return stage;
  };

  // K1: the brief is written, and the tracks are in the ledger and in the notes' own page.
  for (const file of ['research/00-vision-brief.md', 'research/research_notes/README.md'])
    writeFiles(target, { [file]: read(target, file).replaceAll(/\[\[FILL:[^\]]*\]\]/g, 'x') });
  for (const id of ['K0', 'K1']) ledger('done', id);
  ledger('row', 'R1', '--step', 'Demand', '--depends', 'K1', '--output', 'research/research_notes/demand.md');
  ledger('next', 'K2: start R1');
  assert.equal(inOrder(), 'research');

  // K2: a note comes in, and only a finished one ends its row.
  ledger('start', 'R1', '--agent', 'agent-0001');
  const note = read(SAMPLE, 'research/research_notes/demand.md');
  writeFiles(target, { 'research/research_notes/demand.md': `Status: in progress\n\n${note}` });
  assert.equal(project.runNode('research/plan/ledger.mjs', ['done', 'R1']).code, 2);
  writeFiles(target, { 'research/research_notes/demand.md': `Status: complete\n\n${note}` });
  ledger('done', 'R1');
  ledger('done', 'K2');

  // K3: the sample's research, its report, and the owner's answer at the gate.
  for (const file of ['research_notes', 'plan/research-digest.json', 'plan/competitor-matrix.json', 'plan/gaps.json'])
    cpSync(path.join(SAMPLE, 'research', file), path.join(target, 'research', file), { recursive: true });
  writeFiles(target, { [REPORT]: '# Gaps\n', 'research/reports/landscape.md': '# Landscape\n' });
  ledger('done', 'K3');
  assert.equal(inOrder(), 'research');
  ledger('done', 'GATE', '--ended', '--output', '"no", because a tool does it already');
  const page = 'research/reports/first-steps.html';
  writeFiles(target, {
    [REPORT]: '# Gaps\n\n## Decided\n\nBy the owner: a tool does it already.\n',
    [page]: '<!doctype html><title>First steps</title><p>Open an account there.</p>\n',
    'README.md': read(target, 'README.md').replace(
      /^\*\*Result:\*\* none yet[^]*?\n\n/m,
      `**Result:** do not build it, see [why](${REPORT}) and [what to do](${page}).\n\n`,
    ),
  });
  assert.equal(inOrder(), 'ended');
  assert.deepEqual(
    diagnose(target).checks.filter(({ status }) => status !== 'ok'),
    [],
  );
});

test('a repository with code of its own gets both stages, and no file of it changes', (t) => {
  const target = path.join(tempDir(t), 'tidepool');
  const own = {
    'README.md': '# Ours\r\n',
    'src/main.cs': 'class A\r\n{\r\n}\r\n',
    'data/north.log': Buffer.from('K\xfcste 7 \xb0C\r\n', 'latin1'),
  };
  writeFiles(target, own);
  commitAll(target);
  writeFiles(target, { 'research/kickoff.json': INTAKE });
  scaffold({ target, stage: 'research' });
  git(target, 'add', '--all');
  git(target, 'commit', '--quiet', '--message', 'Research');
  writeFiles(target, { 'research/kickoff.json': ANSWERS });
  scaffold({ target, modules: listModules() });
  git(target, 'add', '--renormalize', '.');
  git(target, 'add', '--all');
  assert.equal(git(target, 'diff', '--cached', '--name-only', 'HEAD~1', '--', ...Object.keys(own)), '');
  assert.deepEqual(readFileSync(path.join(target, 'data/north.log')), own['data/north.log']);
  // The code has no steps yet, which is what the stack agent writes in K6.
  assert.deepEqual(
    defects(target).map(([title]) => title),
    ['Merged', 'Steps'],
  );
});

test('each module fits on the base with nothing but the ones it needs', (t) => {
  for (const module of listModules()) {
    const { target } = newProject(t, [module, ...(MODULE_NEEDS[module] ?? [])]);
    assert.deepEqual([module, defects(target)], [module, []]);
  }
});

/** Runs git in a project of these tests, as somebody who does not exist. */
function git(target, ...args) {
  const who = [
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.com',
    '-c',
    'core.hooksPath=none',
    '-c',
    'commit.gpgsign=false',
  ];
  const result = spawnSync('git', ['-C', target, ...who, ...args], { encoding: 'utf8' });
  assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

/** A project with the sample plan, approved by its owner and committed, and a function that runs one of
 *  its scripts. `approved: false` leaves the gates as the scaffold brings them. */
function sampleProject(t, { approved = true, modules = listModules(), form } = {}) {
  const { target } = newProject(t, modules, form);
  // The sample has small delivery settings of its own; a real project has those of the template.
  cpSync(SAMPLE, target, { recursive: true, filter: (from) => path.basename(from) !== path.basename(CONFIG) });
  if (approved)
    writeFiles(target, { [LEDGER]: read(target, LEDGER).replace(/^(\| GATE \|[^|]*\|) GATE \|/gm, '$1 done |') });
  git(target, 'init', '--quiet', '--initial-branch', ANSWERS.defaultBranch);
  git(target, 'add', '--all');
  git(target, 'commit', '--quiet', '--message', 'Set up');
  const project = new Project(target);
  const run = (script, ...args) => {
    const { ok, code, lines } = project.runNode(script, args);
    assert.ok(ok, `${script} ${args.join(' ')} ended with ${code}:\n${lines.slice(-30).join('\n')}`);
    return lines.join('\n');
  };
  return { target, run, project };
}

test('no slice starts before the owner has approved the plan', (t) => {
  const { target, run, project } = sampleProject(t, { approved: false });
  run('research/plan/build-roadmap.mjs', '--strict', '--quiet');
  for (const [script, ...args] of [
    ['research/plan/make-brief.mjs', 'S-001'],
    [
      'research/delivery/tools/record.mjs',
      'start',
      'S-001',
      '--role',
      'implement',
      '--agent',
      'agent-0001',
      '--dry-run',
    ],
  ]) {
    const { ok, lines } = project.runNode(script, args);
    assert.equal(ok, false, `${script} did not refuse`);
    assert.match(lines.join('\n'), /GATE "Plan/, script);
  }
  const { ready, checks } = diagnose(target, ['gates']);
  assert.deepEqual([ready, checks[0].status], [true, 'warn']);
});

test('with the sample plan in it, the plan, the briefs, the records and the review page work', (t) => {
  const { target, run } = sampleProject(t);
  run('research/plan/check-research.mjs');
  run('research/plan/build-roadmap.mjs', '--strict', '--quiet');
  run('research/plan/build-roadmap.mjs', '--check');
  const roadmap = JSON.parse(read(target, 'research/plan/roadmap.json'));
  assert.equal(roadmap.project.slug, ANSWERS.projectSlug);
  assert.equal(roadmap.slices.length, JSON.parse(read(target, 'research/plan/slices.json')).slices.length);
  run('research/plan/context-budget.mjs');
  JSON.parse(run('research/plan/next-slices.mjs', '--json'));
  assert.match(run('research/plan/make-brief.mjs', 'S-001', '--stdout'), /S-001/);
  run('research/plan/make-brief.mjs', 'S-001');
  assert.match(read(target, 'research/delivery/briefs/S-001.md'), /S-001/);
  assert.match(
    run('research/plan/make-validator-brief.mjs', 'S-001', '--base', git(target, 'rev-parse', 'HEAD'), '--stdout'),
    /S-001/,
  );
  assert.match(run('research/plan/make-milestone-brief.mjs', 'M0', '--stdout'), /M0/);
  run('research/delivery/tools/check-records.mjs');
  run('research/artifact/build-data.mjs');
  assert.ok(existsSync(path.join(target, 'research/artifact/dist')));
  assert.doesNotMatch(
    git(target, 'status', '--porcelain', '-uall'),
    /artifact\/dist/,
    'git does not keep what is built',
  );
  run('research/artifact/build-data.mjs', '--progress-only');
  assert.deepEqual(defects(target), []);
  const last = diagnose(target, ['plan', 'next', 'research', 'records']).checks;
  assert.deepEqual(
    last.map(({ id, status }) => `${id} ${status}`),
    ['plan ok', 'next ok', 'research ok', 'records ok'],
  );
});

test('a lean project plans and builds with the same tools, and gets the rest when it wants it', (t) => {
  const { target, run } = sampleProject(t, { modules: [], form: 'lean' });
  run('research/plan/check-research.mjs');
  run('research/plan/build-roadmap.mjs', '--strict', '--quiet');
  assert.match(run('research/plan/build-roadmap.mjs', '--outline'), /Walking skeleton/);
  run('research/plan/make-brief.mjs', 'S-001');
  run('research/plan/make-validator-brief.mjs', 'S-001', '--base', 'HEAD');
  assert.doesNotMatch(read(target, 'research/delivery/briefs/S-001-validator.md'), /artifact/);
  assert.match(run('research/plan/make-milestone-brief.mjs', 'M0', '--stdout'), /M0/);
  run('research/delivery/tools/check-records.mjs');
  const steps = run('research/delivery/tools/verify.mjs', '--slice', 'S-001', '--full', '--list-steps');
  assert.doesNotMatch(steps, /delivery-tools|"readByNoStep":\[[^\]]*research/);
  assert.deepEqual(defects(target), []);

  writeFiles(target, { 'research/kickoff.json': { ...ANSWERS, form: 'whole' } });
  const { counts } = scaffold({ target });
  assert.ok(counts.created > 50, `${counts.created} files came`);
  assert.equal(counts.beside, 0, 'nothing that the plan changed is in the way');
  run('research/artifact/build-data.mjs');
  assert.deepEqual(defects(target), []);
});

test('a slice gets its own worktree, and its brief says so', (t) => {
  const { target, run } = sampleProject(t);
  run('research/plan/build-roadmap.mjs', '--quiet');
  writeFiles(target, { [CONFIG]: { ...JSON.parse(read(target, CONFIG)), lanes: 'paired' } });
  run('research/delivery/tools/worktree.mjs', 'open', 'S-001');
  assert.match(run('research/delivery/tools/worktree.mjs', 'status'), /S-001/);
  assert.match(run('research/plan/make-brief.mjs', 'S-001', '--worktree', '--stdout'), /worktree/i);
  run('research/delivery/tools/worktree.mjs', 'close', 'S-001');
  assert.deepEqual(
    listTree(target).files.filter((file) => file.endsWith('.kickoff-new')),
    [],
  );
});

test('the test steps of a slice can be listed before anything runs', (t) => {
  const { run } = sampleProject(t);
  assert.notEqual(run('research/delivery/tools/verify.mjs', '--slice', 'S-001', '--check', '--list-steps'), '');
  run('research/delivery/tools/machine-lock.mjs', 'status');
  run('research/delivery/tools/watch-stuck.mjs', '--once');
});

for (const form of ['whole', 'lean'])
  test(`the scripts that came with the templates pass their own tests in a ${form} project`, (t) => {
    const { target } = sampleProject(t, { form });
    const tests = listTree(target).files.filter(
      (file) => file.endsWith('.test.mjs') && !file.includes('.claude/skills/'),
    );
    assert.notEqual(tests.length, 0);
    // Without this the inner run thinks that it is a child of this one and reports nothing.
    const { NODE_TEST_CONTEXT: _, ...env } = process.env;
    const result = spawnSync(process.execPath, ['--test', '--test-concurrency=2', '--test-reporter=dot', ...tests], {
      cwd: target,
      encoding: 'utf8',
      env,
    });
    assert.equal(result.status, 0, result.stdout.slice(-6000));
  });

test('two slices built apart merge: git keeps the records of both, and a row that is there twice is named', (t) => {
  const { target } = newProject(t, []);
  commitAll(target);
  const lists = ['research/PROGRESS.md', 'research/delivery/decisions-log.md', 'research/delivery/followups.md'];
  const addTo = (file, row) => {
    const text = read(target, file).trimEnd();
    const cells = text.split('\n').at(-1).split('|').length - 2;
    writeFiles(target, { [file]: `${text}\n| ${[row, ...Array(cells - 1).fill('x')].join(' | ')} |\n` });
  };
  for (const branch of ['one', 'two']) {
    git(target, 'switch', '-q', '-c', branch, 'main');
    for (const file of lists) addTo(file, `row of ${branch}`);
    git(target, 'commit', '-qam', branch);
  }
  git(target, 'merge', '-q', '--no-edit', 'one');
  for (const file of lists) for (const branch of ['one', 'two']) assert.match(read(target, file), new RegExp(`row of ${branch} `));

  const ledger = read(target, lists[0]);
  const row = ledger.split('\n').find((line) => line.startsWith('| K0 |'));
  writeFiles(target, { [lists[0]]: ledger.replace(row, `${row}\n${row}`) });
  const check = spawnSync(process.execPath, ['research/delivery/tools/check-records.mjs'], { cwd: target, encoding: 'utf8' });
  assert.notEqual(check.status, 0);
  assert.match(check.stdout + check.stderr, /K0 is there twice/);
});
