// What "final: true" may say. Each test here is a way in which a run once called itself finished although something it
// owed had not been checked.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'

import { readRun } from './lib/evidence.mjs'
import { alive } from './lib/spawn.mjs'
import { argsOf, fake, names, sampleProject, TOGETHER } from './lib/testing-sample.mjs'
import { until } from './lib/testing.mjs'

const needsBuild = (_, steps) => (steps.e2e.needs = ['build'])
const why = (r) => (r.last?.notFinal ?? []).join('\n')
const plain = (args) => args.filter((a) => !a.startsWith('--report'))

describe('a step that had to wait', TOGETHER, () => {
  it('runs with --steps as soon as what it waited for is green', async (t) => {
    const p = sampleProject(t, needsBuild)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    p.repo.fake('build', { red: true })
    const r = await p.verify('--check')
    assert.match(why(r), /not run yet: e2e/)
    p.repo.fake('build', {})
    p.repo.calls()
    const again = await p.verify('--steps', 'build')
    assert.deepEqual(names(p.repo.calls()), ['build', 'e2e'])
    assert.equal(again.last.final, true, again.out)
  })

  it('keeps the tests that were named for it', async (t) => {
    const p = sampleProject(t, needsBuild)
    p.repo.write('web/src/features/habits/list.ts', 'export const list = 2\n')
    p.repo.fake('build', { red: true })
    await p.verify('--check', '--specs', 'web/e2e/team.spec.ts')
    p.repo.fake('build', {})
    p.repo.calls()
    p.repo.write('web/src/features/habits/list.ts', 'export const list = 3\n')
    const r = await p.verify('--after-fix')
    assert.equal(r.last.final, true, r.out)
    assert.equal(argsOf(p.repo.calls(), 'e2e')[0].includes('e2e/team.spec.ts'), true)
  })

  it('still owes the first fix when it waited through it', async (t) => {
    const p = sampleProject(t, needsBuild)
    p.repo.write('web/src/features/habits/list.ts', 'export const list = 2\n')
    assert.equal((await p.verify('--check')).last.final, true)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    p.repo.fake('build', { red: true })
    assert.match(why(await p.verify('--after-fix')), /not run yet: e2e/)
    p.repo.fake('build', {})
    p.repo.write('web/src/lib/day.ts', 'export const day = 2\n')
    p.repo.calls()
    const r = await p.verify('--after-fix')
    assert.equal(r.last.final, true, r.out)
    assert.equal(argsOf(p.repo.calls(), 'e2e')[0].includes('e2e/team.spec.ts'), true, 'the first fix changed team.ts')
  })

  it('counts from the tree it ran on, also when a run in between was killed', async (t) => {
    const p = sampleProject(t)
    const bad = 'export const team = "bad"\n'
    p.repo.write('web/src/features/team/team.ts', bad)
    p.repo.fake('unit', { fail: ['src/features/team/team.ts'], always: true })
    assert.equal((await p.verify('--check')).code, 1)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    p.repo.fake('unit', {})
    p.repo.fake('e2e', { hold: true })
    p.repo.calls()
    const { child, done } = p.repo.startTool('verify', ['--slice', p.slice, '--after-fix'])
    await until(() => p.repo.has('.fake/calls') && p.repo.read('.fake/calls').includes('"e2e"'), 'the browser tests')
    assert.equal(p.summary('check').steps.unit.ok, true)
    child.kill('SIGKILL')
    await done
    p.repo.write('.fake/go', '')
    p.repo.write('web/src/features/team/team.ts', bad) // as in the first run, so nothing differs from that one
    p.repo.write('web/src/lib/day.ts', 'export const day = 2\n')
    p.repo.fake('unit', { fail: ['src/features/team/team.ts'] })
    const r = await p.verify('--after-fix')
    assert.deepEqual(r.last.red, ['unit'], r.out)
  })
})

describe('a limit for coverage', TOGETHER, () => {
  it('is measured again over the whole slice after a red run, which measures nothing', async (t) => {
    const p = sampleProject(t)
    p.repo.write('web/src/lib/day.ts', 'export const day = 2\n')
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    p.repo.fake('unit', { fail: ['src/lib/day.ts'] })
    assert.equal((await p.verify('--check')).code, 1)
    p.repo.fake('unit', {})
    p.repo.calls()
    p.repo.write('web/tests/day.test.ts', '// repaired\n')
    const r = await p.verify('--after-fix')
    assert.equal(r.last.final, true, r.out)
    assert.deepEqual(plain(argsOf(p.repo.calls(), 'unit')[0]), ['related', 'src/features/team/team.ts', 'src/lib/day.ts', 'tests/day.test.ts', '--cover=src/features/team/team.ts', '--cover=src/lib/day.ts', '--limit=90'])
  })

  it('counts too for a runner that gets its tests from us', async (t) => {
    const p = sampleProject(t, (_, steps) => (steps.unit.scoped = fake('unit', '{test}', '--report={report}')))
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    await p.verify('--check')
    assert.deepEqual(plain(argsOf(p.repo.calls(), 'unit')[0]), ['tests/team.test.ts', '--cover=src/features/team/team.ts', '--limit=90'])
  })

  it('is not met by code that no test is known for, neither in the slice nor in a fix', async (t) => {
    const p = sampleProject(t, (_, steps) => (steps.unit.scoped = fake('unit', '{test}', '--report={report}')))
    p.repo.write('web/src/lib/new.ts', 'export const x = 1\n')
    assert.match(why(await p.verify('--check')), /coverage was not judged .*: unit/)
    rmSync(join(p.repo.root, 'web/src/lib/new.ts'))
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    assert.equal((await p.verify('--check')).last.final, true)
    p.repo.write('web/src/lib/new.ts', 'export const x = 1\n')
    p.repo.calls()
    const r = await p.verify('--after-fix')
    assert.deepEqual(plain(argsOf(p.repo.calls(), 'unit')[0]), ['tests/team.test.ts', '--cover=src/features/team/team.ts', '--cover=src/lib/new.ts', '--limit=90'])
    assert.deepEqual(r.last.noTestKnownFor, ['web/src/lib/new.ts'])
  })
})

/** A service whose tests can be chosen, and which has no main flows; everything else in the sample is read or excused. */
const service = (verify, steps) => {
  verify.notChecked = [{ files: ['.gitignore', 'fake.mjs'], why: 'they belong to the test' }]
  Object.assign(steps.api, { scoped: fake('api', '{test}', '--report={report}'), wholeWhen: ['api/uv.lock'] })
  Object.assign(steps.guards, { kind: 'guards', tests: ['web/e2e/team.spec.ts'] })
}

describe('a changed file whose tests nobody can tell', TOGETHER, () => {
  it('keeps the run from counting until somebody names them, or says that a search has found none', async (t) => {
    const p = sampleProject(t, service)
    p.repo.write('api/limits.yaml', 'x\n')
    const silent = await p.verify('--check')
    assert.equal(silent.last.final, false)
    assert.match(why(silent), /nobody can tell which older tests use api\/limits\.yaml: name them with --specs/)
    assert.match(silent.last.next, /--after-fix --specs <files, or none>/)
    assert.deepEqual(silent.last.noTestKnownFor, ['api/limits.yaml'])
    assert.deepEqual(argsOf(p.repo.calls(), 'api'), [], 'never all of them')

    const named = await p.verify('--after-fix', '--specs', 'api/tests/test_other.py')
    assert.equal(named.last.final, true, named.out + named.err)
    assert.deepEqual(argsOf(p.repo.calls(), 'api').map(plain), [['tests/test_other.py']])

    p.repo.write('api/uv.lock', 'x\n')
    const next = await p.verify('--after-fix')
    assert.match(why(next), /older tests use api\/uv\.lock:/, 'the first answer holds for the first file only')
    p.repo.calls()
    const none = await p.verify('--after-fix', '--specs', 'none')
    assert.equal(none.last.final, true, none.out + none.err)
    assert.deepEqual(p.repo.calls(), [], 'an answer alone runs nothing again')
    assert.deepEqual(p.summary('check').told.sort(), ['api/limits.yaml', 'api/uv.lock'])
  })
})

describe('an older test that is left out', TOGETHER, () => {
  const [edit, habits] = ['web/e2e/habits-edit.spec.ts', 'web/e2e/habits.spec.ts']
  it('is named with its reason in the last line, also after a repair, until somebody asks for it', async (t) => {
    const p = sampleProject(t, service)
    p.repo.write('web/src/lib/day.ts', 'export const day = 2\n')
    const browser = () => plain(argsOf(p.repo.calls(), 'e2e')[0] ?? [])
    const first = await p.verify('--check', '--leave-out', edit, '--why', 'it shows no day')
    assert.equal(first.last.final, true, first.out + first.err)
    assert.deepEqual(browser(), ['e2e/habits.spec.ts', '--project=one'])
    assert.deepEqual(first.last.testsLeftOut, [{ test: edit, why: 'it shows no day' }])
    p.repo.write('web/src/lib/day.ts', 'export const day = 3\n')
    const fixed = await p.verify('--after-fix')
    assert.deepEqual([browser(), fixed.last.testsLeftOut], [['e2e/habits.spec.ts', '--project=one'], [{ test: edit, why: 'it shows no day' }]])
    const asked = await p.verify('--after-fix', '--specs', edit)
    assert.deepEqual([browser(), asked.last.testsLeftOut], [['e2e/habits-edit.spec.ts', '--project=one'], undefined])
  })

  it('is never one of the slice itself, a guard, a red one, or one that nobody chose', async (t) => {
    const p = sampleProject(t, service)
    p.repo.write('web/src/lib/day.ts', 'export const day = 2\n')
    p.repo.write('web/e2e/main.spec.ts', 'y\n')
    const refused = async (test, words, mode = '--check') => {
      const r = await p.verify(mode, '--leave-out', test, '--why', 'it takes long')
      assert.equal(r.code, 2, test)
      assert.match(r.err, words)
    }
    await refused('web/e2e/main.spec.ts', /own tests/)
    await refused('web/e2e/team.spec.ts', /it is a guard/)
    await refused('web/tests/day.test.ts', /not among the older tests that this run chose/)
    await refused(habits, /--leave-out is for --check/, '--own')
    p.repo.fake('e2e', { fail: ['e2e/habits.spec.ts'] })
    await p.verify('--check')
    p.repo.write('web/src/lib/day.ts', 'export const day = 3\n')
    await refused(habits, /it is red in this run/, '--after-fix')
    for (const args of [['--check', '--leave-out', habits], ['--check', '--why', 'x']]) assert.match((await p.verify(...args)).err, /go together/)
  })
})

describe('tests that did not run', TOGETHER, () => {
  it('are no proof when all of them were skipped, whatever the exit code says', async (t) => {
    const p = sampleProject(t)
    p.repo.write('web/tests/new.test.ts', 'x\n')
    p.repo.fake('own-unit', { none: true })
    const r = await p.verify('--own')
    assert.equal(r.code, 1)
    assert.deepEqual(r.last.red, ['own-unit'])
    assert.match(r.lines.find((l) => l.step === 'own-unit').failures[0], /no test ran: 1 skipped/)
  })

  it('keep a run open when they are a test file of the slice itself', async (t) => {
    const p = sampleProject(t)
    p.repo.write('web/tests/new.test.ts', 'x\n')
    p.repo.write('web/tests/day.test.ts', 'x\n')
    p.repo.fake('own-unit', { cases: '<testcase classname="tests/day.test.ts" name="a"/><testcase classname="tests/new.test.ts" name="b"><skipped/></testcase>' })
    const r = await p.verify('--own')
    assert.match(why(r), /no test ran in web\/tests\/new\.test\.ts/)
    assert.equal(r.code, 1)
    assert.equal(r.last.skippedTests, 3)
  })

  it('keep a run open too when the report has a test of which nobody knows the file', async (t) => {
    const p = sampleProject(t)
    p.repo.write('web/tests/new.test.ts', 'x\n')
    p.repo.fake('own-unit', { cases: '<testcase classname="Some suite" name="a"/><testcase classname="tests/new.test.ts" name="b"><skipped/></testcase>' })
    assert.match(why(await p.verify('--own')), /no test ran in web\/tests\/new\.test\.ts/)
  })

  it('are red when the report has a failure that the exit code hides', async (t) => {
    const p = sampleProject(t)
    p.repo.write('api/app.py', 'x = 2\n')
    p.repo.fake('api', { cases: '<testcase classname="tests.test_app" name="a"><failure message="boom"/></testcase>' })
    assert.deepEqual((await p.verify('--check')).last.red, ['api'])
  })

  it('run all again, as often as asked, when the first run stopped early', async (t) => {
    const p = sampleProject(t)
    p.repo.write('web/tests/new.test.ts', 'x\n')
    p.repo.write('web/tests/day.test.ts', 'x\n')
    p.repo.fake('own-unit', { fail: ['tests/day.test.ts'] })
    await p.verify('--own')
    p.repo.calls()
    p.repo.fake('own-unit', {})
    p.repo.write('web/tests/day.test.ts', 'y\n')
    const r = await p.verify('--after-fix')
    assert.equal(r.last.final, true, r.out)
    assert.deepEqual(argsOf(p.repo.calls(), 'own-unit').map(plain), Array(3).fill(['tests/day.test.ts', 'tests/new.test.ts']))
  })

  it('are not forgotten when their command died without a name beside one that named its failure', async (t) => {
    const p = sampleProject(t, (_, steps) => delete steps.unit.coverageArgs)
    p.repo.write('web/src/lib/day.ts', 'export const day = 2\n')
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    p.repo.fake('unit', { fail: ['tests/day.test.ts'], always: true })
    await p.verify('--check')
    p.repo.calls()
    p.repo.fake('unit', { fail: ['tests/day.test.ts'], codes: [1, 1] }) // the first of the two commands names nothing
    p.repo.write('web/src/features/team/team.ts', 'export const team = 3\n')
    assert.deepEqual((await p.verify('--after-fix')).last.red, ['unit'])
    assert.equal(p.repo.calls().filter((c) => c.name === 'unit').length, 2)
    p.repo.fake('unit', {})
    p.repo.write('web/tests/day.test.ts', '// repaired\n')
    assert.equal((await p.verify('--after-fix')).last.final, true)
    assert.deepEqual(argsOf(p.repo.calls(), 'unit').map(plain), [['related', 'src/features/team/team.ts', 'src/lib/day.ts', 'tests/day.test.ts']])
  })

  it('are named when a fix removed the file that failed', async (t) => {
    const p = sampleProject(t)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    p.repo.fake('e2e', { fail: ['e2e/team.spec.ts'] })
    assert.equal((await p.verify('--check')).code, 1)
    p.repo.fake('e2e', {})
    rmSync(join(p.repo.root, 'web/e2e/team.spec.ts'))
    const r = await p.verify('--after-fix')
    assert.deepEqual(r.last.removedTests, ['web/e2e/team.spec.ts'])
  })

  it('of an older kind run when they are named, and are refused where no step can run them', async (t) => {
    const p = sampleProject(t)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    await p.verify('--check', '--specs', 'api/tests/test_other.py')
    assert.deepEqual(plain(argsOf(p.repo.calls(), 'api')[0] ?? []), ['tests/test_other.py'])
    const own = await p.verify('--own', '--tests', 'api/tests/test_other.py')
    assert.equal(own.code, 2)
    assert.match(own.err, /no step of --own runs api\/tests\/test_other\.py/)
  })
})

describe('a changed file', TOGETHER, () => {
  it('that no step reads keeps the run open, until the settings say why it needs none', async (t) => {
    const p = sampleProject(t)
    p.repo.write('services/pay/main.go', 'package pay {{{\n')
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    const r = await p.verify('--check')
    assert.equal(r.last.final, false)
    assert.equal(r.code, 1)
    assert.match(why(r), /no step reads services\/pay\/main\.go/)
    const list = await p.verify('--check', '--list-steps')
    assert.deepEqual(list.last.readByNoStep, ['services/pay/main.go'])
    const config = JSON.parse(p.repo.read('research/delivery/delivery.config.json'))
    config.verify.notChecked = [{ files: ['services/**'], why: 'a sample that nobody builds' }]
    p.repo.write('research/delivery/delivery.config.json', config)
    assert.equal((await p.verify('--check')).last.final, true)
  })

  it('that is a test keeps the run open when no step runs it, also when one reads its folder', async (t) => {
    const p = sampleProject(t, (verify, steps) => steps.types.inputs.push('shared/**'))
    p.repo.write('shared/graph/tests/graph.test.ts', 'red\n')
    p.repo.write('web/tests/day.test.ts', 'x\n')
    const r = await p.verify('--check')
    assert.equal(r.last.final, false)
    assert.match(why(r), /no step runs the test shared\/graph\/tests\/graph\.test\.ts/)
    assert.doesNotMatch(why(r), /no step that ran reads/)
    assert.deepEqual((await p.verify('--check', '--list-steps')).last.testsOfNoStep, ['shared/graph/tests/graph.test.ts'])
  })

  it('in shared code is named when there is no main flow to test it', async (t) => {
    const p = sampleProject(t, (verify) => (verify.mainFlows = []))
    p.repo.write('web/src/app/shell.ts', '// 2\n')
    const r = await p.verify('--check')
    assert.deepEqual(r.last.noTestKnownFor, ['web/src/app/shell.ts'])
    assert.match(String(r.last.hints), /mainFlows is empty/)
  })

  it('that is a document or a record is no missing test', async (t) => {
    const p = sampleProject(t)
    p.repo.write('web/README.md', 'x\n')
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    const r = await p.verify('--check')
    assert.equal(r.last.noTestKnownFor, undefined)
    assert.equal(r.last.final, true, r.out)
  })

  it('that is a submodule goes to no command', async (t) => {
    const p = sampleProject(t)
    mkdirSync(join(p.repo.root, 'web/part.ts'))
    p.repo.git('update-index', '--add', '--cacheinfo', `160000,${p.repo.git('rev-parse', 'HEAD')},web/part.ts`)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    const r = await p.verify('--check')
    assert.equal(r.code, 0, r.out + r.err)
    assert.deepEqual(argsOf(p.repo.calls(), 'lint'), [['src/features/team/team.ts']])
    assert.deepEqual(p.summary('check').steps.lint.leftOut, ['web/part.ts'])
  })
})

describe('what a run says at its end', TOGETHER, () => {
  it('holds for the records while only the coordinator\'s files change', async (t) => {
    const runRecords = ['research/delivery/logs/**']
    const p = sampleProject(t, (verify) => (verify.records = runRecords))
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    assert.equal((await p.verify('--check')).last.final, true)
    const problems = () => readRun(p.repo.root, p.slice, 'check', { runRecords }).problems.join()
    p.repo.write('research/plan/slices.json', { slices: [] })
    assert.equal(problems(), '')
    p.repo.write('web/src/features/team/team.ts', 'export const team = 3\n')
    assert.match(problems(), /files changed since the run: web\/src\/features\/team\/team\.ts$/)
  })

  it('names what is not installed and what is not set up yet', async (t) => {
    const p = sampleProject(t)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    const r = await p.verify('--check')
    assert.deepEqual([r.last.final, r.last.notInstalled, r.last.notSetUp], [true, ['no-such-scanner-here'], ['site']])
  })

  it('offers only the way on that works after a file changed', async (t) => {
    const p = sampleProject(t)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    p.repo.fake('build', { write: 'web/src/features/habits/list.ts' })
    assert.deepEqual(Object.keys((await p.verify('--check')).last.next), ['afterAFix'])
  })

  it('does not wait for ever for a server that a command left behind, and ends it', async (t) => {
    const p = sampleProject(t)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    p.repo.fake('types', { stays: true })
    const r = await p.verify('--check')
    assert.match(r.lines.find((l) => l.step === 'types').leftBehind, /still running; that was ended too/)
    assert.equal(r.last.final, true, r.out)
    await until(() => !alive(Number(p.repo.read('.fake/child'))), 'the end of the server')
  })

  // Windows still finds it by its parent.
  it('says so when it cannot end what was left behind', { skip: process.platform === 'win32' }, async (t) => {
    const p = sampleProject(t)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    p.repo.fake('types', { stays: 'alone' }) // in a process group of its own, as a server in the background makes itself one
    const r = await p.verify('--check')
    const left = Number(p.repo.read('.fake/child'))
    try {
      assert.match(r.lines.find((l) => l.step === 'types').leftBehind, /could not be ended and runs on/)
      assert.equal(r.last.final, true, r.out)
      assert.equal(alive(left), true)
    } finally {
      process.kill(left)
      await until(() => !alive(left), 'its end')
    }
  })

  it('leaves the logs of a red run alone when a step runs by itself on another tree', async (t) => {
    const p = sampleProject(t)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    p.repo.fake('e2e', { red: true })
    await p.verify('--check')
    p.repo.write('web/src/features/team/team.ts', 'export const team = 3\n')
    const r = await p.verify('--steps', 'types')
    assert.match(why(r), /only the steps you named/)
    assert.equal(existsSync(p.summary('check').steps.e2e.log), true)
  })
})

describe('the settings and the start of a run', TOGETHER, () => {
  it('prove nothing for a slice that is committed and whose first commit nobody named', async (t) => {
    const p = sampleProject(t)
    const base = p.repo.git('rev-parse', 'HEAD')
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    p.repo.commit('S-001: validation pending')
    p.repo.write('research/notes.md', 'a record is no change of the slice\n')
    assert.match(why(await p.verify('--check')), /nothing has changed since [0-9a-f]{12} \(HEAD.*--base/)
    assert.equal((await p.verify('--check', '--base', base)).last.final, true)
  })

  it('do not take a slice without the commit its brief begins at', async (t) => {
    const p = sampleProject(t)
    p.repo.write('research/delivery/briefs/S-001-validator.md', 'Base: `abcdef1234`\n')
    const r = await p.verify('--check')
    assert.equal(r.code, 2)
    assert.match(r.err, /briefs\/S-001-validator\.md names base abcdef1234, which this clone does not have/)
  })

  it('refuse a project inside a bigger repository', async (t) => {
    const p = sampleProject(t)
    const top = join(p.repo.root, 'part')
    mkdirSync(top)
    for (const f of ['research', 'fake.mjs']) p.repo.git('mv', f, `part/${f}`)
    const r = await p.repo.run('verify', ['--slice', 'S-001', '--check'], { cwd: top })
    assert.equal(r.code, 2)
    assert.match(r.err, /inside a bigger git repository/)
  })

  it('do not take the number of another program for a run that is going on', async (t) => {
    const p = sampleProject(t)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    await p.verify('--check')
    const state = p.summary('check')
    Object.assign(state.run, { status: 'running', pid: process.pid, born: 1_000 })
    p.repo.write(`research/delivery/logs/${p.slice}/summary-check.json`, state)
    const r = await p.verify('--check')
    assert.equal(r.code, 0, r.err)
  })

  it('install again when the lockfile is not the one of the last install', async (t) => {
    const p = sampleProject(t, (verify) =>
      verify.steps.push({ id: 'install', kind: 'static', cwd: 'web', inputs: ['web/package.json'], runIfMissing: 'web/node_modules', command: fake('install') }))
    p.repo.write('.gitignore', '.fake/\nresearch/delivery/logs/\nnode_modules/\n')
    p.repo.write('web/node_modules/x', '')
    p.repo.commit()
    let n = 1
    const ran = async () => {
      p.repo.write('web/src/features/team/team.ts', `export const team = ${n++}0\n`)
      await p.verify('--check')
      return names(p.repo.calls()).includes('install')
    }
    assert.equal(await ran(), true, 'nobody knows what the folder was made from')
    assert.equal(await ran(), false)
    p.repo.write('web/package.json', '{"merged":1}\n')
    p.repo.commit('from the other lane') // so it is no change of the slice
    assert.equal(await ran(), true)
  })
})
