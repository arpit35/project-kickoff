import assert from 'node:assert/strict'
import { test } from 'node:test'

import { addGate, closeGate, gateText, milestonesBefore, openGates, readLedger } from './ledger.mjs'

const HEAD = '| ID | Step | Status | Depends on | Agent ID | Output |\n| --- | --- | --- | --- | --- | --- |\n'
const row = (id, status, depends = '—', step = `Step ${id}`) => `| ${id} | ${step} | ${status} | ${depends} | — | — |\n`
const ledger = (direction, plan, building = '') =>
  `# Ledger\n\n## Kickoff\n\n${HEAD}${row('K3', 'done')}${row('GATE', direction, 'K3', 'Direction')}${row('K4', 'pending', 'GATE')}` +
  `${row('K5', 'pending', 'K4')}${row('K7', 'pending', 'K5')}${row('GATE', plan, 'K7', 'Plan')}${row('K8', 'pending', 'GATE')}` +
  `\n## Building\n\n${HEAD}${building}`
const names = (gates) => gates.map((g) => g.step)

test('readLedger reads the rows of every table, with their place', () => {
  const text = `${ledger('done', 'GATE', row('S-001 implement', 'pending'))}\n| Another | table |\n| --- | --- |\n| a | b |\n`
  const rows = readLedger(text.replaceAll('\n', '\r\n'))
  assert.deepEqual(rows.map((r) => r.id), ['K3', 'GATE', 'K4', 'K5', 'K7', 'GATE', 'K8', 'S-001 implement'])
  assert.deepEqual([rows[1].step, rows[1].status, rows[1].depends, rows[1].building], ['Direction', 'done', 'K3', false])
  assert.equal(rows.at(-1).building, true)
  assert.match(text.split('\n')[rows[0].line], /^\| K3 /)
  assert.deepEqual(readLedger(''), [])
})

test('a pipe inside a cell is written \\|, and a row with a cell too many is named', () => {
  assert.equal(readLedger(HEAD + row('T1', 'done', '—', 'a \\| b'))[0].step, 'a | b')
  assert.throws(() => readLedger(HEAD + row('T1', 'done', '—', 'a | b')), /PROGRESS\.md:3 has 7 cells, not 6/)
})

test('building waits for every gate of the kickoff', () => {
  assert.deepEqual(names(openGates(ledger('GATE', 'GATE'))), ['Direction', 'Plan'])
  assert.deepEqual(names(openGates(ledger('done', 'GATE'))), ['Plan'])
  assert.deepEqual(openGates(ledger('done', 'done', row('GATE', 'GATE', 'M0 e2e', 'Release'))), [])
  assert.deepEqual(names(openGates(ledger('done', 'GATE', row('S-001 implement', 'pending')), 'S-001 implement')), ['Plan'])
})

test('a kickoff step waits for the gates it depends on, also through other steps, and for no later one', () => {
  const text = ledger('GATE', 'GATE')
  assert.deepEqual(openGates(text, 'K3'), [])
  assert.deepEqual(names(openGates(text, 'K4')), ['Direction'])
  assert.deepEqual(names(openGates(text, 'K5')), ['Direction'])
  assert.deepEqual(names(openGates(ledger('done', 'GATE'), 'K8')), ['Plan'])
  assert.deepEqual(openGates(ledger('done', 'GATE'), 'K5'), [])
})

test('a step of the building part waits for a release gate it depends on', () => {
  const text = ledger('done', 'done', row('M0 e2e', 'done') + row('GATE', 'GATE', 'M0 e2e', 'Release') + row('S-002 implement', 'pending', 'GATE'))
  assert.deepEqual(names(openGates(text, 'S-002 implement')), ['Release'])
  // A slice of a later release waits for it without naming it, also before it has a row; one of the same release does not.
  const loose = text.replace('| S-002 implement | Step S-002 implement | pending | GATE |', '| S-002 implement | Step | pending | — |')
  assert.deepEqual(names(openGates(loose, 'S-002 implement', ['M0'])), ['Release'])
  assert.deepEqual(names(openGates(loose, 'S-009 implement', ['M0'])), ['Release'])
  assert.deepEqual(openGates(loose, 'S-002 implement'), [])
  assert.deepEqual(openGates(loose.replace('| Release | GATE |', '| Release | done |'), 'S-002 implement', ['M0']), [])
  assert.deepEqual(milestonesBefore([{ id: 'M0' }, { id: 'M1' }], 'M1'), ['M0'])
  assert.deepEqual(milestonesBefore([{ id: 'M0' }], undefined), [])
  assert.match(gateText(openGates(text, 'S-002 implement')), /GATE "Release" in research\/PROGRESS\.md is not open: only the owner/)
})

test('the gate of a release waits for its milestone, not for what else goes on in the project', () => {
  const release = row('M0 e2e', 'done') + row('T1', 'pending') + row('GATE', 'GATE', 'M0 e2e', 'Release') + row('S-002 implement', 'pending')
  const { text, gate } = closeGate(ledger('done', 'done', release), { output: '2030-01-31: "ship it"' })
  assert.deepEqual([gate.step, gate.building], ['Release', true])
  assert.equal(readLedger(text).find((r) => r.step === 'Release').output, '2030-01-31: "ship it"')
  const early = ledger('done', 'done', release.replace('| done |', '| in_progress |'))
  assert.throws(() => closeGate(early, { output: 'x' }), /M0 e2e is in_progress/)
  assert.throws(() => closeGate(ledger('done', 'done', release), { output: 'x', ended: true }), /only the kickoff can end at its gate/)
})

test('an idea that is opened again gets a gate below the old one, whose answer stays', () => {
  const ended = `# Ledger\n\n## Kickoff\n\n${HEAD}${row('K3', 'done')}${row('GATE', 'done', 'K3', 'Direction')}${row('K4', 'done', 'GATE')}\n## Building\n\n${HEAD}`
  const steps = (text) => readLedger(text).map((r) => `${r.step} ${r.status}`)
  assert.deepEqual(steps(addGate(ended, { step: 'Again', depends: 'K3', after: 'GATE' })), ['Step K3 done', 'Direction done', 'Again GATE', 'Step K4 done'])
  assert.deepEqual(steps(addGate(ended, { step: 'Again' })), ['Step K3 done', 'Direction done', 'Step K4 done', 'Again GATE'], 'without a place it ends the kickoff')
})

test('nobody closes what is still running by ending the project', () => {
  const running = ledger('GATE', 'GATE').replace('| K7 | Step K7 | pending |', '| K7 | Step K7 | in_progress |')
  assert.throws(() => closeGate(running, { output: 'x', ended: true }), /K7 is in_progress: end it first/)
})
