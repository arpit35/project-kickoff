import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { hostname } from 'node:os'
import { join } from 'node:path'
import { after, before, beforeEach, describe, it } from 'node:test'

import { makeRepo, until } from './lib/testing.mjs'

const CONFIG = {
  project: { name: 'Tidepool', slug: 'tidepool' }, maxAgents: 3, lanes: 'single', defaultBranch: 'main',
  verify: { lock: { lookSeconds: 0.05 } },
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
    await until(() => repo.read('.fake/turns').includes('lost in'), 'the first command')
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

  it('is not kept from others by a waiting command that is gone, even if its number belongs to a living process', async () => {
    repo.write('research/delivery/delivery.config.json', { ...CONFIG, verify: { lock: { lookSeconds: 0.05, goneAfterSeconds: 0.5 } } })
    const queue = join(repo.root, '.git/delivery/queue')
    mkdirSync(queue, { recursive: true })
    const entry = { pid: process.pid, host: hostname(), beat: 3, label: 'x', tree: repo.root }
    writeFileSync(join(queue, 'a.json'), JSON.stringify({ ...entry, id: 'a', since: 1_000 })) // before the computer started
    writeFileSync(join(queue, 'b.json'), JSON.stringify({ ...entry, id: 'b', since: Date.now() - 1_000 }))
    writeFileSync(join(queue, 'c.json.123.part'), '{') // a write that was cut off
    const next = turn('next')
    const inTime = await Promise.race([next.done, new Promise((r) => setTimeout(r, 60_000).unref())])
    if (!inTime) next.child.kill()
    assert.equal(inTime?.code, 0, 'it waits for ever')
    repo.write('research/delivery/delivery.config.json', CONFIG)
  })

  it('answers wrong use with one line', async () => {
    for (const [args, words] of [[['run'], /run needs a command/], [['run', '--', 'pnpm test --all'], /words of their own/], [['free'], /unknown command free/], [['status', 'x'], /takes no arguments/]]) {
      const r = await lock(...args)
      assert.equal(r.code, 2)
      assert.match(r.err, words)
    }
    assert.equal((await lock('run', '--', 'no-such-program-here')).code, 127)
  })
})
