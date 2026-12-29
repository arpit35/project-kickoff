// What a choice or a merge leaves behind in a project, and what the doctor says of it.
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { diagnose } from './doctor.mjs';
import { LEDGER, agent, healthy, only } from './lib/testing-doctor.mjs';
import { tempDir, writeFiles } from './lib/testing.mjs';
import { scaffold } from './scaffold.mjs';

const ANSWERS = { projectName: 'T', projectSlug: 't', tagline: 'x' };
const SLICES = (status) => ({ 'research/plan/slices.json': { slices: [{ id: 'S-001', status }] } });

test('a text that names a file the project does without is found, but not in what is history', (t) => {
  const root = healthy(t, {
    'research/kickoff.json': { ...ANSWERS, modules: ['mobile'], leftOut: [{ path: 'app/', why: 'no app' }, 'infra/x.mjs'] },
    'research/.kickoff-files.json': { files: { 'CLAUDE.md': 'x', 'docs/a.md': 'x', 'CHANGELOG.md': 'x' } },
    'docs/a.md': '# A\n\nRead `app/README.md`, then `infra/x.mjs`. Not my-app/README.md, nor infra/x.mjs-old.\n',
    'CHANGELOG.md': 'app/README.md went.\n',
  });
  const check = only(root, 'leftovers');
  assert.deepEqual(
    [check.status, check.items],
    [
      'warn',
      [
        'docs/a.md:3  names app/README.md, which this project does without',
        'docs/a.md:3  names infra/x.mjs, which this project does without',
      ],
    ],
  );
});

test('a file that waits is silent until its slice is through', (t) => {
  const waits = { 'research/kickoff.json': { ...ANSWERS, later: { 'docs/b.md': 'S-001', 'docs/c.md': 'the look' } } };
  assert.equal(only(healthy(t, { ...waits, ...SLICES('in_progress') }), 'leftovers').status, 'ok');
  assert.deepEqual(only(healthy(t, { ...waits, ...SLICES('validated') }), 'leftovers').items, [
    'docs/b.md waits for S-001, which is validated',
  ]);
  const wrong = { 'research/kickoff.json': { ...ANSWERS, later: { 'docs/b.md': 'S-009' } }, ...SLICES('planned') };
  assert.match(only(healthy(t, wrong), 'leftovers').items[0], /waits for S-009, which the plan does not have/);
  const here = only(healthy(t, { ...waits, 'docs/b.md': 'x' }), 'leftovers');
  assert.match(here.items[0], /docs\/b\.md is there, and "later" still names it/);
});

test('a .gitkeep in a filled folder is named, and one that holds an empty folder is not', (t) => {
  const root = healthy(t, { 'docs/adr/.gitkeep': '', 'docs/empty/.gitkeep': '' });
  assert.deepEqual(only(root, 'leftovers').items, ['docs/adr/.gitkeep: the folder has files now, so nothing needs it']);
});

test('a script that imports a file the project does without cannot start, and is named', (t) => {
  const script = (text) => ({
    'research/.kickoff-files.json': { files: { 'infra/try.mjs': 'x', 'infra/gone.mjs': 'x', 'infra/lib/one.mjs': 'x' } },
    'infra/try.mjs': text,
    'infra/lib/one.mjs': "export * from '../two.mjs'\n",
    'infra/two.mjs': '',
    // What the project wrote itself is its own business.
    'own.mjs': "import './nowhere.mjs'\n",
  });
  const whole = "import path from 'node:path'\nimport { one } from './lib/one.mjs'\nconst sample = `\n  import './no.mjs'`\n";
  assert.equal(only(healthy(t, script(whole)), 'imports').status, 'ok');
  const root = healthy(t, {
    ...script(`${whole}import {\n  a,\n  b,\n} from "./common.mjs"\nimport '../setup.mjs'\n`),
    'research/kickoff.json': { ...ANSWERS, leftOut: ['infra/common.mjs'] },
  });
  const check = only(root, 'imports');
  assert.deepEqual(
    [check.status, check.summary, check.items],
    [
      'fail',
      '1 script that cannot start',
      [
        'infra/try.mjs imports infra/common.mjs, which this project does without',
        'infra/try.mjs imports setup.mjs, which is not there',
      ],
    ],
  );
});

test('a server that the agents use and nobody connected is named', (t) => {
  const file = '.claude/agents/slice-implementer.md';
  const uses = { [file]: agent('slice-implementer', 'tools: Read, mcp__21st__find, mcp__21st__check, mcp__my_db__query\n') };
  assert.equal(only(healthy(t), 'servers').status, 'ok');
  const check = only(healthy(t, uses), 'servers');
  assert.equal(check.status, 'warn');
  assert.deepEqual(check.items, [
    `21st: ${file} uses it, and .mcp.json does not hold it`,
    `my_db: ${file} uses it, and .mcp.json does not hold it`,
  ]);
  const held = { '.mcp.json': { mcpServers: { '21st': {}, 'my db': {} } } };
  assert.equal(only(healthy(t, { ...uses, ...held }), 'servers').status, 'ok');
});

test('protections that went with a replaced linter file are named', (t) => {
  const answers = { 'research/kickoff.json': { ...ANSWERS, modules: ['frontend-react'] } };
  const samples = { 'frontend/tests/guards/lint-rules.test.ts': 'x\n' };
  const good = { 'eslint.config.js': 'innerHTML XMLHttpRequest\n', ...samples };
  assert.equal(only(healthy(t, { ...answers, ...good }), 'linter').status, 'ok');
  assert.equal(only(healthy(t, answers), 'linter').status, 'skip');
  assert.equal(only(healthy(t, { 'eslint.config.js': 'x\n' }), 'linter').status, 'ok', 'no app of this skill');
  const { status, items } = only(healthy(t, { ...answers, 'eslint.config.js': 'export default []\n' }), 'linter');
  assert.equal(status, 'warn');
  assert.match(items[0], /^eslint\.config\.js: nothing refuses text as HTML/);
  assert.match(items[1], /nothing refuses requests past the one API client/);
  assert.match(items[2], /lint-rules\.test\.ts is gone/);
});

test('at the hand-over somebody has to say what came of the memory, and once slices run nobody asks', (t) => {
  const ledger = (output) => ({
    'research/PROGRESS.md': `${LEDGER}| K8 | Hand-over | pending | - | - | ${output} |\n`,
    ...SLICES('planned'),
  });
  assert.equal(only(healthy(t, ledger('the brief of S-001')), 'memory').status, 'warn');
  assert.equal(only(healthy(t, ledger('memory: 2 saved')), 'memory').status, 'ok');
  assert.equal(
    only(healthy(t, { ...ledger(''), 'research/delivery/memory-to-save.md': '# M\n' }), 'memory').status,
    'ok',
  );
  assert.equal(only(healthy(t, { ...ledger(''), ...SLICES('in_progress') }), 'memory').status, 'ok');
});

test('a project that took files of a newer version by hand hears which versions it does not have', (t) => {
  const skill = tempDir(t);
  const assets = path.join(skill, 'assets');
  const skillAt = (version) => `---\nname: x\nmetadata:\n  version: "${version}"\n---\n`;
  const templates = (tool) => ({ 'base/CLAUDE.md.tmpl': 'x\n', 'base/research/tool.mjs': tool, 'base/docs/a.mjs': 'a;\n' });
  const release = (version, tool) => {
    writeFiles(assets, templates(tool));
    writeFiles(skill, { 'SKILL.md': skillAt(version), 'CHANGELOG.md': '# C\n\n## 1.2.0\n\n## 1.1.0\n\n## 1.0.0\n' });
  };
  release('1.0.0', 'one;\n');
  const root = writeFiles(tempDir(t), { 'research/kickoff.json': { ...ANSWERS, modules: [], parts: [], nodeVersion: '24' } });
  scaffold({ target: root, assetsDir: assets });
  const version = () => diagnose(root, ['version'], assets).checks[0];
  assert.deepEqual([version().status, version().summary], ['ok', 'set up with 1.0.0, the version of this skill']);
  release('1.2.0', 'two;\n');
  assert.deepEqual([version().status, version().summary], ['ok', 'set up with 1.0.0; this skill is 1.2.0']);
  writeFiles(root, { 'research/tool.mjs': 'two;\n' });
  const { status, summary, items, fix } = version();
  assert.deepEqual([status, items], ['warn', ['research/tool.mjs']]);
  assert.match(summary, /1 file is here as 1\.2\.0 has it, and skillVersion says 1\.0\.0/);
  assert.match(fix, /1\.1\.0 and 1\.2\.0 did not come through the scaffold[^]*upgrading\.md/);
  // An older copy of the skill cannot say what a newer one brought.
  release('0.9.0', 'two;\n');
  assert.equal(version().status, 'skip');
});
