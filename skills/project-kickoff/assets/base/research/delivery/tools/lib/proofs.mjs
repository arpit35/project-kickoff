// The tests that slices have repaired and that wait for the many runs beside a load, which a checkpoint or a milestone
// gives to all of them together. prove.mjs writes and empties the list; it is committed with the slice.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { writeWhole } from './processes.mjs'

export const PROOFS = 'research/delivery/proofs-waiting.json'

/** The rows `{ test, browsers, slice, cause, at }`, the oldest first. */
export function waitingProofs(root) {
  const file = join(root, PROOFS)
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')).waiting ?? []) : []
}

/** One row on each line, so that two lanes can both add to it. */
export function saveProofs(root, rows) {
  const lines = rows.map((row) => `    ${JSON.stringify(row)}`).join(',\n')
  writeWhole(join(root, PROOFS), `{\n  "waiting": [${lines ? `\n${lines}\n  ` : ''}]\n}\n`)
}

/** Whether two rows are of one test in the same browsers. */
export const isSameProof = (a, b) => a.test === b.test && String(a.browsers ?? '') === String(b.browsers ?? '')
