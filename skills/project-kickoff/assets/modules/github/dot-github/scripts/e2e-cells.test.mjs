import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'

import { cellsOf, main } from './e2e-cells.mjs'
import { UsageError } from './shared.mjs'
import { capture, tempRepo } from './testing.mjs'

const config = {
  runner: 'linux-runner',
  timeoutMinutes: 10,
  versions: { node: '26' },
  scenarios: {
    folder: 'app',
    toolchain: 'none',
    run: ['play {milestone} {browser} {shard}'],
    runners: { linux: 'linux-runner', macos: 'mac-runner' },
    shards: 2,
    timeoutMinutes: 30,
    keep: ['app/pictures'],
    report: 'app/junit.xml',
  },
}
const matrix = (os, browsers) => ({ milestones: [{ id: 'M0', matrix: { os, browsers } }] })
const cells = (
  options,
  plan = matrix(['linux', 'macos'], ['chromium', 'webkit']),
  runners = config.scenarios.runners,
) =>
  cellsOf({ milestone: 'M0', ...options }, plan, { ...config, scenarios: { ...config.scenarios, runners } }, () => true)

describe('the jobs of a milestone', () => {
  it("are its matrix's systems and browsers, in shards", () => {
    const all = cells({})
    assert.equal(all.length, 2 * 2 * 2)
    assert.deepEqual(
      [all[0].name, all[0].runner, all[0].run[0]],
      ['linux, chromium (1 of 2)', 'linux-runner', 'play M0 chromium 1/2'],
    )
    assert.equal(all.at(-1).runner, 'mac-runner')
  })

  it('can be narrowed to some systems and browsers, but never to one the milestone does not name', () => {
    assert.deepEqual(
      cells({ systems: 'macos', browsers: 'webkit' }).map((cell) => cell.run[0]),
      ['play M0 webkit 1/2', 'play M0 webkit 2/2'],
    )
    assert.throws(() => cells({ systems: 'windows' }), /windows is not one of the systems/)
    assert.throws(() => cells({ browsers: 'opera' }), /opera is not one of the browsers/)
  })

  it('are none at all when the matrix names something and leaves it out as well, before anything is paid', () => {
    const plan = matrix(['linux', 'macos (15)'], ['chromium', 'webkit'])
    const leftOut = (what) => ({
      milestones: [{ id: 'M0', matrix: { ...plan.milestones[0].matrix, leftOut: [{ what, why: 'x' }] } }],
    })
    assert.throws(() => cells({}, leftOut('macos')), /names macos and leaves it out as well/)
    assert.throws(() => cells({ systems: 'linux' }, leftOut('webkit')), /names webkit and leaves it out as well/)
    assert.equal(cells({}, leftOut('windows')).length, 2 * 2 * 2)
  })

  it('leave one browser out on one system, and have none for a choice that is left out', () => {
    const plan = matrix(['linux', 'macos (15)'], ['chromium', 'webkit'])
    plan.milestones[0].matrix.leftOut = [{ what: 'webkit', on: 'macos', why: 'x' }]
    assert.deepEqual(
      [...new Set(cells({}, plan).map(({ name }) => name.replace(/ \(\d of \d\)$/, '')))],
      ['linux, chromium', 'linux, webkit', 'macos (15), chromium'],
    )
    assert.throws(
      () => cells({ systems: 'macos', browsers: 'webkit' }, plan),
      /leaves out everything that was asked for/,
    )
  })

  it('find the runner by the name a system begins with, and can be narrowed by it', () => {
    const plan = matrix(['linux (runtime 3.11)', 'Linux (runtime 3.14)', 'macos'], ['chromium'])
    assert.deepEqual([...new Set(cells({}, plan).map((cell) => cell.runner))], ['linux-runner', 'mac-runner'])
    assert.equal(cells({ systems: 'linux' }, plan).length, 2 * 2)
    assert.throws(() => cells({}, matrix(['linuxes'], ['chromium'])), /no runner for linuxes/)
  })

  it('are one for each system when the product has no browser, for example a command line tool', () => {
    const tool = { ...config, scenarios: { ...config.scenarios, shards: 1, run: ['play {milestone}'] } }
    const plan = matrix(['linux', 'macos'], [])
    const all = cellsOf({ milestone: 'M0' }, plan, tool, () => true)
    assert.deepEqual(
      all.map((cell) => [cell.name, cell.run[0]]),
      [
        ['linux', 'play M0'],
        ['macos', 'play M0'],
      ],
    )
    // A command that asks for a browser would run with none, and could be green without a test.
    assert.throws(() => cells({}, plan), /use \{browser\}, but the matrix of M0 names none/)
  })

  it('keep their report under the name of their system, so that it can be counted afterwards', () => {
    const [first] = cells({}, matrix(['Windows (Python 3.13)', 'linux'], ['webkit']), {
      windows: 'windows-runner',
      linux: 'x',
    })
    assert.deepEqual(
      [first.system, first.artifact, first.report, first.keep],
      ['Windows (Python 3.13)', 'windows-python-3-13-webkit-1-of-2', 'app/junit.xml', 'app/pictures\napp/junit.xml'],
    )
    const { report, ...without } = config.scenarios
    const silent = { ...config, scenarios: without }
    assert.throws(
      () => cellsOf({ milestone: 'M0' }, matrix(['linux'], ['webkit']), silent, () => true),
      /scenarios\.report is missing/,
    )
  })

  it('need a known milestone, a runner for each system, and scenarios in the settings', () => {
    assert.throws(() => cells({ milestone: 'M9' }), UsageError)
    assert.throws(() => cells({}, matrix(['beos'], ['chromium'])), /no runner for beos/)
    assert.throws(() => cellsOf({ milestone: 'M0' }, matrix([], []), {}, () => true), /no file .* has scenarios/)
  })
})

describe('the command', () => {
  it('writes the matrix for the workflow and the limits for people', async () => {
    const root = tempRepo({ 'research/plan/milestones.json': JSON.stringify(matrix(['linux'], ['chromium'])), out: '' })
    const env = { GITHUB_OUTPUT: join(root, 'out') }
    const { code, out } = await capture(() => main(['--milestone', 'M0', '--systems', ''], { root, env, config }))
    assert.equal(code, 0)
    assert.match(out, /M0: 2 jobs[\s\S]*\| linux, chromium \(1 of 2\) \| linux-runner \| 30 \|/)
    assert.equal(JSON.parse(readFileSync(env.GITHUB_OUTPUT, 'utf8').slice('cells='.length)).length, 2)
  })

  it('refuses a call without a milestone, and an empty matrix', () => {
    const root = tempRepo({ 'research/plan/milestones.json': JSON.stringify(matrix([], [])) })
    assert.throws(() => main([], { root, config }), /--milestone is missing/)
    assert.throws(() => main(['--all', 'x'], { root, config }), UsageError)
    assert.throws(() => main(['--milestone', 'M0'], { root, config }), /names no system/)
  })
})
