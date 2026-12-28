import assert from 'node:assert/strict'
import { once } from 'node:events'
import { utimesSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, describe, it } from 'node:test'

import { makeRepo, until } from './lib/testing.mjs'
import { agentsAtWork, lookAtAgents, standing } from './watch-stuck.mjs'

const LEDGER = `| ID | Step | Status | Depends on | Agent ID | Output |
|---|---|---|---|---|---|
| S-001 implement | A \\| B | in_progress | - | \`agent-one\` | |
| S-002 implement | C | in_progress | - | agent-two | |
| S-003 validate | D | paused | - | agent-three | |
| T1 | E | in_progress | - | – | |
`
const said = (name) => `${JSON.stringify({ type: 'user' })}\n${JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name }] } })}\n{"half a li`

let repo
let claude
before(() => {
  repo = makeRepo({
    files: { 'research/PROGRESS.md': LEDGER },
    config: { project: { name: 'Tidepool', slug: 'tidepool' }, maxAgents: 3, lanes: 'single', verify: { lock: { lookSeconds: 0.05 } } },
  })
  claude = join(repo.root, '.fake/claude')
  for (const [agent, tool] of [['agent-one', 'Bash'], ['agent-two', 'SubagentHandback']]) {
    const file = `.fake/claude/projects/p/session/subagents/agent-${agent}.jsonl`
    repo.write(file, said(tool))
    const past = Date.now() / 1000 - 3600
    utimesSync(join(repo.root, file), past, past)
  }
})
after(() => repo.remove())

describe('what the watch thinks of an agent', () => {
  const look = (more) => lookAtAgents({ ledger: LEDGER, runs: [], waiting: [], idleMs: 60_000, base: claude, ...more })

  it('reads who should be at work from the ledger', () => {
    assert.deepEqual(agentsAtWork(LEDGER), [{ id: 'S-001 implement', agent: 'agent-one' }, { id: 'S-002 implement', agent: 'agent-two' }])
  })

  it('knows the one that waits for nothing from one that works, waits for the lock or has handed back', async () => {
    const [one, two] = await look()
    assert.equal(one.verdict, 'ORPHANED')
    assert.equal(one.idleMin >= 60, true)
    assert.match(two.verdict, /^handed back/)
    const run = { slice: 'S-001', alive: true, ownerAlive: true }
    assert.match((await look({ runs: [run] }))[0].verdict, /^working/)
    assert.match((await look({ waiting: [{ slice: 'S-001' }] }))[0].verdict, /^working/)
    assert.equal((await look({ runs: [{ ...run, slice: 'S-009' }] }))[0].verdict, 'ORPHANED')
    // A command that names no slice may be of anybody who works in its folder, and of nobody in another one.
    const nameless = { alive: true, ownerAlive: true, tree: repo.root }
    const lanes = [{ id: 'S-001', path: join(repo.root, '.claude/worktrees/s-001') }]
    assert.equal((await look({ runs: [nameless], lanes }))[0].verdict, 'ORPHANED')
    assert.match((await look({ runs: [{ ...nameless, tree: lanes[0].path }], lanes }))[0].verdict, /^working/)
    assert.equal((await look({ idleMs: 3 * 3600_000 }))[0].verdict, 'between two commands')
    assert.match((await look({ base: repo.root }))[0].verdict, /^unknown/)
  })
})

describe('an agent whose turn has ended while its run goes on', () => {
  const NAME = 'agent-six6'
  const ledger = LEDGER.replaceAll('agent-one', NAME)
  const events = (...list) => {
    const file = `.fake/claude/projects/p/session/subagents/agent-${NAME}.jsonl`
    repo.write(file, list.map((e) => JSON.stringify(e)).join('\n'))
    const past = Date.now() / 1000 - 600
    utimesSync(join(repo.root, file), past, past)
  }
  const assistant = (...content) => ({ type: 'assistant', message: { content } })
  const text = { type: 'text', text: 'The check runs now.' }
  const run = { slice: 'S-001', alive: true, ownerAlive: true }
  const verdict = async (more) => (await lookAtAgents({ ledger, runs: [run], waiting: [], idleMs: 3 * 3600_000, base: claude, ...more }))[0].verdict

  it('is told from one that works', async () => {
    events(assistant({ type: 'tool_use', name: 'Bash' }), { type: 'user' }, assistant(text), { type: 'system' })
    assert.match(await verdict(), /^its turn has ended without a hand-back, and its run goes on/)
    assert.match(await verdict({ runs: [], waiting: [{ slice: 'S-001' }] }), /^its turn has ended/)
    assert.equal(await verdict({ runs: [], idleMs: 60_000 }), 'ORPHANED', 'nothing will wake it')
    events(assistant(text), assistant(text, { type: 'tool_use', name: 'Bash' }))
    assert.match(await verdict(), /^working/)
    events(assistant(text), { type: 'user' })
    assert.match(await verdict(), /^working/, 'it was woken and thinks')
  })
})

describe('a run that stands still', () => {
  it('is one that used no processor time and wrote nothing for long, whatever its children did before', () => {
    const seen = new Map()
    const runs = [{ pid: 10, alive: true, command: 'x' }]
    const at = (now, cpuS) => standing({ runs, seen, now, stillMs: 60_000, processes: [{ pid: 10, ppid: 1, cpuS: 0 }, { pid: 11, ppid: 10, cpuS }] })
    assert.deepEqual(at(0, 5), [])
    assert.deepEqual(at(50_000, 30), [], 'it worked')
    assert.deepEqual(at(100_000, 31), [])
    assert.equal(at(120_000, 31)[0].stillMin, 1)
  })
})

describe('the command', () => {
  it('shows every agent once, with what to do', async () => {
    const r = await repo.run('watch-stuck', ['--once', '--transcripts', claude])
    assert.equal(r.code, 0, r.err)
    assert.match(r.out, /^lock: free$/m)
    assert.match(r.out, /S-001 implement \| agent agent-one \| silent for \d+ min \| ORPHANED: continue it by its id/)
  })

  it('ends with one line when a run stands still, and when an agent waits for nothing', async () => {
    const held = repo.startTool('machine-lock', ['run', '--', 'node', '-e', 'setTimeout(() => {}, 3_600_000)'])
    await until(() => repo.has('.git/delivery/machine.lock/owner.json'), 'the command')
    const stuck = await repo.run('watch-stuck', ['--still', '0.01', '--every', '0.02', '--transcripts', claude])
    assert.match(stuck.out, /^STUCK: .*has done nothing.*setTimeout/)
    // Not `held.done`: on Linux its command lives on without it and holds the output open.
    const ended = once(held.child, 'exit')
    held.child.kill('SIGKILL')
    await ended
    await repo.run('machine-lock', ['run', '--', 'node', '--version']) // ends what the killed one left
    await held.done
    const orphan = await repo.run('watch-stuck', ['--every', '0.001', '--transcripts', claude])
    assert.match(orphan.out, /^ORPHANED: S-001 implement, agent agent-one/)
    assert.equal(orphan.out.trim().split('\n').length, 1)
  })

  it('answers wrong use with one line', async () => {
    for (const args of [['--every', 'often'], ['--transcripts', 'nowhere'], ['--loop']]) assert.equal((await repo.run('watch-stuck', args)).code, 2)
  })
})
