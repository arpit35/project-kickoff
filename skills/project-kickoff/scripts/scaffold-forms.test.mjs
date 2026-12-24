// The two forms of the set-up: "whole", with everything, and "lean", without what a small project never opens.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countLines, isBinary, listTree } from './lib/files.mjs';
import { LEAN_WITHOUT, isLeftOut } from './lib/forms.mjs';
import { CASES } from './lib/parts.mjs';
import { listModules, listTemplates } from './lib/templates.mjs';
import { newProject, read, refusal, statusOf, writeFiles } from './lib/testing.mjs';
import { RECORD_FILE, formatReport } from './scaffold.mjs';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const LIBRARY = { nodeVersion: '24', parts: [], date: '2030-01-02' };
const LEAN = { ...LIBRARY, form: 'lean' };
const filesIn = (target) => listTree(target).files.sort();
const contents = (target) =>
  Object.fromEntries(
    filesIn(target)
      .filter((file) => file !== RECORD_FILE)
      .map((file) => [file, read(target, file)]),
  );
/** `{ files, lines }` of a project, as a person would count them. */
function measured(target, files = filesIn(target)) {
  const buffers = files.map((file) => readFileSync(path.join(target, file)));
  const lines = buffers.map((buffer) => (isBinary(buffer) ? 0 : countLines(buffer.toString('utf8'))));
  return { files: files.length, lines: lines.reduce((sum, n) => sum + n, 0) };
}
const isOutside = (file) => !/^(research|\.claude)\//.test(file);

test('the list of what lean leaves out has no entry that no template answers to', () => {
  const all = listTemplates([]).map(({ to }) => to);
  for (const { files, what } of LEAN_WITHOUT)
    assert.ok(
      all.some((to) => isLeftOut(to, { form: 'lean', parts: [], modules: [] }, [{ files }])),
      what,
    );
});

test('lean brings the same process and tools, without their own tests, the review page and pages for later', (t) => {
  const { target, run } = newProject(t, { answers: LEAN });
  const report = run();
  const files = filesIn(target);
  assert.deepEqual(
    files.filter((file) =>
      /\.test\.mjs$|\/testing|artifact|editorconfig|env\.example|docs\/(design|runbooks)/.test(file),
    ),
    [],
  );
  for (const tool of ['verify', 'prove', 'record', 'machine-lock', 'watch-stuck', 'worktree', 'check-records'])
    assert.ok(files.includes(`research/delivery/tools/${tool}.mjs`), tool);
  assert.deepEqual([report.form, JSON.parse(read(target, RECORD_FILE)).form], ['lean', 'lean']);
  assert.match(
    formatReport(report),
    /The lean form does without: the tools' own tests \(\d+ files\), the review page \(\d+ files\)/,
  );
  assert.equal(report.counts['left out'], 0, 'the form is not a list of files that somebody chose');
  assert.equal(run().counts.unchanged, report.files.length, 'a second run changes nothing');
});

test('a page that a part or a module needs comes in the lean form too', (t) => {
  const placed = (answers) =>
    filesIn(newProjectWith(t, answers)).filter((file) => /^docs\/(design|runbooks)\/README|^\.env\.ex/.test(file));
  assert.deepEqual(placed({ ...LEAN, parts: ['screens'] }), ['.env.example', 'docs/design/README.md']);
  assert.deepEqual(placed({ ...LEAN, parts: ['server'] }), ['.env.example', 'docs/runbooks/README.md']);
  assert.deepEqual(placed({ ...LEAN, modules: ['docker'] }), ['.env.example', 'docs/runbooks/README.md']);
});

function newProjectWith(t, answers) {
  const { target, run } = newProject(t, { answers });
  run();
  return target;
}

test('nothing that lean brings names, runs or imports what it left out, for any product', (t) => {
  // Texts that speak of such a file only where it is there, that say how to get it, or patterns for a project's own files.
  const mayName = {
    'research/plan/make-validator-brief.mjs': /research\/artifact/,
    'research/delivery/tools/README.md': /own tests/,
    'research/delivery/delivery.config.json': /\.editorconfig|\.env\.example/,
  };
  const lean = CASES.filter((names) => names.includes('lean'));
  // All modules together bring every part, so with them there is one case.
  for (const [modules, cases] of [
    [[], lean],
    [listModules(), lean.slice(-1)],
  ])
    for (const names of cases) {
      const parts = names.filter((name) => name !== 'lean');
      const answers = { ...LEAN, parts, modules, pythonVersion: '3.14', githubOwner: 'example' };
      const target = newProjectWith(t, answers);
      const files = filesIn(target);
      const gone = listTemplates(modules)
        .map(({ to }) => to)
        .filter((to) => !files.includes(to));
      assert.ok(gone.length > 50);
      const goneNames = [...gone, 'research/artifact', 'research/**/*.test.mjs'];
      const found = [];
      for (const file of files.filter((one) => !/skills\/|kickoff|^\.gitignore$/.test(one))) {
        const text = read(target, file);
        for (const line of text.split('\n')) {
          const name = goneNames.find((one) => line.includes(one));
          if (name && !mayName[file]?.test(line)) found.push(`${file} names ${name}: ${line}`);
        }
        if (!file.endsWith('.mjs') || file.endsWith('.test.mjs')) continue;
        for (const [, from] of text.matchAll(/(?:from|import\() ?'(\.[^']+)'/g))
          if (!files.includes(path.posix.join(path.posix.dirname(file), from))) found.push(`${file} imports ${from}`);
      }
      assert.deepEqual([names, modules, found], [names, modules, []]);
    }
});

test('at the direction gate three answers are enough to say how much both forms bring', (t) => {
  const { target, answer, run } = newProject(t);
  run({ stage: 'research' });
  const before = contents(target);
  const report = run({ dryRun: true });
  assert.deepEqual(contents(target), before, 'a dry run writes nothing');
  assert.match(report.warnings.join('\n'), /still missing.*"parts".*"nodeVersion"/s);
  const said = formatReport(report).split('\n').slice(-4).join('\n');
  const number = '[\\d,]+';
  assert.match(
    said,
    new RegExp(
      `^What this run would add.*\\n  whole +${number} files, ${number} lines; ${number} files with ${number} lines .*outside research/ and \\.claude/\\n  lean +${number} files, .*\\n.*[Mm]odules add to`,
    ),
  );
  const [whole, lean] = report.sizes;
  assert.ok(lean.files < whole.files && lean.lines < whole.lines * 0.7, JSON.stringify(report.sizes));
  answer(LIBRARY);
  assert.throws(
    () => (answer({ parts: [] }), run()),
    /"nodeVersion" is missing/,
    'the real run still wants every answer',
  );
});

test('the size is what the run then adds, line by line', (t) => {
  for (const form of ['whole', 'lean']) {
    const { target, answer, run } = newProject(t, {
      files: { 'README.md': '# Ours\n' },
      answers: { date: '2030-01-02' },
    });
    run({ stage: 'research' });
    answer({ ...LIBRARY, form });
    const size = run({ dryRun: true }).sizes.find((one) => one.form === form);
    const sums = [measured(target), measured(target, filesIn(target).filter(isOutside))];
    run();
    const after = [measured(target), measured(target, filesIn(target).filter(isOutside))];
    const grown = (i) => ({ files: after[i].files - sums[i].files, lines: after[i].lines - sums[i].lines });
    // The answers file is the owner's, and it grew by the answers that were given with it.
    assert.deepEqual([form, { files: size.files, lines: size.lines }], [form, grown(0)]);
    assert.deepEqual([form, size.outside], [form, grown(1)]);
  }
});

test('the rest comes with one more run; what the project changed gets the new text beside it', (t) => {
  const { target, answer, run } = newProject(t, { answers: LEAN });
  run();
  const config = 'research/delivery/delivery.config.json';
  writeFiles(target, { [config]: read(target, config).replace('"single"', '"paired"') });
  answer({ ...LEAN, form: 'whole' });
  assert.deepEqual(
    run({ dryRun: true }).sizes.map(({ form }) => form),
    ['whole'],
    'the form it has already is no choice',
  );
  const report = run();
  assert.equal(statusOf(report, 'research/artifact/build-data.mjs'), 'created');
  assert.equal(statusOf(report, 'research/README.md'), 'updated');
  assert.equal(statusOf(report, config), 'beside');
  const inOne = newProjectWith(t, { ...LIBRARY, form: 'whole' });
  const { [config]: _mine, [`${config}.kickoff-new`]: fresh, ...rest } = contents(target);
  const { [config]: theirs, ...others } = contents(inOne);
  assert.deepEqual(rest, others);
  assert.equal(fresh, theirs);
});

test('nothing is taken away: a whole set-up does not become a lean one, and a forgotten answer changes nothing', (t) => {
  const { answer, run } = newProject(t, { answers: LIBRARY });
  assert.equal(run().form, 'whole');
  answer(LEAN);
  assert.match(refusal(run), /has the whole set-up.*takes no file away.*"leftOut"/s);
  const lean = newProject(t, { answers: LEAN });
  lean.run();
  lean.answer(LIBRARY);
  assert.equal(lean.run().form, 'lean');
  lean.answer({ ...LIBRARY, form: 'small' });
  assert.match(refusal(lean.run), /answer "form" must be "whole" or "lean"/);
});
