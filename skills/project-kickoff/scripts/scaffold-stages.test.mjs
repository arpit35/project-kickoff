import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { listTree } from './lib/files.mjs';
import { RESEARCH_FILES } from './lib/stages.mjs';
import { newProject, read, refusal, runScript, statusOf, writeFiles } from './lib/testing.mjs';
import { ANSWERS_FILE, RECORD_FILE, formatReport } from './scaffold.mjs';

const SCRIPT = fileURLToPath(new URL('./scaffold.mjs', import.meta.url));
const LATER = { nodeVersion: '24', parts: [], date: '2030-01-02' };

const contents = (target) =>
  Object.fromEntries(
    listTree(target)
      .files.filter((file) => file !== RECORD_FILE)
      .map((file) => [file, read(target, file)]),
  );
const recordOf = (target) => JSON.parse(read(target, RECORD_FILE));

test('the research stage needs three answers and places the small set, nothing else', (t) => {
  const { target, run } = newProject(t);
  const report = run({ stage: 'research' });
  assert.deepEqual(listTree(target).files.sort(), [...RESEARCH_FILES, ANSWERS_FILE, RECORD_FILE].sort());
  assert.equal(recordOf(target).stage, 'research');
  assert.deepEqual(report.warnings, []);
  for (const [file, text] of Object.entries(contents(target)))
    assert.doesNotMatch(text, /\{\{[A-Z_]+\}\}/, `${file} has a placeholder left`);
  assert.match(formatReport(report), /When the owner has chosen to go on, run it again without --stage/);
});

test('the research stage can run again and changes nothing', (t) => {
  const { target, run } = newProject(t);
  run({ stage: 'research' });
  const before = contents(target);
  const again = run({ stage: 'research' });
  assert.equal(again.counts.unchanged, RESEARCH_FILES.length);
  assert.deepEqual(contents(target), before);
});

test('two stages lead to the same files as one run', (t) => {
  const answers = { ...LATER, modules: ['frontend-react', 'github'], githubOwner: 'tidepool-app' };
  const inOne = newProject(t, { answers });
  inOne.run();
  const inTwo = newProject(t, { answers: { date: LATER.date } });
  inTwo.run({ stage: 'research' });
  inTwo.answer(answers);
  inTwo.run();
  assert.deepEqual(contents(inTwo.target), contents(inOne.target));
  assert.deepEqual(recordOf(inTwo.target), recordOf(inOne.target));
});

test('the full run keeps what the research filled in, and adds the rest of the ledger to it', (t) => {
  const { target, answer, run } = newProject(t);
  run({ stage: 'research' });
  // The ledger as an editor on Windows leaves it.
  const ledger = read(target, 'research/PROGRESS.md').replace('| pending |', '| done |').replaceAll('\n', '\r\n');
  writeFiles(target, {
    'research/PROGRESS.md': ledger,
    'research/00-vision-brief.md': '# Vision\n\n1. Calm.\n',
    'research/plan/gaps.json': [{ id: 'GAP-001' }],
    'research/research_notes/market.md': 'Status: complete\n',
  });
  answer(LATER);
  const report = run();
  assert.equal(read(target, 'research/00-vision-brief.md'), '# Vision\n\n1. Calm.\n');
  assert.deepEqual(JSON.parse(read(target, 'research/plan/gaps.json')), [{ id: 'GAP-001' }]);
  assert.equal(read(target, 'research/research_notes/market.md'), 'Status: complete\n');
  assert.equal(statusOf(report, 'research/PROGRESS.md'), 'grown');
  const grown = read(target, 'research/PROGRESS.md');
  assert.ok(grown.startsWith(ledger), 'every byte of the ledger is still there');
  assert.match(grown, /\r\n\r\n## After the gate\r\n[^]*\| K8 \|/);
  assert.doesNotMatch(grown, /[^\r]\n/, 'one kind of line end');
  assert.equal(statusOf(report, 'README.md'), 'updated');
  assert.equal(statusOf(report, '.gitignore'), 'updated');
  assert.match(read(target, '.gitignore'), /^\.claude\/worktrees\/$/m);
  assert.deepEqual(
    listTree(target).files.filter((file) => file.endsWith('.kickoff-new')),
    [],
  );
  assert.equal(recordOf(target).stage, 'full');
  assert.equal(statusOf(run(), 'research/PROGRESS.md'), 'kept', 'it grows once');
  const shorter = grown.slice(0, grown.indexOf('## After the gate'));
  writeFiles(target, { 'research/PROGRESS.md': shorter });
  assert.equal(statusOf(run(), 'research/PROGRESS.md'), 'kept', 'a part the project took out stays out');
});

test('a sharper tagline after the research does not offer the empty pages again', (t) => {
  const { target, answer, run } = newProject(t, { answers: { date: '2030-01-01' } });
  run({ stage: 'research' });
  writeFiles(target, { 'research/00-vision-brief.md': '# Vision\n\n1. Calm.\n' });
  // The answers are written anew, and the date of the first run is not among them.
  answer({ nodeVersion: '24', parts: [], tagline: 'Habits that stay' });
  const report = run();
  assert.equal(statusOf(report, 'research/00-vision-brief.md'), 'kept');
  assert.match(report.warnings.join('\n'), /still hold the old ones: research\/00-vision-brief\.md$/);
  assert.equal(JSON.parse(read(target, ANSWERS_FILE)).date, '2030-01-01');
  assert.match(read(target, 'README.md'), /Habits that stay/, 'a page nobody has touched is brought up to date');
  assert.equal(run().counts.beside, 0);
});

test('CLAUDE.md sends a new session to the ledger, until the full one takes its place', (t) => {
  const { target, answer, run } = newProject(t);
  run({ stage: 'research' });
  const small = read(target, 'CLAUDE.md');
  assert.match(small, /\(research\/PROGRESS\.md\)/);
  assert.match(small, /`Ended:`/);
  assert.match(small, /`maxAgents` in\s+`research\/kickoff\.json`/);
  assert.ok(small.split('\n').length <= 40, 'every agent reads it');
  answer(LATER);
  const report = run();
  assert.equal(statusOf(report, 'CLAUDE.md'), 'updated');
  assert.match(read(target, 'CLAUDE.md'), /^## Delivery: slices and milestones$/m);
  assert.equal(existsSync(path.join(target, 'CLAUDE.md.kickoff-new')), false);
});

test('a CLAUDE.md the owner has written into stays, and the full one is offered beside it', (t) => {
  const { target, answer, run } = newProject(t);
  run({ stage: 'research' });
  const written = `${read(target, 'CLAUDE.md')}\nWrite to me in Danish.\n`;
  writeFiles(target, { 'CLAUDE.md': written });
  assert.equal(statusOf(run({ stage: 'research' }), 'CLAUDE.md'), 'kept');
  answer(LATER);
  assert.equal(statusOf(run(), 'CLAUDE.md'), 'beside');
  assert.equal(read(target, 'CLAUDE.md'), written);
  assert.match(read(target, 'CLAUDE.md.kickoff-new'), /^## Delivery: slices and milestones$/m);
});

test('a README with the result in it stays, and the one of the product is offered beside it', (t) => {
  const { target, answer, run } = newProject(t);
  run({ stage: 'research' });
  const filled = read(target, 'README.md').replace('none yet', 'build it, for small teams');
  writeFiles(target, { 'README.md': filled });
  answer(LATER);
  assert.equal(statusOf(run(), 'README.md'), 'beside');
  assert.equal(read(target, 'README.md'), filled);
  assert.match(read(target, 'README.md.kickoff-new'), /^# Tidepool/);
});

test('modules named before the gate are saved, and their files come after it', (t) => {
  const { target, answer, run } = newProject(t, { answers: { modules: ['github'] } });
  const first = run({ stage: 'research' });
  assert.match(first.warnings.join('\n'), /the modules are saved \(github\); their files come with the run without/);
  assert.equal(first.warnings.length, 1, 'the account is no question yet');
  assert.equal(existsSync(path.join(target, '.github')), false);
  const saved = JSON.parse(read(target, ANSWERS_FILE));
  assert.equal(saved.githubOwner, undefined, 'a stand-in is not saved as an answer');
  answer({ ...saved, ...LATER });
  const second = run();
  assert.ok(existsSync(path.join(target, '.github')));
  assert.match(second.warnings.join('\n'), /"githubOwner".*leave the module out for now and add it later/);
  answer({ ...saved, ...LATER, githubOwner: 'tidepool-app' });
  assert.doesNotMatch(run().warnings.join('\n'), /githubOwner/);
});

test('a dry run of the full set names the files that this product may not need, a real one does not', (t) => {
  const { answer, run } = newProject(t, { answers: LATER });
  assert.deepEqual(run({ stage: 'research', dryRun: true }).warnings, []);
  const [hint] = run({ dryRun: true }).warnings;
  assert.match(hint, /"leftOut": \["docs\/design\/","docs\/runbooks\/","docs\/security\/","\.env\.example"\]/);
  answer({ ...LATER, leftOut: JSON.parse(hint.slice(hint.indexOf('['))) });
  const report = run({ dryRun: true });
  assert.deepEqual(report.warnings, []);
  assert.equal(statusOf(report, 'docs/runbooks/README.md'), 'left out');
  answer({ ...LATER, modules: ['frontend-react'] });
  assert.doesNotMatch(run({ dryRun: true }).warnings.join('\n'), /docs\/design|\.env\.example/);
  assert.deepEqual(run().warnings, []);
});

test('refuses a stage it does not know, the small set after the full one, and a run without answers', (t) => {
  const { target, run } = newProject(t, { answers: LATER });
  assert.match(
    refusal(() => run({ stage: 'plan' })),
    /--stage takes research, not "plan"/,
  );
  run();
  assert.match(
    refusal(() => run({ stage: 'research' })),
    /has the full set already: leave --stage out/,
  );
  // A record from before there were stages is one of the full set.
  const { stage: _, ...old } = recordOf(target);
  writeFiles(target, { [RECORD_FILE]: old });
  assert.match(
    refusal(() => run({ stage: 'research' })),
    /has the full set already/,
  );
});

test('the command takes the stage, and its help shows both runs first', (t) => {
  const { target } = newProject(t);
  const help = runScript(SCRIPT, ['--help']).out.split('\n').slice(0, 8).join('\n');
  assert.match(help, /--stage research.*\n.*--target <dir> \[--modules/);
  assert.match(help, /<dir>\/research\/kickoff\.json/);
  const result = runScript(SCRIPT, ['--target', target, '--stage', 'research']);
  assert.equal(result.code, 0, result.err);
  assert.match(result.out, new RegExp(`created\\s+${RESEARCH_FILES.length}`));
  const full = runScript(SCRIPT, ['--target', target]);
  assert.equal(full.code, 2);
  assert.match(full.err, /"nodeVersion" is missing: the Node that runs the project's own scripts, here and in CI/);
});
