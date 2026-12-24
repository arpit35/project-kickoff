// The coordinator's lists: follow-ups, decisions, owner actions, single ledger rows, and new slices.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { contextTokens } from '../../../../plan/context-budget.mjs'
import { checkPlan } from '../../../../plan/lib/check.mjs'
import { CLOSED_SLICE, loadPlan } from '../../../../plan/lib/plan.mjs'
import { findTables, insertRow, removeRow, setCells, tableRows } from '../../../../plan/lib/table.mjs'
import { UsageError } from '../repo.mjs'
import { REPORTS } from '../slice-reports.mjs'
import { insertValue, setValue } from './json-edit.mjs'
import { MILESTONES, SLICES, addGate, addRow, changeRow, dayOf, findRow, planEntry, setNextStep, stepOf } from './ledger.mjs'

const FOLLOWUPS = 'research/delivery/followups.md'
const LOG = 'research/delivery/decisions-log.md'
const OWNER = 'research/delivery/owner-actions.md'
const DECISIONS = 'research/plan/decisions.json'
const COLUMNS = {
  [FOLLOWUPS]: ['Item', 'Raised by', 'Lands in'],
  [LOG]: ['Decision', 'Date', 'What and why'],
  [OWNER]: ['Action', 'Unblocks', 'Raised', 'Done'],
}

const need = (value, what) => {
  if (!value?.trim()) throw new UsageError(`${what} is missing`)
  return value.trim()
}
const today = (ctx) => dayOf(new Date(ctx.now))

const rowsOf = (ctx, file) => tableRows(ctx.set.read(file), COLUMNS[file], file)

/** Adds a row at the end of the last table, or below the line `after`. */
function append(ctx, file, values, after) {
  const isThere = rowsOf(ctx, file).some((r) => r.cells[0] === values[0].replace(/\s+/g, ' '))
  if (isThere) throw new UsageError(`${file} has this line already`)
  ctx.set.edit(file, (text) => insertRow(text, COLUMNS[file], values, { file, after }))
}

/** The one row that begins with these words. */
function rowThatBegins(ctx, file, words) {
  const start = need(words, 'the first words of the line').toLowerCase()
  const hits = rowsOf(ctx, file).filter((r) => r.cells[0].toLowerCase().startsWith(start))
  if (hits.length === 1) return hits[0]
  if (!hits.length) throw new UsageError(`${file} has no line that begins with "${words}"`)
  throw new UsageError(`${hits.length} lines of ${file} begin with "${words}": give more words`)
}

/** Nothing can land in a slice or a milestone that is finished: the item would be lost there. */
function checkLanding(ctx, lands) {
  for (const id of lands.match(/\bS-\d{3,}\b/g) ?? []) {
    const { status } = planEntry(ctx.set, SLICES, 'slices', id).entry
    if (CLOSED_SLICE.includes(status)) throw new UsageError(`${id} is ${status}, so nothing can land there`)
  }
  for (const id of lands.match(/\bM\d+\b/g) ?? [])
    if (planEntry(ctx.set, MILESTONES, 'milestones', id).entry.status === 'done') throw new UsageError(`${id} is done, so nothing can land there`)
  return lands
}

export function followup(ctx, [item], o) {
  if (o.list !== undefined) {
    const found = rowsOf(ctx, FOLLOWUPS).filter(({ cells }) => new RegExp(`(?<![\\w-])${o.list}(?![\\w-])`).test(cells[2]))
    for (const { cells } of found) ctx.say(`- ${cells[0]} (raised by ${cells[1]}; lands in ${cells[2]})`)
    if (!found.length) ctx.say(`nothing lands in ${o.list}`)
  } else if (o.done !== undefined) {
    const { line } = rowThatBegins(ctx, FOLLOWUPS, o.done)
    ctx.set.edit(FOLLOWUPS, (text) => removeRow(text, line))
  } else if (o.move !== undefined) {
    const { line } = rowThatBegins(ctx, FOLLOWUPS, o.move)
    const lands = checkLanding(ctx, need(o.lands, '--lands'))
    ctx.set.edit(FOLLOWUPS, (text) => setCells(text, line, { 2: lands }))
  } else append(ctx, FOLLOWUPS, [need(item, 'the item'), need(o.by, '--by'), checkLanding(ctx, need(o.lands, '--lands'))])
}

export function decision(ctx, [title], o) {
  const why = need(o.why, '--why')
  const id = /^D\d{2,}\b/.exec(need(title, 'the decision'))?.[0]
  const plan = id && planEntry(ctx.set, DECISIONS, 'decisions', id)
  let said = why
  if (o.status !== undefined) {
    if (!plan) throw new UsageError('--status is for a decision of decisions.json: begin the title with its id')
    if (!['default', 'approved', 'overridden'].includes(o.status)) throw new UsageError('--status takes default, approved or overridden')
    // Only the owner approves or overrides; their words are the proof.
    const answer = o.status === 'default' ? null : need(o.answer, '--answer, the owner’s own words,')
    if (answer) said = `${/[.!?]$/.test(why) ? why : `${why}.`} The owner: “${answer}”`
    const values = { status: o.status, ownerAnswer: answer, date: today(ctx) }
    for (const [key, value] of Object.entries(values))
      ctx.set.edit(DECISIONS, (text) => setValue(text, ['decisions', plan.index, key], value))
  } else if (o.answer !== undefined) throw new UsageError('--answer goes with --status approved or --status overridden')
  const name = title.trim() === id ? `${id}: ${plan.entry.title}` : title.trim()
  ctx.set.edit(LOG, (text) => insertRow(text, COLUMNS[LOG], [name, today(ctx), said], { file: LOG }))
}

/** The lists of the owner's actions: `{ heading, first, last }`, the heading above each and the lines of its table. */
function ownerLists(ctx) {
  const lines = ctx.set.read(OWNER).split('\n')
  return findTables(lines, COLUMNS[OWNER], OWNER).map(({ head, end }) => {
    const heading = lines.slice(0, head).findLast((line) => /^##\s/.test(line)) ?? ''
    return { heading: heading.slice(2).trim(), first: head, last: end - 1 }
  })
}

/** The list under the heading that `--when` names, by its first words. A file with one list needs no `--when`. */
function listFor(ctx, when) {
  const lists = ownerLists(ctx)
  if (lists.length === 1 && when === undefined) return lists[0]
  const headings = lists.map(({ heading }) => heading).filter(Boolean)
  if (!headings.length) throw new UsageError(`${OWNER} has one list and no headings: leave --when out`)
  const words = (when ?? '').trim().toLowerCase()
  const exact = lists.filter(({ heading }) => words && heading.toLowerCase() === words)
  const hits = exact.length ? exact : lists.filter(({ heading }) => words && heading.toLowerCase().startsWith(words))
  if (hits.length !== 1) throw new UsageError(`--when takes one heading of ${OWNER}: ${headings.map((h) => `"${h}"`).join(', ')}`)
  return hits[0]
}

export function ownerAction(ctx, [action], o) {
  const words = o.done ?? o.move
  if (words === undefined) {
    const values = [need(action, 'the action'), need(o.unblocks, '--unblocks'), today(ctx), '']
    return append(ctx, OWNER, values, listFor(ctx, o.when).last)
  }
  if (o.done !== undefined && o.when !== undefined) throw new UsageError('--when goes with a new action or with --move')
  const { line, cells } = rowThatBegins(ctx, OWNER, words)
  if (cells[3]) throw new UsageError(`this was done on ${cells[3]} already`)
  if (o.done !== undefined) return ctx.set.edit(OWNER, (text) => setCells(text, line, { 3: today(ctx) }))
  const { heading, first, last } = listFor(ctx, o.when)
  if (line > first && line <= last) throw new UsageError(`this stands under "${heading}" already`)
  ctx.set.edit(OWNER, (text) => removeRow(text, line))
  append(ctx, OWNER, cells, listFor(ctx, o.when).last)
}

/** Adds a ledger row for a step that is no slice, or changes the words of one. */
export function row(ctx, [id], o) {
  if (id === 'GATE') {
    if (o.output ?? o.status ?? o.role) throw new UsageError('a gate has only --step, --depends and --after: its output is the owner’s answer')
    return addGate(ctx.set, { ...o, step: need(o.step, '--step') })
  }
  const step = stepOf(id, o.role)
  const isThere = findRow(ctx.set, step.row)
  if (o.status !== undefined && !['pending', 'blocked'].includes(o.status))
    throw new UsageError('--status takes pending or blocked here: start, pause, resume and done set the others, with their times')
  if (!isThere && step.kind !== 'step') throw new UsageError(`"${step.row}" gets its row from start`)
  const fields = { step: o.step, status: o.status, depends: o.depends, output: o.output }
  if (!isThere) addRow(ctx.set, { id, ...fields, step: need(o.step, '--step') }, o.after)
  else if (Object.values(fields).every((v) => v === undefined)) throw new UsageError(`${step.row} is there already, and nothing to change was given`)
  else changeRow(ctx.set, step.row, fields)
}

/** The one thing to do next, in the first section of the ledger. */
export const next = (ctx, [words]) => setNextStep(ctx.set, need(words, 'the next step'))

const nextId = (slices) => `S-${String(Math.max(0, ...slices.map((s) => Number(s.id.slice(2)))) + 1).padStart(3, '0')}`

/** What the plan's own check says once `slices` and `milestones` are as given, unfinished parts too. */
function findings(plan, slices, milestones) {
  const { errors, gaps } = checkPlan({ ...plan, slices, milestones })
  return [...errors, ...gaps]
}

/** Adds a slice that a split, a deferred defect or new work asks for, to the plan and to its milestone. */
export function slice(ctx, [file], o) {
  const { set } = ctx
  let given
  try {
    given = JSON.parse(readFileSync(resolve(need(file, 'the file with the new slice')), 'utf8'))
  } catch (e) {
    if (e instanceof UsageError) throw e
    throw new UsageError(`${file} cannot be read as JSON: ${e.message}`)
  }
  const { slices } = set.json(SLICES)
  const id = given.id ?? nextId(slices)
  if (!/^S-\d{3,}$/.test(id)) throw new UsageError(`"${id}" is not a slice id; without one the next free id is taken`)
  if (slices.some((s) => s.id === id)) throw new UsageError(`${id} is taken; the next free id is ${nextId(slices)}`)
  if (!given.milestone) throw new UsageError(`${file} names no milestone`)
  const { index: at, entry: milestone } = planEntry(set, MILESTONES, 'milestones', given.milestone)
  if (milestone.status === 'done') throw new UsageError(`${milestone.id} is done: put the slice in a milestone that is still open`)
  const before = o.after === undefined ? -1 : slices.findIndex((s) => s.id === o.after)
  if (o.after !== undefined && !milestone.sliceIds.includes(o.after)) throw new UsageError(`${o.after} is not a slice of ${milestone.id}`)

  const plan = loadPlan(set.root)
  const known = new Set(findings(plan, slices, set.json(MILESTONES).milestones))
  const { id: _, status: __, ...rest } = given
  const added = { id, ...rest, status: 'planned' }
  added.estimate = { ...given.estimate, contextTokens: contextTokens(added, { ...plan, slices: [...slices, added] }) }
  set.edit(SLICES, (text) => insertValue(text, ['slices'], added, before < 0 ? undefined : before + 1))
  const place = o.after === undefined ? undefined : milestone.sliceIds.indexOf(o.after) + 1
  set.edit(MILESTONES, (text) => insertValue(text, ['milestones', at, 'sliceIds'], id, place))
  // After a no-go the milestone stays in testing while its fix slices are built.
  if (milestone.status === 'testing' && milestone.goNoGo?.verdict !== 'no-go') {
    set.edit(MILESTONES, (text) => setValue(text, ['milestones', at, 'status'], 'in_progress'))
    ctx.note(`${milestone.id} is in progress again until ${id} is validated`)
  }
  if (o.for !== undefined) linkDefect(ctx, o.for, id)

  const found = findings(plan, set.json(SLICES).slices, set.json(MILESTONES).milestones).filter((line) => !known.has(line))
  const isOwn = (line) => new RegExp(`^\\S+ ${id}\\b`).test(line)
  if (found.some(isOwn)) return ctx.refuse(`the new slice is not complete, so nothing was written. In ${file}:`, found.filter(isOwn))
  // Its arrival can ask for a change somewhere else, such as the reason why a feature is now built by two slices.
  for (const line of found) ctx.note(line)
  ctx.say(`${id}: ${given.title}`)
}

/** Writes the new slice into the deferred defect it takes. */
function linkDefect(ctx, defect, sliceId) {
  const [, owner, kind] = /^(S-\d{3,}|M\d+)-(R1-|D)\d+$/.exec(defect) ?? []
  if (!owner) throw new UsageError(`--for takes a defect's id, like S-001-R1-2 or M0-D1, not "${defect}"`)
  const file = kind === 'D' ? `research/delivery/milestones/${owner}/defects.json` : `${REPORTS}/${owner}-validation-r1.json`
  const { index, entry } = planEntry(ctx.set, file, 'defects', defect)
  if (!entry.deferred) throw new UsageError(`${defect} was fixed, not deferred`)
  if (entry.followUp) throw new UsageError(`${defect} has ${entry.followUp} already`)
  if (kind === 'D' && !planEntry(ctx.set, MILESTONES, 'milestones', owner).entry.goNoGo)
    throw new UsageError(`record the verdict first: record.mjs done ${owner}. Otherwise ${owner} goes back to in_progress`)
  if (!('followUp' in entry)) throw new UsageError(`${defect} in ${file} has no "followUp" to fill in: add "followUp": null`)
  ctx.set.edit(file, (text) => setValue(text, ['defects', index, 'followUp'], sliceId))
}
