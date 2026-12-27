// What happens in the records when a step starts, pauses, goes on and ends.
import { AT_THE_END, gateText, milestonesBefore, openGates } from '../../../../plan/lib/ledger.mjs'
import { CLOSED_SLICE } from '../../../../plan/lib/plan.mjs'
import { endsRelease, milestoneFile } from '../evidence.mjs'
import { UsageError } from '../repo.mjs'
import {
  LEDGER, MILESTONES, NONE, SLICES,
  HOW_TO_END, addRow, agentOf, canEnd, changeRow, closeGate, dayOf, dropRows, findRow, isEmpty, ledgerRows, planEntry, stepOf,
} from './ledger.mjs'
import { setValue } from './json-edit.mjs'
import { NAMES, askedOnly, leftToOthers, maybeSettled, wouldBeLost } from './loose-ends.mjs'
import { against, againstPass, readGoNoGo, reportOf, resultOf } from './results.mjs'
import { earlierRuns, openRun, runFrom, workedMinutes } from './runs.mjs'
import { IDLE, endOfWork, findTranscript, readTranscript, timeByKind, usageOf } from './transcript.mjs'

export const ACTUALS = 'research/delivery/actuals.csv'
const HEAD = 'slice,role,agentId,startedAt,finishedAt,durationMin,totalTokens,toolUses,verdict,compactions'

const seconds = (time) => new Date(time).toISOString().replace(/\.\d+Z$/, 'Z')

function setStatus(set, file, list, id, status) {
  const { index } = planEntry(set, file, list, id)
  set.edit(file, (text) => setValue(text, [list, index, 'status'], status))
}
const setSlice = (set, id, status) => setStatus(set, SLICES, 'slices', id, status)
const setMilestone = (set, id, status) => setStatus(set, MILESTONES, 'milestones', id, status)

const mustBe = (what, id, now, allowed) => {
  if (!allowed.includes(now)) throw new UsageError(`${id} is ${now} in ${what}, not ${allowed.join(' or ')}`)
}

/** The agent id a command names: an id, never a sentence, because it goes into a CSV line and a file name. */
function givenAgent(o) {
  if (o.agent !== undefined && !/^[A-Za-z0-9_-]{6,}$/.test(o.agent))
    throw new UsageError(`--agent takes the agent's id, such as a1b2c3d4e5f6a7b8c, not "${o.agent}"`)
  return o.agent
}

/** Whoever built a slice, or began to, has the same blind spots when they look at it again. */
function mustBeAnother({ set }, { id, role }, agent) {
  if (role !== 'validate' || !agent) return
  const began = set.read(ACTUALS).split(/\r?\n/).some((line) => line.startsWith(`${id},implement,${agent},`))
  if (began || agentOf(findRow(set, `${id} implement`)) === agent)
    throw new UsageError(`agent ${agent} built ${id}, so somebody else validates it`)
}

/** Nothing begins or ends that waits for a gate the owner has not opened. */
function mustBeOpen({ set }, rowId, earlier) {
  const gates = openGates(set.read(LEDGER), rowId, earlier)
  if (gates.length) throw new UsageError(gateText(gates))
}

// ------------------------------------------------------------------ start

function startSlice(ctx, { id, role, row }, agent, o) {
  const { set } = ctx
  const { entry: slice } = planEntry(set, SLICES, 'slices', id)
  const { entry: milestone } = planEntry(set, MILESTONES, 'milestones', slice.milestone)
  if (milestone.status === 'done') throw new UsageError(`${slice.milestone} is done: move ${id} to a milestone that is still open`)
  if (role === 'validate') {
    mustBe(SLICES, id, slice.status, ['implemented'])
    if (!findRow(set, row)) addRow(set, { id: row, step: `Validation of ${id}, one pass`, depends: `${id} implement` })
  } else {
    mustBe(SLICES, id, slice.status, ['planned', 'in_progress', 'blocked'])
    const { slices } = set.json(SLICES)
    for (const need of slice.dependsOn ?? []) {
      const status = slices.find((s) => s.id === need)?.status
      if (status === 'implemented' && ctx.settings.lanes === 'paired')
        ctx.note(`${id} builds on ${need}, whose validation is pending: in a worktree that starts at its commit; what its validator changes comes with the merge`)
      else if (status !== 'validated') ctx.note(`${id} depends on ${need}, which is ${status ?? 'not in the plan'}`)
    }
    if (slice.status !== 'in_progress') setSlice(set, id, 'in_progress')
    if (milestone.status === 'planned') setMilestone(set, slice.milestone, 'in_progress')
    if (!findRow(set, row)) {
      const depends = (slice.dependsOn ?? []).map((s) => `${s} validate`).join(', ')
      addRow(set, { id: row, step: o.step ?? slice.title, depends })
      if (!findRow(set, `${id} validate`))
        addRow(set, { id: `${id} validate`, step: `Validation of ${id}, one pass`, depends: row }, row)
    }
  }
  changeRow(set, row, { status: 'in_progress', step: o.step, agent })
}

const openSlices = (set, milestone) =>
  set.json(SLICES).slices.filter((s) => s.milestone === milestone && !CLOSED_SLICE.includes(s.status))

/** The pass of a milestone begins when all its slices are through. */
function toTesting(ctx, id) {
  const { set } = ctx
  const { entry } = planEntry(set, MILESTONES, 'milestones', id)
  mustBe(MILESTONES, id, entry.status, ['planned', 'in_progress', 'testing'])
  const open = openSlices(set, id)
  if (open.length) throw new UsageError(`${id} cannot be tested yet: ${open.map((s) => `${s.id} is ${s.status}`).join(', ')}`)
  if (entry.status !== 'testing') setMilestone(set, id, 'testing')
  return entry
}

function startMilestone(ctx, { id, row }, agent, o) {
  const milestone = toTesting(ctx, id)
  const depends = (milestone.sliceIds ?? []).map((s) => `${s} validate`).join(', ')
  if (!findRow(ctx.set, row)) addRow(ctx.set, { id: row, step: o.step ?? `End-to-end pass of ${id}: ${milestone.title}`, depends })
  changeRow(ctx.set, row, { status: 'in_progress', step: o.step, agent })
}

/** An agent that was cut off for good: its time is recorded, and another one takes its place. */
function closeRun(ctx, step, row) {
  const run = openRun(ctx.events, step.row)
  const agent = agentOf(row) ?? run?.agent
  if (run && agent) addActuals(ctx, step, { ...measure(ctx, run, agent, {}), agent, verdict: 'partial' })
  ctx.log({ id: step.row, event: 'finish', agent })
}

export function start(ctx, [id], o) {
  const step = stepOf(id, o.role)
  const agent = givenAgent(o)
  const row = findRow(ctx.set, step.row)
  mustBeAnother(ctx, step, agent)
  const running = ['in_progress', 'paused'].includes(row?.status)
  if (running && agentOf(row) && agentOf(row) !== agent) {
    if (!o.replace) throw new UsageError(`${step.row} runs with agent ${agentOf(row)}: continue that one, or say --replace`)
    closeRun(ctx, step, row)
  } else if (running && agentOf(row)) throw new UsageError(`${step.row} is ${row.status} with this agent already`)
  else if (running && openRun(ctx.events, step.row)) {
    // The step was started before its agent had an id.
    if (!agent) throw new UsageError(`${step.row} is ${row.status} already: --agent <id> adds the agent`)
    changeRow(ctx.set, step.row, { agent })
    ctx.log({ id: step.row, event: 'agent', agent })
    return
  }
  if (row && !running && !['pending', 'blocked'].includes(row.status)) throw new UsageError(`${step.row} is ${row.status} already`)
  if (step.kind === 'slice') startSlice(ctx, step, agent, o)
  else if (step.kind === 'milestone') startMilestone(ctx, step, agent, o)
  else {
    if (!row && !o.step) throw new UsageError(`the ledger has no row ${id}: say what it is with --step "<words>"`)
    if (!row) addRow(ctx.set, { id, step: o.step, depends: o.depends })
    changeRow(ctx.set, id, { status: 'in_progress', step: o.step, depends: o.depends, agent, output: o.output })
  }
  // Only a slice belongs to a milestone; a tooling step or a kickoff row may start before there is a plan.
  const earlier =
    step.kind === 'slice'
      ? milestonesBefore(ctx.set.json(MILESTONES).milestones, planEntry(ctx.set, SLICES, 'slices', id).entry.milestone)
      : []
  mustBeOpen(ctx, step.row, earlier)
  ctx.log({ id: step.row, event: 'start', agent })
  if (!agent && !id.startsWith('K')) ctx.note(`give ${step.row} its agent as soon as you have the id: the same command with --agent`)
  const count = ledgerRows(ctx.set).filter((r) => r.status === 'in_progress' && agentOf(r)).length
  const { maxAgents } = ctx.settings
  if (count > maxAgents) ctx.note(`${count} agents are in progress, more than maxAgents (${maxAgents})`)
}

// ------------------------------------------------------------------ pause, resume

/** The rows a pause is about: the named ones (`S-001` stands for its running row), or all that run. */
function runningRows(ctx, ids, status) {
  const rows = ledgerRows(ctx.set).filter((r) => agentOf(r) && ['in_progress', 'paused'].includes(r.status))
  if (!ids.length) return rows.filter((r) => r.status === status || isOpenPause(ctx, r) === (status === 'paused'))
  return ids.map((id) => {
    const row = rows.find((r) => r.id === id || r.id.startsWith(`${id} `))
    if (!row) throw new UsageError(`${id} has no agent that is running or paused`)
    return row
  })
}
const isOpenPause = (ctx, row) => openRun(ctx.events, row.id)?.pauses.at(-1)?.[1] === null

function switchTo(ctx, ids, { from, to, event }) {
  const rows = runningRows(ctx, ids, from)
  if (!rows.length) throw new UsageError(`no agent is ${from === 'paused' ? 'paused' : 'in progress'}`)
  for (const row of rows) {
    // An agent that was told to pause has often set its row already; then only the time is missing.
    if (row.status !== to) changeRow(ctx.set, row.id, { status: to })
    if (isOpenPause(ctx, row) !== (to === 'paused')) ctx.log({ id: row.id, event, agent: agentOf(row) })
  }
}
export const pause = (ctx, ids) => switchTo(ctx, ids, { from: 'in_progress', to: 'paused', event: 'pause' })
export const resume = (ctx, ids) => switchTo(ctx, ids, { from: 'paused', to: 'in_progress', event: 'resume' })

// ------------------------------------------------------------------ done

function readTranscriptOf(ctx, agent) {
  const file = findTranscript(agent, { base: ctx.claudeDir })
  return file ? readTranscript(file) : []
}

/**
 * When a run began and ended, how long it worked, and what it used. Nothing is guessed: what is unknown stays empty. It
 * ends with the last work on its report, because an agent that answers a question afterwards does not work on the step.
 */
function measure(ctx, run, agent, o, report) {
  const events = readTranscriptOf(ctx, agent)
  const from = o.started ?? run?.startedAt
  const to = o.finished ?? (report && endOfWork(events, { report, from, to: ctx.now })) ?? ctx.now
  const seen = usageOf(events, { from, to })
  const startedAt = o.started ?? run?.startedAt ?? seen?.startedAt
  if (!startedAt) throw new UsageError(`nobody recorded when this run began: add --started <time>, for example ${seconds(ctx.now)}`)
  const finishedAt = o.finished ?? seen?.finishedAt ?? ctx.now
  if (Date.parse(finishedAt) < Date.parse(startedAt)) throw new UsageError(`the run ends (${finishedAt}) before it begins (${startedAt})`)
  const pauses = run?.pauses ?? []
  const { silentMs } = ctx.settings
  const silent = timeByKind(events, { from: startedAt, to: finishedAt, skip: pauses, silentMs })[IDLE] ?? 0
  if (silent > silentMs && !o.minus) {
    const minutes = Math.round(silent / 60_000)
    ctx.note(`for ${minutes} minutes nothing ran and no pause is recorded (a limit? a restart?): --minus ${minutes} leaves them out`)
  }
  return {
    startedAt: seconds(startedAt),
    finishedAt: seconds(finishedAt),
    minutes: workedMinutes({ startedAt, finishedAt, pauses, minus: Number(o.minus ?? 0) }),
    tokens: o.tokens ?? seen?.tokens ?? '',
    tools: o.tools ?? seen?.toolUses ?? '',
    compactions: o.compactions ?? seen?.compactions ?? '',
  }
}

/**
 * Measures the last recorded run of a step once more and puts the new line in the place of the old one, for a line that
 * is wrong: a message that came later counted as its end, or a pause was missing. Plan and ledger stay as they are.
 */
function measureAgain(ctx, step, o) {
  if (o.output ?? o.incomplete ?? o.ended) throw new UsageError('--again goes with --agent, --started, --finished, --minus and the figures')
  const wanted = givenAgent(o)
  const lines = ctx.set.read(ACTUALS).split(/\r?\n/)
  const isRun = (line) => line.startsWith(`${step.id},${step.role},`)
  const index = lines.findLastIndex((line) => isRun(line) && (!wanted || line.split(',')[2] === wanted))
  if (index < 0)
    throw new UsageError(
      lines.some(isRun) ? `${ACTUALS} has no run of ${step.row} by ${wanted}` : `${ACTUALS} has no run of ${step.row} to measure again`,
    )
  const [, , agent, startedAt, finishedAt, , tokens, tools, verdict, compactions] = lines[index].split(',')
  const run = runFrom(ctx.events, step.row, startedAt) ?? { startedAt, pauses: [] }
  const report = reportOf(step)
  const finished = o.finished ?? (report && endOfWork(readTranscriptOf(ctx, agent), { report, from: startedAt, to: ctx.now })) ?? finishedAt
  const m = measure(ctx, run, agent, { started: startedAt, ...o, finished })
  const values = [step.id, step.role, agent, m.startedAt, m.finishedAt, m.minutes, m.tokens || tokens, m.tools || tools, verdict, m.compactions === '' ? compactions : m.compactions]
  if (m.minutes < 0) throw new UsageError('--minus is longer than the whole run')
  if (values.join(',') === lines[index]) return ctx.note(`${step.row} stays as it is: nothing here says anything else. --finished, --minus or the figures change it`)
  ctx.set.edit(ACTUALS, (text) => text.replace(lines[index], () => values.join(',')))
}

function addActuals(ctx, step, m) {
  if (m.minutes < 0) throw new UsageError('--minus is longer than the whole run')
  const values = [step.id, step.role, m.agent, m.startedAt, m.finishedAt, m.minutes, m.tokens, m.tools, m.verdict, m.compactions]
  ctx.set.edit(ACTUALS, (text) => {
    if (text.split(/\r?\n/)[0] !== HEAD) throw new UsageError(`${ACTUALS} does not begin with "${HEAD}"`)
    if (text.includes(`${values.slice(0, 4).join(',')},`)) throw new UsageError(`${ACTUALS} has this run of ${step.row} already`)
    const eol = text.includes('\r\n') ? '\r\n' : '\n'
    return `${text.replace(/(\r?\n)*$/, '')}${eol}${values.join(',')}${eol}`
  })
  if (m.tokens === '')
    ctx.note(`no session file of agent ${m.agent} here: --tokens, --tools and --compactions take the figures from its last message`)
}

/**
 * The agents of the research worked before there was an actuals.csv: ledger.mjs kept their times, and the first command
 * here writes their lines. Without them the most expensive hours of a kickoff would be missing in every sum.
 */
export function adoptEarlier(ctx) {
  const runs = earlierRuns(ctx.events)
  if (!runs.length) return
  const lines = ctx.set.read(ACTUALS)
  const added = runs
    .filter((run) => !lines.includes(`${run.id},kickoff,${run.agent},${seconds(run.startedAt)},`))
    .map((run) => {
      const m = measure({ ...ctx, now: run.end.at, note: () => {} }, run, run.agent, {})
      addActuals({ ...ctx, note: () => {} }, { id: run.id, role: 'kickoff' }, { ...m, agent: run.agent, verdict: run.end.verdict ?? 'done' })
      return m.tokens === '' ? run.agent : null
    })
  if (!added.length) return
  const lost = added.filter(Boolean)
  ctx.note(`${added.length} runs of the research stand in ${ACTUALS} now${lost.length ? `; no session file here of ${lost.join(', ')}` : ''}`)
}

const shown = (path) => `\`${path.replace(/^research\//, '')}\``

/** Folds the rows of a finished milestone into the row of its pass; plan and reports keep the detail. */
function fold(ctx, id) {
  const { slices } = ctx.set.json(SLICES)
  const mine = slices.filter((s) => s.milestone === id).map((s) => s.id)
  dropRows(ctx.set, (row) => /^S-/.test(row.id) && mine.includes(row.id.split(' ')[0]))
  const reason = /; incomplete: .*$/.exec(findRow(ctx.set, `${id} e2e`).output)?.[0] ?? ''
  const output = `${shown(milestoneFile(id, 'report.md'))}; slices ${mine.join(', ')}${reason}`
  changeRow(ctx.set, `${id} e2e`, { depends: NONE, output })
}

/** The row at which a release waits for the owner, after the pass of its last milestone. */
const gateOf = (set, id) => ledgerRows(set).find((r) => r.id === 'GATE' && new RegExp(`\\b${id}\\b`).test(r.depends))
const isLast = (set, milestone) => endsRelease(set.json(MILESTONES).milestones, milestone)

/** A milestone with the verdict go is done; one that ends a release only once the owner has opened its gate. */
function finishMilestone(ctx, id, verdict, recordPath) {
  const { set } = ctx
  const pass = `${id} e2e`
  const { index, entry } = planEntry(set, MILESTONES, 'milestones', id)
  mustBe(MILESTONES, id, entry.status, ['testing'])
  set.edit(MILESTONES, (text) => setValue(text, ['milestones', index, 'goNoGo'], { verdict, record: recordPath }))
  if (verdict !== 'go') {
    ctx.note(`${id} stays in testing: each deferred defect becomes a fix slice (record.mjs slice <file> --for ${id}-D1)`)
    return
  }
  changeRow(set, pass, { status: 'done' })
  if (isLast(set, entry) && gateOf(set, id)?.status !== 'done') {
    const gate = { id: 'GATE', step: `Release ${entry.release}: the owner signs it`, status: 'GATE', depends: pass, agent: 'owner' }
    if (!gateOf(set, id)) addRow(set, gate, pass)
    ctx.note(
      `${id} ends ${entry.release}, so it waits at its GATE. After the owner's yes: the date into ownerSignOff.signedAt of ` +
        `${recordPath}, then record.mjs done GATE --output "<date, their words>" and record.mjs milestone ${id} --status done`,
    )
    return
  }
  setMilestone(set, id, 'done')
  if (ctx.settings.fold) fold(ctx, id)
}

/**
 * A record that says "done" while the work is not is worse than none: everything after a crash is decided from it.
 * Returns the words for the ledger when the coordinator records something incomplete on purpose, null when it is refused.
 */
function reasonFor(ctx, step, { problems, final }, given) {
  if (given === undefined) {
    if (!problems.length) return ''
    ctx.refuse(`${step.row} is not recorded, because its report or its run is not complete. Its agent finishes it:`, problems)
    return null
  }
  if (!given.trim()) throw new UsageError('--incomplete takes the reason')
  if (!problems.length) throw new UsageError(`${step.row} is complete: leave --incomplete out`)
  if (final.length)
    throw new UsageError(
      step.kind === 'milestone'
        ? `--incomplete is for a log that is not here: a milestone’s verdict needs all its evidence (${final[0]})`
        : `a PASS needs a run that is green and final: ${final[0]}`,
    )
  ctx.note(`${step.row} is recorded as incomplete; the reason stays in the ledger`)
  return `; incomplete: ${given.trim()}`
}

/**
 * What a step would leave behind that nobody opens again: a question to the owner that stands only in its report, and
 * follow-ups that landed in it. Says so and returns true. The kickoff's own steps put their questions to the owner at once.
 */
function leavesLooseEnds(ctx, step, { path, ends }) {
  if (step.role === 'kickoff') return false
  const asked = askedOnly(ctx, step.id, path)
  if (asked.length) {
    ctx.refuse(`${step.row} is not recorded, because its report asks the owner for something that no list holds (${NAMES}):`, asked)
    return true
  }
  const lost = ends ? wouldBeLost(ctx, step.id) : []
  if (lost.length) {
    ctx.refuse(`${step.row} is not recorded, because follow-ups land in ${step.id} and are still open:`, lost)
    return true
  }
  for (const line of leftToOthers(ctx, path))
    ctx.note(`its report leaves this to another slice: "${line}" (the validator who works on that one, or record.mjs followup "…" --by ${step.id} --lands <slice>)`)
  const maybe = maybeSettled(ctx, step.id, path)
  if (maybe.length)
    ctx.note(`${step.row} touches what these follow-ups are about, so they may be settled now (record.mjs followup --done): ${maybe.slice(0, MOST_HINTS).join('; ')}`)
  return false
}
const MOST_HINTS = 5

/** The owner's answer at a gate. What a release still needs after it is a command of its own. */
function doneGate(ctx, o) {
  const { step, depends } = closeGate(ctx.set, { output: o.output, ended: o.ended, today: dayOf(new Date(ctx.now)) })
  const milestone = /\bM\d+\b/.exec(depends)?.[0]
  if (o.ended) ctx.note(`the project has ended here. ${AT_THE_END}`)
  else if (milestone) ctx.note(`GATE "${step}" is open. Now record.mjs milestone ${milestone} --status done`)
  else ctx.note(`GATE "${step}" is open. Say what comes next: record.mjs next "<words>"`)
}

export function done(ctx, [id], o) {
  if (id === 'GATE') return doneGate(ctx, o)
  if (o.ended) throw new UsageError('--ended is for a gate: done GATE --ended')
  const step = stepOf(id, o.role)
  if (o.again) return measureAgain(ctx, step, o)
  const row = findRow(ctx.set, step.row)
  if (!row) throw new UsageError(`the ledger has no row "${step.row}"`)
  const result = resultOf(ctx.set, step, o.output)
  if (step.kind !== 'step') mustBe('the ledger', step.row, row.status, [...new Set(['in_progress', 'paused', result.row])])
  else if (row.status !== result.row && !canEnd(row, o.output)) throw new UsageError(`${step.row} is ${row.status}: ${HOW_TO_END}`)
  mustBeOpen(ctx, step.row)
  const run = openRun(ctx.events, step.row)
  const agent = givenAgent(o) ?? agentOf(row) ?? run?.agent
  mustBeAnother(ctx, step, agent)
  const judged = against(ctx, step, result)
  const incomplete = reasonFor(ctx, step, judged, o.incomplete)
  if (incomplete === null) return
  const ends = ['PASS', 'go'].includes(result.verdict) || (step.kind === 'step' && result.row === 'done')
  if (leavesLooseEnds(ctx, step, { path: result.path, ends })) return
  if (judged.rests) ctx.keep(id, judged.rests)
  if (agent) addActuals(ctx, step, { ...measure(ctx, run, agent, o, result.path), agent, verdict: result.verdict })
  else if (step.kind === 'slice') throw new UsageError(`${step.row} has no agent id in the ledger: add --agent <id>`)

  if (step.kind === 'slice') {
    const { entry: slice } = planEntry(ctx.set, SLICES, 'slices', id)
    mustBe(SLICES, id, slice.status, [step.role === 'implement' ? 'in_progress' : 'implemented'])
    setSlice(ctx.set, id, result.plan)
  }
  // A step that is no slice names its output from the start; there only a reason is new.
  const named = step.kind === 'step' && !isEmpty(row.output) ? row.output : result.path && shown(result.path)
  const output = o.output ?? (result.reason ? `${named}: ${result.reason}` : named)
  changeRow(ctx.set, step.row, { status: result.row, agent: agent ?? undefined, output: `${output || ''}${incomplete}` || undefined })
  if (step.kind === 'milestone') finishMilestone(ctx, id, result.verdict, result.recordPath)
  if (result.row === 'blocked' && step.kind !== 'milestone')
    ctx.note(`${step.row} is blocked${result.reason ? `: ${result.reason}` : ''}. What only the owner can do: record.mjs owner-action`)
  if (result.waiting?.length)
    ctx.note(`deferred, and no slice takes it yet: ${result.waiting.join(', ')} (record.mjs slice <file> --for <defect id>)`)
  ctx.log({ id: step.row, event: 'finish', agent })
}

// ------------------------------------------------------------------ milestone

export function milestone(ctx, [id], o) {
  const { set } = ctx
  const step = stepOf(id, 'e2e')
  if (step.kind !== 'milestone') throw new UsageError(`"${id}" is not a milestone`)
  const { entry } = planEntry(set, MILESTONES, 'milestones', id)
  if (o.status === 'in_progress') {
    mustBe(MILESTONES, id, entry.status, ['planned'])
    return setMilestone(set, id, 'in_progress')
  }
  if (o.status === 'testing') {
    if (entry.status === 'testing') throw new UsageError(`${id} is in testing already`)
    toTesting(ctx, id)
    return
  }
  if (o.status !== 'done') throw new UsageError('--status takes in_progress, testing or done')
  const { path, record } = readGoNoGo(set.root, id, o.record ?? entry.goNoGo?.record)
  const verdict = o.verdict ?? record.verdict
  if (verdict !== record.verdict) throw new UsageError(`${path} says ${record.verdict}, not ${verdict}`)
  if (verdict !== 'go') throw new UsageError(`${path} says no-go: ${id} is done only with a go`)
  if (!findRow(set, step.row)) throw new UsageError(`the ledger has no row "${step.row}": the pass has not run`)
  const gate = isLast(set, entry) && gateOf(set, id)
  if (gate) {
    if (!record.ownerSignOff?.signedAt)
      throw new UsageError(
        `${id} ends ${entry.release}, so only the owner can say done: their date goes into ownerSignOff.signedAt of ${path}`,
      )
    if (gate.status !== 'done')
      throw new UsageError(`the GATE row after ${step.row} is still open: record.mjs done GATE --output "<date, the owner's words>"`)
  }
  const open = openSlices(set, id)
  if (open.length) throw new UsageError(`${id} is not done: ${open.map((s) => `${s.id} is ${s.status}`).join(', ')}`)
  const judged = againstPass(ctx, id, { path, record })
  const incomplete = reasonFor(ctx, step, judged, o.incomplete)
  if (incomplete === null) return
  if (leavesLooseEnds(ctx, step, { path: milestoneFile(id, 'report.md'), ends: true })) return
  if (judged.rests) ctx.keep(id, judged.rests)
  if (incomplete) changeRow(set, step.row, { output: `${findRow(set, step.row).output}${incomplete}` })
  finishMilestone(ctx, id, verdict, path)
}
