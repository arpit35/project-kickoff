// When each agent run began, paused and went on: a small log beside the check logs, not in git. The measured
// minutes in actuals.csv come from it, so that a pause for the owner never counts as work.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const FILE = 'research/delivery/logs/records/runs.jsonl'

export function readEvents(root) {
  const file = join(root, FILE)
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8')
    .split('\n')
    .flatMap((line) => {
      try {
        return line.trim() ? [JSON.parse(line)] : []
      } catch {
        return [] // a line that a crash cut off
      }
    })
}

/** Adds one event: `{ at, id, event: 'start' | 'pause' | 'resume' | 'finish', agent }`. */
export function addEvents(root, events) {
  if (!events.length) return
  const file = join(root, FILE)
  mkdirSync(dirname(file), { recursive: true })
  appendFileSync(file, events.map((e) => `${JSON.stringify(e)}\n`).join(''))
}

/**
 * All runs of a ledger row, and the one that is still open or null: `{ startedAt, agent, pauses: [[from, to]] }`, and for
 * one that is closed `end`, its event.
 */
function runsOf(events, id) {
  const all = []
  let run = null
  for (const e of events) {
    if (e.id !== id) continue
    if (e.event === 'start') all.push((run = { startedAt: e.at, agent: e.agent ?? null, pauses: [] }))
    else if (!run) continue
    else if (e.event === 'finish') {
      run.end = e
      run = null
    } else if (e.event === 'pause' && run.pauses.at(-1)?.[1] !== null) run.pauses.push([e.at, null])
    else if (e.event === 'resume' && run.pauses.at(-1)?.[1] === null) run.pauses.at(-1)[1] = e.at
    if (run && e.agent && !run.agent) run.agent = e.agent
  }
  return { all, open: run }
}

/** The last run of a ledger row that is not closed yet, or null. */
export const openRun = (events, id) => runsOf(events, id).open

/** The finished runs of the research, whose times plan/ledger.mjs kept before the tools were here, with their step. */
export const earlierRuns = (events) =>
  [...new Set(events.filter((e) => e.by === 'ledger').map((e) => e.id))].flatMap((id) =>
    runsOf(events, id).all.filter((run) => run.agent && run.end?.by === 'ledger').map((run) => ({ id, ...run })),
  )

/** The run that began at this time, to the second, as actuals.csv has it; or null. */
export const runFrom = (events, id, startedAt) =>
  runsOf(events, id).all.findLast((run) => Math.floor(Date.parse(run.startedAt) / 1000) === Math.floor(Date.parse(startedAt) / 1000)) ?? null

/** The minutes between two times, without the pauses and without `minus` more; one decimal. */
export function workedMinutes({ startedAt, finishedAt, pauses = [], minus = 0 }) {
  const [start, end] = [Date.parse(startedAt), Date.parse(finishedAt)]
  const paused = pauses.reduce((sum, [from, to]) => {
    const length = Math.min(end, to ? Date.parse(to) : end) - Math.max(start, Date.parse(from))
    return sum + Math.max(0, length)
  }, 0)
  return Math.round((end - start - paused) / 6_000 - minus * 10) / 10
}
