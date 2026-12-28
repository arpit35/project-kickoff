import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { test } from 'node:test'

import { loadPlan } from './lib/plan.mjs'
import { file, ledger, make, projectWith, script } from './lib/testing.mjs'
import { lanesOf, nextSlices } from './next-slices.mjs'

/** A plan whose first milestone holds the given slices. `config` goes into delivery.config.json. */
function next(t, slices, { lanes, config = {}, milestones, progress, taken } = {}) {
  const root = projectWith(t, (docs) => {
    docs['CHANGELOG.md'] = '# Changes\n'
    if (progress) docs['research/PROGRESS.md'] = progress
    file(docs, 'slices.json').slices = slices
    file(docs, 'milestones.json').milestones = milestones ?? [make.milestone('M0', slices.map((s) => s.id))]
    Object.assign(docs['research/delivery/delivery.config.json'], config)
  })
  return nextSlices(loadPlan(root), lanes, taken)
}
const slice = (n, more) => make.slice(`S-00${n}`, 'M0', more)
const reasonFor = (result, id) => result.leftOut.find((s) => s.id === id)?.reason

test('a slice is ready when everything it depends on is validated; the most awaited goes first', (t) => {
  const result = next(t, [
    slice(1, { status: 'validated' }),
    slice(2, { dependsOn: ['S-001'] }),
    slice(3, { dependsOn: ['S-001'] }),
    slice(4, { dependsOn: ['S-003'] }),
  ])
  assert.deepEqual(result.ready.map((s) => [s.id, s.waiting]), [['S-003', 1], ['S-002', 0]])
  assert.deepEqual(result.group, ['S-003'])
  assert.equal(reasonFor(result, 'S-004'), 'waits for S-003 (planned)')
  assert.equal(result.advice, 'Next: node research/plan/make-brief.mjs S-003')
})

test('the largest group shares no path, and says why each other slice waits', (t) => {
  const result = next(
    t,
    [
      slice(1, { writeSet: ['src/a/**', 'CHANGELOG.md'] }),
      slice(2, { writeSet: ['src/a/x.ts', 'src/b/**'] }),
      slice(3, { writeSet: ['src/c/**', 'CHANGELOG.md'] }),
      slice(4, { writeSet: ['src/d/**'] }),
      slice(5, { writeSet: ['src/e/**'] }),
    ],
    { lanes: 3 },
  )
  assert.deepEqual(result.group, ['S-001', 'S-003', 'S-004'])
  assert.match(reasonFor(result, 'S-002'), /writes src\/a\/x\.ts, which S-001 writes too/)
  assert.equal(reasonFor(result, 'S-005'), 'fits, but no lane is left')
  assert.match(result.advice, /^Worktrees need "lanes"/)
  assert.match(result.advice, /worktree\.mjs open S-001\n.*make-brief\.mjs S-001 --worktree/)
})

test('a slice of shared code runs alone', (t) => {
  const first = next(t, [slice(1, { sharedCode: true }), slice(2), slice(3)], { lanes: 3 })
  assert.deepEqual(first.group, ['S-001'])
  assert.match(reasonFor(first, 'S-002'), /S-001 changes code most of the product uses/)
  const later = next(t, [slice(1), slice(2, { sharedCode: true }), slice(3)], { lanes: 3 })
  assert.deepEqual(later.group, ['S-001', 'S-003'])
})

test('two migrations at once would follow the same last one', (t) => {
  const migrations = (folder, config) =>
    next(t, [slice(1, { writeSet: [`src/a/${folder}/1.sql`] }), slice(2, { writeSet: [`src/b/${folder}/2.sql`] })], { lanes: 2, config }).group
  assert.deepEqual(migrations('migrations'), ['S-001'])
  assert.deepEqual(migrations('changes'), ['S-001', 'S-002'])
  assert.deepEqual(migrations('changes', { plan: { migrationFolders: ['changes'] } }), ['S-001'])
})

test('a slice in work takes a lane, and keeps what it writes', (t) => {
  const result = next(
    t,
    [slice(1, { status: 'implemented', writeSet: ['src/a/**'] }), slice(2, { writeSet: ['src/a/x.ts'] }), slice(3), slice(4)],
    { lanes: 2 },
  )
  assert.deepEqual(result.inWork.map((s) => s.id), ['S-001'])
  assert.deepEqual(result.group, ['S-003'])
  assert.match(reasonFor(result, 'S-002'), /which S-001 writes too; S-001 is in work/)
  assert.match(result.advice, /worktree\.mjs open S-003/)
  assert.equal(next(t, [slice(1, { status: 'in_progress' }), slice(2)], { lanes: 1 }).group.length, 0)
})

test('the number of lanes follows the settings', () => {
  assert.equal(lanesOf({ lanes: 'single', maxAgents: 5 }), 1)
  assert.equal(lanesOf({ lanes: 'paired', maxAgents: 5 }), 2)
  assert.equal(lanesOf({ lanes: 'paired', maxAgents: 1 }), 1)
  assert.equal(lanesOf({ lanes: 'parallel', maxAgents: 5 }), 5)
})

test('in pairs the second lane opens when the first slice goes to its validator', (t) => {
  const pair = (status, options) => next(t, [slice(1, { status }), slice(2)], { config: { lanes: 'paired' }, ...options })
  const first = pair('planned')
  assert.deepEqual(first.group, ['S-001'])
  assert.match(first.advice, /^Next: node research\/plan\/make-brief\.mjs S-001\n.*goes to its validator/)
  const building = pair('in_progress')
  assert.deepEqual(building.group, [])
  assert.match(building.advice, /S-001 is in work: .*goes to its validator/)
  const validating = pair('implemented')
  assert.deepEqual(validating.group, ['S-002'])
  assert.match(validating.advice, /worktree\.mjs open S-002/)
  assert.deepEqual(pair('planned', { lanes: 2 }).group, ['S-001', 'S-002'], '--lanes asks for them all at once')
})

test('in pairs the next slice may depend on the one being validated, follow its shared code and go on with its files', (t) => {
  const pair = (second, options = {}) =>
    next(t, [slice(1, { status: 'validated' }), slice(2, { status: 'implemented', ...options.first }), slice(3, second), slice(4, { dependsOn: ['S-003'] })], {
      config: { lanes: 'paired' },
      ...options,
    })
  const depends = pair({ dependsOn: ['S-001', 'S-002'] })
  assert.deepEqual(depends.group, ['S-003'])
  assert.match(depends.advice, /S-003 starts from the commit of S-002, whose validation is pending/)
  assert.equal(reasonFor(depends, 'S-004'), 'waits for S-003 (planned)', 'one step ahead, never two')
  assert.deepEqual(pair({ writeSet: ['src/s-002/a.ts'] }).group, ['S-003'])
  assert.deepEqual(pair({}, { first: { sharedCode: true } }).group, ['S-003'])
  assert.deepEqual(pair({ sharedCode: true }).group, ['S-003'])

  const taken = [{ id: 'S-005', branch: 'origin/slice/s-005', author: 'Some Body' }]
  const held = next(t, [slice(2, { status: 'implemented' }), slice(3, { writeSet: ['src/e/a.ts'] }), slice(5, { writeSet: ['src/e/**'] })], { config: { lanes: 'paired' }, taken })
  assert.deepEqual(held.group, [], 'what somebody else builds is on no commit here')

  for (const options of [{ lanes: 2 }, { config: { lanes: 'parallel' } }]) {
    assert.equal(reasonFor(pair({ dependsOn: ['S-002'] }, options), 'S-003'), 'waits for S-002 (implemented)')
    assert.match(reasonFor(pair({ writeSet: ['src/s-002/a.ts'] }, options), 'S-003'), /which S-002 writes too; S-002 is in work/)
  }
  const building = next(t, [slice(1, { status: 'in_progress' }), slice(2, { dependsOn: ['S-001'] })], { config: { lanes: 'paired' } })
  assert.equal(reasonFor(building, 'S-002'), 'waits for S-001 (in_progress)')
})

test('where checkpoints are turned on, everything is tested once after a few validated slices, and no slice starts before that', (t) => {
  const slices = [1, 2, 3].map((n) => slice(n, { status: 'validated' }))
  const run = (options = {}, { every = 3, summary, open = [slice(4), slice(5)], proofs } = {}) => {
    const root = projectWith(t, (docs) => {
      file(docs, 'slices.json').slices = [...slices, ...open]
      file(docs, 'milestones.json').milestones = [make.milestone('M0', [...slices, ...open].map((s) => s.id))]
      docs['research/delivery/actuals.csv'] =
        `slice,role,finishedAt\n${slices.map((s, i) => `${s.id},validate,2030-01-0${i + 1}T10:00:00Z`).join('\n')}\n`
      if (summary) docs['research/delivery/logs/M0/summary-checkpoint.json'] = { startedAt: '2030-01-02T12:00:00Z', ok: true, final: true, ...summary }
      if (proofs) docs['research/delivery/proofs-waiting.json'] = { waiting: proofs }
      Object.assign(docs['research/delivery/delivery.config.json'], { verify: { checkpointEvery: every }, ...options })
    })
    return nextSlices(loadPlan(root))
  }
  const due = run()
  assert.deepEqual([due.group, due.ready], [[], []])
  assert.equal(reasonFor(due, 'S-004'), 'waits for the checkpoint of M0')
  assert.match(due.advice, /checkpoint of M0 is due: 3 slices .*\n.*verify\.mjs --slice M0 --checkpoint/)
  assert.doesNotMatch(due.advice, /prove\.mjs/)
  assert.match(run({}, { proofs: [{ test: 'a.test.ts::b' }] }).advice, /--checkpoint\n.*prove\.mjs --slice M0 --waiting {2}\(1 repaired test waits/)
  assert.equal(due.checkpoint, 'checkpoint: 3 slices of M0 validated since it began, one is due after every 3')
  assert.equal(run({}, { summary: {} }).checkpoint, 'checkpoint: 1 slice of M0 validated since the last one, one is due after every 3')
  assert.deepEqual(run({}, { every: 4 }).group, ['S-004'])
  const off = run({}, { every: 0 })
  assert.deepEqual([off.group, off.checkpoint], [['S-004'], null], '0 is off, as it is when nothing is set')
  assert.deepEqual(run({}, { summary: {} }).group, ['S-004'], 'one slice was validated since the last one')
  assert.equal(run({}, { every: 1, summary: {} }).group.length, 0)
  const red = run({}, { summary: { ok: false, final: false } })
  assert.match(red.advice, /last checkpoint of M0 is not green/)
  assert.deepEqual(red.group, [])
  assert.match(run({}, { open: [] }).advice, /Next is its milestone pass/, 'the pass runs everything anyway')
  assert.match(run({}, { open: [slice(4, { status: 'in_progress' })] }).advice, /Nothing can start beside S-004/)
})

test('nothing starts before the owner has opened the gates of the kickoff', (t) => {
  const shut = next(t, [slice(1)], { progress: ledger('done', 'GATE') })
  assert.deepEqual([shut.group, shut.gates], [[], ['Plan']])
  assert.match(shut.advice, /GATE "Plan" in research\/PROGRESS\.md is not open/)
  assert.equal(reasonFor(shut, 'S-001'), 'waits for the owner')
  assert.deepEqual(shut.ready, [], 'a slice is ready or it waits, never both')
  assert.deepEqual(next(t, [slice(1)], { progress: ledger('done', 'done') }).group, ['S-001'])
})

test('a rejected slice holds the milestone up no longer than a dropped one', (t) => {
  assert.match(next(t, [slice(1, { status: 'validated' }), slice(2, { status: 'rejected' })]).advice, /Next is its milestone pass/)
})

test('while the pass of a milestone runs nothing starts, and its verdict says what comes next', (t) => {
  const testing = (goNoGo, more = []) =>
    next(t, [slice(1, { status: 'validated' }), ...more], {
      milestones: [make.milestone('M0', ['S-001', ...more.map((s) => s.id)], { status: 'testing', goNoGo })],
    })
  const record = 'research/delivery/milestones/M0/gonogo.json'
  const running = testing(null, [slice(2)])
  assert.deepEqual(running.group, [])
  assert.match(running.advice, /The pass of M0 is running/)
  assert.equal(reasonFor(running, 'S-002'), 'waits for the pass of M0')
  assert.deepEqual(running.ready, [])
  const no = { verdict: 'no-go', record }
  assert.match(testing(no).advice, /no-go.*--for M0-D1[^]*milestone M0 --status done/)
  assert.deepEqual(testing(no, [slice(2, { kind: 'fix' })]).group, ['S-002'])
  assert.match(testing({ verdict: 'go', record }).advice, /M0 waits for the owner at its GATE[^]*milestone M0 --status done/)
})

test('a milestone is finished before the next one begins', (t) => {
  const slices = [slice(1, { status: 'validated' }), make.slice('S-002', 'M1')]
  const milestones = (status) => [make.milestone('M0', ['S-001'], { status }), make.milestone('M1', ['S-002'])]
  const waiting = next(t, slices, { milestones: milestones('in_progress') })
  assert.deepEqual(waiting.ready, [])
  assert.match(waiting.advice, /Every slice of M0 is closed\. Next is its milestone pass, alone/)
  assert.deepEqual(next(t, slices, { milestones: milestones('done') }).group, ['S-002'])
  const last = next(t, slices.slice(0, 1), { milestones: milestones('done').slice(0, 1) })
  assert.match(last.advice, /^Every milestone is done\. .*research\/plan\/prompts\/_shared\.md/)
})

test('a slice that somebody holds on the remote is not ready, keeps what it writes, and takes no lane here', (t) => {
  const slices = [
    slice(1, { writeSet: ['src/a/**'] }),
    slice(2, { writeSet: ['src/a/x.ts'] }),
    slice(3, { writeSet: ['src/c/**'] }),
    slice(4, { status: 'validated' }),
  ]
  const taken = [
    { id: 'S-001', branch: 'origin/slice/s-001', author: 'Some Body' },
    { id: 'S-004', branch: 'origin/slice/s-004', author: 'Some Body' },
  ]
  const result = next(t, slices, { taken })
  assert.equal(reasonFor(result, 'S-001'), 'taken: origin/slice/s-001, Some Body')
  assert.match(reasonFor(result, 'S-002'), /writes src\/a\/x\.ts, which S-001 writes too; S-001 is in work/)
  assert.deepEqual(result.group, ['S-003'])
  assert.deepEqual(result.inWork, [])
  assert.equal(reasonFor(result, 'S-004'), undefined, 'a branch that nobody deleted after the merge holds nothing')
  assert.match(next(t, slices.slice(0, 2), { taken: taken.slice(0, 1) }).advice, /^Nothing can start beside S-001\./)
  assert.match(next(t, slices.slice(0, 1), { taken: taken.slice(0, 1) }).advice, /^Nothing is free in M0: S-001 is taken\./)
})

test('the longest chain says how many rounds a milestone takes at least', (t) => {
  const slices = [slice(1), slice(2, { dependsOn: ['S-001'] }), slice(3), slice(4, { dependsOn: ['S-002', 'S-003'] })]
  assert.deepEqual(next(t, slices).chain, ['S-001', 'S-002', 'S-004'])
  const begun = [slice(1, { status: 'validated' }), ...slices.slice(1)]
  assert.deepEqual(next(t, begun).chain, ['S-002', 'S-004'], 'what is closed needs no round')
})

test('the command knows the slices on the remote from what git fetched last, except the one of this branch', (t) => {
  const root = projectWith(t, (docs) => {
    file(docs, 'slices.json').slices = [slice(1), slice(2), slice(3, { dependsOn: ['S-001'] })]
    file(docs, 'milestones.json').milestones = [make.milestone('M0', ['S-001', 'S-002', 'S-003'])]
  })
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' })
  git('init', '-q', '-b', 'slice/s-001')
  git('-c', 'user.name=Some Body', '-c', 'user.email=somebody@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'x')
  for (const name of ['origin/slice/s-001', 'origin/slice/s-002', 'origin/slice/notes', 'origin/main']) git('update-ref', `refs/remotes/${name}`, 'HEAD')
  const { stdout } = script('next-slices.mjs', root)
  assert.match(stdout, /May start together: S-001\n/)
  assert.match(stdout, /S-002 {2}taken: origin\/slice\/s-002, Some Body/)
  assert.match(stdout, /Longest chain: S-001, S-003 \(2 of 3 open slices, so 2 rounds at least\)/)
})

test('a blocked slice is named and never started', (t) => {
  const result = next(t, [slice(1, { status: 'blocked' })])
  assert.equal(reasonFor(result, 'S-001'), 'is blocked')
  assert.match(result.advice, /look at the blocked slices first/)
})

test('a slice whose brief would be refused is named long before its turn', (t) => {
  const root = projectWith(t, (docs) => {
    const [first, second, third] = file(docs, 'slices.json').slices
    Object.assign(first, { status: 'in_progress' })
    Object.assign(second, { acceptance: ['ONE-01 #1'] })
    Object.assign(third, { featureIds: ['ONE-01', 'ONE-02'], acceptance: ['ONE-01 #2'] })
    file(docs, 'slices.json').featureSplits = [{ featureId: second.featureIds[0], sliceIds: [second.id, third.id], reason: 'Too much at once.' }]
  })
  const { stdout } = script('next-slices.mjs', root)
  assert.match(stdout, /^to do: make-brief\.mjs will refuse S-002 and S-003, whose rules nobody has named: see featureSplits ONE-01\. /m)
  const named = JSON.parse(script('next-slices.mjs', root, '--json').stdout).refused
  assert.deepEqual(named.map((s) => s.id), ['S-002', 'S-003'])
  assert.match(named[0].lines[0], /featureSplits ONE-01: "rules" gives no slice behaviour/)
  assert.match(script('build-roadmap.mjs', root, '--strict', '--quiet').stdout, /^to do: make-brief\.mjs will refuse S-002 and S-003/m)
  assert.doesNotMatch(script('next-slices.mjs', projectWith(t)).stdout, /to do:/)
})

test('the command prints text or JSON, and refuses a wrong number of lanes', (t) => {
  const root = projectWith(t)
  assert.doesNotMatch(script('next-slices.mjs', root).stdout, /checkpoint/)
  const counted = projectWith(t, (docs) => (docs['research/delivery/delivery.config.json'].verify = { checkpointEvery: 4 }))
  assert.match(script('next-slices.mjs', counted).stdout, /^checkpoint: 0 slices of M0 validated since it began, one is due after every 4$/m)
  assert.match(script('next-slices.mjs', root).stdout, /May start together: S-001/)
  assert.deepEqual(JSON.parse(script('next-slices.mjs', root, '--json', '--lanes', '2').stdout).group, ['S-001'])
  for (const lanes of ['0', 'two', '1.5']) assert.equal(script('next-slices.mjs', root, '--lanes', lanes).status, 2)
})
