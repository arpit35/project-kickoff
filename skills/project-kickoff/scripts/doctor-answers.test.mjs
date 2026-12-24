// An answer that changes later: the scaffold brings along what nobody has touched, and the doctor names the rest.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diagnose } from './doctor.mjs';
import { healthy, only } from './lib/testing-doctor.mjs';
import { newProject, read, statusOf, writeFiles } from './lib/testing.mjs';

const RECORD = 'research/.kickoff-files.json';
const BEFORE = 'Habits for small teams';
const AFTER = 'Seven days of one habit, on paper';
const LATER = { nodeVersion: '24', parts: [], modules: [] };

const answersOf = (target) => diagnose(target, ['answers']).checks[0];
const formerly = (target) => JSON.parse(read(target, RECORD)).formerly;

/** A project whose README somebody has filled in, so that no run replaces it, and whose tagline then changes. */
function changed(t, more = {}) {
  const project = newProject(t, { answers: { ...more, tagline: BEFORE } });
  const { target, answer, run } = project;
  const stage = more.nodeVersion ? 'full' : 'research';
  run({ stage });
  writeFiles(target, { 'README.md': `${read(target, 'README.md')}\nOurs.\n` });
  answer({ ...more, tagline: AFTER });
  return { ...project, run: () => run({ stage }) };
}

test('an answer that changed after the last run: the doctor asks for the scaffold first', (t) => {
  const { target, run } = changed(t);
  const { status, items, fix } = answersOf(target);
  assert.equal(status, 'warn');
  assert.deepEqual(items, ['research/kickoff.json has another tagline than at the last run of scaffold.mjs']);
  assert.match(fix, /Run scaffold\.mjs again/);
  run();
  assert.doesNotMatch(answersOf(target).items.join(), /last run/);
});

test('the scaffold updates what nobody touched, and every file with the old words is named until it is right', (t) => {
  const { target, run } = changed(t);
  writeFiles(target, { 'docs/pitch.html': `<p>\n  Habits for\n  small teams</p>\n` });
  const report = run();
  assert.equal(statusOf(report, 'research/00-vision-brief.md'), 'updated');
  assert.equal(statusOf(report, 'README.md'), 'kept');
  assert.deepEqual(formerly(target), { tagline: [BEFORE] });
  const { status, items, fix } = answersOf(target);
  assert.equal(status, 'warn');
  assert.deepEqual(items, ['README.md:3  the old tagline', 'docs/pitch.html:2  the old tagline']);
  assert.match(fix, /formerly/, 'and how a mention that is meant to stay is settled');
  // A later run says the same: nothing was brought in line by running it twice.
  run();
  assert.equal(answersOf(target).items.length, 2);
  writeFiles(target, { 'README.md': read(target, 'README.md').replace(BEFORE, AFTER), 'docs/pitch.html': '<p></p>\n' });
  assert.equal(answersOf(target).status, 'ok');
});

test('what tells of the past keeps the old words', (t) => {
  const { target, run } = changed(t);
  run();
  writeFiles(target, {
    'README.md': 'x\n',
    ...Object.fromEntries(
      [
        'CHANGELOG.md',
        'docs/adr/0001-direction.md',
        'research/research_notes/demand.md',
        'research/reports/landscape.md',
        'research/plan/decisions.json',
        'research/delivery/briefs/S-001.md',
        'research/delivery/decisions-log.md',
      ].map((file) => [file, `It was: ${BEFORE}\n`]),
    ),
  });
  assert.equal(answersOf(target).status, 'ok');
});

test('a new answer that holds the old one is not taken for it, and one that comes back is no longer old', (t) => {
  const { target, answer, run } = newProject(t, { answers: { ...LATER, projectName: 'Tide' } });
  run();
  answer({ ...LATER, projectName: 'Tidepool', tagline: `${BEFORE} and clubs` });
  run();
  writeFiles(target, { 'docs/a.md': `Tidepool, Tides: ${BEFORE} and clubs\n`, 'docs/b.md': 'The Tide app\n' });
  const named = () => answersOf(target).items.filter((item) => item.startsWith('docs/'));
  assert.deepEqual(named(), ['docs/b.md:1  the old projectName']);
  answer({ ...LATER, projectName: 'Tide', tagline: `${BEFORE} and clubs` });
  run();
  assert.deepEqual(formerly(target).projectName, ['Tidepool']);
  assert.deepEqual(named(), ['docs/a.md:1  the old projectName']);
});

test('a short name such as a slug counts only where a template wrote it: elsewhere it may be a word', (t) => {
  const answers = { ...LATER, modules: ['docker'], projectSlug: 'notes' };
  const { target, answer, run } = newProject(t, { answers });
  run();
  writeFiles(target, { 'compose.yaml': `${read(target, 'compose.yaml')}\n# ours\n`, 'docs/a.md': 'Take notes.\n' });
  answer({ ...answers, projectSlug: 'jotter' });
  run();
  assert.match(answersOf(target).items.join('\n'), /^compose\.yaml:\d+ {2}the old projectSlug$/m);
  assert.doesNotMatch(answersOf(target).items.join('\n'), /^docs\//m);
});

test('the tagline of the settings is compared with the answers as the name is', (t) => {
  const answers = { projectName: 'Tidepool', projectSlug: 'tidepool', tagline: 'Something else' };
  const { status, items } = only(healthy(t, { 'research/kickoff.json': answers }), 'config');
  assert.equal(status, 'warn');
  assert.deepEqual(items, [
    'tagline: Something else in research/kickoff.json, Habits in research/delivery/delivery.config.json',
  ]);
});
