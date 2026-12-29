import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, it } from 'node:test'
import { rmSync } from 'node:fs'
import { join } from 'node:path'

import { makeRepo } from './lib/testing.mjs'

const LOGS = 'research/delivery/logs/M0/matrix'
const sizes = [{ name: 'phone', width: 360, height: 740 }, { name: 'desktop', width: 1920, height: 1080 }]
const matrix = { os: ['windows', 'linux'], browsers: ['chromium', 'webkit'], viewports: sizes }
const PROJECTS = ['chromium-phone', 'chromium-desktop', 'webkit-phone', 'webkit-desktop']

const FLAKY = '<flakyFailure message="too slow"><stackTrace>at x</stackTrace></flakyFailure>'
const RED = '<failure message="boom">at y</failure>'
/** What Playwright writes: a suite for each file in each project, whose name stands in `hostname`. */
const suite = (project, tests, at = '2030-01-01T10:00:00.000Z', file = 'milestones/M0.spec.ts') =>
  `<testsuite name="${file}" timestamp="${at}" hostname="${project}">${Object.entries(tests)
    .map(([name, inner]) => `<testcase name="${name}" classname="${file}">${inner}</testcase>`)
    .join('')}</testsuite>`
const report = (...suites) => `<testsuites id="" name="">\n${suites.join('\n')}\n</testsuites>`
const GOOD = { 'M0-1 signs in': '', 'M0-2 keeps the day': '' }
const everywhere = (tests = GOOD) => report(...PROJECTS.map((p) => suite(p, tests)))

let repo
before(() => {
  repo = makeRepo({ files: { 'research/plan/milestones.json': { milestones: [{ id: 'M0', matrix }, { id: 'M1' }] } }, config: {} })
})
after(() => repo.remove())
beforeEach(() => {
  rmSync(join(repo.root, LOGS), { recursive: true, force: true })
  plan(matrix)
})
const plan = (value) => repo.write('research/plan/milestones.json', { milestones: [{ id: 'M0', matrix: value }, { id: 'M1' }] })
const put = (reports) => Object.entries(reports).forEach(([name, xml]) => repo.write(`${LOGS}/${name}`, xml))
const ask = (...args) => repo.run('matrix-report', ['--milestone', 'M0', ...args])

describe('the matrix that was really run', () => {
  it('is in order when every cell ran all the tests and they passed at once', async () => {
    put({ 'windows.xml': everywhere(), 'linux-1/test-results/junit.xml': report(suite('chromium-phone', GOOD), suite('chromium-desktop', GOOD)), 'linux-2/junit.xml': report(suite('webkit-phone', GOOD), suite('webkit-desktop', GOOD)), 'linux-2/page.xml': '<page/>' })
    const r = await ask()
    assert.equal(r.code, 0, r.out + r.err)
    assert.match(r.out, /\| System \| Browser \| phone \| desktop \|\n\| --- \| --- \| --- \| --- \|\n\| windows \| chromium \| 2 \| 2 \|/)
    assert.match(r.out, /M0: 8 of 8 cells passed, 0 did not run/)
  })

  it('is not in order while one cell did not run, and the table says so', async () => {
    assert.match((await ask()).out, /0 of 8 cells passed, 8 did not run/)
    put({ 'windows.xml': everywhere(), 'linux.xml': report(...PROJECTS.slice(1).map((p) => suite(p, GOOD))) })
    const r = await ask()
    assert.equal(r.code, 1)
    assert.match(r.out, /\| linux \| chromium \| \*\*not run\*\* \| 2 \|/)
    assert.match(r.out, /7 of 8 cells passed, 1 did not run, 0 not in order/)
  })

  it('takes no skipped test, no failure and no second try for a pass', async () => {
    put({
      'windows.xml': report(suite('chromium-phone', { 'M0-1 signs in': FLAKY, 'M0-2 keeps the day': '' }), suite('chromium-desktop', { 'M0-1 signs in': RED, 'M0-2 keeps the day': '' }), suite('webkit-phone', { 'M0-1 signs in': '<skipped/>', 'M0-2 keeps the day': '<skipped/>' }), suite('webkit-desktop', GOOD)),
      'linux.xml': everywhere(),
    })
    const r = await ask()
    assert.equal(r.code, 1)
    assert.match(r.out, /\| windows \| chromium \| 1, \*\*1 flaky\*\* \| 1, \*\*1 failed\*\* \|/)
    assert.match(r.out, /\| windows \| webkit \| \*\*not run\*\* \| 2 \|/)
    assert.match(r.out, /- failed: milestones\/M0\.spec\.ts › M0-1 signs in \(windows, chromium, desktop\)/)
    assert.match(r.out, /- passed only on a second try: .*M0-1 signs in \(windows, chromium, phone\)/)
  })

  it('misses a test that ran in another cell, unless it was named as meant for some cells only', async () => {
    const backslash = everywhere({ ...GOOD, 'M0-3 drags': '' }).replaceAll('milestones/M0', 'milestones\\M0')
    put({ 'windows.xml': backslash, 'linux.xml': report(...PROJECTS.map((p) => suite(p, p.endsWith('phone') ? GOOD : { ...GOOD, 'M0-3 drags': '' }))) })
    const r = await ask()
    assert.equal(r.code, 1)
    assert.match(r.out, /- did not run: milestones\/M0\.spec\.ts › M0-3 drags \(linux, chromium, phone; linux, webkit, phone\)/)
    const named = await ask('--partly', 'M0-3 drags')
    assert.equal(named.code, 0, named.out + named.err)
    assert.match(named.out, /meant for some cells only: M0-3 drags/)
    assert.equal((await ask('--partly', 'M0-9')).code, 2)
  })

  it('believes the newest report of a cell, and says what was red before', async () => {
    const red = report(...PROJECTS.map((p) => suite(p, p === 'webkit-phone' ? { ...GOOD, 'M0-2 keeps the day': RED } : GOOD)))
    put({ 'windows.xml': everywhere(), 'linux.xml': red, 'linux-again.xml': report(suite('webkit-phone', GOOD, '2030-01-01T12:00:00.000Z')) })
    const r = await ask()
    assert.equal(r.code, 0, r.out + r.err)
    assert.match(r.out, /red in an older report and green in the newest: .*M0-2 keeps the day\. Name its fix/)
    put({ 'linux-again.xml': report(suite('webkit-phone', GOOD, '2029-01-01T12:00:00.000Z')) })
    assert.equal((await ask()).code, 1, 'an older green one does not hide a failure')
  })

  it('counts only the asked systems, and shows what the milestone leaves out with its reason', async () => {
    plan({ ...matrix, os: ['windows', 'linux', 'macos'], leftOut: [{ what: 'webkit', why: 'the till has one browser' }] })
    put({ 'windows.xml': everywhere() })
    assert.equal((await ask()).code, 1)
    const one = await ask('--systems', 'windows')
    assert.equal(one.code, 0, one.out + one.err)
    assert.match(one.out, /left out: webkit, because the till has one browser/)
    assert.match(one.out, /2 of 2 cells passed/)
    assert.match((await ask('--systems', 'windows', '--browsers', 'opera')).err, /opera is none of the browsers of this milestone/)
    plan({ ...matrix, leftOut: matrix.os.map((what) => ({ what, why: 'later' })) })
    assert.equal((await ask()).code, 2, 'no cell at all is no pass')
  })

  it('has no cell for a browser that is left out on one system, and says why', async () => {
    const leftOut = [{ what: 'webkit', on: 'windows', why: 'nobody uses it there' }]
    plan({ ...matrix, os: ['windows (11)', 'linux'], leftOut })
    put({ 'windows.xml': report(...PROJECTS.filter((p) => p.startsWith('chromium')).map((p) => suite(p, GOOD))), 'linux.xml': everywhere() })
    const r = await ask()
    assert.equal(r.code, 0, r.out + r.err)
    assert.match(r.out, /6 of 6 cells passed/)
    assert.match(r.out, /left out: webkit on windows, because nobody uses it there/)
    assert.doesNotMatch(r.out, /windows \(11\) \| webkit/)
    assert.equal((await ask('--systems', 'windows', '--browsers', 'webkit')).code, 2, 'no cell at all is no pass')
  })

  it('has one cell for each system of a product without screens, also for two kinds of one system', async () => {
    plan({ os: ['windows (Python 3.13)', 'windows (Python 3.14)', 'linux'], browsers: [], viewports: [] })
    const one = report('<testsuite name="pytest" hostname="a-machine"><testcase classname="tests.test_flow" name="test_M0_1"/><testcase classname="tests.test_other" name="test_x"/></testsuite>')
    put({ 'windows-python-3-13.xml': one, 'windows-python-3-14.xml': one })
    repo.write('.fake/linux.xml', one)
    const r = await ask('--on', `linux=${join(repo.root, '.fake/linux.xml')}`, '--tests', 'test_flow')
    assert.equal(r.code, 0, r.out + r.err)
    assert.match(r.out, /\| System \| Tests passed \|\n\| --- \| --- \|\n\| windows \(Python 3\.13\) \| 1 \|/)
    put({ 'windows.xml': one })
    assert.match((await ask()).err, /"windows" could be windows \(Python 3\.13\) or windows \(Python 3\.14\)/)
  })

  it('refuses what it cannot place, and names projects the matrix does not have', async () => {
    put({ 'windows.xml': everywhere(), 'linux.xml': report(suite('Mobile Safari', GOOD)) })
    const r = await ask()
    assert.equal(r.code, 1)
    assert.match(r.out, /in the reports and not in the matrix: Mobile Safari/)
    put({ 'mac.xml': everywhere() })
    assert.match((await ask()).err, /"mac" begins with no system of the matrix: windows, linux/)
    for (const [args, words] of [[['--milestone', 'M1'], /has no M1 with a matrix/], [[], /--milestone <id> is needed/], [['--milestone', 'M0', '--on', 'linux'], /--on takes/], [['--all', 'x'], /unknown or empty argument --all/]]) {
      const wrong = await repo.run('matrix-report', args)
      assert.equal(wrong.code, 2, args.join(' '))
      assert.match(wrong.err, words)
    }
  })
})
