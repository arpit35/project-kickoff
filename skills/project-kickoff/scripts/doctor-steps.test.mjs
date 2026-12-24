// The doctor's checks of the steps that prove a slice, and of what the settings name.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { healthy, only } from './lib/testing-doctor.mjs';
import { writeFiles } from './lib/testing.mjs';

const STEPS = 'research/delivery/steps';
const step = (id, more) => ({ id, kind: 'static', command: ['node', 'x.mjs'], ...more });
const slice = (id, status, ...writeSet) => ({ id, status, writeSet });

test('reads the steps of every part, and names an id that two of them use', (t) => {
  const root = healthy(t, {
    [`${STEPS}/app.json`]: { module: 'app', steps: [step('types')] },
    [`${STEPS}/rust.json`]: { steps: [step('types')] },
    [`${STEPS}/app.ci.json`]: { checks: [] },
  });
  assert.deepEqual(only(root, 'config').items, [
    `the step id "types" is used twice, in ${STEPS}/app.json and in ${STEPS}/rust.json`,
  ]);
  assert.equal(only(root, 'steps').status, 'skip');
});

test('warns before the first slice when no step would read what the plan builds', (t) => {
  const slices = {
    slices: [
      slice('S-001', 'planned', 'crates/core/**', 'docs/**', 'README.md'),
      slice('S-002', 'planned', 'crates/cli/src/*.rs', 'web/**'),
      slice('S-003', 'dropped', 'gone/**'),
    ],
  };
  const root = healthy(t, { 'research/plan/slices.json': slices });
  const check = only(root, 'steps');
  assert.equal(check.status, 'warn');
  assert.deepEqual(check.items, [
    'crates/: no step reads it, and S-001, S-002 will write there',
    'web/: no step reads it, and S-002 will write there',
  ]);
  writeFiles(root, {
    [`${STEPS}/rust.json`]: {
      steps: [step('build', { inputs: ['crates/**/*.rs'] }), step('format', { files: ['**'], proves: false })],
    },
  });
  assert.deepEqual(only(root, 'steps').items, ['web/: no step reads it, and S-002 will write there']);
});

test('is not ready when there is code that no step reads', (t) => {
  const root = healthy(t, {
    'crates/core/src/lib.rs': 'fn main() {}\n',
    'crates/core/src/more.rs': '\n',
    'crates/core/README.md': '# Core\n',
    'web/main.ts': '\n',
    'samples/a.py': '\n',
    'tools/brought.mjs': '\n',
    '.ci/run.mjs': '\n',
    'research/.kickoff-files.json': { files: { 'tools/brought.mjs': 'x' } },
    [`${STEPS}/web.json`]: {
      steps: [step('types', { inputs: ['web/**'] })],
      notChecked: [{ files: ['samples/**'], why: 'copied from the format it reads' }],
    },
  });
  const check = only(root, 'steps');
  assert.equal(check.status, 'fail');
  assert.deepEqual(check.items, ['crates/core/src/lib.rs and 1 more file of Rust: no step reads them']);
  writeFiles(root, {
    [`${STEPS}/rust.json`]: { steps: [step('build', { onlyIf: ['Cargo.toml'], inputs: ['crates/**'] })] },
  });
  assert.equal(only(root, 'steps').status, 'fail', 'a step that is not set up yet reads nothing');
  writeFiles(root, { 'Cargo.toml': '[workspace]\n' });
  assert.equal(only(root, 'steps').status, 'ok');
});

test('names a program that is not installed, and what waits for it', (t) => {
  const root = healthy(t, {
    [`${STEPS}/app.json`]: {
      steps: [
        step('secrets', { kind: 'scan', ifMissing: 'note', command: ['no-such-scanner', 'dir'] }),
        step('audit', { kind: 'scan', ifMissing: 'note', program: 'no-such-scanner' }),
        step('lint', { command: ['no-such-linter'] }),
        step('git', { command: ['git', 'status'] }),
        step('local', { command: ['node_modules/.bin/thing'] }),
      ],
    },
  });
  const { status, items, fix } = only(root, 'programs');
  assert.equal(status, 'fail', 'the first milestone could not start');
  assert.match(fix, /Ask the owner once, .*: install it; .*take its steps out/);
  assert.deepEqual(items, [
    'no-such-linter is not installed; every slice needs it (lint)',
    'no-such-scanner is not installed; a milestone needs it (secrets, audit)',
  ]);
  writeFiles(root, {
    [`${STEPS}/app.json`]: { steps: [step('secrets', { kind: 'scan', off: 'D04', command: ['no-such-scanner'] })] },
    'research/plan/decisions.json': { decisions: [{ id: 'D04', status: 'approved' }] },
  });
  const after = only(root, 'programs');
  assert.deepEqual([after.status, /taken out by the owner: secrets \(D04\)$/.test(after.summary)], ['ok', true]);
});

test('names the languages that no scan reads and the lockfiles that no audit names', (t) => {
  const root = healthy(t, {
    'src/main.rs': '\n',
    'src/app.ts': '\n',
    'Cargo.lock': '\n',
    'web/pnpm-lock.yaml': '\n',
    [`${STEPS}/app.json`]: {
      steps: [
        step('secrets', { kind: 'scan', files: ['**'] }),
        step('static-analysis', { kind: 'scan', files: ['**/*.{ts,rs}'], command: ['s', '--config={rule}'] }),
        step('audit', { kind: 'scan', inputs: ['web/pnpm-lock.yaml'] }),
      ],
      scan: { semgrepRules: ['p/typescript'], files: ['**/*.ts'] },
    },
  });
  const { status, items } = only(root, 'scans');
  assert.equal(status, 'warn');
  assert.deepEqual(items, ['Rust (src/main.rs): no scan has rules for it', 'Cargo.lock: no audit names it']);
});

test('follows the files that the settings name in their texts', (t) => {
  const root = healthy(t, {
    'docs/decisions/002-layout.md': '# Layout\n',
    'src/lib/a.js': '\n',
    'coverage/old.txt': '\n',
    '.gitignore': '.env\nlogs/\ncoverage/\n',
    'research/plan/slices.json': { slices: [{ id: 'S-001', writeSet: ['src/tools/**'] }] },
    [`${STEPS}/app.json`]: {
      about:
        'Reasons: docs/decisions/002-layout.md, docs/decisions/002-how.md. It reads src/ and/or bin/x, see src/lib/.',
      steps: [
        step('unit', {
          note: 'S-001 writes src/tools/run.mjs; it fills coverage/unit.json',
          inputs: ['src/gone/a.js'],
        }),
        step('lint', { note: 'The rules: src/lib/rules.json, and docs/<name>.md, docs/*.md, docs/adr/a.md' }),
      ],
      notChecked: [{ files: ['samples/**'], why: 'see `docs/samples.md`' }],
    },
  });
  execFileSync('git', ['init', '-q'], { cwd: root });
  const { status, items } = only(root, 'links');
  assert.equal(status, 'fail');
  assert.deepEqual(items, [
    `${STEPS}/app.json: "about" names docs/decisions/002-how.md, which does not exist`,
    `${STEPS}/app.json: "note" of lint names src/lib/rules.json, which does not exist`,
    `${STEPS}/app.json: "why" names docs/samples.md, which does not exist`,
  ]);
});

test('a language without rules can be answered, and the answer is shown', (t) => {
  const scan = step('static-analysis', { kind: 'scan', files: ['**/*.py'], command: ['s', '--config={rule}'] });
  const root = healthy(t, {
    'src/main.py': '\n',
    'samples/a.rs': '\n',
    [`${STEPS}/app.json`]: { steps: [scan], notChecked: [{ files: ['samples/**'], why: 'copied' }] },
  });
  const before = only(root, 'scans');
  assert.deepEqual(before.items, ['Python (src/main.py): no scan has rules for it']);
  assert.match(before.fix, /"notScanned"/);
  writeFiles(root, {
    [`${STEPS}/app.json`]: {
      steps: [scan],
      notChecked: [{ files: ['samples/**'], why: 'copied' }],
      notScanned: [{ files: ['**/*.py'], why: 'nothing may be installed here' }],
    },
  });
  const after = only(root, 'scans');
  assert.equal(after.status, 'ok');
  assert.match(after.summary, /decided: Python \(nothing may be installed here\)$/);
  writeFiles(root, { 'src/main.go': '\n' });
  const other = only(root, 'scans');
  assert.deepEqual(other.items, ['Go (src/main.go): no scan has rules for it']);
  assert.match(other.summary, /decided: Python/, 'an answer stays visible beside an open one');

  writeFiles(root, {
    [`${STEPS}/app.json`]: { steps: [{ ...scan, files: ['**/*.{py,go,rs}'], off: 'D04' }] },
    'research/plan/decisions.json': { decisions: [{ id: 'D04', status: 'approved' }] },
  });
  const off = only(root, 'scans');
  assert.equal(off.status, 'ok', 'the owner took the scanner out, so nobody asks for its rules');
  assert.match(off.summary, /decided: Go, Python, Rust \(static-analysis is taken out, D04\)$/);
});
