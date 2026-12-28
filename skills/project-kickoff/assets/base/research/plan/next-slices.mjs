// Which slices are ready, and which of them may run at the same time? For the coordinator;
// delivery-process.md sections 3 and 18.
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

import { waitingProofs } from '../delivery/tools/lib/proofs.mjs'
import { UsageError, count, isMain, readArgs, readText, run } from './lib/cli.mjs'
import { buildingGates, gateText } from './lib/ledger.mjs'
import { CLOSED_SLICE, actualRuns, byId, inPlanOrder, loadSoundPlan } from './lib/plan.mjs'
import { refusedBriefs, refusedInWords } from './lib/split-rules.mjs'
import { conflict } from './lib/write-sets.mjs'
import { calibrate } from './context-budget.mjs'

const USAGE = `Usage: node research/plan/next-slices.mjs [--lanes N] [--json]

Prints the slices of the current milestone that are ready (everything they depend on is validated),
the ones that most others wait for first, and the largest group that may run at once:
write sets that do not overlap, shared code alone, at most one database migration. In "paired" lanes the next
slice starts from the commit of the one being validated, so it may depend on that one and share its files. A slice
with a branch slice/s-... on a remote is held by somebody and not ready; it asks no network, so fetch first. Nothing
may start while a gate of the kickoff is not open, or while a milestone's pass runs. Where a project has checkpoints
turned on (verify.checkpointEvery, 0 is off), one line counts the slices to the next, and none starts while it is due.
A slice whose brief make-brief.mjs would refuse is named long before its turn. Once slices were measured it also says
when the figures of context-budget.mjs do not fit this project.

  --lanes N      how many slices at once, those in work included; without it the "lanes" setting of
                 delivery.config.json decides: single 1; paired 1, and a second beside a validator;
                 parallel maxAgents
  --json         one JSON object instead of text
  --root <dir>   another project folder

Exit code: 0, 2 wrong use.`

const IN_WORK = ['in_progress', 'implemented']
/** Beyond this many ready slices only the first ones are combined; nobody runs that many lanes. */
const MOST = 20

/**
 * Everything the coordinator needs to decide what starts next. `taken`: the slices that somebody holds on a remote,
 * `[{ id, branch, author }]`. They keep what they write, but use no lane of this computer.
 */
export function nextSlices(plan, wanted, taken = []) {
  const lanes = wanted ?? lanesOf(plan.config)
  const paired = wanted === undefined && plan.config.lanes === 'paired'
  const shut = buildingGates(plan)
  const gates = shut.map((row) => row.step)
  const slices = byId(plan.slices)
  const settings = plan.config.plan
  const milestone = plan.milestones.find((m) => m.status !== 'done') ?? null
  if (!milestone) {
    const advice = plan.milestones.length
      ? 'Every milestone is done. How the next release is planned: research/plan/prompts/_shared.md'
      : 'The plan has no milestones yet.'
    return { milestone: null, gates, lanes, inWork: [], ready: [], group: [], leftOut: [], advice }
  }

  const mine = inPlanOrder(plan).filter((s) => s.milestone === milestone.id)
  const inWork = plan.slices.filter((s) => IN_WORK.includes(s.status))
  const isOpen = (s) => !CLOSED_SLICE.includes(s.status)
  const held = plan.slices.filter((s) => isOpen(s) && !inWork.includes(s) && taken.some(({ id }) => id === s.id))
  // In pairs the lane begins at the commit of the slice being validated, so nothing of that one is missing there.
  const lead = paired ? (inWork.find((s) => s.status === 'implemented') ?? null) : null
  const waiters = waitersOf(plan)
  const leftOut = []
  const ready = []
  for (const slice of mine) {
    if (!isOpen(slice) || inWork.includes(slice)) continue
    if (held.includes(slice)) {
      const { branch, author } = taken.find(({ id }) => id === slice.id)
      leftOut.push({ id: slice.id, reason: `taken: ${branch}, ${author}` })
      continue
    }
    if (slice.status !== 'planned') {
      leftOut.push({ id: slice.id, reason: `is ${slice.status}` })
      continue
    }
    const missing = (slice.dependsOn ?? []).filter((id) => id !== lead?.id && slices.get(id)?.status !== 'validated')
    if (missing.length)
      leftOut.push({ id: slice.id, reason: `waits for ${missing.map((id) => `${id} (${slices.get(id)?.status})`).join(', ')}` })
    else ready.push(slice)
  }
  ready.sort((a, b) => waiters.get(b.id) - waiters.get(a.id)) // stable: plan order among equals

  const passRuns = milestone.status === 'testing' && !milestone.goNoGo?.verdict
  const counted = !passRuns && mine.some(isOpen) ? checkpointOf(plan, milestone) : null
  const checkpoint = ready.length ? counted?.due : null
  const hold = gates.length
    ? 'waits for the owner'
    : passRuns
      ? `waits for the pass of ${milestone.id}`
      : checkpoint && `waits for the checkpoint of ${milestone.id}`
  const building = inWork.some((s) => s.status === 'in_progress')
  const most = !paired ? lanes : building ? 0 : inWork.length ? lanes : 1
  const free = hold ? 0 : Math.max(0, most - inWork.length)
  const fits = []
  for (const slice of ready) {
    const other = [...inWork, ...held].find((s) => s !== lead && conflict(slice, s, settings))
    if (other) leftOut.push({ id: slice.id, reason: `${conflict(slice, other, settings)}; ${other.id} is in work` })
    else fits.push(slice)
  }
  const group = largestGroup(fits.slice(0, MOST), free, settings)
  for (const slice of fits)
    if (!group.includes(slice)) leftOut.push({ id: slice.id, reason: hold ?? whyNot(slice, group, free, settings) })

  const brief = (s) => ({ id: s.id, title: s.title, waiting: waiters.get(s.id), sharedCode: Boolean(s.sharedCode) })
  return {
    milestone: { id: milestone.id, title: milestone.title },
    gates,
    lanes,
    inWork: inWork.map((s) => ({ id: s.id, title: s.title, status: s.status })),
    ready: hold ? [] : ready.map(brief), // then they stand in leftOut, with the reason
    group: group.map((s) => s.id),
    leftOut,
    chain: longestChain(mine.filter(isOpen)),
    open: mine.filter(isOpen).length,
    checkpoint: counted?.line ?? null,
    refused: refusedBriefs(plan),
    advice: gates.length
      ? gateText(shut)
      : advise({ milestone, passRuns, checkpoint, mine, inWork, held, group, ready, lanes, paired, lead, setting: plan.config.lanes }),
  }
}

/**
 * Where a project has turned checkpoints on, everything is tested once after every few validated slices. How far the next
 * one is, and why it is `due` now; null without checkpoints: then the milestone's pass is the first to run everything. A
 * checkpoint without its log here counts as none: the log is on the computer that ran it.
 */
function checkpointOf(plan, { id, sliceIds }) {
  const every = plan.config.verify.checkpointEvery
  if (!every) return null
  const text = readText(join(plan.root, 'research', 'delivery', 'logs', id, 'summary-checkpoint.json'))
  const last = text && JSON.parse(text)
  const command = `node research/delivery/tools/verify.mjs --slice ${id} --checkpoint`
  if (last && !last.final)
    return {
      line: `checkpoint: the last one of ${id} is not green`,
      due: `The last checkpoint of ${id} is not green. Mend what failed first, then: ${command} --after-fix`,
    }
  const isIn = (slice) => slice.status === 'validated' && sliceIds?.includes(slice.id)
  const since = new Set(actualRuns(plan.root).filter((r) => r.role === 'validate' && Date.parse(r.finishedAt) > Date.parse(last?.startedAt)).map((r) => r.slice))
  const fresh = plan.slices.filter((s) => isIn(s) && (!last || since.has(s.id))).length
  const proofs = waitingProofs(plan.root).length
  const prove = proofs ? `\n  node research/delivery/tools/prove.mjs --slice ${id} --waiting  (${count(proofs, 'repaired test')} ${proofs > 1 ? 'wait' : 'waits'} for the long proof)` : ''
  return {
    line: `checkpoint: ${count(fresh, 'slice')} of ${id} validated since ${last ? 'the last one' : 'it began'}, one is due after every ${every}`,
    due:
      fresh < every
        ? null
        : `The checkpoint of ${id} is due: ${count(fresh, 'slice')} validated without one. When no agent works, before the next one starts:\n  ${command}${prove}`,
  }
}

export const lanesOf = ({ lanes, maxAgents }) => ({ single: 1, paired: Math.min(2, maxAgents) })[lanes] ?? maxAgents

/** How many slices wait for each one, directly or through others. */
function waitersOf(plan) {
  const direct = new Map(plan.slices.map((s) => [s.id, []]))
  for (const s of plan.slices) for (const dep of s.dependsOn ?? []) direct.get(dep)?.push(s.id)
  const count = (id) => {
    const seen = new Set()
    const visit = (from) => {
      for (const next of direct.get(from))
        if (!seen.has(next)) {
          seen.add(next)
          visit(next)
        }
    }
    visit(id)
    return seen.size
  }
  return new Map(plan.slices.map((s) => [s.id, count(s.id)]))
}

const longest = (lists) => lists.reduce((best, each) => (each.length > best.length ? each : best), [])

/** The ids of the longest row of slices in which each one waits for the one before: the rounds it takes at least. */
function longestChain(slices) {
  const open = byId(slices)
  const found = new Map()
  const endingAt = ({ id, dependsOn = [] }) => {
    if (!found.has(id)) {
      found.set(id, []) // a circle, which a sound plan never has, ends here
      found.set(id, [...longest(dependsOn.filter((other) => open.has(other)).map((other) => endingAt(open.get(other)))), id])
    }
    return found.get(id)
  }
  return longest(slices.map(endingAt))
}

/**
 * The largest set without a conflict, of at most `size` slices. The first slice is always in it, because
 * most others wait for it: a bigger group without it would only make everything after it wait longer.
 */
export function largestGroup(slices, size, settings) {
  if (size < 1 || !slices.length) return []
  let best = [slices[0]]
  const grow = (group, from) => {
    if (group.length > best.length) best = group
    if (best.length === size) return
    for (let i = from; i < slices.length; i++)
      if (group.every((other) => !conflict(slices[i], other, settings))) grow([...group, slices[i]], i + 1)
  }
  if (size > 1) grow(best, 1)
  return best
}

function whyNot(slice, group, free, settings) {
  if (!free) return 'no lane is free'
  const reason = group.map((other) => conflict(slice, other, settings)).find(Boolean)
  return reason ?? 'fits, but no lane is left'
}

/** What comes after the last slice of a milestone. */
function adviseMilestone({ id, goNoGo }) {
  const close = `node research/delivery/tools/record.mjs milestone ${id} --status done`
  if (goNoGo?.verdict === 'go') return `${id} waits for the owner at its GATE. When it is signed: ${close}`
  if (goNoGo?.verdict)
    return [
      `The pass of ${id} said no-go. A deferred defect without a fix slice gets one: node research/delivery/tools/record.mjs slice <file.json> --for ${id}-D1`,
      `When all are validated, run once more what failed: node research/delivery/tools/verify.mjs --slice ${id} --full --after-fix (before a release everything: without --after-fix)`,
      `Then that run, the evidence and the verdict go into research/delivery/milestones/${id}/gonogo.json, and: ${close}`,
    ].join('\n')
  return `Every slice of ${id} is closed. Next is its milestone pass, alone: node research/plan/make-milestone-brief.mjs ${id}`
}

function advise({ milestone, passRuns, checkpoint, mine, inWork, held, group, ready, lanes, paired, lead, setting }) {
  if (passRuns) return `The pass of ${milestone.id} is running, and nothing starts beside it.`
  if (mine.length && mine.every((s) => CLOSED_SLICE.includes(s.status))) return adviseMilestone(milestone)
  const building = inWork.filter((s) => s.status === 'in_progress').map((s) => s.id)
  if (paired && building.length) return `${building.join(' and ')} is in work: the next slice starts when it goes to its validator.`
  if (checkpoint && !building.length) return checkpoint
  if (building.length && group.length)
    return `${building.join(' and ')} still in work: open the next lanes when every agent of this round has handed back.`
  if (group.length && (group.length > 1 || (lanes > 1 && inWork.length)))
    return [
      setting === 'single' && 'Worktrees need "lanes": "paired" or "parallel" in research/delivery/delivery.config.json.',
      lead && `${group[0].id} starts from the commit of ${lead.id}, whose validation is pending: commit ${lead.id} first.`,
      'Each of them gets its own worktree:',
      ...group.flatMap((s) => [
        `  node research/delivery/tools/worktree.mjs open ${s.id}`,
        `  node research/plan/make-brief.mjs ${s.id} --worktree`,
      ]),
    ]
      .filter(Boolean)
      .join('\n')
  if (group.length)
    return `Next: node research/plan/make-brief.mjs ${group[0].id}${paired ? '\nThe next one can start in a worktree when this one goes to its validator.' : ''}`
  const names = (some) => some.map((s) => s.id).join(' and ')
  if (inWork.length || (held.length && ready.length)) return `Nothing can start beside ${names([...inWork, ...held])}.`
  if (held.length) return `Nothing is free in ${milestone.id}: ${names(held)} ${held.length > 1 ? 'are' : 'is'} taken.`
  return ready.length ? 'No lane is free.' : `Nothing is ready in ${milestone.id}: look at the blocked slices first.`
}

/** The branches slice/s-... that git saw on a remote when it last fetched, except the one that is checked out here. */
function takenOnRemotes(root) {
  const git = (...args) => {
    const { status, stdout } = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', windowsHide: true })
    return status === 0 ? stdout.trim() : ''
  }
  const own = git('symbolic-ref', '--short', 'HEAD')
  return git('for-each-ref', '--format=%(refname:lstrip=2)%09%(authorname)', 'refs/remotes/*/slice/*')
    .split('\n')
    .map((line) => /^([^/]+\/(slice\/(s-\d{3,})))\t(.*)$/i.exec(line.trim()))
    .filter((found) => found && found[2] !== own)
    .map(([, branch, , id, author]) => ({ id: id.toUpperCase(), branch, author }))
}

function print(result) {
  if (!result.milestone) return console.log(result.advice)
  const line = (id, text) => console.log(`  ${id}  ${text}`)
  console.log(`${result.milestone.id} ${result.milestone.title}, ${result.lanes} at once`)
  if (result.inWork.length) console.log('In work')
  for (const s of result.inWork) line(s.id, `${s.title} (${s.status})`)
  console.log(`Ready${result.ready.length ? '' : ': none'}`)
  for (const s of result.ready)
    line(s.id, `${s.title}${s.waiting ? ` (${s.waiting} wait for it)` : ''}${s.sharedCode ? ' [shared code]' : ''}`)
  if (result.group.length) console.log(`May start together: ${result.group.join(', ')}`)
  if (result.leftOut.length) console.log('Not now')
  for (const s of result.leftOut) line(s.id, s.reason)
  const { chain, open } = result
  if (chain.length > 1)
    console.log(`Longest chain: ${chain.join(', ')} (${chain.length} of ${open} open slices, so ${chain.length} rounds at least)`)
  if (result.checkpoint) console.log(result.checkpoint)
  if (result.refused.length) console.log(refusedInWords(result.refused))
  console.log(result.advice)
  if (result.sizes) console.log(result.sizes)
}

function main(argv) {
  const { root, lanes, json } = readArgs(argv, { options: { lanes: { type: 'string' }, json: { type: 'boolean' } } })
  if (lanes !== undefined && !/^[1-9]\d?$/.test(lanes)) throw new UsageError(`--lanes takes a whole number from 1, not "${lanes}"`)
  const plan = loadSoundPlan(root)
  const sizes = plan.slices.some((s) => s.status === 'planned') ? calibrate(plan) : null
  const result = { ...nextSlices(plan, lanes ? Number(lanes) : undefined, takenOnRemotes(root)), sizes }
  if (json) console.log(JSON.stringify(result, null, 2))
  else print(result)
}

if (isMain(import.meta.url)) await run('next-slices', USAGE, main)
