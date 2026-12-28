// The coverage of a slice whose tests were red: what the red run has measured stays, so that a repair runs only the
// tests it needs and the limit is still judged for all that the slice wrote.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { sampleProject, TOGETHER } from './lib/testing-sample.mjs'

/** A small test runner with related tests: `.fake/tests.json` says what each test covers and which of them fail. */
const RUNNER = `import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
const { covers, fail = [], throws } = JSON.parse(readFileSync(new URL('.fake/tests.json', import.meta.url), 'utf8'))
const args = process.argv.slice(2)
const of = (name) => args.filter((a) => a.startsWith(name)).map((a) => a.slice(name.length))
const files = args.filter((a) => !a.startsWith('-'))
const ran = Object.keys(covers).filter((t) => args.includes('--all') || files.includes(t) || Object.keys(covers[t]).some((s) => files.includes(s)))
appendFileSync(new URL('.fake/calls', import.meta.url), JSON.stringify({ name: 'tests', args: ran }) + '\\n')
const asked = of('--cover=')
const sources = [...new Set(Object.values(covers).flatMap(Object.keys))].filter((s) => args.includes('--all') || asked.includes(s))
const lines = (s) => readFileSync(s, 'utf8').trim().split('\\n').map((_, i) => 'DA:' + (i + 1) + ',' + Number(ran.some((t) => covers[t][s]?.includes(i + 1))))
if (of('--lcov=').length) writeFileSync(of('--lcov=')[0], sources.map((s) => ['SF:' + s, ...lines(s), 'end_of_record', ''].join('\\n')).join(''))
const cases = ran.map((t) => '<testcase classname="' + t + '" name="works">' + (fail.includes(t) ? '<failure message="boom"/>' : '') + '</testcase>')
writeFileSync(of('--report=')[0], '<testsuites><testsuite name="s">' + cases.join('') + '</testsuite></testsuites>')
if (throws) console.log('Unhandled Rejection: boom')
process.exitCode = throws || ran.some((t) => fail.includes(t)) ? 1 : 0
`
const COVERS = { 'tests/a.test.ts': { 'src/a.ts': [1, 2] }, 'tests/b.test.ts': { 'src/b.ts': [1, 2] }, 'tests/c.test.ts': { 'src/b.ts': [3] } }

function project(t, form = '{file}') {
  const p = sampleProject(t, (verify, steps) => {
    verify.notChecked = [{ files: ['.gitignore', '*.mjs'], why: 'they belong to the test' }]
    verify.steps = verify.steps.filter((s) => ['types', 'unit'].includes(s.id))
    const gate = ['node', '{root}/research/delivery/tools/changed-coverage.mjs', '--base', '{base}', '--lcov', '{logs}/{step}/lcov.info', '--limit', '{coverage}', '--', 'node', '{root}/runner.mjs', '--report={report}']
    const lcov = '--lcov={logs}/{step}/lcov.info'
    Object.assign(steps.unit, { command: [...gate, '--all', lcov], scoped: [...gate, form], coverageArgs: ['--cover={source}', lcov], rerun: ['node', '{root}/runner.mjs', '--report={report}', '{test}'] })
  })
  p.repo.write('runner.mjs', RUNNER)
  p.tests = (more = {}) => p.repo.write('.fake/tests.json', { covers: COVERS, ...more })
  p.tests()
  for (const name of ['a', 'b']) p.repo.write(`web/src/${name}.ts`, 'one\ntwo\nthree\n'.slice(0, name === 'a' ? 8 : 14))
  for (const name of ['a', 'b', 'c']) p.repo.write(`web/tests/${name}.test.ts`, 'x\n')
  p.ran = () => p.repo.calls().filter((c) => c.name === 'tests').map((c) => c.args)
  return p
}
const ALL = Object.keys(COVERS)

describe('the coverage of a slice', TOGETHER, () => {
  it('is judged after a repair with what the red run had measured: only the failed test runs again', async (t) => {
    const p = project(t)
    p.tests({ fail: ['tests/c.test.ts'] })
    assert.deepEqual((await p.verify('--check')).last.red, ['unit'])
    assert.deepEqual(p.ran(), [ALL])
    p.tests()
    p.repo.write('web/tests/c.test.ts', 'repaired\n')
    const r = await p.verify('--after-fix')
    assert.deepEqual(p.ran(), [['tests/c.test.ts']])
    assert.equal(r.last.final, true, r.out + r.err)
    assert.match(p.repo.read(`research/delivery/logs/${p.slice}/check/unit.2.log`), /lines 100\.0 % \(5 of 5\)/)
  })

  it('is left as it is by a repair of a test: that test runs, and not those of all the code it loads', async (t) => {
    for (const [form, isRed] of [['{file}', true], ['{file}', false], ['{test}', true], ['{test}', false]]) {
      const p = project(t, form)
      const covers = { ...COVERS, 'tests/c.test.ts': { 'src/a.ts': [1], 'src/b.ts': [3] } }
      p.repo.write('web/tests/a.test.ts', "import '../src/a'\n")
      p.repo.write('web/tests/b.test.ts', "import '../src/b'\n")
      p.repo.write('web/tests/c.test.ts', "import '../src/a'\nimport '../src/b'\n")
      p.tests({ covers, fail: isRed ? ['tests/c.test.ts'] : [] })
      const first = await p.verify('--check')
      assert.deepEqual([first.last.red, p.ran()], [isRed ? ['unit'] : [], [ALL]], first.out + first.err)
      p.tests({ covers })
      p.repo.write('web/tests/c.test.ts', "import '../src/a'\nimport '../src/b' // repaired\n")
      const r = await p.verify('--after-fix')
      assert.deepEqual(p.ran(), [['tests/c.test.ts']], `${form}, ${isRed ? 'red' : 'green'} before`)
      assert.equal(r.last.final, true, r.out + r.err)
    }
  })

  it('asks for the missing test only when nothing but the limit was red', async (t) => {
    const p = project(t)
    const { 'tests/c.test.ts': _c, ...two } = COVERS
    p.tests({ covers: two })
    const red = await p.verify('--check')
    assert.match(String(red.lines.find((l) => l.step === 'unit').failures), /below 90 %/)
    p.ran()
    p.tests()
    p.repo.write('web/tests/c.test.ts', 'written now\n')
    const r = await p.verify('--after-fix')
    assert.deepEqual(p.ran(), [['tests/c.test.ts']])
    assert.equal(r.last.final, true, r.out + r.err)
  })

  it('counts nothing for a file whose text has changed since: its tests run again', async (t) => {
    const p = project(t)
    p.tests({ fail: ['tests/a.test.ts'] })
    await p.verify('--check')
    p.ran()
    const { 'tests/c.test.ts': _c, ...two } = COVERS
    p.tests({ covers: two })
    p.repo.write('web/src/b.ts', 'one\ntwo\n3\n')
    const r = await p.verify('--after-fix')
    assert.deepEqual(p.ran(), [['tests/a.test.ts', 'tests/b.test.ts']])
    assert.deepEqual(r.last.red, ['unit'], 'line 3 has lost its test')
  })

  it('is measured anew when a test is gone: what it had shown counts no longer', async (t) => {
    const p = project(t)
    p.repo.git('add', 'web/tests/c.test.ts')
    p.tests({ fail: ['tests/a.test.ts'] })
    await p.verify('--check')
    p.ran()
    const { 'tests/c.test.ts': _c, ...two } = COVERS
    p.tests({ covers: two })
    p.repo.git('rm', '-q', '-f', 'web/tests/c.test.ts')
    const r = await p.verify('--after-fix')
    assert.deepEqual([p.ran(), r.last.red], [[['tests/a.test.ts', 'tests/b.test.ts']], ['unit']], r.out + r.err)
  })

  it('is measured anew when an error has no test, or a new run begins', async (t) => {
    const p = project(t)
    p.tests({ throws: true })
    await p.verify('--check')
    p.tests()
    p.repo.write('web/tests/c.test.ts', 'repaired\n')
    assert.equal((await p.verify('--after-fix')).last.final, true)
    assert.deepEqual(p.ran(), [ALL, ALL])
    const { 'tests/c.test.ts': _c, ...two } = COVERS
    p.tests({ covers: two })
    assert.deepEqual((await p.verify('--check')).last.red, ['unit'], 'an older run proves nothing for this one')
  })

  it('needs no second whole run at a milestone either', async (t) => {
    const p = project(t)
    const milestone = (...args) => p.repo.run('verify', ['--slice', 'M1', '--full', ...args])
    p.repo.git('rm', '-q', '-r', 'web/src/app', 'web/src/features', 'web/src/lib', 'web/tests/day.test.ts', 'web/tests/team.test.ts')
    p.tests({ fail: ['tests/a.test.ts'] })
    assert.deepEqual((await milestone()).last.red, ['unit'])
    assert.deepEqual(p.ran(), [ALL])
    p.tests()
    p.repo.write('web/tests/a.test.ts', 'repaired\n')
    const r = await milestone('--after-fix')
    assert.deepEqual(p.ran(), [['tests/a.test.ts']])
    assert.equal(r.last.ok, true, r.out + r.err)
    assert.doesNotMatch(String(r.last.notFinal), /coverage/)
  })
})
