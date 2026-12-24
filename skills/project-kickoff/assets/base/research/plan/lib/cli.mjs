// The small command-line helpers every script of research/plan shares.
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

/** Wrong use, or something the script refuses to do. Ends with exit code 2. */
export class UsageError extends Error {}

/** The project's root: two folders above research/plan, or the folder given with --root (for tests). */
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')

/**
 * Reads the command line. `options` are node:util's parseArgs options; --root is added, and run() has
 * answered --help before.
 * `positionals` holds an example of each argument that must be there: ['S-001'].
 */
export function readArgs(argv, { options = {}, positionals = [] } = {}) {
  let parsed
  try {
    parsed = parseArgs({
      args: argv,
      options: { ...options, root: { type: 'string' } },
      allowPositionals: true,
      strict: true,
    })
  } catch (error) {
    throw new UsageError(error.message.split('\n')[0])
  }
  const { values, positionals: given } = parsed
  if (given.length !== positionals.length)
    throw new UsageError(
      positionals.length
        ? `expected one id such as ${positionals.join(' ')}, got ${given.length ? given.join(' ') : 'none'}`
        : `unexpected argument ${given[0]}`,
    )
  return { ...values, positionals: given, root: values.root ? resolve(values.root) : projectRoot }
}

/** True when this module is the program node was started with, not an import. */
export function isMain(metaUrl) {
  if (!process.argv[1]) return false
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(metaUrl))
  } catch {
    return false
  }
}

/** Runs a command and turns its outcome into an exit code: 0 or 1 from `main`, 2 for wrong use. */
export async function run(name, usage, main) {
  try {
    const args = process.argv.slice(2)
    if (args.includes('--help') || args.includes('-h')) {
      console.log(usage)
      return
    }
    process.exitCode = (await main(args)) ?? 0
  } catch (error) {
    const expected = error instanceof UsageError || Boolean(error?.syscall)
    console.error(`${name}: ${expected ? error.message : (error?.stack ?? error)}`)
    if (error instanceof UsageError) console.error(`${name}: --help shows the options`)
    process.exitCode = expected ? 2 : 1
  }
}

/** "1 file", "2 files". */
export const count = (n, word, plural = `${word}s`) => `${n} ${n === 1 ? word : plural}`

/** Splits "a; b" as the brief scripts take lists. */
export const splitList = (text) =>
  (text ?? '')
    .split(';')
    .map((item) => item.trim())
    .filter(Boolean)

/** The text of a file with LF line ends, or null when it does not exist. */
export function readText(path) {
  try {
    return readFileSync(path, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

/**
 * Writes only when the content changes, so that a running check is not disturbed. True when it wrote.
 * The new text goes into a file beside the old one, which then takes its place: a crash or a full disk
 * leaves the old file whole.
 */
export function writeText(path, text) {
  if (readText(path) === text) return false
  mkdirSync(dirname(path), { recursive: true })
  const half = `${path}.${process.pid}.tmp`
  try {
    writeFileSync(half, text)
    replace(half, path)
  } catch (error) {
    rmSync(half, { force: true })
    throw error
  }
  return true
}

/** On Windows a file that a virus scanner or an editor is reading cannot be replaced for a moment. */
function replace(from, to, tries = 10) {
  try {
    renameSync(from, to)
  } catch (error) {
    if (tries <= 1 || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50)
    replace(from, to, tries - 1)
  }
}

export const toJson = (value) => `${JSON.stringify(value, null, 2)}\n`

/** Letters and digits only, so that a formatter that moves stars and spaces changes nothing. */
const fingerprint = (text) =>
  createHash('sha256').update(text.replace(/[^\p{L}\p{N}]+/gu, '')).digest('hex').slice(0, 16)
const SEAL = /\n<!-- Rendered\. Fingerprint: ([0-9a-f]{16})\. -->\s*$/

/**
 * A brief goes to its file, or with `stdout` to the terminal. The file ends with its fingerprint: a brief
 * somebody changed by hand no longer fits it, and is written over only with `force`.
 */
export function emit(root, relativePath, text, { stdout, force } = {}) {
  if (stdout) {
    process.stdout.write(text)
    return
  }
  const path = join(root, ...relativePath.split('/'))
  const old = readText(path)
  if (old !== null && !force && SEAL.exec(old)?.[1] !== fingerprint(old.replace(SEAL, '')))
    throw new UsageError(
      `${relativePath} was changed by hand. Put the change in the plan or in --notes, or write over it with --force`,
    )
  writeText(path, `${text}\n<!-- Rendered. Fingerprint: ${fingerprint(text)}. -->\n`)
  console.log(relativePath)
}
