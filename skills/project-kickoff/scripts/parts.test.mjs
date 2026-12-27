// The parts of a product: how the marks in the templates are resolved, what the scaffold makes of the answer, and
// that the texts of the process read whole in every kind of project.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { shapeProblems } from './lib/markdown.mjs';
import { CASES, asksForParts, caseName, onlyFor, partsOf, resolveMarks } from './lib/parts.mjs';
import { ASSETS_DIR } from './lib/templates.mjs';
import { git, newProject, read, refusal, runScript, statusOf, writeFiles } from './lib/testing.mjs';

const lines = (...all) => all.join('\n');

test('text between marks stays with its part and goes without it, and the marks always go', () => {
  const text = lines(
    'a',
    '<!-- only: screens -->',
    'b',
    '<!-- /only -->',
    '<!-- only: screens|server -->',
    'c',
    '<!-- /only -->',
    'd',
  );
  assert.equal(onlyFor(text, [], 'x'), 'a\nd');
  assert.equal(onlyFor(text, ['screens'], 'x'), 'a\nb\nc\nd');
  assert.equal(onlyFor(text, ['server'], 'x'), 'a\nc\nd');
  assert.equal(onlyFor('no mark, <!-- a comment -->', [], 'x'), 'no mark, <!-- a comment -->');
  assert.equal(onlyFor(text.replaceAll('\n', '\r\n'), ['server'], 'x'), 'a\r\nc\r\nd');
});

test('a mark can name a form of the set-up, and such a mark asks for no part', () => {
  const text = lines(
    'a',
    '<!-- only: whole -->',
    'page',
    '<!-- /only -->',
    '<!-- only: lean -->',
    'chat',
    '<!-- /only -->',
  );
  assert.equal(onlyFor(text, ['server', 'whole'], 'x'), 'a\npage');
  assert.equal(onlyFor(text, ['lean'], 'x'), 'a\nchat');
  assert.deepEqual([asksForParts(text), asksForParts('<!-- only: lean|remote -->')], [false, true]);
});

test('rows of a table, items of a list and of the frontmatter join as if there had been no marks', () => {
  const marked = (mark, inner) => [`${mark}<!-- only: server -->`, inner, `${mark}<!-- /only -->`];
  const table = lines('| a |', '| - |', ...marked('', '| s |'), '| b |');
  assert.equal(onlyFor(table, [], 'x'), lines('| a |', '| - |', '| b |'));
  assert.equal(onlyFor(table, ['server'], 'x'), lines('| a |', '| - |', '| s |', '| b |'));
  const list = lines('- a', '  - b', ...marked('  ', '  - s'), '- c');
  assert.equal(onlyFor(list, [], 'x'), lines('- a', '  - b', '- c'));
  assert.equal(onlyFor(list, ['server'], 'x'), lines('- a', '  - b', '  - s', '- c'));
});

test('marks that are nested, open, unknown or not alone are refused, all of them with their lines', () => {
  const problems = (...text) => resolveMarks(lines(...text), []).problems.map(({ line, what }) => `${line} ${what}`);
  const [start, end] = ['<!-- only: screens -->', '<!-- /only -->'];
  assert.match(
    problems(start, '<!-- only: server -->', 'a', end, end).join('\n'),
    /^2 stands inside the mark of line 1/,
  );
  assert.deepEqual(problems('a', start, 'b'), ['2 has no "<!-- /only -->"']);
  assert.deepEqual(problems('a', end), ['2 ends a mark that nothing began']);
  assert.match(
    problems('<!-- only: screen -->', end).join(),
    /^1 "screen" is no part and no form: there are screens, server, remote, whole, lean, the modules and assets\/pieces\.json$/,
  );
  for (const wrong of [
    `text ${start}`,
    '<!-- only screens -->',
    '<!--only: screens-->',
    '<!-- Only: screens -->',
    `| a | ${end}`,
  ])
    assert.match(problems(wrong).join(), /^1 is not a mark: /, wrong);
  assert.equal(
    refusal(() => onlyFor(lines(end, start), [], 'a.md.tmpl')),
    'a.md.tmpl:1  ends a mark that nothing began\na.md.tmpl:2  has no "<!-- /only -->"',
  );
});

test('modules say which parts they bring, and only silence is a question', () => {
  assert.deepEqual(partsOf([undefined, undefined], ['frontend-react']), ['screens']);
  assert.deepEqual(partsOf([['server'], undefined], ['site']), ['screens', 'server']);
  assert.deepEqual(partsOf([[], undefined], []), []);
  assert.equal(partsOf([undefined, undefined], ['docker']), undefined);
});

test('the module github brings the remote, which says nothing about screens and servers', (t) => {
  assert.deepEqual(partsOf([[], undefined], ['github']), ['remote']);
  assert.deepEqual(partsOf([undefined, undefined], ['github', 'site']), ['screens', 'remote']);
  assert.equal(partsOf([undefined, undefined], ['github']), undefined, 'what the product is, nobody has said yet');
  assert.equal(caseName(['remote']), 'neither screens nor a server, with a remote');
  const { target, run } = newProject(t, { answers: { ...LATER, modules: ['github', 'frontend-react'] } });
  assert.match(run().warnings.join('\n'), /the modules bring screens, .*"parts": \["screens", "server"\]/);
  assert.deepEqual(JSON.parse(read(target, 'research/kickoff.json')).parts, ['screens', 'remote']);
});

test('a cut that breaks the page around it is found', () => {
  const found = (...text) => shapeProblems(lines(...text)).map(({ line, what }) => `${line} ${what}`);
  assert.deepEqual(found('a', '', '', 'b'), ['3 a second blank line']);
  assert.deepEqual(found('# A', '', 'a', '', '## B', '', '## C', '', 'c'), ['5 nothing stands under "## B"']);
  assert.deepEqual(found('# A', '', '## B', '', '```js', 'x', '```'), [], 'code is something');
  assert.deepEqual(found('1. a', '3. c'), ['2 the item 3 should be number 2']);
  assert.deepEqual(found('2. b'), ['1 the item 2 should be number 1']);
  assert.deepEqual(found('1. a', '   1. x', '   2. y', '2. b', '   1. x', '', 'Text.', '', '1. a'), []);
  assert.deepEqual(found('| a |', '| b |'), ['1 a table without the rule under its first row']);
  assert.deepEqual(found('| a |', '| --- |', '', 'b'), ['1 a table without rows']);
  assert.deepEqual(found('| a |', '| --- |', '| b | c |'), ['3 a row with another number of cells than its table']);
  assert.deepEqual(found('| a |', '| --- |', '| b \\| c `|` |'), []);
});

// ------------------------------------------------------------------ the scaffold

const LATER = { nodeVersion: '24', date: '2030-01-02' };
const PROCESS_FILE = 'research/plan/delivery-process.md';

test('the full stage asks what the product consists of, the research stage does not', (t) => {
  const { target, answer, run } = newProject(t, { answers: LATER });
  run({ stage: 'research' });
  assert.match(
    refusal(() => run()),
    /answer "parts" is missing: what the product consists of: "screens".*\[\] for a command line tool.*needed by/,
  );
  answer({ ...LATER, parts: ['screen'] });
  assert.match(
    refusal(() => run()),
    /answer "parts" must be a list with any of "screens", "server", "remote", or \[\]/,
  );
  answer({ ...LATER, parts: [] });
  const report = run();
  assert.deepEqual([report.parts, JSON.parse(read(target, 'research/kickoff.json')).parts], [[], []]);
  assert.doesNotMatch(read(target, PROCESS_FILE), /<!-- \/?only|\bbrowser/i);
  assert.deepEqual(run().counts.unchanged, report.files.length);
});

test('a module answers for what it brings, and the other part is only a remark', (t) => {
  const { target, answer, run } = newProject(t, { answers: { ...LATER, modules: ['frontend-react'] } });
  const report = run();
  assert.deepEqual(JSON.parse(read(target, 'research/kickoff.json')).parts, ['screens']);
  assert.match(report.warnings.join('\n'), /the modules bring screens, .*"parts": \["screens", "server"\]/);
  answer({ ...LATER, modules: ['frontend-react'], parts: ['screens'] });
  assert.deepEqual(run().warnings, [], 'an answer is no question any more');
});

test('a repository with a remote that the answers do not name is a remark, until the set-up is there', (t) => {
  const answers = { ...LATER, parts: ['server'] };
  const { target, answer, run } = newProject(t, { answers, files: { 'a.txt': 'a\n' }, isRepository: true });
  const remarks = (options) => run(options).warnings.filter((text) => text.includes('has a remote'));
  assert.deepEqual(remarks({ dryRun: true }), []);
  git(target, 'remote', 'add', 'origin', 'https://somebody:secret@example.com/a.git');
  assert.deepEqual(remarks({ stage: 'research', dryRun: true }), [], 'nothing of it is written yet');
  const [remark] = remarks({ dryRun: true });
  assert.match(remark, /add "remote" to "parts"/);
  assert.doesNotMatch(remark, /secret|example\.com/);
  answer({ ...answers, parts: ['server', 'remote'] });
  assert.deepEqual(remarks({ dryRun: true }), []);
  answer(answers);
  assert.equal(remarks().length, 1);
  assert.deepEqual(remarks(), [], 'the owner has read it');
});

test('a part that comes later brings its texts: into files nobody changed, and beside the others', (t) => {
  const { target, answer, run } = newProject(t, { answers: { ...LATER, parts: ['server'] } });
  run();
  const agent = '.claude/agents/slice-implementer.md';
  writeFiles(target, { [agent]: `${read(target, agent)}\nOurs.\n` });
  answer({ ...LATER, parts: ['screens', 'server'] });
  const report = run();
  assert.equal(statusOf(report, PROCESS_FILE), 'updated');
  assert.match(read(target, PROCESS_FILE), /\bbrowsers?\b/i);
  assert.equal(statusOf(report, agent), 'beside');
  assert.match(read(target, `${agent}.kickoff-new`), /mcp__21st__/);
  assert.match(read(target, agent), /Ours\.\n$/);
});

test('the help and the summary speak of the parts', (t) => {
  const script = path.join(import.meta.dirname, 'scaffold.mjs');
  assert.match(runScript(script, ['--help']).out, /parts {12}what the product consists of[^]*"remote"/);
  const { target } = newProject(t, { answers: { ...LATER, parts: ['server'] } });
  assert.match(
    runScript(script, ['--target', target, '--dry-run']).out,
    /Templates: base; for a product with a server/,
  );
});

// ------------------------------------------------------------------ the texts of the process

const PROCESS = `${PROCESS_FILE}.tmpl`;
const FOLDER = 'research/delivery/templates';
const FILES = [
  PROCESS,
  'CLAUDE.md.tmpl',
  'research/delivery/running-slices.md.tmpl',
  'dot-claude/agents/slice-implementer.md.tmpl',
  'dot-claude/agents/slice-validator.md.tmpl',
  'dot-claude/agents/milestone-tester.md.tmpl',
  `${FOLDER}/validator-checklist.md.tmpl`,
  `${FOLDER}/implementation-report.md.tmpl`,
  `${FOLDER}/validation-report.md`,
  `${FOLDER}/milestone-report.md`,
  `${FOLDER}/evidence-index.md`,
  `${FOLDER}/standing-rules-digest.md`,
];
/** Words that only make sense with a part. A [[FILL: …]] marker is a choice for the agent, so it does not count. */
const NEEDS = {
  screens: /\b(browsers?|screens?|screenshots?|mouse|keyboard|pictures?|design tokens|mcp__21st__\w+)\b/i,
  server:
    /\b(servers?|endpoints?|routes?|containers?|dashboards?|runbooks?|telemetry|OpenTelemetry|deployment|any cloud|API documents)\b/i,
  remote: /\b(CI|[Pp]ull requests?|push(es|ed)|(rejected|next|force a) push|remote branch)\b/,
};
const textsFor = (parts) =>
  Object.fromEntries(
    FILES.map((file) => [file, onlyFor(readFileSync(path.join(ASSETS_DIR, 'base', file), 'utf8'), parts, file)]),
  );
/** The names of the boxes in the definition of done. */
const boxesOf = (text) =>
  [.../^## 6\. [^]*?(?=^## 7\. )/m.exec(text)[0].matchAll(/^- \*\*([^*\n]+?)\.?\*\*/gm)].map(([, name]) =>
    name.toLowerCase(),
  );

for (const parts of CASES) {
  const name = `a product with ${caseName(parts)}`;
  const texts = textsFor(parts);

  test(`${name}: no hole, no broken list and no broken table is left in the process`, () => {
    for (const [file, text] of Object.entries(texts)) assert.deepEqual([file, shapeProblems(text)], [file, []]);
  });

  test(`${name}: every section and every box that a text names is there`, () => {
    const sections = [...texts[PROCESS].matchAll(/^## (\d+)\. /gm)].map((match) => Number(match[1]));
    assert.deepEqual(
      sections,
      sections.map((_, i) => i + 1),
    );
    const boxes = boxesOf(texts[PROCESS]);
    assert.equal(new Set(boxes).size, boxes.length, 'two boxes with one name');
    const light = /The boxes ([^;]+);/
      .exec(texts[PROCESS])[1]
      .replace(/\s+/g, ' ')
      .split(/, | and /);
    const shared = /may share a row: `([^`]+)`/.exec(texts[`${FOLDER}/validation-report.md`])[1].split(', ');
    for (const box of [...light, ...shared, 'Criteria', 'Docs'])
      assert.ok(boxes.includes(box.toLowerCase()), `no box "${box}"`);
    for (const [, number] of texts[PROCESS].matchAll(/sections? (\d+)/g))
      assert.ok(sections.includes(Number(number)), `section ${number}`);
    for (const [file, text] of Object.entries(texts))
      assert.doesNotMatch(text, /\bbox(?:es)? \d/i, `${file} names a box by its number`);
  });

  test(`${name}: nothing speaks of a part it does not have`, () => {
    for (const [file, text] of Object.entries(texts))
      for (const [part, words] of Object.entries(NEEDS))
        if (!parts.includes(part))
          for (const line of text.replace(/\[\[FILL[^]*?\]\]/g, '').split('\n'))
            assert.doesNotMatch(line, words, `${file}, for ${part}`);
  });
}

test('with a part its rules are there', () => {
  const boxes = (...parts) => boxesOf(textsFor(parts)[PROCESS]);
  assert.ok(boxes('screens').includes('accessibility'));
  assert.ok(boxes('server').includes('access') && boxes('server').includes('telemetry'));
  assert.ok(boxes().length < boxes('screens').length);
  assert.ok(boxes('server').length < boxes('screens', 'server').length);
});
