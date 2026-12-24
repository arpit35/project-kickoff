import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { diagnose, formatResult } from './doctor.mjs';
import { UsageError } from './lib/cli.mjs';
import { ASSETS, BUILDING, LEDGER, agent, healthy, only } from './lib/testing-doctor.mjs';
import { commitAll, runScript, tempDir, writeFiles } from './lib/testing.mjs';

const SCRIPT = fileURLToPath(new URL('./doctor.mjs', import.meta.url));

test('a complete project is ready, without a warning', (t) => {
  const { ready, checks } = diagnose(healthy(t), [], ASSETS);
  assert.deepEqual(
    checks.filter(({ status }) => status !== 'ok'),
    [],
  );
  assert.equal(ready, true);
});

test('finds the markers and placeholders that nobody filled in', (t) => {
  const root = healthy(t, {
    'CLAUDE.md': '# {{PROJECT_NAME}}\n\n[[FILL: what the product does]]\n`{{ .State }}` ${{ github.ref }} {{OTHER}}\n',
    'docs/notes.yml': 'run: "[[FILL: the build command]]"\n',
  });
  const check = only(root, 'placeholders');
  assert.equal(check.status, 'fail');
  assert.deepEqual(check.items, [
    'CLAUDE.md:1  {{PROJECT_NAME}}',
    'CLAUDE.md:3  [[FILL: what the product does]]',
    'docs/notes.yml:1  [[FILL: the build command]]',
  ]);
});

test('lets templates, briefs, scripts and a mention of the marker hold it', (t) => {
  const root = healthy(t, {
    'research/delivery/templates/report.md': '[[FILL: the summary]]\n',
    'research/delivery/briefs/S-001.md': '[[FILL: your answer]]\n',
    'research/delivery/milestones/M0/brief.md': '[[FILL: your answer]]\n',
    'research/plan/make-brief.mjs': 'const mark = "[[FILL: the goal]]";\n',
    'README.md': 'A line with `[[FILL: …]]` or `[[FILL:` waits for you.\n',
  });
  assert.equal(only(root, 'placeholders').status, 'ok');
});

test('names every file that still waits to be merged', (t) => {
  const check = only(healthy(t, { 'README.md.kickoff-new': 'x', 'docs/.x.kickoff-new': 'x' }), 'merge');
  assert.deepEqual([check.status, check.items], ['fail', ['README.md.kickoff-new', 'docs/.x.kickoff-new']]);
});

test('asks for the core files, and for what the templates of a chosen module bring', (t) => {
  const answers = { projectName: 'T', projectSlug: 't', tagline: 'x', modules: ['mobile'] };
  const root = healthy(t, {
    'research/kickoff.json': answers,
    'app/README.md': 'x',
    'research/plan/next-slices.mjs': null,
  });
  const check = only(root, 'files');
  assert.deepEqual([check.status, check.items], ['fail', ['research/plan/next-slices.mjs', '.ci/run.yml']]);
  assert.equal(only(root, 'answers').status, 'ok');
  const unknown = healthy(t, { 'research/kickoff.json': { ...answers, modules: ['desktop'] } });
  assert.deepEqual(only(unknown, 'answers').items, ['unknown module "desktop"']);
});

test('names the files that still say OWNER, and asks nothing of a project without a repository', (t) => {
  const answers = { projectName: 'T', projectSlug: 't', tagline: 'x' };
  assert.equal(only(healthy(t, { 'research/kickoff.json': answers }), 'answers').status, 'ok');
  const check = only(healthy(t, { 'research/kickoff.json': answers, 'CLAUDE.md': 'See OWNER/t\n' }), 'answers');
  assert.deepEqual([check.status, check.items], ['warn', ['CLAUDE.md']]);
  assert.match(check.summary, /^1 file still says OWNER/);
});

test('warns, and stays ready, when a phase left nothing or a scaffolded file is gone', (t) => {
  const root = healthy(t, {
    'research/artifact/dist/index.html': null,
    'research/.kickoff-files.json': { files: { 'docs/gone.md': 'x' } },
  });
  const { ready, checks } = diagnose(root, ['files'], ASSETS);
  assert.equal(ready, true);
  assert.equal(checks[0].status, 'warn');
  assert.match(
    checks[0].items.join('\n'),
    /artifact\/dist\/index\.html: the review page.*build-data\.mjs\n.*docs\/gone\.md: it came with the set-up and is gone/,
  );
});

test('sees the built review page although git does not keep it', (t) => {
  const root = healthy(t, { 'research/artifact/.gitignore': 'dist/\n' });
  commitAll(root);
  assert.equal(only(root, 'files').status, 'ok');
});

test('asks a lean project for nothing that its form leaves out, and for the rest once it is set to whole', (t) => {
  const answers = { projectName: 'T', projectSlug: 't', tagline: 'x' };
  const root = healthy(t, {
    'research/kickoff.json': { ...answers, form: 'lean' },
    'research/artifact/': null,
    'research/artifact-requirements.md': null,
  });
  const check = only(root, 'files');
  assert.deepEqual([check.status, check.items], ['ok', []]);
  assert.match(only(root, 'answers').summary, /base; form: lean/);
  writeFiles(root, { 'research/kickoff.json': { ...answers, form: 'whole' } });
  const later = only(root, 'files');
  assert.equal(later.status, 'fail');
  assert.ok(later.items.includes('research/artifact/build-data.mjs'));
});

test('follows relative links, their anchors, and leaves out code and URLs', (t) => {
  const root = healthy(t, {
    'docs/adr/a.md': [
      '# The first, *big* step: 1',
      '[ok](../../README.md) [ok](../adr/) [ok](#the-first-big-step-1) [url](https://example.com/x) [mail](mailto:a@example.com)',
      '`[code](nowhere.md)` [ok](<../my file.md>) [ok](../my%20file.md#second-title)',
      '```',
      '[code](nowhere.md)',
      '```',
      '[broken](gone.md) [no heading](../my%20file.md#third) ![image](x.png)',
      '',
      '[ref]: ../../../../far.md',
    ].join('\n'),
    'docs/my file.md': '# One\n## Second title\n',
  });
  // The hand-over keeps memories there word for word, with links between them.
  writeFiles(root, { 'research/delivery/memory-to-save.md': '[other](another-memory.md)\n' });
  const { status, items } = only(root, 'links');
  assert.equal(status, 'fail');
  assert.deepEqual(items, [
    'docs/adr/a.md:7  gone.md does not exist',
    'docs/adr/a.md:7  ../my%20file.md#third: there is no heading for #third',
    'docs/adr/a.md:7  x.png does not exist',
    'docs/adr/a.md:9  ../../../../far.md leads out of the project',
  ]);
});

test('refuses an agent definition that Claude Code cannot read, or that sets a model', (t) => {
  const root = healthy(t, {
    '.claude/agents/plan-writer.md': agent('writer', 'model: opus\neffort: high\n'),
    '.claude/agents/research-critic.md': '---\nname: research-critic\ndescription: Refutes gaps: one by one\n---\n',
    '.claude/agents/market-researcher.md': 'No frontmatter\n',
    '.claude/agents/plan-validator.md':
      '---\nname: plan-validator\ndescription: >-\n  Checks a plan: once,\n  as a whole.\ntools: Read, Grep\n---\n',
  });
  const { items } = only(root, 'agents');
  assert.equal(items.length, 5);
  assert.match(items.join('\n'), /market-researcher\.md: no frontmatter/);
  assert.match(items.join('\n'), /plan-writer\.md: "name" is writer.*\n.*sets "model".*\n.*sets "effort"/);
  assert.match(items.join('\n'), /research-critic\.md: frontmatter "description" holds ": "/);
});

test('names a JSON file that does not parse', (t) => {
  const { status, items } = only(healthy(t, { 'research/plan/areas.json': '{ "areas": [ }' }), 'json');
  assert.equal(status, 'fail');
  assert.match(items[0], /^research\/plan\/areas\.json: not valid JSON/);
});

test('checks the delivery settings, and warns when they differ from the answers', (t) => {
  const wrong = healthy(t, {
    'research/delivery/delivery.config.json': {
      project: { name: 'T' },
      maxAgents: 0,
      lanes: 'many',
      verify: { step: [] },
    },
  });
  const { status, items } = only(wrong, 'config');
  assert.equal(status, 'fail');
  for (const setting of [/^project\.slug/, /^maxAgents/, /^lanes/, /"step"/])
    assert.ok(
      items.some((item) => setting.test(item)),
      String(setting),
    );
  const root = healthy(t, {
    'research/kickoff.json': {
      projectName: 'Tidepool',
      projectSlug: 'tidepool',
      tagline: 'Habits',
      maxAgents: 6,
      modules: [],
    },
  });
  const differs = only(root, 'config');
  assert.deepEqual(
    [differs.status, differs.items],
    ['warn', ['maxAgents: 6 in research/kickoff.json, 3 in research/delivery/delivery.config.json']],
  );
});

test('reads the ledger table: cells, statuses and ids', (t) => {
  const broken = `${LEDGER}| K0 | Intake | finished | | | |\n| GATE | Plan | done (owner) | | | |\n| K0 | Again | done | | | |\n`;
  assert.deepEqual(only(healthy(t, { 'research/PROGRESS.md': broken }), 'ledger').items, [
    'research/PROGRESS.md:5  "finished" is not a status',
    'research/PROGRESS.md:6  "done (owner)" is not a status',
    'research/PROGRESS.md:7  the id K0 appears twice',
  ]);
  const short = `${LEDGER}| K1 | Scaffold | done | |\n`;
  assert.match(
    only(healthy(t, { 'research/PROGRESS.md': short }), 'ledger').items[0],
    /PROGRESS\.md:5 has 4 cells, not 6/,
  );
  assert.match(only(healthy(t, { 'research/PROGRESS.md': '# Empty\n' }), 'ledger').items[0], /has no table/);
});

test('names the gates the owner has not opened, and says that building waits for them', (t) => {
  const open = `${LEDGER}| GATE | Direction | done | | | |\n| GATE | Plan | GATE | | | |\n\n${BUILDING}| GATE | Release | GATE | | | |\n`;
  const result = diagnose(healthy(t, { 'research/PROGRESS.md': open }), ['ledger', 'gates'], ASSETS);
  assert.equal(result.ready, true);
  assert.deepEqual([result.checks[1].status, result.checks[1].items.length], ['warn', 1]);
  assert.match(result.checks[1].items[0], /GATE "Plan" in research\/PROGRESS\.md is not open/);
  assert.match(formatResult(result), /\nReady to build, when the owner has approved the plan\.$/);
  assert.match(formatResult(diagnose(healthy(t), ['gates'], ASSETS)), /\nReady to build\.$/);
});

test('refuses a project in a folder of a bigger repository', (t) => {
  const root = healthy(t);
  const inside = path.join(root, 'research');
  execFileSync('git', ['-C', root, 'init', '-q', '-b', 'main']);
  assert.throws(
    () => diagnose(inside, [], ASSETS),
    (error) => error instanceof UsageError && /is a folder inside the repository/.test(error.message),
  );
  assert.equal(only(root, 'answers').status, 'ok');
});

test('says when the default branch of the answers is not there', (t) => {
  const root = healthy(t);
  execFileSync('git', ['-C', root, 'init', '-q', '-b', 'trunk']);
  const { status, items } = only(root, 'config');
  assert.deepEqual(
    [status, items],
    ['warn', ['defaultBranch is "main", but there is no such branch here; this is "trunk"']],
  );
});

test('says when an image starts from another version than the answers', (t) => {
  const answers = { projectName: 'Tidepool', projectSlug: 'tidepool', tagline: 'Habits', nodeVersion: '24' };
  const root = healthy(t, {
    'research/kickoff.json': { ...answers, pythonVersion: '3.14' },
    'infra/web.Dockerfile': 'ARG NODE_IMAGE=node:26.1.0-alpine@sha256:ab\nFROM ${NODE_IMAGE}\n',
    'infra/api.Dockerfile': 'FROM docker.io/library/python:3.14.2-slim AS build\n',
  });
  assert.deepEqual(only(root, 'config').items, [
    'infra/web.Dockerfile starts from node 26.1.0, research/kickoff.json says nodeVersion 24',
  ]);
});

test('asks for the module that another one stands on', (t) => {
  const assets = writeFiles(tempDir(t), {
    'base/a.md': 'x',
    'modules/observability/b.md': 'x',
    'modules/docker/c.md': 'x',
  });
  const answers = { projectName: 'T', projectSlug: 't', tagline: 'x', modules: ['observability'] };
  const [check] = diagnose(healthy(t, { 'research/kickoff.json': answers }), ['answers'], assets).checks;
  assert.deepEqual(check.items, ['the module observability needs docker: add it to the modules']);
});

test('asks for nothing that the answers leave out', (t) => {
  const answers = { projectName: 'T', projectSlug: 't', tagline: 'x', modules: ['mobile'] };
  const root = healthy(t, {
    'research/kickoff.json': { ...answers, leftOut: ['.ci/', 'docs/gone.md'] },
    'research/.kickoff-files.json': { files: { 'docs/gone.md': 'x' } },
    'app/README.md': 'x',
  });
  assert.deepEqual(only(root, 'files').items, []);
});

test('wants .env and the logs left out of git, and .env.example in it', (t) => {
  assert.equal(only(healthy(t, { '.gitignore': '*.log\n' }), 'gitignore').items.length, 2);
  assert.match(only(healthy(t, { '.gitignore': '.env*\nlogs\n' }), 'gitignore').items[0], /!\.env\.example/);
  assert.equal(only(healthy(t, { '.gitignore': '.env*\n!.env.example\nlogs\n' }), 'gitignore').status, 'ok');
});

test('wants a worktree folder inside the project left out of git', (t) => {
  const inside = { 'research/delivery/delivery.config.json': { worktrees: { root: '.claude/worktrees' } } };
  assert.match(only(healthy(t, inside), 'gitignore').items[0], /\.claude\/worktrees\//);
  const ignored = { ...inside, '.gitignore': '.env\nlogs/\n.claude/worktrees/\n' };
  assert.equal(only(healthy(t, ignored), 'gitignore').status, 'ok');
});

test('finds values that look like secrets without repeating them', (t) => {
  // Invented, and put together here, so that a scanner that reads this file finds nothing.
  const token = `ghp_${'a1B2'.repeat(9)}`;
  const password = ['Zk29', 'fjQ8', 'xWv1'].join('');
  const key = ['9f8e7d', '6c5b4a', '3f2e1d'].join('');
  const root = healthy(t, {
    'docs/setup.md': `Use ${token}\npostgres://app:local-password@db/app\npostgres://app:${password}@db.example.com/app\n`,
    '.env.example':
      `SESSION_SECRET=change-me-please\nMAIL_API_KEY=${key}\nPORT=8080\nEMPTY_TOKEN=\nNEXT=1\n`,
  });
  const { status, items } = only(root, 'secrets');
  assert.equal(status, 'fail');
  assert.deepEqual(items, [
    '.env.example:2  MAIL_API_KEY has a value that looks real',
    'docs/setup.md:1  looks like a GitHub token',
    'docs/setup.md:3  looks like a password inside a URL',
  ]);
  assert.ok(!JSON.stringify(items).includes(token));
});

test('warns when a rule file is longer than its budget', (t) => {
  const check = only(healthy(t, { 'frontend/CLAUDE.md': 'line\n'.repeat(151) }), 'sizes');
  assert.deepEqual([check.status, check.items], ['warn', ['frontend/CLAUDE.md: 151 lines, the budget is 150']]);
});

test("runs the project's own checks and shows what they say", (t) => {
  const root = healthy(t, {
    'research/plan/build-roadmap.mjs':
      'console.error("HAB-01 has no acceptance", process.argv.slice(2).join(" "));\nprocess.exit(1);\n',
  });
  const check = only(root, 'plan');
  assert.deepEqual([check.status, check.items], ['fail', ['HAB-01 has no acceptance --strict --check --quiet']]);
  assert.match(only(healthy(t, { 'research/plan/slices.json': { slices: [] } }), 'plan').summary, /no plan yet/);
  assert.equal(only(healthy(t, { 'research/delivery/tools/check-records.mjs': null }), 'records').status, 'skip');
});

test('a link in a marker is an offer, and counts from the moment the marker is filled in', (t) => {
  const line = 'See [the page](docs/later.md).';
  const asked = healthy(t, { 'CLAUDE.md': `# Rules\n\n- [[FILL: keep when several people build: "${line}"]] [here](docs/gone.md)\n` });
  assert.deepEqual(only(asked, 'links').items, ['CLAUDE.md:3  docs/gone.md does not exist']);
  assert.deepEqual(only(healthy(t, { 'CLAUDE.md': `# Rules\n\n- ${line}\n` }), 'links').items, [
    'CLAUDE.md:3  docs/later.md does not exist',
  ]);
});

test('the command ends with 0 when ready, 1 when not, 2 for wrong use', (t) => {
  const root = healthy(t);
  const good = runScript(SCRIPT, ['--target', root, '--assets', ASSETS]);
  assert.equal(good.code, 0, good.out + good.err);
  assert.match(good.out, /Ready to build\./);
  rmSync(path.join(root, 'research/README.md'));
  const bad = runScript(SCRIPT, ['--target', root, '--assets', ASSETS, '--json', '--only', 'files,json']);
  assert.equal(bad.code, 1);
  assert.deepEqual(
    JSON.parse(bad.out).checks.map(({ id, status }) => [id, status]),
    [
      ['files', 'fail'],
      ['json', 'ok'],
    ],
  );
  assert.equal(runScript(SCRIPT, []).code, 2);
  assert.equal(runScript(SCRIPT, ['--target', path.join(root, 'nowhere')]).code, 2);
  assert.equal(runScript(SCRIPT, ['--target', root, '--only', 'colours']).code, 2);
});
