// The kinds of run and what each leaves to the next: a slice's own tests and those of what it changed, the checkpoint that
// a project can turn on, and the milestone, which runs everything once.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { describe, it } from 'node:test'

import { argsOf, fake, names, sampleProject, TOGETHER } from './lib/testing-sample.mjs'

const plain = (args) => args.filter((a) => !a.startsWith('--report'))
const why = (r) => (r.last?.notFinal ?? []).join('\n')
/** A project whose slices run their own tests only. Everything in the sample is read by a step or excused. */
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

describe('the tests that hold lists to the code', TOGETHER, () => {
  it('run before every longer step, in the builder’s check as in the validator’s, and again after a repair', async (t) => {
    const p = sampleProject(t, (verify, steps) => (steps.guards.kind = 'guards'))
    p.repo.write('web/src/lib/day.ts', 'export const day = 2\n')
    for (const mode of ['--own', '--check']) {
      const r = await p.verify(mode, '--specs', 'web/tests/day.test.ts')
      const ran = names(p.repo.calls())
      const longer = ran.findIndex((n) => ['own-unit', 'unit', 'build'].includes(n))
      assert.ok(ran.includes('guards') && ran.indexOf('guards') < longer, `${mode}: ${ran.join()} ${r.err}`)
    }
    p.repo.write('web/src/lib/day.ts', 'export const day = 3\n')
    assert.equal((await p.verify('--check', '--after-fix')).code, 0)
    assert.ok(names(p.repo.calls()).includes('guards'))
  })
})

describe('a slice that runs its own tests only', TOGETHER, () => {
  it('has them run by the builder as often as the step says, and once by the validator', async (t) => {
    const p = sampleProject(t, lean((_, steps) => (steps['own-unit'].repeats = 1)))
    p.repo.write('web/src/app/shell.ts', '// shared code\n')
    p.repo.write('web/tests/new.test.ts', 'x\n')
    p.repo.write('web/e2e/team.spec.ts', 'y\n')
    const seen = []
    for (const mode of ['--own', '--check']) {
      const r = await p.verify(mode)
      assert.equal(r.last.final, true, r.out + r.err)
      const calls = p.repo.calls()
      seen.push(argsOf(calls, 'own-e2e')[0].at(-1))
      assert.deepEqual(argsOf(calls, 'own-unit').map(plain), [['tests/new.test.ts']], 'the step says once')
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
    assert.deepEqual([last.leftToCheckpoint, last.leftToMilestone], [undefined, ['guards', 'unit', 'api', 'e2e', 'crawl']])
    assert.doesNotMatch((await p.repo.run('verify', ['--help'])).out, /checkpoint/i)
    const more = [[], ['--slice', 'M1'], ['--slice', 'M1', '--list-steps'], ['--slice', 'M1', '--after-fix']]
    for (const words of more) {
      const r = await p.repo.run('verify', ['--checkpoint', ...words])
      assert.equal(r.code, 2, r.out)
      assert.match(r.err, /this project has no checkpoints: verify\.checkpointEvery is 0\. The milestone's pass is the first run of everything/)
    }
    assert.deepEqual(p.repo.calls(), [])
  })

  it('is in the help and in the list of who runs what where the project has it', async (t) => {
    const p = sampleProject(t, lean())
    p.repo.write('web/src/lib/day.ts', 'export const day = 2\n')
    assert.match((await p.repo.run('verify', ['--help'])).out, /--checkpoint {2,}every test/)
    assert.deepEqual((await p.verify('--check', '--list-steps')).last.leftToCheckpoint, ['guards', 'unit', 'api', 'e2e'])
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

  it('runs a failed test no more at a size that the project has given up since, and says which are gone and which nobody has run', async (t) => {
    const testMatrix = (...sizes) => ({ browsers: ['web'], viewports: sizes.map((name) => ({ name })) })
    const sized = (p, ...sizes) => {
      const config = JSON.parse(p.repo.read('research/delivery/delivery.config.json'))
      p.repo.write('research/delivery/delivery.config.json', { ...config, plan: { testMatrix: testMatrix(...sizes) } })
    }
    const p = sampleProject(t, lean((verify, { e2e }) => {
      noScanner(verify)
      e2e.browsers = { slice: ['web-phone'], full: ['*'] }
    }))
    sized(p, 'phone', 'tablet', 'desktop')
    p.repo.fake('e2e', { red: true, cases: failure('e2e/team.spec.ts', 'web-phone') + failure('e2e/team.spec.ts', 'web-tablet') + failure('e2e/habits.spec.ts', 'web-tablet') })
    assert.deepEqual((await milestone(p)()).last.red, ['e2e'])
    p.repo.calls()
    p.repo.fake('e2e', {})
    sized(p, 'phone', 'desktop', 'wide')
    p.repo.write('web/e2e/team.spec.ts', '// repaired\n')
    const r = await milestone(p)('--after-fix')
    assert.deepEqual(argsOf(p.repo.calls(), 'e2e').map(plain), [['e2e/habits.spec.ts', 'e2e/team.spec.ts', '--project=web-phone']], r.out + r.err)
    assert.deepEqual([r.last.goneCells, r.last.newCells], [['web-tablet'], ['web-wide']])
    const { goneCells } = JSON.parse(p.repo.read('research/delivery/logs/M1/summary-full.json'))
    assert.deepEqual(goneCells, ['web-tablet'], 'it stays in the record')
  })

  it('runs a test in every browser when it had failed only at a size that is gone', async (t) => {
    const p = sampleProject(t, lean((verify, { e2e }) => {
      noScanner(verify)
      e2e.browsers = { slice: ['web-phone'], full: ['web-*'] }
    }))
    const sized = (...sizes) => {
      const config = JSON.parse(p.repo.read('research/delivery/delivery.config.json'))
      p.repo.write('research/delivery/delivery.config.json', { ...config, plan: { testMatrix: { browsers: ['web'], viewports: sizes.map((name) => ({ name })) } } })
    }
    sized('phone', 'tablet')
    p.repo.fake('e2e', { red: true, cases: failure('e2e/team.spec.ts', 'web-tablet') })
    await milestone(p)()
    p.repo.calls()
    p.repo.fake('e2e', {})
    sized('phone')
    p.repo.write('web/e2e/team.spec.ts', '// repaired\n')
    await milestone(p)('--after-fix')
    assert.deepEqual(argsOf(p.repo.calls(), 'e2e').map(plain), [['e2e/team.spec.ts', '--project=web-*']])
  })

  it('keeps what each of two calls has left behind, and counts both', async (t) => {
    // Empties its folder when it starts, as Playwright does. Every test fails while .fake/bad is there.
    const BROWSERS = `import { appendFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
const at = (name) => new URL('.fake/' + name, import.meta.url)
const of = (word) => process.argv.slice(2).filter((a) => a.startsWith(word)).map((a) => a.slice(word.length))
const [folder, report, projects, tests] = [of('--output=')[0], of('--report=')[0], of('--project='), process.argv.slice(2).filter((a) => !a.startsWith('--'))]
appendFileSync(at('calls'), JSON.stringify({ name: 'browsers', args: [folder, report, ...tests] }) + '\\n')
rmSync(folder, { recursive: true, force: true })
mkdirSync(folder, { recursive: true })
const bad = existsSync(at('bad'))
if (bad) writeFileSync(folder + '/trace.txt', tests.join())
const cases = (host) => tests.map((t) => '<testcase classname="' + t + '" name="it works">' + (bad ? '<failure message="boom"/>' : '') + '</testcase>').join('')
writeFileSync(report, '<testsuites>' + projects.map((host) => '<testsuite name="s" hostname="' + host + '">' + cases(host) + '</testsuite>').join('') + '</testsuites>')
process.exitCode = bad ? 1 : 0
`
    const p = sampleProject(t, lean((verify, { e2e }) => {
      noScanner(verify)
      verify.notChecked = [{ files: ['.gitignore', '*.mjs'], why: 'they belong to the test' }]
      e2e.scoped = ['node', '{root}/browsers.mjs', '{test}', '--project={browser}', '--output={logs}/{step}', '--report={report}']
    }))
    p.repo.write('browsers.mjs', BROWSERS)
    p.repo.fake('e2e', { red: true, cases: failure('e2e/team.spec.ts', 'two') })
    await milestone(p)()
    p.repo.calls()
    p.repo.write('.fake/bad', '')
    p.repo.write('web/src/app/shell.ts', '// a first repair\n')
    const r = await milestone(p)('--after-fix')
    const calls = argsOf(p.repo.calls(), 'browsers')
    assert.deepEqual(calls.map((c) => c.slice(2)), [['e2e/team.spec.ts'], ['e2e/main.spec.ts']], r.out + r.err)
    for (const [folder, report, test] of calls)
      assert.deepEqual([readFileSync(`${folder}/trace.txt`, 'utf8'), readFileSync(report, 'utf8').includes(test)], [test, true])
    const { tests, failedFiles } = JSON.parse(p.repo.read('research/delivery/logs/M1/summary-full.json')).steps.e2e
    assert.deepEqual([tests, failedFiles.sort()], [{ ran: 3, skipped: 0, failed: 3 }, ['web/e2e/main.spec.ts', 'web/e2e/team.spec.ts']])

    rmSync(`${p.repo.root}/.fake/bad`)
    p.repo.write('web/src/app/shell.ts', '// repaired\n')
    const mended = await milestone(p)('--after-fix')
    assert.equal(mended.last.final, true, mended.out + mended.err)
    assert.deepEqual(argsOf(p.repo.calls(), 'browsers').map((c) => c.slice(2)), [['e2e/main.spec.ts', 'e2e/team.spec.ts']])
    assert.deepEqual(calls.map(([folder, report]) => [existsSync(`${folder}/trace.txt`), existsSync(report)]), [[false, true], [false, false]], 'nothing of an older call looks like one of this')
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
    assert.match(why(r), /coverage is still to be measured.*: unit\. .*--steps unit/)
    const last = await milestone(p)('--steps', 'unit')
    assert.deepEqual(argsOf(p.repo.calls(), 'unit').map((a) => a[0]), ['--all'])
    assert.equal(last.last.final, true, last.out)
  })
})

describe('a slice that also runs the tests of the code that uses its files', TOGETHER, () => {
  /** The sample with a service whose tests can be chosen, a guard, and one step for the pictures of the browser tests. */
  const reached = (more = () => {}) => (verify, steps) => {
    verify.notChecked = [{ files: ['.gitignore', 'fake.mjs'], why: 'they belong to the test' }]
    steps.guards.kind = 'guards'
    Object.assign(steps.api, { scoped: fake('api', '{test}', '--report={report}'), wholeWhen: ['api/uv.lock'] })
    verify.steps.push(
      { id: 'own-pictures', kind: 'e2e-own', repeats: 1, cwd: 'web', scoped: fake('own-pictures', '{testPattern}'), tests: ['web/e2e/*.visual.ts'], golden: ['web/e2e/pictures/**'] },
      { id: 'pictures', kind: 'e2e', cwd: 'web', command: fake('pictures'), tests: ['web/e2e/*.visual.ts'], inputs: ['web/**'] },
    )
    more(verify, steps)
  }

  it('leaves them to the validator, who runs each test once', async (t) => {
    const p = sampleProject(t, reached())
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    p.repo.write('web/tests/team.test.ts', "import { team } from '@/features/team/team' // new\n")
    p.repo.write('web/e2e/team.spec.ts', 'y\n')
    p.repo.write('api/app.py', 'x = 2\n')
    const own = await p.verify('--own')
    assert.equal(own.last.final, true, own.out + own.err)
    const built = p.repo.calls()
    assert.deepEqual(names(built).filter((n) => ['guards', 'unit', 'api', 'e2e'].includes(n)), ['guards'], 'the builder runs no other older test')
    assert.deepEqual(plain(argsOf(built, 'own-unit')[0]), ['tests/team.test.ts'])
    const r = await p.verify('--check')
    assert.equal(r.last.final, true, r.out + r.err)
    const calls = p.repo.calls()
    assert.deepEqual(names(calls).sort(), ['api', 'build', 'e2e', 'guards', 'lint', 'types', 'unit'], 'no test runs a second time as one of its own')
    assert.deepEqual(plain(argsOf(calls, 'api')[0]), ['tests/test_app.py'], 'only the test that uses it')
    assert.deepEqual(plain(argsOf(calls, 'e2e')[0]), ['e2e/team.spec.ts', '--project=one'])
    const { skipped } = r.lines.find((l) => l.skipped)
    assert.match(skipped['own-unit'], /unit runs/)
  })

  it('never runs a whole suite: where nobody can tell which tests use a file, the main flows run or it asks', async (t) => {
    const p = sampleProject(t, reached())
    const listed = async () => {
      const { lines, last } = await p.verify('--check', '--list-steps')
      const tests = Object.fromEntries(lines.filter((l) => ['unit', 'api', 'e2e'].includes(l.step)).map((l) => [l.step, l.run && plain(l.commands[0].split(' ').slice(3))]))
      assert.deepEqual(last.runsWhole, {})
      return { ...tests, ask: last.testsToName ?? [] }
    }
    p.repo.write('web/src/app/shell.ts', '// shared code\n')
    p.repo.write('api/app.py', 'x = 2\n')
    p.repo.write('api/lonely.py', 'x = 2\n')
    const code = await listed()
    assert.deepEqual([code.api, code.ask], [['tests/test_app.py'], []], 'shared code has the main flows, and that no test imports a module is known')
    p.repo.write('api/uv.lock', 'x\n')
    p.repo.write('web/package.json', '{"v":2}\n')
    const locks = await listed()
    assert.deepEqual([locks.api, locks.e2e], [['tests/test_app.py'], ['e2e/main.spec.ts', '--project=one']])
    assert.equal(locks.unit.some((a) => a.includes('package.json')), false, 'a runner might take it for a change of everything')
    assert.deepEqual(locks.ask, ['api/uv.lock'], 'the service has no main flows that could stand for its tests')
    p.repo.write('api/limits.yaml', 'x\n')
    assert.deepEqual((await listed()).ask.sort(), ['api/limits.yaml', 'api/uv.lock'])
  })

  it('runs only the pictures that it added or changed, and leaves all of them to the checkpoint', async (t) => {
    const p = sampleProject(t, reached())
    for (const name of ['team', 'habits']) p.repo.write(`web/e2e/${name}.visual.ts`, 'x\n')
    p.repo.write('web/e2e/pictures/win32/habits.visual.ts/page.png', 'x\n')
    p.repo.commit()
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    const none = await p.verify('--check')
    assert.deepEqual(names(p.repo.calls()).filter((n) => n.includes('pictures')), [])
    assert.match(none.lines.find((l) => l.skipped).skipped.pictures, /left to the checkpoint/)
    p.repo.write('web/e2e/pictures/win32/habits.visual.ts/page.png', 'y\n')
    p.repo.write('web/e2e/team.visual.ts', 'y\n')
    const r = await p.verify('--check')
    assert.deepEqual(argsOf(p.repo.calls(), 'own-pictures').map(plain), [['e2e/habits\\.visual\\.ts', 'e2e/team\\.visual\\.ts']])
    assert.doesNotMatch(why(r), /no step reads/)
  })

  it('runs nothing whole after a repair, whatever the repair changed', async (t) => {
    const p = sampleProject(t, reached())
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    p.repo.write('api/app.py', 'x = 2\n')
    p.repo.fake('api', { fail: ['tests/test_app.py'], always: true })
    assert.deepEqual((await p.verify('--check')).last.red, ['api'])
    p.repo.calls()
    p.repo.fake('api', {})
    p.repo.write('web/package.json', '{"v":2}\n')
    p.repo.write('api/uv.lock', 'x\n')
    const r = await p.verify('--after-fix', '--specs', 'none')
    const calls = p.repo.calls()
    assert.deepEqual(argsOf(calls, 'api').map(plain), [['tests/test_app.py']])
    assert.deepEqual(argsOf(calls, 'unit').filter((a) => a.includes('--all')), [])
    assert.equal(r.last.final, true, r.out + r.err)
    assert.ok(r.lines[0].notRunAgain.some((l) => l.startsWith('unit: ')))
  })

  it('takes the main flows by patterns, and refuses one that is there for no file', async (t) => {
    const p = sampleProject(t, reached((verify) => (verify.mainFlows = ['web/e2e/{main,team}.spec.ts'])))
    p.repo.write('web/src/app/shell.ts', '// shared code\n')
    p.repo.fake('e2e', { fail: ['e2e/main.spec.ts', 'e2e/team.spec.ts'] })
    const r = await p.verify('--check')
    assert.deepEqual(plain(argsOf(p.repo.calls(), 'e2e')[0] ?? []), ['e2e/main.spec.ts', 'e2e/team.spec.ts', '--project=one'], r.out + r.err)
    assert.match(r.last.next, /2 main flows failed/)
    const gone = sampleProject(t, reached((verify) => (verify.mainFlows = ['web/e2e/{main,team}.spec.ts', 'web/e2e/gone-*.spec.ts'])))
    gone.repo.write('web/src/app/shell.ts', '// shared code\n')
    const no = await gone.verify('--check')
    assert.equal(no.code, 2)
    assert.match(no.err, /verify\.mainFlows names web\/e2e\/gone-\*\.spec\.ts, which is not there/)
  })
})
