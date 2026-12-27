// The pieces of Docker and CI: what holds for which answer, and that a project with any choice of them gets files that
// are whole.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isLeftOut, leftOutOf } from './lib/forms.mjs';
import { asksForParts, onlyFor } from './lib/parts.mjs';
import {
  PIECES,
  PIECE_FILES,
  PIECE_NAMES,
  holdingOf,
  holds,
  isWithoutPiece,
  namesIn,
  pieceProblems,
  piecesBrought,
} from './lib/pieces.mjs';
import { isListed, listModules, listTemplates } from './lib/templates.mjs';

const lines = (...all) => all.join('\n');
const MODULES = ['docker', 'github'];

test('in an expression + is all of them, | is one of them, ! is not this one, and + binds first', () => {
  assert.ok(holds('a', ['a']) && !holds('a', []));
  assert.ok(holds('a|b', ['b']) && !holds('a+b', ['b']) && holds('a+b', ['b', 'a']));
  assert.ok(holds('a+b|c', ['c']) && holds('a+b|c', ['a', 'b']) && !holds('a+b|c', ['a']));
  assert.ok(holds('a+!b', ['a']) && !holds('a+!b', ['a', 'b']) && !holds('!a', ['a']));
  assert.deepEqual(namesIn('a+!b|c'), ['a', 'b', 'c']);
});

test('without an answer everything holds, as in a project from before there were pieces', () => {
  assert.deepEqual(holdingOf(), PIECE_NAMES);
  assert.deepEqual(holdingOf({ modules: ['github'] }), PIECE_NAMES);
  for (const { to } of listTemplates(MODULES)) assert.ok(!isWithoutPiece(to, { modules: MODULES }), to);
});

test('a piece brings what it needs, and so does a module', () => {
  assert.deepEqual(holdingOf({ pieces: ['sign-in'], modules: ['docker'] }).sort(), [
    'database',
    'docker',
    'mail',
    'sign-in',
  ]);
  assert.deepEqual(holdingOf({ pieces: [], modules: ['docker'] }), ['docker']);
  assert.ok(holdingOf({ pieces: [], modules: ['docker', 'observability'] }).includes('cache'));
});

test('a mark takes a piece, a module and an expression of them beside a part and a form', () => {
  const marked = (name) => lines('a', `<!-- only: ${name} -->`, 'b', '<!-- /only -->');
  const withPieces = (name, pieces, holding = []) =>
    onlyFor(marked(name), holding, 'x', holdingOf({ pieces, modules: ['docker'] }));
  assert.equal(withPieces('cache', []), 'a');
  assert.equal(withPieces('cache', ['cache']), 'a\nb');
  assert.equal(withPieces('api-image+cache', ['cache']), 'a');
  assert.equal(withPieces('docker', []), 'a\nb');
  assert.equal(withPieces('observability', []), 'a');
  assert.equal(withPieces('observability|remote', [], ['remote']), 'a\nb');
  assert.equal(onlyFor(marked('cache'), [], 'x'), 'a\nb', 'nobody chose, so it stays');
  assert.deepEqual([asksForParts(marked('cache')), asksForParts(marked('cache+server'))], [false, true]);
});

test('a list in JSON stays one, whichever of its items goes', () => {
  const list = lines(
    '[',
    '<!-- only: cache -->',
    '  "a",',
    '<!-- /only -->',
    '<!-- only: mail -->',
    '  "b",',
    '<!-- /only -->',
    '<!-- only: storage -->',
    '  "c"',
    '<!-- /only -->',
    ']',
  );
  const read = (...pieces) => JSON.parse(onlyFor(list, [], 'x', holdingOf({ pieces, modules: ['docker'] })));
  assert.deepEqual([read('cache', 'mail', 'storage'), read('cache', 'storage')], [['a', 'b', 'c'], ['a', 'c']]);
  assert.deepEqual([read('cache'), read('cache', 'mail'), read()], [['a'], ['a', 'b'], []]);
  assert.equal(onlyFor('f(\n  a,\n)\n[\n  1,\n]', [], 'x'), 'f(\n  a,\n)\n[\n  1,\n]', 'nothing else is touched');
});

test('a file that comes with a piece goes without it, and the form does not count it as its own', () => {
  const project = { form: 'whole', parts: [], modules: MODULES, pieces: ['database'] };
  const gone = (file) => isLeftOut(file, project);
  assert.ok(gone('infra/docker/keycloak/app-realm.json') && gone('.github/renovate.json'));
  assert.ok(gone('infra/docker/postgres/02-keycloak.sql') && !gone('infra/docker/postgres/01-app.sql'));
  assert.ok(!gone('infra/docker/stack.mjs') && !gone('compose.yaml') && !gone('README.md'));
  assert.deepEqual(leftOutOf(['.github/renovate.json'], { ...project, form: 'lean' }), []);
});

test('a name nobody knows and a piece without its module are said, with what there is', () => {
  assert.deepEqual(pieceProblems(undefined, []), []);
  assert.deepEqual(pieceProblems(['cache', 'go'], MODULES), []);
  assert.deepEqual(pieceProblems(['go'], ['docker']), [
    'the piece go belongs to the module github: add it to the modules',
  ]);
  assert.deepEqual(pieceProblems(['releases', 'web-image'], ['docker']), []);
  assert.deepEqual(pieceProblems(['releases'], ['docker']), [
    'the piece releases needs one of api-image, web-image: add it to the pieces',
  ]);
  const [problem, ...others] = pieceProblems(['redis'], ['docker']);
  assert.match(problem, /^"redis" in "pieces" is no piece: there are database, cache, /);
  assert.ok(!problem.includes('renovate') && !problem.includes('update-bot') && others.length === 0);
  assert.match(pieceProblems(['redis'], [])[0], /none for these modules/);
});

test('a dry run can say what each piece brings, and which came along with another', () => {
  const paths = listTemplates(MODULES).map(({ to }) => to);
  const brought = piecesBrought(paths, { pieces: ['sign-in', 'update-bot'], modules: MODULES });
  assert.deepEqual(
    brought.map(({ piece, isAsked }) => [piece, isAsked]),
    [
      ['database', false],
      ['mail', false],
      ['sign-in', true],
      ['update-bot', true],
    ],
  );
  const filesOf = (name) => brought.find(({ piece }) => piece === name).files;
  assert.deepEqual(filesOf('database'), ['compose.yaml', 'infra/docker/postgres/01-app.sql']);
  assert.deepEqual(filesOf('mail'), ['compose.yaml'], 'which any of the services brings');
  assert.ok(filesOf('sign-in').includes('infra/docker/postgres/02-keycloak.sql'));
  assert.equal(piecesBrought(paths, { modules: MODULES }).length, Object.keys(PIECES).length);
});

// ------------------------------------------------------------------ the list itself

test('every name in assets/pieces.json is known, and every path is one that a module writes', () => {
  const modules = listModules();
  for (const [name, { module, what, needs = [], needsOneOf = [] }] of Object.entries(PIECES)) {
    assert.ok(modules.includes(module), `${name}: the module ${module}`);
    assert.ok(what && !modules.includes(name), `${name}: says what it is, and is not called like a module`);
    for (const other of [...needs, ...needsOneOf]) assert.ok(PIECES[other], `${name} needs ${other}`);
  }
  const written = listTemplates(modules).map(({ to }) => to);
  for (const [entry, expression] of Object.entries(PIECE_FILES)) {
    for (const name of namesIn(expression)) assert.ok(PIECE_NAMES.includes(name), `${entry}: ${name}`);
    assert.ok(
      written.some((file) => isListed(file, [entry])),
      `no template writes ${entry}`,
    );
  }
});
