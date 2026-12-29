// The machine lock: one heavy command at a time, across every agent and worktree of this repository. Two test
// suites on one computer make each other's tests fail for no reason of their own.
//
// The lock is a folder in git's common directory, which all worktrees share; making a folder is atomic, so
// whoever makes it holds the lock. A holder that died is noticed and its lock taken over; nobody removes it by hand.
// Waiting commands are served in the order they asked. Whoever measures time holds it quietly: then the light commands of
// the other agents wait too, because a figure swings beside them.
import { randomUUID } from 'node:crypto'
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { hostname } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'

import { bootedAt, endOrphans, gitBeside, readJson, runsOfOthers, stateDir, writeJson } from './processes.mjs'
import { whatIsBusy } from './load.mjs'
import { ROOT } from './repo.mjs'
import { alive, shownCommand } from './spawn.mjs'

/** Given to every command under the lock, so that a tool inside it does not wait for its own holder. */
export const TOKEN_ENV = 'DELIVERY_LOCK_TOKEN'
/** How often a holder shows that it lives: often enough to be seen many times before it would count as gone. */
const beatMs = (timing) => Math.min(5_000, timing.goneAfterSeconds * 100)
/** A lock folder without a record is a holder that died while taking it. */
const EMPTY_MS = 30_000

const paths = (cwd) => {
  const dir = stateDir(cwd)
  return { dir, lock: join(dir, 'machine.lock'), queue: join(dir, 'queue'), guard: join(dir, 'takeover') }
}
const ownerFile = (lock) => join(lock, 'owner.json')
const ageOf = (path) => {
  try {
    return Date.now() - statSync(path).mtimeMs
  } catch {
    return null
  }
}

/** Who holds the lock, or null. */
export const lockOwner = (cwd = ROOT) => readJson(ownerFile(paths(cwd).lock))

/**
 * The heavy commands of the repositories beside this one: `[{ repository, owner, waits }]`, those that hold their lock on
 * this computer now, and with `waits: true` those in its queue. They share the processor and the memory. A slice does not
 * wait for them; a milestone's whole run does not start beside them. Whoever is gone is left out.
 */
export function otherLocks(cwd = ROOT) {
  const filesIn = (dir, ending) => {
    try {
      return readdirSync(dir).filter((name) => name.endsWith(ending)).map((name) => join(dir, name))
    } catch {
      return []
    }
  }
  return gitBeside(cwd)
    .flatMap((git) => {
      const held = [...filesIn(git, '.lock'), ...filesIn(join(git, 'delivery'), '.lock')].map((lock) => ({ owner: readJson(ownerFile(lock)) }))
      const queue = filesIn(join(git, 'delivery/queue'), '.json').map((file) => ({ owner: readJson(file), waits: true }))
      return [...held, ...queue].map((found) => ({ repository: dirname(git), ...found }))
    })
    .filter(({ owner }) => owner?.pid && owner.host === hostname() && alive(owner.pid))
}

/** `since` is a time in words for a holder and in milliseconds for one that waits. */
export const sinceOf = ({ since }) => (Number.isFinite(since) ? new Date(since).toISOString() : since)
export const describeOwner = (owner) =>
  owner ? `${owner.label} (process ${owner.pid}, in ${owner.tree}, since ${sinceOf(owner)})` : 'a run that is starting'

/** The commands that wait for the lock, the one that asked first at the top. The entries of dead ones are deleted. */
export function waitingRuns(cwd = ROOT) {
  const { queue } = paths(cwd)
  let names = []
  try {
    names = readdirSync(queue).filter((name) => name.endsWith('.json'))
  } catch {
    return []
  }
  const isGone = (w) => w.host === hostname() && (w.since < bootedAt() || !alive(w.pid))
  const waiting = names.map((name) => ({ file: join(queue, name), ...readJson(join(queue, name)) })).filter((w) => w.id)
  for (const w of waiting.filter(isGone)) rmSync(w.file, { force: true })
  return waiting.filter((w) => !isGone(w)).sort((a, b) => a.since - b.since || (a.id < b.id ? -1 : 1))
}

/**
 * Tells when somebody shows no sign of life any more: the same `beat` for `goneAfterSeconds` of looks. Counted in looks,
 * not by the clock: after a computer slept, the other's record is old, but whoever looks slept too.
 */
function watchBeat(timing) {
  let seen = null
  let still = 0
  return (who, beat) => {
    const now = who ? `${who}:${beat}` : null
    still = now !== null && now === seen ? still + 1 : 0
    seen = now
    return still * timing.lookSeconds >= timing.goneAfterSeconds
  }
}

function tryTake(lock, record) {
  try {
    mkdirSync(lock)
  } catch (e) {
    if (e.code === 'EEXIST') return false
    throw e
  }
  writeJson(ownerFile(lock), record)
  return true
}

/** Whether the lock's holder is gone: its process, or a folder nobody signed. */
function holderGone(lock) {
  const owner = readJson(ownerFile(lock))
  if (owner) return owner.host === hostname() && !alive(owner.pid)
  const age = ageOf(lock)
  return age !== null && age > EMPTY_MS
}

/** Removes a dead holder's lock. One process at a time, or the second would remove the first one's new lock. */
function clearDead(cwd, isDead) {
  const { lock, guard } = paths(cwd)
  try {
    mkdirSync(guard)
  } catch {
    if ((ageOf(guard) ?? 0) > EMPTY_MS) rmSync(guard, { recursive: true, force: true })
    return
  }
  try {
    if (isDead()) rmSync(lock, { recursive: true, force: true })
  } finally {
    rmSync(guard, { recursive: true, force: true })
  }
}

/**
 * Waits for the lock and takes it. Returns `{ token, waitedS, ended, release }`; `ended` are runs of dead owners it
 * ended first. Inside a command that already runs under the lock it returns at once and releases nothing.
 * `timing` is `verify.lock` of the configuration; `quiet` says that nothing else is to run beside it, and `comparesTree`
 * that a file which changes meanwhile spoils the run.
 */
export async function takeLock({ label, slice = null, cwd = ROOT, onWait = () => {}, timing, quiet = false, comparesTree = false }) {
  const lookMs = timing.lookSeconds * 1000
  const { dir, lock, queue } = paths(cwd)
  const held = lockOwner(cwd)
  if (held && process.env[TOKEN_ENV] === held.token)
    return { token: held.token, waitedS: 0, ended: [], release: () => {} }
  mkdirSync(queue, { recursive: true })
  const asked = Date.now()
  const id = randomUUID()
  const who = { pid: process.pid, host: hostname(), label: shownCommand(label), slice, tree: ROOT, ...(comparesTree ? { comparesTree } : {}) }
  const place = join(queue, `${id}.json`)
  let shown = 0
  const showLife = () => {
    if (Date.now() - shown < beatMs(timing)) return
    shown = Date.now()
    writeJson(place, { id, ...who, since: asked, beat: shown })
  }
  const token = randomUUID()
  const record = { token, ...who, ...(quiet ? { quiet } : {}) }
  const leaveQueue = () => rmSync(place, { force: true })
  process.once('exit', leaveQueue)
  let told = 0
  const isFrozen = watchBeat(timing)
  const isLost = watchBeat(timing)
  try {
    for (;;) {
      showLife()
      const first = waitingRuns(cwd)[0]
      if (first && first.id !== id) {
        // Its number may belong to another program by now, and then it would stand first for ever.
        if (isLost(first.id, first.beat)) rmSync(first.file, { force: true })
      } else {
        const mine = { ...record, since: new Date().toISOString(), beat: 0 }
        if (tryTake(lock, mine)) break
        const owner = lockOwner(cwd)
        // A holder that shows no sign of life is gone, even if its process id is in use again.
        const frozen = isFrozen(owner?.token, owner?.beat)
        if (frozen || holderGone(lock)) {
          clearDead(cwd, () => holderGone(lock) || (frozen && lockOwner(cwd)?.token === owner?.token))
          continue
        }
      }
      if (Date.now() - told >= 300_000) {
        onWait(lockOwner(cwd))
        told = Date.now()
      }
      await pause(lookMs)
    }
  } finally {
    leaveQueue()
    process.removeListener('exit', leaveQueue)
  }
  const isMine = () => lockOwner(cwd)?.token === token
  let beat = 0
  const heart = setInterval(() => {
    const owner = lockOwner(cwd)
    if (owner?.token !== token) return
    try {
      writeJson(ownerFile(lock), { ...owner, beat: ++beat })
    } catch {
      // The next beat writes it.
    }
  }, beatMs(timing))
  heart.unref()
  let released = false
  const release = () => {
    if (released) return
    released = true
    clearInterval(heart)
    process.removeListener('exit', release)
    if (isMine()) rmSync(lock, { recursive: true, force: true })
  }
  process.once('exit', release)
  writeFileSync(join(dir, 'README'), 'State of research/delivery/tools: the machine lock, its queue, notes of runs and lanes.\n')
  return { token, waitedS: Math.round((Date.now() - asked) / 1000), ended: endOrphans(cwd), release }
}

/** The environment of a command that runs under the lock. */
export const lockEnv = (token, env = process.env) => ({ ...env, [TOKEN_ENV]: token })

// ------------------------------------------------------------------ quiet

/** Who measures now and wants nothing beside it, or null. A command under that very lock need not wait for it. */
export function quietHolder(cwd = ROOT) {
  const owner = lockOwner(cwd)
  const counts = owner?.quiet && owner.token !== process.env[TOKEN_ENV] && !(owner.host === hostname() && !alive(owner.pid))
  return counts ? owner : null
}

/** Waits while somebody measures: for every command that needs no lock of its own. */
export async function waitWhileQuiet({ cwd = ROOT, timing, onWait = () => {} }) {
  const isFrozen = watchBeat(timing)
  for (let first = true; ; first = false) {
    const owner = quietHolder(cwd)
    if (!owner || isFrozen(owner.token, owner.beat)) return
    if (first) onWait(owner)
    await pause(timing.lookSeconds * 1000)
  }
}

/**
 * For the holder of a quiet lock: waits until no command of the other agents runs and the computer is quiet. It does not
 * wait for ever, because somebody may be working on it: after `limits.waitMinutes` it gives back what is still busy, and
 * the figure is worth what that says. `limits` is `verify.quiet`.
 */
export async function waitForQuiet({ cwd = ROOT, limits, timing, onWait = () => {} }) {
  const end = Date.now() + limits.waitMinutes * 60_000
  for (let first = true; ; first = false) {
    const running = runsOfOthers(cwd).map((r) => `${r.command} (process ${r.pid}, in ${r.tree})`)
    const busy = running.length ? { running } : await whatIsBusy(limits)
    if (!busy || Date.now() > end) return busy
    if (first) onWait(busy)
    await pause(timing.lookSeconds * 1000)
  }
}
