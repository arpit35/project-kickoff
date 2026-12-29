import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'

import { fake } from './lib/testing-sample.mjs'
import { makeRepo } from './lib/testing.mjs'

let repo
before(() => {
  repo = makeRepo({
    files: { 'web/tests/day.test.ts': 'x\n', 'web/e2e/day.spec.ts': 'x\n', 'api/test_day.py': 'x\n' },
    config: {
      project: { name: 'Tidepool', slug: 'tidepool' }, maxAgents: 3, lanes: 'single',
      verify: {
        proofRuns: { slice: 4, milestone: 6 }, lock: { lookSeconds: 0.05 },
        steps: [{ id: 'busy', kind: 'unit', cwd: 'web', command: fake('busy', '--report={report}') }],
        prove: [
          { tests: ['web/tests/*.test.ts'], cwd: 'web', command: fake('unit', '{test}', '{titlePattern}', '--report={report}') },
          { tests: ['web/e2e/*.spec.ts'], cwd: 'web', browsers: ['one'], command: fake('e2e', '{testPattern}', '--repeat={times}', '--project={browser}', '--report={report}') },
          { tests: ['api/test_*.py'], cwd: 'api', command: fake('api', '{title}') },
        ],
      },
    },
  })
})
after(() => repo.remove())
const prove = (...args) => repo.run('prove', ['--slice', 'S-001', '--cause', 'it did not wait for the list', ...args])
const LIST = 'research/delivery/proofs-waiting.json'
const waiting = () => JSON.parse(repo.read(LIST)).waiting
/** Test cases of a report: one that passed for each name. */
const passed = (...titles) => titles.map((name) => `<testcase classname="tests/day.test.ts" name="${name}"/>`).join('')
const COUNTS = passed('the day › counts (today)')

describe('a proof', () => {
  it('runs a test once alone and then beside the load, and stops at the first failure', async () => {
    repo.fake('unit', { cases: COUNTS, codes: [0, 0, 1, 0], say: 'expected 1, got 2: failed' })
    const r = await prove('tests/day.test.ts::counts (today)', '--load', '1')
    assert.equal(r.code, 1, r.out + r.err)
    assert.deepEqual([r.last.times, r.last.failed, r.last.first[0].run, r.last.enough], [3, 1, 3, false])
    const calls = repo.calls()
    assert.equal(calls.length, 3, 'a fourth run would only say it again')
    assert.deepEqual(calls[0].args.slice(0, 2), ['tests/day.test.ts', 'counts \\(today\\)'])
  })

  it('ignores the short waits of a test by hand, and says so', async () => {
    repo.calls()
    repo.fake('unit', { cases: COUNTS })
    const args = ['--slice', 'S-001', '--cause', 'x', 'tests/day.test.ts::counts (today)', '--times', '1']
    const r = await repo.run('prove', args, { more: { SHORT_WAITS: '1' } })
    assert.equal(r.code, 0, r.out + r.err)
    assert.match(r.lines[0].note, /^SHORT_WAITS is set and ignored/)
    assert.equal(repo.calls().at(-1).shortWaits, undefined)
  })

  it('keeps the variables of Python out of its runs', async () => {
    repo.calls()
    repo.fake('unit', { cases: COUNTS })
    const args = ['--slice', 'S-001', '--cause', 'x', 'tests/day.test.ts::counts (today)', '--times', '1']
    const r = await repo.run('prove', args, { more: { PYTHONOPTIMIZE: '2' } })
    assert.equal(r.code, 0, r.out + r.err)
    assert.equal(repo.calls().at(-1).python, undefined)
  })

  it('runs as often as the settings say for a slice and for a milestone, and says when it was asked for less', async () => {
    repo.fake('unit', { cases: COUNTS })
    const times = async (slice, ...more) => (await repo.run('prove', ['--slice', slice, '--cause', 'x', 'tests/day.test.ts::counts (today)', ...more])).last
    const [slice, milestone, less] = [await times('S-002'), await times('M1'), await times('M1', '--times', '2')]
    assert.deepEqual([slice.times, slice.enough, milestone.times, milestone.enough], [4, true, 6, true])
    assert.deepEqual([less.ok, less.enough, less.line], [true, false, '2 runs passed, none failed; not enough, verify.proofRuns asks for 6'])
    assert.equal(JSON.parse(repo.read('research/delivery/logs/M1/proof-2/proof.json')).enough, false)
  })

  it('takes several tests in one call: those of one runner together, and each has to run', async () => {
    repo.calls()
    repo.fake('unit', { cases: passed('counts', 'ends (now)') })
    repo.fake('e2e', { cases: passed('opens') })
    const r = await prove('tests/day.test.ts::counts', 'web/tests/day.test.ts::ends (now)', 'web/e2e/day.spec.ts::opens', '--times', '1')
    assert.equal(r.code, 0, r.out + r.err)
    assert.equal(r.last.tests.length, 3)
    assert.deepEqual(repo.calls().map((c) => c.args.slice(0, 2)), [['tests/day.test.ts', '(?:counts|ends \\(now\\))'], ['e2e/day\\.spec\\.ts', '--repeat=1']])
    repo.fake('unit', { cases: passed('counts') })
    assert.match((await prove('tests/day.test.ts::counts', 'tests/day.test.ts::ends (now)')).err, /"ends \(now\)" in its title ran/)
  })

  it('names its cause in a slice, and then waits for the runs of the milestone, which empty the list', async () => {
    repo.write(LIST, { waiting: [] })
    const nameless = await repo.run('prove', ['--slice', 'S-001', 'tests/day.test.ts::counts'])
    assert.equal(nameless.code, 2)
    assert.match(nameless.err, /--cause/)
    repo.fake('unit', { cases: passed('counts', 'ends') })
    repo.fake('e2e', { cases: passed(...Array(4).fill('opens')) })
    await prove('tests/day.test.ts::ends', '--times', '1')
    assert.deepEqual(waiting(), [], 'one run is no proof')
    const slice = await prove('tests/day.test.ts::counts', 'web/e2e/day.spec.ts::opens', '--browsers', 'two')
    assert.equal(slice.last.waiting, 2, slice.out + slice.err)
    assert.deepEqual(waiting().map(({ test, slice: s, cause, browsers }) => [test, s, cause, browsers]), [
      ['web/tests/day.test.ts::counts', 'S-001', 'it did not wait for the list', ['two']], ['web/e2e/day.spec.ts::opens', 'S-001', 'it did not wait for the list', ['two']],
    ])
    assert.equal((await prove('--waiting')).code, 2, 'not for a slice')
    repo.write(LIST, { waiting: [...waiting(), { test: 'web/tests/gone.test.ts::x', slice: 'S-002', cause: 'x' }] })
    repo.calls()
    repo.fake('e2e', { cases: passed(...Array(6).fill('opens')) })
    repo.fake('unit', { cases: passed('counts'), codes: [1, 1], red: true })
    const red = await repo.run('prove', ['--slice', 'M1', '--waiting'])
    assert.deepEqual([red.code, red.last.failed, red.lines[0].gone], [1, 1, ['web/tests/gone.test.ts::x']], red.out + red.err)
    assert.deepEqual(waiting().map((w) => w.test), ['web/tests/day.test.ts::counts'], 'what held is proven, whatever failed beside it')
    assert.deepEqual(repo.calls().filter((c) => c.name === 'e2e').map((c) => c.args[2]), ['--project=two', '--project=two'])
    repo.fake('unit', { cases: passed('counts') })
    assert.equal((await repo.run('prove', ['--slice', 'M1', '--waiting'])).code, 0)
    assert.deepEqual(waiting(), [])
    assert.match((await repo.run('prove', ['--slice', 'M1', '--waiting'])).last.line, /no repaired test waits/)
  })

  it('runs a step of the project beside it, and leaves nothing of that running', async () => {
    repo.calls()
    repo.fake('unit', { cases: COUNTS })
    repo.fake('busy', { red: true })
    const r = await prove('tests/day.test.ts::counts (today)', '--beside', 'busy')
    assert.equal(r.code, 0, r.out + r.err)
    assert.deepEqual([r.last.beside, r.last.failed], ['busy', 0], 'what fails beside it is no failure of the test')
    const names = repo.calls().map((c) => c.name)
    assert.equal(names[0], 'unit', 'the first run is alone')
    assert.ok(names.includes('busy'))
    assert.equal((await repo.run('machine-lock', ['leftovers'])).code, 0)
    assert.match((await prove('tests/day.test.ts::counts (today)', '--beside', 'nothing')).err, /there is no step nothing/)
  })

  it('is red when the report has a failure that the exit code hides', async () => {
    repo.fake('unit', { cases: '<testcase classname="tests/day.test.ts" name="counts (today)"><failure message="boom"/></testcase>' })
    const r = await prove('tests/day.test.ts::counts (today)', '--times', '2')
    assert.deepEqual([r.code, r.last.failed, r.last.times], [1, 1, 1])
  })

  it('leaves the repeating to a runner that can do it, after a first run alone', async () => {
    repo.calls()
    repo.fake('e2e', { cases: passed('opens', 'opens', 'opens') })
    const r = await prove('web/e2e/day.spec.ts::opens')
    assert.equal(r.code, 0, r.err)
    assert.deepEqual(repo.calls().map((c) => c.args.slice(0, 3)), [['e2e/day\\.spec\\.ts', '--repeat=1', '--project=one'], ['e2e/day\\.spec\\.ts', '--repeat=3', '--project=one']])
    repo.fake('e2e', { cases: passed('opens') })
    assert.match((await prove('web/e2e/day.spec.ts::opens')).last.line, /2 of the 4 runs/)
  })

  it('goes to the browsers in which the test failed, and counts its runs in each', async () => {
    repo.calls()
    repo.fake('e2e', { cases: passed('opens', 'opens') })
    const r = await prove('web/e2e/day.spec.ts::opens', '--browsers', 'two,three', '--times', '2')
    assert.deepEqual([r.last.times, r.last.browsers], [2, ['two', 'three']], r.out + r.err)
    assert.deepEqual(repo.calls()[0].args.slice(2, 4), ['--project=two', '--project=three'])
  })

  it('does not take a title that no test has for a proof', async () => {
    // Whether the runner says that nothing ran, that another test did, or that the file as a whole is fine.
    for (const does of [{ none: true }, { cases: COUNTS }, { cases: passed('tests/day.test.ts') }]) {
      repo.fake('unit', does)
      const r = await prove('tests/day.test.ts::gone')
      assert.equal(r.code, 2, r.out)
      assert.match(r.err, /no test of web\/tests\/day\.test\.ts with "gone" in its title ran/)
    }
    const blind = await prove('api/test_day.py::counts')
    assert.equal(blind.code, 2)
    assert.match(blind.err, /writes no report/)
    for (const [args, words] of [[['tests/day.test.ts'], /<test file>::<title>/], [['x.ts::a'], /there is no file x\.ts/], [['tests/day.test.ts::a', '--times', '0'], /whole number/]]) {
      const wrong = await prove(...args)
      assert.equal(wrong.code, 2)
      assert.match(wrong.err, words)
    }
  })
})
