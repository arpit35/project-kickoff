// How record.mjs moves a step from its start to its end. What it takes as evidence is in record-evidence.test.mjs.
import assert from 'node:assert/strict'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { hostname } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { cellText, insertRow, setCells, tableRows } from '../../plan/lib/table.mjs'
import { checkAll } from './check-records.mjs'
import { milestonesIn, phrases, subjectFor } from './lib/records/after.mjs'
import { ChangeSet, shortDiff } from './lib/records/change-set.mjs'
import { insertValue, setValue } from './lib/records/json-edit.mjs'
import { COMMIT } from './lib/records/settings.mjs'
import {
  BUILDER, CHECKER, ITEMS, LEDGER, RED, T0, TESTER,
  actuals, agree, at, deferred, implementation, incomplete, json, newSlice, pass, put, record, refused, root, rowOf, statusOf, text, through, validation,
} from './lib/records/testing.mjs'

// ------------------------------------------------------------------ steps

test('a slice goes from its start to validated, and plan, ledger and check agree after every step', () => {
  agree()
  record(0, 'start', 'S-001', '--role', 'implement', '--agent', BUILDER)
  assert.equal(rowOf('S-001 implement'), `in_progress · ${BUILDER} · —`)
  assert.equal(rowOf('S-001 validate'), 'pending · — · —')
  assert.deepEqual([statusOf('S-001'), statusOf('M0')], ['in_progress', 'in_progress'])
  agree()
  implementation('S-001')
  record(30, 'done', 'S-001', '--role', 'implement', '--tokens', '900', '--tools', '7', '--compactions', '0')
  assert.equal(rowOf('S-001 implement'), `implemented · ${BUILDER} · \`delivery/reports/S-001-implementation.md\``)
  agree()
  record(31, 'start', 'S-001', '--role', 'validate', '--agent', CHECKER)
  agree()
  validation('S-001')
  record(41, 'done', 'S-001', '--role', 'validate')
  assert.equal(statusOf('S-001'), 'validated')
  agree()
  assert.deepEqual(actuals(), [
    `S-001,implement,${BUILDER},2030-01-31T09:00:00Z,2030-01-31T09:30:00Z,30,900,7,implemented,0`,
    `S-001,validate,${CHECKER},2030-01-31T09:31:00Z,2030-01-31T09:41:00Z,10,,,PASS,`,
  ])
})

test('an agent that set its own row already is no obstacle', () => {
  record(0, 'start', 'S-001', '--role', 'implement', '--agent', BUILDER)
  implementation('S-001')
  put('PROGRESS.md', text('PROGRESS.md').replace('in_progress', 'implemented'))
  record(5, 'done', 'S-001', '--role', 'implement')
  assert.equal(statusOf('S-001'), 'implemented')
  agree()
})

test('a report that is not finished is never recorded as done', () => {
  record(0, 'start', 'S-001', '--role', 'implement', '--agent', BUILDER)
  refused(/S-001-implementation\.md is missing/, 'done', 'S-001', '--role', 'implement')
  implementation('S-001', 'Status: partial, next: the second feature')
  refused(/begins with "Status: partial, next: the second feature": the agent has not finished/, 'done', 'S-001', '--role', 'implement')
})

test('an incomplete report is refused with what it lacks, and recorded only for a reason that stays in the ledger', () => {
  record(0, 'start', 'S-001', '--role', 'implement', '--agent', BUILDER)
  put('delivery/reports/S-001-implementation.md', 'Status: implemented\nFeatures done: 1 of 2\n\n# S-001 implementation report\n[[FILL: x]]\n')
  const before = text('PROGRESS.md')
  const { code, noted } = record(5, 'done', 'S-001', '--role', 'implement')
  assert.equal(code, 1)
  for (const words of [/S-001 implement is not recorded/, /\[\[FILL: marker/, /only 1 of 2 features/, /criterion S-001 #1 is not mentioned/]) assert.match(noted, words)
  assert.deepEqual([text('PROGRESS.md'), statusOf('S-001'), actuals()], [before, 'in_progress', []])
  assert.equal(record(6, 'done', 'S-001', '--role', 'implement', '--incomplete', 'its agent is | lost').code, 0)
  assert.match(rowOf('S-001 implement'), /^implemented .*implementation\.md`; incomplete: its agent is \| lost$/)
  assert.equal(statusOf('S-001'), 'implemented')
  assert.notDeepEqual(checkAll(root), [], 'the check still asks for the report')
})

test('--incomplete is not a habit: a complete report does not take it', () => {
  record(0, 'start', 'S-001', '--role', 'implement', '--agent', BUILDER)
  implementation('S-001')
  refused(/is complete: leave --incomplete out/, 'done', 'S-001', '--role', 'implement', '--incomplete', 'in a hurry')
  record(0, 'done', 'S-001', '--role', 'implement', '--later')
  implementation('S-001', 'Status: blocked')
  const { code, noted } = record(5, 'apply')
  assert.equal(code, 1, 'a blocked report has to say why')
  assert.match(noted, /does not say why[\s\S]*still put aside: 1/)
})

test('a blocked slice and a rejected one keep their reason and agree with the check', () => {
  record(0, 'start', 'S-001', '--role', 'implement', '--agent', BUILDER)
  implementation('S-001', 'Status: blocked: the key | is missing')
  const { noted } = record(5, 'done', 'S-001', '--role', 'implement')
  assert.match(noted, /blocked: the key \| is missing.*owner-action/)
  assert.match(rowOf('S-001 implement'), /^blocked .*: the key \| is missing$/)
  agree()
  record(9, 'start', 'S-001', '--role', 'implement', '--agent', BUILDER)
  implementation('S-001')
  record(15, 'done', 'S-001', '--role', 'implement')
  record(16, 'start', 'S-001', '--role', 'validate', '--agent', CHECKER)
  validation('S-001', 'REJECT')
  record(20, 'done', 'S-001', '--role', 'validate')
  assert.equal(statusOf('S-001'), 'rejected')
  assert.match(rowOf('S-001 validate'), /^blocked/)
  agree()
})

test('a report and its record have to give the same verdict', () => {
  record(0, 'start', 'S-001', '--role', 'implement', '--agent', BUILDER)
  implementation('S-001')
  record(1, 'done', 'S-001', '--role', 'implement')
  record(1, 'start', 'S-001', '--role', 'validate', '--agent', CHECKER)
  validation('S-001')
  put('delivery/reports/S-001-validation-r1.json', { ...json('delivery/reports/S-001-validation-r1.json'), verdict: 'REJECT' })
  refused(/says PASS and S-001-validation-r1\.json says REJECT/, 'done', 'S-001', '--role', 'validate')
})

test('one step has one agent; a lost one is replaced on purpose, and its time is kept', () => {
  record(0, 'start', 'S-001', '--role', 'implement', '--agent', BUILDER)
  refused(/runs with agent builder01: continue that one, or say --replace/, 'start', 'S-001', '--role', 'implement', '--agent', 'builder02')
  record(12, 'start', 'S-001', '--role', 'implement', '--agent', 'builder02', '--replace')
  assert.match(rowOf('S-001 implement'), /in_progress · builder02/)
  implementation('S-001')
  record(20, 'done', 'S-001', '--role', 'implement')
  assert.deepEqual(actuals().map((l) => l.split(',')).map((c) => [c[2], c[5], c[8]]), [[BUILDER, '12', 'partial'], ['builder02', '8', 'implemented']])
  agree()
})

test('a step may start before its agent has an id, and gets it with the same command', () => {
  assert.match(record(0, 'start', 'S-001', '--role', 'implement').noted, /give S-001 implement its agent/)
  record(2, 'start', 'S-001', '--role', 'implement', '--agent', BUILDER)
  implementation('S-001')
  record(10, 'done', 'S-001', '--role', 'implement')
  assert.equal(actuals()[0].split(',')[5], '10')
})

test('pauses are not measured, and all running agents pause together', () => {
  record(0, 'start', 'S-001', '--role', 'implement', '--agent', BUILDER)
  record(0, 'start', 'T1', '--step', 'A tool', '--agent', 'toolsmith1')
  record(10, 'pause')
  assert.deepEqual(['S-001 implement', 'T1'].map((id) => rowOf(id).split(' · ')[0]), ['paused', 'paused'])
  agree()
  record(70, 'resume', 'S-001')
  assert.match(rowOf('T1'), /^paused/)
  refused(/T9 has no agent that is running or paused/, 'resume', 'T9')
  implementation('S-001')
  record(80, 'done', 'S-001', '--role', 'implement', '--minus', '5')
  assert.equal(actuals()[0].split(',')[5], '15')
})

test('a slice says when something it depends on is not there yet, and a validation needs an implementation', () => {
  assert.match(record(0, 'start', 'S-002', '--role', 'implement', '--agent', BUILDER, '--dry-run').noted, /S-002 depends on S-001, which is planned/)
  refused(/S-001 is planned in research\/plan\/slices\.json, not implemented/, 'start', 'S-001', '--role', 'validate', '--agent', CHECKER)
  refused(/S-001 needs --role/, 'start', 'S-001')
  refused(/slices\.json has no S-099/, 'start', 'S-099', '--role', 'implement')
})

test('kickoff steps and tooling steps get their rows and end by their files', () => {
  put('PROGRESS.md', `${LEDGER}| K2 | Research | in_progress | — | — | — |\n| K3 | Gaps | pending | K2 | — | — |\n`)
  record(0, 'start', 'R1', '--step', 'The market', '--depends', 'K2', '--agent', 'research1', '--output', '`research/research_notes/market.md`')
  assert.ok(text('PROGRESS.md').indexOf('| R1 |') < text('PROGRESS.md').indexOf('| K3 |'), 'R1 lies below K2')
  put('research_notes/market.md', 'Status: in progress\n')
  refused(/market\.md begins with "Status: in progress": the agent has not finished/, 'done', 'R1')
  put('research_notes/market.md', 'Status: complete\n')
  record(8, 'done', 'R1')
  assert.match(actuals()[0], /^R1,kickoff,research1,.*,8,,,done,$/)
  put('PROGRESS.md', `${text('PROGRESS.md')}| K4 | Decisions | pending | K3 | main session | \`research/plan/decisions.json\` |\n`)
  record(9, 'done', 'K4')
  assert.equal(rowOf('K4'), 'done · main session · `research/plan/decisions.json`', 'no agent, no actuals, nothing else changes')
  record(9, 'start', 'T1', '--step', 'A tool', '--agent', 'toolsmith1')
  refused(/reports\/T1\.md is missing/, 'done', 'T1')
  put('delivery/reports/T1.md', 'Status: done\n')
  record(12, 'done', 'T1')
  assert.match(actuals()[1], /^T1,tooling,/)
  agree()
})

test('a file that calls something pending ends only a step that another open row waits for', () => {
  put('PROGRESS.md', `${LEDGER}| K3 | Gaps | in_progress | — | — | — |\n`)
  const report = '`research/reports/gaps-and-recommendations.md`'
  record(0, 'start', 'G2', '--step', 'Gaps and recommendations', '--agent', 'analyst1', '--output', report)
  put('reports/gaps-and-recommendations.md', 'Status: complete, critic pending\n')
  refused(/"Status: complete, critic pending": something is pending there.*--depends G2/, 'done', 'G2')
  record(1, 'row', 'G3', '--step', 'The critic', '--depends', 'G2', '--output', report)
  record(2, 'done', 'G2')
  record(3, 'start', 'G3', '--agent', 'critic001')
  refused(/"Status: complete, critic pending": something is pending there/, 'done', 'G3')
  put('reports/gaps-and-recommendations.md', 'Status: complete, critic done\n')
  record(4, 'done', 'G3')
  assert.match(rowOf('G3'), /^done · critic001/)
})

test('the next step in the ledger is set by command', () => {
  put('PROGRESS.md', `# Run ledger\r\n\r\n## Next step\r\n\r\nK0: write the brief.\r\n\r\nMore words.\r\n\r\n${LEDGER.replaceAll('\n', '\r\n')}`)
  record(0, 'next', 'S-001: `node research/plan/make-brief.mjs S-001`')
  assert.match(text('PROGRESS.md'), /## Next step\r\n\r\nS-001: `node research\/plan\/make-brief\.mjs S-001`\r\n\r\n# Run ledger\r\n/)
  refused(/the next step is missing/, 'next')
  put('PROGRESS.md', LEDGER)
  refused(/PROGRESS\.md has no heading "## Next step"/, 'next', 'x')
})

// ------------------------------------------------------------------ milestones

test('a milestone is tested when all its slices are through; a go ends it and folds its rows', () => {
  through('S-001', 0)
  refused(/M0 cannot be tested yet: S-002 is planned/, 'start', 'M0', '--agent', TESTER)
  through('S-002', 30)
  record(60, 'start', 'M0', '--agent', TESTER)
  assert.equal(statusOf('M0'), 'testing')
  agree()
  pass('M0', 'go')
  record(90, 'done', 'M0')
  assert.equal(statusOf('M0'), 'done')
  assert.equal(rowOf('S-001 implement'), undefined)
  assert.equal(rowOf('M0 e2e'), `done · ${TESTER} · \`delivery/milestones/M0/report.md\`; slices S-001, S-002`)
  assert.equal(json('plan/milestones.json').milestones[0].goNoGo.record, 'research/delivery/milestones/M0/gonogo.json')
  agree()
})

test('a no-go keeps the milestone in testing until its fix slice is through and what failed has run again', () => {
  through('S-001', 0)
  through('S-002', 30)
  record(60, 'start', 'M0', '--agent', TESTER)
  pass('M0', 'no-go', { defects: [deferred('M0-D1')] })
  const { noted } = record(90, 'done', 'M0')
  assert.match(noted, /stays in testing: each deferred defect becomes a fix slice/)
  assert.doesNotMatch(noted, /owner/, 'fix slices come next, not the owner')
  agree()
  assert.match(record(91, 'slice', newSlice(), '--for', 'M0-D1').said, /S-004: Repair it/)
  assert.equal(json('delivery/milestones/M0/defects.json').defects[0].followUp, 'S-004')
  assert.equal(statusOf('M0'), 'testing')
  agree()
  refused(/says no-go/, 'milestone', 'M0', '--status', 'done')
  through('S-004', 92)
  const defects = [deferred('M0-D1', { followUp: 'S-004' })]
  pass('M0', 'go', { defects, run: RED })
  incomplete(/the run is not green \(e2e\)[^]*verify\.mjs --slice M0 --full --after-fix/, 119, 'milestone', 'M0', '--status', 'done')
  pass('M0', 'go', { defects, run: { complete: false } })
  record(120, 'milestone', 'M0', '--status', 'done', '--verdict', 'go')
  assert.equal(statusOf('M0'), 'done')
  agree()
})

test('a release waits at its gate until the owner has signed', () => {
  through('S-003', 0)
  record(30, 'start', 'M1', '--agent', TESTER)
  pass('M1', 'go', { items: ITEMS })
  assert.match(record(60, 'done', 'M1').noted, /waits at its GATE/)
  assert.deepEqual([statusOf('M1'), rowOf('GATE')], ['testing', 'GATE · owner · —'])
  agree()
  refused(/only the owner can say done/, 'milestone', 'M1', '--status', 'done')
  refused(/--output, the owner's answer in their own words, is missing/, 'done', 'GATE')
  refused(/only the kickoff can end at its gate/, 'done', 'GATE', '--ended', '--output', '"stop"')
  refused(/a gate is not started/, 'start', 'GATE')
  pass('M1', 'go', { items: ITEMS, signedAt: '2030-02-01' })
  refused(/the GATE row after M1 e2e is still open/, 'milestone', 'M1', '--status', 'done')
  assert.match(record(69, 'done', 'GATE', '--output', '"ship it"').noted, /record\.mjs milestone M1 --status done/)
  assert.match(rowOf('GATE'), /^done · owner · \d{4}-\d\d-\d\d: "ship it"$/)
  record(70, 'milestone', 'M1', '--status', 'done')
  assert.equal(statusOf('M1'), 'done')
  agree()
})

// ------------------------------------------------------------------ lists

test('follow-ups are added, found, moved and closed, and never land in something finished', () => {
  record(0, 'followup', 'A slow | test', '--by', 'S-001', '--lands', 'S-002')
  assert.match(text('delivery/followups.md'), /\| A slow \\\| test \| S-001 \| S-002 \|\n$/)
  assert.match(record(0, 'followup', '--list', 'S-002').said, /A slow \| test \(raised by S-001/)
  refused(/has this line already/, 'followup', 'A slow | test', '--by', 'S-001', '--lands', 'S-002')
  refused(/--lands is missing/, 'followup', 'Another', '--by', 'S-001')
  record(1, 'followup', '--move', 'a slow', '--lands', 'M1')
  assert.match(record(1, 'followup', '--list', 'M1').said, /A slow/)
  agree()
  record(2, 'followup', '--done', 'A slow')
  assert.match(record(2, 'followup', '--list', 'M1').said, /nothing lands in M1/)
  through('S-001', 5)
  refused(/S-001 is validated, so nothing can land there/, 'followup', 'Late', '--by', 'S-002', '--lands', 'S-001')
})

test('a decision of the owner needs their words', () => {
  record(0, 'decision', 'D01', '--why', 'Taken as recommended')
  assert.match(text('delivery/decisions-log.md'), /\| D01: Which database \| 2030-01-3\d \| Taken as recommended \|/)
  assert.throws(() => record(0, 'decision', 'D01', '--why', 'x', '--status', 'approved'), /the owner’s own words/)
  record(0, 'decision', 'D01', '--why', 'They know it', '--status', 'overridden', '--answer', 'Use the other one')
  const [d] = json('plan/decisions.json').decisions
  assert.deepEqual([d.status, d.ownerAnswer], ['overridden', 'Use the other one'])
  record(0, 'decision', 'Colours come later', '--why', 'No screen needs them yet')
  agree()
})

test('an action of the owner is raised once and done once', () => {
  record(0, 'owner-action', 'Register the domain', '--unblocks', 'M1')
  record(0, 'owner-action', '--done', 'Register')
  assert.match(text('delivery/owner-actions.md'), /\| Register the domain \| M1 \| (2030-\d\d-\d\d) \| \1 \|/)
  assert.throws(() => record(0, 'owner-action', '--done', 'Register'), /was done on/)
  assert.throws(() => record(0, 'owner-action', '--done', 'Buy'), /no line that begins with "Buy"/)
})

test('an action of the owner stands under the heading that says when, and moves up when its time comes', () => {
  const table = '| Action | Unblocks | Raised | Done |\n| --- | --- | --- | --- |\n'
  const under = () => {
    const parts = text('delivery/owner-actions.md').split(/^## /m).slice(1)
    return Object.fromEntries(parts.map((part) => [part.split('\n')[0], [...part.matchAll(/^\| (?!Action|---)(.+?) \| /gm)].map((m) => m[1])]))
  }
  put('delivery/owner-actions.md', `# Owner actions\n\n## Now\n\n${table}\n## Later\n\n${table}\n## Later this year\n\n${table}`)
  const act = (minute, ...args) => record(minute, 'owner-action', ...args)
  refused(/--when takes one heading of .*owner-actions\.md: "Now", "Later", "Later this year"/, 'owner-action', 'A key', '--unblocks', 'M1')
  refused(/--when takes one heading/, 'owner-action', 'A key', '--unblocks', 'M1', '--when', 'Soon')
  act(0, 'A key | for mail', '--unblocks', 'M1', '--when', 'later')
  act(0, 'A domain', '--unblocks', 'M2', '--when', 'later this')
  act(0, 'A name', '--unblocks', 'S-002', '--when', 'Now')
  assert.deepEqual(under(), { Now: ['A name'], Later: ['A key \\| for mail'], 'Later this year': ['A domain'] })
  refused(/has this line already/, 'owner-action', 'A domain', '--unblocks', 'M2', '--when', 'Now')
  refused(/--when takes one heading/, 'owner-action', '--move', 'A key')
  refused(/stands under "Later" already/, 'owner-action', '--move', 'A key', '--when', 'Later')
  act(1, '--move', 'A key', '--when', 'now')
  assert.deepEqual(under(), { Now: ['A name', 'A key \\| for mail'], Later: [], 'Later this year': ['A domain'] })
  assert.match(text('delivery/owner-actions.md'), /\| A key \\\| for mail \| M1 \| 2030-\d\d-\d\d \| \|/)
  refused(/--when goes with a new action or with --move/, 'owner-action', '--done', 'A key', '--when', 'Now')
  act(2, '--done', 'A key')
  refused(/was done on/, 'owner-action', '--move', 'A key', '--when', 'Later')
  put('delivery/owner-actions.md', `# Owner actions\n\n${table}`)
  refused(/has one list and no headings: leave --when out/, 'owner-action', 'A key', '--unblocks', 'M1', '--when', 'Now')
})

test('a new slice gets the next free id and its place, and a finished milestone takes none', () => {
  record(0, 'slice', newSlice({ title: 'Split off' }), '--after', 'S-001')
  assert.deepEqual(json('plan/slices.json').slices.map((s) => s.id), ['S-001', 'S-004', 'S-002', 'S-003'])
  assert.deepEqual(json('plan/milestones.json').milestones[0].sliceIds, ['S-001', 'S-004', 'S-002'])
  put('given.json', { ...json('new.json'), id: 'S-001' })
  refused(/S-001 is taken; the next free id is S-005/, 'slice', at('given.json'))
  refused(/has no M9/, 'slice', newSlice({ milestone: 'M9' }))
})

// ------------------------------------------------------------------ safety

test('a dry run shows the change and writes nothing', () => {
  const before = text('PROGRESS.md')
  const { said } = record(0, 'start', 'S-001', '--role', 'implement', '--agent', BUILDER, '--dry-run')
  assert.match(said, /\+ \| S-001 implement \| Slice S-001 \| in_progress \| — \| builder01 \| — \|/)
  assert.match(said, /-\s+"status": "planned"/)
  assert.equal(text('PROGRESS.md'), before)
  assert.throws(() => text('delivery/logs/records/runs.jsonl'))
})

test('while a check runs in this tree a command that would spoil it is refused, and can wait', () => {
  const owner = { pid: process.pid, host: hostname(), label: 'verify S-009', slice: 'S-009', tree: root, since: T0 }
  mkdirSync(join(root, 'state/machine.lock'), { recursive: true })
  writeFileSync(join(root, 'state/machine.lock/owner.json'), JSON.stringify(owner))
  refused(/verify S-009 .* is checking this tree.*--later/, 'start', 'S-001', '--role', 'implement', '--agent', BUILDER)
  put('delivery/delivery.config.json', { verify: { records: ['research/delivery/*.md'] } })
  record(1, 'followup', 'A record that no run looks at', '--by', 'S-001', '--lands', 'S-002')

  record(3, 'start', 'S-001', '--role', 'implement', '--agent', BUILDER, '--later')
  assert.equal(statusOf('S-001'), 'planned')
  rmSync(join(root, 'state/machine.lock'), { recursive: true })
  record(30, 'apply')
  assert.match(rowOf('S-001 implement'), /^in_progress/)
  implementation('S-001')
  record(33, 'done', 'S-001', '--role', 'implement')
  assert.equal(actuals()[0].split(',')[5], '30', 'the time is the one of the command, not of apply')
  assert.match(record(34, 'apply').said, /nothing was put aside/)
})

test('of commands put aside, the first refused one stays with all after it', () => {
  record(0, 'followup', 'One', '--by', 'S-001', '--lands', 'S-002', '--later')
  record(0, 'done', 'S-001', '--role', 'implement', '--later')
  record(0, 'followup', 'Two', '--by', 'S-001', '--lands', 'S-002', '--later')
  assert.throws(() => record(5, 'apply'), /no row "S-001 implement" \(still put aside: 2,/)
  assert.match(text('delivery/followups.md'), /One/)
  assert.doesNotMatch(text('delivery/followups.md'), /Two/)
})

test('wrong use is one line', () => {
  for (const [expected, ...argv] of [
    [/"begin" is not a command/, 'begin'],
    [/one word too many: put a text in quotes/, 'followup', 'A', 'B'],
    [/Unknown option '--colour'/, 'start', 'S-001', '--colour'],
    [/--tokens takes a whole number/, 'done', 'S-001', '--role', 'implement', '--tokens', '9k'],
    [/--at takes a time like/, 'pause', '--at', 'yesterday'],
    [/--agent takes the agent's id/, 'start', 'S-001', '--role', 'implement', '--agent', 'the, builder'],
    [/no agent is in progress/, 'pause'],
    [/used one at a time/, 'pause', '--later', '--dry-run'],
  ])
    refused(expected, ...argv)
  assert.match(record(0, '--help').said, /record\.mjs <command>/)
})

// ------------------------------------------------------------------ the parts

test('files with Windows line ends keep them, and only the row that changes changes', () => {
  put('PROGRESS.md', `${LEDGER}| T1 | A \\| B | pending | — | — | — |\n| T2 | Other | pending | — | — | — |`.replaceAll('\n', '\r\n'))
  record(0, 'start', 'T1', '--agent', 'toolsmith1')
  record(0, 'start', 'T3', '--step', 'New', '--agent', 'toolsmith2')
  assert.equal(
    text('PROGRESS.md'),
    `${LEDGER}| T1 | A \\| B | in_progress | — | toolsmith1 | — |\n| T2 | Other | pending | — | — | — |\n| T3 | New | in_progress | — | toolsmith2 | — |`.replaceAll('\n', '\r\n'),
  )
})

test('a table a formatter lined up stays in line', () => {
  const lined = '| Item   | Lands in |\n| ------ | -------- |\n| A slow | S-001    |\n'
  assert.equal(setCells(lined, 2, { 1: 'S-02' }), lined.replace('S-001', 'S-02 '))
  assert.equal(setCells('| A | Status |\n| --- | --- |\n| 1 | paused |\n', 2, { 1: 'done' }), '| A | Status |\n| --- | --- |\n| 1 | done |\n')
  assert.equal(cellText('two\nlines | and \\| pipes'), 'two lines \\| and \\| pipes')
  assert.throws(() => insertRow('no table', ['Item'], ['x'], { file: 'a.md' }), /a\.md has no table/)
  assert.throws(() => tableRows('| A | B |\n| --- | --- |\n| 1 | 2 | 3 |', ['A', 'B'], 'a.md'), /a\.md:3 has 3 cells, not 2/)
})

test('one value in a JSON file changes and every other character stays', () => {
  const written = '{\n\t"list": [ {"a": "x \\" ]"}, {"a": 1} ],\n\t"ids": ["S-1", "S-2"], "none": []\n}\n'
  assert.equal(setValue(written, ['list', 1, 'a'], null), written.replace('"a": 1', '"a": null'))
  assert.equal(insertValue(written, ['ids'], 'S-3', 1), written.replace('"S-1", ', '"S-1", "S-3", '))
  assert.deepEqual(JSON.parse(insertValue(written, ['none'], { b: 2 })).none, [{ b: 2 }])
  assert.throws(() => setValue(written, ['list', 5], 1), /the file has no "list\.5"/)
})

test('a file somebody else wrote meanwhile is not overwritten', () => {
  const set = new ChangeSet(root)
  set.edit('research/PROGRESS.md', (t) => `${t}mine\n`)
  put('PROGRESS.md', `${LEDGER}theirs\n`)
  assert.throws(() => set.commit(), /changed by someone else just now; nothing was written/)
  assert.match(text('PROGRESS.md'), /theirs/)
})

test('the diff shows what differs, near the place', () => {
  assert.deepEqual(shortDiff('a\nb\nc\nd\n', 'a\nB\nc\nd\ne\n'), ['@@ line 2', '- b', '+ B', '@@ line 5', '+ e'])
  assert.ok(shortDiff('x'.repeat(500), `${'x'.repeat(499)}y`)[2].endsWith('xy'))
})

test('the subject names the weightiest change first and never gets too long', () => {
  const plan = (...status) => status.map((s, i) => ({ id: `S-00${i + 1}`, status: s }))
  const said = phrases({ validated: (id) => `${id} is good`, in_progress: (id) => `start ${id}` }, plan('implemented', 'planned'), plan('validated', 'in_progress'))
  assert.equal(subjectFor(said), 'chore(delivery): S-001 is good; start S-002')
  // A release that waits for its owner stays in testing: what is new is the go, not the pass.
  const read = (goNoGo) => milestonesIn(JSON.stringify({ milestones: [{ id: 'M0', status: 'testing', goNoGo }] }))
  assert.deepEqual(phrases({ go: (id) => `${id} go`, testing: (id) => `${id} begins` }, read(null), read({ verdict: 'go' })), ['M0 go'])
  assert.equal(subjectFor([]), 'chore(delivery): update the records')
  assert.ok(subjectFor(Array(20).fill('start S-001')).length <= COMMIT.maxSubject)
})
