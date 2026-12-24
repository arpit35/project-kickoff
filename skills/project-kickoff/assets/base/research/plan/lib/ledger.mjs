// The ledger, research/PROGRESS.md: its rows, the gates that only the owner opens, and the edits of a row. The
// functions work on the ledger's text, so that every script that changes it does it in the same way.
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { UsageError, readText } from './cli.mjs'
import { insertRow, plainText, setCells, splitRow } from './table.mjs'

export const LEDGER = 'research/PROGRESS.md'
const FIELDS = ['id', 'step', 'status', 'depends', 'agent', 'output']
const COLUMNS = ['ID', 'Step', 'Status', 'Depends on', 'Agent ID', 'Output']
const HEAD = COLUMNS.join('|').toLowerCase()
/** An empty cell. */
export const NONE = '—'
/** A row with one of these has ended. */
const ENDED = ['done', 'validated', 'dropped']

/**
 * Every row of the ledger's tables: `{ line, id, step, status, depends, agent, output, building }`, with
 * `line` counted from 0. `building` is true from the heading "## Building" on.
 */
export function readLedger(text) {
  const lines = (text ?? '').replaceAll('\r', '').split('\n')
  const start = lines.findIndex((line) => /^#+\s+Building\b/i.test(line))
  const rows = []
  let inTable = false
  lines.forEach((source, line) => {
    const cells = splitRow(source)?.map(plainText)
    if (!cells) inTable = false
    else if (cells.join('|').toLowerCase() === HEAD) inTable = true
    else if (inTable && !cells.every((cell) => /^:?-+:?$/.test(cell))) {
      if (cells.length !== FIELDS.length)
        throw new UsageError(
          `${LEDGER}:${line + 1} has ${cells.length} cells, not ${FIELDS.length}: inside a cell a "|" is written "\\|"`,
        )
      const row = Object.fromEntries(FIELDS.map((name, i) => [name, cells[i]]))
      rows.push({ line, ...row, building: start >= 0 && line > start })
    }
  })
  return rows
}

const isOpenGate = (row) => row.id === 'GATE' && row.status !== 'done'

/** The ids that a cell "Depends on" names. */
const namesIn = (depends) => depends.match(/\bGATE\b|\b[A-Z]-?\d+[a-z]?\b(?:\s+(?:implement|validate|e2e)\b)?/g) ?? []

/** The rows a row depends on. Every gate is called GATE, so that name means the nearest one above. */
function needs(row, rows) {
  return namesIn(row.depends).map((name) =>
    name === 'GATE' ? rows.findLast((r) => r.id === 'GATE' && r.line < row.line) : rows.find((r) => r.id === name),
  )
}

/**
 * The gates that are still shut, as rows. Without an id: the ones of the kickoff, which hold back all
 * building. With the id of a row: the ones it waits for, directly or through other rows, and for a row of
 * the building part the ones of the kickoff too. `earlier` names the milestones before a slice's own: the
 * gate after one of them is the end of an earlier release, and the slice waits for it too.
 */
export function openGates(text, id, earlier = []) {
  const rows = readLedger(text)
  const row = id === undefined ? null : rows.find((r) => r.id === id)
  const endsEarlier = (gate) => earlier.some((name) => new RegExp(`\\b${name}\\b`).test(gate.depends))
  const isBuilding = !row || row.building
  const found = new Set(rows.filter((r) => isOpenGate(r) && ((isBuilding && !r.building) || endsEarlier(r))))
  const seen = new Set()
  const visit = (from) => {
    if (!from || seen.has(from) || from.status === 'done') return
    seen.add(from)
    if (isOpenGate(from)) found.add(from)
    needs(from, rows).forEach(visit)
  }
  if (row) visit(row)
  return [...found].sort((a, b) => a.line - b.line)
}

/** One sentence that names the gates and says how one is opened. */
export const gateText = (gates) =>
  `${gates.map((g) => `GATE "${g.step}"`).join(' and ')} in ${LEDGER} ${gates.length > 1 ? 'are' : 'is'} not open: ` +
  'only the owner opens a gate, in the conversation; then: done GATE --output "<date, their words>"'

/** The ids of the milestones that come before this one. */
export const milestonesBefore = (milestones, id) =>
  milestones.slice(0, Math.max(0, milestones.findIndex((m) => m.id === id))).map((m) => m.id)

/** The gates that hold back building, or one slice of it; none when the project has no ledger. */
export const buildingGates = ({ root, milestones }, slice) =>
  openGates(
    readText(join(root, ...LEDGER.split('/'))) ?? '',
    slice && `${slice.id} implement`,
    slice && milestonesBefore(milestones, slice.milestone),
  )

// ---------------------------------------------------------------------------- one row

export const isEmpty = (cell) => ['', '-', '–', NONE].includes((cell ?? '').trim())

/** The id of an agent as a row names it: null for an empty cell and for the main session or the owner. */
export const agentOf = (row) => (/^[A-Za-z0-9_-]{6,}$/.test(row?.agent ?? '') ? row.agent : null)

export function findRow(text, id) {
  const rows = readLedger(text).filter((r) => r.id === id)
  if (rows.length > 1) throw new UsageError(`${LEDGER} has ${rows.length} rows called "${id}": change the right one by hand`)
  return rows[0] ?? null
}

/** The ledger with the named fields of a row set; the others stay. */
export function changeRow(text, id, fields) {
  const given = Object.entries(fields).filter(([, value]) => value !== undefined)
  return setCells(text, findRow(text, id).line, Object.fromEntries(given.map(([name, value]) => [FIELDS.indexOf(name), value])))
}

/** Kickoff steps lie below their phase, everything else at the end of the last table. */
const PHASE = { R: 'K2', G: 'K3', P: 'K5', F: 'K6', A: 'K7' }
function placeOf(rows, id) {
  const letter = /^([RGPFA])\d+[a-z]?$/.exec(id)?.[1]
  if (!letter) return undefined
  const isSame = new RegExp(`^${letter}\\d+[a-z]?$`)
  return (rows.findLast((r) => isSame.test(r.id)) ?? rows.find((r) => r.id === PHASE[letter]))?.line
}

/** The ledger with one more row, in its place or below the row `after`. */
export function addRow(text, { id, step, status = 'pending', depends, agent, output }, after) {
  const rows = readLedger(text)
  const line = after === undefined ? placeOf(rows, id) : rows.find((r) => r.id === after)?.line
  if (after !== undefined && line === undefined) throw new UsageError(`${LEDGER} has no row "${after}"`)
  const values = [id, step, status, depends || NONE, agent || NONE, output || NONE]
  return insertRow(text, COLUMNS, values, { after: line, file: LEDGER })
}

/** The ledger with these words as the whole section "Next step". */
export function setNextStep(text, words) {
  const lines = text.split('\n')
  const head = lines.findIndex((line) => /^#+\s+Next step\b/i.test(line))
  if (head < 0) throw new UsageError(`${LEDGER} has no heading "## Next step"`)
  const next = lines.findIndex((line, i) => i > head && /^#+\s/.test(line))
  const end = lines[head].endsWith('\r') ? '\r' : ''
  const section = ['', words.replace(/\s+/g, ' ').trim(), ''].map((line) => line + end)
  return [...lines.slice(0, head + 1), ...section, ...(next < 0 ? [] : lines.slice(next))].join('\n')
}

// ---------------------------------------------------------------------------- a gate

/** What stands in a row that nobody does any more, because the owner ended the project at a gate above it. */
const NOT_NEEDED = 'not needed, ended at the gate'

/** What a project that ended still owes its owner: until it is written, the answer stands only in a conversation. */
export const AT_THE_END =
  'Still to write, unless it is there: what was decided and why, as the section "## Decided" at the top of ' +
  'research/reports/gaps-and-recommendations.md; what the owner does next, ready to use, in ' +
  'research/reports/first-steps.html, or .md for an owner who works with such files; and, in the README.md that came ' +
  'with the kickoff, the result in one sentence with links to both. Then commit it: that is all'

/** Whether a gate is the one of a release: its row names the milestone it comes after. */
const isOfRelease = (gate) => gate.building || /\bM\d+\b/.test(gate.depends)

/** What has to end before this gate can open: all above it in the kickoff, and for a release what its row names. */
function openBefore(gate, rows) {
  const before = isOfRelease(gate) ? needs(gate, rows) : rows.filter((r) => r.line < gate.line)
  return before.filter((r) => r && !ENDED.includes(r.status))
}

/**
 * Writes the owner's answer into the first gate that is still shut: `{ text, gate }`. All gates are called GATE, so no
 * id finds the right one. `ended`: they end the project there, and every row that is left is closed with that reason.
 * A missing date is the one of `today`.
 */
export function closeGate(text, { output, ended = false, today = '' }) {
  const rows = readLedger(text)
  const gate = rows.find(isOpenGate)
  if (!gate) throw new UsageError(`no gate is waiting in ${LEDGER}`)
  const name = `the GATE "${gate.step}"`
  if (ended && isOfRelease(gate)) throw new UsageError(`${name} is one of a release: only the kickoff can end at its gate`)
  const above = openBefore(gate, rows)
  const saidOf = (some) => some.map((r) => `${r.id} is ${r.status}`).join(', ')
  if (above.length) throw new UsageError(`${saidOf(above)}: what stands above ${name} ends first`)
  const words = (output ?? '').trim().replace(/^Ended:\s*/i, '')
  if (!words) throw new UsageError("--output, the owner's answer in their own words, is missing")
  const dated = /\d{4}-\d\d-\d\d/.test(words) || !today ? words : `${today}: ${words}`
  const set = (from, row, status, cell) =>
    setCells(from, row.line, { [FIELDS.indexOf('status')]: status, [FIELDS.indexOf('output')]: cell })
  const closed = set(text, gate, 'done', ended ? `Ended: ${dated}` : dated)
  if (!ended) return { text: closed, gate }
  const left = rows.filter((r) => r !== gate && !ENDED.includes(r.status))
  const running = left.filter((r) => ['in_progress', 'paused'].includes(r.status))
  if (running.length) throw new UsageError(`${saidOf(running)}: end it first, then the project`)
  const all = left.reduce((from, row) => set(from, row, 'done', NOT_NEEDED), closed)
  return { text: setNextStep(all, `The owner ended the project at its gate. ${AT_THE_END}.`), gate }
}

/** The ledger with one more gate: below the row `after`, or as the last step of the kickoff. */
export function addGate(text, { step, depends, after }) {
  const rows = readLedger(text)
  const place = rows.findLast((r) => (after === undefined ? !r.building : r.id === after))
  if (after !== undefined && !place) throw new UsageError(`${LEDGER} has no row "${after}"`)
  return insertRow(text, COLUMNS, ['GATE', step, 'GATE', depends || NONE, 'owner', NONE], { after: place?.line, file: LEDGER })
}

/** Whether a step may end from this state. One that nobody will do ends too, when its output says why. */
export const canEnd = ({ id, status }, output) =>
  ['in_progress', 'paused', ...(id.startsWith('K') ? ['pending'] : [])].includes(status) ||
  (['pending', 'blocked'].includes(status) && /^not needed\b.*\w/i.test(output ?? ''))
export const HOW_TO_END = 'only a step that is in_progress or paused can end, or one with --output "not needed: <why>"'

/** The local date as YYYY-MM-DD: the owner's calendar day, not the one in Greenwich. */
export function dayOf(when = new Date()) {
  const two = (n) => String(n).padStart(2, '0')
  return `${when.getFullYear()}-${two(when.getMonth() + 1)}-${two(when.getDate())}`
}

// ---------------------------------------------------------------------------- how a step ended

/** The first line of a report, "Status: complete, …": `{ word, rest }`, or null when it has no such line. */
export function firstLine(text, label) {
  const m = new RegExp(`^${label}: ([A-Za-z-]+)(.*)`).exec(text ?? '')
  return m && { word: m[1], rest: m[2].replace(/^[\s:,—–-]+/, '').trim() }
}

/** The file that an output cell names, when it names one Markdown file that is there. */
export function namedFile(root, output) {
  const names = [...(output ?? '').matchAll(/[\w./-]+\.md\b/g)].map((m) => m[0])
  if (names.length !== 1) return null
  return [names[0], `research/${names[0]}`].find((path) => existsSync(join(root, path))) ?? null
}

/**
 * Why a step has not ended although its agent may think so, or null; `said` is the first line of its file. What the line
 * calls pending, as in "complete, critic pending", has to be the work of another row, one that is open and waits for this one.
 */
export function unfinished(text, id, { word, rest }) {
  if (!['done', 'complete'].includes(word)) return 'the agent has not finished. Continue it, or start another one with --replace'
  if (!/\bpending\b/i.test(rest)) return null
  const isAnothers = readLedger(text).some((r) => r.id !== id && !ENDED.includes(r.status) && namesIn(r.depends).includes(id))
  if (isAnothers) return null
  return `something is pending there. Continue the agent; or, when it is the work of another step, add that row first, with --depends ${id}`
}
