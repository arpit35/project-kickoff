// What the tests of a step have covered, kept beside its log: a run after a repair then adds to it what the few tests
// have shown that ran again, and the limit is judged for all that the slice wrote. verify.mjs names the file and says
// whether the run goes on with it; changed-coverage.mjs fills it. What was measured holds for a text only: once a file
// has changed, its tests have to run again. A test that a repair made smaller keeps what it had shown until the next
// whole run.
import { rmSync } from 'node:fs'
import { join } from 'node:path'

import { readJson, writeJson } from './processes.mjs'

const FILE = 'DELIVERY_MEASURED'
const JOINS = 'DELIVERY_MEASURED_JOINS'
const GOES_ON = 'DELIVERY_MEASURED_GOES_ON'

export const measuredFile = (folder, step) => join(folder, `${step}.measured.json`)

/**
 * What a step's command gets in its environment, so that it knows where to keep this. A list of tests that is too long
 * for one command goes in parts (`inParts`): each adds to those before it, and the limit is judged with the last one.
 */
export const measuredEnv = (folder, plan, part = 0) => ({
  [FILE]: measuredFile(folder, plan.id),
  [JOINS]: plan.joins || (plan.inParts && part > 0) ? '1' : '',
  [GOES_ON]: plan.inParts && part < plan.commands.length - 1 ? '1' : '',
})
/** Whether another part of the same tests comes after this one. */
export const goesOn = (env = process.env) => Boolean(env[GOES_ON])

/** The files that were dealt with as they are in the tree `map` (path -> content id). */
export const measuredIn = (file, map) =>
  new Set(Object.entries(readJson(file)?.seen ?? {}).filter(([path, id]) => map[path] === id).map(([path]) => path))

const splitLcov = (text) => text.split(/^end_of_record$/m).map((t) => t.trim()).filter((t) => /^SF:/m.test(t))
const hasHit = (text) => /^DA:\d+,[1-9]/m.test(text)

/**
 * Adds a report to what is kept, and gives the whole of it as one report. `map` is the tree now, `changed` the paths the
 * slice answers for, `pathOf` makes a repository path of a report's own. Without verify.mjs nothing is kept.
 */
export function joinMeasured(text, { map, changed, pathOf }, env = process.env) {
  if (!env[FILE]) return text
  const old = env[JOINS] ? readJson(env[FILE]) : null
  const isSame = (path) => old?.seen[path] !== undefined && old.seen[path] === map[path]
  const files = Object.fromEntries(Object.entries(old?.files ?? {}).filter(([path]) => isSame(path)))
  for (const part of splitLcov(text)) {
    const path = pathOf(/^SF:(.*)$/m.exec(part)[1].trim())
    if (!changed.has(path)) continue
    // A file that no test of this run has loaded is in the report all the same, without a hit.
    if (!files[path] || !hasHit(files[path])) files[path] = part
    else if (hasHit(part)) files[path] += `\n${part}`
  }
  writeJson(env[FILE], { seen: Object.fromEntries([...changed].map((path) => [path, map[path]])), files })
  return Object.values(files).map((part) => `${part}\nend_of_record\n`).join('')
}

/** A run that begins anew forgets what the last one kept, also when its tests then write no report. */
export function forgetMeasured(env = process.env) {
  if (env[FILE] && !env[JOINS]) rmSync(env[FILE], { force: true })
}
