// The choice of tests by the name that changed. What it must never do is miss a test, so most of this is about doubt: each
// case there says which tests have to stay in.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { importGraph, usersOfAny } from './imports.mjs'
import { namesOf } from './named.mjs'
import { split } from './parts.mjs'

const isTest = (path) => /\.test\.\w+$|(?:^|\/)test_[^/]*\.py$/.test(path)
const lines = (...all) => `${all.join('\n')}\n`
/** Beside a letter this sign would look like an address. */
const AT = '@'

/** What a change does in a small tree: the tests it reaches by name, those by the file, and why, when nobody looked at names. */
function change(files, changed, settings = { aliases: { '@/': 'src/' }, pythonRoots: [''] }) {
  const now = { ...files, ...changed }
  const paths = new Set(Object.keys(now))
  const read = (path) => now[path] ?? null
  const graph = importGraph([...paths], { read, paths, ...settings })
  const named = namesOf({ graph, paths, read, before: ({ path }) => files[path] ?? null })
  const got = { sure: new Set(), byName: new Set(), byFile: new Set(), whys: [], isStill: true }
  for (const path of Object.keys(changed)) {
    const all = [...usersOfAny(graph, [path])].filter(isTest)
    const { level, loose = () => [], why, isStill } = named.reachOf({ path })
    const users = []
    for (let n = 0; level?.(n); n++) users.push(...level(n))
    for (const t of all) got.byFile.add(t)
    for (const t of why ? all : users.filter(isTest)) got.sure.add(t)
    for (const t of [...got.sure, ...loose().filter(isTest)]) got.byName.add(t)
    if (why) got.whys.push(why)
    got.isStill &&= Boolean(isStill)
  }
  return { ...got, tests: [...got.byName].sort(), sure: [...got.sure].sort(), all: [...got.byFile].sort(), why: got.whys[0] }
}

const WORDS = lines('export function join(a, b) {', '  return a + b', '}', 'export const cut = (a) => a.slice(1)', 'export const LIMIT = 5')
const TREE = {
  'src/words.ts': WORDS,
  'src/list.ts': lines("import { cut, join } from './words'", "export const first = (a) => join(a, '1')", 'export const second = (a) => cut(a)'),
  'src/index.ts': lines("export * from './words'"),
  'a.test.ts': lines("import { first } from '@/list'", "it('x', () => first())"),
  'b.test.ts': lines("import { second } from '@/list'", "it('x', () => second())"),
  'c.test.ts': lines("import { LIMIT } from './src/words'", "it('x', () => LIMIT)"),
  'd.test.ts': lines("import { join as j } from './src'", "it('x', () => j())"),
}
const inWords = (from, to) => change(TREE, { 'src/words.ts': WORDS.replace(from, to) })

describe('a change of one name', () => {
  it('reaches the tests that use it, through other files too, and not those of its neighbours', () => {
    assert.deepEqual(inWords('a + b', 'b + a').tests, ['a.test.ts', 'd.test.ts'])
    assert.deepEqual(inWords('slice(1)', 'slice(2)').tests, ['b.test.ts'])
    assert.deepEqual(inWords('5', '6').tests, ['c.test.ts'])
    assert.equal(inWords('5', '6').all.length, 4)
  })
  it('is no change when only a comment, a type or the order of imports is another one', () => {
    for (const text of [`// About words.\n${WORDS}`, `${WORDS}export type Word = string\n`]) {
      const got = change(TREE, { 'src/words.ts': text })
      assert.deepEqual([got.isStill, got.tests], [true, []])
    }
    assert.equal(change(TREE, { 'src/words.ts': `// @vitest-environment jsdom\n${WORDS}` }).isStill, false, 'a program reads this one')
    assert.equal(change(TREE, { 'src/words.ts': WORDS.replace('a + b', 'a  +  b') }).isStill, true)
    assert.equal(change({ ...TREE, 'src/s.ts': "export const s = 'a b'\n" }, { 'src/s.ts': "export const s = 'a  b'\n" }).isStill, false, 'a blank in a string counts')
  })
  it('follows a new name, one that is gone and one that comes from elsewhere now', () => {
    assert.deepEqual(change(TREE, { 'src/words.ts': `${WORDS}export const most = 1\n`, 'c.test.ts': "import { most } from './src/words'\nit('x', () => most)\n" }).tests, ['c.test.ts'])
    assert.deepEqual(inWords('export const LIMIT = 5\n', '').tests, ['c.test.ts'])
    const moved = change(TREE, { 'src/list.ts': TREE['src/list.ts'].replace("import { cut, join } from './words'", "import { join } from './words'\nimport { cut } from './index'") })
    assert.deepEqual(moved.tests, ['b.test.ts'])
  })
  it('knows a module by its own name, and which of its names a piece of code says', () => {
    const tree = {
      'src/words.ts': WORDS,
      'a.test.ts': "import * as words from './src/words'\nit('x', () => words.join())\n",
      'b.test.ts': "import * as words from './src/words'\nit('x', () => words.cut())\n",
      'c.test.ts': "import * as words from './src/words'\nit('x', () => all(words))\n",
    }
    assert.deepEqual(change(tree, { 'src/words.ts': WORDS.replace('a + b', 'b') }).tests, ['a.test.ts', 'c.test.ts'])
  })
})

describe('a doubt makes the choice wider', () => {
  /** A file `src/m.ts` with two names, and a test of each: a change of the first must bring the second too. */
  const both = (text, from, to, more = {}) => {
    const tree = {
      'src/m.ts': text, 'src/reg.ts': 'export const list = []\nexport const add = (x) => { list.push(x); return x }\n',
      'a.test.ts': "import { a } from './src/m'\nit('x', () => a)\n", 'b.test.ts': "import { b } from './src/m'\nit('x', () => b)\n", ...more,
    }
    assert.ok(text.includes(from), from)
    return change(tree, { 'src/m.ts': text.replace(from, to) })
  }
  const all = ['a.test.ts', 'b.test.ts']
  for (const [what, text, from, to] of [
    ['a statement that runs as the file is loaded', 'export const a = 1\nexport const b = 2\nstart(3)\n', '3', '4'],
    ['a name that such a statement uses', 'export const a = 1\nexport const b = 2\nstart(a)\n', '1', '3'],
    ['a name that one uses through another', 'const c = 1\nexport const a = c\nexport const b = 2\nstart(a)\n', 'c = 1', 'c = 3'],
    ['what a function of ours makes, which may keep a list', "import { add } from './reg'\nexport const a = add(1)\nexport const b = 2\n", 'add(1)', 'add(3)'],
    ['what is made so inside a table', "import { add } from './reg'\nexport const a = { x: [add(1)] }\nexport const b = 2\n", 'add(1)', 'add(3)'],
    ['a class with a decorator', '@Entity()\nexport class a { x = 1 }\nexport const b = 2\n', '1', '3'],
    ['a class with a decorator behind its export', '@Entity({ a: 1 })\nexport class a {}\nexport const b = 2\n', '1', '3'],
    ['an import that is there for what loading it does', "import './x.js'\nexport const a = 1\nexport const b = 2\n", './x.js', './y.js'],
    ['an import that nothing in the file uses', "import { list } from './reg'\nexport const a = 1\nexport const b = 2\n", "import { list } from './reg'\n", ''],
    ['another file that it hands on as a whole', "export * from './x.js'\nexport const a = 1\nexport const b = 2\n", './x.js', './reg'],
    ['a block at the outer level', 'export const a = 1\nexport const b = 2\nif (x) {\n  y = 1\n}\n', 'y = 1', 'y = 2'],
    ['a call right behind a function', 'export const b = 2\nexport function a() {}\n;(() => 1)()\n', '1', '3'],
    ['a call behind a function without a sign between', 'export const b = 2\nexport function a() {}\n(() => 1)()\n', '1', '3'],
    ['a text that cannot be read to its end', "export const a = <p>it's ( {b}</p>\nexport const b = 2\n", '= 2', '= 3'],
    ['a name that nobody is seen to use', 'export const a = 1\nexport const b = 2\nexport const c = 3\n', 'c = 3', 'c = 4'],
    ['a name of its own that nobody is seen to use', 'export const a = 1\nexport const b = 2\nconst c = 3\n', 'c = 3', 'c = 4'],
    ['a form of export that is not known', 'export const a = 1\nexport const b = 2\nexport = a\n', 'a = 1', 'a = 3'],
    ['what a class does as it is loaded', "import { add } from './reg'\nexport class a { static x = add(1) }\nexport const b = 2\n", 'add(1)', 'add(3)'],
  ])
    it(`for ${what}`, () => assert.deepEqual(both(text, from, to).tests, all))

  it('and no further than the file, where a function of ours is only called later', () => {
    const later = "import { add } from './reg'\nexport const a = () => add(1)\nexport const b = 2\n"
    assert.deepEqual(both(later, 'add(1)', 'add(3)').tests, ['a.test.ts'])
    const typed = "import { add } from './reg'\nexport class a { x(y: string): Map<string, number> { return add(1) } }\nexport const b = 2\n"
    assert.deepEqual(both(typed, 'add(1)', 'add(3)').tests, ['a.test.ts'])
  })
  it('for a file between, when the name reaches what that one does as it is loaded', () => {
    const tree = {
      ...TREE, 'src/start.ts': "import { cut } from './words'\nexport const other = 1\nregister(cut)\n", 'e.test.ts': "import { other } from './src/start'\nit('x', () => other)\n",
    }
    const got = change(tree, { 'src/words.ts': WORDS.replace('slice(1)', 'slice(2)') })
    assert.deepEqual([got.tests, got.sure], [['b.test.ts', 'e.test.ts'], ['b.test.ts']], 'and says that nobody has seen this one use it')
  })
  it('for a file that imports it for its effect, loads it as it runs, or is in a language nobody can split', () => {
    const tree = {
      ...TREE,
      'e.test.ts': "import './src/words'\nit('x', () => 1)\n", 'f.test.ts': "it('x', async () => (await import('./src/words')).cut())\n",
      'g.test.ts': "const words = require('./src/words')\nit('x', () => words)\n", 'src/Page.vue': "<script>\nimport { LIMIT } from './words'\n</script>\n", 'h.test.ts': "import Page from './src/Page.vue'\nit('x', () => Page)\n",
      'i.test.ts': "import { LIMIT } from './src/words'\nit('x', () => 1)\n",
    }
    const got = change(tree, { 'src/words.ts': WORDS.replace('slice(1)', 'slice(2)') })
    assert.deepEqual(got.tests, ['b.test.ts', 'e.test.ts', 'f.test.ts', 'g.test.ts', 'h.test.ts'])
    assert.deepEqual(change(tree, { 'src/words.ts': WORDS.replace('5', '6') }).tests, ['c.test.ts', 'e.test.ts', 'f.test.ts', 'g.test.ts', 'h.test.ts', 'i.test.ts'], 'an import that nothing uses is there for its effect')
  })
  it('for a use inside a string, a template, an object or a page', () => {
    for (const use of ["run('cut')", '`${cut(1)}`', 'x({ cut })', 'x({ ...cut })', 'x(<cut a="1" />)', 'x[cut]', 'y?.[cut]']) {
      const tree = { 'src/words.ts': WORDS, 'a.test.tsx': `import { cut } from './src/words'\nit('x', () => ${use})\n`, 'b.test.ts': "import { join } from './src/words'\nit('x', () => join)\n" }
      assert.deepEqual(change(tree, { 'src/words.ts': WORDS.replace('slice(1)', 'slice(2)') }).tests, ['a.test.tsx'], use)
    }
  })
})

describe('Python, by name', () => {
  const store = lines('LIMIT = 5', '', 'def save(x):', '    return x', '', 'def load(x):', '    return x + LIMIT')
  const tree = {
    'app/__init__.py': 'from .store import load\n', 'app/store.py': store,
    'app/errors.py': lines('class AppError(Exception):', '    code = 1', '', 'class NotFound(AppError):', '    code = 2', '', 'class Taken(AppError):', '    code = 3'),
    'tests/test_a.py': lines('from app.store import save', '', 'def test_a():', '    save(1)'), 'tests/test_b.py': lines('from app import load', '', 'def test_b():', '    load(1)'),
    'tests/test_c.py': lines('from app import errors', '', 'def test_c():', '    raise errors.NotFound'), 'tests/test_d.py': lines('import app.errors', '', 'def test_d():', '    raise app.errors.Taken'),
    'tests/test_e.py': lines('import app.errors as e', '', 'def test_e():', '    check(e)'),
  }
  const of = (path, from, to) => change(tree, { [path]: tree[path].replace(from, to) }).tests
  it('follows a function, a setting, a class and what is made of it', () => {
    assert.deepEqual(of('app/store.py', 'return x\n', 'return 1\n'), ['tests/test_a.py'])
    assert.deepEqual(of('app/store.py', '= 5', '= 6'), ['tests/test_b.py'])
    assert.deepEqual(of('app/errors.py', '= 2', '= 4'), ['tests/test_c.py', 'tests/test_e.py'])
    assert.deepEqual(of('app/errors.py', '= 3', '= 4'), ['tests/test_d.py', 'tests/test_e.py'])
    assert.deepEqual(of('app/errors.py', '= 1', '= 4'), ['tests/test_c.py', 'tests/test_d.py', 'tests/test_e.py'])
  })
  it('gives a fixture to whoever says its name, also through one of a folder below', () => {
    const fixtures = lines('import pytest', '', '@pytest.fixture', 'def store():', '    return 1', '', "@pytest.fixture(name='client')", 'def _client():', '    return 2')
    const with_ = (text) => ({
      'tests/conftest.py': text, 'tests/api/conftest.py': lines('import pytest', '', '@pytest.fixture', 'def full(store):', '    return store'),
      'tests/test_a.py': lines('def test_a(store):', '    pass'), 'tests/test_b.py': lines('def test_b(client):', '    pass'), 'tests/test_c.py': lines("@pytest.mark.usefixtures('store')", 'def test_c():', '    pass'),
      'tests/api/test_d.py': lines('def test_d(full):', '    pass'), 'tests/api/test_e.py': lines('def test_e():', '    pass'),
    })
    const to = (text, from, into) => change(with_(text), { 'tests/conftest.py': text.replace(from, into) }).tests
    assert.deepEqual(to(fixtures, 'return 1', 'return 3'), ['tests/api/test_d.py', 'tests/test_a.py', 'tests/test_c.py'])
    assert.deepEqual(to(fixtures, 'return 2', 'return 3'), ['tests/test_b.py'])
    const all = ['tests/api/test_d.py', 'tests/api/test_e.py', 'tests/test_a.py', 'tests/test_b.py', 'tests/test_c.py']
    assert.deepEqual(to(`${fixtures}\n${AT}pytest.fixture(autouse=True)\ndef clean():\n    return 5\n`, 'return 5', 'return 6'), all, 'every test has this one without asking')
    assert.deepEqual(to(`${fixtures}\ndef pytest_configure(config):\n    return 5\n`, 'return 5', 'return 6'), all)
  })
  it('takes the whole file where a class, a function or an import may be kept in a list', () => {
    const two = (text) => ({
      'app/base.py': lines('class Base:', '    all = []', '', 'def handler(f):', '    return f'), 'app/m.py': text,
      'app/web.py': lines('from . import m', '', 'app = App()', 'app.include(m.router)'),
      'tests/test_a.py': lines('from app.m import a', '', 'def test_a():', '    a()'), 'tests/test_b.py': lines('from app.m import b', '', 'def test_b():', '    b()'), 'tests/test_w.py': lines('from app.web import app', '', 'def test_w():', '    app()'),
    })
    const got = (text, from = '= 1', to = '= 2') => change(two(text), { 'app/m.py': text.replace(from, to) }).tests
    const rest = '\ndef b():\n    pass\n'
    const all = ['tests/test_a.py', 'tests/test_b.py', 'tests/test_w.py']
    assert.deepEqual(got(`from .base import Base\n\nclass a(Base):\n    x = 1\n${rest}`), all)
    assert.deepEqual(got(`import db\n\nclass a(db.Model):\n    x = 1\n${rest}`), all)
    assert.deepEqual(got(`class a(Thing, table=True):\n    x = 1\n${rest}`), all)
    assert.deepEqual(got(`from .base import handler\n\n@handler\ndef a():\n    x = 1\n${rest}`), all)
    assert.deepEqual(got(`try:\n    x = 1\nexcept ImportError:\n    x = None\n\ndef a():\n    pass\n${rest}`), all)
    assert.deepEqual(got(`import frame\n\nrouter = frame.Router()\n\n${AT}router.get('/')\ndef a():\n    x = 1\n${rest}`), ['tests/test_a.py', 'tests/test_w.py'], 'a route belongs to its router')
    assert.deepEqual(got(`class a(BaseModel):\n    x: int = 1\n${rest}`), ['tests/test_a.py'])
    const models = { 'app/__init__.py': '', 'app/user.py': 'class User(Base):\n    x = 1\n', 'app/models.py': 'from .user import User  # noqa\n', 'tests/test_a.py': 'import app.models  # noqa\n\ndef test_a():\n    pass\n' }
    assert.deepEqual(change(models, { 'app/user.py': 'class User(Base):\n    x = 2\n' }).tests, ['tests/test_a.py'])
  })
})

// ------------------------------------------------------------------ against trees that nobody thought of

/** A small generator of numbers, the same ones for the same seed. */
const numbers = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/**
 * A tree of modules whose functions call each other through every form of import, and what each function truly calls:
 * `{ files, change, uses }`. `write` puts one of two languages down.
 */
function madeUp(random, write) {
  const pick = (list) => list[Math.floor(random() * list.length)]
  const modules = []
  for (let m = 0; m < 6; m++) {
    const functions = []
    for (let f = 0; f < 3; f++) {
      const calls = []
      if (f && random() < 0.4) calls.push({ module: m, name: `f${m}_${Math.floor(random() * f)}`, form: 'own' })
      if (m && random() < 0.7) {
        const to = Math.floor(random() * m)
        calls.push({ module: to, name: `f${to}_${Math.floor(random() * 3)}`, form: pick(write.forms) })
      }
      functions.push({ name: `f${m}_${f}`, calls, isValue: random() < 0.3 })
    }
    modules.push({ functions })
  }
  const tests = modules.flatMap((_, m) => [0, 1].map((n) => ({ calls: [{ module: m, name: `f${m}_${Math.floor(random() * 3)}`, form: pick(write.forms) }], id: `${m}${n}` })))
  return { modules, tests }
}
/** The tests that truly run a function, followed through the calls. */
function runsOf({ modules, tests }, name) {
  const users = new Set([name])
  for (let grew = true; grew; ) {
    grew = false
    for (const { functions } of modules) for (const f of functions) if (!users.has(f.name) && f.calls.some((c) => users.has(c.name))) grew = Boolean(users.add(f.name))
  }
  return tests.filter((t) => t.calls.some((c) => users.has(c.name))).map((t) => t.id)
}

const SCRIPT = {
  forms: ['named', 'renamed', 'space', 'index', 'late', 'indexSpace'],
  file: (m) => `src/m${m}.ts`, test: (id) => `t${id}.test.ts`,
  importOf({ module, name, form }, isTest) {
    const at = isTest ? './src' : '.'
    return {
      own: [null, name], named: [`import { ${name} } from '${at}/m${module}'`, name], renamed: [`import { ${name} as r${name} } from '${at}/m${module}'`, `r${name}`],
      space: [`import * as s${module} from '${at}/m${module}'`, `s${module}.${name}`], index: [`import { ${name} } from '${at}/index'`, name],
      indexSpace: [`import * as all from '${at}/index'`, `all.${name}`], late: [null, `(await import('${at}/m${module}')).${name}`],
    }[form]
  },
  index: (modules) => ({ 'src/index.ts': modules.map((_, m) => (m % 2 ? `export * from './m${m}'\n` : `export { f${m}_0, f${m}_1, f${m}_2 } from './m${m}'\n`)).join('') }),
  define: ({ name, isValue }, calls, salt) => (isValue ? `export const ${name} = async (x) => [x, ${[...calls.map((c) => `${c}(x)`), salt].join(', ')}]` : `export async function ${name}(x) {\n  return [${[...calls.map((c) => `${c}(x)`), salt].join(', ')}]\n}`),
  check: (calls) => `it('x', async () => ${calls.map((c) => `${c}(1)`).join()})`,
}
const PYTHON = {
  forms: ['named', 'renamed', 'space', 'index', 'late', 'dotted', 'star'],
  file: (m) => `app/m${m}.py`, test: (id) => `tests/test_${id}.py`,
  importOf({ module, name, form }) {
    return {
      own: [null, name], named: [`from app.m${module} import ${name}`, name], renamed: [`from app.m${module} import ${name} as r${name}`, `r${name}`], space: [`from app import m${module}`, `m${module}.${name}`],
      index: [`from app import ${name}`, name], late: [null, `late('app.m${module}').${name}`, `    from app.m${module} import ${name}`], dotted: [`import app.m${module}`, `app.m${module}.${name}`], star: [`from app.m${module} import *`, name],
    }[form]
  },
  index: (modules) => ({ 'app/__init__.py': modules.map((_, m) => (m % 2 ? `from .m${m} import *\n` : `from .m${m} import f${m}_0, f${m}_1, f${m}_2\n`)).join('') }),
  define: ({ name }, calls, salt, late) => `def ${name}(x):\n${late}    return [${[...calls.map((c) => `${c}(x)`), salt].join(', ')}]\n`,
  check: (calls, id, late) => `def test_${id}():\n${late}    ${calls.map((c) => `${c}(1)`).join()}\n`,
}

/** The files of a made-up tree; `salted` is the function whose body has another number. */
function filesOf({ modules, tests }, write, salted) {
  const files = write.index(modules)
  const linked = (calls, isTest) => calls.map((c) => write.importOf(c, isTest))
  const text = (links, body) => `${[...new Set(links.map(([line]) => line).filter(Boolean))].join('\n')}\n\n${body}\n`
  const lateOf = (links) => links.map(([, , late]) => (late ? `${late}\n` : '')).join('')
  modules.forEach(({ functions }, m) => {
    const all = functions.map((f) => ({ f, links: linked(f.calls, false) }))
    files[write.file(m)] = text(all.flatMap((a) => a.links), all.map(({ f, links }) => write.define(f, links.map(([, use]) => use), f.name === salted ? 2 : 1, lateOf(links))).join('\n'))
  })
  for (const { id, calls } of tests) {
    const links = linked(calls, true)
    files[write.test(id)] = text(links, write.check(links.map(([, use]) => use), id, lateOf(links)))
  }
  return files
}

describe('in three hundred made-up trees', () => {
  for (const [language, write] of [['TypeScript', SCRIPT], ['Python', PYTHON]])
    it(`no test is missed that runs the changed function, and fewer run than by the file: ${language}`, () => {
      let [chosen, byFile, true_] = [0, 0, 0]
      for (let seed = 1; seed <= 150; seed++) {
        const random = numbers(seed)
        const tree = madeUp(random, write)
        const at = Math.floor(random() * 6)
        const name = `f${at}_${Math.floor(random() * 3)}`
        const before = filesOf(tree, write)
        assert.ok(split(write.file(at), before[write.file(at)]), 'it can be split')
        const got = change(before, { [write.file(at)]: filesOf(tree, write, name)[write.file(at)] })
        const must = runsOf(tree, name).map(write.test)
        assert.deepEqual(must.filter((t) => !got.tests.includes(t)), [], `seed ${seed}: ${name} changed (${got.why ?? 'by name'})`)
        assert.deepEqual(got.tests.filter((t) => !got.all.includes(t)), [], `seed ${seed}: never more than by the file`)
        chosen += got.tests.length
        byFile += got.all.length
        true_ += must.length
      }
      assert.ok(chosen < byFile * 0.6, `${chosen} of ${byFile} tests, and ${true_} use what changed`)
    })
})
