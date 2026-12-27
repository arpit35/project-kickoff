// What a verdict rests on. A run can be repeated at any time, also after its verdict, and it deletes the logs of the
// last one; one of its own steps may be the check of the records. So the evidence stays, and no run judges itself.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, rmSync } from 'node:fs'
import { hostname } from 'node:os'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

import { checkAll } from './check-records.mjs'
import {
  BUILDER, CHECKER, ITEMS, RED, TESTER,
  agree, at, edit, implementation, incomplete, json, pass, put, record, root, statusOf, summary, through, useRoot, validation,
} from './lib/records/testing.mjs'
import { CONFIG, fake } from './lib/testing-sample.mjs'
import { makeRepo } from './lib/testing.mjs'

/** What check-records.mjs reads of the plan's scripts. */
const PLAN = ['lib', 'context-budget.mjs']

/** The project of these tests in a repository of its own, where verify.mjs runs for real and `records` is one of its steps. */
function played(t) {
  const steps = [
    { id: 'types', kind: 'static', cwd: 'web', command: fake('types'), inputs: ['web/**'] },
    { id: 'records', kind: 'custom', modes: ['check', 'full'], order: 9, lock: false, command: ['node', 'research/delivery/tools/check-records.mjs'] },
  ]
  const verify = { records: ['research/**'], notChecked: [{ files: ['fake.mjs', '.gitignore'], why: 'not the product' }], steps }
  const repo = makeRepo({ files: { 'web/app.ts': 'export const one = 1\n' }, config: { ...CONFIG, verify } })
  t.after(() => repo.remove())
  cpSync(at(''), `${repo.root}/research`, { recursive: true })
  for (const name of PLAN) cpSync(fileURLToPath(new URL(`../../plan/${name}`, import.meta.url)), `${repo.root}/research/plan/${name}`, { recursive: true })
  useRoot(repo.root)
  repo.commit('the plan')
  return {
    repo,
    verify: async (id, ...args) => {
      const r = await repo.run('verify', ['--slice', id, ...args])
      return { ...r.last, text: `${r.out}${r.err}` }
    },
  }
}
const log = (id, name) => json(`delivery/logs/${id}/summary-${name}.json`)
const ok = (r) => assert.equal(r.code, 0, `${r.said}\n${r.noted}`)
const problems = () => checkAll(root).join('\n')

/** M1, the end of its release, in the hands of its tester, who says go. */
function testing() {
  through('S-003', 0)
  record(30, 'start', 'M1', '--agent', TESTER)
  pass('M1', 'go', { items: ITEMS })
}
/** The same with the go recorded; the owner has not signed yet. */
function goOnRecord() {
  testing()
  ok(record(60, 'done', 'M1'))
}
const sign = () => {
  edit('delivery/milestones/M1/gonogo.json', (r) => (r.ownerSignOff.signedAt = '2030-02-01'))
  ok(record(90, 'done', 'GATE', '--output', '2030-02-01: "ship it"'))
}
const CLOSE = ['milestone', 'M1', '--status', 'done']
/** A run that is not over, as its own summary says it: the process of this test, or one that has ended. */
const goingOn = (pid = process.pid) => ({ version: 2, ok: undefined, final: undefined, run: { status: 'running', pid, host: hostname(), born: Date.now() - process.uptime() * 1000 } })
const dead = () => goingOn(spawnSync(process.execPath, ['-e', '']).pid)

// ------------------------------------------------------------------ played with real runs

test('a complete run repeated after the go is green, and the milestone closes', async (t) => {
  testing()
  const { repo, verify } = played(t)
  edit('delivery/milestones/M1/gonogo.json', (r) => (r.commit = repo.git('rev-parse', 'HEAD')))
  const first = await verify('M1', '--full')
  assert.equal(first.final, true, first.text)
  ok(record(60, 'done', 'M1'))
  repo.commit('the go')
  const again = await verify('M1', '--full')
  assert.deepEqual([again.final, again.red], [true, []], again.text)
  sign()
  ok(record(91, ...CLOSE))
  assert.equal(statusOf('M1'), 'done')
  assert.equal((await verify('M1', '--full')).final, true, 'and once more after its end')
})

test('a validator’s check repeated after the verdict is green too', async (t) => {
  const { repo, verify } = played(t)
  record(0, 'start', 'S-001', '--role', 'implement', '--agent', BUILDER)
  implementation('S-001')
  repo.write('web/app.ts', 'export const one = 2\n')
  record(5, 'done', 'S-001', '--role', 'implement')
  record(6, 'start', 'S-001', '--role', 'validate', '--agent', CHECKER)
  validation('S-001')
  const first = await verify('S-001', '--check')
  assert.equal(first.final, true, first.text)
  ok(record(9, 'done', 'S-001', '--role', 'validate'))
  const again = await verify('S-001', '--check')
  assert.deepEqual([again.final, again.red], [true, []], again.text)
})

// ------------------------------------------------------------------ what counts when it runs again

test('a validated slice and a closed milestone stay as they are, whatever a later run says', () => {
  goOnRecord()
  sign()
  ok(record(91, ...CLOSE))
  for (const later of [RED, dead(), goingOn()]) {
    summary('S-003', 'check', later)
    summary('M1', 'full', later)
    agree()
  }
  assert.equal(log('M1/verdict', 'full').ok, true)
})

test('until the owner has signed, a later run that is red counts against the go, and a green one takes its place', () => {
  goOnRecord()
  sign()
  summary('M1', 'full', RED)
  assert.match(problems(), /logs\/M1\/summary-full\.json: the run is not green \(e2e\)/)
  incomplete(/the run is not green \(e2e\)/, 91, ...CLOSE)
  summary('M1', 'full', { complete: false })
  incomplete(/runOfRecord\.complete is true, and the log says false/, 92, ...CLOSE)
  summary('M1', 'full', { startedAt: 'later' })
  ok(record(93, ...CLOSE))
  assert.equal(log('M1/verdict', 'full').startedAt, 'later')
})

test('a later run that was cut off with nothing red says nothing: the go rests on the run it was given for', () => {
  goOnRecord()
  sign()
  for (const later of [dead(), { ok: false, final: false, run: { status: 'stopped' } }]) {
    summary('M1', 'full', later)
    agree()
  }
  ok(record(91, ...CLOSE))
  assert.equal(log('M1/verdict', 'full').ok, true)
})

test('a run that is going on is left out, and the check says so; nobody closes on it or hands it over', () => {
  goOnRecord()
  sign()
  summary('M1', 'full', goingOn())
  const notes = []
  assert.deepEqual(checkAll(root, notes), [])
  assert.match(notes.join(), /logs\/M1\/summary-full\.json: the run is still going on/)
  incomplete(/still going on/, 91, ...CLOSE)
  record(92, 'start', 'S-001', '--role', 'implement', '--agent', BUILDER)
  implementation('S-001')
  summary('S-001', 'own', goingOn())
  incomplete(/logs\/S-001\/summary-own\.json: the run is still going on/, 93, 'done', 'S-001', '--role', 'implement')
})

test('a verdict from before its evidence was kept: its own run is left out, and a dead one is still no proof', () => {
  goOnRecord()
  rmSync(at('delivery/logs/M1/verdict'), { recursive: true })
  summary('M1', 'full', goingOn())
  agree()
  // Going on after a fix, over a run that was final: killed on the way, it is final no more.
  summary('M1', 'full', { ...dead(), ok: true, final: true })
  assert.match(problems(), /summary-full\.json: the run was cut off/)
})

test('what a verdict rests on is copied when it is recorded, and only then', () => {
  testing()
  put('delivery/logs/M1/full/types.log', 'all good')
  put('delivery/logs/M1/proof-1/proof.json', {})
  summary('M1', 'full', { steps: { types: { step: 'types', ok: true, log: `${root}/research/delivery/logs/M1/full/types.log` } } })
  const kept = at('delivery/logs/M1/verdict')
  record(59, 'done', 'M1', '--dry-run')
  assert.equal(existsSync(kept), false)
  edit('delivery/milestones/M1/gonogo.json', (r) => (r.items[0].evidence = 'research/delivery/logs/M1/full/type.log'))
  incomplete(/item 1, research\/delivery\/logs\/M1\/full\/type\.log, is a log that is not here/, 60, 'done', 'M1')
  assert.equal(existsSync(kept), false)
  edit('delivery/milestones/M1/gonogo.json', (r) => (r.items[0].evidence = 'research/delivery/logs/M1/full/types.log'))
  ok(record(60, 'done', 'M1'))
  assert.match(log('M1/verdict', 'full').steps.types.log, /logs\/M1\/verdict\/full\/types\.log$/)
  // A repeated run begins by deleting the folder of the last one.
  rmSync(at('delivery/logs/M1/full'), { recursive: true })
  agree()
  // On another machine, or in CI, there are no logs at all.
  rmSync(at('delivery/logs'), { recursive: true })
  agree()
})

test('a verdict keeps no evidence but its own, and a REJECT keeps none', () => {
  summary('S-001/verdict', 'own', { startedAt: 'an earlier time' })
  record(0, 'start', 'S-001', '--role', 'implement', '--agent', BUILDER)
  implementation('S-001')
  rmSync(at('delivery/logs/S-001/summary-own.json'))
  ok(record(5, 'done', 'S-001', '--role', 'implement', '--incomplete', 'the log is on the other machine'))
  record(6, 'start', 'S-001', '--role', 'validate', '--agent', CHECKER)
  validation('S-001', 'REJECT')
  ok(record(9, 'done', 'S-001', '--role', 'validate'))
  for (const name of ['own', 'check']) assert.equal(existsSync(at(`delivery/logs/S-001/verdict/summary-${name}.json`)), false, name)
})
