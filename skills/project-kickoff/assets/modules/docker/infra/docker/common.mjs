// What the scripts of the stack share: where a setting comes from, how a program is started, and what a message may
// say. A secret is never an argument of a program, because every user of a machine can list those, and never printed.
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

/** The repository's root, two folders above this one. */
export const ROOT = resolve(fileURLToPath(new URL('../../', import.meta.url)))
/** What an example file says for a secret. */
export const PLACEHOLDER = 'CHANGE_ME'
const LINE = /^[ \t]*(?:export[ \t]+)?([A-Za-z_]\w*)[ \t]*=(.*)$/

/** What a .env file sets, as Docker Compose reads it: `{ name: value }`, without quotes and comments behind a value. */
export function valuesOf(text) {
  const values = {}
  for (const line of text.split(/\r?\n/)) {
    const [, name, raw] = LINE.exec(line) ?? []
    if (!name) continue
    const quoted = /^\s*(["'])(.*?)\1/.exec(raw)
    values[name] = quoted ? quoted[2] : raw.replace(/(^|\s)#.*$/, '').trim()
  }
  return values
}

/** The example files, the root's first. */
export function examplesOf(root) {
  const files = [join(root, '.env.example')]
  const infra = join(root, 'infra')
  if (existsSync(infra)) {
    const names = readdirSync(infra, { recursive: true }).filter((name) => /(^|[\\/])env\.example$/.test(name))
    files.push(...names.sort().map((name) => join(infra, name)))
  }
  return files.filter((file) => existsSync(file))
}

/**
 * The new text of .env: `{ text, added: [names], secrets: [names] }`. A comment travels with the variable below it.
 * Hexadecimal digits, because they need no quoting in a shell, a URL or this file.
 */
export function merge(current, examples, random = () => randomBytes(32).toString('hex')) {
  const added = []
  const secrets = []
  const fill = (name, value) => {
    if (!value.includes(PLACEHOLDER)) return value
    secrets.push(name)
    return value.replaceAll(PLACEHOLDER, random())
  }
  const known = new Set()
  // A copy of the example may still hold the placeholder, which is not a value.
  const lines = current.split(/\r?\n/).map((line) => {
    const [, name, value] = LINE.exec(line) ?? []
    if (!name) return line
    known.add(name)
    return value.includes(PLACEHOLDER) ? `${name}=${fill(name, value)}` : line
  })
  while (lines.at(-1) === '') lines.pop()
  for (const example of examples) {
    let comment = []
    for (const line of example.split(/\r?\n/)) {
      const [, name, value] = LINE.exec(line) ?? []
      if (!name) {
        comment = /^\s*#/.test(line) ? [...comment, line] : []
        continue
      }
      if (!known.has(name)) {
        known.add(name)
        added.push(name)
        lines.push(...comment, `${name}=${fill(name, value)}`)
      }
      comment = []
    }
  }
  return { text: `${lines.join('\n')}\n`, added, secrets }
}

/** What CI and the scripts here know about the stack besides its Compose files. */
export const SETTINGS = 'research/delivery/steps/docker.ci.json'

/** What a script says no to: one line for the person, and the exit code. */
export class Refusal extends Error {
  constructor(message, code = 1) {
    super(message)
    this.code = code
  }
}

/** A mistake in how a script was called: one line, and exit code 2. */
export const wrongUse = (message) => new Refusal(message, 2)

/**
 * The settings that differ from machine to machine. A value comes from the environment, from the file that NAME_FILE
 * names (how many hosts hand over a secret), or from the root's .env, in this order. `secret` is `get` for a value that
 * no message may hold; `hide` takes those out of a text.
 */
export function settingsOf({ root = ROOT, env = process.env } = {}) {
  const path = join(root, '.env')
  const written = existsSync(path) ? valuesOf(readFileSync(path, 'utf8')) : {}
  const secrets = new Set()
  const from = (name) => env[name] || written[name]
  const fromFile = (name) => {
    const file = from(`${name}_FILE`)
    if (!file) return ''
    try {
      return readFileSync(file, 'utf8').trim()
    } catch (error) {
      throw new Refusal(`${name}_FILE names a file that cannot be read (${error.code})`)
    }
  }
  const get = (name, fallback = '') => env[name] || fromFile(name) || written[name] || fallback
  const secret = (name) => {
    const value = get(name)
    if (value) secrets.add(value)
    return value
  }
  const hide = (text) => [...secrets].reduce((all, value) => all.replaceAll(value, '***'), String(text))
  return { get, secret, hide }
}

/** The settings of the stack in the repository, the same on every machine, or none where there is no such file. */
export function readSettings(root) {
  const file = join(root, SETTINGS)
  if (!existsSync(file)) return {}
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    throw wrongUse(`${SETTINGS} is not valid JSON: ${error.message}`)
  }
}

/**
 * Runs a program: `{ ok, missing, out, err }`, and never throws. With `show` its output goes to the terminal instead.
 * The tests hand in one of their own.
 */
export function runProgram(
  command,
  args,
  { cwd, input, show = false, windowsVerbatimArguments = false, env, timeoutMs } = {},
) {
  const { status, stdout, stderr, error } = spawnSync(command, args, {
    cwd,
    input,
    windowsVerbatimArguments,
    encoding: 'utf8',
    windowsHide: true,
    timeout: timeoutMs,
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, ...env },
    stdio: show ? 'inherit' : 'pipe',
  })
  return {
    ok: status === 0 && !error,
    missing: error?.code === 'ENOENT',
    out: stdout ?? '',
    err: stderr || (error?.message ?? ''),
  }
}

/**
 * Starts a program: `{ stdin, stdout, ended }`, where `ended` gives `{ status, stderr }` and never fails. The scripts
 * take this function as a parameter, so that their tests need no Docker.
 */
export function startProgram(command, args, { env = {}, cwd = ROOT } = {}) {
  const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, windowsHide: true })
  let stderr = ''
  child.stderr.setEncoding('utf8').on('data', (text) => {
    stderr = (stderr + text).slice(-8000)
  })
  // The program ended before it had read everything. Its status says why.
  child.stdin.on('error', () => {})
  const ended = new Promise((resolve) => {
    child.on('error', (error) =>
      resolve({ status: null, stderr: error.code === 'ENOENT' ? `${command} is not installed` : error.message }),
    )
    child.on('close', (status) => resolve({ status, stderr }))
  })
  return { stdin: child.stdin, stdout: child.stdout, ended, stop: () => child.kill() }
}

/** Waits for a program that was started: `{ status, stdout, stderr }`. */
export async function finish(running, input = '') {
  running.stdin.end(input)
  const parts = []
  for await (const part of running.stdout) parts.push(Buffer.from(part))
  return { stdout: Buffer.concat(parts).toString('utf8').trim(), ...(await running.ended) }
}

/** Docker's builder compares paths by letter, and a terminal may hand us `c:` where Docker says `C:`. */
export const upperDrive = (path) => path.replace(/^[a-z]:/, (drive) => drive.toUpperCase())

export const linesOf = (text) => text.split(/\r?\n/).filter((line) => line.trim())
export const lastLine = (text) => linesOf(text).at(-1)?.trim() ?? ''
export const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`

/** The last lines of what a program complained about, short enough for a message. */
export const complaint = ({ status, stderr }) => `${stderr.trim().slice(-500) || 'it said nothing'} (exit ${status})`

/** The options of a script, as node:util reads them; a wrong one is a wrong use. */
export function optionsOf(argv, options) {
  try {
    return parseArgs({ args: argv, options }).values
  } catch (error) {
    throw new Refusal(`${error.message.split('. ')[0]}; see --help`, 2)
  }
}

/** Whether the script at `url` is the one that was started, also through a linked folder. */
export const isMain = (url) =>
  Boolean(process.argv[1]) &&
  existsSync(process.argv[1]) &&
  realpathSync.native(process.argv[1]) === realpathSync.native(fileURLToPath(url))

/** Runs `main(argv)` when the script at `url` was started, and turns a refusal into one line and its exit code. */
export async function runMain(url, help, main) {
  if (!isMain(url)) return
  const argv = process.argv.slice(2)
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(help.trim())
    return
  }
  try {
    process.exitCode = await main(argv)
  } catch (error) {
    if (!(error instanceof Refusal)) throw error
    console.error(error.message)
    process.exitCode = error.code
  }
}
