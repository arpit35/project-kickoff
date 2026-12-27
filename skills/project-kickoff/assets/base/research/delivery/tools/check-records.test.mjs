// What check-records.mjs asks of the ledger, the plan, the milestones, the small lists and a commit message. The reports of
// a slice are in check-records-reports.test.mjs.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { checkAll } from './check-records.mjs'
import { LEDGER, at, cli, edit, finishMilestone, problemsMatch, put, root, summary, swap } from './lib/records/testing-check.mjs'
import { checkMessage, readTables, rowCells } from './lib/slice-reports.mjs'

test('records that agree have no problems', () => {
  assert.deepEqual(checkAll(root), [])
  assert.equal(cli().code, 0)
  assert.equal(cli('--implementation', 'S-001').code, 0)
  assert.equal(cli('--validation', 'S-001').code, 0)
})

test('a project whose plan is not written yet has no problems', () => {
  rmSync(at('plan'), { recursive: true })
  rmSync(at('delivery/actuals.csv'))
  put('delivery/actuals.csv', 'slice,role,agentId,startedAt,finishedAt,durationMin,totalTokens,toolUses,verdict,compactions\n')
  for (const file of ['followups', 'decisions-log']) {
    const text = readFileSync(at(`delivery/${file}.md`), 'utf8')
    put(`delivery/${file}.md`, `${text.split('\n').slice(0, 2).join('\n')}\n`)
  }
  put('PROGRESS.md', LEDGER.split('\n').slice(0, 5).join('\n').replace('done', 'pending'))
  assert.deepEqual(checkAll(root), [])
})

test('files with Windows line ends read the same', () => {
  for (const path of ['PROGRESS.md', 'delivery/followups.md', 'delivery/actuals.csv', 'delivery/reports/S-001-validation.md'])
    put(path, readFileSync(at(path), 'utf8').replaceAll('\n', '\r\n'))
  assert.deepEqual(checkAll(root), [])
})

test('the ledger and the plan have to say the same about a slice', () => {
  swap('PROGRESS.md', '| validated |', '| in_progress |')
  problemsMatch(/S-001: slices\.json says validated, but the ledger has "S-001 validate" as in_progress/)
  swap('PROGRESS.md', '| S-002 implement |', '| T1 |')
  problemsMatch(/S-002: slices\.json says in_progress, but the ledger has no row "S-002 implement"/)
})

test('the ledger itself is checked', () => {
  for (const [from, to, expected] of [
    ['| implemented |', '| finished |', /:6: S-001 implement has the status "finished"/],
    ['| S-001 | c3', '| S-009 | c3', /S-009 is not in the plan/],
    ['| — | main', '| R4 | main', /depends on R4, which has no row/],
    ['| S-002 implement | Next', '| S-001 implement | Next', /S-001 implement is there twice/],
    ['| K8 | Hand-over', '| Step 8 | Hand-over', /Step 8 is not a known kind of id/],
    ['A \\| B', 'A | B', /:6: the row has 7 cells, its table 6/],
    ['| GATE | S-002', '| pending | S-002', /mixes a gate with a step/],
  ]) {
    swap('PROGRESS.md', from, to)
    problemsMatch(expected)
    put('PROGRESS.md', LEDGER)
  }
})

test('a running agent whose id is not known yet is a note, not a problem', () => {
  swap('PROGRESS.md', '| c3 |', '| — |')
  assert.deepEqual(checkAll(root), [])
  const { code, text } = cli()
  assert.equal(code, 0)
  assert.match(text, /^note: .*PROGRESS\.md:\d+: S-002 implement is in progress without an agent id/)
  assert.match(text, /records: good$/)
  swap('PROGRESS.md', '| in_progress |', '| done |')
  assert.doesNotMatch(cli().text, /note:/)
})

test('a finished milestone may fold the rows of its slices, and its gate record is complete', () => {
  finishMilestone()
  assert.deepEqual(checkAll(root), [])
  const file = 'delivery/milestones/M0/gonogo.json'
  const good = JSON.parse(readFileSync(at(file), 'utf8'))
  for (const [change, expected] of [
    [(r) => (r.items = []), /0 items answer 1 release-gate items/],
    [(r) => (r.items[0].result = 'fail'), /item 1 is fail/],
    [(r) => (r.items[0].evidence = 'research/nothing.md'), /research\/nothing\.md, does not exist/],
    [(r) => (r.items[0].evidence = ''), /item 1 has no evidence/],
    [(r) => Object.assign(r.items[0], { result: 'n/a', evidence: '' }), /n\/a without a note/],
    [(r) => (r.runOfRecord.final = false), /not ok and final/],
    [(r) => (r.runOfRecord.complete = false), /has to be a complete one/],
    [(r) => (r.ownerSignOff.signedAt = null), /only when the owner has signed/],
    [(r) => (r.verdict = 'no-go'), /without the verdict go/],
    [(r) => (r.runOfRecord.ok = '[[FILL: true or false]]'), /"runOfRecord\.ok" still has a \[\[FILL: marker/],
    [(r) => (r.commit = '[[FILL: sha]]'), /"commit" is "\[\[FILL: sha\]\]", not the id of a commit/],
  ]) {
    edit(file, change)
    problemsMatch(expected)
    put(file, good)
  }
  swap('PROGRESS.md', '| done | M0 |', '| GATE | M0 |')
  problemsMatch(/has no GATE row after it that the owner has opened/)
})

test('the go of a release is checked before the owner signs it, all but the signature', () => {
  finishMilestone()
  edit('plan/milestones.json', (d) => (d.milestones[0].status = 'testing'))
  put('PROGRESS.md', LEDGER.replace(/\| S-002 implement.*\n/, '| M0 e2e | The pass | done | S-001 | d4 | go |\n').replace('| S-002 | owner', '| M0 | owner'))
  const file = 'delivery/milestones/M0/gonogo.json'
  edit(file, (r) => (r.ownerSignOff.signedAt = null))
  assert.deepEqual(checkAll(root), [])
  edit(file, (r) => Object.assign(r, { items: [], runOfRecord: { ok: true, final: true, complete: false } }))
  problemsMatch(/0 items answer 1 release-gate items/)
  problemsMatch(/has to be a complete one/)
})

test('a go that says something else than the log of its run is refused', () => {
  finishMilestone()
  summary('M0', 'full', { complete: true })
  assert.deepEqual(checkAll(root), [])
  summary('M0', 'full', { ok: false, final: false, complete: true, steps: { e2e: { step: 'e2e', ok: false } } })
  problemsMatch(/summary-full\.json: the run is not green \(e2e\)/)
  problemsMatch(/runOfRecord\.final is true, and the log says false/)
})

test('a no-go is closed by its fix slices, once they are validated and what failed has run again', () => {
  finishMilestone()
  edit('plan/milestones.json', (d) => (d.milestones[0].releaseGate = []))
  const defect = { id: 'M0-D1', severity: 'major', area: 'tests', summary: 'x', fixedBy: null, deferred: true, reason: 'large', followUp: 'S-002' }
  put('delivery/milestones/M0/defects.json', { milestone: 'M0', defects: [defect] })
  problemsMatch(/a go leaves nothing open, and M0-D1 has no follow-up slice that is validated/)
  put('delivery/milestones/M0/defects.json', { milestone: 'M0', defects: [{ ...defect, followUp: 'S-001' }] })
  edit('delivery/milestones/M0/gonogo.json', (r) => (r.runOfRecord = { ok: false, final: false, complete: true }))
  summary('M0', 'full', { ok: false, final: false, complete: true })
  problemsMatch(/summary-full\.json: the run is not green/)
  problemsMatch(/not ok and final; after the fix slices: verify\.mjs --slice M0 --full --after-fix$/)
  edit('delivery/milestones/M0/gonogo.json', (r) => (r.runOfRecord = { ok: true, final: true, complete: false }))
  summary('M0', 'full', { complete: false })
  assert.deepEqual(checkAll(root), [])
})

test('a milestone is tested when its slices are through, or stays in testing for the fix slices of a no-go', () => {
  edit('plan/milestones.json', (d) => (d.milestones[0].status = 'testing'))
  problemsMatch(/M0: is testing, but S-002 is not validated/)
  edit('plan/milestones.json', (d) => (d.milestones[0].goNoGo = { verdict: 'no-go', record: 'research/delivery/milestones/M0/gonogo.json' }))
  assert.deepEqual(checkAll(root), [])
})

test('nothing that was deferred gets lost when a milestone closes', () => {
  finishMilestone()
  edit('delivery/reports/S-001-validation-r1.json', (r) => (r.defects[1].followUp = null))
  problemsMatch(/the deferred defect S-001-R1-2 has no follow-up slice/)
  edit('plan/slices.json', (d) => (d.slices[1].status = 'planned'))
  problemsMatch(/M0: is done, but S-002 is not validated/)
})

test('the small records are read as tables with known ids', () => {
  swap('delivery/followups.md', '| S-002 |', '| S-077 |')
  swap('delivery/decisions-log.md', '| D01 |', '| D09 |')
  swap('delivery/owner-actions.md', '| Done |', '| Ready |')
  swap('delivery/actuals.csv', ',PASS,0', ',PASS')
  const text = checkAll(root).join('\n')
  assert.match(text, /followups\.md:3: lands in S-077/)
  assert.match(text, /decisions-log\.md:3: D09 is not in decisions\.json/)
  assert.match(text, /owner-actions\.md: has no table with the columns Action/)
  assert.match(text, /actuals\.csv:2: has 9 values/)
})

test('a follow-up that lands only in what is finished is lost, unless somebody says that it is settled', () => {
  edit('plan/slices.json', (d) => (d.slices[1].status = 'dropped'))
  swap('PROGRESS.md', '| S-002 implement | Next | in_progress |', '| S-002 implement | Next | done |')
  problemsMatch(/followups\.md:3: "Slow test" lands in S-002, which is dropped: settled\? record\.mjs followup --done "Slow test"; not yet\? followup --move "Slow test" --lands <an open slice>/)
  swap('delivery/followups.md', '| S-002 |', '| S-002, M0 |')
  assert.deepEqual(checkAll(root), [])
  swap('delivery/followups.md', '| S-002, M0 |', '| K8 |')
  problemsMatch(/lands in K8, which is done/)
})

test('a commit message names only files that are there', () => {
  const message = (path) => checkMessage(`feat: S-001 tick; validation pending\n\nReport: ${path}.\n`, undefined, root).join()
  assert.equal(message('research/delivery/reports/S-001-implementation.md'), '')
  assert.match(message('research/delivery/reports/T1-implementation.md'), /research\/delivery\/reports\/T1-implementation\.md is not there/)
  assert.equal(message('research/delivery/reports/'), '')
  writeFileSync(join(root, 'message.txt'), 'chore: tidy up\n\nSee research/nothing.md\n')
  assert.match(cli('--message', join(root, 'message.txt')).text, /research\/nothing\.md is not there/)
})

test('the short rules for agents say when the text they were made from has changed', () => {
  const digest = 'delivery/templates/standing-rules-digest.md'
  const rules = (hash) => `# Digest\n\n<!-- made from: research/plan/delivery-process.md sections 6, 7 @ ${hash} -->\n\n- A rule.\n`
  const notes = () => {
    const found = []
    assert.deepEqual(checkAll(root, found), [])
    return found.join('\n')
  }
  assert.equal(notes(), '', 'a project without the line is asked nothing')
  put(digest, rules('new'))
  assert.match(notes(), /standing-rules-digest\.md: nobody has compared it with sections 6, 7 of research\/plan\/delivery-process\.md yet.*check-records\.mjs --digest/)
  assert.equal(cli('--digest').code, 0)
  assert.equal(notes(), '')
  swap('plan/delivery-process.md', 'Not a box', 'Another rule')
  assert.match(notes(), /sections 6, 7 of .* changed since .*compare both/)
  cli('--digest')
  assert.equal(notes(), '')
  put(digest, rules('new').replace('6, 7', '6, 70'))
  assert.match(cli('--digest').text, /has no section 70/)
})

test('the words of the public pages have the owner’s yes before a slice of the site begins', () => {
  const notes = () => {
    const found = []
    checkAll(root, found)
    return found.join('\n')
  }
  edit('plan/slices.json', (d) => (d.slices[1].uiTooling = 'site'))
  assert.equal(notes(), '', 'there is no sheet of words')
  writeFileSync(join(root, 'placeholder.txt'), '')
  put('../docs/design/site-copy.md', '# The words\n\nProposed 2030-01-30, not approved yet.\n\n**Approved by the owner:** date, and what was changed.\n')
  assert.match(notes(), /docs\/design\/site-copy\.md has no line "Approved by the owner: <date>", and S-002 builds with its words/)
  put('../docs/design/site-copy.md', '# The words\n\n**Approved by the owner:** 2030-01-31, "yes"\n')
  assert.equal(notes(), '')
})

test('a commit message is checked before it is used', () => {
  const link = '\n\nGoal.\n\nValidation: research/delivery/reports/S-001-validation.md\n'
  assert.deepEqual(checkMessage(`feat(board): S-001 tick off a habit${link}`), [])
  assert.deepEqual(checkMessage('chore(delivery): S-001 is validated, records\n'), [])
  assert.deepEqual(checkMessage('feat(board): S-001 tick off a habit; validation pending\n'), [])
  assert.match(checkMessage(`feat(board): S-001 ${'x'.repeat(60)}${link}`).join(), /has 79 characters/)
  assert.match(checkMessage('feat(board): S-001 tick off a habit\n').join(), /has the line "Validation:/)
  assert.match(checkMessage('Tick off a habit').join(), /does not start like/)
  assert.match(checkMessage(`feat: [[FILL: what]]${link}`).join(), /marker of the template/)
  assert.match(checkMessage('fix: a thing\nand more').join(), /the second line is not empty/)
  assert.match(checkMessage('chore: tidy up\n\nPart of S-NNN and MNN.').join(), /"S-NNN" of the template is left/)
})

test('a project may have its own form of commit subjects and its own areas of defects', () => {
  put('delivery/delivery.config.json', { commit: { pattern: '^ABC-\\d+ ', maxSubject: 40, recordsPrefix: 'ABC-1 records: ' }, defectAreas: ['tests', 'docs', 'safety'] })
  const message = (text) => {
    writeFileSync(join(root, 'message.txt'), text)
    return cli('--message', join(root, 'message.txt')).text
  }
  assert.match(message('ABC-7 S-001 tick off a habit\n'), /has the line "Validation:/)
  assert.match(message('ABC-1 records: S-001 is done\n'), /good/)
  assert.match(message('feat: S-001 tick off a habit; validation pending\n'), /does not fit commit\.pattern[^]*has 48|has 48[^]*does not fit commit\.pattern/)
  edit('delivery/reports/S-001-validation-r1.json', (r) => (r.defects[0].area = 'safety'))
  assert.equal(cli('--validation', 'S-001').code, 0)
  put('delivery/delivery.config.json', { commit: { pattern: '(' } })
  assert.throws(() => cli('--validation', 'S-001'), /commit\.pattern in delivery\.config\.json has to be a regular expression/)
})

test('tables are read as written', () => {
  assert.deepEqual(rowCells('| a \\| b | | c |'), ['a | b', '', 'c'])
  assert.equal(rowCells('text | more'), null)
  const { tables, problems } = readTables('```\n| not | read |\n```\n\n<!--\n| a comment\n-->\n| lost | row |\n', 'x.md')
  assert.deepEqual(tables, [])
  assert.deepEqual(problems, ['x.md:8: a table row without a table: the line under the heading row is missing'])
})

test('the command line answers wrong use with exit code 2', () => {
  const script = join(dirname(fileURLToPath(import.meta.url)), 'check-records.mjs')
  const call = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' })
  assert.equal(call('--help').status, 0)
  assert.equal(call('--implementation', 'S-404', '--root', root).status, 2)
  assert.equal(call('--nonsense').status, 2)
  assert.equal(call('--message', join(root, 'none.txt'), '--root', root).status, 2)
  assert.equal(call('--implementation', 'S-001', '--validation', 'S-001', '--root', root).status, 2)
  assert.equal(call('--root', root).status, 0)
})
