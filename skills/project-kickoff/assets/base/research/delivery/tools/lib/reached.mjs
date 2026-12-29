// What a test file that opens the whole app is told of a change, so that it takes its own part: which files the change
// concerns. A step asks for it with `{reached}` in its "env".
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

import { matcher } from './globs.mjs'
import { writeJson } from './processes.mjs'

/** The changes that reach what runs: one of a comment or a type alone needs no test. */
export const moving = ({ selector }, changed) => (selector?.isStill ? changed.filter((c) => !selector.isStill(c)) : changed)

/**
 * `{ reached: { whole, changes } }`: what each changed file reaches, with its text before the change where a test reads that
 * file, and the test files of which all counts, which are `whole`. Nothing for a step that does not ask.
 */
export function reachedBy(step, ctx, changed, whole) {
  if (!Object.values(step.env).some((value) => String(value).includes('{reached}'))) return {}
  const { selector } = ctx
  const [isTest, isStored, isRead] = [step.tests, step.golden, step.inputs ?? ['**']].map((globs) => matcher(globs))
  const changes = moving(ctx, changed)
    .filter((c) => isRead(c.path) && !selector.isAnyTest(c.path) && !isStored(c.path))
    .map((c) => {
      const reaches = selector.reaches(c)
      return { path: c.path, ...(reaches?.some(isTest) ? { was: selector.textBefore?.(c) ?? null } : {}), reaches }
    })
  return { reached: { whole: [...whole].sort(), changes } }
}

export const reachedFile = (folder, id) => join(folder, `${id}-reached.json`)

/** Writes it for the steps of a run. It is long, so the record keeps only that there is one. */
export function keepReached({ plans }, folder) {
  for (const p of plans.filter((plan) => plan.run && typeof plan.reached === 'object')) {
    mkdirSync(folder, { recursive: true })
    writeJson(reachedFile(folder, p.id), p.reached)
    p.reached = true
  }
}
