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
        proofRuns: 4, lock: { lookSeconds: 0.05 },
        prove: [
          { tests: ['web/tests/*.test.ts'], cwd: 'web', command: fake('unit', '{test}', '{titlePattern}', '--report={report}') },
          { tests: ['web/e2e/*.spec.ts'], cwd: 'web', command: fake('e2e', '{testPattern}', '--repeat={times}', '--report={report}') },
          { tests: ['api/test_*.py'], cwd: 'api', command: fake('api', '{title}') },
        ],
      },
    },
  })
})
after(() => repo.remove())
const prove = (...args) => repo.run('prove', ['--slice', 'S-001', ...args])
/** Test cases of a report: one that passed for each name. */
const passed = (...titles) => titles.map((name) => `<testcase classname="tests/day.test.ts" name="${name}"/>`).join('')
const COUNTS = passed('the day › counts (today)')

describe('a proof', () => {
  it('runs one test as often as asked and names the runs that failed', async () => {
    repo.fake('unit', { cases: COUNTS, codes: [0, 0, 1, 0], say: 'expected 1, got 2: failed' })
    const r = await prove('tests/day.test.ts::counts (today)', '--load', '1')
    assert.equal(r.code, 1, r.out + r.err)
    assert.deepEqual([r.last.times, r.last.failed, r.last.first[0].run], [4, 1, 3])
    const calls = repo.calls()
    assert.equal(calls.length, 4)
    assert.deepEqual(calls[0].args.slice(0, 2), ['tests/day.test.ts', 'counts \\(today\\)'])
    repo.fake('unit', { cases: COUNTS })
    const good = await prove('tests/day.test.ts::counts (today)', '--times', '2')
    assert.equal(good.code, 0)
    assert.equal(good.last.line, '2 runs passed, none failed')
    assert.equal(repo.has('research/delivery/logs/S-001/proof-2/proof.json'), true)
  })

  it('is red when the report has a failure that the exit code hides', async () => {
    repo.fake('unit', { cases: '<testcase classname="tests/day.test.ts" name="counts (today)"><failure message="boom"/></testcase>' })
    const r = await prove('tests/day.test.ts::counts (today)', '--times', '2')
    assert.deepEqual([r.code, r.last.failed], [1, 2])
  })

  it('leaves the repeating to a runner that can do it', async () => {
    repo.calls()
    repo.fake('e2e', { cases: passed('opens', 'opens', 'opens', 'opens') })
    const r = await prove('web/e2e/day.spec.ts::opens')
    assert.equal(r.code, 0, r.err)
    assert.equal(r.last.times, 4)
    assert.deepEqual(repo.calls().map((c) => c.args.slice(0, 2)), [['e2e/day\\.spec\\.ts', '--repeat=4']])
    repo.fake('e2e', { cases: passed('opens') })
    assert.match((await prove('web/e2e/day.spec.ts::opens')).last.line, /1 of the 4 runs/)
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
