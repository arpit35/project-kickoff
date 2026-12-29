// What the delivery tools have started and what is still running. Each command a tool starts leaves a note in
// git's common folder until it ends, so a run whose owner died (a crash, a restart) can be found by the next one,
// from any worktree. Listing and naming only; `endOrphans` alone ends anything, and only what these tools started.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { hostname, uptime } from 'node:os'
import { dirname, join } from 'node:path'

import { ROOT, commonDir, listTrees, slashes, trueCase } from './repo.mjs'
import { alive, descendants, endTree, shownCommand, shownProcess } from './spawn.mjs'

/** Reads a JSON file, or null when it is missing or half written. */
export function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

/** Writes a file whole or not at all. Windows refuses a rename while a reader has the old file open: try again. */
export function writeWhole(file, text) {
  const part = `${file}.${process.pid}.part`
  writeFileSync(part, text)
  for (let i = 0; ; i++) {
    try {
      renameSync(part, file)
      return
    } catch (e) {
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(e.code) || i >= 50) {
        rmSync(part, { force: true })
        throw e
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20)
    }
  }
}
export const writeJson = (file, value) => writeWhole(file, `${JSON.stringify(value, null, 2)}\n`)

/** When this computer started. What was noted before is of processes that are gone, whoever has their numbers now. */
export const bootedAt = () => Date.now() - uptime() * 1000

/** The folder of small state files that the main tree and every worktree share. Tests set DELIVERY_STATE_DIR. */
export const stateDir = (cwd = ROOT) => process.env.DELIVERY_STATE_DIR || join(commonDir(cwd), 'delivery')

// ------------------------------------------------------------------ the notes

const notesDir = (cwd) => join(stateDir(cwd), 'runs')

/** The wrappers around this command, as the ids of their processes: a tool must not wait for the one that started it. */
const WITHIN = 'DELIVERY_WITHIN'
const wrappers = () => (process.env[WITHIN] ?? '').split(',').filter(Boolean).map(Number)
export const withinEnv = () => ({ [WITHIN]: [...wrappers(), process.pid].join(',') })

/** The noted commands of others that run now: neither ours, nor of a tool that this one was started by. */
export const runsOfOthers = (cwd = ROOT) =>
  readRuns(cwd).filter((r) => r.alive && r.ownerAlive && r.owner !== process.pid && !wrappers().includes(r.owner))

/** When this process began. */
const BORN = Date.now() - process.uptime() * 1000

/** A program notes itself, or is noted, this long after the system has made its process: seconds on a busy computer. */
const STARTS_MS = 15_000
/**
 * Whether a process that began at `born`, by the list, was there at `noted`. A number is given out again, by Windows within
 * seconds, so there whoever began later is somebody else; two seconds are for the clocks. The other systems count up through
 * thousands of numbers first, and work out a birth from the clock of now, so it moves when somebody sets the clock.
 */
const wasThere = (born, noted, platform = process.platform) => born <= noted + (platform === 'win32' ? 2_000 : STARTS_MS)
const isSame = (born, noted, platform) => born >= noted - STARTS_MS && wasThere(born, noted, platform)

/** Notes a started command until the function returned is called. A note that cannot be written stops nothing. */
export function noteRun({ pid, command, slice = null, step = null, log = null, cwd = ROOT }) {
  const file = join(notesDir(cwd), `${pid}.json`)
  try {
    mkdirSync(notesDir(cwd), { recursive: true })
    const note = { pid, owner: process.pid, ownerBorn: BORN, tree: ROOT, slice, step, log, at: Date.now() }
    writeJson(file, { ...note, command: shownCommand(command) })
  } catch {
    return () => {}
  }
  return () => rmSync(file, { force: true })
}

const bornNow = { at: 0, list: null }
/** When the process with this number began, or null. Its list is slow to get on Windows, so one is good for a minute. */
function bornOf(pid, processes) {
  if (pid === process.pid) return BORN
  if (processes === undefined && (Date.now() - bornNow.at > 60_000 || !bornNow.list?.some((p) => p.pid === pid)))
    Object.assign(bornNow, { at: Date.now(), list: listProcesses() })
  return (processes === undefined ? bornNow.list : processes)?.find((p) => p.pid === pid)?.born || null
}

/**
 * Whether the owner of a note still lives. A number alone does not say so, because it is given out again: whoever has it
 * now and began after the note was written is somebody else. When nobody can tell, it counts as the owner.
 */
function ownerLives({ owner, ownerBorn, at }, processes) {
  if (!alive(owner)) return false
  const born = bornOf(owner, processes)
  return born === null || wasThere(born, at) || isSame(born, ownerBorn)
}

/**
 * Every note, each with whether its owner and its own process are alive. One from before the last start is deleted.
 * `processes` is the list of them when the caller has it already.
 */
export function readRuns(cwd = ROOT, { processes } = {}) {
  const dir = notesDir(cwd)
  if (!existsSync(dir)) return []
  const booted = bootedAt()
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .map((name) => ({ file: join(dir, name), ...readJson(join(dir, name)) }))
    .filter((note) => {
      if (note.at < booted) rmSync(note.file, { force: true })
      return Number.isInteger(note.pid) && note.at >= booted
    })
    .map((note) => ({ ...note, ownerAlive: ownerLives(note, processes), alive: alive(note.pid) }))
}

// ------------------------------------------------------------------ the process list

const WINDOWS_LIST = [
  '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
  "$ErrorActionPreference = 'SilentlyContinue'",
  'Get-CimInstance Win32_Process | ForEach-Object {',
  '$born = if ($_.CreationDate) { ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() } else { 0 }',
  '$cpu = [math]::Round(($_.KernelModeTime + $_.UserModeTime) / 1e7, 1)',
  '"$($_.ProcessId)`t$($_.ParentProcessId)`t$born`t$cpu`t$($(if ($_.CommandLine) { $_.CommandLine } else { $_.Name }) -replace \'\\s+\', \' \')" }',
].join('\n')

/** The seconds in ps's `[[days-]hours:]minutes:seconds`. */
export function clockSeconds(text) {
  const [, days = 0, rest] = /^(?:(\d+)-)?([\d:.]+)$/.exec(text.trim()) ?? []
  if (!rest) return 0
  return Number(days) * 86_400 + rest.split(':').reduce((sum, part) => sum * 60 + Number(part), 0)
}

/** A line of `ps -o pid=,ppid=,pgid=,lstart=,time=,args=` as `{ pid, ppid, group, born, cpuS, command }`, or null. */
export function parsePs(line) {
  const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\w{3}\s+\w{3}\s+\d+\s+[\d:]+\s+\d{4})\s+(\S+)\s+(.*)$/.exec(line)
  if (!m) return null
  return { pid: Number(m[1]), ppid: Number(m[2]), group: Number(m[3]), born: Date.parse(m[4]), cpuS: clockSeconds(m[5]), command: m[6] }
}

/**
 * What ps rounds to whole seconds, from the text of Linux's /proc/<pid>/stat: `{ cpuS, tick }`, in hundredths of a second.
 * `tick` is when it began since the computer started, so it stays the same when the clock is set.
 */
export function parseStat(text) {
  const fields = text.slice(text.lastIndexOf(')') + 2).split(' ') // the name in brackets can hold blanks and brackets
  return { cpuS: (Number(fields[11]) + Number(fields[12])) / 100, tick: Number(fields[19]) }
}
const moreExactly = (p) => {
  try {
    return { ...p, ...parseStat(readFileSync(`/proc/${p.pid}/stat`, 'utf8')) }
  } catch {
    return p // it has just ended
  }
}

/** Every process as `{ pid, ppid, born, cpuS, command }` (and its `group` and `tick`), or null when the system does not tell. */
export function listProcesses(platform = process.platform) {
  if (platform === 'win32') {
    const args = ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_LIST]
    const ask = () => spawnSync('powershell.exe', args, { encoding: 'utf8', windowsHide: true, maxBuffer: 64 << 20 })
    let r = ask()
    if (r.status !== 0 || !r.stdout) r = ask() // Windows refuses it now and then, when others ask at the same moment
    if (r.status !== 0 || !r.stdout) return null
    return r.stdout.split(/\r?\n/).flatMap((line) => {
      const [pid, ppid, born, cpuS, ...command] = line.split('\t')
      if (!/^\d+$/.test(pid)) return []
      const number = (text) => Number(String(text).replace(',', '.'))
      return [{ pid: +pid, ppid: +ppid, born: +born, cpuS: number(cpuS), command: command.join(' ') }]
    })
  }
  const r = spawnSync('ps', ['-A', '-ww', '-o', 'pid=,ppid=,pgid=,lstart=,time=,args='], {
    encoding: 'utf8',
    maxBuffer: 64 << 20,
    env: { ...process.env, LC_ALL: 'C' },
  })
  if (r.status !== 0) return null
  const found = r.stdout.split('\n').map(parsePs).filter(Boolean)
  return platform === 'linux' ? found.map(moreExactly) : found
}

// ------------------------------------------------------------------ leftovers

/** The process that this tool runs in, noted so that nobody takes a later one with the same number for it. */
export const myself = () => ({ pid: process.pid, host: hostname(), born: BORN })

/** Whether the process of a note made with `myself` still lives. Asks for the process list only when the number is in use. */
export function stillRuns({ pid, host, born }, { processes, platform } = {}) {
  if (host !== hostname() || !alive(pid)) return false
  if (pid === process.pid) return born === BORN // or this very program got the number of the one that is gone
  const list = processes === undefined ? listProcesses() : processes
  const holder = list?.find((p) => p.pid === pid)
  return !list || (holder !== undefined && isSame(holder.born, born, platform))
}

/** When a noted command was last known to run: its log grew until then. */
const lastSign = ({ at, log }) => {
  try {
    return Math.max(at, statSync(log).mtimeMs)
  } catch {
    return at
  }
}

/**
 * What is left of a noted command: `[{ pid, sure }]`. The command itself may be gone while what it started lives on:
 * on Windows the children still name it as their parent, elsewhere they stay in the process group that it led. Numbers
 * are given out again, so such a process is surely ours only when it began while the command ran or its command line
 * names one of the repository's trees. The others may be anybody's: they are told and never ended.
 */
export function survivors(note, processes, { platform = process.platform, trees = [], until = lastSign(note) } = {}) {
  const holder = processes.find((p) => p.pid === note.pid)
  if (holder && isSame(holder.born, note.at, platform)) return [{ pid: note.pid, sure: true }]
  const isLeft = (p) =>
    p.pid !== note.pid && (platform === 'win32' ? p.ppid : p.group) === note.pid &&
    p.born >= note.at - STARTS_MS && !(holder && p.born >= holder.born)
  return processes
    .filter(isLeft)
    .map((p) => ({ pid: p.pid, sure: p.born <= until + 2_000 || treeNamed(p.command, trees, platform) !== null }))
}

/** Ends what a command left running although it has ended itself. `began` is when it was started. */
export function endRest(pid, began) {
  if (process.platform !== 'win32') return endTree(pid) // the whole group, which nobody else can have joined yet
  const rest = survivors({ pid, at: began }, listProcesses() ?? [], { until: Date.now() })
  for (const child of rest) endTree(child.pid)
}

/** The processes that the repositories beside this one have noted as theirs, with all they started. */
const notedBeside = (cwd, processes) =>
  new Set(gitBeside(cwd).flatMap((git) => {
    const dir = join(git, 'delivery/runs')
    const notes = existsSync(dir) ? readdirSync(dir).map((name) => readJson(join(dir, name))) : []
    return notes.flatMap((note) => [note?.pid, note?.owner]).filter(Number.isInteger).flatMap((id) => descendants(id, processes))
  }))

const howToEnd = (pid) => (process.platform === 'win32' ? `taskkill /T /F /PID ${pid}` : `kill -9 -- -${pid}`)

/** Which of the repository's trees a command line names: the longest, so a worktree inside the main tree wins. */
export function treeNamed(command, trees, platform = process.platform) {
  const plain = (text) => (platform === 'win32' ? slashes(text).toLowerCase() : text)
  const line = plain(command)
  const longest = [...trees].sort((a, b) => b.length - a.length)
  return longest.find((tree) => line.includes(`${plain(tree)}/`)) ?? null
}

/** The other repositories in the folder that holds this one, as their git folders. */
export function gitBeside(cwd = ROOT) {
  const own = dirname(commonDir(cwd))
  try {
    return readdirSync(dirname(own)).map((name) => join(dirname(own), name, '.git')).filter((git) => dirname(git) !== own && existsSync(join(git, 'HEAD')))
  } catch {
    return []
  }
}

/** Whether a command line names a place of its own, after its program: another project's then, when it is not ours. */
const namesAPlace = (command) => /(?:^|[\s"'=])(?:[A-Za-z]:[\\/]|\/[^\s"'/]+\/)/.test(shownProcess(command, 10_000).replace(/^\S+/, ''))

/**
 * The runs still going whose owner is gone (`leftovers`), and what is told and never counted among them (`others`): test
 * runs of this repository that no tool of ours started. With `unsure: true` it may be anybody's, such as a run by a
 * relative path whose parent is gone: it is shown, and nobody waits for it, stops for it or ends it. `beside` are the test
 * runs whose command line names a repository beside this one: `[{ repository, pid, command }]`.
 */
export function findLeftovers({ patterns = [], cwd = ROOT, processes = listProcesses(), runs = readRuns(cwd, { processes: processes ?? undefined }) } = {}) {
  const trees = listTrees(cwd).map((t) => t.path)
  const left = []
  const unsure = []
  for (const r of runs.filter((x) => !x.ownerAlive)) {
    const found = processes ? survivors(r, processes, { trees }) : r.alive ? [{ pid: r.pid, sure: true }] : []
    if (!found.length && processes) rmSync(r.file, { force: true })
    const { slice, step, tree, command } = r
    for (const { pid } of found.filter((f) => f.sure))
      left.push({ pid, slice, step, tree, started: new Date(r.at).toISOString(), command, end: howToEnd(pid) })
    for (const { pid } of found.filter((f) => !f.sure))
      unsure.push({ pid, unsure: true, command: shownProcess(processes.find((p) => p.pid === pid).command), note: `began after "${command}" was cut off, under its number: look before you end it` })
  }
  if (!processes) return { leftovers: left, others: null, beside: [] }
  const ours = new Set([...runs.flatMap((r) => [r.owner, r.pid]), ...left.map((l) => l.pid)].flatMap((id) => descendants(id, processes)))
  const wanted = patterns.map((p) => new RegExp(p, 'i'))
  const runsNow = processes
    .filter((p) => !ours.has(p.pid) && p.pid !== process.pid && p.pid !== process.ppid)
    .filter((p) => wanted.some((w) => w.test(p.command)) && !/language.?server|[\\/]extensions[\\/]|lsp/i.test(p.command))
    .map((p) => ({ ...p, tree: treeNamed(p.command, trees) }))
  const shown = ({ pid, tree, cpuS, command }) => ({ pid, tree, cpuS, command: shownProcess(command) })
  // Outside Windows a process whose parent has ended belongs to number 1.
  const isAlone = (p) => p.ppid <= 1 || !processes.some((q) => q.pid === p.ppid && q.born <= p.born)
  const nameless = runsNow.filter((p) => !p.tree && !namesAPlace(p.command) && isAlone(p))
  const theirs = nameless.length ? notedBeside(cwd, processes) : new Set()
  for (const p of nameless.filter((q) => !theirs.has(q.pid)))
    unsure.push({ ...shown(p), unsure: true, note: 'it names no repository, and whatever started it is gone: end it only when you started it' })
  const neighbours = gitBeside(cwd).map(dirname)
  const beside = runsNow.filter((p) => !p.tree).map((p) => ({ repository: treeNamed(p.command, neighbours), pid: p.pid, command: shownProcess(p.command) }))
  return { leftovers: left, others: [...runsNow.filter((p) => p.tree).map(shown), ...unsure], beside: beside.filter((p) => p.repository) }
}

/**
 * Ends the runs whose owner is gone: nobody waits for them, and they slow whatever runs next. Returns them. What may be
 * somebody else's stays as it is.
 */
export function endOrphans(cwd = ROOT) {
  const runs = readRuns(cwd).filter((r) => !r.ownerAlive)
  if (!runs.length) return []
  const processes = listProcesses()
  if (!processes) return [] // Without the list we cannot be sure that it is the same process.
  const trees = listTrees(cwd).map((t) => t.path)
  const ended = []
  for (const r of runs) {
    for (const { pid } of survivors(r, processes, { trees }).filter((s) => s.sure)) {
      endTree(pid)
      ended.push({ pid, step: r.step, slice: r.slice, command: r.command })
    }
    rmSync(r.file, { force: true })
  }
  return ended
}

/** Whether a tree has a command of these tools running now. */
export const runsIn = (tree, cwd = ROOT) =>
  readRuns(cwd).filter((r) => r.alive && r.ownerAlive && trueCase(r.tree) === trueCase(tree))

