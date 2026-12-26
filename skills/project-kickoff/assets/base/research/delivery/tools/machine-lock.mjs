#!/usr/bin/env node
// One heavy command at a time on this computer, across every agent and worktree of this repository.
import { onSignal, runAsProgram } from './lib/cli.mjs'
import { loadConfig } from './lib/config.mjs'
import { leftContainers } from './lib/containers.mjs'
import { laneEnv, laneOf, openLanes } from './lib/lanes.mjs'
import { describeOwner, lockEnv, lockOwner, takeLock, waitingRuns } from './lib/lock.mjs'
import { findLeftovers, noteRun } from './lib/processes.mjs'
import { ROOT, UsageError, trueCase } from './lib/repo.mjs'
import { alive, endTree, start } from './lib/spawn.mjs'

export const HELP = `usage: node research/delivery/tools/machine-lock.mjs <command>

  run -- <program> <arguments…>   wait for the lock, run the program, give the lock back; its exit code is passed on
  status                          who holds the lock and who waits, as JSON
  leftovers                       test runs whose owner is gone, and containers that a closed lane left or that keep
                                  restarting, each with the command that ends it; exit 1 when there are any

verify.mjs, prove.mjs take the lock by themselves. Use "run" for every other heavy command: a browser suite, coverage,
a Docker build, a load test. In a worktree the program gets the lane's ports and Compose project name.`

function status() {
  const owner = lockOwner()
  const gone = owner && !alive(owner.pid)
  const waiting = waitingRuns().map(({ label, pid, tree, since }) => ({ label, pid, tree, since: new Date(since).toISOString() }))
  console.log(JSON.stringify({
    lock: owner ? 'held' : 'free',
    ...(owner ? { by: owner.label, pid: owner.pid, slice: owner.slice, tree: owner.tree, since: owner.since } : {}),
    ...(gone ? { note: 'its process is gone; the next run takes the lock over by itself' } : {}),
    waiting,
  }))
  return 0
}

function leftovers() {
  const { project, verify } = loadConfig()
  const found = findLeftovers({ patterns: verify.leftovers })
  const containers = leftContainers(project.slug, openLanes())
  for (const l of [...found.leftovers, ...containers.left, ...containers.up]) console.log(JSON.stringify(l))
  for (const o of found.others ?? []) console.log(JSON.stringify({ notOurs: true, ...o }))
  console.log(JSON.stringify({
    leftovers: found.leftovers.length + containers.left.length,
    ...(containers.note ? { containers: containers.note } : {}),
    ...(found.others === null ? { note: 'this system did not list its processes' } : { notOurs: found.others.length }),
  }))
  return found.leftovers.length + containers.left.length ? 1 : 0
}

async function run(argv) {
  if (!argv.length) throw new UsageError('run needs a command: machine-lock.mjs run -- <program> <arguments…>')
  if (argv.length === 1 && /\s/.test(argv[0]))
    throw new UsageError('give the program and each argument as words of their own, not one quoted line')
  let child = null
  const label = argv.join(' ')
  const say = (value) => console.error(JSON.stringify(value))
  let lock = null
  onSignal(() => {
    if (child?.pid) endTree(child.pid)
    lock?.release()
    process.exit(4)
  })
  lock = await takeLock({ label, timing: loadConfig().verify.lock, onWait: (owner) => say({ waiting: 'the machine lock', heldBy: describeOwner(owner) }) })
  if (lock.ended.length) say({ endedLeftovers: lock.ended })
  const cwd = trueCase(process.cwd()) // a shell in c:\… must not make a second spelling of every path
  child = start(argv, { cwd, env: { ...lockEnv(lock.token), ...laneEnv(laneOf(ROOT)) } })
  const forget = child.pid ? noteRun({ pid: child.pid, command: label }) : () => {}
  const code = await new Promise((done) => {
    child.on('error', (e) => {
      console.error(`machine-lock: ${argv[0]} could not start: ${e.code === 'ENOENT' ? 'there is no such program' : e.message}`)
      done(127)
    })
    child.on('close', (c) => done(c ?? 1))
  })
  forget()
  lock.release()
  return code
}

export async function main(argv) {
  const [command, ...rest] = argv
  if (!command || command === '--help' || command === '-h') {
    console.log(HELP)
    return command ? 0 : 2
  }
  if (command === 'run') return run(rest[0] === '--' ? rest.slice(1) : rest)
  if (rest.length) throw new UsageError(`${command} takes no arguments`)
  if (command === 'status') return status()
  if (command === 'leftovers') return leftovers()
  throw new UsageError(`unknown command ${command}; --help lists them`)
}

runAsProgram(import.meta.url, 'machine-lock', main)
