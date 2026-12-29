// verify.mjs chooses the older tests by the name that changed: in a slice, after a repair, and for a file nobody can split.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { argsOf, fake, names, sampleProject, TOGETHER } from './lib/testing-sample.mjs'

const APP = 'LIMIT = 5\n\n\ndef save(x):\n    return x\n\n\ndef load(x):\n    return x + LIMIT\n'
/** The sample with a service of two functions, a test of each, and a step that takes single test files. */
function withService(t, change = () => {}) {
  const p = sampleProject(t, (verify, steps) => {
    steps.api.scoped = fake('api', '{test}', '--report={report}')
    verify.notChecked = [{ files: ['.gitignore', 'fake.mjs'], why: 'they belong to the test' }]
    change(verify, steps)
  })
  p.repo.write('api/app.py', APP)
  p.repo.write('api/tests/test_save.py', 'from app import save\n\n\ndef test_save():\n    save(1)\n')
  p.repo.write('api/tests/test_load.py', 'import app\n\n\ndef test_load():\n    app.load(1)\n')
  p.repo.commit('a service')
  return { ...p, asked: () => argsOf(p.repo.calls(), 'api').flat().filter((a) => a.startsWith('tests/')) }
}

describe('the older tests of a change', TOGETHER, () => {
  it('are those that use the function, and not the others of its file', async (t) => {
    const p = withService(t)
    p.repo.write('api/app.py', APP.replace('return x\n', 'return int(x)\n'))
    const r = await p.verify('--check')
    assert.equal(r.last.final, true, r.out + r.err)
    assert.deepEqual(p.asked().sort(), ['tests/test_app.py', 'tests/test_save.py'], 'test_app.py imports it for its effect')
    const listed = await p.verify('--check', '--list-steps')
    assert.equal(listed.lines.find((l) => l.step === 'api').tests['api/tests/test_save.py'], 'uses save of api/app.py')
  })
  it('are none for a comment, and the run is final without a question', async (t) => {
    const p = withService(t, (verify, { api }) => (api.coverageArgs = ['--cover={source}'], api.sources = ['api/*.py']))
    p.repo.write('api/app.py', `# The service.\n${APP}`)
    p.repo.write('web/src/app/shell.ts', "// Shared by all.\nimport { list } from '@/features/habits/list'\n")
    const r = await p.verify('--check')
    assert.equal(r.last.final, true, r.out + r.err)
    assert.deepEqual(names(p.repo.calls()).filter((n) => ['api', 'e2e'].includes(n)), [], 'not even the main flows, for shared code')
    assert.equal(r.last.noTestKnownFor, undefined)
  })
  it('are found the same way for a repair, from the text that the run before it has kept', async (t) => {
    const p = withService(t)
    p.repo.write('api/app.py', APP.replace('return x\n', 'return int(x)\n'))
    await p.verify('--check')
    p.asked()
    p.repo.write('api/app.py', APP.replace('return x\n', 'return int(x)\n').replace('LIMIT = 5', 'LIMIT = 6'))
    const r = await p.verify('--after-fix')
    assert.equal(r.last.final, true, r.out + r.err)
    assert.deepEqual(p.asked().sort(), ['tests/test_app.py', 'tests/test_load.py'])
  })
  it('are all that import the file when it cannot be split, and when the project wants it so', async (t) => {
    const all = ['tests/test_app.py', 'tests/test_load.py', 'tests/test_save.py']
    const p = withService(t)
    p.repo.write('api/app.py', `${APP}x = (\n`)
    await p.verify('--check')
    assert.deepEqual(p.asked().sort(), all)
    const other = withService(t, (verify) => (verify.chooseBy = 'file'))
    other.repo.write('api/app.py', APP.replace('return x\n', 'return int(x)\n'))
    await other.verify('--check')
    assert.deepEqual(other.asked().sort(), all)
  })
})

describe('a test file that opens the whole app', TOGETHER, () => {
  /** The sample with one more browser test, which every feature reaches, and what each run told it. */
  function withScreens(t, change = () => {}) {
    const p = sampleProject(t, (verify, { e2e }) => {
      e2e.env = { REACHED: '{reached}' }
      verify.areas.push({ code: 'web/src/{features,lib}/**', tests: ['web/e2e/layout.spec.ts'] })
      verify.notChecked = [{ files: ['.gitignore', 'fake.mjs'], why: 'they belong to the test' }]
      change(verify)
    })
    p.repo.write('web/e2e/screens.ts', "export const SCREENS = [{ name: 'Team' }]\n")
    p.repo.write('web/e2e/layout.spec.ts', "import { SCREENS } from './screens'\nSCREENS.map(String)\n")
    p.repo.write('web/src/pages/team.ts', "import { team } from '../features/team/team'\nexport const page = () => team\n")
    p.repo.commit('screens')
    const told = async (...args) => {
      const r = await p.verify(...args)
      return { ...r, reached: p.repo.calls().find((c) => c.name === 'e2e')?.reached }
    }
    return { ...p, told }
  }
  it('is told which files the change reaches', async (t) => {
    const p = withScreens(t)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    p.repo.write('web/e2e/screens.ts', "export const SCREENS = [{ name: 'Team' }, { name: 'Habits' }]\n")
    const { reached } = await p.told('--check')
    const [screens, team] = reached.changes
    assert.deepEqual([screens.path, screens.was, screens.reaches.includes('web/e2e/layout.spec.ts')], ['web/e2e/screens.ts', "export const SCREENS = [{ name: 'Team' }]\n", true])
    assert.deepEqual([team.path, team.was, team.reaches], ['web/src/features/team/team.ts', undefined, ['web/src/features/team/team.ts', 'web/src/pages/team.ts', 'web/tests/team.test.ts']])
    assert.deepEqual(reached.whole, [])
    assert.equal(p.summary('check').run.plans.e2e.reached, true, 'the texts are in a file of their own, not in the record')
  })
  it('and that all of it counts for shared code, for a file that nobody follows, and for a test that was named, is new, or failed', async (t) => {
    const p = withScreens(t, (verify) => verify.areas.push({ code: 'web/theme.css', tests: ['web/e2e/layout.spec.ts'] }))
    p.repo.write('web/theme.css', 'b {}\n')
    p.repo.write('web/src/app/shell.ts', 'export const shell = 1\n')
    p.repo.write('web/e2e/new.spec.ts', 'x\n')
    const { reached } = await p.told('--check', '--specs', 'web/e2e/layout.spec.ts')
    assert.deepEqual(reached.changes.map((c) => [c.path, c.reaches]), [['web/src/app/shell.ts', null], ['web/theme.css', null]])
    assert.deepEqual(reached.whole, ['web/e2e/layout.spec.ts', 'web/e2e/main.spec.ts', 'web/e2e/new.spec.ts'])
  })
  it('a repair is told of what it changed, and the test that failed runs whole', async (t) => {
    const p = withScreens(t)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    p.repo.fake('e2e', { fail: ['e2e/team.spec.ts'] })
    await p.told('--check')
    p.repo.fake('e2e', {})
    p.repo.write('web/src/lib/day.ts', 'export const day = 2\n')
    const { reached } = await p.told('--after-fix')
    assert.deepEqual([reached.whole, reached.changes.map((c) => c.path)], [['web/e2e/team.spec.ts'], ['web/src/lib/day.ts']])
  })
  it('is told nothing at a milestone, where everything runs', async (t) => {
    const p = withScreens(t)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    const { reached } = await p.told('--full', '--steps', 'e2e')
    assert.equal(reached, '')
  })
})
