#!/usr/bin/env node
// The coordinator's watch over its agents. It ends nothing and changes nothing: it says one line when somebody has to
// look, and stops, which wakes the session that started it in the background.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'

import { runAsProgram } from './lib/cli.mjs'
import { loadConfig } from './lib/config.mjs'
import { leftContainers } from './lib/containers.mjs'
import { openLanes } from './lib/lanes.mjs'
import { lockOwner, waitingRuns } from './lib/lock.mjs'
import { findLeftovers, listProcesses, readRuns } from './lib/processes.mjs'
import { ROOT, UsageError, listTrees, trueCase } from './lib/repo.mjs'
import { alive, descendants } from './lib/spawn.mjs'

export const HELP = `usage: node research/delivery/tools/watch-stuck.mjs [--once] [options]

Without --once: looks every few minutes and ends with one line as soon as it finds one of these:
  STUCK      a command under verify.mjs, prove.mjs or machine-lock.mjs has used no processor time and written nothing for long
  ORPHANED   an agent whose row in research/PROGRESS.md is in_progress has nothing running and has written nothing for
             long: it waits for a run that died, as after a restart. Continue it by its agent id
  LEFTOVER   a run is still going although whatever started it is gone, a container keeps restarting, or one is left of
             a lane that is closed
With --once: prints the state of every agent that should be working, and exits. Do it at the start of a session. An
agent that ended its turn while its run goes on is told from one that works.
Exit 0 when it found something or --once is done, 2 for wrong use.

  --still <minutes>        how long a command may stand still
  --silent <minutes>       how long an agent may write nothing with nothing running
  --every <minutes>        time between two looks (the defaults are verify.watch in delivery.config.json)
  --transcripts <folder>   Claude Code's folder with "projects" in it (default: CLAUDE_CONFIG_DIR or ~/.claude)

When an agent last wrote is read from Claude Code's own session files. Their place and form are not documented and may
change; when they cannot be read, the watch says "unknown" and never calls that agent orphaned.`

const NUMBERS = { '--still': 'stillMinutes', '--silent': 'silentMinutes', '--every': 'everyMinutes' }
export function parseArgs(argv) {
  const args = { once: false }
  for (let i = 0; i < argv.length; i++) {
    const word = argv[i]
    if (word === '--help' || word === '-h') args.help = true
    else if (word === '--once') args.once = true
    else if (word === '--transcripts') args.transcripts = argv[++i] ?? ''
    else if (NUMBERS[word]) {
      const n = Number(argv[++i])
      if (!(n > 0)) throw new UsageError(`${word} needs a number of minutes`)
      args[NUMBERS[word]] = n
    } else throw new UsageError(`unknown argument ${word}`)
  }
  if (args.transcripts !== undefined && !existsSync(join(args.transcripts, 'projects')))
    throw new UsageError(`--transcripts ${args.transcripts}: there is no "projects" folder in it`)
  return args
}

/** The ledger's rows whose agent should be at work: `[{ id, agent }]`. */
export function agentsAtWork(ledger) {
  return ledger.split(/\r?\n/).flatMap((line) => {
    if (!line.trim().startsWith('|')) return []
    const [, id, , status, , agent] = line.split(/(?<!\\)\|/).map((c) => c.trim().replace(/^`|`$/g, ''))
    return status === 'in_progress' && /^[A-Za-z0-9_-]{6,}$/.test(agent ?? '') ? [{ id, agent }] : []
  })
}

/** A message is written part by part: a text that stands last for less than this may still be followed by a command. */
const MESSAGE_MS = 60_000

/**
 * When an agent last wrote, whether it has handed back, and whether its turn has ended without that: a message that asks
 * for no tool stands last. Null when its session file cannot be found or read.
 */
async function lastSign(agent, base) {
  try {
    // Shared with record.mjs and agent-time.mjs: one place knows where Claude Code keeps an agent's session.
    const { findTranscript } = await import('./lib/records/transcript.mjs')
    const file = findTranscript(agent, base ? { base } : {})
    if (!file) return null
    const lines = readFileSync(file, 'utf8').trimEnd().split('\n').slice(-60).reverse()
    const events = lines.flatMap((l) => {
      try {
        return [JSON.parse(l)]
      } catch {
        return []
      }
    })
    const toolsOf = (event) => (Array.isArray(event?.message?.content) ? event.message.content.filter((p) => p.type === 'tool_use') : [])
    const handedBack = toolsOf(events.find((e) => e.type === 'assistant')).some((p) => /handback/i.test(p.name ?? ''))
    const last = events.find((e) => ['assistant', 'user'].includes(e.type))
    const idleMs = Date.now() - statSync(file).mtimeMs
    return { idleMs, handedBack, hasEnded: last?.type === 'assistant' && !toolsOf(last).length && idleMs >= MESSAGE_MS }
  } catch {
    return null
  }
}

/**
 * Whether something of a slice is running or waits for the lock. A run that names no slice may be of anybody who works in
 * its folder, and of nobody else: one of the main tree says nothing about an agent in a lane.
 */
const isBusy = (row, runs, waiting, lanes) => {
  const slice = row.id.split(' ')[0]
  const itsTree = trueCase(lanes.find((l) => l.id === slice)?.path ?? listTrees()[0].path) // git names the main tree first
  const live = [...runs.filter((r) => r.alive && r.ownerAlive), ...waiting]
  return live.some((r) => (r.slice ? r.slice === slice : !r.tree || trueCase(r.tree) === itsTree))
}

const minutes = (ms) => Math.round(ms / 60_000)

/** The end of its run wakes it, so this is no alarm; a run that was lost to a restart wakes nobody. */
const ENDED = 'its turn has ended without a hand-back, and its run goes on: if it stays silent after that run, continue it by its id'

/** What to say of each agent now: `[{ id, agent, verdict, idleMin }]`. */
export async function lookAtAgents({ ledger, runs, waiting, idleMs, base, lanes = openLanes() }) {
  const out = []
  for (const row of agentsAtWork(ledger)) {
    const sign = await lastSign(row.agent, base)
    const verdict = !sign ? 'unknown: its session file was not found'
      : sign.handedBack ? 'handed back: bring its row up to date'
        : isBusy(row, runs, waiting, lanes) ? (sign.hasEnded ? ENDED : 'working, or waiting for the lock')
          : sign.idleMs < idleMs ? 'between two commands'
            : 'ORPHANED'
    out.push({ ...row, verdict, ...(sign ? { idleMin: minutes(sign.idleMs) } : {}) })
  }
  return out
}

/** The runs that stand still: no processor time and no new line in the log since `seen` says. */
export function standing({ runs, processes, seen, now, stillMs }) {
  const found = []
  const there = new Set(runs.map((r) => r.pid))
  for (const pid of seen.keys()) if (!there.has(pid)) seen.delete(pid)
  for (const r of runs.filter((x) => x.alive)) {
    const ids = new Set(descendants(r.pid, processes))
    const cpuS = processes.filter((p) => ids.has(p.pid)).reduce((sum, p) => sum + p.cpuS, 0)
    const wrote = r.log && existsSync(r.log) ? statSync(r.log).size : 0
    const mark = `${[...ids].sort().join()}|${wrote}`
    const was = seen.get(r.pid)
    // The sum falls when a part ends, so a change either way is work. Two seconds are a program's own idle upkeep.
    if (!was || Math.abs(cpuS - was.cpuS) > 2 || mark !== was.mark) seen.set(r.pid, { cpuS, mark, at: now })
    else if (now - was.at >= stillMs) found.push({ ...r, stillMin: minutes(now - was.at) })
  }
  return found
}

const readLedger = () => {
  const file = join(ROOT, 'research/PROGRESS.md')
  return existsSync(file) ? readFileSync(file, 'utf8') : ''
}

/** Containers that nobody ends: see lib/containers.mjs. */
const containersLeft = (slug) => leftContainers(slug, openLanes()).left
const inWords = (c) => `the container ${c.container} of ${c.project}, because ${c.why}; end it with: ${c.end}`

async function once(args, { patterns, slug, idleMs }) {
  const owner = lockOwner()
  const runs = readRuns()
  const waiting = waitingRuns()
  console.log(owner ? `lock: held by ${owner.label}, process ${owner.pid}${alive(owner.pid) ? '' : ' (gone; the next run takes the lock over)'}` : 'lock: free')
  for (const w of waiting) console.log(`waiting: ${w.label}, process ${w.pid}`)
  for (const l of findLeftovers({ patterns, runs }).leftovers) console.log(`LEFTOVER: ${l.command}, process ${l.pid}; end it with: ${l.end}`)
  for (const c of containersLeft(slug)) console.log(`LEFTOVER: ${inWords(c)}`)
  const agents = await lookAtAgents({ ledger: readLedger(), runs, waiting, idleMs, base: args.transcripts })
  for (const a of agents) console.log(`${a.id} | agent ${a.agent} | silent for ${a.idleMin ?? '?'} min | ${a.verdict}${a.verdict === 'ORPHANED' ? ': continue it by its id, from its report and the current diff' : ''}`)
  if (!agents.length) console.log('no agent is in_progress in research/PROGRESS.md')
}

export async function main(argv) {
  const args = parseArgs(argv)
  if (args.help) {
    console.log(HELP)
    return 0
  }
  const { project, verify } = loadConfig()
  const { leftovers: patterns, watch } = verify
  const { stillMinutes, silentMinutes, everyMinutes } = { ...watch, ...args }
  const idleMs = silentMinutes * 60_000
  if (args.once) {
    await once(args, { patterns, slug: project.slug, idleMs })
    return 0
  }
  const seen = new Map()
  const suspected = new Set()
  let trying = new Set()
  for (;;) {
    const processes = listProcesses()
    const runs = readRuns(undefined, { processes: processes ?? undefined })
    if (processes) {
      const [still] = standing({ runs, processes, seen, now: Date.now(), stillMs: stillMinutes * 60_000 })
      if (still) {
        console.log(`STUCK: ${still.slice ?? ''} ${still.step ?? ''} has done nothing for ${still.stillMin} min: ${still.command} (process ${still.pid}${still.log ? `, log ${still.log}` : ''})`)
        return 0
      }
      const [left] = findLeftovers({ processes, runs }).leftovers
      if (left) {
        console.log(`LEFTOVER: ${left.command}, process ${left.pid}, started ${left.started}, whose owner is gone; end it with: ${left.end}`)
        return 0
      }
    }
    const left = containersLeft(project.slug)
    const again = left.find((c) => trying.has(c.container))
    if (again) {
      console.log(`LEFTOVER: ${inWords(again)}`)
      return 0
    }
    trying = new Set(left.map((c) => c.container)) // Said at the second look: a service may need a few tries until its database answers.
    const agents = await lookAtAgents({ ledger: readLedger(), runs, waiting: waitingRuns(), idleMs, base: args.transcripts })
    for (const a of agents) {
      if (a.verdict !== 'ORPHANED') suspected.delete(a.agent)
      else if (suspected.has(a.agent)) {
        console.log(`ORPHANED: ${a.id}, agent ${a.agent}: nothing running and nothing written for ${a.idleMin} min. Continue it by its id, from its report and the current diff.`)
        return 0
      } else suspected.add(a.agent) // Said at the second look: the first may fall between two commands.
    }
    await pause(everyMinutes * 60_000)
  }
}

runAsProgram(import.meta.url, 'watch-stuck', main)
