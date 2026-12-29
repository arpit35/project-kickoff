// What check-records.mjs asks of the reports of a slice: the implementer's, the validator's and the logs behind them.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { checkAll } from './check-records.mjs'
import { settingsOf } from './lib/records/settings.mjs'
import {
  IMPLEMENTATION, LEDGER, RECORD, VALIDATION, at, cli, edit, finishMilestone, problemsMatch, put, root, summary, swap,
} from './lib/records/testing-check.mjs'
import { fingerprint, treeMap } from './lib/repo.mjs'

test('an implementation report is held to what the brief asked', () => {
  const file = 'delivery/reports/S-001-implementation.md'
  for (const [from, to, expected] of [
    ['Status: implemented', 'Status: partial, next: HAB-01', /the work is not finished/],
    ['Status: implemented', 'Status: blocked', /does not say why/],
    ['Features done: 1 of 1', 'Features done: 0 of 1', /only 0 of 1 features/],
    ['### HAB-01', '### HAB-011', /feature HAB-01 has no section/],
    ['HAB-01 #2', 'HAB-01 #22', /criterion HAB-01 #2 is not mentioned/],
    ['S-001 #1', 'speed', /criterion S-001 #1 is not mentioned/],
    ['board.perf', '[[FILL: where]]', /line 12 still has a \[\[FILL: marker/],
    ['# S-001 impl', '# S-002 impl', /the title is not/],
  ]) {
    swap(file, from, to)
    const { code, text } = cli('--implementation', 'S-001')
    assert.equal(code, 1)
    assert.match(text, expected)
    put(file, IMPLEMENTATION)
  }
  swap(file, 'Status: implemented', 'Status: blocked: the sandbox has no database')
  assert.equal(cli('--implementation', 'S-001').code, 0)
})

test('a report cannot rest on a proof with too few runs', () => {
  const [file, check] = ['delivery/reports/S-001-implementation.md', () => cli('--implementation', 'S-001')]
  const proof = (enough, extra = {}) =>
    put('delivery/logs/S-001/proof-2/proof.json', { tests: ['board.spec::ticks'], times: 2, asked: 5, failed: 0, enough, ...extra })
  put(file, `${IMPLEMENTATION}\nTests that failed only sometimes: ticks, a race, research/delivery/logs/S-001/proof-2/proof.json\n`)
  assert.equal(check().code, 0, 'the logs are not on this machine')
  proof(false)
  assert.match(check().text, /proof-2\/proof\.json has 2 runs of 5: run prove\.mjs again without --times/)
  proof(false, { failed: 1 })
  assert.match(check().text, /proof-2\/proof\.json is red: a test in it failed/)
  proof(true)
  assert.equal(check().code, 0)
})

test('a slice with a user interface names the skill of its own part, and only that one', () => {
  const file = 'delivery/reports/S-001-implementation.md'
  edit('plan/slices.json', (d) => (d.slices[0].uiTooling = 'app'))
  assert.match(cli('--implementation', 'S-001').text, /no "UI tooling:" line/)
  put(file, `${IMPLEMENTATION}\nUI tooling: motionsites, hero search\n`)
  const { text } = cli('--implementation', 'S-001')
  assert.match(text, /names ui-ux-pro-max/)
  assert.match(text, /motionsites, the skill of another part/)
  put(file, `${IMPLEMENTATION}\nUI tooling: ui-ux-pro-max and motionsites-web-builder\n`)
  assert.match(cli('--implementation', 'S-001').text, /names motionsites-web-builder, the skill of another part\n.*1 problem$/)
  put(file, `${IMPLEMENTATION}\n**UI tooling:** ui-ux-pro-max, "empty state"; the copy changed\n`)
  assert.equal(cli('--implementation', 'S-001').code, 0)
})

test('the skill of the site is known by its full name and by its short one, whatever the settings call it', () => {
  const file = 'delivery/reports/S-001-implementation.md'
  const says = (words) => {
    put(file, `${IMPLEMENTATION}\nUI tooling: ${words}\n`)
    return cli('--implementation', 'S-001')
  }
  for (const site of ['motionsites-web-builder', 'motionsites']) {
    put('delivery/delivery.config.json', { uiSkills: { app: 'ui-ux-pro-max', site } })
    edit('plan/slices.json', (d) => (d.slices[0].uiTooling = 'app'))
    for (const name of ['motionsites', 'motionsites-web-builder'])
      assert.match(says(`ui-ux-pro-max, ${name}`).text, new RegExp(`names ${name}, the skill of another part\\n.*1 problem$`))
    edit('plan/slices.json', (d) => (d.slices[0].uiTooling = 'site'))
    for (const name of ['motionsites', 'motionsites-web-builder']) assert.equal(says(`${name}, a hero`).code, 0, `${site}, ${name}`)
    assert.match(says('21st.dev').text, new RegExp(`no "UI tooling:" line names ${site}, the skill of this part`))
  }
})

test('the design skills are a setting, and a part may have none', () => {
  const file = 'delivery/reports/S-001-implementation.md'
  edit('plan/slices.json', (d) => (d.slices[0].uiTooling = 'app'))
  put('delivery/delivery.config.json', { uiSkills: { app: 'our-own-skill' } })
  put(file, `${IMPLEMENTATION}\nUI tooling: ui-ux-pro-max\n`)
  assert.match(cli('--implementation', 'S-001').text, /names our-own-skill/)
  put('delivery/delivery.config.json', { uiSkills: { app: null } })
  assert.equal(cli('--implementation', 'S-001').code, 0)
  put('delivery/delivery.config.json', { uiSkills: { desktop: 'desk-skill', kiosk: 'kiosk-skill' } })
  edit('plan/slices.json', (d) => (d.slices[0].uiTooling = 'kiosk'))
  put(file, `${IMPLEMENTATION}\nUI tooling: kiosk-skill, desk-skill\n`)
  assert.match(cli('--implementation', 'S-001').text, /names desk-skill, the skill of another part\n.*1 problem$/)
})

test('a validation answers every criterion and every box, and agrees with its record', () => {
  const file = 'delivery/reports/S-001-validation.md'
  for (const [from, to, expected] of [
    ['Verdict: PASS', 'Verdict: partial, next: 4', /the validation is not finished/],
    ['Verdict: PASS', 'Verdict: REJECT', /the report says REJECT, the record PASS/],
    ['| HAB-01 #1 ticks', '| ticks', /criterion HAB-01 #1 is not in the acceptance table/],
    ['| yes |', '| mostly |', /"HAB-01 #1 ticks" is "mostly"/],
    ['marked | deferred S-001-R1-2', 'marked | deferred S-001-R1-1', /deferred to S-001-R1-1, which the record does not defer/],
    ['stored data |', 'stored date |', /"stored date" is no box of section 6[^]*the box "Stored data" of the definition of done is not answered/],
    ['| No flaky test, stored data |', '| the rest |', /"the rest" is for the light tier: name the boxes/],
    ['no data touched', '', /box "No flaky test, stored data" is n\/a without evidence or a reason/],
    ['| deferred | S-001-R1-2', '| deferred | later', /box "Criteria" is deferred and names no deferred defect/],
    ['| n/a |', '| fine |', /box "No flaky test, stored data" is "fine"/],
    ['| S-001-R1-1 | fixed |', '| none | - |', /defect S-001-R1-1 of the record is not in the report/],
  ]) {
    swap(file, from, to)
    const { code, text } = cli('--validation', 'S-001')
    assert.equal(code, 1)
    assert.match(text, expected)
    put(file, VALIDATION)
  }
})

test('a light validation may say "the rest" of the boxes it does not judge', () => {
  edit('plan/slices.json', (d) => (d.slices[0].validationTier = 'light'))
  edit('delivery/reports/S-001-validation-r1.json', (r) => (r.validationTier = 'light'))
  swap('delivery/reports/S-001-validation.md', '| No flaky test, stored data |', '| The rest |')
  assert.equal(cli('--validation', 'S-001').code, 0)
  swap('delivery/reports/S-001-validation.md', '| n/a | no data', '| met | no data')
  assert.match(cli('--validation', 'S-001').text, /"The rest" can only be n\/a/)
})

test('the record of the defects has the shape every reader expects', () => {
  const file = 'delivery/reports/S-001-validation-r1.json'
  for (const [change, expected] of [
    [(r) => (r.slice = 'S-002'), /"slice" is S-002/],
    [(r) => (r.defects[0].fixedBy = null), /S-001-R1-1 is neither deferred nor fixed/],
    [(r) => delete r.defects[0].fix, /does not say how it was fixed/],
    [(r) => (r.defects[1].reason = ' '), /S-001-R1-2 is deferred without a reason/],
    [(r) => (r.defects[1].fixedBy = 'validator'), /both deferred and fixed/],
    [(r) => (r.defects[0].severity = 'high'), /has no severity/],
    [(r) => (r.defects[0].area = 'misc'), /has no known area/],
    [(r) => (r.defects[0].id = 'D1'), /does not have an id like S-001-R1-1/],
    [(r) => (r.validationTier = 'light'), /needs a full validation/],
    [(r) => delete r.defects, /"defects" is not a list/],
    [(r) => (r.checks = { run: 0, passed: 0 }), /0 of 0 steps passed: a PASS rests on a check that ran/],
    [(r) => (r.checks.passed = 2), /2 of 3 steps passed/],
    [(r) => (r.defects[1].reason = '[[FILL: why]]'), /"defects\.1\.reason" still has a \[\[FILL: marker/],
  ]) {
    edit(file, change)
    assert.match(cli('--validation', 'S-001').text, expected)
    put(file, RECORD)
  }
  put(file, '{ "slice": ')
  assert.match(cli('--validation', 'S-001').text, /is not valid JSON/)
  rmSync(at(file))
  assert.match(cli('--validation', 'S-001').text, /the record is missing/)
})

test('a rejected slice needs a report that rejects it', () => {
  edit('plan/slices.json', (d) => (d.slices[0].status = 'rejected'))
  problemsMatch(/no validation report says "Verdict: REJECT"/)
})

test('the log of a run speaks for a report, and has to be there when the work is handed over', () => {
  for (const [name, flag] of [['own', '--implementation'], ['check', '--validation']]) {
    summary('S-001', name, { ok: false, steps: { e2e: { step: 'e2e', ok: false } } })
    assert.match(cli(flag, 'S-001').text, /the run is not green \(e2e\)/)
    summary('S-001', name, { final: false })
    assert.match(cli(flag, 'S-001').text, /the run is not final/)
    rmSync(at(`delivery/logs/S-001/summary-${name}.json`))
    assert.match(cli(flag, 'S-001').text, /no log of this run is here/)
  }
  assert.deepEqual(checkAll(root), [], 'a fresh clone has no logs')
  summary('S-001', 'check', { final: false })
  problemsMatch(/summary-check\.json: the run is not final/)
})

test('what a validator left out, and what the tool could not place, stand with their reason in the committed record', () => {
  const file = 'delivery/reports/S-001-validation-r1.json'
  summary('S-001', 'check', { leftOut: [{ test: 'e2e/list.spec.ts', why: 'only its data' }], untold: ['app/words.json'], told: ['app/words.json'] })
  const { text } = cli('--validation', 'S-001')
  assert.match(text, /left out e2e\/list\.spec\.ts, and "testsLeftOut" has no reason for it: \[\{"test":"e2e\/list\.spec\.ts","why":"only its data"\}\]/)
  assert.match(text, /could not tell which tests use app\/words\.json, and "testsToName" has no answer: \{ "path": "app\/words\.json", "answer": /)
  assert.deepEqual(checkAll(root), [], 'a record from before this rule stays good')
  for (const [lists, code] of [
    [{ testsLeftOut: [{ test: 'e2e/list.spec.ts', why: ' ' }], testsToName: [{ path: 'app/words.json', answer: 'none: searched for WORDS' }] }, 1],
    [{ testsLeftOut: [{ test: 'e2e/list.spec.ts', why: 'only its data' }], testsToName: 'none' }, 1],
    [{ testsLeftOut: [{ test: 'e2e/list.spec.ts', why: 'only its data' }], testsToName: [{ path: 'app/words.json', answer: 'none: searched for WORDS' }] }, 0],
  ]) {
    put(file, { ...RECORD, ...lists })
    assert.equal(cli('--validation', 'S-001').code, code)
  }
})

test('a test that was red and then green on the same tree is no secret of the log', () => {
  const steps = { e2e: { step: 'e2e', ok: true, unstable: 'it failed and then passed on the same tree' } }
  for (const [name, flag, file, text] of [['own', '--implementation', 'delivery/reports/S-001-implementation.md', IMPLEMENTATION], ['check', '--validation', 'delivery/reports/S-001-validation.md', VALIDATION]]) {
    summary('S-001', name, { steps })
    for (const line of ['', 'Tests that failed only sometimes: none\n', 'Tests that failed only sometimes: "none"\n']) {
      put(file, `${text}\n${line}`)
      assert.match(cli(flag, 'S-001').text, /e2e was red and then green on the same tree, and no "Tests that failed only sometimes:" line names a test/)
    }
    put(file, `${text}\nTests that failed only sometimes: list.spec opens, it ran out of time beside another project\n`)
    assert.equal(cli(flag, 'S-001').code, 0)
  }
})

test('a validation is about the files that are here now', () => {
  const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' })
  git('init', '-q')
  writeFileSync(join(root, 'app.js'), 'one\n')
  const map = treeMap({ cwd: root, records: settingsOf({}).runRecords })
  const treeId = fingerprint(map)
  summary('S-001', 'check', { run: { treeId } })
  put(`delivery/logs/S-001/trees/${treeId}.json`, map)
  put('delivery/logs/.gitignore', '*\n')
  assert.equal(cli('--validation', 'S-001').code, 0)
  put('plan/milestones.md', 'a page of the plan\n')
  assert.equal(cli('--validation', 'S-001').code, 0, 'the coordinator writes the plan meanwhile')
  writeFileSync(join(root, 'app.js'), 'two\n')
  assert.match(cli('--validation', 'S-001').text, /files changed since the run: app\.js/)
  assert.deepEqual(checkAll(root), [], 'later slices change files, and the old validation stays true')

  finishMilestone()
  problemsMatch(/git knows no commit 0123456789/)
})

test('nobody validates what they built', () => {
  swap('PROGRESS.md', '| b2 |', '| a1 |')
  problemsMatch(/S-001: agent a1 built it and validated it too/)
  put('PROGRESS.md', LEDGER)
  swap('delivery/actuals.csv', ',9,PASS,0', ',9,PASS,0\nS-001,implement,b2,a,b,3,100,9,implemented,0')
  problemsMatch(/agent b2 built it and validated it too/)
})
