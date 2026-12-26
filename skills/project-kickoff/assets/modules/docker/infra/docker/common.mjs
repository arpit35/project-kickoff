// What the scripts of the stack share: where a setting comes from, how a program is started, and what a message may
// say. A secret is never an argument of a program, because every user of a machine can list those, and never printed.
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

import { isMain, ROOT, valuesOf } from './init-env.mjs'

/** What a script says no to: one line for the person, and the exit code. */
export class Refusal extends Error {
  constructor(message, code = 1) {
    super(message)
    this.code = code
  }
}

/**
 * The settings of the stack. A value comes from the environment, from the file that NAME_FILE names (how many hosts hand
 * over a secret), or from the root's .env, in this order. `secret` is `get` for a value that no message may hold;
 * `hide` takes those out of a text.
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
