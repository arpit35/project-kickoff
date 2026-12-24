// How large a slice is. A slice has to fit one agent session with its tests, and what runs out in a
// session is context, not time. So this file predicts the context an implementer's session ends with
// and compares it with a limit. It sizes slices for the coordinator; it is not a time estimate, and
// working agents never see its figures.
//
//   context = session + features x perFeature + criteria x perCriterion
//             + planned lines x perLine + large files to read x perFileToRead
//
// all of it x scale. Every figure is a setting, `plan.sizing` in research/delivery/delivery.config.json.
// The defaults were measured on a large web project, with long rules, much code to read and tests in
// browsers: half of the runs ended above their figure, one in ten by more than 40%. A small command line
// tool in a new repository needed a third of them. So `scale` moves them all to your kind of project: judge it
// before the first slice (prompts/slicing.md, "How large"). From the first validated slice on this script
// compares the figures with research/delivery/actuals.csv and says when to change it.
import { join } from 'node:path'

import { UsageError, count, isMain, readArgs, readText, run, toJson, writeText } from './lib/cli.mjs'
import { byId, criteriaOf, inPlanOrder, loadSoundPlan } from './lib/plan.mjs'

export const SIZING_DEFAULTS = {
  session: 300_000, // opening (rules, brief, finding one's way) and closing (check, report), whatever the size
  perFeature: 15_000, // its specification, its surface, its section in the report
  perCriterion: 20_000, // building it, testing it, proving it; the strongest signal of all
  perLine: 150, // a planned line of code or test: written, run, read again, corrected
  perFileToRead: 5_000, // a large existing file the work rests on; assumed, not measured
  scale: 1, // of all five; see above

  // About 0.7 of the agents' context window, here 1M tokens: a run that ends 40% above it still fits. A
  // compaction loses what the agent has read.
  limit: 700_000,
  maxCriteria: 11, // at scale 1 the same ceiling in other units; both are divided by the scale
  maxLines: 1_500, // of code and tests together
  maxFeatures: 5, // above it, features stop being closely related; the scale does not touch it
}

/** The settings of this project. A name that does not exist is a typing mistake, not a setting. */
export function sizingOf(plan) {
  const given = plan.config?.plan?.sizing ?? {}
  for (const [name, value] of Object.entries(given)) {
    if (!(name in SIZING_DEFAULTS)) throw new UsageError(`delivery.config.json: plan.sizing has no setting "${name}"`)
    if (!(Number.isFinite(value) && value >= 0))
      throw new UsageError(`delivery.config.json: plan.sizing.${name} must be a number from 0`)
  }
  if (given.scale === 0) throw new UsageError('delivery.config.json: plan.sizing.scale must be a number above 0')
  return { ...SIZING_DEFAULTS, ...given }
}

const round = (n) => Math.round(n / 1000) * 1000

/** The measures of a slice. A follow-up that lands in it is work, so it counts as a criterion. */
export function measuresOf(slice, plan) {
  const { owned, sliceWide } = criteriaOf(slice, plan)
  return {
    features: slice.featureIds?.length ?? 0,
    criteria: owned.length + sliceWide.length + (plan.followUps?.get(slice.id)?.length ?? 0),
    lines: slice.estimate?.linesWritten ?? 0,
    filesToRead: slice.estimate?.filesToRead ?? 0,
  }
}

export function contextTokens(slice, plan) {
  const sizing = sizingOf(plan)
  const m = measuresOf(slice, plan)
  const full =
    sizing.session +
    m.features * sizing.perFeature +
    m.criteria * sizing.perCriterion +
    m.lines * sizing.perLine +
    m.filesToRead * sizing.perFileToRead
  return round(sizing.scale * full)
}

/** Why a slice is too large, in words that say what to do; empty when it fits. */
export function sizeProblems(slice, plan) {
  const sizing = sizingOf(plan)
  const m = measuresOf(slice, plan)
  const tokens = contextTokens(slice, plan)
  const maxCriteria = Math.floor(sizing.maxCriteria / sizing.scale)
  const maxLines = Math.floor(sizing.maxLines / sizing.scale)
  const over = []
  if (m.criteria > maxCriteria) over.push(`${count(m.criteria, 'criterion', 'criteria')} (at most ${maxCriteria})`)
  if (m.lines > maxLines) over.push(`${m.lines} planned lines (at most ${maxLines})`)
  if (m.features > sizing.maxFeatures) over.push(`${count(m.features, 'feature')} (at most ${sizing.maxFeatures})`)
  if (tokens > sizing.limit)
    over.push(`${tokens / 1000}k tokens of context (at most ${sizing.limit / 1000}k)`)
  const way =
    m.features > 1 ? 'Move a feature to another slice' : 'Give a part that is of use by itself to a slice of its own'
  return over.length ? [`is too large for one session: ${over.join(', ')}. ${way}`] : []
}

/** A slice keeps the figure it was briefed under, so that actuals.csv compares like with like. */
export const isFrozen = (slice) => slice.status !== 'planned'

/**
 * The validated slices whose implementer ran once from start to end: `{ id, tokens, compacted, predicted }`.
 * `totalTokens` is the context after the last step, so only a run without a compaction measures anything.
 */
export function measuredRuns(plan) {
  const [head, ...lines] = (readText(join(plan.root, 'research', 'delivery', 'actuals.csv')) ?? '').trim().split('\n')
  const names = head.split(',')
  const rows = lines.map((line) => Object.fromEntries(line.split(',').map((value, i) => [names[i], value.trim()])))
  return plan.slices.flatMap((slice) => {
    const runs = rows.filter((row) => row.slice === slice.id && row.role === 'implement')
    const tokens = Number(runs[0]?.totalTokens)
    if (slice.status !== 'validated' || runs.length !== 1 || runs[0].verdict !== 'implemented' || !(tokens > 0)) return []
    return [{ id: slice.id, tokens, compacted: Number(runs[0].compactions) > 0, predicted: contextTokens(slice, plan) }]
  })
}

const thousands = (tokens) => `${Math.round(tokens / 1000)}k`
const sum = (runs, key) => runs.reduce((total, run) => total + run[key], 0)
const upTo05 = (x) => Math.ceil(x * 20 - 1e-6) / 20

/** What the finished slices say about the settings, as advice; null when these fit or nothing was measured. */
export function calibrate(plan) {
  const { scale, limit } = sizingOf(plan)
  const runs = measuredRuns(plan)
  const set = (name, value, now) => `Set plan.sizing.${name} in research/delivery/delivery.config.json to ${value} (now ${now})`

  const compacted = runs.filter((run) => run.compacted)
  if (compacted.length && compacted.length * 2 >= runs.length) {
    const fits = Math.floor((0.7 * Math.min(...compacted.map((run) => run.predicted))) / 10_000) * 10_000
    if (fits >= limit) return null
    return `Sizes: the limit is too high for the agents' context window (compacted: ${compacted.length} of ${count(runs.length, 'finished slice')}). ${set('limit', fits, limit)}, run context-budget.mjs --write, and split the planned slices it names.`
  }

  const whole = runs.filter((run) => !run.compacted)
  if (!whole.length) return null
  const shares = whole.map((run) => (run.tokens / run.predicted) * scale).sort((a, b) => a - b)
  const middle = (shares[Math.floor((shares.length - 1) / 2)] + shares[Math.ceil((shares.length - 1) / 2)]) / 2
  const seen = `${count(whole.length, 'slice')} ${whole.length > 1 ? 'were' : 'was'} predicted at ${thousands(sum(whole, 'predicted'))} and measured at ${thousands(sum(whole, 'tokens'))}`
  if (middle > 1.25 * scale)
    return `Sizes: too low. ${seen}. ${set('scale', upTo05(middle), scale)}, run context-budget.mjs --write, and split the planned slices it names.`
  // Downwards with a margin, half for one run, a quarter for two and so on: one small slice proves little.
  const careful = upTo05(middle * (1 + 1 / (2 * whole.length)))
  if (careful < 0.8 * scale)
    return `Sizes: too high. ${seen}. ${set('scale', careful, scale)}, run context-budget.mjs --write, and look at the planned slices again: what belongs together may fit into one. The limit is a ceiling, not a target.`
  return null
}

const USAGE = `Usage: node research/plan/context-budget.mjs [--write]

Prints the predicted context of every slice, and which ones are too large for one session. From the first
validated slice on it compares the figures with research/delivery/actuals.csv and names the setting to change.
The figures and limits are "plan.sizing" in research/delivery/delivery.config.json.

  --write        stores it as estimate.contextTokens in slices.json, for the planned slices only
  --root <dir>   another project folder

Exit code: 0 all slices fit, 1 a planned slice is too large, 2 wrong use.`

function main(argv) {
  const { root, write } = readArgs(argv, { options: { write: { type: 'boolean' } } })
  const plan = loadSoundPlan(root)
  const measured = byId(measuredRuns(plan).filter((run) => !run.compacted))
  let tooLarge = 0
  for (const slice of inPlanOrder(plan)) {
    const m = measuresOf(slice, plan)
    const frozen = isFrozen(slice)
    const tokens = frozen ? (slice.estimate?.contextTokens ?? 0) : contextTokens(slice, plan)
    const problems = frozen ? [] : sizeProblems(slice, plan)
    tooLarge += problems.length ? 1 : 0
    const figures = [count(m.features, 'feature'), count(m.criteria, 'criterion', 'criteria'), count(m.lines, 'line')].join(', ')
    const real = measured.get(slice.id)
    const kept = frozen ? `  (${slice.status}: figure kept${real ? `, measured ${thousands(real.tokens)}` : ''})` : ''
    console.log(`${slice.id}  ${thousands(tokens).padStart(5)}  ${figures}${kept}`)
    for (const problem of problems) console.log(`       ${slice.id} ${problem}`)
  }
  const advice = calibrate(plan)
  if (advice) console.log(advice)
  if (write) store(plan)
  return tooLarge ? 1 : 0
}

function store(plan) {
  const path = join(plan.dir, 'slices.json')
  const doc = JSON.parse(readText(path))
  let changed = 0
  for (const slice of doc.slices) {
    const tokens = isFrozen(slice) ? null : contextTokens(slice, plan)
    if (tokens === null || slice.estimate?.contextTokens === tokens) continue
    slice.estimate = { ...slice.estimate, contextTokens: tokens }
    changed++
  }
  if (changed) writeText(path, toJson(doc))
  console.log(`stored ${count(changed, 'changed figure')} in research/plan/slices.json`)
}

if (isMain(import.meta.url)) await run('context-budget', USAGE, main)
