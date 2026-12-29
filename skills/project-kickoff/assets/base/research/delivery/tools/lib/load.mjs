// How busy this computer is. A test that waits, and every figure of time, depends on what else runs: a whole run on a busy
// computer has to be run again, and nobody can see that from its failures. So it is measured, told and kept.
import { cpus, freemem, totalmem } from 'node:os'
import { setTimeout as pause } from 'node:timers/promises'

import { listProcesses } from './processes.mjs'
import { descendants, shownProcess } from './spawn.mjs'

const processorTimes = () => {
  const all = cpus().map((c) => c.times)
  return { idle: all.reduce((sum, t) => sum + t.idle, 0), whole: all.reduce((sum, t) => sum + Object.values(t).reduce((a, b) => a + b, 0), 0) }
}
/** How much of the processor was in use since `before`, in percent of all its cores. */
const processorSince = (before) => {
  const now = processorTimes()
  const whole = now.whole - before.whole
  return whole > 0 ? Math.round(100 * (1 - (now.idle - before.idle) / whole)) : 0
}
const memoryInUse = () => Math.round(100 * (1 - freemem() / totalmem()))

/** Watches the load until the function returned is called: `{ processor, memory }`, the mean and the highest, in percent. */
export function watchLoad(everyMs = 5_000) {
  const before = processorTimes()
  let memory = memoryInUse()
  const look = setInterval(() => (memory = Math.max(memory, memoryInUse())), everyMs)
  look.unref()
  return () => {
    clearInterval(look)
    return { processor: processorSince(before), memory: Math.max(memory, memoryInUse()) }
  }
}

/** The programs that used most of the processor between two lists, without `ours`: `[{ pid, cores, command }]`. */
export function busiest(before, after, seconds, ours = [], most = 3) {
  const who = (p) => `${p.pid}:${p.tick ?? p.born}` // a number is given out again
  const was = new Map(before.map((p) => [who(p), p.cpuS]))
  const mine = new Set(ours.flatMap((id) => descendants(id, after)))
  return after
    .filter((p) => p.pid > 0 && !mine.has(p.pid) && was.has(who(p))) // Windows counts the idle time as process 0
    .map((p) => ({ pid: p.pid, cores: Math.round((10 * (p.cpuS - was.get(who(p)))) / seconds) / 10, command: shownProcess(p.command, 120) }))
    .filter((p) => p.cores >= 0.2)
    .sort((a, b) => b.cores - a.cores)
    .slice(0, most)
}

/**
 * What keeps the computer busy: `{ processor, memory, most }` when one of them is above its limit, or null when it is quiet.
 * `limits` is `verify.quiet` of the configuration. macOS counts what it only keeps for later as memory in use, so there
 * the processor alone is judged.
 */
export async function whatIsBusy(limits, platform = process.platform) {
  const begin = watchLoad()
  await pause(limits.lookSeconds * 1000)
  const load = begin()
  if (load.processor <= limits.processor && (platform === 'darwin' || load.memory <= limits.memory)) return null
  const before = listProcesses()
  const from = Date.now()
  await pause(limits.lookSeconds * 1000)
  const after = before && listProcesses()
  return { ...load, most: after ? busiest(before, after, (Date.now() - from) / 1000, [process.pid]) : [] }
}

/** That in words, for a person. */
export const namedPrograms = (most = []) => most.map((p) => `${p.command} (process ${p.pid}, ${p.cores} cores)`)
export const describeLoad = ({ processor, memory, most }) =>
  `the processor is at ${processor}%, the memory at ${memory}%${most?.length ? `; most by ${namedPrograms(most).join('; ')}` : ''}`
