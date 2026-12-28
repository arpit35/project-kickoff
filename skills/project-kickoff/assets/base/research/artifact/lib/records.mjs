// Reads the records that change while the project is built: the ledger, the owner's to-do, the
// decisions log, the follow-ups, what is new, the validators' defects and the measured time.
// A missing file is an empty record; a row that cannot be read is a problem with its file and line.
import { readdirSync } from 'node:fs'
import { join } from 'node:path'

import { readText } from '../../plan/lib/cli.mjs'

// The words the ledger's rules give. A project may add one: it is shown as written.
const LEDGER_STATUS = ['pending', 'in_progress', 'blocked', 'paused', 'implemented', 'validated', 'done', 'gate']
const SLICE_ORDER = ['planned', 'in_progress', 'implemented', 'validated']
const MILESTONE_ORDER = ['planned', 'in_progress', 'testing', 'done']
const further = (order, a, b) => (order.indexOf(b) > order.indexOf(a) ? b : a)

/** The cells of a table row. A pipe inside a cell is written `\|`. */
export const cellsOf = (line) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replaceAll('\\|', '|'))
/** A dash or an empty cell says "nothing". */
const words = (cell) => (/^[—–-]?$/.test(cell) ? '' : cell)
/** A link to a file of the repository leads nowhere from the page: keep its words. */
export const unlink = (text) => text.replace(/\[([^\]]+)\]\((?!https:\/\/)[^)]*\)/g, '$1')

/** Every row of every table with exactly these columns, with its line number and its section. */
export function tableRows(markdown, file, columns, problems) {
  if (markdown === null) return []
  const lines = markdown.split('\n')
  const same = (cells) =>
    cells.length === columns.length && cells.every((c, i) => c.toLowerCase() === columns[i].toLowerCase())
  const rows = []
  let section = ''
  let tables = 0
  for (let i = 0; i < lines.length; i++) {
    const heading = /^##\s+(.+)$/.exec(lines[i])
    if (heading) section = heading[1].trim()
    if (!lines[i].trim().startsWith('|') || !same(cellsOf(lines[i]))) continue
    tables++
    for (i += 2; lines[i]?.trim().startsWith('|'); i++) {
      const cells = cellsOf(lines[i])
      if (cells.length === columns.length) rows.push({ line: i + 1, section, cells: cells.map((c) => unlink(words(c))) })
      else problems.push(`${file}:${i + 1}: ${cells.length} cells where the table has ${columns.length}; a "|" inside a cell is written "\\|"`)
    }
    i--
  }
  if (!tables) problems.push(`${file}: no table with the columns ${columns.join(' | ')}`)
  return rows
}

function checkDay(value, file, line, problems) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) problems.push(`${file}:${line}: "${value}" is not a date like 2030-01-31`)
  return value
}

// ---------------------------------------------------------------------------- the ledger
/** The kickoff's and the project's steps, and what the slice and milestone rows say of their status. */
export function readLedger(root, problems, notes = []) {
  const file = 'research/PROGRESS.md'
  const columns = ['ID', 'Step', 'Status', 'Depends on', 'Agent ID', 'Output']
  const rows = []
  const slices = {}
  const milestones = {}
  for (const { line, section, cells } of tableRows(readText(join(root, file)), file, columns, problems)) {
    const [id, step, raw, dependsOn, , output] = cells
    const status = raw.replace(/[`*]/g, '').toLowerCase().split(/[\s(,;:]/)[0]
    if (!status) {
      problems.push(`${file}:${line}: ${id || 'a row'} has no status`)
      continue
    }
    const known = LEDGER_STATUS.includes(status)
    if (!known) notes.push(`${file}:${line}: ${id || 'a row'} has the status "${raw}", which is none of ${LEDGER_STATUS.join(', ')}: shown as written`)
    rows.push({ id, step, status, dependsOn, output, section })
    const slice = /^(S-\d{3,})\s*(\w*)/.exec(id)
    const milestone = /^(M\d+)\b/.exec(id)
    if (slice && known) {
      const validating = /^valid/i.test(slice[2] || step)
      const state = ['blocked', 'pending', 'paused', 'gate'].includes(status)
        ? status
        : validating
          ? status === 'in_progress' ? 'implemented' : 'validated'
          : status === 'in_progress' ? 'in_progress' : 'implemented'
      if (state === 'blocked') slices[slice[1]] = 'blocked'
      else if (SLICE_ORDER.includes(state) && slices[slice[1]] !== 'blocked')
        slices[slice[1]] = further(SLICE_ORDER, slices[slice[1]] ?? 'planned', state)
    } else if (milestone && ['in_progress', 'done', 'validated'].includes(status))
      milestones[milestone[1]] = status === 'in_progress' ? 'testing' : 'done'
  }
  // The ledger names its gates from the first day; one waits for the owner only when it is reached.
  const finished = (r) => ['done', 'validated'].includes(r.status)
  const reached = (gate) =>
    gate.dependsOn
      .split(/,|;|\band\b/)
      .map((d) => d.replace(/[`*]/g, '').trim())
      .every((d) => !d || rows.filter((r) => r.id === d || r.id.startsWith(`${d} `)).every(finished))
  const early = rows.filter((r) => r.status === 'gate' && !reached(r))
  for (const r of early) r.status = 'pending'
  return { rows, slices, milestones }
}

/** The plan file's status and the ledger's: the one further on wins, and a stop always shows. */
export function mergeStatus(slices, milestones, ledger, goNoGo = {}) {
  const status = { slices: {}, milestones: {}, goNoGo: { ...goNoGo } }
  for (const s of slices) {
    const planned = s.status ?? 'planned'
    const seen = ledger.slices[s.id]
    status.slices[s.id] =
      !seen || !SLICE_ORDER.includes(planned) || planned === 'validated' ? planned : seen === 'blocked' ? seen : further(SLICE_ORDER, planned, seen)
  }
  for (const m of milestones) {
    const own = slices.filter((s) => s.milestone === m.id)
    const started = own.some((s) => !['planned', 'dropped'].includes(status.slices[s.id]))
    let now = further(MILESTONE_ORDER, m.status ?? 'planned', ledger.milestones[m.id] ?? 'planned')
    if (now === 'planned' && started) now = 'in_progress'
    status.milestones[m.id] = now
    if (m.goNoGo) status.goNoGo[m.id] ??= m.goNoGo
  }
  return status
}

// ---------------------------------------------------------------------------- the owner's records
/** Each action with the heading it stands under. What stands under the first one is needed now. */
export function readOwnerActions(root, problems) {
  const file = 'research/delivery/owner-actions.md'
  const text = readText(join(root, file))
  const first = /^##\s+(.+)$/m.exec(text ?? '')?.[1].trim() ?? ''
  return tableRows(text, file, ['Action', 'Unblocks', 'Raised', 'Done'], problems).map(
    ({ line, section, cells: [action, unblocks, raised, done] }) => ({
      action,
      unblocks,
      raised: raised && checkDay(raised, file, line, problems),
      done,
      when: section,
      now: section === '' || section === first,
    }),
  )
}
/** Newest first, as the reader wants it; the file is written newest last. */
export function readDecisionsLog(root, problems) {
  const file = 'research/delivery/decisions-log.md'
  return tableRows(readText(join(root, file)), file, ['Decision', 'Date', 'What and why'], problems)
    .map(({ line, cells: [decision, date, text] }) => ({ decision, date: checkDay(date, file, line, problems), text }))
    .reverse()
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
}
export function readFollowups(root, problems) {
  const file = 'research/delivery/followups.md'
  return tableRows(readText(join(root, file)), file, ['Item', 'Raised by', 'Lands in'], problems).map(
    ({ cells: [item, raisedBy, landsIn] }) => ({
      item,
      raisedBy,
      landsIn,
      target: { id: /\b(S-\d{3,}|M\d+)\b/.exec(landsIn)?.[1] ?? null },
    }),
  )
}
/** docs/whats-new.md: the bullets under each `##` heading, in the file's order. */
export function readWhatsNew(root) {
  const groups = []
  let open = false
  for (const line of (readText(join(root, 'docs', 'whats-new.md')) ?? '').split('\n')) {
    const heading = /^##\s+(.+)$/.exec(line)
    const bullet = /^[-*]\s+(.+)$/.exec(line)
    if (heading) groups.push({ title: heading[1].trim(), items: [] })
    else if (bullet && groups.length) groups.at(-1).items.push(unlink(bullet[1].trim()))
    else if (open && /^\s+\S/.test(line)) {
      const items = groups.at(-1).items
      items.push(`${items.pop()} ${unlink(line.trim())}`)
    }
    open = groups.length > 0 && (Boolean(bullet) || (open && /^\s+\S/.test(line)))
  }
  return groups.filter((g) => g.items.length)
}

// ---------------------------------------------------------------------------- defects
/** The names in a folder, or only its folders; none when it is not there. */
const names = (dir, foldersOnly = false) => {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => !foldersOnly || entry.isDirectory())
      .map((entry) => entry.name)
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
}
/** Counts of what the validators and the milestone testers found, fixed and moved to a later slice. */
export function readQuality(root, problems) {
  const quality = { overall: { found: 0, fixed: 0, deferred: 0 }, bySlice: {}, byMilestone: {} }
  const add = (file, into, idOf) => {
    let record
    try {
      record = JSON.parse(readText(join(root, file)))
    } catch (error) {
      problems.push(`${file}: is not valid JSON (${error.message})`)
      return
    }
    if (!Array.isArray(record.defects)) return void problems.push(`${file}: has no "defects" list`)
    const deferred = record.defects.filter((d) => d.deferred === true).length
    const fixed = record.defects.filter((d) => d.fixedBy).length
    const count = { found: record.defects.length, fixed, deferred }
    into[idOf(record)] = { ...count, verdict: record.verdict ?? null }
    for (const k of Object.keys(count)) quality.overall[k] += count[k]
  }
  // The last record of a slice counts: normally there is only one.
  const last = new Map()
  for (const name of names(join(root, 'research/delivery/reports')).sort()) {
    const id = /^(S-\d{3,})-validation-r\d+\.json$/.exec(name)?.[1]
    if (id) last.set(id, name)
  }
  for (const [id, name] of last) add(`research/delivery/reports/${name}`, quality.bySlice, () => id)
  for (const id of names(join(root, 'research/delivery/milestones'), true))
    if (names(join(root, 'research/delivery/milestones', id)).includes('defects.json'))
      add(`research/delivery/milestones/${id}/defects.json`, quality.byMilestone, () => id)
  return quality
}

/** Each milestone's go or no-go from its gonogo.json: the verdict, the gate items, the signature. */
export function readGoNoGo(root, problems) {
  const all = {}
  for (const id of names(join(root, 'research/delivery/milestones'), true)) {
    const file = `research/delivery/milestones/${id}/gonogo.json`
    const text = readText(join(root, file))
    if (text === null) continue
    try {
      const { verdict, items = [], ownerSignOff } = JSON.parse(text)
      if (String(verdict ?? '[[').startsWith('[[')) continue // the tester has not decided yet
      all[id] = {
        verdict,
        record: file,
        passed: items.filter((x) => x.result === 'pass').length,
        failed: items.filter((x) => x.result === 'fail').map((x) => x.item),
        signature: ownerSignOff?.required ? { signedAt: ownerSignOff.signedAt ?? null } : null,
      }
    } catch (error) {
      problems.push(`${file}: cannot be read (${error.message})`)
    }
  }
  return all
}

// ---------------------------------------------------------------------------- measured time
const CSV_HEAD = 'slice,role,agentId,startedAt,finishedAt,durationMin,totalTokens,toolUses,verdict,compactions'
/** One line of a CSV file; a cell with a comma or a quote is quoted. */
const csvCells = (line) =>
  [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map((m) => (m[1]?.replaceAll('""', '"') ?? m[2] ?? '').trim())
/** Minutes by role, per slice, per milestone and overall. The kickoff's steps count only in the total. */
export function readActuals(root, slices, problems) {
  const file = 'research/delivery/actuals.csv'
  const actuals = { overall: null, bySlice: {}, byMilestone: {} }
  const lines = (readText(join(root, file)) ?? '').split('\n')
  if (lines[0].trim() && lines[0].trim() !== CSV_HEAD) {
    problems.push(`${file}:1: the header is not ${CSV_HEAD}`)
    return actuals
  }
  const milestoneOf = new Map(slices.map((s) => [s.id, s.milestone]))
  const blank = () => ({ roles: {}, totalMin: 0, runs: 0 })
  lines.slice(1).forEach((line, i) => {
    if (!line.trim()) return
    const cells = csvCells(line)
    if (cells.length !== CSV_HEAD.split(',').length)
      return void problems.push(`${file}:${i + 2}: ${cells.length} cells where the header has ${CSV_HEAD.split(',').length}`)
    const [id, role, , started, finished, minutes] = cells
    const min = minutes === '' ? (Date.parse(finished) - Date.parse(started)) / 60000 : Number(minutes)
    if (!Number.isFinite(min) || min < 0)
      return void problems.push(`${file}:${i + 2}: ${id}: no readable time in durationMin, startedAt and finishedAt`)
    const key = role.toLowerCase() || 'other'
    const slice = /^S-\d{3,}/.exec(id)?.[0]
    const milestone = /^M\d+/.exec(id)?.[0] ?? milestoneOf.get(slice)
    actuals.overall ??= blank()
    const into = [actuals.overall]
    if (slice) into.push((actuals.bySlice[slice] ??= blank()))
    if (milestone) into.push((actuals.byMilestone[milestone] ??= blank()))
    for (const sum of into) {
      sum.roles[key] = (sum.roles[key] ?? 0) + min
      sum.totalMin += min
      sum.runs++
    }
  })
  return actuals
}
