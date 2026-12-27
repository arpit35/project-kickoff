// The four kinds of run and what each leaves to the next: a slice's own tests, the checkpoint after every few slices, and
// the milestone, which runs everything once.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { argsOf, names, sampleProject, TOGETHER } from './lib/testing-sample.mjs'

const plain = (args) => args.filter((a) => !a.startsWith('--report'))
const why = (r) => (r.last?.notFinal ?? []).join('\n')
/** The settings of a new project: a slice runs its own tests, and everything in the sample is read by a step or excused. */
const lean = (more = () => {}) => (verify, steps) => {
  verify.sliceTests = 'own'
  verify.notChecked = [{ files: ['.gitignore', 'fake.mjs'], why: 'they belong to the test' }]
  steps.guards.kind = 'guards'
  verify.steps.push({ id: 'crawl', kind: 'parity', cwd: 'web', command: steps.guards.command.with(-1, 'crawl') })
  more(verify, steps)
}
/** A failure in one browser, as the report of a browser suite has it. */
const failure = (file, browser) =>
  `<testsuite name="${file}" hostname="${browser}"><testcase classname="${file}" name="it works"><failure message="boom"/></testcase></testsuite>`
const plan = { milestones: [{ id: 'M0', status: 'done' }, { id: 'M1', status: 'in_progress' }, { id: 'M2', status: 'planned' }] }

describe('a slice that runs its own tests only', TOGETHER, () => {
  it('has them run by the builder as often as the step says, and once by the validator', async (t) => {
    const p = sampleProject(t, lean((_, steps) => delete steps['own-unit'].repeats))
    p.repo.write('web/src/app/shell.ts', '// shared code\n')
    p.repo.write('web/tests/new.test.ts', 'x\n')
    p.repo.write('web/e2e/team.spec.ts', 'y\n')
    const seen = []
    for (const mode of ['--own', '--check']) {
      const r = await p.verify(mode)
      assert.equal(r.last.final, true, r.out + r.err)
      const calls = p.repo.calls()
      seen.push(argsOf(calls, 'own-e2e')[0].at(-1))
      assert.deepEqual(argsOf(calls, 'own-unit').map(plain), [['tests/new.test.ts']], 'tests in one process run once')
      assert.deepEqual(names(calls).filter((n) => ['guards', 'unit', 'api', 'e2e', 'crawl'].includes(n)), [], `${mode} runs no older test`)
    }
    assert.deepEqual(seen, ['--repeat=3', '--repeat=1'])
  })

  it('takes an older test that was named, and says which code only a later run reads', async (t) => {
    const p = sampleProject(t, lean())
    p.repo.write('web/src/lib/day.ts', 'export const day = 2\n')
    p.repo.write('api/app.py', 'x = 2\n')
    const r = await p.verify('--check', '--specs', 'web/tests/day.test.ts')
    assert.equal(r.last.final, true, r.out + r.err)
    assert.deepEqual(argsOf(p.repo.calls(), 'own-unit').map(plain), [['tests/day.test.ts']])
    assert.deepEqual(r.last.readLater, ['api/app.py'])
    const list = await p.verify('--own', '--list-steps')
    assert.deepEqual(list.last.leftToValidator, [])
    assert.deepEqual(list.last.leftToCheckpoint, ['guards', 'unit', 'api', 'e2e'])
    assert.deepEqual(list.last.leftToMilestone, ['crawl'])
    assert.deepEqual([list.last.sliceTests, list.last.readLater], ['own', ['api/app.py']])
    assert.deepEqual(list.last.runs, ['types', 'lint', 'build'])
  })

  it('is not final while a test of its own is left out, because its part has no step for own tests', async (t) => {
    const p = sampleProject(t, lean())
    p.repo.write('api/tests/test_new.py', 'x\n')
    p.repo.write('web/src/lib/day.ts', 'export const day = 2\n')
    const r = await p.verify('--check')
    assert.equal(r.last.final, false)
    assert.match(why(r), /changed the test api\/tests\/test_new\.py, and no step of --check runs it/)
    assert.deepEqual((await p.verify('--check', '--list-steps')).last.ownTestsLeftOut, ['api/tests/test_new.py'])
  })

  it('says when nothing in it was checked, or no test of its own ran', async (t) => {
    const p = sampleProject(t, lean((verify) => verify.notChecked.push({ files: ['web/src/lib/**'], why: 'a trial' })))
    p.repo.write('web/src/lib/day.ts', 'export const day = 2\n')
    const r = await p.verify('--check')
    assert.deepEqual(r.last.codeNotChecked, ['web/src/lib/day.ts'])
    assert.match(String(r.last.hints), /run that by hand, and name it in the report/)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    assert.match(String((await p.verify('--check')).last.hints), /no test of its own ran/)
  })
})

describe('the checkpoint', TOGETHER, () => {
  it('runs every test of every kind in the slices’ browser, for the milestone in work', async (t) => {
    const p = sampleProject(t, lean())
    p.repo.write('research/plan/milestones.json', plan)
    const run = (...args) => p.repo.run('verify', ['--checkpoint', ...args])
    p.repo.fake('e2e', { fail: ['e2e/team.spec.ts'], always: true })
    const r = await run()
    assert.deepEqual([r.code, r.last.slice, r.last.red], [1, 'M1', ['e2e']], r.out + r.err)
    const calls = p.repo.calls()
    assert.deepEqual(names(calls).sort(), ['api', 'build', 'e2e', 'guards', 'lint', 'types', 'unit'])
    assert.deepEqual(argsOf(calls, 'e2e').map(plain), [['--project=one']])
    assert.equal(argsOf(calls, 'unit')[0][0], '--all')
    p.repo.fake('e2e', {})
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    const mended = await run('--after-fix')
    assert.equal(mended.last.final, true, mended.out + mended.err)
    assert.deepEqual(argsOf(p.repo.calls(), 'e2e').map(plain), [['e2e/team.spec.ts', '--project=one']])
    assert.equal(JSON.parse(p.repo.read('research/delivery/logs/M1/summary-checkpoint.json')).final, true)
  })

  it('asks for a milestone when none is in work', async (t) => {
    const p = sampleProject(t, lean())
    const r = await p.repo.run('verify', ['--checkpoint'])
    assert.equal(r.code, 2)
    assert.match(r.err, /--slice M1/)
  })

  it('is not there for a project that has set it to 0: its steps are left to the milestone', async (t) => {
    const p = sampleProject(t, lean((verify) => (verify.checkpointEvery = 0)))
    p.repo.write('web/src/lib/day.ts', 'export const day = 2\n')
    const { last } = await p.verify('--check', '--list-steps')
    assert.deepEqual([last.leftToCheckpoint, last.leftToMilestone], [[], ['guards', 'unit', 'api', 'e2e', 'crawl']])
  })
})

describe('a milestone that runs everything once', TOGETHER, () => {
  const milestone = (p) => (...args) => p.repo.run('verify', ['--slice', 'M1', '--full', ...args])
  const noScanner = (verify) => (verify.steps = verify.steps.filter((s) => s.id !== 'secrets'))

  it('shows every failure the first time: no limit ends its run early', async (t) => {
    const p = sampleProject(t, lean((_, { e2e }) => Object.assign(e2e, { stopAfter: 2, command: [...e2e.command, '--max={stopAfter}'] })))
    for (const [mode, max] of [['--checkpoint', '--max=2'], ['--full', '--max=0']]) {
      const { lines } = await p.verify(mode, '--list-steps')
      assert.ok(lines.find((l) => l.step === 'e2e').commands[0].endsWith(max), `${mode}: ${max}`)
    }
  })

  it('runs a failed test again where it failed; a fix in shared code adds the main flows everywhere, and nothing else', async (t) => {
    const p = sampleProject(t, lean(noScanner))
    p.repo.fake('e2e', { red: true, cases: failure('e2e/team.spec.ts', 'two') })
    const first = await milestone(p)()
    assert.deepEqual(first.last.red, ['e2e'], first.out + first.err)
    p.repo.calls()
    p.repo.fake('e2e', {})
    p.repo.write('web/src/app/shell.ts', '// repaired\n')
    const list = await milestone(p)('--after-fix', '--list-steps')
    assert.deepEqual(list.last.notRunAgain, ['unit: 2 of its 2 test files', 'api: 2 of its 2 test files', 'e2e: 2 of its 4 test files'])
    const r = await milestone(p)('--after-fix')
    assert.equal(r.last.final, true, r.out + r.err)
    const calls = p.repo.calls()
    assert.deepEqual(argsOf(calls, 'e2e').map(plain), [['e2e/team.spec.ts', '--project=two'], ['e2e/main.spec.ts', '--project=one', '--project=two']])
    assert.deepEqual(argsOf(calls, 'unit').map((a) => a[0]), ['related'])
  })

  it('does not run a suite again for a changed dependency or for code that no test is known for', async (t) => {
    const p = sampleProject(t, lean((verify, steps) => {
      noScanner(verify)
      steps.e2e.wholeWhen = ['web/package.json']
    }))
    await milestone(p)()
    p.repo.calls()
    p.repo.write('web/package.json', '{"v":2}\n')
    p.repo.write('api/lonely.py', 'x = 2\n')
    const r = await milestone(p)('--after-fix')
    const calls = p.repo.calls()
    assert.deepEqual(argsOf(calls, 'e2e').map(plain), [['e2e/main.spec.ts', '--project=one', '--project=two']])
    assert.deepEqual(names(calls).filter((n) => ['unit', 'api'].includes(n)), [])
    assert.deepEqual(r.last.noTestKnownFor.sort(), ['api/lonely.py', 'web/package.json'])
  })

  it('measures the coverage at the end when its tests were red in the whole run', async (t) => {
    const p = sampleProject(t, lean(noScanner))
    p.repo.fake('unit', { fail: ['tests/team.test.ts'], always: true })
    await milestone(p)()
    p.repo.calls()
    p.repo.fake('unit', {})
    p.repo.write('web/tests/team.test.ts', '// repaired\n')
    const r = await milestone(p)('--after-fix')
    assert.equal(argsOf(p.repo.calls(), 'unit').some((a) => a.includes('--all')), false)
    assert.match(why(r), /coverage was not measured.*: unit\. .*--steps unit/)
    const last = await milestone(p)('--steps', 'unit')
    assert.deepEqual(argsOf(p.repo.calls(), 'unit').map((a) => a[0]), ['--all'])
    assert.equal(last.last.final, true, last.out)
  })
})
