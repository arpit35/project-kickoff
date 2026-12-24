// The small project on which record.mjs is tried: three slices in two milestones, and the files that agents leave
// behind. Every test gets a new one; `root` is its folder.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, beforeEach } from 'node:test'

import { checkAll } from '../../check-records.mjs'
import { main } from '../../record.mjs'
import { tableRows } from '../../../../plan/lib/table.mjs'
import { UsageError } from '../repo.mjs'

const HEAD = 'slice,role,agentId,startedAt,finishedAt,durationMin,totalTokens,toolUses,verdict,compactions'
export const LEDGER = `# Run ledger

| ID | Step | Status | Depends on | Agent ID | Output |
| --- | --- | --- | --- | --- | --- |
| K8 | Hand-over | done | — | main session | the first brief |
`
export const T0 = '2030-01-31T09:00:00.000Z'
export const [BUILDER, CHECKER, TESTER] = ['builder01', 'checker01', 'tester01']
export const COMMIT = '0123456789abcdef0123456789abcdef01234567'

const base = mkdtempSync(join(tmpdir(), 'record-'))
after(() => rmSync(base, { recursive: true, force: true }))
export let root
let n = 0

/** Another folder as the project of this test, such as one with a whole plan. */
export const useRoot = (folder) => (root = folder)
export const at = (path) => join(root, 'research', ...path.split('/'))
export const text = (path) => readFileSync(at(path), 'utf8')
export const json = (path) => JSON.parse(text(path))
export const put = (path, content) => {
  mkdirSync(dirname(at(path)), { recursive: true })
  writeFileSync(at(path), typeof content === 'string' ? content : `${JSON.stringify(content, null, 2)}\n`)
}
export const edit = (path, change) => {
  const data = json(path)
  change(data)
  put(path, data)
}
export const later = (minutes) => new Date(Date.parse(T0) + minutes * 60_000).toISOString()

const command = (minutes, argv, io) => main(argv, { root, now: later(minutes), claudeDir: join(root, 'claude'), ...io })
/** Runs one command, `minutes` after T0: `{ code, said, noted }`. */
export function record(minutes, ...argv) {
  const [said, noted] = [[], []]
  const code = command(minutes, argv, { say: (l) => said.push(l), warn: (l) => noted.push(l) })
  return { code, said: said.join('\n'), noted: noted.join('\n') }
}

const files = ['PROGRESS.md', 'plan/slices.json', 'plan/milestones.json', 'delivery/actuals.csv', 'delivery/followups.md']
/** The command is refused with these words, tells of nothing that did not happen, and no record has changed. */
export function refused(expected, ...argv) {
  const before = files.map(text)
  const warn = (line) => assert.fail(`refused, but first it said: ${line}`)
  assert.throws(
    () => command(1, argv, { say: () => {}, warn }),
    (e) => e instanceof UsageError && expected.test(e.message) && !e.message.includes('\n'),
    argv.join(' '),
  )
  assert.deepEqual(files.map(text), before)
}
/** The command ends with 1 because something is not complete: it says so in these words, and no record has changed. */
export function incomplete(expected, minutes, ...argv) {
  const before = files.map(text)
  const { code, noted } = record(minutes, ...argv)
  assert.equal(code, 1, argv.join(' '))
  assert.match(noted, expected)
  assert.deepEqual(files.map(text), before)
}

/** The ledger's row as `status · agent · output`. */
export const rowOf = (id) => {
  const cells = tableRows(text('PROGRESS.md'), ['ID', 'Step', 'Status', 'Depends on', 'Agent ID', 'Output'], 'ledger')
  const row = cells.find((r) => r.cells[0] === id)?.cells
  return row && `${row[2]} · ${row[4]} · ${row[5]}`
}
export const statusOf = (id) => {
  const file = id.startsWith('S') ? 'slices' : 'milestones'
  return json(`plan/${file}.json`)[file].find((x) => x.id === id).status
}
export const actuals = () => text('delivery/actuals.csv').trim().split('\n').slice(1)
/** The project's own check of its records has nothing to say. */
export const agree = () => assert.deepEqual(checkAll(root), [])

// ------------------------------------------------------------------ what agents leave behind

/** The summary verify.mjs writes for a run. */
export const summary = (id, name, extra = {}) =>
  put(`delivery/logs/${id}/summary-${name}.json`, { version: 1, slice: id, name, ok: true, final: true, complete: name === 'full', steps: {}, ...extra })
export const RED = { ok: false, final: false, steps: { e2e: { step: 'e2e', ok: false } } }

export function implementation(id, first = 'Status: implemented') {
  put(`delivery/reports/${id}-implementation.md`, `${first}\nFeatures done: 0 of 0\n\n# ${id} implementation report\n\n${id} #1 works\n`)
  summary(id, 'own')
}
export const deferred = (id, extra = {}) =>
  ({ id, severity: 'minor', area: 'docs', summary: 'x', fixedBy: null, deferred: true, reason: 'too large', followUp: null, ...extra })
export function validation(id, verdict = 'PASS', defects = []) {
  const table = `| Criterion | Evidence | Met |\n| --- | --- | --- |\n| ${id} #1 | a test | yes |\n`
  const boxes = '| Box | Result | Evidence or reason |\n| --- | --- | --- |\n| Criteria | met | a test |\n'
  put(
    `delivery/reports/${id}-validation.md`,
    `Verdict: ${verdict}\n\n# ${id} validation report\n\n${table}\n${boxes}\n${defects.map((d) => d.id).join(', ')}\n`,
  )
  const checks = { run: 3, passed: 3 }
  put(`delivery/reports/${id}-validation-r1.json`, { slice: id, round: 1, validationTier: 'full', verdict, defects, checks })
  summary(id, 'check')
}
export function pass(id, verdict, { signedAt = null, defects = [], items = [], run = {} } = {}) {
  const { ok, final, complete } = { ok: true, final: true, complete: true, ...run }
  const ownerSignOff = { required: true, signedAt }
  put(`delivery/milestones/${id}/report.md`, `Verdict: ${verdict}\n\n# ${id} milestone report\n`)
  put(`delivery/milestones/${id}/defects.json`, { milestone: id, defects })
  put(`delivery/milestones/${id}/gonogo.json`, { milestone: id, commit: COMMIT, verdict, runOfRecord: { ok, final, complete }, items, ownerSignOff })
  summary(id, 'full', run)
}
/** The answer to the one gate item of M1. */
export const ITEMS = [{ id: 1, item: 'It works.', result: 'pass', evidence: 'research/PROGRESS.md' }]

/** A slice from its start to its validation, in the usual way. */
export function through(id, from) {
  record(from, 'start', id, '--role', 'implement', '--agent', BUILDER)
  implementation(id)
  record(from + 10, 'done', id, '--role', 'implement')
  record(from + 11, 'start', id, '--role', 'validate', '--agent', CHECKER)
  validation(id)
  record(from + 20, 'done', id, '--role', 'validate')
}

export const slice = (id, milestone, extra = {}) => ({
  ...{ id, title: `Slice ${id}`, milestone, featureIds: [], kind: 'fullstack', validationTier: 'full' },
  ...{ summary: 'What it delivers.', scope: { in: ['This.'], out: [] }, dependsOn: [], acceptance: ['It works'] },
  ...{ tests: { unit: ['It works.'] }, uiTooling: false, decisionRefs: [], writeSet: [`src/${id.toLowerCase()}/**`] },
  ...{ estimate: { linesWritten: 200 }, risks: [], sharedCode: false, status: 'planned', ...extra },
})
/** The file for `record.mjs slice`: everything but an id. */
export const newSlice = (extra = {}) => {
  const { id: _, status: __, ...fields } = slice('S-004', 'M0', { title: 'Repair it', kind: 'fix', ...extra })
  put('new.json', fields)
  return at('new.json')
}

beforeEach(() => {
  root = join(base, String(n++))
  process.env.DELIVERY_STATE_DIR = join(root, 'state')
  put('plan/slices.json', { slices: [slice('S-001', 'M0'), slice('S-002', 'M0', { dependsOn: ['S-001'] }), slice('S-003', 'M1')] })
  const milestone = (id, sliceIds, releaseGate) => ({ id, title: 'Foundations', release: 'MVP', sliceIds, releaseGate, status: 'planned', goNoGo: null })
  put('plan/milestones.json', {
    releases: [{ id: 'MVP' }],
    milestones: [milestone('M0', ['S-001', 'S-002'], []), milestone('M1', ['S-003'], ['It works.'])],
  })
  put('plan/decisions.json', { decisions: [{ id: 'D01', title: 'Which database', status: 'default', ownerAnswer: null, date: '2030-01-01' }] })
  put('plan/delivery-process.md', '## 6. Definition of done\n\n- **Criteria.** All.\n\n## 7. Validation\n')
  put('PROGRESS.md', LEDGER)
  put('delivery/followups.md', '| Item | Raised by | Lands in |\n| --- | --- | --- |\n')
  put('delivery/decisions-log.md', '| Decision | Date | What and why |\n| --- | --- | --- |\n')
  put('delivery/owner-actions.md', '| Action | Unblocks | Raised | Done |\n| --- | --- | --- | --- |\n')
  put('delivery/actuals.csv', `${HEAD}\n`)
})
