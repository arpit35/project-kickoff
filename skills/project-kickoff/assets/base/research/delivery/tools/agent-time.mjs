#!/usr/bin/env node
// Where an agent's time went, from the session files Claude Code keeps on this machine. Measure before you
// change the process: the talk is usually about thinking or searching, the time usually goes into test runs.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

import { runAsProgram } from './lib/cli.mjs'
import { readParts } from './lib/config.mjs'
import { openRun, readEvents } from './lib/records/runs.mjs'
import { asOwnError, readSettings } from './lib/records/settings.mjs'
import { IDLE, findTranscript, kindsOf, readTranscript, timeByKind, timeline, usageOf } from './lib/records/transcript.mjs'
import { ROOT, UsageError } from './lib/repo.mjs'

const HELP = `node research/delivery/tools/agent-time.mjs <agent id>… [--timeline] [--json]
node research/delivery/tools/agent-time.mjs --slice S-001 | --all [--json] [--silent <minutes>]

  <agent id>    one or more agents, by the id in the ledger or in actuals.csv
  --slice <id>  every run of a slice, a milestone or a tooling step in actuals.csv, over exactly its measured time
  --all         every run in actuals.csv, added up by kind of work
  --timeline    one line for each thing the agent did, with FAILED where it failed
  --json        the figures as JSON
  --silent <n>  a silence longer than this many minutes is nobody's work; without it, verify.watch.silentMinutes

For the coordinator. Building agents never see time figures. Exit 0, or 2 for wrong use.`

const ACTUALS = 'research/delivery/actuals.csv'

/** The runs of actuals.csv: `[{ id, role, agent, from, to, minutes }]`. */
export function readActuals(root) {
  const file = join(root, ACTUALS)
  if (!existsSync(file)) return []
  const [head = '', ...lines] = readFileSync(file, 'utf8').split(/\r?\n/)
  const names = head.split(',')
  return lines.filter(Boolean).map((line) => {
    const row = Object.fromEntries(line.split(',').map((value, i) => [names[i], value]))
    const { slice: id, role, agentId: agent, startedAt: from, finishedAt: to } = row
    return { id, role, agent, from, to, minutes: Number(row.durationMin) }
  })
}

/** One run with its figures, or null when its session file is not on this machine. */
function measure(run, base, how) {
  const file = findTranscript(run.agent, { base })
  if (!file) return null
  const events = readTranscript(file)
  const usage = usageOf(events, run)
  return usage && { ...run, ...usage, spent: timeByKind(events, { ...run, ...how }), events }
}

const minutes = (ms) => Math.round(ms / 60_000)
const thousands = (n) => `${Math.round(n / 1000)}k`

export function shares(spent) {
  const total = Object.values(spent).reduce((a, b) => a + b, 0)
  return Object.entries(spent)
    .sort((a, b) => b[1] - a[1])
    .filter(([, ms]) => ms >= 30_000)
    .map(([kind, ms]) => `  ${String(minutes(ms)).padStart(5)} min ${String(Math.round((ms / total) * 100)).padStart(3)}%  ${kind}`)
}

function describe(run) {
  const name = [run.id, run.role].filter(Boolean).join(' ')
  return [
    `${name ? `${name}, ` : ''}agent ${run.agent}: ${run.startedAt} to ${run.finishedAt}`,
    `  ${run.toolUses} tool uses, ${run.compactions} compactions, context ${thousands(run.tokens)} at the end, ${thousands(run.largest)} at most`,
    ...shares(run.spent),
  ]
}

export function main(argv, { root = ROOT, base, say = console.log } = {}) {
  let parsed
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        slice: { type: 'string' },
        all: { type: 'boolean' },
        timeline: { type: 'boolean' },
        json: { type: 'boolean' },
        silent: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    })
  } catch (e) {
    throw new UsageError(e.message.split('\n')[0])
  }
  const { values, positionals } = parsed
  if (values.help) {
    say(HELP)
    return 0
  }
  if (Boolean(values.slice) + Boolean(values.all) + Boolean(positionals.length) !== 1)
    throw new UsageError('name one or more agent ids, or --slice <id>, or --all')
  if (values.silent !== undefined && !(Number(values.silent) > 0)) throw new UsageError('--silent takes minutes')
  const settings = asOwnError(UsageError, () => readSettings(root))
  const steps = [...settings.steps, ...readParts(root).flatMap(({ data }) => data?.steps ?? [])]
  const how = { silentMs: values.silent ? Number(values.silent) * 60_000 : settings.silentMs, kinds: kindsOf(steps) }
  const actuals = readActuals(root)
  const events = readEvents(root)
  const wanted = positionals.length
    ? positionals.map((agent) => {
        const open = [...new Set(events.map((e) => e.id))].find((id) => openRun(events, id)?.agent === agent)
        return { id: open ?? actuals.find((r) => r.agent === agent)?.id ?? '', role: '', agent, skip: open ? openRun(events, open).pauses : [] }
      })
    : actuals.filter((r) => values.all || r.id === values.slice)
  if (!wanted.length) throw new UsageError(`${ACTUALS} has no run ${values.slice ? `of ${values.slice}` : 'yet'}`)
  const runs = wanted.map((run) => ({ run, found: measure(run, base, how) }))
  const missing = runs.filter((r) => !r.found).map((r) => r.run.agent)
  const found = runs.flatMap((r) => (r.found ? [r.found] : []))
  if (values.json) {
    say(JSON.stringify({ runs: found.map(({ events: _, ...rest }) => rest), missing }, null, 2))
    return 0
  }
  for (const run of values.all ? [] : found) {
    for (const line of describe(run)) say(line)
    if (values.timeline)
      for (const step of timeline(run.events, run))
        say(`  ${new Date(step.at).toISOString().slice(11, 19)} ${step.failed ? 'FAILED ' : ''}${step.text}`)
  }
  if (found.length > 1) {
    const sum = {}
    for (const run of found) for (const [kind, ms] of Object.entries(run.spent)) sum[kind] = (sum[kind] ?? 0) + ms
    say(`${found.length} runs together:`)
    for (const line of shares(sum)) say(line)
    if (sum[IDLE]) say(`  "${IDLE}" is time nobody recorded as a pause: a limit, a restart, or an agent that waited for you.`)
  }
  if (missing.length) say(`no session file on this machine for ${missing.join(', ')}`)
  return found.length ? 0 : 2
}

runAsProgram(import.meta.url, 'agent-time', main)
