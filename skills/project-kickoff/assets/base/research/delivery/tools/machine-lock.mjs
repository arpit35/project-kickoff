#!/usr/bin/env node
// One heavy command at a time on this computer, across every agent and worktree of this repository.
import { onSignal, runAsProgram } from './lib/cli.mjs'
import { loadConfig } from './lib/config.mjs'
import { leftContainers } from './lib/containers.mjs'
import { laneEnv, laneOf, openLanes } from './lib/lanes.mjs'
import {
  describeOwner, lockEnv, lockOwner, otherLocks, quietHolder, sinceOf, takeLock, waitForQuiet, waitWhileQuiet, waitingRuns,
} from './lib/lock.mjs'
import { findLeftovers, noteRun, withinEnv } from './lib/processes.mjs'
import { ROOT, UsageError, trueCase } from './lib/repo.mjs'
import { alive, endTree, start } from './lib/spawn.mjs'

export const HELP = `usage: node research/delivery/tools/machine-lock.mjs <command>

  run -- <program> <arguments…>     wait for the lock, run the program, give the lock back; its exit code is passed on
  run --quiet -- <program> …        the same for a measurement of time: it also waits until the other agents' commands
                                    have ended and the computer is quiet, and says so when it stays busy
  light -- <program> <arguments…>   without the lock, for a short command beside another lane: it only waits while
                                    somebody measures
  status                            who holds the lock and who waits, as JSON, and the same of the repositories beside this one
  leftovers                         test runs whose owner is gone, and containers that a closed lane left or that keep
                                    restarting, each with the command that ends it; exit 1 when there are any. A line with
                                    "unsure" may be another project's: it counts for nothing, and is ended only by its owner

run and light take --slice <id> before the "--": the watch over the agents then knows whose command it is. In a lane it
knows by itself. verify.mjs and prove.mjs take the lock by themselves. Use "run" for every other heavy command: a browser
suite, coverage, a Docker build, a load test. In a worktree the program gets the lane's ports and Compose project name.`

function status() {
  const owner = lockOwner()
  const gone = owner && !alive(owner.pid)
  const waiting = waitingRuns().map(({ label, pid, tree, since }) => ({ label, pid, tree, since: new Date(since).toISOString() }))
  const beside = otherLocks().map((o) => ({ repository: o.repository, by: o.owner.label, pid: o.owner.pid, since: sinceOf(o.owner), ...(o.waits ? { waits: true } : {}) }))
  console.log(JSON.stringify({
    lock: owner ? 'held' : 'free',
    ...(owner?.quiet ? { quiet: true } : {}),
    ...(owner ? { by: owner.label, pid: owner.pid, slice: owner.slice, tree: owner.tree, since: owner.since } : {}),
    ...(gone ? { note: 'its process is gone; the next run takes the lock over by itself' } : {}),
    waiting,
    ...(beside.length ? { otherRepositories: beside } : {}),
  }))
  return 0
}

function leftovers() {
  const { project, verify } = loadConfig()
  const found = findLeftovers({ patterns: verify.leftovers })
  const containers = leftContainers(project.slug, openLanes())
  for (const l of [...found.leftovers, ...containers.left, ...containers.up]) console.log(JSON.stringify(l))
  const unsure = found.others?.filter((o) => o.unsure) ?? []
  for (const o of found.others ?? []) console.log(JSON.stringify(o.unsure ? o : { notOurs: true, ...o }))
  console.log(JSON.stringify({
    leftovers: found.leftovers.length + containers.left.length,
    ...(containers.note ? { containers: containers.note } : {}),
    ...(found.others === null ? { note: 'this system did not list its processes' } : { notOurs: found.others.length - unsure.length }),
    ...(unsure.length ? { unsure: unsure.length } : {}),
  }))
  return found.leftovers.length + containers.left.length ? 1 : 0
}

/** The words before the program: `{ quiet, slice, argv }`. */
function parseRun(command, words) {
  const args = { quiet: false, slice: laneOf(ROOT)?.id ?? null }
  let i = 0
  for (; words[i]?.startsWith('--') && words[i] !== '--'; i++) {
    if (words[i] === '--quiet' && command === 'run') args.quiet = true
    else if (words[i] === '--slice' && words[i + 1] && !words[i + 1].startsWith('--')) args.slice = words[++i]
    else throw new UsageError(`${command} does not know ${words[i]}; what belongs to the program comes after "--"`)
  }
  const argv = words[i] === '--' ? words.slice(i + 1) : words.slice(i)
  if (!argv.length) throw new UsageError(`${command} needs a command: machine-lock.mjs ${command} -- <program> <arguments…>`)
  if (argv.length === 1 && /\s/.test(argv[0]))
    throw new UsageError('give the program and each argument as words of their own, not one quoted line')
  return { ...args, argv }
}

const say = (value) => console.error(JSON.stringify(value))

/** Runs the program with this terminal and gives its exit code. `onStart(child)` is told as soon as it runs. */
async function pass(argv, { env, slice, onStart }) {
  const cwd = trueCase(process.cwd()) // a shell in c:\… must not make a second spelling of every path
  const child = start(argv, { cwd, env: { ...env, ...laneEnv(laneOf(ROOT)), ...withinEnv() } })
  const forget = child.pid ? noteRun({ pid: child.pid, command: argv.join(' '), slice }) : () => {}
  onStart(child)
  const code = await new Promise((done) => {
    child.on('error', (e) => {
      console.error(`machine-lock: ${argv[0]} could not start: ${e.code === 'ENOENT' ? 'there is no such program' : e.message}`)
      done(127)
    })
    child.on('close', (c) => done(c ?? 1))
  })
  forget()
  return code
}

async function run(words) {
  const { quiet, slice, argv } = parseRun('run', words)
  let child = null
  let lock = null
  onSignal(() => {
    if (child?.pid) endTree(child.pid)
    lock?.release()
    process.exit(4)
  })
  const { lock: timing, quiet: limits } = loadConfig().verify
  lock = await takeLock({ label: argv.join(' '), slice, timing, quiet, onWait: (owner) => say({ waiting: 'the machine lock', heldBy: describeOwner(owner) }) })
  if (lock.ended.length) say({ endedLeftovers: lock.ended })
  const busy = quiet ? await waitForQuiet({ limits, timing, onWait: (b) => say({ waiting: 'a quiet computer', busy: b }) }) : null
  if (busy) say({ notQuiet: busy, note: 'a figure of time from this run counts only with these words beside it' })
  const code = await pass(argv, { env: lockEnv(lock.token), slice, onStart: (c) => (child = c) })
  lock.release()
  return code
}

async function light(words) {
  const { slice, argv } = parseRun('light', words)
  let child = null
  onSignal(() => {
    if (child?.pid) endTree(child.pid)
    process.exit(4)
  })
  const { lock: timing } = loadConfig().verify
  // Its note first and the look after it: whoever measures does it the other way round, so one of the two always waits.
  let forget
  for (;;) {
    forget = noteRun({ pid: process.pid, command: argv.join(' '), slice })
    if (!quietHolder()) break
    forget()
    await waitWhileQuiet({ timing, onWait: (owner) => say({ waiting: 'a measurement', heldBy: describeOwner(owner) }) })
  }
  return pass(argv, {
    env: process.env, slice,
    onStart: (c) => {
      child = c
      forget()
    },
  })
}

export async function main(argv) {
  const [command, ...rest] = argv
  if (!command || command === '--help' || command === '-h') {
    console.log(HELP)
    return command ? 0 : 2
  }
  if (command === 'run') return run(rest)
  if (command === 'light') return light(rest)
  if (rest.length) throw new UsageError(`${command} takes no arguments`)
  if (command === 'status') return status()
  if (command === 'leftovers') return leftovers()
  throw new UsageError(`unknown command ${command}; --help lists them`)
}

runAsProgram(import.meta.url, 'machine-lock', main)
