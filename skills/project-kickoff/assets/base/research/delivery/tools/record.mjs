#!/usr/bin/env node
// The coordinator's bookkeeping in one command. A step that starts or ends touches the ledger, the plan and
// actuals.csv; written by hand each time, one of them is forgotten or a row is broken, and after a crash everything
// is decided from these files. It changes record files only, and never git.
import { randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parseArgs } from 'node:util'

import { runAsProgram } from './lib/cli.mjs'
import { keepRun, parse } from './lib/evidence.mjs'
import { matcher } from './lib/globs.mjs'
import { describeOwner, lockOwner, waitingRuns } from './lib/lock.mjs'
import { after, buildPages } from './lib/records/after.mjs'
import { ChangeSet } from './lib/records/change-set.mjs'
import { decision, followup, next, ownerAction, row, slice } from './lib/records/lists.mjs'
import { addEvents, readEvents } from './lib/records/runs.mjs'
import { asOwnError, mustBeWhole, readSettings } from './lib/records/settings.mjs'
import { adoptEarlier, done, milestone, pause, resume, start } from './lib/records/steps.mjs'
import { ROOT, UsageError, isWorktree, trueCase } from './lib/repo.mjs'
import { alive } from './lib/spawn.mjs'

const HELP = `node research/delivery/tools/record.mjs <command> … [--dry-run] [--later]

Steps (S-001 with --role implement or validate; M0; T1; R1 …)
  start S-001 --role implement --agent <id>     ledger row and plan to in_progress, the start time; adds missing rows
        [--step "<words>"] [--depends "<ids>"] [--replace: another agent takes over from one that is lost]
  pause [S-001 …]    resume [S-001 …]           the running agents, or the named ones; pauses are not measured
  done  S-001 --role implement                  reads the report and its run, then writes ledger, plan and actuals.csv;
                                                what is incomplete is refused, except with --incomplete "<reason>"
        [--tokens N --tools N --compactions N]  otherwise read from the agent's session on this machine
        [--started <time>] [--finished <time>] [--minus <minutes>] [--output "<words>"]
        --again: the line in actuals.csv is wrong; measures that run once more and changes nothing else
        Refused too while its report asks the owner for something that stands in no list, or a follow-up that lands in
        the step is still open; the command that puts it right is shown with it
        a step (T1, P2 …) that nobody will do:  --output "not needed: <why>"
  done  GATE --output "<date, the owner's words>"      after their yes in the conversation: the first gate that is shut
        [--ended: they end the project there, before anything is built; closes the rest too]
  milestone M0 --status in_progress|testing|done        done: after a repaired no-go, or when the owner has signed
        [--verdict go --record <path>] [--incomplete "<reason>": the log of its run is not on this machine]

Lists
  followup "<item>" --by S-001 --lands S-004 | --move "<first words>" --lands S-005 | --done "<first words>" | --list S-004
  decision "<D01 or a title>" --why "<text>" [--status default|approved|overridden --answer "<the owner's words>"]
  owner-action "<action>" --unblocks "<text>" --when "<heading>" | --move "<first words>" --when "<heading>" | --done "<first words>"
                     --when: the heading of owner-actions.md it stands under, which says when it is needed; not asked
                     for when the file has one list
  row GATE --step "<words>" [--depends "<ids>"] [--after "<row id>"]    one more gate, below the kickoff's last step
  row T1 --step "<words>" [--status pending|blocked] [--depends "<ids>"] [--output "<words>"] [--after "<row id>"]
  next "<words>"     the one thing to do next, with its command, in the first section of the ledger
  slice <file.json> [--after S-003] [--for S-001-R1-2]      a new slice, with the next free id when it has none; the
                     file has the fields of slices.json, and what is missing is named; --for links a deferred defect

Afterwards
  after              records.format, context-budget, build-roadmap and check-records, then what is ready to commit
                     and a subject for it
  apply              carries out what was put aside with --later

  --dry-run          shows the change and writes nothing
  --later            puts the command aside, with the time of now, while a check runs in this tree
  --at <time>        when it happened, if not now (ISO, for example 2030-01-31T09:30:00Z)

For the coordinator, in the main tree. A change of the plan's state builds its pages again. Exit 0 done, 1 a report, a
slice or a check is not complete, 2 refused. After 1 and 2 nothing was recorded.`

const TEXT = { type: 'string' }
const FLAG = { type: 'boolean' }
const COMMANDS = {
  start: { run: start, options: { role: TEXT, agent: TEXT, step: TEXT, depends: TEXT, output: TEXT, replace: FLAG }, takes: 1 },
  pause: { run: pause, options: {}, takes: Infinity },
  resume: { run: resume, options: {}, takes: Infinity },
  done: {
    run: done,
    options: {
      ...Object.fromEntries(
        ['role', 'agent', 'tokens', 'tools', 'compactions', 'started', 'finished', 'minus', 'output', 'incomplete'].map((name) => [name, TEXT]),
      ),
      ended: FLAG,
      again: FLAG,
    },
    takes: 1,
  },
  milestone: { run: milestone, options: { status: TEXT, verdict: TEXT, record: TEXT, incomplete: TEXT }, takes: 1 },
  followup: { run: followup, options: { by: TEXT, lands: TEXT, done: TEXT, move: TEXT, list: TEXT }, takes: 1 },
  decision: { run: decision, options: { why: TEXT, status: TEXT, answer: TEXT }, takes: 1 },
  'owner-action': { run: ownerAction, options: { unblocks: TEXT, when: TEXT, move: TEXT, done: TEXT }, takes: 1 },
  next: { run: next, options: {}, takes: 1 },
  row: { run: row, options: { role: TEXT, step: TEXT, status: TEXT, depends: TEXT, output: TEXT, after: TEXT }, takes: 1 },
  slice: { run: slice, options: { after: TEXT, for: TEXT }, takes: 1 },
  after: { run: after, options: {}, takes: 0 },
}
/** How much of what is missing is shown. */
const MOST_LINES = 15
const PLAN = 'research/plan/'
/** Commands put aside, one a line: `{ id, argv }`, and `{ applied: id }` once it was carried out. Lines are only ever added. */
const LATER = 'research/delivery/logs/records/later.jsonl'

function readCommand(argv) {
  const [name, ...rest] = argv
  const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : null
  if (!command) throw new UsageError(`"${name ?? ''}" is not a command: ${Object.keys(COMMANDS).join(', ')}, apply`)
  const common = { 'dry-run': FLAG, later: FLAG, at: TEXT }
  let parsed
  try {
    parsed = parseArgs({ args: rest, allowPositionals: true, options: { ...common, ...command.options } })
  } catch (e) {
    throw new UsageError(e.message.split('\n')[0])
  }
  const { values, positionals } = parsed
  if (positionals.length > command.takes) throw new UsageError(`"${positionals[command.takes]}" is one word too many: put a text in quotes`)
  for (const key of ['tokens', 'tools', 'compactions'])
    if (values[key] !== undefined && !/^\d+$/.test(values[key])) throw new UsageError(`--${key} takes a whole number`)
  if (values.minus !== undefined && !/^\d+(\.\d+)?$/.test(values.minus)) throw new UsageError('--minus takes minutes')
  for (const key of ['at', 'started', 'finished']) {
    if (values[key] === undefined) continue
    if (!/^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:\d\d)$/.test(values[key]) || Number.isNaN(Date.parse(values[key])))
      throw new UsageError(`--${key} takes a time like 2030-01-31T09:30:00Z`)
    values[key] = new Date(values[key]).toISOString()
  }
  return { name, command, values, positionals }
}

/**
 * The run of verify.mjs that works or waits in this tree right now and would see these files change, or null. It compares
 * the tree before and after; what `verify.records` lists is not part of that. A measurement or a proof reads no plan.
 */
function runningCheck(root, paths, { runRecords }) {
  const isRecord = matcher(runRecords)
  if (paths.every(isRecord)) return null
  try {
    const isCheck = (run) => run?.comparesTree && alive(run.pid) && trueCase(run.tree) === trueCase(root)
    return [lockOwner(root), ...waitingRuns(root)].find(isCheck) ?? null
  } catch {
    return null // no git here, so no lock either
  }
}

function execute(argv, { root, now, claudeDir, say, warn }) {
  const { name, command, values, positionals } = readCommand(argv)
  if (values.later) {
    if (name === 'after') throw new UsageError('"after" cannot be put aside')
    if (values['dry-run']) throw new UsageError('--dry-run and --later are used one at a time')
    const args = argv.filter((a) => a !== '--later')
    addLater(root, { id: randomUUID(), argv: values.at ? args : [...args, '--at', now] })
    say(`put aside: ${[name, ...positionals].join(' ')}. "record.mjs apply" carries it out when the check has ended`)
    return 0
  }
  const settings = readSettings(root)
  const set = new ChangeSet(root)
  const [happened, notes, rests] = [[], [], []]
  const at = values.at ?? now
  // Told only once nothing can refuse the command any more: before that, a note would speak of what did not happen.
  const tell = () => notes.splice(0).forEach((line) => warn(`note: ${line}`))
  const ctx = {
    set, say, claudeDir, settings,
    now: at,
    events: readEvents(root),
    note: (line) => notes.push(line),
    log: (event) => happened.push({ at, ...event }),
    keep: (id, name) => rests.push([id, name]),
    refuse: (what, lines) => (ctx.refused = { what, lines }),
  }
  if (name === 'after') {
    const busy = runningCheck(root, [`${PLAN}roadmap.json`], settings)
    if (busy) throw new UsageError(`${describeOwner(busy)} is checking this tree: wait for its end`)
    const code = after(ctx)
    tell()
    return code
  }
  adoptEarlier(ctx)
  command.run(ctx, positionals, values)
  if (ctx.refused) {
    const { what, lines } = ctx.refused
    warn(`record: ${what}`)
    for (const line of lines.slice(0, MOST_LINES)) warn(`  ${line}`)
    if (lines.length > MOST_LINES) warn(`  … ${lines.length - MOST_LINES} more`)
    return 1
  }
  for (const line of set.diff()) say(line)
  if (values['dry-run']) {
    tell()
    say('dry run: nothing was written')
    return 0
  }
  const isPlan = set.changed.some((path) => path.startsWith(PLAN))
  const busy = runningCheck(root, isPlan ? [...set.changed, `${PLAN}roadmap.json`] : set.changed, settings)
  if (busy) throw new UsageError(`${describeOwner(busy)} is checking this tree, and a change now would spoil its result: add --later`)
  const written = set.commit()
  addEvents(root, happened)
  for (const [id, name] of rests) keep(root, id, name, warn)
  if (written.length) say(`written: ${written.join(', ')}`)
  tell()
  const why = isPlan ? buildPages(root) : null
  if (why) warn(`note: the pages of the plan were not built again (${why}): put that right, then record.mjs after`)
  return 0
}

/** Keeps the evidence of a verdict that is recorded by now: a full disk or a locked file does not take that back. */
function keep(root, id, name, warn) {
  try {
    keepRun(root, id, name)
  } catch (e) {
    warn(`note: the run behind ${id} could not be copied (${e.message}): its next run will take the place of these logs`)
  }
}

function addLater(root, line) {
  const file = join(root, LATER)
  mkdirSync(dirname(file), { recursive: true })
  appendFileSync(file, `${JSON.stringify(line)}\n`)
}

/** The commands that still wait, oldest first. */
function waitingIn(root) {
  const file = join(root, LATER)
  const lines = (existsSync(file) ? readFileSync(file, 'utf8') : '').split('\n').filter(Boolean).map((line, i) => {
    const read = parse(line)
    if (!read) throw new UsageError(`line ${i + 1} of ${LATER} cannot be read: correct or delete it`)
    return read
  })
  const applied = new Set(lines.map((line) => line.applied))
  return lines.filter((line) => line.argv && !applied.has(line.id))
}

/**
 * Carries out what was put aside, oldest first. The first one that is refused stays, with all after it. The list is read
 * again each time, because another session may put something aside meanwhile.
 */
function applyLater(io) {
  let waiting = waitingIn(io.root)
  if (!waiting.length) io.say('nothing was put aside')
  for (; waiting.length; waiting = waitingIn(io.root)) {
    const [{ id, argv }] = waiting
    io.say(`> ${argv.join(' ')}`)
    try {
      const code = asOwnError(UsageError, () => execute(argv, io))
      if (code) {
        io.warn(`record: still put aside: ${waiting.length}`)
        return code
      }
    } catch (e) {
      if (e instanceof UsageError) e.message += ` (still put aside: ${waiting.length}, one a line in ${LATER}; correct or delete the line)`
      throw e
    }
    addLater(io.root, { applied: id })
  }
  return 0
}

export function main(argv, { root = ROOT, now = new Date().toISOString(), claudeDir, say = console.log, warn = console.error } = {}) {
  const io = { root, now, claudeDir, say, warn }
  if (!argv.length || argv.includes('--help') || argv.includes('-h')) {
    say(HELP)
    return argv.length ? 0 : 2
  }
  mustBeWhole(root)
  return asOwnError(UsageError, () => {
    if (argv[0] !== 'apply') return execute(argv, io)
    if (argv.length > 1) throw new UsageError('apply takes nothing after it')
    return applyLater(io)
  })
}

const inWorktree = () => {
  try {
    return isWorktree()
  } catch {
    return false // no git yet, as in the first minutes of a kickoff
  }
}

runAsProgram(import.meta.url, 'record', (argv) => {
  if (inWorktree()) throw new UsageError('this is a worktree, and the records are kept in the main tree: say your result in your reply')
  return main(argv)
})
