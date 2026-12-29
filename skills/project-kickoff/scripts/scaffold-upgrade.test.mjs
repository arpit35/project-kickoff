// A newer version of the skill comes to a project that an older one set up: what changed, whom it concerns, and what
// collides with the project's own edits has to be known before anything is written.
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { earlierTexts } from './lib/earlier.mjs';
import { formatChange } from './lib/report.mjs';
import { FULL, isSeed, listStage } from './lib/stages.mjs';
import { ASSETS_DIR, listModules } from './lib/templates.mjs';
import { FIRST_ANSWERS, read, refusal, runScript, statusOf, tempDir, writeFiles } from './lib/testing.mjs';
import { formatReport, scaffold } from './scaffold.mjs';

const SCRIPT = fileURLToPath(new URL('./scaffold.mjs', import.meta.url));
const skillAt = (version) => `---\nname: x\nmetadata:\n  version: "${version}"\n---\n`;
const lines = (...text) => `${text.join('\n')}\n`;

const RULES = ['# {{PROJECT_NAME}}', '', 'One.', '', 'Two.', '', 'Three.', '', 'Four.'];
const THEN = {
  'base/CLAUDE.md.tmpl': lines(...RULES),
  'base/research/process.md.tmpl': lines(...RULES),
  'base/research/tool.mjs': 'export const a = [1, 2];\n',
  'base/docs/old.md': '# Old\n',
  'modules/docker/infra/a.yml': 'a: 1\n',
};
const NOW = {
  'base/CLAUDE.md.tmpl': lines(...RULES).replace('Four.', 'Four, and tests.'),
  'base/research/process.md.tmpl': lines(...RULES).replace('Two.', 'Two, but later.'),
  'base/research/tool.mjs': 'export const a = [1, 2, 3];\n',
  'base/docs/old.md': '# Old\n',
  'base/docs/new.md': '# New\n',
  'modules/docker/infra/a.yml': 'a: 1\n',
  'modules/docker/infra/b.yml': 'b: 1\n',
};

/** A project that version 1.0.0 set up, and a run of 1.1.0 over it. */
function upgrade(t, { edits = {}, answers = {}, then = THEN, now = NOW } = {}) {
  const root = tempDir(t);
  writeFiles(path.join(root, 'then'), { 'SKILL.md': skillAt('1.0.0') });
  writeFiles(path.join(root, 'then/assets'), then);
  writeFiles(path.join(root, 'now'), { 'SKILL.md': skillAt('1.1.0') });
  writeFiles(path.join(root, 'now/assets'), now);
  const target = writeFiles(path.join(root, 'project'), {
    'research/kickoff.json': { ...FIRST_ANSWERS, parts: [], nodeVersion: '24', ...answers },
  });
  scaffold({ target, assetsDir: path.join(root, 'then/assets') });
  writeFiles(target, edits);
  const previous = path.join(root, 'then');
  const run = (options = {}) => scaffold({ target, assetsDir: path.join(root, 'now/assets'), previous, ...options });
  return { root, target, run };
}

const FILLED = lines(...RULES).replace('{{PROJECT_NAME}}', FIRST_ANSWERS.projectName);

test('what does not collide goes into the file of the project, and what collides lies beside it with a number', (t) => {
  const { target, run } = upgrade(t, {
    edits: {
      'CLAUDE.md': FILLED.replace('One.', 'One, as we do it.'),
      'research/process.md': FILLED.replace('Two.', 'Two, never.'),
    },
  });
  const report = run();
  assert.equal(statusOf(report, 'CLAUDE.md'), 'joined');
  assert.match(read(target, 'CLAUDE.md'), /One, as we do it\.[^]*Four, and tests\./);
  assert.equal(statusOf(report, 'research/process.md'), 'beside');
  assert.match(read(target, 'research/process.md'), /Two, never\./, 'a collision changes nothing of the project');
  assert.match(read(target, 'research/process.md.kickoff-new'), /Two, but later\./);
  assert.equal(statusOf(report, 'research/tool.mjs'), 'updated');
  assert.deepEqual(report.previous, { version: '1.0.0', told: 4 });
  const said = formatReport(report);
  assert.match(said, /Both changed, and nothing collides:\n {2}CLAUDE\.md/);
  assert.match(said, /research\/process\.md\.kickoff-new {2}\(1 place where both changed the same lines\)/);
});

test('a line that both sides had added in two places is named, because nothing collides there', (t) => {
  const line = 'Every slice has a report, also a small one.';
  const { target, run } = upgrade(t, {
    now: { ...NOW, 'base/CLAUDE.md.tmpl': lines(...RULES).replace('Four.', `Four.\n\n${line}`) },
    edits: { 'CLAUDE.md': FILLED.replace('One.', `One.\n\n${line}`) },
  });
  const report = run();
  assert.equal(statusOf(report, 'CLAUDE.md'), 'joined');
  assert.equal(read(target, 'CLAUDE.md').split(line).length, 3);
  assert.deepEqual(report.files.find(({ path: file }) => file === 'CLAUDE.md').twice, [line]);
  assert.match(formatReport(report), new RegExp(`it stands there twice now\\. Take one of them away:\\n {2}CLAUDE\\.md: ${line}`));
});

test('without the older version nothing is joined, and the run says how to get more out of it', (t) => {
  const { target, run } = upgrade(t, { edits: { 'CLAUDE.md': FILLED.replace('One.', 'One, as we do it.') } });
  const report = run({ previous: undefined });
  assert.equal(statusOf(report, 'CLAUDE.md'), 'beside');
  assert.doesNotMatch(read(target, 'CLAUDE.md'), /tests/);
  assert.match(report.warnings[0], /set up with 1\.0\.0 of this skill, this is 1\.1\.0: follow .*upgrading\.md\. With --previous/);
});

test('--diff shows what the skill changed in one file and where that collides, and writes nothing', (t) => {
  const { target, run } = upgrade(t, { edits: { 'research/process.md': FILLED.replace('Two.', 'Two, never.') } });
  const { change } = run({ diff: 'research/process.md', dryRun: true });
  assert.match(change.change, /^-Two\.$\n^\+Two, but later\.$/m);
  assert.equal(change.collisions.length, 1);
  const said = formatChange(change);
  assert.match(said, /What the skill changed from 1\.0\.0 to 1\.1\.0:/);
  assert.match(said, /<<<<<<< yours\nTwo, never\.\n\|{7} 1\.0\.0\nTwo\.\n=======\nTwo, but later\.\n>>>>>>> 1\.1\.0/);
  assert.equal(read(target, 'research/tool.mjs'), 'export const a = [1, 2];\n');
  assert.match(formatChange(run({ diff: 'docs/old.md', dryRun: true }).change), /The skill changed nothing in it/);
  assert.match(refusal(() => run({ diff: 'docs/new.md', dryRun: true })), /1\.0\.0 did not offer it/);
  assert.match(refusal(() => run({ diff: 'a.md', dryRun: true })), /no file that the skill brings/);
  assert.match(refusal(() => run({ diff: 'docs/old.md', dryRun: true, previous: undefined })), /--diff needs --previous/);
});

test('a file that only the project formatter touched is nobody\'s edit', (t) => {
  const { target, run } = upgrade(t, { edits: { 'research/tool.mjs': 'export const a = [\n  1,\n  2,\n]\n' } });
  // The hash without the layout stands in the record, so this works without the older version too.
  const report = run({ previous: undefined });
  assert.equal(statusOf(report, 'research/tool.mjs'), 'updated');
  assert.equal(read(target, 'research/tool.mjs'), NOW['base/research/tool.mjs']);
  assert.match(formatReport(report), /Your formatter had laid out 1 file of those updated or joined: run it over them again/);
});

/** One piece of code for each name, laid out in one of two ways. */
const codeOf = (names, isWide) =>
  lines(...names.map((name) => (isWide ? `export const ${name} = ["${name}", 1];\n` : `export const ${name} = [\n  '${name}',\n  1,\n]\n`)));

test("a file that is word for word the one of the older version is nobody's edit, whatever the record holds", (t) => {
  const { target, run } = upgrade(t);
  // Somebody took this file over by hand, for a repair that came before its version did.
  const record = JSON.parse(read(target, 'research/.kickoff-files.json'));
  for (const file of ['research/tool.mjs', 'research/process.md']) record.files[file] = '0123456789abcdef';
  writeFiles(target, {
    'research/.kickoff-files.json': record,
    'research/process.md': FILLED.replace('Three.', 'Three, as we do it.'),
  });
  const report = run();
  assert.equal(statusOf(report, 'research/tool.mjs'), 'updated');
  assert.ok(!report.files.find(({ path: file }) => file === 'research/tool.mjs').isFormatted);
  assert.equal(statusOf(report, 'research/process.md'), 'beside', 'with edits nobody knows what they were made on');
});

test('an edit beside lines that only a formatter touched does not collide, whichever side ran it', (t) => {
  const names = ['a', 'b', 'c', 'd'];
  const then = { ...THEN, 'base/research/tool.mjs': codeOf(names, true) };
  const changed = (text, name) => text.replace(new RegExp(`(["'])${name}\\1`), `$1${name}, and more$1`);
  for (const [who, mine, now] of [
    ['the project', codeOf(names, false), codeOf(names, true)],
    ['the skill', codeOf(names, true), codeOf(names, false)],
  ]) {
    const { target, run } = upgrade(t, {
      then,
      now: { ...NOW, 'base/research/tool.mjs': changed(now, 'c') },
      edits: { 'research/tool.mjs': changed(mine, 'b') },
    });
    const report = run();
    assert.equal(statusOf(report, 'research/tool.mjs'), 'joined', `${who} ran a formatter`);
    assert.match(read(target, 'research/tool.mjs'), /"?'?b, and more[^]*c, and more/);
    assert.match(formatReport(report), /Your formatter had laid out 1 file of those updated or joined/);
  }
});

test('a place that the project filled in does not collide when only the hint in the form is another one', (t) => {
  const form = (hint, ...more) => lines('# Rules', '', 'Start:', hint, ...more, '', 'End.');
  const { target, run } = upgrade(t, {
    then: { ...THEN, 'base/docs/a.md': form('[[FILL: when]]'), 'base/docs/b.md': form('[[FILL: when]]') },
    now: { ...NOW, 'base/docs/a.md': form('[[FILL: when, and who]]'), 'base/docs/b.md': form('[[FILL: when]]', 'And a rule.') },
    edits: { 'docs/a.md': form('On Mondays.'), 'docs/b.md': form('On Mondays.') },
  });
  const report = run();
  assert.equal(statusOf(report, 'docs/a.md'), 'kept');
  assert.equal(read(target, 'docs/a.md'), form('On Mondays.'));
  assert.equal(statusOf(report, 'docs/b.md'), 'beside', 'a new line beside it is news');
});

test('what the project filled in stays as it is, and the run says that its form has news', (t) => {
  const file = 'research/plan/areas.json';
  const then = { ...THEN, [`base/${file}`]: { areas: [] } };
  const now = { ...NOW, [`base/${file}`]: { areas: [], system: [] } };
  const { target, run } = upgrade(t, { then, now, edits: { [file]: { areas: [{ id: 'AAA' }] } } });
  for (const report of [run({ dryRun: true, previous: undefined }), run()]) {
    assert.equal(statusOf(report, file), 'kept');
    assert.match(formatReport(report), /their form has news \(upgrading\.md says which\): research\/plan\/areas\.json\./);
  }
  assert.deepEqual(JSON.parse(read(target, file)), { areas: [{ id: 'AAA' }] });
  assert.doesNotMatch(formatReport(run({ previous: undefined })), /has news/, 'said once');
  const untouched = upgrade(t, { then, now });
  assert.equal(statusOf(untouched.run(), file), 'updated', 'nobody has filled it in yet');
});

test('the files that belong to the project once they are filled in are there', () => {
  const seeds = listStage(FULL, listModules(ASSETS_DIR), ASSETS_DIR).map(({ to }) => to).filter(isSeed);
  for (const name of ['CHANGELOG.md', 'docs/data-map.md', 'docs/whats-new.md', 'docs/design/site-copy.md', 'research/00-vision-brief.md',
    'research/PROGRESS.md', 'research/delivery/followups.md', 'research/plan/slices.json'])
    assert.ok(seeds.includes(name), name);
  assert.ok(!seeds.some((file) => /CLAUDE|delivery-process|config|tools/.test(file)), 'rules, tools and settings are merged');
});

test('the project is asked about once, however many files there are, and a run says first what it compares', (t) => {
  const { root, target } = upgrade(t);
  let asked = 0;
  const { texts } = earlierTexts({
    target,
    previous: path.join(root, 'then'),
    record: { skillVersion: null, stage: FULL, form: 'whole', answers: {}, files: { 'docs/old.md': '', 'research/tool.mjs': '' } },
    answers: { ...FIRST_ANSWERS, modules: [] },
    current: '1.1.0',
    fit: (items) => ((asked += 1), items),
  });
  assert.equal(asked, 1);
  assert.equal(texts.size, 0, 'a text counts only with the hash of the record');
  const args = ['--target', target, '--assets', path.join(root, 'now/assets'), '--previous', path.join(root, 'then'), '--dry-run', '--json'];
  const { out, err } = runScript(SCRIPT, args);
  assert.equal(err.trim(), 'Comparing every file in three versions: 1.0.0, 1.1.0 and yours ...');
  assert.equal(JSON.parse(out).previous.version, '1.0.0');
});

test('a new layout of the skill alone is no version to merge', (t) => {
  const now = { ...NOW, 'base/research/tool.mjs': 'export const a = [\n  1,\n  2,\n]\n' };
  const { target, run } = upgrade(t, { now, edits: { 'research/tool.mjs': 'export const a = [1, 2, 9];\n' } });
  assert.equal(statusOf(run(), 'research/tool.mjs'), 'kept');
  const untouched = upgrade(t, { now });
  assert.equal(statusOf(untouched.run(), 'research/tool.mjs'), 'unchanged');
  assert.match(read(target, 'research/tool.mjs'), /9/);
});

test('an older version that is not the one of the project is refused, and so is a second comparison', (t) => {
  const { root, run } = upgrade(t);
  writeFiles(path.join(root, 'then'), { 'SKILL.md': skillAt('0.9.0') });
  assert.match(refusal(() => run()), /the project was set up with 1\.0\.0, and .* holds 0\.9\.0/);
  assert.match(refusal(() => run({ previous: path.join(root, 'project') })), /is no copy of this skill/);
  writeFiles(path.join(root, 'then'), { 'SKILL.md': skillAt('1.0.0') });
  run();
  assert.match(refusal(() => run()), /the project has taken over 1\.1\.0 already/);
});

test('a dry run groups what is new, and proposes to leave out the rest of what the project does without', (t) => {
  const { target, run } = upgrade(t, { answers: { leftOut: ['infra/a.yml'], modules: ['docker'] } });
  const { groups } = run({ dryRun: true });
  assert.deepEqual(
    groups.map(({ name, files, isUnwanted }) => [name, files, isUnwanted]),
    [
      ['base: docs/', ['docs/new.md'], false],
      ['docker: infra/', ['infra/b.yml'], true],
    ],
  );
  const said = runScript(SCRIPT, ['--target', target, '--assets', path.join(target, '../now/assets'), '--dry-run']).out;
  assert.match(said, /New, by what it is for:\n[^]*\n {2}docker: infra\/ {2}1 file: infra\/b\.yml\n/);
  assert.match(said, /it hardly wants these[^]*\{ "path": "infra\/b\.yml", "why": "…" \}/);
});

test('--leave-out writes the reason or the slice, and the scaffold keeps quiet about the file until then', (t) => {
  const { target, run } = upgrade(t);
  const assets = path.join(target, '../now/assets');
  const leave = (...args) => runScript(SCRIPT, ['--target', target, '--assets', assets, '--leave-out', ...args]);
  const answers = () => JSON.parse(read(target, 'research/kickoff.json'));
  assert.equal(leave('docs/new.md').code, 2, 'neither a reason nor a time');
  assert.equal(leave('docs/none.md', '--why', 'x').code, 2);
  assert.match(leave('docs/new.md', '--until', 'S-004').out, /docs\/new\.md comes with S-004/);
  assert.deepEqual(answers().later, { 'docs/new.md': 'S-004' });
  const report = run();
  assert.equal(statusOf(report, 'docs/new.md'), 'left out');
  assert.match(formatReport(report), /Left out by your answers:\n {2}docs\/new\.md: waits for S-004/);
  const said = leave('docs/old.md', '--why', 'the guide is on the site').out;
  assert.match(said, /does without docs\/old\.md\. It is still there: this script deletes nothing/);
  assert.match(leave('docs/new.md', '--why', 'nobody reads it').out, /does without docs\/new\.md\./);
  assert.deepEqual(answers().leftOut, [
    { path: 'docs/new.md', why: 'nobody reads it' },
    { path: 'docs/old.md', why: 'the guide is on the site' },
  ]);
  assert.equal(answers().later, undefined);
  rmSync(path.join(target, 'docs/old.md'));
  const after = run({ previous: undefined });
  assert.equal(after.files.find(({ path: file }) => file === 'docs/old.md').why, 'the guide is on the site');
  assert.equal(readFileSync(path.join(target, 'research/kickoff.json'), 'utf8').includes('"why"'), true);
});

test('files of a newer version that came in by hand are named, with the versions that never came', (t) => {
  const { root, target, run } = upgrade(t, {
    edits: { 'research/tool.mjs': NOW['base/research/tool.mjs'], 'docs/new.md': NOW['base/docs/new.md'] },
  });
  const changelog = '# Changelog\n\n## Unreleased\n\n## 1.1.0\n\nx\n\n## 1.0.10\n\nx\n\n## 1.0.2\n\nx\n\n## 1.0.0\n\nx\n';
  writeFiles(path.join(root, 'now'), { 'CHANGELOG.md': changelog });
  const before = read(target, 'research/.kickoff-files.json');
  const report = run({ previous: undefined, dryRun: true });
  assert.deepEqual(report.takenByHand, {
    from: '1.0.0',
    files: ['docs/new.md', 'research/tool.mjs'],
    versions: ['1.0.2', '1.0.10', '1.1.0'],
  });
  const said = formatReport(report);
  assert.match(said, /2 files are here as 1\.1\.0 has them[^]*skillVersion[^]*1\.0\.0[^]*docs\/new\.md, research\/tool\.mjs/);
  assert.match(said, /1\.0\.2, 1\.0\.10 and 1\.1\.0 did not come through the scaffold/);
  assert.equal(read(target, 'research/.kickoff-files.json'), before, 'it only tells');
  run();
  assert.equal(run({ previous: undefined, dryRun: true }).takenByHand, undefined, 'the scaffold has brought them all');
});

test('what the skill never changed, and what an answer changed, came by nobody\'s hand', (t) => {
  const { target, run } = upgrade(t, { edits: { 'docs/old.md': '# Old\n' } });
  assert.equal(run({ dryRun: true }).takenByHand, undefined);
  // A new part of the product is no newer version: its files were never offered, and somebody had one already.
  writeFiles(target, { 'infra/b.yml': NOW['modules/docker/infra/b.yml'] });
  assert.equal(run({ dryRun: true, modules: ['docker'] }).takenByHand, undefined);
});
