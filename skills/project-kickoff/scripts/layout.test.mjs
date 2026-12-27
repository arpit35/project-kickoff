import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isSameButLayout } from './lib/layout.mjs';

const same = (file, one, other) => isSameButLayout(file, Buffer.from(one), Buffer.from(other));

test('what a formatter changes in code is no change', () => {
  assert.ok(
    same(
      'a.mjs',
      'export const f = (x) => { return ["a", "it\'s"]; };\nconst o = { "a": 1, b: 2 };\n',
      "export const f = x => {\n  return [\n    'a',\n    'it\\'s',\n  ]\n}\nconst o = { a: 1, b: 2 }\n",
    ),
  );
  // Around a choice after an arrow the brackets go as soon as the line is broken there.
  assert.ok(same('a.mjs', 'const f = (x) => (x.a() ? b(x) : c)\n', 'const f = (x) =>\n  x.a() ? b(x) : c\n'));
  assert.ok(same('a.json', '{ "a": [1, 2] }\n', '{\n  "a": [\n    1,\n    2\n  ]\n}\n'));
  assert.ok(same('a.css', 'a{color:red}', 'a {\n  color: red;\n}\n'));
});

test('a word, a number or a sign that is another one is a change', () => {
  assert.equal(same('a.mjs', 'if (a > 1) run()', 'if (a >= 1) run()'), false);
  assert.equal(same('a.mjs', 'run((x) => (x ? a : b, c))', 'run((x) => x ? a : b, c)'), false);
  assert.equal(same('a.mjs', 'run((x) => (x ? a : b).c)', 'run((x) => x ? a : b.c)'), false);
  assert.equal(same('a.mjs', "run('a', 'b')", "run('ab')"), false);
  assert.equal(same('a.mjs', "say('not able')", "say('notable')"), false);
  assert.equal(same('a.json', '{ "limit": 90 }', '{ "limit": 9 }'), false);
  for (const [one, other] of [
    ["list.join(', ')", "list.join(',')"],
    ["text.split(';')", "text.split('')"],
    ['const a = `x  y`', 'const a = `x y`'],
    ['const a = `x\n  y`', 'const a = `x\ny`'],
  ])
    assert.equal(same('a.mjs', one, other), false, `inside a text every sign counts: ${one}`);
});

test('a page counts as the same when only its table, its list signs or its lines were set anew', () => {
  assert.ok(
    same(
      'a.md',
      '| A | B |\n|---|:---|\n| one | two |\n\n* first\n* *second*\n',
      '| A   | B    |\n| --- | :--- |\n| one | two  |\n\n- first\n- _second_\n',
    ),
  );
  assert.ok(same('a.md', 'Some words\non two lines.\n', 'Some words on two lines.\n'));
  assert.equal(same('a.md', 'You may not able it.', 'You may notable it.'), false, 'a space between words counts');
  assert.equal(same('a.md', '- [ ] open\n', '- [x] open\n'), false);
});

test('in YAML the depth of a line counts, and in kinds that no formatter touches everything does', () => {
  assert.ok(same('a.yml', "name: 'x'\n\non: push   # each time\n", 'name: "x"\non: push # each time\n'));
  assert.ok(same('a.yml', 'x: &one\n  # why\n  a: 1\n', 'x: &one # why\n  a: 1\n'));
  assert.equal(same('a.yml', 'a:\n  b: 1\nc: 2\n', 'a:\n  b: 1\n  c: 2\n'), false);
  assert.equal(same('a.py', 'if a:\n    b()\nc()\n', 'if a:\n    b()\n    c()\n'), false);
  assert.ok(same('a.sh', 'run\r\n', 'run\n'), 'the end of a line is a setting of git');
});

test('a picture is never called the same but for its layout', () => {
  assert.equal(isSameButLayout('a.png', Buffer.from([0, 1]), Buffer.from([0, 1])), false);
});
