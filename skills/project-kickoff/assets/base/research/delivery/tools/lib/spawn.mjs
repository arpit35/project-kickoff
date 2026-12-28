// Starting programs on Windows, macOS and Linux so that every argument arrives as it was given, and ending
// them with everything they started. No command ever goes through a shell as text.
import { spawn, spawnSync } from 'node:child_process'
import { statSync } from 'node:fs'
import { posix, win32 } from 'node:path'

const isFile = (path) => {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}
const envKey = (env, name) => Object.keys(env).find((k) => k.toUpperCase() === name)

/**
 * An environment without Python's own variables (PYTHON…): with PYTHONOPTIMIZE no `assert` runs, and tests are green that
 * checked nothing; PYTHONPATH finds other code than the project's. What a project needs of them is in `verify.env`.
 */
export const withoutPython = (env = process.env) =>
  Object.fromEntries(Object.entries(env).filter(([name]) => !/^PYTHON/i.test(name)))

/** The file a program's name starts, or null: a bare name is looked up in PATH, as the system would. */
export function findProgram(
  command,
  { env = process.env, cwd = process.cwd(), platform = process.platform, exists = isFile } = {},
) {
  const windows = platform === 'win32'
  const path = windows ? win32 : posix
  const list = (name, separator, fallback = '') => (env[envKey(env, name)] ?? fallback).split(separator).filter(Boolean)
  const endings = windows ? list('PATHEXT', ';', '.COM;.EXE;.BAT;.CMD') : []
  const hasEnding = !windows || endings.some((e) => command.toUpperCase().endsWith(e.toUpperCase()))
  const names = hasEnding ? [command] : endings.map((e) => command + e.toLowerCase())
  const folders = /[\\/]/.test(command) ? [cwd] : list('PATH', windows ? ';' : ':')
  for (const folder of folders)
    for (const name of names) {
      const file = path.resolve(folder, name)
      if (exists(file)) return file
    }
  return null
}

// cmd.exe's special characters. Each gets a caret, quotes too, so cmd.exe never enters its own quoting; what
// it leaves is quoted by the C runtime's rules (the way cross-spawn does it).
const CMD_META = /([()\][%!^"`<>&|;, *?])/g

/** One argument for a line that cmd.exe reads `passes` times (twice for a .cmd shim, which hands on `%*`). */
export function cmdArgument(argument, passes = 1) {
  let text = String(argument)
    .replace(/(\\*)"/g, '$1$1\\"')
    .replace(/(\\*)$/, '$1$1')
  text = `"${text}"`
  for (let i = 0; i < passes; i++) text = text.replace(CMD_META, '^$1')
  return text
}

/**
 * What to spawn for `argv`: `{ file, args, options }`. On Windows a `.cmd` or `.bat` shim (pnpm, npx, everything
 * in node_modules/.bin) can start only through cmd.exe, so it gets a line escaped for cmd.exe's two readings.
 */
export function startPlan(argv, { platform = process.platform, env = process.env, cwd, exists } = {}) {
  const [command, ...args] = argv
  if (command === 'node') return { file: process.execPath, args, options: {} }
  if (platform !== 'win32') return { file: command, args, options: {} }
  const found = findProgram(command, { env, cwd, exists, platform })
  if (!found || !/\.(cmd|bat)$/i.test(found)) return { file: found ?? command, args, options: {} }
  const line = [found.replace(CMD_META, '^$1'), ...args.map((a) => cmdArgument(a, 2))].join(' ')
  return {
    file: env[envKey(env, 'COMSPEC')] ?? 'cmd.exe',
    args: ['/d', '/s', '/c', `"${line}"`],
    options: { windowsVerbatimArguments: true },
  }
}

/** Starts `argv`. On macOS and Linux it leads a process group of its own, so that the whole group can be ended. */
export function start(argv, { cwd, env = process.env, stdio = 'inherit' } = {}) {
  const { file, args, options } = startPlan(argv, { cwd, env })
  return spawn(file, args, { cwd, env, stdio, windowsHide: true, detached: process.platform !== 'win32', ...options })
}

/** Whether a process exists; a negative id asks for a process group (not on Windows). */
export function alive(pid) {
  if (!Number.isInteger(pid) || pid === 0 || pid === -1) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return e.code === 'EPERM'
  }
}

/** The ids of everything a process started, itself last, from a list of `{ pid, ppid }`. */
export function descendants(pid, processes) {
  const children = new Map()
  for (const p of processes) children.set(p.ppid, [...(children.get(p.ppid) ?? []), p.pid])
  const out = []
  const seen = new Set()
  const walk = (id) => {
    if (seen.has(id)) return
    seen.add(id)
    for (const child of children.get(id) ?? []) walk(child)
    out.push(id)
  }
  walk(pid)
  return out
}

/** Ends a process with every process it started. Safe to call for one that is already gone. */
export function endTree(pid, platform = process.platform) {
  if (!Number.isInteger(pid) || pid <= 1) return
  if (platform === 'win32') {
    spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true })
    return
  }
  const listed = spawnSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' }).stdout ?? ''
  const processes = listed
    .split('\n')
    .map((line) => line.trim().split(/\s+/).map(Number))
    .filter(([p]) => Number.isInteger(p))
    .map(([p, ppid]) => ({ pid: p, ppid }))
  // The group first: a child whose own parent has ended is in no tree, but still in the group.
  for (const id of [-pid, ...descendants(pid, processes)]) {
    try {
      process.kill(id, 'SIGKILL')
    } catch {
      // It has ended already.
    }
  }
}

const SECRET = /((?:token|key|password|passwd|secret|credential|authorization)[\w-]*\s*[=:\s]\s*)("[^"]*"|'[^']*'|\S+)/gi
/** A command line to show or store: without values that follow a name like token or password, and not too long. */
export const shownCommand = (text, max = 200) => {
  const clean = String(text).replace(SECRET, '$1…').replace(/\s+/g, ' ').trim()
  return clean.length > max ? `${clean.slice(0, max)}…` : clean
}
/** The same for a line from the list of processes: without the folders of its program, or a long path is all that shows. */
export const shownProcess = (text, max) => shownCommand(text.replace(/^(?:"[^"]*[\\/]([^"\\/]+)"|\S*[\\/](\S+))/, '$1$2'), max)
