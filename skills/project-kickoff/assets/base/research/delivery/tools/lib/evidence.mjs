// What a claim of an agent rests on: the summary verify.mjs left behind, a commit, the answers to a gate. A report
// can say "green" by mistake or because a template said so; these files cannot.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'

import { readText } from '../../../plan/lib/cli.mjs'
import { matcher } from './globs.mjs'
import { writeWhole } from './processes.mjs'
import { waitingProofs } from './proofs.mjs'
import { commitOf, fingerprint, git, mapChanges, treeMap } from './repo.mjs'
import { LOGS, statusOf } from './state.mjs'

const FILL = '[[FILL:'
/** Beside the runs of a slice or milestone: what its verdict rests on. No run writes there. */
const KEPT = 'verdict'
export const milestoneFile = (id, name) => `research/delivery/milestones/${id}/${name}`

export const parse = (text) => {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
const readJson = (root, path) => parse(readText(join(root, ...path.split('/'))) ?? '')

/** The places in a JSON value where a marker of the template is left, such as `runOfRecord.ok`. */
export function fillPlaces(value, place = '') {
  if (typeof value === 'string') return value.includes(FILL) ? [place] : []
  if (value === null || typeof value !== 'object') return []
  return Object.entries(value).flatMap(([key, inner]) => fillPlaces(inner, place ? `${place}.${key}` : key))
}

/** The coordinator's own files. They change between a run and its hand-over; scripts and settings are not among them. */
const isCoordinators = (path) =>
  path.startsWith('research/') && !/\.mjs$|^research\/delivery\/(delivery\.config\.json$|steps\/)/.test(path)

/** The files that are no longer as the run saw them; null when nobody can tell. */
function changedSinceRun(root, summary, folder, runRecords) {
  let now
  try {
    now = treeMap({ cwd: root, records: runRecords })
  } catch {
    return [] // no git, so no trees to compare
  }
  const seen = summary.run?.treeId ?? summary.treeId
  if (fingerprint(now) === seen) return []
  const then = readJson(root, `${folder}/trees/${seen}.json`)
  if (!then) return null
  const isRecord = matcher(runRecords)
  return mapChanges(then, now).map((c) => c.path).filter((path) => !isCoordinators(path) && !isRecord(path))
}

const redSteps = (summary) => Object.values(summary.steps ?? {}).filter((s) => s.ok === false).map((s) => s.step)

/**
 * What the last run of a slice or milestone says against it: `{ summary, problems, absent }`. `absent` says that the
 * log is not on this machine, which is normal in a fresh clone and a gap at the moment of handing over.
 * `runRecords` asks for a run of exactly the files that are there now; `isKept` for the copy that a verdict has.
 */
export function readRun(root, id, name, { runRecords, isKept = false } = {}) {
  const folder = `${LOGS}/${id}${isKept ? `/${KEPT}` : ''}`
  const file = `${folder}/summary-${name}.json`
  const text = readText(join(root, ...file.split('/')))
  if (text === null) return { summary: null, problems: [], absent: [`${file}: no log of this run is here, so its result is only a claim`] }
  const summary = parse(text)
  if (!summary) return { summary: null, problems: [`${file}: is not valid JSON`], absent: [] }
  const status = summary.run && statusOf(summary)
  if (status === 'running') return { summary: null, goesOn: true, problems: [`${file}: the run is still going on, so it says nothing yet`], absent: [] }
  const problems = []
  const red = redSteps(summary)
  const isCutOff = status === 'cut off'
  if (isCutOff) problems.push(`${file}: the run was cut off, so it proves nothing: finish it with verify.mjs --slice ${id} --${name} --resume`)
  if (red.length || (!isCutOff && summary.ok !== true)) problems.push(`${file}: the run is not green${red.length ? ` (${red.join(', ')})` : ''}`)
  if (!isCutOff && summary.final !== true) problems.push(`${file}: the run is not final, so it proves nothing yet; its last line says why`)
  if (runRecords && !problems.length) {
    const changed = changedSinceRun(root, summary, folder, runRecords)
    const names = changed && `${changed.slice(0, 5).join(', ')}${changed.length > 5 ? ` and ${changed.length - 5} more` : ''}`
    if (changed === null) problems.push(`${file}: the run saw another state of the files than the one that is here`)
    else if (changed.length) problems.push(`${file}: files changed since the run: ${names}`)
  }
  return { summary, problems, absent: [] }
}

/**
 * The run that a recorded verdict rests on: the copy that `keepRun` made, so that running it again changes nothing.
 * While a milestone waits to be closed (`isOpen`) a later run counts as soon as it says something: it is final, or a step
 * is red. One that is still going on is left out, and `notes` says so: this very check may be one of its steps.
 */
export function readVerdict(root, id, name, { isOpen = false, notes = [] } = {}) {
  const kept = { ...readRun(root, id, name, { isKept: true }), isKept: true }
  const hasKept = !kept.absent.length
  if (hasKept && !isOpen) return kept
  const last = readRun(root, id, name)
  if (last.goesOn) {
    notes.push(...last.problems)
    return hasKept ? kept : { ...last, problems: [] }
  }
  const says = last.summary && (!last.problems.length || redSteps(last.summary).length)
  return hasKept && !says ? kept : last
}

/**
 * Copies the run that a verdict rests on to where no later run comes, because each run begins by deleting the logs of
 * the last one. What an earlier verdict kept goes first. The summary is written last: half a copy counts as none.
 */
export function keepRun(root, id, name) {
  const at = (...parts) => join(root, ...LOGS.split('/'), id, ...parts)
  const file = `summary-${name}.json`
  for (const old of [file, name]) rmSync(at(KEPT, old), { recursive: true, force: true, maxRetries: 5 })
  if (!existsSync(at(file))) return
  mkdirSync(at(KEPT), { recursive: true })
  if (existsSync(at(name))) cpSync(at(name), at(KEPT, name), { recursive: true })
  const place = `${LOGS}/${id}/`
  writeWhole(at(KEPT, file), readFileSync(at(file), 'utf8').replaceAll(`${place}${name}/`, `${place}${KEPT}/${name}/`))
}

/** Whether git knows a commit. A repository without its history, as CI fetches it, cannot tell. */
function commitProblem(root, sha) {
  if (!/^[0-9a-f]{7,64}$/i.test(sha ?? '')) return `"commit" is ${sha ? `"${sha}"` : 'missing'}, not the id of a commit`
  const shallow = git(['rev-parse', '--is-shallow-repository'], { cwd: root, ok: true })?.trim()
  return shallow !== 'false' || commitOf(sha, root) ? null : `git knows no commit ${sha}`
}

const isUrl = (text) => /^https?:\/\//i.test(text)
const onDisk = (root, path) => existsSync(join(root, ...path.replace(/[#?].*$/, '').replace(/:\d+$/, '').split('/')))
const isLog = (path) => path.startsWith(`${LOGS}/`)
/** The same log in the copy that the verdict kept. */
const inKept = (path) => path.replace(new RegExp(`^(${LOGS}/[^/]+/)`), `$1${KEPT}/`)

/** `absent` has the logs that an item names and that are not on this machine. */
function itemProblems(root, items, wanted) {
  const problems = []
  const absent = []
  const answered = new Set(items.map((item, i) => item?.id ?? i + 1)).size
  if (answered < wanted) problems.push(`${answered} items answer ${wanted} release-gate items`)
  items.forEach((item, i) => {
    const n = item?.id ?? i + 1
    if (!['pass', 'n/a'].includes(item?.result)) problems.push(`item ${n} is ${item?.result}, not pass or n/a`)
    if (item?.result === 'n/a' && !item.note?.trim()) problems.push(`item ${n} is n/a without a note that says why`)
    if (!item?.evidence?.trim()) {
      if (item?.result !== 'n/a') problems.push(`item ${n} has no evidence`)
    } else if (!isUrl(item.evidence) && !onDisk(root, item.evidence)) {
      if (!isLog(item.evidence)) problems.push(`the evidence of item ${n}, ${item.evidence}, does not exist`)
      else if (!onDisk(root, inKept(item.evidence))) absent.push(`the evidence of item ${n}, ${item.evidence}, is a log that is not here`)
    }
  })
  return { problems, absent }
}

export { endsRelease } from './pass.mjs'

/**
 * What speaks against the go of a milestone: `{ problems, absent, run }`. The owner's signature is not part of it.
 * After a no-go and its fix slices, what failed has run once more, and that run is final like any other. Before a release
 * the last run is a complete one. `recorded` has the settings of `readVerdict` once the go stands in milestones.json.
 */
export function goProblems(root, milestone, { file, record, slices, isRelease, runRecords, recorded }) {
  const problems = []
  const bad = (text) => problems.push(`${file}: ${text}`)
  for (const place of fillPlaces(record)) bad(`"${place}" still has a ${FILL} marker of the template`)
  if (record.milestone !== milestone.id) bad(`is the record of ${record.milestone}, not of ${milestone.id}`)
  if (record.verdict !== 'go') bad('the milestone is done without the verdict go')
  const commit = commitProblem(root, record.commit)
  if (commit) bad(commit)

  const defectsFile = milestoneFile(milestone.id, 'defects.json')
  const defects = readJson(root, defectsFile)?.defects
  if (!Array.isArray(defects)) problems.push(`${defectsFile}: is missing, or has no list "defects"`)
  const deferred = (defects ?? []).filter((d) => d?.deferred === true)
  const waiting = deferred.filter((d) => slices.find((s) => s.id === d.followUp)?.status !== 'validated')
  if (waiting.length) bad(`a go leaves nothing open, and ${waiting.map((d) => d.id).join(', ')} has no follow-up slice that is validated`)

  const unproven = recorded ? [] : waitingProofs(root).filter((row) => milestone.sliceIds?.includes(row.slice))
  if (unproven.length) bad(`${unproven.length} repaired test(s) of its slices wait for their proof, such as ${unproven[0].test}: prove.mjs --slice ${milestone.id} --waiting`)

  const run = recorded ? readVerdict(root, milestone.id, 'full', recorded) : readRun(root, milestone.id, 'full', { runRecords })
  const said = record.runOfRecord ?? {}
  problems.push(...run.problems)
  const again = deferred.length ? `; after the fix slices: verify.mjs --slice ${milestone.id} --full${isRelease ? '' : ' --after-fix'}` : ''
  if (said.ok !== true || said.final !== true) bad(`the run of record is not ok and final${again}`)
  if (isRelease && said.complete !== true) bad('the last run before a release gate has to be a complete one')
  for (const key of ['ok', 'final', 'complete'])
    if (run.summary && typeof said[key] === 'boolean' && said[key] !== Boolean(run.summary[key]))
      bad(`runOfRecord.${key} is ${said[key]}, and the log says ${Boolean(run.summary[key])}`)
  const items = itemProblems(root, Array.isArray(record.items) ? record.items : [], (milestone.releaseGate ?? []).length)
  items.problems.forEach(bad)
  return { problems, absent: [...run.absent, ...items.absent.map((text) => `${file}: ${text}`)], run }
}
