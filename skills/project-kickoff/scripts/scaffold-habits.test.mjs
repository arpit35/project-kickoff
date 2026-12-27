import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { commitAll, git, newProject, read, statusOf, writeFiles } from './lib/testing.mjs';
import { formatReport } from './scaffold.mjs';

const ANSWERS = { nodeVersion: '24', parts: [] };
const heldBack = (report) => report.files.find((file) => file.path === '.gitignore').heldBack ?? [];
const isIgnored = (target, file) => {
  try {
    return git(target, 'check-ignore', '--no-index', file).trim() !== '';
  } catch {
    return false;
  }
};
/** The files that were there before and that git would now store in another form. */
const changedInGit = (target) => {
  git(target, 'config', 'core.safecrlf', 'false');
  git(target, 'add', '--renormalize', '.');
  return git(target, 'diff', '--cached', '--name-only').trim();
};

test('a repository that tracks .log files in latin-1 keeps every byte of them, and new ones are still seen', (t) => {
  const log = Buffer.from('K\xfcste, 7 \xb0C\r\nEbbe\n', 'latin1');
  const { target, run } = newProject(t, {
    files: { 'stations/north.log': log, 'stations/south.log': log, 'read.py': 'print(1)\n' },
    answers: ANSWERS,
    isRepository: true,
  });
  run();
  assert.deepEqual(readFileSync(path.join(target, 'stations/north.log')), log);
  assert.equal(changedInGit(target), '');
  assert.equal(isIgnored(target, 'stations/east.log'), false);
  assert.equal(isIgnored(target, 'research/delivery/logs/S-001/check.log'), true, 'the logs of the delivery are');
});

test('a line that would hide a kind of file the repository tracks is left out and named', (t) => {
  const { target, run } = newProject(t, {
    files: { 'site.js': '1\n', 'dist/app.js': '1\n', '.env.development': 'PORT=1\n', 'certs/test.pem': 'x\n' },
    answers: { ...ANSWERS, modules: ['frontend-react'] },
    isRepository: true,
  });
  const report = run();
  assert.deepEqual(
    heldBack(report)
      .map(({ rule, file }) => `${rule} ${file}`)
      .sort(),
    ['*.pem certs/test.pem', '.env* .env.development', 'dist/ dist/app.js'],
  );
  for (const file of ['dist/new.js', '.env.development', 'certs/other.pem'])
    assert.equal(isIgnored(target, file), false, file);
  for (const file of ['.env', '.env.local', 'api/.env.production.local', 'x.key', 'node_modules/a/b.js'])
    assert.equal(isIgnored(target, file), true, `${file} stays out of git`);
  assert.match(
    formatReport(report),
    /Held back, because the repository has habits of its own:\n[^]*dist\/ in \.gitignore: the repository tracks such files \(dist/,
  );
  assert.equal(statusOf(run(), '.gitignore'), 'unchanged');
});

test('a repository with Windows line ends keeps them: the rules cover only the folders of the kickoff', (t) => {
  const { target, run } = newProject(t, {
    files: {
      'src/main.cs': 'class A\r\n{\r\n}\r\n',
      'run.bat': '@echo off\r\n',
      'docs/how-to.md': '# How\r\n',
      '.claude/skills/ours/SKILL.md': '---\r\nname: ours\r\n---\r\n',
    },
    answers: ANSWERS,
    isRepository: true,
  });
  const report = run();
  const rules = read(target, '.gitattributes');
  assert.doesNotMatch(rules, /^\* /m, 'no rule for all files');
  assert.doesNotMatch(rules, /^\*\.bat/m, 'run.bat is stored with CRLF, so git would show it as changed');
  assert.match(formatReport(report), /\*\.bat text eol=crlf in \.gitattributes: a rule for the whole repository/);
  assert.match(rules, /^research\/\*\* text=auto eol=lf$/m);
  assert.doesNotMatch(rules, /^(docs|\.claude|\.claude\/skills)\/\*\* text/m, 'a folder with files of the repository');
  const eol = (file) => git(target, 'check-attr', 'eol', '--', file).trim().split(': ').at(-1);
  assert.equal(eol('research/PROGRESS.md'), 'lf');
  assert.equal(eol('docs/runbooks/README.md'), 'lf');
  assert.equal(eol('docs/how-to.md'), 'unspecified');
  assert.equal(eol('src/main.cs'), 'unspecified');
  assert.equal(changedInGit(target), '');
  assert.equal(existsSync(path.join(target, '.editorconfig')), false);
  assert.equal(statusOf(report, '.editorconfig'), 'left out');
  assert.match(report.warnings.join('\n'), /\.gitattributes covers only the folders of the kickoff/);
  assert.deepEqual(run().warnings, [], 'said once, when the file is new');
});

test('a skill of others keeps its bytes, and its command file keeps the line ends that Windows needs', (t) => {
  const { target, run } = newProject(t, {
    files: { 'src/main.c': 'int a;\n', '.claude/skills/theirs/SKILL.md': '# Theirs\n', 'bin/start.cmd': '@echo off\n' },
    answers: ANSWERS,
    isRepository: true,
  });
  const { files } = run();
  const rules = read(target, '.gitattributes');
  assert.match(rules, /^\.claude\/skills\/\*\* -text$/m);
  assert.match(rules, /^\*\.cmd text eol=crlf$/m);
  assert.equal(changedInGit(target), '');
  assert.deepEqual(files.find(({ path: file }) => file === '.gitattributes').notTaken ?? [], []);
});

test('notes and finished drawings under docs/ are no habit', (t) => {
  const { run } = newProject(t, {
    files: { 'docs/design/first/index.html': '<p>One</p>\r\n', 'docs/design/first/look.css': 'p{}\n' },
    answers: ANSWERS,
    isRepository: true,
  });
  assert.equal(statusOf(run(), '.editorconfig'), 'created');
});

test('the habits are still known when the kickoff files are committed and a module follows', (t) => {
  const { target, answer, run } = newProject(t, {
    files: { 'src/main.cs': 'class A\r\n' },
    isRepository: true,
  });
  run({ stage: 'research' });
  assert.equal(existsSync(path.join(target, '.gitattributes')), false, 'the small set has no rules for line ends');
  commitAll(target);
  answer(ANSWERS);
  run();
  commitAll(target);
  const report = run({ modules: ['frontend-react'] });
  assert.doesNotMatch(read(target, '.gitattributes'), /^\* /m);
  assert.match(read(target, '.gitattributes'), /^frontend\/\*\* text=auto eol=lf$/m);
  assert.equal(statusOf(report, '.editorconfig'), 'left out');
});

for (const [what, options] of [
  ['an empty folder', {}],
  [
    'a repository with only what a host puts into it',
    { files: { 'README.md': '# Tidepool\n', LICENSE: 'MIT\n', '.gitignore': 'node_modules\n' }, isRepository: true },
  ],
])
  test(`${what} gets the rules for all files`, (t) => {
    const { target, answer, run } = newProject(t, options);
    run({ stage: 'research' });
    if (options.isRepository) commitAll(target);
    answer(ANSWERS);
    const report = run();
    assert.match(read(target, '.gitattributes'), /^\* text=auto eol=lf$/m);
    assert.ok(existsSync(path.join(target, '.editorconfig')));
    assert.deepEqual(heldBack(report), []);
    assert.equal(report.counts['left out'], 0);
  });

for (const [what, init] of [
  ['is not in git yet', false],
  ['has no commit yet', true],
])
  test(`code that ${what} keeps its form too`, (t) => {
    const { target, answer, run } = newProject(t, {
      files: { 'src/main.cs': 'class A\r\n', 'README.md': '# Ours\r\n' },
    });
    if (init) git(target, 'init', '-q');
    run({ stage: 'research' });
    answer(ANSWERS);
    const report = run();
    assert.doesNotMatch(read(target, '.gitattributes'), /^\* /m);
    assert.equal(statusOf(report, '.editorconfig'), 'left out');
  });

test('the small set leaves the README and the attributes of a repository alone', (t) => {
  const { target, run } = newProject(t, {
    files: { 'README.md': '# Ours\n', '.gitignore': Buffer.from('# K\xfcste\ndata/', 'latin1'), 'a.py': '1\n' },
    isRepository: true,
  });
  const report = run({ stage: 'research' });
  assert.equal(read(target, 'README.md'), '# Ours\n');
  assert.equal(existsSync(path.join(target, 'README.md.kickoff-new')), false);
  assert.equal(statusOf(report, 'README.md'), 'left out');
  const ignore = readFileSync(path.join(target, '.gitignore'));
  assert.ok(ignore.subarray(0, 13).equals(Buffer.from('# K\xfcste\ndata/', 'latin1').subarray(0, 13)));
  assert.match(ignore.toString('latin1'), /data\/\n\n# Added by the project kickoff\n[^]*^\.env\*$/m);
});

test('a repository with a CLAUDE.md keeps it, and the summary says where a new session finds its place', (t) => {
  const { target, answer, run } = newProject(t, {
    files: { 'CLAUDE.md': '# Ours\r\n', 'a.py': '1\n' },
    isRepository: true,
  });
  const report = run({ stage: 'research' });
  assert.equal(read(target, 'CLAUDE.md'), '# Ours\r\n');
  assert.equal(existsSync(path.join(target, 'CLAUDE.md.kickoff-new')), false);
  assert.equal(statusOf(report, 'CLAUDE.md'), 'left out');
  assert.match(formatReport(report), /Note: CLAUDE\.md is yours and stays as it is\. .*only in research\/PROGRESS\.md/);
  answer(ANSWERS);
  const full = run();
  assert.equal(statusOf(full, 'CLAUDE.md'), 'beside');
  assert.doesNotMatch(formatReport(full), /CLAUDE\.md is yours/);
});

test('the lines of a module come with the module, and a line that was taken out stays out', (t) => {
  const { target, run } = newProject(t, { answers: ANSWERS });
  run();
  const base = read(target, '.gitignore');
  for (const line of [/^node_modules\/$/m, /^\*\.log$/m, /^__pycache__\/$/m, /tfstate/])
    assert.doesNotMatch(base, line);
  writeFiles(target, { '.gitignore': base.replace('.idea/\n', '') });
  const report = run({ modules: ['frontend-react', 'site'] });
  const ignore = read(target, '.gitignore');
  assert.equal(statusOf(report, '.gitignore'), 'merged');
  assert.equal(ignore.match(/^node_modules\/$/gm).length, 1, 'two modules with the same line');
  assert.doesNotMatch(ignore, /^\.idea\/$/m);
});

test('the summary of a large repository fits one screen', (t) => {
  const files = Object.fromEntries(Array.from({ length: 300 }, (_, n) => [`src/part-${n}/index.ts`, `${n}\r\n`]));
  Object.assign(files, {
    'README.md': '# Ours\n',
    'CLAUDE.md': '# Ours\n',
    'CHANGELOG.md': '# Ours\n',
    '.env.example': 'A=\n',
    '.env.development': 'A=1\n',
    '.gitattributes': '*.png binary\n',
    'docs/adr/README.md': '# Ours\n',
    'dist/a.js': '1\n',
  });
  const { run } = newProject(t, {
    files,
    answers: {
      ...ANSWERS,
      modules: ['github', 'frontend-react', 'site', 'backend-python', 'docker'],
      pythonVersion: '3.14',
    },
    isRepository: true,
  });
  const text = formatReport(run());
  assert.ok(text.split('\n').length <= 45, `it has ${text.split('\n').length} lines:\n${text}`);
});
