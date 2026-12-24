// The ledger's rows and the names of steps, for record.mjs: the edits of plan/lib/ledger.mjs, on a set of changes.
import * as ledger from '../../../../plan/lib/ledger.mjs'
import { removeRow } from '../../../../plan/lib/table.mjs'
import { UsageError } from '../repo.mjs'

export { HOW_TO_END, NONE, agentOf, canEnd, dayOf, isEmpty, namedFile } from '../../../../plan/lib/ledger.mjs'
export const { LEDGER } = ledger
export const SLICES = 'research/plan/slices.json'
export const MILESTONES = 'research/plan/milestones.json'

export const ledgerRows = (set) => ledger.readLedger(set.read(LEDGER))
export const findRow = (set, id) => ledger.findRow(set.read(LEDGER), id)
/** Sets the named fields of a row; the others stay. */
export const changeRow = (set, id, fields) => set.edit(LEDGER, (text) => ledger.changeRow(text, id, fields))
export const addRow = (set, row, after) => set.edit(LEDGER, (text) => ledger.addRow(text, row, after))
export const addGate = (set, gate) => set.edit(LEDGER, (text) => ledger.addGate(text, gate))
/** Writes the owner's answer into the first gate that is shut, and returns the gate's row as it was. */
export function closeGate(set, answer) {
  const { text, gate } = ledger.closeGate(set.read(LEDGER), answer)
  set.edit(LEDGER, () => text)
  return gate
}
export const setNextStep = (set, words) => set.edit(LEDGER, (text) => ledger.setNextStep(text, words))

export function dropRows(set, isGone) {
  for (const { line } of ledgerRows(set).filter(isGone).reverse()) set.edit(LEDGER, (text) => removeRow(text, line))
}

/** What a command's `<id>` and `--role` mean: `{ row, id, kind, role }`, `role` as actuals.csv has it. */
export function stepOf(id, role) {
  if (/^S-\d{3,}$/.test(id ?? '')) {
    if (!['implement', 'validate'].includes(role)) throw new UsageError(`${id} needs --role implement or --role validate`)
    return { row: `${id} ${role}`, id, kind: 'slice', role }
  }
  if (/^M\d+$/.test(id ?? '')) {
    if (role && role !== 'e2e') throw new UsageError(`${id} is a milestone, whose only role is e2e`)
    return { row: `${id} e2e`, id, kind: 'milestone', role: 'e2e' }
  }
  if (id === 'GATE') throw new UsageError('a gate is not started: it waits for the owner, and done GATE writes down their answer')
  if (!/^(K\d+|[RGPFAT]\d+[a-z]?)$/.test(id ?? '')) throw new UsageError(`"${id ?? ''}" is not a step: name one like S-001, M0, T1 or R1`)
  if (role) throw new UsageError(`${id} has no roles`)
  return { row: id, id, kind: 'step', role: id.startsWith('T') ? 'tooling' : 'kickoff' }
}

/** An entry of a plan list with its place, or a UsageError. */
export function planEntry(set, file, list, id) {
  const index = set.json(file)[list].findIndex((x) => x.id === id)
  if (index < 0) throw new UsageError(`${file} has no ${id}`)
  return { index, entry: set.json(file)[list][index] }
}
