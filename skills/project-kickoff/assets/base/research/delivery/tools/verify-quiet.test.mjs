// What else the computer does while the checks run: looked at before they start, and kept beside each result.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, writeFileSync } from 'node:fs'
import { hostname } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'

import { busiest, whatIsBusy } from './lib/load.mjs'
import { alive } from './lib/spawn.mjs'
import { names, sampleProject, TOGETHER } from './lib/testing-sample.mjs'
import { until } from './lib/testing.mjs'

const BUSY = { processor: 0.0001, memory: 100, lookSeconds: 0.05 }
const sample = (t, change = () => {}) =>
  sampleProject(t, (verify, steps) => {
    verify.steps = verify.steps.filter((s) => s.id !== 'secrets')
    verify.notChecked = [{ files: ['.gitignore', 'fake.mjs', '*.mjs'], why: 'they belong to the test' }]
    change(verify, steps)
  })
/** Keeps a core busy for as long as a test needs it. */
const work = (t) => {
  const child = spawn(process.execPath, ['-e', 'for (const end = Date.now() + 600_000; Date.now() < end; );'], { stdio: 'ignore' })
  t.after(() => child.kill())
}

describe('a busy computer', TOGETHER, () => {
  it('is told before the whole run of a milestone starts, and who goes on anyway decides that', async (t) => {
    const p = sample(t, (verify) => (verify.quiet = BUSY))
    work(t)
    const full = (...args) => p.repo.run('verify', ['--slice', 'M1', '--full', ...args])
    const r = await full()
    assert.deepEqual([r.code, r.last?.stopped?.by, names(p.repo.calls())], [4, 'load', []], r.out + r.err)
    assert.match(r.last.next.first, /the processor is at \d+%.*A milestone has the computer for itself/)
    const on = await full('--resume')
    assert.equal(on.last.final, true, on.out + on.err)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    assert.equal((await p.verify('--check')).last.final, true, 'a slice is not asked: it is built beside others')
  })

  it('stands beside each step, and one that measures says when it had to go on all the same', async (t) => {
    const p = sample(t, (verify, steps) => {
      verify.quiet = { ...BUSY, waitMinutes: 0.001 }
      steps.build.quiet = true
    })
    work(t)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    p.repo.fake('unit', { red: true })
    const r = await p.verify('--check')
    assert.ok(r.lines.find((l) => l.step === 'build').notQuiet.processor > 0, r.out)
    assert.ok(r.lines.find((l) => l.step === 'unit').load.memory > 0, 'a red step says it at once')
    const table = await p.verify('--load-table')
    assert.match(table.out, /^step +minutes +processor +memory +result$/m)
    assert.match(table.out, /^unit +\d+\.\d +\d+% +\d+% +red$/m)
    assert.equal((await p.repo.run('verify', ['--slice', 'S-900', '--load-table'])).code, 2)
  })

  it('stands beside a test that ran out of time, which runs once more on the same tree', async (t) => {
    const p = sample(t, (verify) => (verify.quiet = { ...BUSY, lookSeconds: 0.3 }))
    work(t)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    const fails = (message) => p.repo.fake('unit', { red: true, cases: `<testcase classname="tests/team.test.ts" name="opens"><failure message="${message}"/></testcase>` })
    fails('Test timed out in 5000ms.')
    const r = await p.verify('--check')
    const { beside } = r.lines.find((l) => l.step === 'unit')
    assert.ok(beside?.some((words) => /\(process \d+, \d.* cores\)/.test(words)), r.out)
    assert.match(r.last.next, /unit ran out of time on a busy computer .* --steps unit runs its failed tests once more on this tree, under the lock\. Name in the report what else ran, record the test as a defect, and go on/)
    p.repo.fake('unit', {})
    const again = await p.verify('--steps', 'unit')
    assert.deepEqual([again.last.final, again.last.unstable], [true, ['unit']], again.out)
    fails('expected 1 to be 2')
    p.repo.write('web/src/features/team/team.ts', 'export const team = 3\n')
    const other = await p.verify('--after-fix')
    assert.equal(other.lines.find((l) => l.step === 'unit').beside, undefined, 'a wrong result has its cause in the code')
    assert.doesNotMatch(other.last.next, /ran out of time/)
  })

  it('is named with the programs that keep it busy, without those of the run itself', async () => {
    const list = (...cpu) => cpu.map((cpuS, i) => ({ pid: i, ppid: 0, born: 5, cpuS, command: `p${i}` }))
    // On Windows process 0 is the time in which nothing ran.
    assert.deepEqual(busiest(list(0, 0, 0, 0, 0), list(90, 9, 40, 2, 1), 10, [2]), [{ pid: 1, cores: 0.9, command: 'p1' }, { pid: 3, cores: 0.2, command: 'p3' }])
    assert.equal(await whatIsBusy({ processor: 100, memory: 100, lookSeconds: 0.01 }), null)
    // macOS counts what it only keeps for later as used, and would never be quiet.
    const memory = { processor: 100, memory: 0.0001, lookSeconds: 0.01 }
    assert.equal(await whatIsBusy(memory, 'darwin'), null)
    assert.ok((await whatIsBusy(memory, 'linux')).memory > 0)
  })
})

describe('the test run of another project', TOGETHER, () => {
  /** A repository beside the one of a test; `write(path, text)` puts a file into it. */
  const neighbour = (p) => {
    const root = join(dirname(p.repo.root), 'neighbour')
    const write = (path, text) => {
      mkdirSync(dirname(join(root, path)), { recursive: true })
      writeFileSync(join(root, path), text)
    }
    write('.git/HEAD', 'ref: refs/heads/main\n')
    return { root, write }
  }

  it('keeps the whole run of a milestone from starting, whether it goes on or waits for its turn', async (t) => {
    const p = sample(t)
    const { root, write } = neighbour(p)
    const owner = { pid: process.pid, host: hostname(), label: 'verify S-004 --check: e2e', tree: root }
    write('.git/delivery/machine.lock/owner.json', JSON.stringify({ ...owner, since: '2026-01-01T00:00:00Z' }))
    write('.git/delivery/queue/a.json', JSON.stringify({ ...owner, id: 'a', label: 'verify S-005 --own: unit', since: Date.now() }))
    const full = (...args) => p.repo.run('verify', ['--slice', 'M1', '--full', ...args])
    const r = await full()
    assert.deepEqual([r.code, r.last?.stopped?.by, names(p.repo.calls())], [4, 'beside', []], r.out + r.err)
    assert.match(r.last.next.first, /tests of another project.*S-004.*neighbour.*S-005.*waits.*A milestone has the computer for itself/)
    const on = await full('--resume')
    assert.equal(on.last.final, true, on.out + on.err)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    assert.equal((await p.verify('--check')).last.final, true, 'a slice is built beside others')
  })

  it('is seen without these tools too, by the folder that its command line names', async (t) => {
    const suite = `their-suite-${process.pid}`
    const p = sample(t, (verify) => (verify.leftovers = [suite]))
    const { root, write } = neighbour(p)
    write(`${suite}.mjs`, 'setTimeout(() => {}, 600_000)\n')
    const theirs = spawn(process.execPath, [join(root, `${suite}.mjs`)], { stdio: 'ignore' })
    t.after(() => theirs.kill())
    const r = await p.repo.run('verify', ['--slice', 'M1', '--full'])
    assert.deepEqual([r.code, r.last?.stopped?.by], [4, 'beside'], r.out + r.err)
    assert.match(r.last.next.first, new RegExp(`${suite}.*process ${theirs.pid}`))
  })
})

describe('a test run that nobody looks after', TOGETHER, () => {
  it('stops the checks before they start, with its process and what to do', async (t) => {
    const p = sample(t, (verify) => (verify.leftovers = ['forgotten-suite']))
    p.repo.write('forgotten-suite.mjs', 'setTimeout(() => {}, 600_000)\n')
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    const lost = spawn(process.execPath, [join(p.repo.root, 'forgotten-suite.mjs')], { stdio: 'ignore' })
    t.after(() => lost.kill())
    const r = await p.verify('--check')
    assert.deepEqual([r.code, r.last?.stopped?.by, names(p.repo.calls())], [4, 'others', []], r.out + r.err)
    assert.match(r.last.stopped.processes[0], new RegExp(`forgotten-suite\\.mjs.*process ${lost.pid}`))
    assert.match(r.last.next.first, /end these when they are yours/)
    lost.kill()
    await once(lost, 'exit')
    const again = await p.verify('--check')
    assert.equal(again.last.final, true, again.out + again.err)
  })

  it('is only told when nothing says whose it is, and stops nothing: another project has such runs too', async (t) => {
    const suite = `lost-suite-${process.pid}` // a name of its own, or a second run of these tests would be seen too
    const p = sample(t, (verify) => (verify.leftovers = [suite]))
    p.repo.write(`${suite}.mjs`, 'setTimeout(() => {}, 600_000)\n')
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    // Started by a relative path, from a program that has ended since.
    const go = `const c = require('node:child_process').spawn(process.execPath, ['${suite}.mjs'], { detached: true, stdio: 'ignore' }); console.log(c.pid); c.unref()`
    const pid = Number(spawnSync(process.execPath, ['-e', go], { cwd: p.repo.root, encoding: 'utf8' }).stdout)
    try {
      const r = await p.verify('--check')
      assert.equal(r.last.final, true, r.out + r.err)
      assert.deepEqual(r.lines.find((l) => l.unsure).unsure.map((o) => o.pid), [pid])
      const { out, last } = await p.repo.run('machine-lock', ['leftovers'])
      assert.match(out, new RegExp(`"pid":${pid},.*"unsure":true`))
      assert.deepEqual([last.leftovers, last.notOurs, last.unsure], [0, 0, 1])
    } finally {
      process.kill(pid) // before its folder goes, which Windows would refuse
      await until(() => !alive(pid), 'its end')
    }
  })
})
