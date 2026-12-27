// What the agents' own files say about how a step ended. A report that has not reached its closing line is not a
// result, whatever the agent list says: "completed" there only means that a turn ended.
import { firstLine, unfinished as unfinishedStep } from '../../../../plan/lib/ledger.mjs'
import { loadPlan } from '../../../../plan/lib/plan.mjs'
import { endsRelease, fillPlaces, goProblems, milestoneFile, parse, readRun } from '../evidence.mjs'
import { UsageError } from '../repo.mjs'
import { REPORTS, checkImplementation, checkValidation, read, readRecord } from '../slice-reports.mjs'
import { LEDGER, MILESTONES, SLICES, findRow, isEmpty, namedFile } from './ledger.mjs'

/** Where the agent of a step writes how it ended; null for a step of the kickoff, whose row names its file. */
export function reportOf({ id, kind, role }) {
  if (kind === 'milestone') return milestoneFile(id, 'report.md')
  if (kind === 'slice') return `${REPORTS}/${id}-${role === 'implement' ? 'implementation' : 'validation'}.md`
  return role === 'tooling' ? `${REPORTS}/${id}.md` : null
}

/** The first line of a report that has to be there: `{ word, rest }`. */
function closingLine(root, path, label) {
  const text = read(root, path)
  if (text === null) throw new UsageError(`${path} is missing (work from a worktree is recorded after its merge)`)
  const said = firstLine(text, label)
  if (!said) throw new UsageError(`${path} must start with "${label}: …", not "${text.split('\n')[0].slice(0, 60)}"`)
  return said
}

const unfinished = (root, path, why = 'the agent has not finished. Continue it, or start another one with --replace') => {
  const line = read(root, path).split(/\r?\n/)[0].slice(0, 100)
  return new UsageError(`${path} begins with "${line}": ${why}`)
}
const mustAgree = (path, said, recordPath, verdict) => {
  if (said !== verdict) throw new UsageError(`${path} says ${said} and ${recordPath} says ${verdict}`)
}

function implementation(root, id) {
  const path = `${REPORTS}/${id}-implementation.md`
  const { word, rest } = closingLine(root, path, 'Status')
  if (word === 'implemented') return { verdict: word, row: word, plan: word, path }
  if (word === 'blocked') return { verdict: word, row: word, plan: word, path, reason: rest }
  throw unfinished(root, path)
}

function validation(root, id) {
  const path = `${REPORTS}/${id}-validation.md`
  const said = closingLine(root, path, 'Verdict')
  if (!['PASS', 'REJECT'].includes(said.word)) throw unfinished(root, path)
  const { record, problems } = readRecord(root, id)
  if (!record) throw new UsageError(problems[0])
  mustAgree(path, said.word, `${id}-validation-r1.json`, record.verdict)
  const isPass = said.word === 'PASS'
  const waiting = (Array.isArray(record.defects) ? record.defects : []).filter((d) => d?.deferred && !d.followUp).map((d) => d.id)
  return { verdict: said.word, row: isPass ? 'validated' : 'blocked', plan: isPass ? 'validated' : 'rejected', path, waiting }
}

/** The go/no-go record of a milestone. */
export function readGoNoGo(root, id, path = milestoneFile(id, 'gonogo.json')) {
  const text = read(root, path)
  if (text === null) throw new UsageError(`${path} is missing`)
  const record = parse(text)
  if (!record) throw new UsageError(`${path} is not valid JSON`)
  if (record.milestone !== id) throw new UsageError(`${path} is the record of ${record.milestone}, not of ${id}`)
  if (!['go', 'no-go'].includes(record.verdict)) throw new UsageError(`${path} has the verdict "${record.verdict}", not go or no-go`)
  return { path, record }
}

function milestonePass(root, id) {
  const path = milestoneFile(id, 'report.md')
  const said = closingLine(root, path, 'Verdict')
  if (!['go', 'no-go'].includes(said.word)) throw unfinished(root, path)
  const { path: recordPath, record } = readGoNoGo(root, id)
  mustAgree(path, said.word, recordPath, record.verdict)
  return { verdict: said.word, row: said.word === 'go' ? 'done' : 'blocked', path, recordPath }
}

/**
 * What speaks against recording a step: `{ problems, final }`. A coordinator with a reason can record it in spite of
 * `problems` (--incomplete), such as a lost agent's half report or a log that lies on another machine. Nothing helps
 * against `final`: a red run is no PASS, and a verdict about a whole milestone needs all its evidence. `rests` is the name
 * of the run that a good end rests on, which is kept from then on.
 */
export function against(ctx, step, result) {
  if (step.kind === 'step') return { problems: [], final: [] }
  if (step.kind === 'slice') return againstReport(ctx, step, result)
  return againstPass(ctx, step.id, readGoNoGo(ctx.set.root, step.id, result.recordPath))
}

function againstReport({ set, settings }, { id, role }, { verdict }) {
  const plan = loadPlan(set.root)
  const slice = plan.slices.find((s) => s.id === id)
  const check = role === 'implement' ? checkImplementation : checkValidation
  const final = verdict === 'PASS' ? readRun(set.root, id, 'check', settings).problems : []
  const rests = { implemented: 'own', PASS: 'check' }[verdict]
  return { problems: check(set.root, slice, plan, { handOver: true }), final, rests }
}

export function againstPass({ set, settings }, id, { path, record }) {
  const { root } = set
  const { milestones } = set.json(MILESTONES)
  const milestone = milestones.find((m) => m.id === id)
  const report = milestoneFile(id, 'report.md')
  const final = read(root, report)?.includes('[[FILL:') ? [`${report}: a [[FILL: marker of the template is left`] : []
  if (record.verdict !== 'go') {
    for (const place of fillPlaces(record)) final.push(`${path}: "${place}" still has a [[FILL: marker of the template`)
    if (read(root, milestoneFile(id, 'defects.json')) === null) final.push(`${milestoneFile(id, 'defects.json')}: is missing`)
    return { problems: final, final }
  }
  // Once the go is recorded, later work may change files while the owner takes their time to sign.
  const isRecorded = milestone.goNoGo?.verdict === 'go'
  const notes = []
  const go = goProblems(root, milestone, {
    file: path,
    record,
    slices: set.json(SLICES).slices,
    isRelease: endsRelease(milestones, milestone),
    ...(isRecorded ? { recorded: { isOpen: true, notes } } : { runRecords: settings.runRecords }),
  })
  final.push(...go.problems, ...notes)
  return { problems: isRecorded ? final : [...final, ...go.absent], final, rests: go.run.isKept ? undefined : 'full' }
}

/** Another step: when its output file says how far it is, it has to say that it is finished. */
function otherStep(set, step, output) {
  const { root } = set
  const cell = findRow(set, step.row)?.output
  const path = step.role === 'tooling' ? `${REPORTS}/${step.id}.md` : namedFile(root, output ?? (isEmpty(cell) ? '' : cell))
  const said = step.role === 'tooling' ? closingLine(root, path, 'Status') : path && firstLine(read(root, path), 'Status')
  if (!said) return { verdict: 'done', row: 'done', path }
  if (said.word === 'blocked') return { verdict: 'blocked', row: 'blocked', path, reason: said.rest }
  const why = unfinishedStep(set.read(LEDGER), step.row, said)
  if (why) throw unfinished(root, path, why)
  return { verdict: 'done', row: 'done', path }
}

/** How a step ended: `{ verdict, row, plan?, path, reason?, waiting? }`; refuses while it has not ended. */
export function resultOf(set, step, output) {
  if (step.kind === 'milestone') return milestonePass(set.root, step.id)
  if (step.kind === 'step') return otherStep(set, step, output)
  return step.role === 'implement' ? implementation(set.root, step.id) : validation(set.root, step.id)
}
