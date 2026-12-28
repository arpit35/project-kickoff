// The runs of everything, --full and --checkpoint, go over every test once. Their one record takes what several commands
// have shown; a second whole run, or a suite that ran whole already, needs a reason, which stays in the record.
import { join } from 'node:path'

import { isWhole } from './config.mjs'
import { settingsId } from './plan.mjs'
import { readJson } from './processes.mjs'
import { ROOT, UsageError } from './repo.mjs'
import { statusOf } from './state.mjs'

/** Whether a milestone is the last one of its release, which only the owner can close. */
export const endsRelease = (milestones, milestone) =>
  milestones.findLast((m) => m.release === milestone.release)?.id === milestone.id && (milestone.releaseGate ?? []).length > 0

const isSuite = (step) => Boolean(step.tests) || step.kind === 'unit'
const hasRun = (state, step) => state.steps[step.id]?.ok !== undefined
/** Steps of this mode that have no result yet and do not say why. */
const openSteps = (state, steps) => steps.filter((s) => s.modes.includes(state.mode) && !s.off && !state.steps[s.id])

/** Whether a whole run is due although the last one is over: the complete one before a release, or the next checkpoint. */
function isDue(last, treeId) {
  if (last.mode === 'checkpoint') return last.final && last.run.treeId !== treeId
  const { milestones = [] } = readJson(join(ROOT, 'research/plan/milestones.json')) ?? {}
  const milestone = milestones.find((m) => m.id === last.slice)
  if (!milestone || !endsRelease(milestones, milestone)) return false
  return (last.final && !last.complete) || milestone.goNoGo?.verdict === 'no-go'
}

/**
 * What a whole run does with the last one: goes on with it where some of its steps have not run yet (the state is given
 * back), begins anew (null), or is refused. Without a suite in it the last run has cost nothing.
 */
export function wholeRun(last, { steps, treeId, again, ways }) {
  if (!last || again || !steps.some((s) => isSuite(s) && hasRun(last, s))) return null
  const status = statusOf(last)
  if (status !== 'ended') throw new UsageError(`the run of ${last.slice} --${last.mode} is not finished: ${ways.resume}`)
  if (last.run.treeId === treeId && openSteps(last, steps).length) return last
  if (isDue(last, treeId)) return null
  const what = last.run.treeId === treeId ? 'nothing has changed since' : `after a repair: ${ways.afterFix}`
  throw new UsageError(`${last.slice} has had its whole run (${last.final ? 'final' : 'not final'}); ${what}. For a second one say why: ${ways.anew} --again "<why>"`)
}

/** The plan of a step in a whole run that goes on with an earlier part: what that has shown on these files stays. */
export const carried = (step, before, plan) =>
  before?.ok !== undefined && before.settings === settingsId(step) ? { id: step.id, run: false, kept: true, why: 'it has run in this pass already' } : plan

/** Refuses --steps for a suite that ran whole in this pass, on these files or before a repair. */
export function wideSteps(last, { ids, steps, treeId, again, ways }) {
  if (!last || again || !isWhole(last.mode)) return
  const isOwed = (record) => ['missing', 'part'].includes(record.gate) // its coverage, which only all of its tests show
  for (const step of steps.filter((s) => ids.includes(s.id) && isSuite(s) && hasRun(last, s))) {
    const record = last.steps[step.id]
    const reason = `or say why it has to run whole once more: --again "<why>"`
    if (last.run.treeId !== treeId) throw new UsageError(`${step.id} ran in ${last.slice} --${last.mode} already; after a repair: ${ways.afterFix}, ${reason}`)
    if (record.ok && !isOwed(record) && record.settings === settingsId(step)) throw new UsageError(`${step.id} is green on these files already: there is nothing to run, ${reason}`)
  }
}
