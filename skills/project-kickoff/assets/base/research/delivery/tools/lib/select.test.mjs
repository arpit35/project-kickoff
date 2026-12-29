// Who uses which file, and which older tests a change asks for: imports, the changed name, areas, and files that too many use.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { withDefaults } from './config.mjs'
import { directUsers, importGraph, usersOfAny } from './imports.mjs'
import { makeSelector } from './select.mjs'

describe('imports', () => {
  const texts = {
    'web/src/day.ts': 'export const day = 1\n',
    'web/src/lib/index.ts': "export * from '../day'\n",
    'web/src/list.tsx': "// import x from './gone'\nimport {\n  day,\n} from '@/lib'\n",
    'web/src/app.ts': "const page = import('./list')\nimport type { T } from './day'\n",
    'web/src/styles.css': '',
    'api/app/db.py': 'x = 1\n',
    'api/app/__init__.py': '',
    'api/app/main.py': 'from . import db\n',
    'api/tests/test_main.py': 'from app.main import (\n    run,\n)\nimport os, json\n',
  }
  const graph = importGraph(Object.keys(texts), { read: (p) => texts[p], aliases: { '@/': 'web/src/' }, pythonRoots: ['api'] })
  it('are found through aliases, index files, lazy imports and Python packages, without types and comments', () => {
    assert.deepEqual([...directUsers(graph, 'web/src/day.ts')], ['web/src/list.tsx'])
    assert.deepEqual([...usersOfAny(graph, ['web/src/day.ts'])].sort(), ['web/src/app.ts', 'web/src/day.ts', 'web/src/lib/index.ts', 'web/src/list.tsx'])
    assert.equal(usersOfAny(graph, ['api/app/db.py']).has('api/tests/test_main.py'), true)
  })
  it('hold what pytest gives a test without an import: the conftest.py of its folder and of those above', () => {
    const files = { 'api/app/main.py': '', 'api/tests/conftest.py': 'from app.main import app\n', 'api/tests/db/test_rows.py': 'def test_a(client): ...\n', 'api/other/test_b.py': '' }
    const { users } = importGraph(Object.keys(files), { read: (p) => files[p], pythonRoots: ['api'] })
    assert.deepEqual([...usersOfAny({ users }, ['api/app/main.py'])].sort(), ['api/app/main.py', 'api/tests/conftest.py', 'api/tests/db/test_rows.py'])
  })
  it('tell two Python modules of one name apart where that is sure, and take both where it is not', () => {
    const files = {
      'api/helpers.py': '', 'api/a/tests/helpers.py': '', 'api/b/tests/helpers.py': '', 'api/a/src/settings.py': '', 'api/b/src/settings.py': '', 'api/b/src/pack/__init__.py': '', 'api/b/src/pack/helpers.py': '',
      'api/a/tests/test_a.py': 'import helpers\n', 'api/b/tests/test_b.py': 'from helpers import x\n', 'api/b/tests/tools.py': 'import helpers\n',
      'api/b/src/main.py': 'import settings\n', 'api/b/src/pack/run.py': 'import helpers\n',
    }
    const { users } = importGraph(Object.keys(files), { read: (p) => files[p], pythonRoots: ['api', 'api/a/src', 'api/b/src'] })
    const usersOf = (path) => [...(users.get(path) ?? [])].sort()
    assert.deepEqual(usersOf('api/a/tests/helpers.py'), ['api/a/tests/test_a.py'], 'pytest looks in the folder of the test first')
    assert.deepEqual(usersOf('api/b/tests/helpers.py'), ['api/b/tests/test_b.py', 'api/b/tests/tools.py'])
    assert.deepEqual(usersOf('api/helpers.py'), ['api/b/src/pack/run.py', 'api/b/tests/tools.py'], 'who starts tools.py decides which one it gets')
    assert.deepEqual([usersOf('api/a/src/settings.py'), usersOf('api/b/src/settings.py')], [['api/b/src/main.py'], ['api/b/src/main.py']])
    assert.deepEqual(usersOf('api/b/src/pack/helpers.py'), [], 'a package gives its own modules with a dot only')
  })
  it('follow the longest alias that fits', () => {
    const files = { 'web/src/shared/a.ts': '', 'shared/a.ts': '', 'web/src/b.ts': "import '@/shared/a'\n" }
    const { users } = importGraph(Object.keys(files), { read: (p) => files[p], aliases: { '@/': 'web/src/', '@/shared/': 'shared/' } })
    assert.deepEqual([...users.keys()], ['shared/a.ts'])
  })
})

describe('the older tests of a changed file', () => {
  const tests = ['a', 'b', 'c', 'd'].map((n) => `web/tests/${n}.test.ts`)
  const texts = {
    'web/src/day.ts': '', 'web/src/list.ts': "import './day'\n", 'web/src/alone.ts': "import empty from '../empty.json'\n", 'web/styles.css': '',
    'web/words.json': '{}', 'web/empty.json': '{}',
    ...Object.fromEntries(tests.map((t) => [t, "import '../src/list'\n"])), [tests[0]]: "import '../src/day'\nimport '../src/list'\n",
    [tests[3]]: "import '../src/list'\nimport words from '../words.json'\n",
  }
  const verify = (more) => withDefaults({ project: { slug: 'x' }, verify: { hubLimit: 3, imports: { code: ['web/**/*.ts'] }, ...more } }).verify
  const step = { id: 'unit', tests: ['web/tests/*.test.ts'] }
  const related = (paths, more, options) => {
    const got = makeSelector({ config: { verify: verify(more) }, paths: new Set(Object.keys(texts)), read: (p) => texts[p] }).related(step, paths.map((path) => ({ path })), options)
    return { ...got, tests: [...got.tests.keys()] }
  }
  it('are those that use it themselves when very many reach it, and none when those are too many as well', () => {
    const day = related(['web/src/day.ts'])
    assert.deepEqual([day.tests, day.hubs], [[tests[0]], ['web/src/day.ts']])
    const list = related(['web/src/list.ts'])
    assert.deepEqual([list.tests, list.hubs], [[], ['web/src/list.ts']], 'four tests name it, and the limit is three')
    assert.deepEqual(related(['web/src/day.ts'], {}, { everyUser: true }).tests, tests, 'a milestone takes them all')
  })
  it('are known or not: no import and no area leads from some files to a test', () => {
    const got = related(['web/src/alone.ts', 'web/styles.css'])
    assert.deepEqual([got.tests, got.unmapped, got.placeless], [[], ['web/src/alone.ts', 'web/styles.css'], ['web/styles.css']])
    const areas = [{ code: 'web/styles.css', tests: ['web/tests/b.test.ts'] }]
    assert.deepEqual(related(['web/styles.css'], { areas }).tests, [tests[1]])
    assert.deepEqual([related(['web/words.json']).tests, related(['web/empty.json']).placeless], [[tests[3]], []], 'code imports them, so it is known who uses them')
  })
  it('are those that use the changed name, the nearest steps of them that stay within the limit', () => {
    const uses = (name, from) => `import { ${name} } from '${from}'\nit('works', () => { ${name}() })\n`
    const tree = {
      'web/src/day.ts': 'export const first = () => 1\nexport const last = () => 2\n',
      'web/src/week.ts': "import { first } from './day'\nexport const week = () => first()\n",
      'web/src/all.ts': "export * from './day'\n",
      'web/tests/last.test.ts': uses('last', '../src/day'), 'web/tests/first.test.ts': uses('first', '../src/day'),
      ...Object.fromEntries([1, 2, 3].map((n) => [`web/tests/week${n}.test.ts`, uses('week', '../src/week')])),
    }
    const ask = (files, options) => {
      const before = () => files['web/src/day.ts'].replace('1', '0')
      const { tests, hubs } = makeSelector({ config: { verify: verify() }, paths: new Set(Object.keys(files)), read: (p) => files[p], before }).related(step, [{ path: 'web/src/day.ts' }], options)
      return [[...tests.keys()], hubs.length]
    }
    assert.deepEqual(ask(tree), [['web/tests/first.test.ts'], 1], 'with those of the next step they are four')
    assert.equal(ask(tree, { everyUser: true })[0].length, 4, 'a milestone takes them all')
    const through = Object.fromEntries([1, 2, 3, 4].map((n) => [`web/tests/all${n}.test.ts`, uses('first', '../src/all')]))
    assert.deepEqual(ask({ ...tree, ...through }), [['web/tests/first.test.ts'], 1], 'too many use it: of them those that import the file itself')
  })
})
