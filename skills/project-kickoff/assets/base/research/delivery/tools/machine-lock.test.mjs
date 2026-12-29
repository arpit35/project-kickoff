import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { hostname } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { after, before, beforeEach, describe, it } from 'node:test'

import { makeRepo, until } from './lib/testing.mjs'

const CONFIG = {
  project: { name: 'Tidepool', slug: 'tidepool' }, maxAgents: 3, lanes: 'single', defaultBranch: 'main',
  // The computer that runs these tests is a busy one, so any load counts as quiet, but where a test says otherwise.
  verify: { lock: { lookSeconds: 0.05 }, quiet: { processor: 100, memory: 100, lookSeconds: 0.05 } },
}
// Writes when it starts and when it ends, so that two at the same time would be seen. "hold" waits for a file.
const TURN = `import { appendFileSync, existsSync } from 'node:fs'
const [name, hold] = process.argv.slice(2)
appendFileSync('.fake/turns', name + ' in\\n')
while (hold && !existsSync('.fake/go')) await new Promise((r) => setTimeout(r, 20))
appendFileSync('.fake/turns', name + ' out\\n')
`

let repo
before(() => (repo = makeRepo({ files: { 'turn.mjs': TURN }, config: CONFIG })))
after(() => repo.remove())
beforeEach(() => {
  repo.write('.fake/turns', '')
  rmSync(join(repo.root, '.fake/go'), { force: true })
})
const lock = (...args) => repo.run('machine-lock', args)
const turn = (...words) => repo.startTool('machine-lock', ['run', '--', 'node', 'turn.mjs', ...words])
const status = async () => (await lock('status')).last

describe('the machine lock', () => {
  it('lets one command run at a time, in the order in which they asked', async () => {
    const first = turn('a', 'hold')
    await until(() => repo.read('.fake/turns').includes('a in'), 'the first command')
    const second = turn('b')
    await until(async () => (await status()).waiting.length === 1, 'the second in the queue')
    const third = turn('c')
    const held = await until(async () => { const now = await status(); return now.waiting.length === 2 && now }, 'the third in the queue')
    assert.equal(held.lock, 'held')
    assert.match(held.by, /turn\.mjs a/)
    repo.write('.fake/go', '')
    const ends = await Promise.all([first.done, second.done, third.done])
    assert.deepEqual(ends.map((e) => e.code), [0, 0, 0])
    assert.match(ends[1].err, /"waiting":"the machine lock","heldBy":"node turn\.mjs a/)
    assert.deepEqual(repo.read('.fake/turns').trim().split('\n'), ['a in', 'a out', 'b in', 'b out', 'c in', 'c out'])
    assert.equal((await status()).lock, 'free')
  })

  it('passes the arguments and the exit code on, and does not wait for itself', async () => {
    const inner = ['node', 'research/delivery/tools/machine-lock.mjs', 'run', '--', 'node', '-e', 'console.log(process.argv[1]); process.exit(7)', 'a "b" & c']
    const r = await lock('run', '--', ...inner)
    assert.equal(r.code, 7, r.err)
    assert.equal(r.out.trim(), 'a "b" & c')
  })

  it('is taken over from a holder that was killed', async () => {
    const lost = turn('lost', 'hold')
    await until(() => repo.read('.fake/turns').includes('lost in') && repo.noted(lost.child), 'the first command')
    // Not `lost.done`: on Linux its command lives on without it and holds the output open.
    const ended = once(lost.child, 'exit')
    lost.child.kill('SIGKILL')
    await ended
    assert.match((await status()).note, /its process is gone/)
    const next = await lock('run', '--', 'node', 'turn.mjs', 'next')
    assert.equal(next.code, 0, next.err)
    assert.match(repo.read('.fake/turns'), /next out/)
    await lost.done // the command it left behind was ended as well
  })

  it('is taken over from a holder that shows no sign of life, even if its number belongs to a living process', async () => {
    repo.write('research/delivery/delivery.config.json', { ...CONFIG, verify: { lock: { lookSeconds: 0.05, goneAfterSeconds: 0.5 } } })
    const folder = join(repo.root, '.git/delivery/machine.lock')
    mkdirSync(folder)
    writeFileSync(join(folder, 'owner.json'), JSON.stringify({ token: 'old', pid: process.pid, host: hostname(), label: 'x', tree: repo.root, beat: 3 }))
    assert.equal((await lock('run', '--', 'node', 'turn.mjs', 'next')).code, 0)
    repo.write('research/delivery/delivery.config.json', CONFIG)
  })

  it('is not kept from others by a waiting command that is gone, even if its number belongs to a living process', async (t) => {
    repo.write('research/delivery/delivery.config.json', { ...CONFIG, verify: { lock: { lookSeconds: 0.05, goneAfterSeconds: 0.5 } } })
    const queue = join(repo.root, '.git/delivery/queue')
    mkdirSync(queue, { recursive: true })
    const entry = { pid: process.pid, host: hostname(), beat: 3, label: 'x', tree: repo.root }
    writeFileSync(join(queue, 'a.json'), JSON.stringify({ ...entry, id: 'a', since: 1_000 })) // before the computer started
    writeFileSync(join(queue, 'b.json'), JSON.stringify({ ...entry, id: 'b', since: Date.now() - 1_000 }))
    writeFileSync(join(queue, 'c.json.123.part'), '{') // a write that was cut off
    const next = turn('next')
    t.after(() => next.child.kill())
    await until(() => next.child.exitCode !== null, 'its turn')
    assert.equal(next.child.exitCode, 0)
    repo.write('research/delivery/delivery.config.json', CONFIG)
  })

  it('is told with the locks that the repositories beside this one hold: they share the computer', async (t) => {
    const beside = join(dirname(repo.root), `delivery-beside-${process.pid}`)
    t.after(() => rmSync(beside, { recursive: true, force: true }))
    const hold = (lock, owner) => {
      mkdirSync(join(beside, '.git', lock), { recursive: true })
      writeFileSync(join(beside, '.git', lock, 'owner.json'), JSON.stringify({ host: hostname(), label: 'their suite', tree: beside, since: 'x', ...owner }))
    }
    const theirs = async () => (await status()).otherRepositories?.filter((o) => o.repository.endsWith(basename(beside)))
    mkdirSync(join(beside, '.git'), { recursive: true })
    writeFileSync(join(beside, '.git/HEAD'), 'ref: refs/heads/main\n')
    hold('delivery/machine.lock', { pid: 2 ** 22 + 1 })
    assert.deepEqual(await theirs() ?? [], [], 'whoever held it is gone')
    hold('delivery/machine.lock', { pid: process.pid })
    hold('heavy.lock', { pid: process.pid, label: 'another tool' })
    assert.deepEqual((await theirs()).map((o) => o.by).sort(), ['another tool', 'their suite'])
    mkdirSync(join(beside, '.git/delivery/queue'), { recursive: true })
    writeFileSync(join(beside, '.git/delivery/queue/a.json'), JSON.stringify({ id: 'a', pid: process.pid, host: hostname(), label: 'their next', tree: beside, since: 5_000 }))
    assert.deepEqual((await theirs()).find((o) => o.waits), { repository: beside, by: 'their next', pid: process.pid, since: new Date(5_000).toISOString(), waits: true })
    assert.equal((await status()).lock, 'free', 'it is theirs, and nobody here waits for it')
  })

  it('answers wrong use with one line', async () => {
    for (const [args, words] of [[['light'], /light needs a command/], [['light', '--quiet', '--', 'node'], /light does not know --quiet/], [['run'], /run needs a command/], [['run', '--', 'pnpm test --all'], /words of their own/], [['free'], /unknown command free/], [['status', 'x'], /takes no arguments/]]) {
      const r = await lock(...args)
      assert.equal(r.code, 2)
      assert.match(r.err, words)
    }
    const none = await lock('run', '--', 'no-such-program-here')
    assert.equal(none.code, 127, none.err)
  })
})

describe('a measurement', () => {
  const quietly = (...words) => repo.startTool('machine-lock', ['run', '--quiet', '--', 'node', 'turn.mjs', ...words])
  const light = (...words) => repo.startTool('machine-lock', ['light', '--slice', 'S-002', '--', 'node', 'turn.mjs', ...words])
  const turns = () => repo.read('.fake/turns').trim().split('\n')
  const saysIt = (tool, words) => until(() => tool.said.includes(words), words)
  /** What a tool that is still running has written to its error output. */
  const listen = (tool) => {
    tool.said = ''
    tool.child.stderr.on('data', (d) => (tool.said += d))
    return tool
  }

  it('keeps the light commands of the others waiting, and an ordinary run does not', async () => {
    const plain = turn('plain', 'hold')
    await until(() => turns().includes('plain in'), 'the ordinary run')
    assert.equal((await light('beside').done).code, 0)
    repo.write('.fake/go', '')
    await plain.done
    rmSync(join(repo.root, '.fake/go'))

    const measure = quietly('measure', 'hold')
    await until(() => turns().includes('measure in'), 'the measurement')
    assert.equal((await status()).quiet, true)
    const other = listen(light('other'))
    await saysIt(other, '"waiting":"a measurement"')
    repo.write('.fake/go', '')
    assert.deepEqual([(await measure.done).code, (await other.done).code], [0, 0])
    assert.deepEqual(turns(), ['plain in', 'beside in', 'beside out', 'plain out', 'measure in', 'measure out', 'other in', 'other out'])
  })

  it('waits for the light commands that run already, but not for one that it was started by', async () => {
    const other = light('other', 'hold')
    await until(() => turns().includes('other in'), 'the light command')
    const measure = listen(quietly('measure'))
    await saysIt(measure, 'turn.mjs other hold')
    repo.write('.fake/go', '')
    await Promise.all([other.done, measure.done])
    assert.deepEqual(turns(), ['other in', 'other out', 'measure in', 'measure out'])
    const inner = await lock('light', '--', 'node', 'research/delivery/tools/machine-lock.mjs', 'run', '--quiet', '--', 'node', 'turn.mjs', 'inner')
    assert.equal(inner.code, 0)
    assert.doesNotMatch(inner.err, /waiting/)
  })

  it('does not wait for ever for a quiet computer, and says what its figure is worth', async () => {
    const quiet = { processor: 0.0001, memory: 100, lookSeconds: 0.05, waitMinutes: 0.001 }
    repo.write('research/delivery/delivery.config.json', { ...CONFIG, verify: { ...CONFIG.verify, quiet } })
    // A computer on which nothing at all happens for that moment is quiet, so there is something to do.
    const work = repo.startTool('machine-lock', ['light', '--', 'node', '-e', 'for (const end = Date.now() + 600_000; Date.now() < end; );'])
    const r = await quietly('measure').done
    work.child.kill()
    assert.equal(r.code, 0)
    assert.match(r.err, /"notQuiet":.*counts only with these words beside it/)
    repo.write('research/delivery/delivery.config.json', { ...CONFIG, verify: { ...CONFIG.verify, quiet: { ...quiet, processor: 100 } } })
    await until(async () => (await lock('leftovers')).code === 0 || (await lock('run', '--', 'node', '--version')), 'the end of the work')
  })
})
