// What a finished report has to hold. Used by check-records.mjs: by the agent before it hands back, and by the
// coordinator before the next step. Each check returns a list of problems, one line each; an empty list is good.
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { readText } from '../../../plan/lib/cli.mjs'
import { firstLine } from '../../../plan/lib/ledger.mjs'
import { criteriaOf } from '../../../plan/lib/plan.mjs'
import { fillPlaces, parse, readRun, readVerdict } from './evidence.mjs'
import { COMMIT, DEFECT_AREAS, settingsOf } from './records/settings.mjs'
import { git } from './repo.mjs'

export { firstLine }
export const REPORTS = 'research/delivery/reports'
const PROCESS = 'research/plan/delivery-process.md'
const FILL = '[[FILL:'
const SEVERITIES = ['blocker', 'major', 'minor']
/**
 * The design skill of each part with a user interface, unless `uiSkills` in delivery.config.json names others.
 * One slice uses its own part's skill and never the other's; null for a part that has none.
 */
const UI_SKILLS = { app: 'ui-ux-pro-max', site: 'motionsites-web-builder' }
/** Skills that people also call by a short name, the full one first: settings and reports use either. */
const ALSO_CALLED = [['motionsites-web-builder', 'motionsites']]
const namesOf = (skill) => ALSO_CALLED.find((all) => all.includes(skill)) ?? [skill]

export const read = (root, path) => readText(join(root, ...path.split('/')))
const filled = (value) => typeof value === 'string' && value.trim() !== ''

/** The cells of a table row, or null for another line. A pipe inside a cell is written `\|`. */
export function rowCells(line) {
  const text = line.trim()
  if (!text.startsWith('|')) return null
  const cells = text.slice(1).split(/(?<!\\)\|/)
  if (!cells.at(-1).trim()) cells.pop()
  return cells.map((cell) => cell.trim().replaceAll('\\|', '|'))
}

const isRule = (cells) => cells?.length > 0 && cells.every((cell) => /^:?-+:?$/.test(cell))

/**
 * Every table of a Markdown text: `{ head, rows: [{ line, cells }] }`. Rows whose number of cells is wrong, and rows that
 * belong to no table, are problems: a reader sees such a table broken, and a script misses its rows.
 */
export function readTables(text, file) {
  const tables = []
  const problems = []
  let table = null
  let fenced = false
  const lines = (text ?? '').replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, '')).split('\n')
  lines.forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced
    const cells = fenced ? null : rowCells(line)
    if (!cells) {
      table = null
      return
    }
    if (table) {
      if (table.rule === i) return
      if (cells.length === table.head.length) table.rows.push({ line: i + 1, cells })
      else
        problems.push(
          `${file}:${i + 1}: the row has ${cells.length} cells, its table ${table.head.length} (a pipe inside a cell is written \\|)`,
        )
    } else if (isRule(rowCells(lines[i + 1] ?? ''))) {
      table = { head: cells, rule: i + 1, rows: [] }
      tables.push(table)
    } else problems.push(`${file}:${i + 1}: a table row without a table: the line under the heading row is missing`)
  })
  return { tables, problems }
}

const sameHead = (table, head) => table.head.map((c) => c.toLowerCase()).join('|') === head.join('|').toLowerCase()
export const tableWith = (tables, head) => tables.filter((table) => sameHead(table, head))

/** The names of the boxes in section 6 of the delivery process, so that a project can add, drop or rename one. */
export function doneBoxes(root) {
  const text = read(root, PROCESS) ?? ''
  const section = /^## 6\. [\s\S]*?(?=^## 7\. |$(?![\s\S]))/m.exec(text)?.[0] ?? ''
  return [...section.matchAll(/^- \*\*([^*\n]+?)\.?\*\*/gm)].map((m) => m[1])
}

const criteriaIds = (slice, plan) => {
  const { owned, sliceWide } = criteriaOf(slice, plan)
  return [...owned, ...sliceWide].map((c) => c.id)
}
const names = (text, id) => new RegExp(`${id}(?!\\d)`).test(text)

/** What every report shares: its title, and nothing left to fill in. */
function common(text, id, kind) {
  const problems = []
  if (!new RegExp(`^# ${id} ${kind} report\\b`, 'm').test(text)) problems.push(`the title is not "# ${id} ${kind} report"`)
  const open = text.split('\n').findIndex((line) => line.includes(FILL))
  if (open >= 0) problems.push(`line ${open + 1} still has a ${FILL} marker of the template`)
  return problems
}

function uiProblems(text, part, skills) {
  const lines = text.split('\n').filter((line) => /UI tooling:/i.test(line))
  if (!lines.length) return ['a slice with a user interface, and no "UI tooling:" line says which skill and searches it used']
  const own = skills[part]
  const others = new Set(Object.values(skills).filter((skill) => skill && !namesOf(skill).includes(own)))
  const nameUsed = (skill) => namesOf(skill).find((name) => lines.some((line) => line.includes(name)))
  const problems = []
  if (own && !nameUsed(own)) problems.push(`no "UI tooling:" line names ${own}, the skill of this part`)
  for (const other of others)
    if (nameUsed(other)) problems.push(`a "UI tooling:" line names ${nameUsed(other)}, the skill of another part`)
  return problems
}

/** A test that failed only sometimes counts as repaired by its proof, so one that a report names has to be green and long enough. */
function proofProblems(root, text) {
  return [...new Set(text.match(/research\/delivery\/logs\/[\w-]+\/proof-\d+\/proof\.json/g) ?? [])].flatMap((path) => {
    const proof = parse(read(root, path) ?? '')
    if (!proof || proof.enough !== false) return []
    return [proof.failed ? `${path} is red: a test in it failed` : `${path} has ${proof.times} runs of ${proof.asked}: run prove.mjs again without --times`]
  })
}

/** What was red and then green with nothing changed is a defect, and only the report tells it to whoever comes next. */
function unstableProblems(run, text) {
  const steps = Object.values(run.summary?.steps ?? {}).filter((s) => s.unstable).map((s) => s.step)
  const told = /^Tests that failed only sometimes:[ \t]*(?!\W*none\b)\S/im.test(text)
  return steps.length && !told ? [`${steps.join(', ')} was red and then green on the same tree, and no "Tests that failed only sometimes:" line names a test`] : []
}

/**
 * Problems with an implementation report that is handed back. With `handOver` the log of its run has to be here too:
 * at that moment it is, on this machine; later or in a fresh clone it need not be.
 */
export function checkImplementation(root, slice, plan, { handOver = false, notes } = {}) {
  const file = `${REPORTS}/${slice.id}-implementation.md`
  const text = read(root, file)
  const say = (list) => list.map((p) => `${file}: ${p}`)
  if (text === null) return say(['the report is missing'])
  const status = firstLine(text, 'Status')
  if (status?.word === 'blocked') return say(status.rest ? [] : ['the report is blocked and does not say why'])
  if (status?.word !== 'implemented')
    return say(['the first line is not "Status: implemented" or "Status: blocked: <reason>": the work is not finished'])
  const problems = common(text, slice.id, 'implementation')
  const [, done, all] = /^Features done: (\d+) of (\d+)/m.exec(text) ?? []
  if (!done) problems.push('there is no "Features done: n of N" line')
  else if (done !== all) problems.push(`only ${done} of ${all} features are done, by its own count`)
  for (const id of slice.featureIds ?? [])
    if (!new RegExp(`^#{2,5} .*${id}(?!\\d)`, 'm').test(text)) problems.push(`feature ${id} has no section`)
  for (const id of criteriaIds(slice, plan)) if (!names(text, id)) problems.push(`criterion ${id} is not mentioned`)
  problems.push(...proofProblems(root, text))
  if (slice.uiTooling) problems.push(...uiProblems(text, slice.uiTooling, { ...UI_SKILLS, ...plan.config.uiSkills }))
  const run = handOver ? readRun(root, slice.id, 'own') : readVerdict(root, slice.id, 'own', { notes })
  if (handOver) problems.push(...unstableProblems(run, text))
  return [...say(problems), ...run.problems, ...(handOver ? run.absent : [])]
}

/** Problems with the JSON record of a validation, and the record itself: `{ record, problems }`. */
export function readRecord(root, id, areas) {
  const file = `${REPORTS}/${id}-validation-r1.json`
  const text = read(root, file)
  if (text === null) return { record: null, problems: [`${file}: the record is missing`] }
  let record
  try {
    record = JSON.parse(text)
  } catch (error) {
    return { record: null, problems: [`${file}: is not valid JSON (${error.message})`] }
  }
  const problems = fillPlaces(record).map((place) => `"${place}" still has a ${FILL} marker of the template`)
  if (record?.slice !== id) problems.push(`"slice" is ${record?.slice}, not ${id}`)
  if (!['PASS', 'REJECT'].includes(record?.verdict)) problems.push('"verdict" is not PASS or REJECT')
  if (!['full', 'light'].includes(record?.validationTier)) problems.push('"validationTier" is not full or light')
  if (!Array.isArray(record?.defects)) problems.push('"defects" is not a list')
  if (record?.verdict === 'PASS' && !(record.checks?.run > 0 && record.checks.passed === record.checks.run))
    problems.push(
      `"checks" says that ${record.checks?.passed ?? 'no'} of ${record.checks?.run ?? 'no'} steps passed: ` +
        'a PASS rests on a check that ran and is green',
    )
  problems.push(...defectProblems(Array.isArray(record?.defects) ? record.defects : [], `${id}-R1-`, 'validator', areas))
  return { record, problems: problems.map((p) => `${file}: ${p}`) }
}

/** What each recorded defect needs; the same for a validator's record and a milestone tester's. */
export function defectProblems(defects, prefix, fixer, areas = DEFECT_AREAS) {
  const problems = []
  const seen = new Set()
  defects.forEach((d, i) => {
    const id = d?.id ?? `number ${i + 1}`
    const bad = (text) => problems.push(`defect ${id} ${text}`)
    if (!new RegExp(`^${prefix}\\d+$`).test(d?.id ?? '')) bad(`does not have an id like ${prefix}1`)
    if (seen.has(id)) bad('is there twice')
    seen.add(id)
    if (!SEVERITIES.includes(d?.severity)) bad(`has no severity (${SEVERITIES.join(', ')})`)
    if (!areas.includes(d?.area)) bad(`has no known area (${areas.join(', ')})`)
    if (!filled(d?.summary)) bad('has no summary')
    if (d?.deferred === true) {
      if (d.fixedBy) bad('is both deferred and fixed')
      if (!filled(d.reason)) bad('is deferred without a reason')
    } else {
      if (d?.fixedBy !== fixer) bad(`is neither deferred nor fixed ("fixedBy": "${fixer}")`)
      if (!filled(d?.fix)) bad('does not say how it was fixed')
    }
  })
  return problems
}

function acceptanceProblems(tables, slice, plan, deferred) {
  const [table] = tables.filter((t) => t.head[0]?.toLowerCase() === 'criterion' && t.head.at(-1).toLowerCase() === 'met')
  if (!table) return ['there is no acceptance table with the columns Criterion … Met']
  const problems = []
  for (const id of criteriaIds(slice, plan))
    if (!table.rows.some((row) => names(row.cells[0], id))) problems.push(`criterion ${id} is not in the acceptance table`)
  for (const { cells } of table.rows) {
    const [criterion, met] = [cells[0], cells.at(-1)]
    const later = /^deferred (\S+)$/i.exec(met)
    if (later && !deferred.has(later[1])) problems.push(`"${criterion}" is deferred to ${later[1]}, which the record does not defer`)
    else if (!later && !/^(yes|owner)$/i.test(met)) problems.push(`"${criterion}" is "${met}": Met is yes, owner or deferred <defect id>`)
  }
  return problems
}

function boxProblems(root, tables, deferred, tier) {
  const wanted = doneBoxes(root)
  if (!wanted.length) return [`section 6 of ${PROCESS} lists no boxes to answer`]
  const [table] = tableWith(tables, ['Box', 'Result', 'Evidence or reason'])
  if (!table) return ['there is no table with the columns Box | Result | Evidence or reason']
  const problems = []
  const answered = new Set()
  for (const { cells } of table.rows) {
    const [cell, result, reason] = cells
    if (/^the rest$/i.test(cell)) {
      if (tier !== 'light') problems.push(`"${cell}" is for the light tier: name the boxes`)
      if (!/^n\/a$/i.test(result)) problems.push(`"${cell}" can only be n/a: name the boxes that are ${result}`)
      wanted.forEach((name) => answered.add(name))
    } else {
      for (const part of cell.replace(/[*`]/g, '').split(',').map((name) => name.trim())) {
        const box = wanted.find((name) => name.toLowerCase() === part.replace(/\.$/, '').toLowerCase())
        if (box) answered.add(box)
        else problems.push(`"${part}" is no box of section 6 of ${PROCESS}`)
      }
    }
    if (!/^(met|n\/a|deferred)$/i.test(result)) problems.push(`box "${cell}" is "${result}", not met, n/a or deferred`)
    else if (!/\w/.test(reason)) problems.push(`box "${cell}" is ${result} without evidence or a reason`)
    else if (/^deferred$/i.test(result) && ![...deferred].some((id) => names(reason, id)))
      problems.push(`box "${cell}" is deferred and names no deferred defect of the record`)
  }
  for (const name of wanted.filter((box) => !answered.has(box))) problems.push(`the box "${name}" of the definition of done is not answered`)
  return problems
}

/**
 * The run's own record is a log, and git ignores it. So the validator's record repeats what nobody could look up later: why an
 * older test was left out, and what a search has found for each file whose tests the tool could not tell.
 */
function answerProblems(record, { leftOut = [], untold = [] }) {
  const has = (list, key, value, words) => Array.isArray(list) && list.some((one) => one?.[key] === value && filled(one[words]))
  const reasons = leftOut.filter(({ test }) => !has(record.testsLeftOut, 'test', test, 'why'))
  const open = untold.filter((path) => !has(record.testsToName, 'path', path, 'answer'))
  return [
    ...(reasons.length ? [`the run left out ${reasons.map((l) => l.test).join(', ')}, and "testsLeftOut" has no reason for it: ${JSON.stringify(reasons)}`] : []),
    ...open.map((path) => `the run could not tell which tests use ${path}, and "testsToName" has no answer: { "path": "${path}", "answer": "<the tests you named, or none and what you searched for>" }`),
  ]
}

/**
 * Problems with a validation that is handed back: the report, its record, the run a PASS rests on, and whether they
 * agree. With `handOver` that run has to be here and has to have seen exactly the files that are here now.
 */
export function checkValidation(root, slice, plan, { handOver = false, notes } = {}) {
  const file = `${REPORTS}/${slice.id}-validation.md`
  const text = read(root, file)
  const { defectAreas, runRecords } = settingsOf(plan.config)
  const { record, problems: inRecord } = readRecord(root, slice.id, defectAreas)
  if (text === null) return [`${file}: the report is missing`, ...inRecord]
  const verdict = firstLine(text, 'Verdict')?.word
  if (!['PASS', 'REJECT'].includes(verdict))
    return [`${file}: the first line is not "Verdict: PASS" or "Verdict: REJECT": the validation is not finished`]
  const problems = common(text, slice.id, 'validation')
  if (record && record.verdict !== verdict) problems.push(`the report says ${verdict}, the record ${record.verdict}`)
  if (record?.validationTier === 'light' && slice.validationTier === 'full')
    problems.push('the slice needs a full validation, the record says light')
  problems.push(...proofProblems(root, text))
  const defects = Array.isArray(record?.defects) ? record.defects : []
  for (const d of defects) if (d?.id && !names(text, d.id)) problems.push(`defect ${d.id} of the record is not in the report`)
  if (verdict === 'PASS') {
    const { tables, problems: broken } = readTables(text, file)
    const deferred = new Set(defects.filter((d) => d?.deferred === true).map((d) => d.id))
    problems.push(...acceptanceProblems(tables, slice, plan, deferred), ...boxProblems(root, tables, deferred, record?.validationTier))
    const run = handOver ? readRun(root, slice.id, 'check', { runRecords }) : readVerdict(root, slice.id, 'check', { notes })
    if (handOver) problems.push(...unstableProblems(run, text))
    const answers = handOver && record && run.summary ? answerProblems(record, run.summary).map((p) => `${REPORTS}/${slice.id}-validation-r1.json: ${p}`) : []
    return [...problems.map((p) => `${file}: ${p}`), ...broken, ...inRecord, ...answers, ...run.problems, ...(handOver ? run.absent : [])]
  }
  return [...problems.map((p) => `${file}: ${p}`), ...inRecord]
}

/** The files under research/ that a text names and that are neither here nor in the last commit, as for one that goes. */
function missingFiles(text, root) {
  const named = [...text.matchAll(/(?<![\w./-])research\/[\w@./-]*\w\/?(?![\w*<{[…$-])/g)].map(([path]) => path)
  const wasThere = (path) => git(['cat-file', '-e', `HEAD:${path.replace(/\/$/, '')}`], { cwd: root, ok: true }) !== null
  return [...new Set(named)].filter((path) => !existsSync(join(root, path)) && !wasThere(path))
}

/** Problems with a commit message. A slice's commit also links its validation, unless that is still pending. */
export function checkMessage(text, { pattern, maxSubject, recordsPrefix } = COMMIT, root = null) {
  const [subject = '', second] = text.replace(/\r\n/g, '\n').split('\n')
  const problems = []
  if ([...subject].length > maxSubject) problems.push(`the subject has ${[...subject].length} characters, at most ${maxSubject} fit`)
  if (!new RegExp(pattern).test(subject))
    problems.push(
      pattern === COMMIT.pattern ? 'the subject does not start like "feat(area): "' : `the subject does not fit commit.pattern, ${pattern}`,
    )
  if (/\.$/.test(subject)) problems.push('the subject ends with a full stop')
  if (second) problems.push('the second line is not empty')
  if (text.includes(FILL)) problems.push(`a ${FILL} marker of the template is left`)
  const left = /\bS-N+\b|\bMN+\b/.exec(text)?.[0]
  if (left) problems.push(`"${left}" of the template is left: name the slice or milestone`)
  // The slice's id stands first, or right after the type or the ticket of the subject.
  const slice = !subject.startsWith(recordsPrefix) && /^(?:[^:]+: |\S+ )?(S-\d{3,})\b/.exec(subject)?.[1]
  if (slice && !/validation pending$/i.test(subject) && !text.includes(`Validation: ${REPORTS}/${slice}-validation.md`))
    problems.push(`a slice's commit has the line "Validation: ${REPORTS}/${slice}-validation.md"`)
  if (root) for (const path of missingFiles(text, root)) problems.push(`${path} is not there: name the file as it is called`)
  return problems
}
