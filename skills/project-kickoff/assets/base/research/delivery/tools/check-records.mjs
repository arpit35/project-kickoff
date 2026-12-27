#!/usr/bin/env node
// Do the plan, the ledger and the reports say the same? They are written by different sessions at different
// times, and everything after a crash is decided from them.
import { join } from 'node:path'

import { UsageError, isMain, readArgs, readText, run, writeText } from '../../plan/lib/cli.mjs'
import { CLOSED_SLICE, loadPlan, pick } from '../../plan/lib/plan.mjs'
import { endsRelease, goProblems, milestoneFile } from './lib/evidence.mjs'
import { DIGEST, digestNotes, renewDigest } from './lib/records/digest.mjs'
import { asOwnError, mustBeWhole, settingsOf } from './lib/records/settings.mjs'
import { LISTS, endOf, landings, waysOut } from './lib/records/small-lists.mjs'
import {
  REPORTS,
  checkImplementation,
  checkMessage,
  checkValidation,
  defectProblems,
  firstLine,
  read,
  readRecord,
  readTables,
  tableWith,
} from './lib/slice-reports.mjs'

const USAGE = `Checks that the plan, the ledger and the reports agree.

  node research/delivery/tools/check-records.mjs                          everything
  node research/delivery/tools/check-records.mjs --implementation S-001   one implementation report is complete
  node research/delivery/tools/check-records.mjs --validation S-001       one validation report and its record are complete
  node research/delivery/tools/check-records.mjs --message <file>         a commit message is ready to use, and the files it names are there
  node research/delivery/tools/check-records.mjs --digest                 somebody has compared the short rules for agents with
                                                                          the process: notes from which text they were made

It only reads, but for the stamp of --digest. With --implementation and --validation the log of the slice's run has to be on this machine too.
Exit code 0 when everything holds, 1 with one line per problem, 2 for wrong use.`

const LEDGER = 'research/PROGRESS.md'
const LEDGER_HEAD = ['ID', 'Step', 'Status', 'Depends on', 'Agent ID', 'Output']
const STATUSES = ['pending', 'in_progress', 'blocked', 'paused', 'implemented', 'validated', 'done', 'GATE']
const ROW_ID = /^(?:K\d+|[RGPFAT]\d+[a-z]?|S-\d{3,} (?:implement|validate)|M\d+ e2e|GATE)$/
const EMPTY = /^[-–—]*$/
const DELIVERY = 'research/delivery'
const ACTUALS = 'slice,role,agentId,startedAt,finishedAt,durationMin,totalTokens,toolUses,verdict,compactions'

/** Slice and milestone ids named in a cell that the plan does not have. */
function unknownIds(cell, plan) {
  const slices = new Set(plan.slices.map((s) => s.id))
  const milestones = new Set(plan.milestones.map((m) => m.id))
  return [
    ...(cell.match(/\bS-\d{3,}\b/g) ?? []).filter((id) => !slices.has(id)),
    ...(cell.match(/\bM\d+\b/g) ?? []).filter((id) => !milestones.has(id)),
  ]
}

/** The ledger's rows by id, its gates, what is wrong with the ledger itself, and in `notes` what is only not known yet. */
export function checkLedger(root, plan) {
  const text = read(root, LEDGER)
  if (text === null) return { rows: new Map(), gates: [], problems: [`${LEDGER}: the ledger is missing`], notes: [] }
  const { tables, problems } = readTables(text, LEDGER)
  const rows = new Map()
  const gates = []
  const notes = []
  const found = tableWith(tables, LEDGER_HEAD).flatMap((table) => table.rows)
  if (!found.length) problems.push(`${LEDGER}: no table has rows under ${LEDGER_HEAD.join(' | ')}`)
  for (const { line, cells } of found) {
    const [id, , status, depends, agent] = cells
    const bad = (what) => problems.push(`${LEDGER}:${line}: ${id || 'a row'} ${what}`)
    if (!ROW_ID.test(id)) bad('is not a known kind of id (see "Rules for the rows")')
    if (!STATUSES.includes(status)) bad(`has the status "${status}", not one of ${STATUSES.join(', ')}`)
    if ((id === 'GATE') !== (status === 'GATE') && !(id === 'GATE' && status === 'done'))
      bad('mixes a gate with a step: a GATE row has the status GATE, or done once the owner has passed it')
    // Some tools tell the id only when the agent has ended, so nobody can always give it at the start.
    if (status === 'in_progress' && !/^K/.test(id) && EMPTY.test(agent))
      notes.push(`${LEDGER}:${line}: ${id} is in progress without an agent id: add it as soon as you know it (record.mjs start … --agent <id>), because without it nobody can resume that agent`)
    if (id !== 'GATE' && rows.has(id)) bad('is there twice')
    rows.set(id, { status, line, agent: EMPTY.test(agent) ? null : agent })
    if (id === 'GATE') gates.push({ status, depends })
  }
  for (const { line, cells } of found) {
    for (const id of unknownIds(`${cells[0]} ${cells[3]}`, plan)) problems.push(`${LEDGER}:${line}: ${id} is not in the plan`)
    for (const id of cells[3].match(/\b[KRGPFAT]\d+[a-z]?\b/g) ?? [])
      if (!rows.has(id)) problems.push(`${LEDGER}:${line}: depends on ${id}, which has no row`)
  }
  return { rows, gates, problems, notes }
}

/** What the two ledger rows of a slice may say while the plan gives it this status; `null` stands for no row. */
const ROWS_FOR = {
  planned: { implement: [null, 'pending'], validate: [null, 'pending'] },
  in_progress: { implement: ['in_progress', 'paused', 'blocked'], validate: [null, 'pending'] },
  implemented: { implement: ['implemented', 'done'], validate: [null, 'pending', 'in_progress', 'paused', 'blocked'] },
  validated: { implement: ['implemented', 'done'], validate: ['validated', 'done'] },
  blocked: { implement: [null, 'blocked', 'implemented', 'done'], validate: [null, 'pending', 'blocked'] },
  rejected: { implement: [null, 'implemented', 'done'], validate: [null, 'blocked', 'done'] },
  dropped: { implement: [null, 'done', 'blocked'], validate: [null, 'done', 'blocked'] },
}

/** One slice: do its status in the plan, its ledger rows and its reports fit together? */
function sliceProblems(root, slice, plan, { rows, folded, notes }) {
  const allowed = ROWS_FOR[slice.status]
  if (!allowed) return [`${slice.id}: slices.json has the unknown status "${slice.status}"`]
  const problems = []
  for (const [step, statuses] of Object.entries(allowed)) {
    const now = rows.get(`${slice.id} ${step}`)?.status ?? null
    if (statuses.includes(now) || (folded && now === null)) continue
    const said = now === null ? `has no row "${slice.id} ${step}"` : `has "${slice.id} ${step}" as ${now}`
    problems.push(`${slice.id}: slices.json says ${slice.status}, but the ledger ${said}`)
  }
  if (slice.status === 'implemented') problems.push(...checkImplementation(root, slice, plan, { notes }))
  const verdict = firstLine(read(root, `${REPORTS}/${slice.id}-validation.md`), 'Verdict')?.word
  if (slice.status === 'validated') {
    problems.push(...checkValidation(root, slice, plan, { notes }))
    if (verdict === 'REJECT') problems.push(`${slice.id}: slices.json says validated, but the validator rejected it`)
  }
  if (slice.status === 'rejected' && verdict !== 'REJECT')
    problems.push(`${slice.id}: slices.json says rejected, but no validation report says "Verdict: REJECT"`)
  return problems
}

/** Nobody checks their own work: the agents that built a slice are not the ones that validated it. */
function ownValidations(root, plan, rows) {
  const runs = (read(root, `${DELIVERY}/actuals.csv`) ?? '').split('\n').map((line) => line.split(','))
  const agents = (id, role) => [
    rows.get(`${id} ${role}`)?.agent,
    ...runs.filter(([slice, how]) => slice === id && how === role).map(([, , agent]) => agent),
  ]
  return plan.slices.flatMap(({ id }) => {
    const builders = new Set(agents(id, 'implement').filter(Boolean))
    const both = agents(id, 'validate').find((agent) => builders.has(agent))
    return both ? [`${id}: agent ${both} built it and validated it too; a validator has not seen the work before`] : []
  })
}

function readJson(root, file, problems) {
  const text = read(root, file)
  if (text === null) {
    problems.push(`${file}: is missing`)
    return null
  }
  try {
    return JSON.parse(text)
  } catch (error) {
    problems.push(`${file}: is not valid JSON (${error.message})`)
    return null
  }
}

/**
 * The go of a milestone, from the moment it is written: the owner signs a release because of it, so what it rests on has
 * to hold before they do. Only a finished one needs the signature itself.
 */
function gateProblems(root, plan, milestone, { gates, notes }) {
  const problems = []
  const file = milestone.goNoGo?.record
  if (!file) return [`${milestone.id}: is ${milestone.status}, but goNoGo in milestones.json names no record`]
  const record = readJson(root, file, problems)
  if (!record) return problems
  const isRelease = endsRelease(plan.milestones, milestone)
  const recorded = { isOpen: milestone.status !== 'done', notes }
  problems.push(...goProblems(root, milestone, { file, record, slices: plan.slices, isRelease, recorded }).problems)
  if (milestone.goNoGo.verdict !== 'go') problems.push(`${milestone.id}: is ${milestone.status}, but goNoGo in milestones.json does not say go`)
  if (milestone.status !== 'done' || !isRelease) return problems
  if (!record.ownerSignOff?.signedAt)
    problems.push(`${file}: a release is done only when the owner has signed it (ownerSignOff.signedAt)`)
  if (!gates.some((gate) => gate.status === 'done' && new RegExp(`\\b${milestone.id}\\b`).test(gate.depends)))
    problems.push(`${milestone.id}: is done, but the ledger has no GATE row after it that the owner has opened`)
  return problems
}

/** Defects somebody deferred: each has to have a slice that takes it before its milestone is done. */
function deferredProblems(root, milestone, slices, plan) {
  const file = milestoneFile(milestone.id, 'defects.json')
  const { defectAreas } = settingsOf(plan.config)
  const problems = []
  const lists = slices.map((s) => readRecord(root, s.id).record?.defects)
  if (read(root, file) !== null) {
    const defects = readJson(root, file, problems)?.defects
    if (Array.isArray(defects))
      problems.push(...defectProblems(defects, `${milestone.id}-D`, 'tester', defectAreas).map((p) => `${file}: ${p}`))
    lists.push(defects)
  }
  if (milestone.status !== 'done') return problems
  for (const defects of lists)
    for (const d of Array.isArray(defects) ? defects : [])
      if (d?.deferred === true && !plan.slices.some((s) => s.id === d.followUp))
        problems.push(`${milestone.id}: is done, but the deferred defect ${d.id} has no follow-up slice`)
  return problems
}

function milestoneProblems(root, plan, { rows, gates, notes }) {
  return plan.milestones.flatMap((m) => {
    const problems = []
    const slices = plan.slices.filter((s) => s.milestone === m.id)
    const open = slices.filter((s) => !CLOSED_SLICE.includes(s.status))
    // After a no-go the milestone stays in testing while its fix slices are built.
    const isFixing = m.status === 'testing' && m.goNoGo?.verdict === 'no-go'
    if (['testing', 'done'].includes(m.status) && open.length && !isFixing)
      problems.push(`${m.id}: is ${m.status}, but ${open.map((s) => s.id).join(', ')} is not validated`)
    const row = rows.get(`${m.id} e2e`)?.status
    if (row === 'done' && !['testing', 'done'].includes(m.status))
      problems.push(`${m.id}: the ledger says its pass is done, milestones.json says ${m.status}`)
    if (m.status === 'done' && row !== 'done')
      problems.push(`${m.id}: milestones.json says done, but the ledger has no "${m.id} e2e" row that is done`)
    if (m.status === 'done' || (m.status === 'testing' && m.goNoGo?.verdict === 'go')) problems.push(...gateProblems(root, plan, m, { gates, notes }))
    return [...problems, ...deferredProblems(root, m, slices, plan)]
  })
}

function actualsProblems(root, plan, rows) {
  const file = `${DELIVERY}/actuals.csv`
  const [head, ...lines] = (read(root, file) ?? '').trimEnd().split('\n')
  if (head !== ACTUALS) return [`${file}: the first line is not "${ACTUALS}"`]
  return lines.flatMap((line, i) => {
    const cells = line.split(',')
    if (cells.length !== ACTUALS.split(',').length) return [`${file}:${i + 2}: has ${cells.length} values, not 10 (no commas inside a value)`]
    const id = cells[0]
    const known = /^[SM]-?\d/.test(id) ? !unknownIds(id, plan).length : rows.has(id)
    const numbers = [cells[5], cells[6], cells[7], cells[9]]
    return [
      ...(known ? [] : [`${file}:${i + 2}: ${id} is neither in the plan nor in the ledger`]),
      ...(numbers.some((n) => n !== '' && !(Number(n) >= 0)) ? [`${file}:${i + 2}: a count or duration is not a number`] : []),
    ]
  })
}

/** What a follow-up lands in, when all of it is finished: nobody opens it again there. */
function overWith(cell, plan, rows) {
  const now = { ...plan, rows: [...rows].map(([id, { status }]) => ({ id, status })) }
  const ends = landings(cell).map((id) => [id, endOf(id, now)])
  return ends.length && ends.every(([, end]) => end) ? ends.map(([id, end]) => `${id}, which is ${end}`).join(' and ') : null
}

/** The small tables: they parse, they have their columns, the ids they name exist, and no follow-up lies where nobody looks. */
function listProblems(root, plan, rows) {
  return Object.entries(LISTS).flatMap(([file, head]) => {
    const text = read(root, file)
    if (text === null) return [`${file}: is missing`]
    const { tables, problems } = readTables(text, file)
    const found = tableWith(tables, head)
    if (!found.length) return [...problems, `${file}: has no table with the columns ${head.join(' | ')}`]
    const decisions = new Set(plan.decisions.map((d) => d.id))
    for (const { line, cells } of found.flatMap((table) => table.rows)) {
      if (file.endsWith('followups.md'))
        for (const id of unknownIds(cells[2], plan)) problems.push(`${file}:${line}: lands in ${id}, which is not in the plan`)
      const over = file.endsWith('followups.md') && overWith(cells[2], plan, rows)
      if (over) problems.push(`${file}:${line}: "${cells[0]}" lands in ${over}: ${waysOut(cells[0])}`)
      const decision = file.endsWith('decisions-log.md') && /^D\d{2,}\b/.exec(cells[0])?.[0]
      if (decision && !decisions.has(decision)) problems.push(`${file}:${line}: ${decision} is not in decisions.json`)
    }
    return problems
  })
}

const WORDS = 'docs/design/site-copy.md'
/** The slices of the public pages use words that the owner has read. Without their yes a slice builds what may all change. */
function wordsNotes(root, plan) {
  const text = read(root, WORDS)
  if (text === null || /\bapproved by the owner\b.*\b\d{4}-\d\d-\d\d\b/i.test(text)) return []
  const isOpen = (id) => !CLOSED_SLICE.includes(plan.slices.find((s) => s.id === id)?.status)
  const next = plan.slices.find(
    (s) => s.uiTooling === 'site' && ['planned', 'in_progress', 'blocked'].includes(s.status) && !(s.dependsOn ?? []).some(isOpen),
  )
  if (!next) return []
  return [`to do: ${WORDS} has no line "Approved by the owner: <date>", and ${next.id} builds with its words: ask the owner before it starts`]
}

/** Every problem in the project's records; `notes` gets what is only worth knowing. A plan that does not exist yet is no problem: the kickoff writes it. */
export function checkAll(root, notes = []) {
  const plan = loadPlan(root)
  const files = ['slices.json', 'milestones.json', 'decisions.json']
  const unread = plan.problems.filter((p) => files.includes(p.where) && p.message !== 'the file is missing')
  if (unread.length) return unread.map((p) => `research/plan/${p.where}: ${p.message}`)
  const ledger = checkLedger(root, plan)
  const { rows, problems } = ledger
  notes.push(...ledger.notes, ...digestNotes(root), ...wordsNotes(root, plan))
  const done = new Set(plan.milestones.filter((m) => m.status === 'done').map((m) => m.id))
  return [
    ...problems,
    ...plan.slices.flatMap((s) => sliceProblems(root, s, plan, { rows, folded: done.has(s.milestone), notes })),
    ...ownValidations(root, plan, rows),
    ...milestoneProblems(root, plan, { ...ledger, notes }),
    ...listProblems(root, plan, rows),
    ...actualsProblems(root, plan, rows),
  ]
}

export function main(argv, say = console.log) {
  const text = { type: 'string' }
  const options = { implementation: text, validation: text, message: text, digest: { type: 'boolean' } }
  const { root, implementation, validation, message, digest } = readArgs(argv, { options })
  if ([implementation, validation, message, digest].filter((v) => v !== undefined).length > 1)
    throw new UsageError('--implementation, --validation, --message and --digest are used one at a time')
  asOwnError(UsageError, () => mustBeWhole(root))
  const slice = (id) => {
    const plan = loadPlan(root)
    return [root, pick(plan.slices, id, 'slice'), plan]
  }
  let problems
  const notes = []
  if (digest) {
    const renewed = renewDigest(root)
    problems = renewed.problems
    if (renewed.text) writeText(join(root, ...DIGEST.split('/')), renewed.text)
  } else if (message !== undefined) {
    const written = readText(message)
    if (written === null) throw new UsageError(`there is no file ${message}`)
    problems = checkMessage(written, settingsOf(loadPlan(root).config).commit, root)
  } else if (implementation !== undefined) problems = checkImplementation(...slice(implementation), { handOver: true })
  else if (validation !== undefined) problems = checkValidation(...slice(validation), { handOver: true })
  else problems = checkAll(root, notes)
  notes.forEach((n) => say(n.startsWith('to do: ') ? n : `note: ${n}`))
  problems.forEach((p) => say(p))
  const what = implementation
    ? `${implementation} implementation`
    : validation
      ? `${validation} validation`
      : message
        ? 'commit message'
        : digest
          ? 'the short rules for agents'
          : 'records'
  say(`check-records: ${what}: ${problems.length ? `${problems.length} problem${problems.length > 1 ? 's' : ''}` : 'good'}`)
  return problems.length ? 1 : 0
}

if (isMain(import.meta.url)) run('check-records', USAGE, (argv) => asOwnError(UsageError, () => main(argv)))
