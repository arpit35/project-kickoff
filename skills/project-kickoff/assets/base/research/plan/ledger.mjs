// The rows of the ledger by command, for as long as the project holds only its research:
//
//   node research/plan/ledger.mjs row R1 --step "Users and their pains" --depends K1 --output research/research_notes/users.md
//
// The delivery tools come after the owner chose the direction. From then on record.mjs keeps the ledger, together with the
// plan and the measured time, and this script only passes its commands on: they are the same, so nothing is recorded in
// two ways. Node >= 22, no dependencies.
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { UsageError, isMain, run, writeText } from './lib/cli.mjs'
import {
  AT_THE_END, HOW_TO_END, LEDGER, addGate, addRow, agentOf, canEnd, changeRow, closeGate, dayOf, findRow, firstLine, gateText, namedFile,
  openGates, readLedger, setNextStep, unfinished,
} from './lib/ledger.mjs'

const ROOT = resolve(fileURLToPath(new URL('../../', import.meta.url)))
const RECORD = 'research/delivery/tools/record.mjs'
/** When each run began and ended, in the form of record.mjs, which measures the runs of the research from it later on. */
const TIMES = 'research/delivery/logs/records/runs.jsonl'
const USAGE = `Keeps the rows of ${LEDGER}. For the coordinator.

  node research/plan/ledger.mjs row R1 --step "<words>"     adds a step, or changes the words of one
       [--depends "<ids>"] [--output <file>] [--status pending|blocked] [--after <id>]
  node research/plan/ledger.mjs start R1 --agent <id>       in_progress. No id yet? Start without it, and again with it
       [--step "<words>", --depends, --output: for a row that is not there] [--replace: another agent takes over]
  node research/plan/ledger.mjs done R1                     only when the first line of its output file says complete
       [--agent <id>] [--output "<words>"]                  a step nobody will do: --output "not needed: <why>"
  node research/plan/ledger.mjs done GATE --output "<date, the owner's own words>"     after their yes in the conversation:
       [--ended: they end the project here]                 the first gate that is still shut; --ended closes the rest too
  node research/plan/ledger.mjs row GATE --step "<words>"   one more gate, below the kickoff's last step
       [--depends "<ids>"] [--after <id>]
  node research/plan/ledger.mjs next "<words>"              the one thing to do next, for whoever opens the ledger

Once ${RECORD} is there it carries out every command. Exit 0 done, 2 refused, and then nothing was written.`

const TEXT = { type: 'string' }
const COMMANDS = {
  row: { step: TEXT, depends: TEXT, output: TEXT, status: TEXT, after: TEXT },
  start: { agent: TEXT, step: TEXT, depends: TEXT, output: TEXT, replace: { type: 'boolean' } },
  done: { agent: TEXT, output: TEXT, ended: { type: 'boolean' } },
  next: {},
}

const need = (value, what) => {
  if (!value?.trim()) throw new UsageError(`${what} is missing`)
  return value.trim()
}

/** The words after the command, checked: `{ first, values }`. */
function read(name, rest) {
  if (!Object.hasOwn(COMMANDS, name)) throw new UsageError(`"${name ?? ''}" is not a command: ${Object.keys(COMMANDS).join(', ')}`)
  let parsed
  try {
    parsed = parseArgs({ args: rest, allowPositionals: true, options: COMMANDS[name] })
  } catch (e) {
    throw new UsageError(e.message.split('\n')[0])
  }
  const { values, positionals } = parsed
  if (positionals.length > 1) throw new UsageError(`"${positionals[1]}" is one word too many: put a text in quotes`)
  if (values.agent !== undefined && !/^[A-Za-z0-9_-]{6,}$/.test(values.agent))
    throw new UsageError(`--agent takes the agent's id, such as a1b2c3d4e5f6a7b8c, not "${values.agent}"`)
  return { first: positionals[0], values }
}

function mustBeStep(id) {
  if (id === 'GATE') throw new UsageError('a gate is not started: it waits for the owner, and done GATE writes down their answer')
  if (!/^(K\d+|[RG]\d+[a-z]?)$/.test(id ?? ''))
    throw new UsageError(`"${id ?? ''}" is not a step of the research: name one like R1, G1 or K2. The others need the whole set of files`)
}

function mustBeOpen(text, id) {
  const gates = openGates(text, id)
  if (gates.length) throw new UsageError(gateText(gates))
}

/** What each command makes of the ledger's text. `note` tells what the coordinator should know besides. */
const ACTIONS = {
  row(text, id, o) {
    if (id === 'GATE') {
      if (o.output ?? o.status) throw new UsageError('a gate has only --step, --depends and --after: its output is the owner’s answer')
      return addGate(text, { ...o, step: need(o.step, '--step') })
    }
    mustBeStep(id)
    if (o.status !== undefined && !['pending', 'blocked'].includes(o.status))
      throw new UsageError('--status takes pending or blocked here: start and done set the others')
    const { after, ...fields } = o
    if (!findRow(text, id)) return addRow(text, { id, ...fields, step: need(o.step, '--step') }, after)
    if (!Object.keys(fields).length) throw new UsageError(`${id} is there already, and nothing to change was given`)
    return changeRow(text, id, fields)
  },

  start(text, id, o, note) {
    mustBeStep(id)
    const row = findRow(text, id)
    if (!row && !o.step) throw new UsageError(`the ledger has no row ${id}: say what it is with --step "<words>"`)
    const now = agentOf(row)
    if (['in_progress', 'paused'].includes(row?.status)) {
      if (now && now === o.agent) throw new UsageError(`${id} is ${row.status} with this agent already`)
      if (now && !o.replace) throw new UsageError(`${id} runs with agent ${now}: continue that one, or say --replace`)
      if (!now && !o.agent) throw new UsageError(`${id} is ${row.status} already: --agent <id> adds the agent`)
    } else if (row && !['pending', 'blocked'].includes(row.status)) throw new UsageError(`${id} is ${row.status} already`)
    const { replace: _, ...fields } = o
    const there = row ? text : addRow(text, { id, step: o.step, depends: o.depends })
    const started = changeRow(there, id, { ...fields, status: 'in_progress' })
    mustBeOpen(started, id)
    if (!o.agent && !id.startsWith('K')) note(`give ${id} its agent as soon as you have the id: the same command with --agent`)
    const count = readLedger(started).filter((r) => r.status === 'in_progress' && agentOf(r)).length
    const most = maxAgents()
    if (count > most) note(`${count} agents are in progress, more than maxAgents (${most})`)
    return started
  },

  done(text, id, { ended, ...o }, note) {
    if (id === 'GATE') {
      const { text: closed, gate } = closeGate(text, { output: o.output, ended, today: dayOf() })
      note(ended ? `the project has ended here. ${AT_THE_END}` : `GATE "${gate.step}" is open. Say what comes next: next "<words>"`)
      return closed
    }
    if (ended) throw new UsageError('--ended is for a gate: done GATE --ended')
    mustBeStep(id)
    const row = findRow(text, id)
    if (!row) throw new UsageError(`the ledger has no row ${id}`)
    mustBeOpen(text, id)
    if (!canEnd(row, o.output)) throw new UsageError(`${id} is ${row.status}: ${HOW_TO_END}`)
    const path = namedFile(ROOT, o.output ?? row.output)
    const file = path && readFileSync(join(ROOT, path), 'utf8')
    const said = path && firstLine(file, 'Status')
    if (said?.word === 'blocked') {
      note(`${id} is blocked: ${said.rest || `see ${path}`}`)
      return changeRow(text, id, { ...o, status: 'blocked' })
    }
    const why = said && unfinished(text, id, said)
    if (why) throw new UsageError(`${path} begins with "${file.split(/\r?\n/)[0].slice(0, 100)}": ${why}`)
    return changeRow(text, id, { ...o, status: 'done' })
  },

  next: (text, words) => setNextStep(text, need(words, 'the next step')),
}

/** What a command means for the time of its step: the events of the log, oldest first. */
function eventsOf(name, id, before, after) {
  const [was, is] = [before, after].map((text) => (id === 'GATE' ? undefined : findRow(text, id)))
  const event = (what, row, verdict) => ({ id, event: what, agent: agentOf(row) ?? null, ...(verdict && { verdict }) })
  if (name === 'done') return is ? [event('finish', is, is.status)] : []
  if (name !== 'start') return []
  if (!['in_progress', 'paused'].includes(was?.status)) return [event('start', is)]
  if (!agentOf(was)) return [event('agent', is)]
  return [event('finish', was, 'partial'), event('start', is)]
}

function keepTimes(events) {
  if (!events.length) return
  const file = join(ROOT, TIMES)
  mkdirSync(dirname(file), { recursive: true })
  const at = new Date().toISOString()
  appendFileSync(file, events.map((e) => `${JSON.stringify({ at, ...e, by: 'ledger' })}\n`).join(''))
}

function maxAgents() {
  try {
    return JSON.parse(readFileSync(join(ROOT, 'research/kickoff.json'), 'utf8')).maxAgents ?? 3
  } catch {
    return 3
  }
}

function main([name, ...rest]) {
  if (existsSync(join(ROOT, RECORD))) {
    const { status } = spawnSync(process.execPath, [join(ROOT, RECORD), name, ...rest].filter((a) => a !== undefined), { stdio: 'inherit' })
    return status ?? 1
  }
  const { first, values } = read(name, rest)
  const file = join(ROOT, LEDGER)
  if (!existsSync(file)) throw new UsageError(`${LEDGER} is missing`)
  const notes = []
  const before = readFileSync(file, 'utf8')
  const after = ACTIONS[name](before, first, values, (line) => notes.push(line))
  writeText(file, after)
  keepTimes(eventsOf(name, first, before, after))
  for (const line of notes) console.log(`note: ${line}`)
}

if (isMain(import.meta.url)) run('ledger', USAGE, main)
