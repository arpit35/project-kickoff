import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkAnswers } from './lib/answers.mjs';
import { listTree, writeSafely } from './lib/files.mjs';
import { SKILL_DIR } from './lib/templates.mjs';
import { commitAll, git, read, refusal, runScript, statusOf, tempDir, writeFiles } from './lib/testing.mjs';
import { formatReport, scaffold } from './scaffold.mjs';

const SCRIPT = fileURLToPath(new URL('./scaffold.mjs', import.meta.url));

const ANSWERS = {
  projectName: 'Tidepool',
  projectSlug: 'tidepool',
  tagline: "Habits for small teams, without the nagging: it's calm",
  maxAgents: 4,
  modules: [],
  nodeVersion: '24',
};

const TEMPLATES = {
  'base/CLAUDE.md.tmpl': '# {{PROJECT_NAME}}\n\n{{PROJECT_TAGLINE}}. At most {{MAX_AGENTS}} agents. {{DATE}}\n',
  'base/dot-claude/agents/builder.md.tmpl': '---\nname: builder\ndescription: Builds {{PROJECT_SLUG}}.\n---\n',
  'base/dot-gitignore': '.env\nlogs/\n',
  'base/README.md.tmpl': '# {{PROJECT_NAME}}\nOwner {{GITHUB_OWNER}}, branch {{DEFAULT_BRANCH}}\n',
  'base/research/plan/data.json.tmpl': '{ "tagline": "{{PROJECT_TAGLINE}}", "agents": {{MAX_AGENTS}} }\n',
  'base/research/raw.txt': 'keeps {{PROJECT_NAME}} and\r\nits line ends\r\n',
  'base/research/briefs/.gitkeep': '',
  'base/bin/picture.bin': Buffer.from([0, 1, 2, 13, 10, 255]),
  'modules/github/dot-github/workflows/ci.yml.tmpl':
    'node: "{{NODE_VERSION}}"\nref: ${{ github.ref }} ${{GITHUB_SHA}}\nfmt: {{.State}}\n',
  'modules/backend/backend/pyproject.toml.tmpl': 'python = "{{PYTHON_VERSION}}"\n',
};

function setUp(t, { templates = {}, answers = {}, project = {} } = {}) {
  const root = tempDir(t);
  const assetsDir = path.join(root, 'assets');
  const target = path.join(root, 'project');
  const answersFile = path.join(root, 'kickoff.json');
  mkdirSync(target);
  writeFiles(assetsDir, { ...TEMPLATES, ...templates });
  writeFiles(target, project);
  writeFiles(root, { 'kickoff.json': { ...ANSWERS, ...answers } });
  const run = (options = {}) => scaffold({ target, answersFile, assetsDir, ...options });
  return { root, assetsDir, target, answersFile, run };
}

test('fills an empty folder from the base, with dot names and placeholders', (t) => {
  const { target, run } = setUp(t);
  const report = run();
  assert.equal(report.counts.created, 8);
  assert.match(
    read(target, 'CLAUDE.md'),
    /^# Tidepool\n\nHabits for small teams.*At most 4 agents\. \d{4}-\d\d-\d\d\n$/,
  );
  assert.match(read(target, '.claude/agents/builder.md'), /Builds tidepool\./);
  assert.equal(read(target, '.gitignore'), '.env\nlogs/\n');
  assert.match(read(target, 'README.md'), /Owner OWNER, branch main/);
  assert.deepEqual(JSON.parse(read(target, 'research/plan/data.json')), { tagline: ANSWERS.tagline, agents: 4 });
  assert.equal(existsSync(path.join(target, '.github')), false);
});

test('brings nothing of the skill but its templates: a manifest beside them stays there', (t) => {
  const { root, target, run } = setUp(t);
  writeFiles(root, { '.claude-plugin/plugin.json': { name: 'x' }, 'SKILL.md': 'x', 'scripts/a.mjs': '' });
  const { files } = run({ modules: ['github'] });
  assert.deepEqual(files.filter(({ path: file }) => /claude-plugin|SKILL|a\.mjs/.test(file)), []);
  assert.equal(existsSync(path.join(target, '.claude-plugin')), false);
});

test('the record says which version of the skill set the project up, and a newer one says what to do', (t) => {
  const { root, target, run } = setUp(t);
  const versionIs = (version) => writeFiles(root, { 'SKILL.md': `---\nname: x\nmetadata:\n  version: "${version}"\n---\n` });
  const recorded = () => JSON.parse(read(target, 'research/.kickoff-files.json')).skillVersion;
  const hint = (report) => report.warnings.filter((line) => /upgrading\.md/.test(line));
  assert.deepEqual([hint(run()), recorded()], [[], undefined]);
  versionIs('1.3.0');
  assert.match(hint(run())[0], /set up with an older version of this skill, this is 1\.3\.0/);
  assert.equal(recorded(), '1.3.0');
  assert.deepEqual(hint(run()), []);
  versionIs('1.4.0');
  assert.match(hint(run({ dryRun: true }))[0], /set up with 1\.3\.0 of this skill, this is 1\.4\.0/);
  assert.equal(recorded(), '1.3.0');
});

test('the record marks its hashes, or a secret scan takes the one of a tokens.css for a key; older records still count', (t) => {
  const { target, run } = setUp(t);
  run();
  const file = 'research/.kickoff-files.json';
  const record = JSON.parse(read(target, file));
  assert.ok(Object.values(record.files).every((hash) => /^sha256:[0-9a-f]{16}(:[0-9a-f]{16})?$/.test(hash)));
  const old = Object.fromEntries(Object.entries(record.files).map(([path, hash]) => [path, hash.split(':')[1]]));
  writeFiles(target, { [file]: { ...record, files: old }, 'README.md': '# Mine\n' });
  const again = run();
  assert.equal(statusOf(again, 'README.md'), 'kept');
  assert.equal(statusOf(again, 'CLAUDE.md'), 'unchanged');
  assert.deepEqual(JSON.parse(read(target, file)).files, record.files);
});

test('copies every file that is not a template byte for byte, line ends included', (t) => {
  const { target, run } = setUp(t);
  run();
  assert.equal(read(target, 'research/raw.txt'), 'keeps {{PROJECT_NAME}} and\r\nits line ends\r\n');
  assert.deepEqual([...readFileSync(path.join(target, 'bin/picture.bin'))], [0, 1, 2, 13, 10, 255]);
});

test('leaves GitHub and Docker expressions alone in a template', (t) => {
  const { target, run } = setUp(t);
  run({ modules: ['github'] });
  assert.equal(
    read(target, '.github/workflows/ci.yml'),
    'node: "24"\nref: ${{ github.ref }} ${{GITHUB_SHA}}\nfmt: {{.State}}\n',
  );
});

test('makes a target folder that does not exist yet', (t) => {
  const { root, run } = setUp(t);
  run({ target: path.join(root, 'new', 'place') });
  assert.ok(existsSync(path.join(root, 'new/place/CLAUDE.md')));
});

test('a dry run reports the same and writes nothing', (t) => {
  const { target, root, run } = setUp(t, { project: { 'README.md': '# Mine\n' } });
  const dry = run({ dryRun: true });
  assert.deepEqual(listTree(target).files, ['README.md']);
  run({ dryRun: true, target: path.join(root, 'later') });
  assert.equal(existsSync(path.join(root, 'later')), false);
  const real = run();
  assert.deepEqual(dry.files, real.files);
});

test('never overwrites: a file that differs keeps its content and gets the new version beside it', (t) => {
  const { target, run } = setUp(t, { project: { 'README.md': '# Mine\n', '.gitignore': '.env\r\nlogs/\r\n' } });
  const report = run();
  assert.equal(read(target, 'README.md'), '# Mine\n');
  assert.match(read(target, 'README.md.kickoff-new'), /^# Tidepool/);
  assert.equal(statusOf(report, 'README.md'), 'beside');
  assert.equal(statusOf(report, '.gitignore'), 'unchanged', 'only the line ends differ');
  assert.equal(read(target, '.gitignore'), '.env\r\nlogs/\r\n');
});

test('adds the missing lines to an existing .gitignore and takes none away', (t) => {
  const { target, run } = setUp(t, {
    templates: { 'base/dot-gitignore': '# Secrets\n.env*\n!.env.example\n\n# Built\ndist/\n\n# Logs\n*.log\nlogs/\n' },
    project: { '.gitignore': 'dist\r\n*.log\r\n!.env.example\r\n!keep.log' },
  });
  const before = read(target, '.gitignore');
  const dry = run({ dryRun: true });
  assert.equal(statusOf(dry, '.gitignore'), 'merged');
  assert.deepEqual(dry.files.find(({ path: file }) => file === '.gitignore').added, [
    '.env*',
    '!.env.example',
    'logs/',
  ]);
  assert.equal(read(target, '.gitignore'), before);
  const report = run();
  assert.equal(
    read(target, '.gitignore'),
    `${before}\r\n\r\n# Added by the project kickoff\r\n\r\n` +
      '# Secrets\r\n.env*\r\n!.env.example\r\n\r\n# Logs\r\nlogs/\r\n',
    'an exception follows the line it undoes, because the last line that matches wins',
  );
  assert.equal(existsSync(path.join(target, '.gitignore.kickoff-new')), false);
  assert.match(report.warnings.join('\n'), /\.gitignore had exceptions of its own \(!keep\.log\)/);
  assert.match(formatReport(report), /\.gitignore: added \.env\*, !\.env\.example, logs\//);
  const again = run();
  assert.equal(statusOf(again, '.gitignore'), 'unchanged');
  assert.deepEqual(again.warnings, []);
  writeFiles(target, { '.gitignore': 'dist\n' });
  assert.equal(statusOf(run(), '.gitignore'), 'kept', 'a line the project took out again stays out');
});

test('a second run changes nothing', (t) => {
  const { target, run } = setUp(t, { project: { 'README.md': '# Mine\n' } });
  run();
  const snapshot = () =>
    listTree(target).files.map((file) => [file, read(target, file), statSync(path.join(target, file)).mtimeMs]);
  const before = snapshot();
  const again = run();
  assert.deepEqual(snapshot(), before);
  assert.equal(again.counts.created, 0);
  assert.equal(statusOf(again, 'README.md'), 'waiting');
});

test('a later run leaves alone what the project filled in or merged since', (t) => {
  const { target, run } = setUp(t, { project: { 'README.md': '# Mine\n' } });
  run();
  writeFiles(target, { 'CLAUDE.md': '# Tidepool, filled in\n', 'README.md': '# Mine, merged\n' });
  rmSync(path.join(target, 'README.md.kickoff-new'));
  const report = run();
  assert.equal(statusOf(report, 'CLAUDE.md'), 'kept');
  assert.equal(statusOf(report, 'README.md'), 'kept');
  assert.deepEqual(
    listTree(target).files.filter((file) => file.endsWith('.kickoff-new')),
    [],
  );
});

test('offers a template that changed since, and replaces only an offer nobody touched', (t) => {
  const { target, assetsDir, run } = setUp(t, { project: { 'README.md': '# Mine\n' } });
  run();
  writeFiles(assetsDir, { 'base/README.md.tmpl': '# {{PROJECT_NAME}} two\n' });
  assert.equal(statusOf(run(), 'README.md'), 'beside');
  assert.equal(read(target, 'README.md.kickoff-new'), '# Tidepool two\n');
  writeFiles(target, { 'README.md.kickoff-new': 'half merged by a person\n' });
  writeFiles(assetsDir, { 'base/README.md.tmpl': '# {{PROJECT_NAME}} three\n' });
  assert.equal(statusOf(run(), 'README.md'), 'waiting');
  assert.equal(read(target, 'README.md.kickoff-new'), 'half merged by a person\n');
});

test('offers a newer template also when an older offer was still being merged', (t) => {
  const { target, assetsDir, run } = setUp(t, { project: { 'README.md': '# Mine\n' } });
  run();
  writeFiles(target, { 'README.md.kickoff-new': 'half merged by a person\n' });
  writeFiles(assetsDir, { 'base/README.md.tmpl': '# {{PROJECT_NAME}} two\n' });
  assert.equal(statusOf(run(), 'README.md'), 'waiting');
  rmSync(path.join(target, 'README.md.kickoff-new'));
  writeFiles(target, { 'README.md': '# Mine, merged\n' });
  assert.equal(statusOf(run(), 'README.md'), 'beside');
  assert.equal(read(target, 'README.md.kickoff-new'), '# Tidepool two\n');
});

test('leaves out what the answers leave out, and needs no answer for it', (t) => {
  const { target, assetsDir, run } = setUp(t, {
    templates: { 'modules/github/dot-github/workflows/nightly.yml.tmpl': '{{PYTHON_VERSION}}\n' },
    answers: { modules: ['github'], leftOut: ['.github/workflows/nightly.yml', 'bin/', 'docs/old.md'] },
  });
  const report = run();
  assert.equal(statusOf(report, '.github/workflows/nightly.yml'), 'left out');
  assert.equal(statusOf(report, 'bin/picture.bin'), 'left out');
  assert.equal(existsSync(path.join(target, 'bin')), false);
  assert.match(report.warnings.join('\n'), /leftOut or later names docs\/old\.md, which no template writes/);
  writeFiles(target, { 'README.md': '# Mine\n' });
  assert.equal(scaffold({ target, assetsDir }).counts.created, 0, 'the saved answers keep the list');
  assert.match(refusal(setUp(t, { answers: { leftOut: ['../x'] } }).run), /answer "leftOut" must be a list of paths/);
});

test('a dry run names the scripts that could not start without what the answers leave out', (t) => {
  const templates = {
    'base/infra/try.mjs': "import { a } from './common.mjs'\nimport './try-lib.mjs'\n",
    'base/infra/common.mjs': 'export const a = 1\n',
    'base/infra/try-lib.mjs': '',
  };
  const note = /these scripts cannot start.*: infra\/try\.mjs imports infra\/common\.mjs\. Take/;
  const { target, run } = setUp(t, { templates, answers: { leftOut: ['infra/common.mjs'] } });
  assert.match(run({ dryRun: true }).warnings.join('\n'), note);
  writeFiles(target, { 'infra/common.mjs': 'export const a = 2\n' });
  assert.doesNotMatch(run({ dryRun: true }).warnings.join('\n'), /cannot start/, 'the project has one of its own');
  assert.doesNotMatch(setUp(t, { templates }).run().warnings.join('\n'), /cannot start/);
  const both = setUp(t, { templates, answers: { leftOut: ['infra/common.mjs', 'infra/try.mjs'] } });
  assert.doesNotMatch(both.run().warnings.join('\n'), /cannot start/);
});

test('adds a module later from the saved answers alone, and remembers it', (t) => {
  const { target, assetsDir, run } = setUp(t);
  run();
  writeFiles(target, { 'CLAUDE.md': '# Tidepool, filled in\n' });
  const report = scaffold({ target, assetsDir, modules: ['github'] });
  assert.deepEqual(report.modules, ['github']);
  assert.deepEqual(
    report.files.filter(({ status }) => status === 'created').map((file) => file.path),
    ['.github/workflows/ci.yml'],
  );
  assert.deepEqual(JSON.parse(read(target, 'research/kickoff.json')).modules, ['github']);
  assert.deepEqual(run().modules, ['github'], 'also when the first answers file is used again');
});

test('the date of the first run stays, so that a run on another day changes nothing', (t) => {
  const { target, run } = setUp(t);
  run();
  const saved = JSON.parse(read(target, 'research/kickoff.json'));
  writeFiles(target, {
    'research/kickoff.json': { ...saved, date: '2020-02-03' },
    'CLAUDE.md': read(target, 'CLAUDE.md').replace(saved.date, '2020-02-03'),
  });
  assert.equal(run().counts.unchanged, 8);
});

test('keeps empty folders, and does not bring .gitkeep back into a folder in use', (t) => {
  const { target, run } = setUp(t, { templates: { 'base/research/reports/': null } });
  run();
  assert.ok(existsSync(path.join(target, 'research/reports/.gitkeep')));
  rmSync(path.join(target, 'research/briefs/.gitkeep'));
  writeFiles(target, { 'research/briefs/S-001.md': 'x' });
  run();
  assert.equal(existsSync(path.join(target, 'research/briefs/.gitkeep')), false);
});

test('names every missing or wrong answer at once', (t) => {
  const { target, run } = setUp(t, {
    answers: {
      projectName: '',
      projectSlug: 'My App',
      tagline: 'two\nlines',
      maxAgents: 0,
      defaultBranch: 'a..b',
      githubOwner: 'a/b',
      modules: ['github'],
      slug: 'my-app',
    },
  });
  const message = refusal(run);
  for (const key of ['projectName', 'projectSlug', 'tagline', 'maxAgents', 'defaultBranch', 'githubOwner']) {
    assert.match(message, new RegExp(`answer "${key}"`));
  }
  assert.match(message, /"slug" is not known.*the answers are projectName, projectSlug,/);
  assert.deepEqual(listTree(target).files, []);
});

test('wants the form of a GitHub account only from a project that is on GitHub', (t) => {
  const { target, run } = setUp(t, { answers: { githubOwner: 'group/sub-group' } });
  run();
  assert.match(read(target, 'README.md'), /Owner group\/sub-group/);
  assert.match(
    refusal(() => run({ modules: ['github'] })),
    /answer "githubOwner" must be a GitHub user/,
  );
});

test('asks for an answer without a default only when a chosen template needs it', (t) => {
  const { run } = setUp(t);
  run();
  assert.match(
    refusal(() => run({ modules: ['backend'] })),
    /answer "pythonVersion" is missing.*needed by backend\/pyproject\.toml/,
  );
});

test('refuses an unknown module and names the ones there are', (t) => {
  const { run } = setUp(t);
  assert.match(
    refusal(() => run({ modules: ['../github'] })),
    /unknown module "\.\.\/github"; there are: backend, github/,
  );
  assert.match(
    refusal(() => run({ modules: ['mobile'] })),
    /unknown module "mobile"/,
  );
});

test('refuses a module without the one it stands on', (t) => {
  const { run } = setUp(t, {
    templates: { 'modules/observability/infra/loki.yaml': 'x', 'modules/docker/compose.yaml': 'x' },
  });
  assert.match(
    refusal(() => run({ modules: ['observability'] })),
    /observability needs docker: add it/,
  );
  assert.deepEqual(run({ modules: ['observability', 'docker'] }).modules, ['docker', 'observability']);
});

test('refuses two templates for one file, also when only the letters differ in case', (t) => {
  const { target, run } = setUp(t, {
    templates: { 'modules/github/readme.md': 'x', 'modules/backend/bin/picture.bin': 'y' },
  });
  assert.match(
    refusal(() => run({ modules: ['github'] })),
    /two templates write readme\.md: base\/README\.md\.tmpl and modules\/github\/readme\.md/,
  );
  assert.match(
    refusal(() => run({ modules: ['backend'] })),
    /two templates write bin\/picture\.bin/,
  );
  assert.deepEqual(listTree(target).files, []);
});

test('refuses a template that would leave the project or write into .git', (t) => {
  for (const [bad, expected] of [
    ['base/dot-./outside.md', /not safe to write/],
    ['base/dot-git/hooks/pre-commit', /inside \.git/],
    ['base/research/kickoff.json', /this script owns/],
  ]) {
    const { run } = setUp(t, { templates: { [bad]: 'x' } });
    assert.match(refusal(run), expected);
  }
});

test('refuses to write through a link that leads out of the project', (t) => {
  const { root, target, run } = setUp(t);
  mkdirSync(path.join(root, 'elsewhere'));
  symlinkSync(path.join(root, 'elsewhere'), path.join(target, 'research'), 'junction');
  assert.match(refusal(run), /link that leads out of the project/);
  assert.deepEqual(listTree(path.join(root, 'elsewhere')).files, []);
});

test('refuses when a file is in the way of a folder, or a folder in the way of a file', (t) => {
  assert.match(refusal(setUp(t, { project: { research: 'a file' } }).run), /research is a file in the project/);
  assert.match(refusal(setUp(t, { project: { 'README.md/': null } }).run), /README\.md: a folder with this name/);
});

test('refuses the skill, a drive and a home folder as the target', (t) => {
  const { run } = setUp(t);
  assert.match(
    refusal(() => run({ target: path.join(SKILL_DIR, 'evals') })),
    /inside the skill itself/,
  );
  assert.match(
    refusal(() => run({ target: path.parse(SKILL_DIR).root })),
    /a drive or a home folder/,
  );
});

test('refuses a folder inside a bigger repository, also one that is not there yet', (t) => {
  const { root, target, run } = setUp(t);
  git(root, 'init', '-q');
  assert.match(refusal(run), /is a folder inside the repository .*choose the top folder.*git init/);
  assert.match(
    refusal(() => run({ target: path.join(root, 'apps', 'new') })),
    /is a folder inside the repository/,
  );
  assert.deepEqual(listTree(target).files, []);
  git(target, 'init', '-q');
  run();
});

test('says when the default branch is not there', (t) => {
  const { target, run } = setUp(t, { project: { 'a.txt': 'x\n' } });
  commitAll(target, 'trunk');
  const { warnings } = run({ dryRun: true });
  assert.match(warnings.join('\n'), /defaultBranch is "main", but there is no such branch here; this is "trunk"/);
  git(target, 'branch', 'main');
  assert.deepEqual(run().warnings, [], 'work on a side branch is fine');
});

test('leaves no half-written file behind', (t) => {
  const { target, run } = setUp(t, { project: { 'README.md': '# Mine\n' } });
  run();
  const place = path.join(target, 'place.txt');
  mkdirSync(path.join(target, 'folder', 'in-use'), { recursive: true });
  assert.throws(() => writeSafely(path.join(target, 'folder'), 'x'));
  assert.throws(() => writeSafely(path.join(target, 'README.md'), 'x', { isNew: true }), /exists/);
  assert.equal(read(target, 'README.md'), '# Mine\n');
  writeSafely(place, 'one');
  writeSafely(place, 'two');
  assert.equal(read(target, 'place.txt'), 'two');
  assert.deepEqual(
    listTree(target).files.filter((file) => file.endsWith('.tmp')),
    [],
  );
});

test('refuses a placeholder that is not on the list', (t) => {
  const { run } = setUp(t, { templates: { 'base/x.md.tmpl': '{{COMPANY}}' } });
  assert.match(refusal(run), /base\/x\.md\.tmpl uses \{\{COMPANY\}\}, which is not a known placeholder/);
});

test('warns about an answer it does not know', (t) => {
  const { run } = setUp(t, { answers: { colour: 'blue' } });
  assert.match(run().warnings[0], /"colour" is not known/);
});

test('the command prints a table or JSON, and ends with 2 when it refuses', (t) => {
  const { target, answersFile, assetsDir } = setUp(t, { project: { 'README.md': '# Mine\n' } });
  const base = ['--target', target, '--assets', assetsDir];
  const help = runScript(SCRIPT, ['--help']).out;
  assert.match(help, /--dry-run/);
  const example = JSON.parse(help.match(/^ {2}\{\n[^]*?\n {2}\}$/m)[0]);
  assert.deepEqual(checkAnswers({ ...example, modules: ['github'] }).problems, []);
  assert.deepEqual(checkAnswers(example).missing.size, 0, 'the example names every answer');
  const noAnswers = runScript(SCRIPT, base);
  assert.equal(noAnswers.code, 2);
  assert.match(
    noAnswers.err,
    /there are no answers yet: write them into .*kickoff\.json, or name their file with --answers/,
  );
  const table = runScript(SCRIPT, [...base, '--answers', answersFile, '--modules', 'github']);
  assert.equal(table.code, 0, table.err);
  assert.match(table.out, /created\s+8/);
  assert.match(table.out, /README\.md\.kickoff-new/);
  const json = JSON.parse(runScript(SCRIPT, [...base, '--json']).out);
  assert.equal(json.counts.created, 0);
  assert.deepEqual(json.modules, ['github']);
  assert.equal(runScript(SCRIPT, [...base, '--what']).code, 2);
});
