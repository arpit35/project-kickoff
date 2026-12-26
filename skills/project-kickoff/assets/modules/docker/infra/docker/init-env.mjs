// Writes the root's .env for the local stack: every variable of the example files, with a new random value wherever
// they say CHANGE_ME. It never changes a value that is already there and never prints one. Run it again after an update:
// it adds what is new.
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HELP = `
node infra/docker/init-env.mjs

Creates .env in the repository's root, or adds to it what is missing, from .env.example and every env.example under
infra/. A value CHANGE_ME becomes a random secret. Exit 0 when .env is ready, 2 when it cannot be written safely.
`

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

/** Whether git would commit .env. A folder without git has nothing to commit to. */
const committable = (root) =>
  spawnSync('git', ['check-ignore', '-q', '.env'], { cwd: root, windowsHide: true }).status === 1

export function main(root = ROOT) {
  const examples = examplesOf(root)
  if (!examples.length) {
    console.error('init-env: there is no .env.example')
    return 2
  }
  if (committable(root)) {
    console.error('init-env: git does not ignore .env, so the secrets could be committed; add .env to .gitignore first')
    return 2
  }
  const path = join(root, '.env')
  if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) {
    console.error(
      'init-env: .env is a link, and its target may belong to something else; put a file of its own there first',
    )
    return 2
  }
  const before = existsSync(path) ? readFileSync(path, 'utf8') : ''
  const { text, added, secrets } = merge(
    before,
    examples.map((file) => readFileSync(file, 'utf8')),
  )
  if (!added.length && !secrets.length) {
    console.log('init-env: .env has every variable already')
    return 0
  }
  // Written beside it and then renamed, so that a full disk or a crash cannot leave half of the only copy of the keys.
  // Only this user may read it. Windows has no such mode and keeps the rights of the folder.
  const next = `${path}.${process.pid}.tmp`
  writeFileSync(next, text, { mode: 0o600 })
  renameSync(next, path)
  console.log(`init-env: ${relative(root, path)}: ${added.length} variables added, ${secrets.length} secrets made`)
  return 0
}

/** Whether the script at `url` is the one that was started, also through a linked folder. */
export const isMain = (url) =>
  Boolean(process.argv[1]) &&
  existsSync(process.argv[1]) &&
  realpathSync.native(process.argv[1]) === realpathSync.native(fileURLToPath(url))

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2)
  if (args.includes('--help') || args.includes('-h')) console.log(HELP.trim())
  else if (args.length) {
    console.error('init-env: takes no arguments; see --help')
    process.exitCode = 2
  } else process.exitCode = main()
}
