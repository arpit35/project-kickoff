// For the tests of check-records.mjs only: a small project whose records agree, and what the tests change in it.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, beforeEach } from 'node:test'

import { checkAll, main } from '../../check-records.mjs'

const base = mkdtempSync(join(tmpdir(), 'check-records-'))
after(() => rmSync(base, { recursive: true, force: true }))

export let root
let n = 0
export const at = (path) => join(root, 'research', ...path.split('/'))
export const put = (path, content) => {
  mkdirSync(dirname(at(path)), { recursive: true })
  writeFileSync(at(path), typeof content === 'string' ? content : JSON.stringify(content, null, 2))
}
/** Changes a file by text; it fails when the text is not there, so that no test passes for nothing. */
export const swap = (path, from, to) => {
  const text = readFileSync(at(path), 'utf8')
  assert.ok(text.includes(from), `${path} has no "${from}"`)
  put(path, text.replace(from, () => to))
}
export const edit = (path, change) => {
  const data = JSON.parse(readFileSync(at(path), 'utf8'))
  change(data)
  put(path, data)
}
export const cli = (...args) => {
  const said = []
  const code = main([...args, '--root', root], (line) => said.push(line))
  return { code, text: said.join('\n') }
}
export const problemsMatch = (expected) => {
  const problems = checkAll(root)
  assert.ok(problems.some((p) => expected.test(p)), `no problem matches ${expected}:\n${problems.join('\n')}`)
}

export const slice = (id, status, extra = {}) => ({
  ...{ id, title: 'A slice', milestone: 'M0', featureIds: ['HAB-01'], kind: 'fullstack', validationTier: 'full' },
  ...{ dependsOn: [], acceptance: [], uiTooling: false, writeSet: [], sharedCode: false, status },
  ...extra,
})
export const LEDGER = `# Run ledger

| ID | Step | Status | Depends on | Agent ID | Output |
| --- | --- | --- | --- | --- | --- |
| K8 | Hand-over | done | — | main session | the brief |
| S-001 implement | A \\| B | implemented | K8 | a1 | report |
| S-001 validate | Validate | validated | S-001 | b2 | report |
| S-002 implement | Next | in_progress | S-001 | c3 | report |
| GATE | Release | GATE | S-002 | owner | — |
`
export const IMPLEMENTATION = `Status: implemented
Features done: 1 of 1

# S-001 implementation report

### HAB-01 Tick off a habit

| Criterion | Evidence |
| --- | --- |
| HAB-01 #1 ticks | board.spec |
| HAB-01 #2 keeps | board.spec |
| S-001 #1 fast | board.perf |
`
export const VALIDATION = `Verdict: PASS

# S-001 validation report

| Criterion | Evidence you opened | What the test asserts | Met |
| --- | --- | --- | --- |
| HAB-01 #1 ticks | board.spec | the day is marked | yes |
| HAB-01 #2 keeps | board.spec | still marked | deferred S-001-R1-2 |
| S-001 #1 fast | board.perf | under the limit | yes |

| Box | Result | Evidence or reason |
| --- | --- | --- |
| Criteria | deferred | S-001-R1-2 |
| No flaky test, stored data | n/a | no data touched |

| Id | What |
| --- | --- |
| S-001-R1-1 | fixed |
| S-001-R1-2 | later |
`
export const RECORD = {
  slice: 'S-001',
  round: 1,
  validationTier: 'full',
  date: '2030-01-31',
  verdict: 'PASS',
  defects: [
    { id: 'S-001-R1-1', severity: 'major', area: 'tests', summary: 'x', fixedBy: 'validator', deferred: false, fix: 'y' },
    { id: 'S-001-R1-2', severity: 'minor', area: 'docs', summary: 'x', fixedBy: null, deferred: true, reason: 'z', followUp: 'S-002' },
  ],
  blockedByOwner: [],
  checks: { run: 3, passed: 3 },
}
export const COMMIT = '0123456789abcdef0123456789abcdef01234567'
/** What verify.mjs leaves behind for a run. */
export const summary = (id, name, extra = {}) =>
  put(`delivery/logs/${id}/summary-${name}.json`, { version: 1, slice: id, name, ok: true, final: true, steps: {}, ...extra })

beforeEach(() => {
  root = join(base, String(n++))
  put('plan/slices.json', {
    slices: [
      slice('S-001', 'validated', { acceptance: ['The board opens fast.'] }),
      slice('S-002', 'in_progress', { kind: 'fix', acceptance: ['HAB-01 #2'] }),
    ],
  })
  put('plan/features/HAB.json', { area: 'HAB', features: [{ id: 'HAB-01', acceptance: ['ticks', 'keeps'] }] })
  put('plan/milestones.json', {
    releases: [{ id: 'MVP' }],
    milestones: [{ id: 'M0', release: 'MVP', sliceIds: ['S-001', 'S-002'], releaseGate: ['It works.'], status: 'in_progress', goNoGo: null }],
  })
  put('plan/decisions.json', { decisions: [{ id: 'D01' }] })
  put('plan/delivery-process.md', '## 6. Definition of done\n\n**Scope**\n\n- **Criteria.** All.\n- **No flaky test.** None,\n  or **a defect.**\n\n**Data**\n\n- **Stored data.** Kept.\n\n## 7. Validation\n\n- **full.** Not a box\n')
  put('PROGRESS.md', LEDGER)
  put('delivery/reports/S-001-implementation.md', IMPLEMENTATION)
  put('delivery/reports/S-001-validation.md', VALIDATION)
  put('delivery/reports/S-001-validation-r1.json', RECORD)
  summary('S-001', 'own')
  summary('S-001', 'check')
  put('delivery/followups.md', '| Item | Raised by | Lands in |\n| --- | --- | --- |\n| Slow test | S-001 | S-002 |\n')
  put('delivery/decisions-log.md', '| Decision | Date | What and why |\n| --- | --- | --- |\n| D01 | 2030-01-31 | Taken |\n')
  put('delivery/owner-actions.md', '| Action | Unblocks | Raised | Done |\n| --- | --- | --- | --- |\n')
  const head = 'slice,role,agentId,startedAt,finishedAt,durationMin,totalTokens,toolUses,verdict,compactions'
  put('delivery/actuals.csv', `${head}\nS-001,validate,b2,a,b,3,100,9,PASS,0\n`)
})

export const finishMilestone = () => {
  swap('delivery/followups.md', '| Slow test | S-001 | S-002 |\n', '')
  edit('plan/slices.json', (d) => (d.slices[1].status = 'dropped'))
  edit('plan/milestones.json', (d) => {
    d.milestones[0].status = 'done'
    d.milestones[0].goNoGo = { verdict: 'go', record: 'research/delivery/milestones/M0/gonogo.json' }
  })
  put(
    'PROGRESS.md',
    LEDGER.replace(/\| S-002 implement.*\n/, '| M0 e2e | The pass | done | S-001 | d4 | go |\n')
      .replace(/\| S-001 (implement|validate).*\n/g, '')
      .replace('| GATE | S-002', '| done | M0'),
  )
  put('delivery/milestones/M0/defects.json', { milestone: 'M0', defects: [] })
  put('delivery/milestones/M0/gonogo.json', {
    milestone: 'M0',
    commit: COMMIT,
    verdict: 'go',
    runOfRecord: { ok: true, final: true, complete: true },
    items: [{ id: 1, item: 'It works.', result: 'pass', evidence: 'research/PROGRESS.md#kickoff', note: '' }],
    ownerSignOff: { required: true, signedAt: '2030-02-01' },
  })
}
