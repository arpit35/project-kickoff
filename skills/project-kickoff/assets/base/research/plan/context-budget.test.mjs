import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { SIZING_DEFAULTS, calibrate, contextTokens, sizeProblems } from './context-budget.mjs'
import { loadPlan } from './lib/plan.mjs'
import { file, make, projectWith, samplePlan, script, writeProject } from './lib/testing.mjs'

const sizing = (docs, settings) => (docs['research/delivery/delivery.config.json'].plan = { sizing: settings })
const stored = (root) => JSON.parse(readFileSync(join(root, 'research', 'plan', 'slices.json'), 'utf8')).slices
const slice = (plan, id) => plan.slices.find((s) => s.id === id)

test('the figure is the session, plus the features, criteria, lines and files to read', (t) => {
  const plan = loadPlan(
    projectWith(t, (docs) => {
      sizing(docs, { session: 1000, perFeature: 2000, perCriterion: 3000, perLine: 10, perFileToRead: 5000 })
      file(docs, 'slices.json').slices[1].estimate = { linesWritten: 100, filesToRead: 2 }
    }),
  )
  assert.equal(contextTokens(slice(plan, 'S-002'), plan), 1000 + 2000 + 2 * 3000 + 100 * 10 + 2 * 5000)
})

test('a follow-up that lands in a slice is work, so it makes the slice larger', (t) => {
  const root = projectWith(t, (docs) => (docs['research/delivery/followups.md'] += '| The label is cut off | S-001 | S-002 |\n'))
  const plan = loadPlan(root)
  assert.equal(contextTokens(slice(plan, 'S-002'), plan) - contextTokens(slice(plan, 'S-003'), plan), SIZING_DEFAULTS.perCriterion)
})

test('each limit is a setting of the project', (t) => {
  const plan = loadPlan(projectWith(t, (docs) => sizing(docs, { maxCriteria: 1, maxLines: 50, maxFeatures: 0, limit: 1000 })))
  const [problem] = sizeProblems(slice(plan, 'S-002'), plan)
  for (const part of ['2 criteria (at most 1)', '400 planned lines (at most 50)', '1 feature (at most 0)', '(at most 1k)'])
    assert.ok(problem.includes(part), part)
})

test('one number moves all figures to another kind of project, and the limits on criteria and lines with them', (t) => {
  const planOf = (settings) => loadPlan(projectWith(t, (docs) => sizing(docs, settings)))
  const [full, half] = [planOf({}), planOf({ scale: 0.5 })]
  assert.equal(contextTokens(slice(half, 'S-002'), half), Math.round(contextTokens(slice(full, 'S-002'), full) / 2000) * 1000)
  const [problem] = sizeProblems(slice(half, 'S-002'), planOf({ scale: 0.5, maxCriteria: 0.5, maxLines: 150, maxFeatures: 0 }))
  for (const part of ['2 criteria (at most 1)', '400 planned lines (at most 300)', '1 feature (at most 0)']) assert.ok(problem.includes(part), problem)
})

/** A plan of equal slices that are built, each with the runs given for it, and one that is still planned. */
function measured(t, settings, ...slices) {
  const rows = ['slice,role,agentId,startedAt,finishedAt,durationMin,totalTokens,toolUses,verdict,compactions']
  const root = projectWith(t, (docs) => {
    sizing(docs, settings)
    file(docs, 'slices.json').slices = [...slices, null].map((runs, i) => {
      const id = `S-00${i + 1}`
      for (const { tokens, compactions = 0, verdict = 'implemented' } of runs ?? [])
        rows.push(`${id},implement,a1,x,y,10,${tokens},30,${verdict},${compactions}`, `${id},validate,a2,x,y,10,900000,30,PASS,0`)
      return make.slice(id, 'M0', { acceptance: ['Given a, when b, then c.', 'Given d, when e, then f.'], status: runs ? 'validated' : 'planned' })
    })
    file(docs, 'milestones.json').milestones[0].sliceIds = file(docs, 'slices.json').slices.map((s) => s.id)
    docs['research/delivery/actuals.csv'] = `${rows.join('\n')}\n`
  })
  return loadPlan(root)
}
/** What the defaults predict for one of these slices: 300k + 2 x 20k + 400 x 150. */
const EACH = 400_000
const run = (share, more) => [{ tokens: EACH * share, ...more }]

test('finished slices correct the figures downwards, with a margin that shrinks with their number', (t) => {
  const one = calibrate(measured(t, {}, run(0.3)))
  assert.match(one, /too high/)
  assert.match(one, /1 slice was predicted at 400k and measured at 120k/)
  assert.match(one, /plan\.sizing\.scale in research\/delivery\/delivery\.config\.json to 0\.45 \(now 1\)/)
  assert.match(one, /a ceiling, not a target/)
  assert.equal(calibrate(measured(t, { scale: 0.45 }, run(0.3))), null, 'the same measurement asks only once')
  assert.match(calibrate(measured(t, { scale: 0.45 }, run(0.3), run(0.28), run(0.31), run(0.3))), /to 0\.35 \(now 0\.45\)/)
  assert.equal(calibrate(measured(t, { scale: 0.35 }, run(0.3))), null, 'a good guess is not made worse by one run')
})

test('they correct the figures upwards too, and are silent when these fit or nothing was measured', (t) => {
  const low = calibrate(measured(t, {}, run(1.5), run(1.6), run(1.1)))
  assert.match(low, /too low/)
  assert.match(low, /to 1\.5 \(now 1\)/)
  assert.match(low, /split/)
  assert.equal(calibrate(measured(t, {}, run(1.1), run(0.9))), null)
  assert.equal(calibrate(measured(t, {})), null)
})

test('only whole runs are measurements: none that was cut off, repeated or compacted', (t) => {
  const cut = [{ tokens: 90_000, verdict: 'partial' }, { tokens: 80_000 }]
  assert.equal(calibrate(measured(t, {}, cut, run(1))), null)
  assert.equal(calibrate(measured(t, {}, run(0.2, { compactions: 1 }), run(1), run(1))), null)
  assert.equal(calibrate(measured(t, {}, run(''))), null)
})

test('runs that were compacted say that the limit is too high for the context window', (t) => {
  const advice = calibrate(measured(t, {}, run(0.3, { compactions: 2 }), run(0.4, { compactions: 1 }), run(0.35)))
  assert.match(advice, /limit is too high for the agents' context window \(compacted: 2 of 3 finished slices\)/)
  assert.match(advice, /plan\.sizing\.limit .* to 280000 \(now 700000\)/)
  assert.equal(calibrate(measured(t, { limit: 280_000 }, run(0.3, { compactions: 2 }))), null)
})

test('the command shows what was measured beside the figure, and the advice below', (t) => {
  const plan = measured(t, {}, run(0.3))
  const { stdout } = script('context-budget.mjs', plan.root)
  assert.match(stdout, /S-001 .*\(validated: figure kept, measured 120k\)/)
  assert.match(stdout, /to 0\.45 \(now 1\)/)
  assert.match(script('next-slices.mjs', plan.root).stdout, /plan\.sizing\.scale/)
})

test('a setting that does not exist, or is no number, is refused by name', (t) => {
  for (const [settings, message] of [
    [{ maxCriterias: 9 }, /plan\.sizing has no setting "maxCriterias"/],
    [{ limit: 'a lot' }, /plan\.sizing\.limit must be a number/],
    [{ scale: 0 }, /plan\.sizing\.scale must be a number above 0/],
  ]) {
    const docs = samplePlan()
    sizing(docs, settings)
    const { status, stderr } = script('context-budget.mjs', writeProject(t, docs))
    assert.equal(status, 2)
    assert.match(stderr, message)
  }
})

test('--write stores the figure of planned slices and keeps the one a slice was built under', (t) => {
  const docs = samplePlan()
  Object.assign(file(docs, 'slices.json').slices[0], { status: 'validated', estimate: { linesWritten: 400, contextTokens: 123000 } })
  const root = writeProject(t, docs)
  const { status, stdout } = script('context-budget.mjs', root, '--write')
  assert.equal(status, 0)
  assert.match(stdout, /S-001 +123k .*\(validated: figure kept\)/)
  assert.match(stdout, /stored 2 changed figures/)
  const plan = loadPlan(root)
  assert.deepEqual(stored(root).map((s) => s.estimate.contextTokens), [
    123000,
    contextTokens(slice(plan, 'S-002'), plan),
    contextTokens(slice(plan, 'S-003'), plan),
  ])
  assert.match(script('context-budget.mjs', root, '--write').stdout, /stored 0 changed figures/)
})

test('a planned slice that is too large ends with exit code 1 and says what to do', (t) => {
  const root = projectWith(t, (docs) => (file(docs, 'slices.json').slices[1].estimate.linesWritten = 9000))
  const { status, stdout } = script('context-budget.mjs', root)
  assert.equal(status, 1)
  assert.match(stdout, /S-001 +\d+k  0 features, 1 criterion, 400 lines/)
  assert.match(stdout, /S-002 is too large for one session: .*Give a part that is of use by itself to a slice of its own/)
})
