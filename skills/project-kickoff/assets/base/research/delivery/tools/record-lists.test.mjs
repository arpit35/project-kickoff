// The coordinator's lists: follow-ups, decisions, actions of the owner, new slices, and what a finished step may not
// leave behind. How a step goes from its start to its end is in record.test.mjs.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { BUILDER, CHECKER, agree, at, implementation, incomplete, json, later, newSlice, put, record, refused, text, through, validation } from './lib/records/testing.mjs'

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

test('a follow-up that lands in a slice is settled or moved before that slice is validated', () => {
  record(0, 'followup', 'The label in `src/a.ts` is cut off', '--by', 'S-003', '--lands', 'S-001')
  record(0, 'followup', 'Old exports open again', '--by', 'S-003', '--lands', 'S-001, S-002')
  record(0, 'start', 'S-001', '--role', 'implement', '--agent', BUILDER)
  implementation('S-001')
  record(10, 'done', 'S-001', '--role', 'implement')
  record(11, 'start', 'S-001', '--role', 'validate', '--agent', CHECKER)
  validation('S-001')
  incomplete(/follow-ups land in S-001 and are still open[^]*"The label in `src\/a\.ts` is cut off": .*followup --done "The label in"/, 20, 'done', 'S-001', '--role', 'validate')
  record(20, 'followup', '--done', 'The label')
  assert.equal(record(20, 'done', 'S-001', '--role', 'validate').code, 0, 'the other one still has S-002')
  agree()
})

test('a step that may have settled a follow-up of another slice says so', () => {
  record(0, 'followup', 'The app has no security headers', '--by', 'S-003', '--lands', 'S-002')
  record(0, 'followup', 'A slow test in `src/list.ts`', '--by', 'S-003', '--lands', 'S-002')
  record(0, 'followup', 'Dates are shown in one language', '--by', 'S-003', '--lands', 'S-002')
  record(0, 'start', 'S-001', '--role', 'implement', '--agent', BUILDER)
  implementation('S-001')
  put('delivery/reports/S-001-implementation.md', `${text('delivery/reports/S-001-implementation.md')}\nFiles: src/list.ts. The server sends its security headers now.\n`)
  const { noted } = record(10, 'done', 'S-001', '--role', 'implement')
  assert.match(noted, /may be settled now[^]*"The app has no security headers"[^]*"A slow test in/)
  assert.doesNotMatch(noted, /Dates are shown/)
})

test('what a report asks of the owner stands in a list before the step is recorded', () => {
  record(0, 'start', 'T1', '--step', 'A tool', '--agent', 'toolsmith1')
  const report = (lines) => put('delivery/reports/T1.md', `Status: done\n\n${lines}\n`)
  report('- **For the owner:** May the check of the workflows run on every push? Yes or no.\n- For another step: none')
  incomplete(/T1 is not recorded, because its report asks the owner[^]*"May the check of the workflows run on every push\? Yes or no\.": record\.mjs owner-action/, 9, 'done', 'T1')
  record(9, 'owner-action', 'Say whether the check of the workflows runs on every push', '--unblocks', 'nothing yet')
  assert.equal(record(9, 'done', 'T1').code, 0)

  record(10, 'start', 'T4', '--step', 'A fourth', '--agent', 'toolsmith4')
  put('delivery/reports/T4.md', 'Status: done\n\n- Blocked by owner: S-001 #1, the key of the mail service\n- For another slice:\n  - `src/a.ts` rounds twice\n')
  incomplete(/owner-action "<what they have to do>" --unblocks "S-001 #1"/, 10, 'done', 'T4')
  record(10, 'owner-action', 'Open an account for sending', '--unblocks', 'S-001 #1')
  assert.match(record(10, 'done', 'T4').noted, /leaves this to another slice: "`src\/a\.ts` rounds twice" .*followup/)

  record(10, 'start', 'T2', '--step', 'Another', '--agent', 'toolsmith2')
  put('delivery/reports/T2.md', 'Status: done\n\nFor the owner: none, all is there.\n\n## For the owner\n\n- nothing\n\n## Left\n\n- a thing\n')
  assert.equal(record(11, 'done', 'T2').code, 0)
  // A label's bullets end where the next bullet of its own level begins, and a section that holds more is no list of questions.
  record(11, 'start', 'T5', '--step', 'A fifth', '--agent', 'toolsmith5')
  put('delivery/reports/T5.md', 'Status: done\n\n- For the owner:\n  - none\n- Deviations: a smaller table than planned\n\n## 7. Blocked by owner, deviations, open questions\n\nThe smaller table.\n')
  assert.equal(record(11, 'done', 'T5').code, 0)
  record(12, 'start', 'T3', '--step', 'A third', '--agent', 'toolsmith3')
  put('delivery/reports/T3.md', 'Status: done\n\n## 3. For the owner\n\n- An account for the mail service\n- A name for the parcel service\n\n## Left\n')
  incomplete(/account for the mail service[^]*name for the parcel service/, 13, 'done', 'T3')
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
