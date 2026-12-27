// The three small lists of the coordinator, and when an item in one of them has nobody left who would look at it. Apart
// from record.mjs, because check-records.mjs runs in every check and needs nothing else of it.
import { CLOSED_SLICE } from '../../../../plan/lib/plan.mjs'

export const FOLLOWUPS = 'research/delivery/followups.md'
export const LOG = 'research/delivery/decisions-log.md'
export const OWNER = 'research/delivery/owner-actions.md'
/** Their columns. */
export const LISTS = {
  [FOLLOWUPS]: ['Item', 'Raised by', 'Lands in'],
  [LOG]: ['Decision', 'Date', 'What and why'],
  [OWNER]: ['Action', 'Unblocks', 'Raised', 'Done'],
}

const LANDS = /\b(?:S-\d{3,}|M\d+|[KRGPFAT]\d+[a-z]?)\b/g
/** The steps a follow-up lands in, by the ids in its last cell. */
export const landings = (cell) => cell.match(LANDS) ?? []

/** The two ways out for a follow-up whose place is finished. */
export const waysOut = (item) =>
  `settled? record.mjs followup --done "${opening(item)}"; not yet? followup --move "${opening(item)}" --lands <an open slice>`

/** The status of a slice, a milestone or a ledger row that is over, so that nothing can land in it any more; else null. */
export function endOf(step, { slices, milestones, rows }) {
  const status = [...slices, ...milestones].find((x) => x.id === step)?.status ?? rows.find((r) => r.id === step)?.status
  return [...CLOSED_SLICE, 'done'].includes(status) ? status : null
}

/** The beginning of a text, as it can stand between double quotes in every shell. */
export function opening(text) {
  const plain = text.split(/["`$\\!%]/)[0].slice(0, 70).trim()
  if (plain.length < 70 && plain) return plain
  return plain.replace(/\s+\S*$/, '') || '<its first words>'
}
