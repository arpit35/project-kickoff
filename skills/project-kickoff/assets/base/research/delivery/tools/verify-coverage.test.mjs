// The coverage of a slice whose tests were red: what the red run has measured stays, so that a repair runs only the
// tests it needs and the limit is still judged for all that the slice wrote.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { fake, sampleProject, TOGETHER } from './lib/testing-sample.mjs'

/** A small test runner with related tests: `.fake/tests.json` says what each test covers, which fail, and which lines count. */
const RUNNER = `import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
const { covers, fail = [], throws, uncounted = {} } = JSON.parse(readFileSync(new URL('.fake/tests.json', import.meta.url), 'utf8'))
const args = process.argv.slice(2)
const of = (name) => args.filter((a) => a.startsWith(name)).map((a) => a.slice(name.length))
const files = args.filter((a) => !a.startsWith('-'))
const ran = Object.keys(covers).filter((t) => args.includes('--all') || files.includes(t) || Object.keys(covers[t]).some((s) => files.includes(s)))
appendFileSync(new URL('.fake/calls', import.meta.url), JSON.stringify({ name: 'tests', args: ran }) + '\\n')
const asked = of('--cover=')
const sources = [...new Set(Object.values(covers).flatMap(Object.keys))].filter((s) => args.includes('--all') || asked.includes(s))
const lines = (s) => readFileSync(s, 'utf8').trim().split('\\n').map((_, i) => i + 1).filter((n) => !uncounted[s]?.includes(n)).map((n) => 'DA:' + n + ',' + Number(ran.some((t) => covers[t][s]?.includes(n))))
if (of('--lcov=').length) writeFileSync(of('--lcov=')[0], sources.map((s) => ['SF:' + s, ...lines(s), 'end_of_record', ''].join('\\n')).join(''))
const cases = ran.map((t) => '<testcase classname="' + t + '" name="works">' + (fail.includes(t) ? '<failure message="boom"/>' : '') + '</testcase>')
writeFileSync(of('--report=')[0], '<testsuites><testsuite name="s">' + cases.join('') + '</testsuite></testsuites>')
if (throws) console.log('Unhandled Rejection: boom')
process.exitCode = throws || ran.some((t) => fail.includes(t)) ? 1 : 0
`
const COVERS = { 'tests/a.test.ts': { 'src/a.ts': [1, 2] }, 'tests/b.test.ts': { 'src/b.ts': [1, 2] }, 'tests/c.test.ts': { 'src/b.ts': [3] } }

function project(t, form = '{file}', change = () => {}) {
  const p = sampleProject(t, (verify, steps) => {
    verify.notChecked = [{ files: ['.gitignore', '*.mjs'], why: 'they belong to the test' }]
    verify.steps = verify.steps.filter((s) => ['types', 'unit'].includes(s.id))
    const gate = ['node', '{root}/research/delivery/tools/changed-coverage.mjs', '--base', '{base}', '--lcov', '{logs}/{step}/lcov.info', '--limit', '{coverage}', '--', 'node', '{root}/runner.mjs', '--report={report}']
    const lcov = '--lcov={logs}/{step}/lcov.info'
    Object.assign(steps.unit, { command: [...gate, '--all', lcov], scoped: [...gate, form], coverageArgs: ['--cover={source}', lcov], rerun: ['node', '{root}/runner.mjs', '--report={report}', '{test}'] })
    change(verify, steps)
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
/** The runs of a milestone, in a project that has nothing but these files. */
const alone = (p) => {
  p.repo.git('rm', '-q', '-r', 'web/src/app', 'web/src/features', 'web/src/lib', 'web/tests/day.test.ts', 'web/tests/team.test.ts')
  return (...args) => p.repo.run('verify', ['--slice', 'M1', '--full', ...args])
}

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

  // Its lines were counted by other rules: some that no longer count would stay in the figure, or new ones stay out of it.
  it('is measured anew, with the slice’s tests, when a file changed that says what counts', async (t) => {
    const { 'tests/c.test.ts': _c, ...two } = COVERS
    const line3 = { 'src/b.ts': [3] }
    for (const form of ['{file}', '{test}']) {
      const p = project(t, form)
      for (const name of ['a', 'b']) p.repo.write(`web/tests/${name}.test.ts`, `import '../src/${name}'\n`)
      p.tests({ covers: two, fail: ['tests/a.test.ts'] })
      await p.verify('--check')
      p.ran()
      p.tests({ covers: two, uncounted: line3 })
      p.repo.write('web/package.json', '{"leftOut":["line 3"]}\n')
      const green = await p.verify('--after-fix')
      assert.deepEqual([p.ran(), green.last.red], [[Object.keys(two)], []], green.out + green.err)

      p.tests({ covers: two })
      p.repo.write('web/package.json', '{"leftOut":[]}\n')
      const red = await p.verify('--after-fix')
      assert.deepEqual([p.ran(), red.last.red], [[Object.keys(two)], ['unit']], 'green figures of before hide nothing')
    }
  })

  it('stays open at a milestone after such a change, until all of its tests have measured once more', async (t) => {
    const { 'tests/c.test.ts': _c, ...two } = COVERS
    const p = project(t, '{file}', (_, { unit }) => (unit.coverageSettings = ['web/cover.config']))
    const milestone = alone(p)
    p.repo.write('web/cover.config', 'no line 3\n')
    p.tests({ covers: two, uncounted: { 'src/b.ts': [3] } })
    assert.equal((await milestone()).last.ok, true)
    p.ran()
    p.repo.write('web/package.json', '{"v":2}\n')
    assert.doesNotMatch(String((await milestone('--after-fix')).last.notFinal), /coverage/, 'what does not say what counts leaves the figures alone')

    p.tests({ covers: two })
    p.repo.write('web/cover.config', 'every line\n')
    const kept = await milestone('--after-fix')
    assert.deepEqual(p.ran(), [])
    assert.match(String(kept.last.notFinal), /coverage .*: unit\. .*--steps unit/, kept.out + kept.err)
    p.repo.write('web/src/a.ts', 'one\n2\n')
    const fixed = await milestone('--after-fix')
    assert.deepEqual(p.ran(), [['tests/a.test.ts']])
    assert.match(String(fixed.last.notFinal), /coverage .*: unit\. .*--steps unit/, 'a later repair does not close it')
    const last = await milestone('--steps', 'unit')
    assert.deepEqual([p.ran(), last.last.red], [[Object.keys(two)], ['unit']], last.out + last.err)
  })

  it('is not put together from two counts when tests were red as well: they run again, and the figures wait', async (t) => {
    const p = project(t)
    const milestone = alone(p)
    p.tests({ fail: ['tests/a.test.ts'] })
    await milestone()
    p.ran()
    p.tests()
    p.repo.write('web/tests/a.test.ts', 'repaired\n')
    p.repo.write('web/package.json', '{"leftOut":[]}\n')
    const r = await milestone('--after-fix')
    assert.deepEqual([p.ran(), r.last.red], [[['tests/a.test.ts']], []], r.out + r.err)
    assert.match(String(r.last.notFinal), /--steps unit/)
    assert.doesNotMatch(String((await milestone('--steps', 'unit')).last.notFinal), /coverage/)
  })

  it('is judged again by a step that only reads what another has measured', async (t) => {
    const p = project(t, '{file}', (verify, { unit }) => {
      unit.coverageSettings = ['web/cover.config']
      verify.steps.push({ id: 'figures', kind: 'unit', cwd: 'web', command: fake('figures'), inputs: ['web/src/**'], needs: ['unit'], coverageSettings: ['web/cover.config'] })
    })
    const figures = () => p.repo.calls().filter((c) => c.name === 'figures').length
    p.repo.write('web/cover.config', 'x\n')
    await p.verify('--check')
    assert.equal(figures(), 1)
    p.repo.write('web/package.json', '{"v":2}\n')
    await p.verify('--after-fix')
    assert.equal(figures(), 0)
    p.repo.write('web/cover.config', 'y\n')
    const r = await p.verify('--after-fix')
    assert.equal(figures(), 1, r.out + r.err)
  })

  it('needs no second whole run at a milestone either', async (t) => {
    const p = project(t)
    const milestone = alone(p)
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
