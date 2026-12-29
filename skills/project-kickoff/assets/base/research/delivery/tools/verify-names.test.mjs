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
