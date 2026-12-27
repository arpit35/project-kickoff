// What record.mjs asks for before it writes "done": the run behind a report, an open gate, a complete new slice.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { contextTokens } from '../../plan/context-budget.mjs'
import { commitAll, projectWith, script, writeDocs } from '../../plan/lib/testing.mjs'
import { settingsOf } from './lib/records/settings.mjs'
import {
  BUILDER, CHECKER, ITEMS, LEDGER, RED, TESTER,
  actuals, agree, at, deferred, edit, implementation, incomplete, json, later, newSlice, pass, put, record, refused, root, rowOf, slice, statusOf,
  summary, text, through, useRoot, validation,
} from './lib/records/testing.mjs'
import { fingerprint, treeMap } from './lib/repo.mjs'
import { main } from './record.mjs'

const build = (id = 'S-001') => {
  record(0, 'start', id, '--role', 'implement', '--agent', BUILDER)
  implementation(id)
}
const validate = (id = 'S-001') => {
  build(id)
  record(5, 'done', id, '--role', 'implement')
  record(6, 'start', id, '--role', 'validate', '--agent', CHECKER)
  validation(id)
}
const DONE = ['done', 'S-001', '--role']
const drop = (path) => rmSync(at(path))

// ------------------------------------------------------------------ the run behind a report

test('a report whose run is red is recorded only for a reason, and a PASS on a red run never', () => {
  build()
  summary('S-001', 'own', RED)
  incomplete(/summary-own\.json: the run is not green \(e2e\)/, 5, ...DONE, 'implement')
  record(5, ...DONE, 'implement', '--incomplete', 'an older test fails too: follow-up written')
  assert.match(rowOf('S-001 implement'), /incomplete: an older test fails too/)

  record(6, 'start', 'S-001', '--role', 'validate', '--agent', CHECKER)
  validation('S-001')
  for (const [extra, expected] of [
    [RED, /summary-check\.json: the run is not green/],
    [{ final: false }, /summary-check\.json: the run is not final/],
  ]) {
    summary('S-001', 'check', extra)
    incomplete(expected, 9, ...DONE, 'validate')
    refused(/a PASS needs a run that is green and final: .*summary-check\.json/, ...DONE, 'validate', '--incomplete', 'in a hurry')
  }
  assert.equal(statusOf('S-001'), 'implemented')
})

test('a run whose log is not on this machine needs a reason, and then the records agree', () => {
  validate()
  drop('delivery/logs/S-001/summary-check.json')
  incomplete(/no log of this run is here/, 9, ...DONE, 'validate')
  record(9, ...DONE, 'validate', '--incomplete', 'it ran on the other machine')
  assert.match(rowOf('S-001 validate'), /^validated .*; incomplete: it ran on the other machine$/)
  agree()
})

test('a PASS holds for the files the check saw, not for later ones', () => {
  spawnSync('git', ['init', '-q'], { cwd: root })
  put('delivery/logs/.gitignore', '*\n')
  writeFileSync(join(root, 'app.js'), 'one\n')
  validate()
  const map = treeMap({ cwd: root, records: settingsOf({}).runRecords })
  const treeId = fingerprint(map)
  summary('S-001', 'check', { run: { treeId } })
  put(`delivery/logs/S-001/trees/${treeId}.json`, map)
  writeFileSync(join(root, 'app.js'), 'two\n')
  incomplete(/files changed since the run: app\.js/, 9, ...DONE, 'validate')
  writeFileSync(join(root, 'app.js'), 'one\n')
  assert.equal(record(9, ...DONE, 'validate').code, 0)
})

test('a PASS that says no check ran is not recorded', () => {
  validate()
  edit('delivery/reports/S-001-validation-r1.json', (r) => (r.checks = { run: 0, passed: 0 }))
  incomplete(/a PASS rests on a check that ran/, 9, ...DONE, 'validate')
})

test('nobody validates what they built, whenever their id is given', () => {
  build()
  record(3, 'start', 'S-001', '--role', 'implement', '--agent', 'builder02', '--replace')
  record(5, ...DONE, 'implement')
  const own = /built S-001, so somebody else validates it/
  refused(own, 'start', 'S-001', '--role', 'validate', '--agent', 'builder02')
  refused(own, 'start', 'S-001', '--role', 'validate', '--agent', BUILDER)
  record(6, 'start', 'S-001', '--role', 'validate')
  refused(own, 'start', 'S-001', '--role', 'validate', '--agent', 'builder02')
  validation('S-001')
  refused(own, ...DONE, 'validate', '--agent', 'builder02')
  record(9, ...DONE, 'validate', '--agent', CHECKER)
  agree()
})

test('what a validator leaves to the owner stands in a list before the slice is validated', () => {
  validate()
  edit('delivery/reports/S-001-validation-r1.json', (r) => (r.blockedByOwner = ['S-001 #1']))
  incomplete(/asks the owner for something that no list holds[^]*"S-001 #1"/, 9, ...DONE, 'validate')
  record(9, 'owner-action', 'The key of the mail service', '--unblocks', 'S-001 #1')
  assert.equal(record(9, ...DONE, 'validate').code, 0)
})

// ------------------------------------------------------------------ the go of a milestone

/** M1, the end of its release, in the hands of its tester. */
const testing = () => {
  through('S-003', 0)
  record(30, 'start', 'M1', '--agent', TESTER)
}

test('the owner is asked to sign a release only when its go rests on evidence', () => {
  testing()
  for (const [expected, given, change = () => {}] of [
    [/0 items answer 1 release-gate items/, {}],
    [/item 1 is fail/, { items: [{ ...ITEMS[0], result: 'fail' }] }],
    [/the last run before a release gate has to be a complete one/, { items: ITEMS, run: { complete: false } }],
    [/summary-full\.json: the run is not green \(e2e\)/, { items: ITEMS, run: RED }],
    [/runOfRecord\.ok is true, and the log says false/, { items: ITEMS, run: RED }, (r) => (r.runOfRecord = { ok: true, final: true, complete: true })],
    [/"commit" still has a \[\[FILL: marker/, { items: ITEMS }, (r) => (r.commit = '[[FILL: sha]]')],
    [/a go leaves nothing open, and M1-D1/, { items: ITEMS, defects: [deferred('M1-D1')] }],
  ]) {
    pass('M1', 'go', given)
    edit('delivery/milestones/M1/gonogo.json', change)
    incomplete(expected, 60, 'done', 'M1')
    refused(/a milestone’s verdict needs all its evidence/, 'done', 'M1', '--incomplete', 'later')
  }
  assert.equal(rowOf('GATE'), undefined)
})

test('one answer given twice is one answer', () => {
  edit('plan/milestones.json', ({ milestones }) => (milestones[1].releaseGate = ['It works.', 'It can be restored.']))
  testing()
  pass('M1', 'go', { items: [ITEMS[0], ITEMS[0]] })
  incomplete(/1 items answer 2 release-gate items/, 60, 'done', 'M1')
})

test('only the log of a milestone may be missing, for a reason that stays', () => {
  testing()
  pass('M1', 'go', { items: ITEMS })
  drop('delivery/logs/M1/summary-full.json')
  incomplete(/no log of this run is here/, 60, 'done', 'M1')
  record(60, 'done', 'M1', '--incomplete', 'the pass ran on the other machine')
  assert.match(rowOf('M1 e2e'), /^done .*incomplete: the pass ran on the other machine$/)
  agree()
})

test('a no-go keeps what the tester left open in sight', () => {
  testing()
  pass('M1', 'no-go', { run: RED, defects: [deferred('M1-D1')] })
  put('delivery/milestones/M1/report.md', 'Verdict: no-go\n\n# M1 milestone report\n\n[[FILL: what failed]]\n')
  incomplete(/report\.md: a \[\[FILL: marker/, 60, 'done', 'M1')
})

test('the run after the fix slices is evidence like any other', () => {
  through('S-001', 0)
  through('S-002', 30)
  record(60, 'start', 'M0', '--agent', TESTER)
  pass('M0', 'no-go', { run: RED, defects: [deferred('M0-D1')] })
  record(90, 'done', 'M0')
  record(91, 'slice', newSlice(), '--for', 'M0-D1')
  through('S-004', 92)
  const defects = [deferred('M0-D1', { followUp: 'S-004' })]
  pass('M0', 'go', { defects, run: RED })
  refused(/a milestone’s verdict needs all its evidence/, 'milestone', 'M0', '--status', 'done', '--incomplete', 'later')
  pass('M0', 'go', { defects, run: { complete: false } })
  drop('delivery/logs/M0/summary-full.json')
  incomplete(/no log of this run is here/, 120, 'milestone', 'M0', '--status', 'done')
  record(120, 'milestone', 'M0', '--status', 'done', '--incomplete', 'the pass ran on the other machine')
  assert.equal(statusOf('M0'), 'done')
})

test('a release that was repaired gets its gate, and is done only when that row is', () => {
  testing()
  pass('M1', 'no-go', { run: RED, defects: [deferred('M1-D1')] })
  record(60, 'done', 'M1')
  record(61, 'slice', newSlice({ milestone: 'M1' }), '--for', 'M1-D1')
  through('S-004', 62)
  const defects = [deferred('M1-D1', { followUp: 'S-004' })]
  pass('M1', 'go', { items: ITEMS, defects, run: { complete: false } })
  incomplete(/has to be a complete one/, 90, 'milestone', 'M1', '--status', 'done')
  // The date alone opens nothing: the owner's words stand in the gate's row.
  pass('M1', 'go', { items: ITEMS, defects, signedAt: '2030-02-01' })
  assert.match(record(91, 'milestone', 'M1', '--status', 'done').noted, /waits at its GATE/)
  assert.deepEqual([statusOf('M1'), rowOf('GATE'), rowOf('M1 e2e').split(' ')[0]], ['testing', 'GATE · owner · —', 'done'])
  agree()
  refused(/the GATE row after M1 e2e is still open/, 'milestone', 'M1', '--status', 'done')
  record(92, 'done', 'GATE', '--output', '2030-02-01: "ship it"')
  record(92, 'milestone', 'M1', '--status', 'done')
  assert.equal(statusOf('M1'), 'done')
  agree()
})

test('a project that has to keep its records folds no rows', () => {
  put('delivery/delivery.config.json', { records: { fold: false } })
  through('S-001', 0)
  through('S-002', 30)
  record(60, 'start', 'M0', '--agent', TESTER)
  pass('M0', 'go')
  record(90, 'done', 'M0')
  assert.deepEqual([statusOf('M0'), rowOf('M0 e2e').split(' ')[0]], ['done', 'done'])
  assert.match(rowOf('S-001 validate'), /^validated/)
  agree()
})

// ------------------------------------------------------------------ gates

test('nothing that waits for a gate starts or ends while it is shut', () => {
  const gate = (status) => `| GATE | The plan | ${status} | K8 | owner | — |\n| K9 | After it | pending | GATE | main session | — |\n`
  put('PROGRESS.md', `${LEDGER}| K2 | Research | done | — | — | — |\n| K7 | The page | pending | K2 | — | — |\n${gate('GATE')}\n## Building\n\n${LEDGER.split('\n').slice(2, 4).join('\n')}\n| T1 | A tool | pending | — | — | — |\n`)
  const shut = /GATE "The plan" in research\/PROGRESS\.md is not open: only the owner/
  refused(shut, 'start', 'S-001', '--role', 'implement', '--agent', BUILDER)
  refused(shut, 'start', 'T1', '--agent', 'toolsmith1')
  refused(shut, 'start', 'R1', '--step', 'Look again', '--depends', 'K9', '--agent', 'research1')
  refused(shut, 'done', 'K9')
  record(0, 'start', 'R1', '--step', 'Look before', '--depends', 'K8', '--agent', 'research1')
  refused(/K7 is pending.*: what stands above the GATE "The plan" ends first/, 'done', 'GATE', '--output', '"yes"')
  record(1, 'done', 'K7', '--output', 'not needed: the plan is small')
  record(1, 'done', 'R1')
  record(1, 'done', 'GATE', '--output', '"yes"')
  record(1, 'done', 'K9')
  record(1, 'row', 'GATE', '--step', 'The next plan', '--depends', 'K9')
  assert.match(text('PROGRESS.md'), /\| K9 [^\n]*\n\| GATE \| The next plan \| GATE \| K9 \| owner \| — \|\n/)
  refused(/GATE "The next plan"/, 'start', 'S-001', '--role', 'implement', '--agent', BUILDER)
  refused(/a gate has only --step, --depends and --after/, 'row', 'GATE', '--step', 'x', '--status', 'pending')
  record(1, 'done', 'GATE', '--output', '"yes"')
  record(1, 'start', 'S-001', '--role', 'implement', '--agent', BUILDER)
  assert.match(rowOf('S-001 implement'), /^in_progress/)
})

test('a project that ends at a gate of the kickoff is told what it still owes its owner, here as in ledger.mjs', () => {
  put('PROGRESS.md', `## Next step\n\nK9\n\n${LEDGER}| GATE | The plan | GATE | K8 | owner | — |\n`)
  const { noted } = record(1, 'done', 'GATE', '--ended', '--output', '"no"')
  for (const what of ['## Decided', 'research/reports/first-steps.html', 'README.md']) assert.ok(noted.includes(what), noted)
  assert.doesNotMatch(noted, /nothing else is to do/)
})

test('no slice of the next release starts before the owner has opened the gate of the last one', () => {
  edit('plan/slices.json', ({ slices }) => slices.push(slice('S-005', 'M2')))
  edit('plan/milestones.json', ({ milestones }) => milestones.push({ ...milestones[0], id: 'M2', release: 'v1', sliceIds: ['S-005'] }))
  testing()
  pass('M1', 'go', { items: ITEMS })
  record(60, 'done', 'M1')
  const next = ['start', 'S-005', '--role', 'implement', '--agent', 'builder02']
  refused(/GATE "Release MVP: the owner signs it" in research\/PROGRESS\.md is not open/, ...next)
  record(61, 'start', 'S-001', '--role', 'implement', '--agent', BUILDER)
  record(62, 'done', 'GATE', '--output', '"ship it"')
  record(62, ...next)
  assert.equal(statusOf('S-005'), 'in_progress')
})

// ------------------------------------------------------------------ slices, decisions, pages

test('a new slice is written only when nothing is missing in it, with its context figure', () => {
  put('thin.json', { title: 'Repair it', milestone: 'M0' })
  incomplete(/the new slice is not complete[^]*S-004: "summary" is empty[^]*"writeSet" is empty/, 0, 'slice', at('thin.json'))
  record(1, 'slice', newSlice())
  const added = json('plan/slices.json').slices.find((s) => s.id === 'S-004')
  const plan = { config: {}, features: [], slices: json('plan/slices.json').slices }
  assert.equal(added.estimate.contextTokens, contextTokens(added, plan))
})

test('a defect of a pass gets its slice after the verdict is recorded, so that the milestone stays in testing', () => {
  testing()
  pass('M1', 'no-go', { run: RED, defects: [deferred('M1-D1')] })
  refused(/record the verdict first: record\.mjs done M1/, 'slice', newSlice({ milestone: 'M1' }), '--for', 'M1-D1')
  record(60, 'done', 'M1')
  record(61, 'slice', newSlice({ milestone: 'M1' }), '--for', 'M1-D1')
  assert.equal(statusOf('M1'), 'testing')
})

test('the log of decisions has the words of the owner', () => {
  record(0, 'decision', 'D01', '--why', 'They know it', '--status', 'approved', '--answer', 'Yes, that one')
  assert.match(text('delivery/decisions-log.md'), /\| They know it\. The owner: “Yes, that one” \|/)
})

/** A project with a whole plan and empty records. */
const wholeProject = (t, settings = {}) => {
  const lists = ['PROGRESS.md', 'delivery/actuals.csv', 'delivery/decisions-log.md', 'delivery/owner-actions.md', 'plan/delivery-process.md']
  const docs = Object.fromEntries(lists.map((path) => [`research/${path}`, text(path)]))
  useRoot(projectWith(t))
  writeDocs(root, { ...docs, '.gitignore': 'state\nresearch/delivery/logs\n' })
  edit('delivery/delivery.config.json', (c) => Object.assign(c, settings))
  assert.equal(script('build-roadmap.mjs', root).status, 0)
}

test('the pages of the plan follow a change of its state', (t) => {
  wholeProject(t)
  const fresh = () => assert.equal(script('build-roadmap.mjs', root, '--check').status, 0)
  record(0, 'start', 'S-001', '--role', 'implement', '--agent', BUILDER)
  fresh()
  record(1, 'followup', 'A slow test', '--by', 'S-001', '--lands', 'S-002')
  fresh()
  edit('plan/areas.json', (d) => (d.areas = []))
  implementation('S-001')
  const { code, noted } = record(9, ...DONE, 'implement')
  assert.deepEqual([code, statusOf('S-001')], [0, 'implemented'], 'the step is recorded all the same')
  assert.match(noted, /pages of the plan were not built again.*record\.mjs after/)
})

test('after formats what changed, checks it, and says what to commit in the project’s own form', (t) => {
  const format = ['node', 'format.mjs', '{file}']
  wholeProject(t, { records: { format }, commit: { pattern: '^ABC-\\d+ ', recordsPrefix: 'ABC-1 records: ' } })
  writeFileSync(
    join(root, 'format.mjs'),
    "import { appendFileSync } from 'node:fs'\nfor (const file of process.argv.slice(2)) appendFileSync('formatted.txt', `${file}\\n`)\n",
  )
  commitAll(root)
  record(0, 'start', 'S-001', '--role', 'implement', '--agent', BUILDER)
  const { code, said } = record(1, 'after')
  assert.equal(code, 0, said)
  assert.equal(readFileSync(join(root, 'formatted.txt'), 'utf8'), 'research/PROGRESS.md\n', 'the plan has its own form')
  assert.match(said, /Subject: ABC-1 records: start S-001/)
  assert.doesNotMatch(said, /Sizes:/)
})

test('after passes on what the finished slices say about the sizes, also when all is good', (t) => {
  wholeProject(t)
  edit('plan/slices.json', (d) => (d.slices[0].status = 'validated'))
  const head = text('delivery/actuals.csv').split('\n')[0]
  put('delivery/actuals.csv', `${head}\nS-001,implement,${BUILDER},x,y,10,50000,30,implemented,0\n`)
  assert.match(record(1, 'after').said, /^context-budget\.mjs: good\n {2}Sizes: too high\..*plan\.sizing\.scale/m)
})

test('after passes on what somebody has to do although every check is green', (t) => {
  wholeProject(t)
  put('delivery/templates/standing-rules-digest.md', '<!-- made from: research/plan/delivery-process.md sections 6 @ 0123456789ab -->\n')
  assert.match(record(1, 'after').said, /^check-records\.mjs: good\n {2}to do: .*standing-rules-digest\.md: sections 6 of .* have changed/m)
})

// ------------------------------------------------------------------ safety

test('a command that is put aside while the others are carried out is not lost', () => {
  record(0, 'followup', 'One', '--by', 'S-001', '--lands', 'S-002', '--later')
  let once = false
  const say = () => {
    if (once) return
    once = true
    record(1, 'followup', 'Two', '--by', 'S-001', '--lands', 'S-002', '--later')
  }
  main(['apply'], { root, now: later(2), say, warn: () => {} })
  record(3, 'apply')
  const list = text('delivery/followups.md')
  assert.deepEqual([list.split('| One |').length, list.split('| Two |').length], [2, 2], 'each of them once')
})

test('a project in a subfolder of another repository is refused in one sentence', () => {
  spawnSync('git', ['init', '-q'], { cwd: root })
  const inner = join(root, 'inner')
  mkdirSync(inner)
  assert.throws(() => main(['pause'], { root: inner, say: () => {}, warn: () => {} }), /inside a bigger git repository/)
})

test('a wrong setting is named', () => {
  put('delivery/delivery.config.json', { records: { fold: 'no' } })
  refused(/records\.fold in delivery\.config\.json has to be true or false/, 'pause')
  put('delivery/delivery.config.json', '{')
  refused(/delivery\.config\.json is not valid JSON/, 'pause')
  assert.deepEqual(actuals(), [])
})
