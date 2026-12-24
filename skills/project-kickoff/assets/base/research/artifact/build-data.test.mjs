// The build reads the plan and the records, names what is wrong with file and row, and writes dist/.
// Run with: node --test research/artifact/
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { buildProgress } from './build-data.mjs'
import { withAccent } from './lib/accent.mjs'
import { readProcess } from './lib/process.mjs'
import { emptyPlan, makeProject, samplePlan } from './lib/testing.mjs'
import { checkTheme, contrast } from './lib/theme-check.mjs'

const script = fileURLToPath(new URL('./build-data.mjs', import.meta.url))
const build = (root, ...args) => spawnSync(process.execPath, [script, '--root', root, ...args], { encoding: 'utf8' })
const dist = (root, name) => join(root, 'research/artifact/dist', name)
const table = (head, ...rows) => [`| ${head} |`, `|${head.split('|').map(() => ' --- |').join('')}`, ...rows.map((r) => `| ${r} |`), ''].join('\n')
const LEDGER = 'ID | Step | Status | Depends on | Agent ID | Output'
const progressOf = (t, files, plan) => {
  const problems = []
  const notes = []
  return { progress: buildProgress(makeProject(t, plan, files), problems, notes), problems, notes }
}

test('writes a page that needs nothing from outside', (t) => {
  const root = makeProject(t)
  const result = build(root)
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(readdirSync(join(root, 'research/artifact/dist')).sort(), ['data.js', 'index.html', 'index.standalone.html', 'progress.js'])
  const page = readFileSync(dist(root, 'index.html'), 'utf8')
  assert.match(page, /<title>Sample &amp; Co Blueprint<\/title>/)
  assert.match(page, /<script src="data\.js"><\/script>/)
  const alone = readFileSync(dist(root, 'index.standalone.html'), 'utf8')
  assert.ok(!/<script src=|<link /.test(alone))
  assert.ok(!/@import|url\('?https?:/.test(alone))
  const data = readFileSync(dist(root, 'data.js'), 'utf8')
  assert.ok(!data.includes('contextTokens'), 'the sizing of the slices stays out')
  assert.ok(!data.includes('<b>'), 'a "<" is written as \\u003c')
})

test('an empty plan builds too', (t) => {
  assert.equal(build(makeProject(t, emptyPlan())).status, 0)
})

test('the brief’s own words, and what the plan leaves for later, come along', (t) => {
  const root = makeProject(t, samplePlan(), {
    'research/00-vision-brief.md': '# Brief\n\n## 3. Wishes\n\n- **3.3** Talks to the chat\n',
    'research/plan/areas.json': JSON.stringify({ areas: [], visionDeferred: [{ ref: '§3.3', why: 'Later' }] }),
  })
  assert.equal(build(root).status, 0)
  const data = readFileSync(dist(root, 'data.js'), 'utf8')
  assert.ok(data.includes('"visionDeferred":[{"ref":"§3.3","why":"Later"}]') && data.includes('Talks to the chat'))
})

test('says that roadmap.json is out of date when the plan says something else, not when a file is newer', (t) => {
  const plan = samplePlan()
  const root = makeProject(t, plan, { 'research/plan/decisions.json': JSON.stringify({ decisions: plan.decisions }) })
  const later = new Date(Date.now() + 60_000)
  utimesSync(join(root, 'research/plan/decisions.json'), later, later)
  const first = build(root)
  assert.equal(first.status, 0, first.stderr)
  assert.doesNotMatch(first.stdout + first.stderr, /build-roadmap/, 'a file that was saved again without a change')
  plan.decisions[0].title = 'Another store'
  writeFileSync(join(root, 'research/plan/decisions.json'), JSON.stringify({ decisions: plan.decisions }))
  const second = build(root)
  assert.equal(second.status, 0, second.stderr)
  assert.match(second.stdout + second.stderr, /roadmap\.json does not hold what decisions\.json says now: run node research\/plan\/build-roadmap\.mjs, then this again/)
})

test('the summary counts a rejected or dropped slice as closed', (t) => {
  const plan = samplePlan()
  plan.slices[0].status = 'validated'
  plan.slices[1].status = 'rejected'
  assert.match(build(makeProject(t, plan)).stdout, /slices validated: 1 of 1;/)
})

test('--progress-only writes one file and does not need roadmap.json', (t) => {
  const root = makeProject(t, samplePlan(), { 'research/plan/roadmap.json': null })
  const result = build(root, '--progress-only')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(readdirSync(join(root, 'research/artifact/dist')), ['progress.js'])
})

test('wrong use is one line and exit code 2', (t) => {
  const missing = build(makeProject(t, samplePlan(), { 'research/plan/roadmap.json': null }))
  assert.equal(missing.status, 2)
  assert.match(missing.stderr, /roadmap\.json is missing: run node research\/plan\/build-roadmap\.mjs first/)
  assert.equal(build(makeProject(t), '--fast').status, 2)
  assert.match(build(makeProject(t), '--help').stdout, /--progress-only/)
})

test('a link that leads nowhere stops the build and names the row', (t) => {
  const plan = samplePlan()
  plan.slices[1].dependsOn = ['S-009']
  plan.matrix.competitors[0].ratings.list.level = 'super'
  const root = makeProject(t, plan)
  const result = build(root)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /research\/plan\/slices\.json: S-002: names the slice S-009, which the plan does not have/)
  assert.match(result.stderr, /competitor-matrix\.json: one: has the level "super" for list/)
  assert.ok(!existsSync(dist(root, 'data.js')), 'nothing is written')
})

test('an item of the wrong form stops the build and names the file, the item and the field', (t) => {
  const plan = samplePlan()
  plan.gaps[0].alternatives = [{ idea: 'Wait', why: 'It loses' }]
  plan.areas[0].regions = 'Header'
  plan.features[0].security = ['One', { two: 'Two' }]
  plan.decisions[0].options = ['A file']
  plan.decisions[0].simple = { text: 'Where it is kept' }
  plan.digest.topics[0].keyFindings[0].source = { url: 'x' }
  const areas = JSON.stringify({ areas: plan.areas, visionDeferred: ['§3.3'] })
  const result = build(makeProject(t, plan, { 'research/plan/areas.json': areas }))
  assert.equal(result.status, 1)
  for (const line of [
    'research/plan/gaps.json: G01: alternatives[0] is an object; write it as a text',
    'research/plan/areas.json: AAA: regions is a text; write it as a list of texts',
    'research/plan/areas.json: visionDeferred[0]: is a text; write it as an object',
    'research/plan/features/AAA.json: AAA-01: security[1] is an object; write it as a text',
    'research/plan/decisions.json: D01: options[0] is a text; write it as an object',
    'research/plan/decisions.json: D01: simple is an object; write it as a text',
    'research/plan/research-digest.json: tech: keyFindings[0].source is an object; write it as a text',
    'then run node research/plan/build-roadmap.mjs',
  ])
    assert.ok(result.stderr.includes(line), `${line}\n${result.stderr}`)
})

test('a broken record is named with its line', (t) => {
  const { problems, notes, progress } = progressOf(t, {
    'research/PROGRESS.md': table(LEDGER, 'K0 | Intake | on_hold | — | — | —', 'K1 | Scaffold | done | K0'),
    'research/delivery/owner-actions.md': '# Owner actions\n',
    'research/delivery/decisions-log.md': table('Decision | Date | What and why', 'D01 | yesterday | Because'),
    'research/delivery/actuals.csv': 'slice,role\n',
  })
  assert.match(notes.join('\n'), /PROGRESS\.md:3: K0 has the status "on_hold", which is none of .*shown as written/)
  assert.equal(progress.ledger[0].status, 'on_hold')
  assert.match(problems.join('\n'), /PROGRESS\.md:4: 4 cells where the table has 6/)
  assert.match(problems.join('\n'), /owner-actions\.md: no table with the columns Action \| Unblocks/)
  assert.match(problems.join('\n'), /decisions-log\.md:3: "yesterday" is not a date/)
  assert.match(problems.join('\n'), /actuals\.csv:1: the header is not/)
})

test('statuses: the plan and the ledger together, the one further on wins', (t) => {
  const plan = samplePlan()
  plan.slices.push({ ...plan.slices[0], id: 'S-003', status: 'validated' }, { ...plan.slices[0], id: 'S-004' }, { ...plan.slices[0], id: 'S-005', status: 'dropped' })
  const rows = [
    'S-001 implement | One | done | — | a | —', 'S-001 validate | One | in_progress | — | b | —',
    'S-002 implement | Two | `in_progress` | — | c | —', 'S-002 validate | Two | pending | — | — | —',
    'S-003 implement | Three | in_progress | — | d | —', 'S-004 implement | Four | blocked (no key) | — | e | —',
    'GATE | The owner approves | GATE | — | owner | —',
  ]
  const { progress, problems } = progressOf(t, { 'research/PROGRESS.md': table(LEDGER, ...rows) }, plan)
  assert.deepEqual(problems, [])
  assert.deepEqual(progress.status.slices, { 'S-001': 'implemented', 'S-002': 'in_progress', 'S-003': 'validated', 'S-004': 'blocked', 'S-005': 'dropped' })
  assert.equal(progress.status.milestones.M0, 'in_progress')
  assert.equal(progress.ledger.at(-1).status, 'gate')
  const tested = progressOf(t, { 'research/PROGRESS.md': table(LEDGER, 'M0 e2e | Test it | in_progress | — | f | —') }).progress
  assert.equal(tested.status.milestones.M0, 'testing')
})

test('a gate waits for the owner only when the steps before it are finished', (t) => {
  const gates = (...rows) => progressOf(t, { 'research/PROGRESS.md': table(LEDGER, ...rows) }).progress.ledger.filter((r) => r.id === 'GATE').map((r) => r.status)
  const kickoff = (k3) => [`K3 | Gaps | ${k3} | — | a | —`, 'GATE | Direction | GATE | K3 | owner | —', 'K7 | Page | pending | GATE | — | —', 'GATE | Plan | GATE | K7 | owner | —']
  assert.deepEqual(gates(...kickoff('in_progress')), ['pending', 'pending'])
  assert.deepEqual(gates(...kickoff('done')), ['gate', 'pending'])
  assert.deepEqual(gates('S-001 implement | One | done | — | a | —', 'S-001 validate | One | pending | — | — | —', 'GATE | Release | GATE | S-001 | owner | —'), ['pending'])
})

test('the owner’s to-do is grouped as its file is: what stands under the first heading is for now', (t) => {
  const under = (heading, ...rows) => `## ${heading}\n\nWords.\n\n${table('Action | Unblocks | Raised | Done', ...rows)}\n`
  const read = (...parts) =>
    progressOf(t, { 'research/delivery/owner-actions.md': `# Owner actions\n\n${parts.join('\n')}` }).progress.ownerActions.map((a) => [a.action, a.when, a.now])
  const later = under('Before people use it', 'Buy the name | Going online | 2030-01-02 | ')
  assert.deepEqual(read(under('Now', 'Try it | S-001 | 2030-01-02 | '), later), [['Try it', 'Now', true], ['Buy the name', 'Before people use it', false]])
  assert.deepEqual(read(under('Now'), later), [['Buy the name', 'Before people use it', false]], 'an empty first group stays the first')
  assert.deepEqual(read(table('Action | Unblocks | Raised | Done', 'Try it | S-001 | 2030-01-02 | ')), [['Try it', '', true]], 'a file without headings')
})

test('what can start is what the plan’s own script says, so a shut gate holds it', (t) => {
  const next = (gate, plan) => progressOf(t, { 'research/PROGRESS.md': table(LEDGER, 'K7 | Page | done | — | — | —', `GATE | Trial: the owner tries it | ${gate} | K7 | owner | —`) }, plan).progress.next
  assert.deepEqual(next('GATE'), { milestone: 'M0', ready: [], gates: ['Trial: the owner tries it'] })
  assert.deepEqual(next('done'), { milestone: 'M0', ready: ['S-001'], gates: [] })
  assert.deepEqual(next('done', emptyPlan()), { milestone: null, ready: [], gates: [] })
  const ahead = progressOf(t, { 'research/PROGRESS.md': table(LEDGER, 'S-001 validate | One | validated | — | b | —') }).progress
  assert.deepEqual(ahead.next.ready, ['S-002'], 'by the statuses the page shows, also when the plan’s file is behind the ledger')
})

test('the records the owner reads', (t) => {
  const { progress, problems } = progressOf(t, {
    'research/delivery/owner-actions.md': table('Action | Unblocks | Raised | Done', 'Choose a \\| b | S-002 | 2030-01-02 |  ', 'Buy it | — | 2030-01-01 | 2030-01-03'),
    'research/delivery/decisions-log.md': table('Decision | Date | What and why', 'Old | 2030-01-01 | One', 'New | 2030-01-02 | See [the plan](../plan/x.md)'),
    'research/delivery/followups.md': table('Item | Raised by | Lands in', 'Fix it | S-001 | S-002, then M0'),
    'docs/whats-new.md': '# What is new\n\n## Next\n\n- You can open it\n  at once\n\nWords in between.\n\n- And close it\n\n## 1.0\n\nNothing yet.\n',
  })
  assert.deepEqual(problems, [])
  assert.deepEqual(progress.ownerActions.map((a) => [a.action, Boolean(a.done)]), [['Choose a | b', false], ['Buy it', true]])
  assert.deepEqual(progress.decisionsLog.map((d) => d.text), ['See the plan', 'One'])
  assert.equal(progress.followups[0].target.id, 'S-002')
  assert.deepEqual(progress.whatsNew, [{ title: 'Next', items: ['You can open it at once', 'And close it'] }])
})

test('measured time is added up; a missing duration comes from the two times', (t) => {
  const head = 'slice,role,agentId,startedAt,finishedAt,durationMin,totalTokens,toolUses,verdict,compactions'
  const { progress, problems } = progressOf(t, {
    'research/delivery/actuals.csv': [
      head, 'K2,research,a,2030-01-01T08:00:00Z,2030-01-01T08:10:00Z,10,1,1,,0',
      'S-001,implement,b,2030-01-01T09:00:00Z,2030-01-01T10:00:00Z,,1,1,"done, with notes",0', 'M0,e2e,c,,,30,1,1,go,0', 'S-002,validate,d,,,,1,1,,0', '',
    ].join('\r\n'),
  })
  assert.equal(progress.actuals.overall.totalMin, 100)
  assert.deepEqual(progress.actuals.overall.roles, { research: 10, implement: 60, e2e: 30 })
  assert.deepEqual([progress.actuals.byMilestone.M0.totalMin, progress.actuals.byMilestone.M0.roles.e2e], [90, 30])
  assert.deepEqual(problems, ['research/delivery/actuals.csv:5: S-002: no readable time in durationMin, startedAt and finishedAt'])
})

test('defects are counted as fixed or moved', (t) => {
  const { progress } = progressOf(t, {
    'research/delivery/reports/S-001-validation-r1.json': JSON.stringify({ verdict: 'PASS', defects: [{ fixedBy: 'validator', deferred: false }, { fixedBy: null, deferred: true }] }),
    'research/delivery/milestones/.gitkeep': '',
    'research/delivery/milestones/M0/defects.json': JSON.stringify({ defects: [{ fixedBy: 'tester', deferred: false }] }),
  })
  assert.deepEqual(progress.quality.bySlice['S-001'], { found: 2, fixed: 1, deferred: 1, verdict: 'PASS' })
  assert.deepEqual(progress.quality.overall, { found: 3, fixed: 2, deferred: 1 })
})

test('go or no-go comes from the milestone’s record, with the owner’s signature', (t) => {
  const record = (signedAt) => JSON.stringify({ verdict: 'go', items: [{ item: 'All pass', result: 'pass' }, { item: 'Backups', result: 'fail' }], ownerSignOff: { required: true, signedAt } })
  const file = 'research/delivery/milestones/M0/gonogo.json'
  const read = (text) => progressOf(t, { [file]: text })
  assert.deepEqual(read(record('2030-02-01')).progress.status.goNoGo.M0, { verdict: 'go', record: file, passed: 1, failed: ['Backups'], signature: { signedAt: '2030-02-01' } })
  assert.match(read('{').problems[0], /M0\/gonogo\.json: cannot be read/)
  const unfilled = read(JSON.stringify({ verdict: '[[' + 'FILL: go or no-go]]', items: [] }))
  assert.deepEqual([unfilled.progress.status.goNoGo, unfilled.problems], [{}, []], 'the tester has not filled it in yet')
})

test('a secret stops the build; an address or a private path is only named', (t) => {
  const plan = samplePlan()
  plan.features[0].what = 'Uses AKIA' + 'ABCDEFGHIJKLMNOP'
  const secret = build(makeProject(t, plan))
  assert.equal(secret.status, 1)
  assert.match(secret.stderr, /data\.js: something in it looks like a secret key/)
  plan.features[0].what = ['Ask ana', 'sample.org or bob@example.com'].join('@')
  const named = build(makeProject(t, plan))
  assert.equal(named.status, 0)
  assert.match(named.stderr, /an e-mail address \("ana@sample\.org"\)/)
})

test('the process and the settings come from the project', (t) => {
  const root = makeProject(t, samplePlan(), {
    'research/plan/delivery-process.md': '# Process\n\nIn short: [steps](x.md).\n\n## 1. Roles\n\nOne does it all.\n',
    'research/delivery/delivery.config.json': JSON.stringify({ project: { slug: 'x' }, maxAgents: 1, lanes: 'single', verify: { coverage: 75, steps: [], env: {} } }),
  })
  const read = readProcess(root, [])
  assert.deepEqual([read.intro, read.sections], ['In short: steps.', [{ title: '1. Roles', text: 'One does it all.' }]])
  assert.deepEqual(read.settings, [['maxAgents', 1], ['lanes', 'single'], ['coverage', 75]])
  assert.deepEqual(readProcess(makeProject(t), []).sections, [])
})

const tokens = readFileSync(new URL('./src/tokens.css', import.meta.url), 'utf8')
const accent = (colour) => withAccent(tokens.replace(/--accent-from: #[0-9a-f]{6}/, () => `--accent-from: ${colour}`))

test('the theme keeps its contrast with any accent', () => {
  assert.equal(Math.round(contrast('#000000', '#ffffff')), 21)
  const colours = ['#000000', '#ffffff', '#808080', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#00ffff', '#ff00ff', '#f5c518', '#0862c1', '#112233', '#fde2ef']
  for (const colour of colours) assert.deepEqual(checkTheme(accent(colour).css), [], colour)
  assert.match(checkTheme(tokens.replace('--muted: light-dark(#5d6570', '--muted: light-dark(#9aa2ad')).join('\n'), /--muted on --sheet is 2\.\d+ to 1 in the light theme; it needs 4\.5/)
})

test('the accent is one setting; a wrong one is named, a risky one is noted', () => {
  assert.deepEqual([withAccent(tokens).problems, withAccent(tokens).notes], [[], []])
  assert.match(accent('blue').problems[0], /--accent-from is "blue"; write one colour like #0862c1/)
  assert.match(accent('#00a27c').notes[0], /nearly the hue of --idea, which stands for the owner’s ideas/)
  assert.match(accent('#777777').notes[0], /nearly grey/)
})
