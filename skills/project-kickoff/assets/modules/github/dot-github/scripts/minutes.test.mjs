import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { costOf, count, main, parseArgs as parse, report } from './minutes.mjs'
import { UsageError } from './shared.mjs'
import { capture, ownConfig, tempRepo } from './testing.mjs'

// Numbers of its own, so that the tests hold whatever the settings say.
const prices = {
  asOf: '2030-01',
  included: { free: 12, pro: 18, team: 18 },
  perMinute: { linux: 0.006, windows: 0.01, macos: 0.062 },
  otherRunners: { 'ubuntu-*-arm': 0.005, 'macos-*-large': 0.077, 'our-mac': 0 },
}
const now = new Date('2030-01-20T10:00:00Z')
const parseArgs = (argv) => parse(argv, { prices, now })
const settings = (more) => ({
  '.github/ci.config.json': JSON.stringify({ ...JSON.parse(ownConfig()), prices, ...more }),
})

/** A job that ran for `seconds` on `label`. */
const job = (seconds, label = 'ubuntu-latest', more = {}) => ({
  started_at: '2030-01-05T10:00:00Z',
  completed_at: new Date(Date.parse('2030-01-05T10:00:00Z') + seconds * 1000).toISOString(),
  conclusion: 'success',
  labels: [label],
  ...more,
})
const near = (actual, wanted) => assert.ok(Math.abs(actual - wanted) < 1e-9, `${actual} is not ${wanted}`)

/** A stand-in for gh: `runs` is `{ id: [jobs] }` for the one repository. */
const github =
  (runs, { visibility = 'private', calls = [] } = {}) =>
  (args) => {
    calls.push(args)
    if (args[0] === 'repo') return 'owner/app\n'
    const path = args.find((arg) => arg.startsWith('repos/'))
    const id = /\/runs\/(\d+)\/jobs/.exec(path)?.[1]
    if (id) return runs[id].map((each) => JSON.stringify(each)).join('\n')
    if (/\/workflows\/[\w.]+\/runs/.test(path)) return JSON.stringify(Object.keys(runs).map(Number))
    if (/\/actions\/runs\?/.test(path))
      return Object.keys(runs)
        .map((each) => `{"id":${each}}`)
        .join('\n')
    return `${visibility}\n`
  }

describe('what a job costs', () => {
  it('is whole minutes, rounded up, at the price of its system', () => {
    near(costOf(job(61), prices).dollars, 2 * 0.006)
    near(costOf(job(1), prices).dollars, 0.006)
    near(costOf(job(60, 'windows-latest'), prices).dollars, 0.01)
    near(costOf(job(60, 'macos-latest'), prices).dollars, 0.062)
    near(costOf(job(60, 'ubuntu-24.04-arm'), prices).dollars, 0.005)
  })

  it('is nothing for a job that was skipped or never got a runner, and on your own machine', () => {
    assert.equal(costOf(job(300, 'ubuntu-latest', { conclusion: 'skipped' }), prices).minutes, 0)
    assert.equal(costOf(job(300, 'ubuntu-latest', { labels: [] }), prices).minutes, 0)
    assert.equal(costOf(job(300, 'self-hosted'), prices).dollars, 0)
  })

  it('counts a job that still runs up to now', () => {
    const then = Date.parse('2030-01-05T10:03:30Z')
    assert.equal(costOf(job(0, 'ubuntu-latest', { completed_at: null }), prices, then).minutes, 4)
  })

  it('knows every form of a standard name, a Mac called after its Xcode too', () => {
    const cost = (label) => costOf(job(60, label), prices)
    for (const label of ['ubuntu-26.04', 'ubuntu-slim'])
      assert.deepEqual([cost(label).system, cost(label).dollars], ['linux', 0.006], label)
    for (const label of ['windows-2025-vs2026', 'windows-11-arm', 'windows-11-vs2026-arm'])
      assert.deepEqual([cost(label).system, cost(label).dollars], ['windows', 0.01], label)
    for (const label of ['macos-26', 'macos-15-intel', 'xcode-27'])
      assert.deepEqual([cost(label).system, cost(label).dollars], ['macos', 0.062], label)
  })

  it('takes a price that the settings give a runner, and nothing for a machine of your own', () => {
    near(costOf(job(60, 'macos-latest-large'), prices).dollars, 0.077)
    assert.deepEqual(costOf(job(61, 'our-mac'), prices), { system: 'our-mac', minutes: 2, dollars: 0, unknown: false })
  })

  it('never guesses the price of a runner it does not know, and least of all the cheapest', () => {
    for (const label of ['macos-latest-xlarge', 'windows-latest-8-cores', 'ubuntu-big', 'our-big-runner'])
      assert.deepEqual(costOf(job(60, label), prices), { system: label, minutes: 1, dollars: 0, unknown: true }, label)
  })
})

describe('the month', () => {
  const since = ['--since', '2030-01-01']

  it('adds up every job of every run, also those of earlier attempts', () => {
    const calls = []
    const result = count(parseArgs(since), github({ 1: [job(60), job(120)], 2: [job(60, 'macos-latest')] }, { calls }))
    near(result.used, 3 * 0.006 + 0.062)
    assert.deepEqual(result.minutes, { linux: 3, macos: 1 })
    assert.ok(calls.some((args) => args.some((arg) => arg.includes('created=%3E%3D2030-01-01'))))
    assert.ok(calls.some((args) => args.some((arg) => arg.includes('filter=all'))))
  })

  it('does not count a public repository', () => {
    const result = count(parseArgs(since), github({ 1: [job(6000)] }, { visibility: 'public' }))
    assert.equal(result.used, 0)
    assert.match(result.notes[0], /is public/)
  })

  it('is not whole when a runner has no price: what is used is the least, and nothing is said to fit', () => {
    const ask = github({ 1: [job(60), job(180, 'xcode-27-xlarge'), job(60, 'xcode-27-xlarge')] })
    const result = count(parseArgs([...since, '--add', 'linux=1']), ask)
    near(result.used, 0.006)
    assert.deepEqual(result.minutes, { linux: 1, 'xcode-27-xlarge': 4 })
    assert.equal(result.fits, false)
    assert.match(report(result), /xcode-27-xlarge 4 min/)
    assert.match(report(result), /used at least \$0\.01 of/)
    assert.match(
      report(result),
      /planned: \$0\.01, .*nobody can say whether it fits/,
      'what was named is known exactly',
    )
    const about = result.notes.filter((note) => note.includes('xcode-27-xlarge'))
    assert.equal(about.length, 1)
    assert.match(about[0], /prices\.otherRunners in \.github\/ci\.config\.json/)
    assert.equal(count(parseArgs(since), ask).fits, true, 'nothing is planned')
  })

  it('does not say that a planned push fits when one like it used a runner without a price', () => {
    const recent = (args) =>
      args.some((arg) => arg.includes('/actions/runs?')) ? '' : github({ 1: [job(60, 'our-big-runner')] })(args)
    const result = count(parseArgs(['--like', 'ci.yml']), recent)
    assert.equal(result.fits, false)
    assert.match(report(result), /planned: at least \$0\.00.*nobody can say whether it fits/)
  })

  it('is not whole when GitHub lists only the first thousand runs, and then nothing is said to fit', () => {
    const many = github(Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [i + 1, []])))
    assert.equal(count(parseArgs(since), many).fits, true)
    const result = count(parseArgs([...since, '--add', 'linux=1']), many)
    assert.equal(result.fits, false)
    assert.match(report(result), /nobody can say whether it fits/)
  })

  it('says so when the prices were read long ago', () => {
    const later = parse(since, { prices, now: new Date('2030-09-01T00:00:00Z') })
    assert.match(count(later, github({})).notes[0], /prices .* 2030-01/)
    assert.deepEqual(count(parseArgs(since), github({})).notes, [])
  })

  it('starts on the first of this month unless told otherwise', () => {
    assert.equal(parse([], { prices, now: new Date('2030-03-17T10:00:00Z') }).since, '2030-03-01')
  })
})

describe('what is planned', () => {
  it('fits while the amount that is left covers it', () => {
    const used = github({ 1: [job(60 * 1900)] })
    assert.equal(count(parseArgs(['--add', 'linux=100']), used).fits, true)
    assert.equal(count(parseArgs(['--add', 'linux=101']), used).fits, false)
    assert.equal(count(parseArgs(['--add', 'linux=101', '--plan', 'pro']), used).fits, true)
    // The same hundred minutes on a Mac cost ten times as much.
    assert.equal(count(parseArgs(['--add', 'macos=100']), used).fits, false)
  })

  it('can be a push like the last ones: the dearest of them counts', () => {
    const result = count(parseArgs(['--like', 'ci.yml']), github({ 1: [job(60)], 2: [job(600)], 3: [job(120)] }))
    near(result.planned, 10 * 0.006)
  })

  it('says so when there is no earlier run to compare with', () => {
    const result = count(parseArgs(['--like', 'ci.yml']), github({}))
    assert.equal(result.planned, 0)
    assert.match(result.notes[0], /no finished run yet/)
  })
})

describe('the settings that come with this', () => {
  const { prices: own } = JSON.parse(ownConfig())
  it('know the price of every Mac that GitHub offers: the standard one, and the two larger sizes', () => {
    const cost = (label) => costOf(job(60, label), own)
    const standard = cost('macos-latest').dollars
    for (const label of ['macos-26-large', 'macos-latest-xlarge', 'xcode-27-xlarge']) {
      assert.equal(cost(label).unknown, false, label)
      assert.ok(cost(label).dollars > standard, label)
    }
  })
})

describe('the command', () => {
  it('reports in money and in Linux minutes, and exits 1 when the plan does not fit', async () => {
    const ask = github({ 1: [job(60 * 1900)] })
    const root = tempRepo(settings())
    const { code, out } = await capture(() => main(['--add', 'linux=200'], { ask, root, now }))
    assert.equal(code, 1)
    assert.match(out, /used \$11\.40 of the \$12\.00 .* left: \$0\.60, or 100 Linux minutes/)
    assert.match(out, /planned: \$1\.20, or 200 Linux minutes: it does not fit/)
    assert.equal((await capture(() => main([], { ask, root, now }))).code, 0)
  })

  it('prints JSON on request', async () => {
    const root = tempRepo(settings())
    const { out } = await capture(() => main(['--json', '--repo', 'owner/app'], { ask: github({}), root, now }))
    assert.equal(JSON.parse(out).included, prices.included.free)
  })

  it('takes the plan from the settings when none is given', async () => {
    const root = tempRepo(settings({ plan: 'team' }))
    const { out } = await capture(() => main(['--json'], { ask: github({}), root, now }))
    assert.equal(JSON.parse(out).included, prices.included.team)
  })

  it('refuses what it does not know', () => {
    const wrong = [
      ['--all'],
      ['--plan', 'gold'],
      ['--repo', 'app'],
      ['--add', 'beos=3'],
      ['--since', 'May'],
      ['--like', '../x'],
      ['--plan'],
    ]
    for (const argv of wrong) assert.throws(() => parseArgs(argv), UsageError, argv.join(' '))
  })

  it('never mentions a negative rest', () => {
    const result = count(parseArgs([]), github({ 1: [job(60 * 3000)] }))
    assert.match(report(result), /left: \$0\.00, or 0 Linux minutes/)
  })
})
