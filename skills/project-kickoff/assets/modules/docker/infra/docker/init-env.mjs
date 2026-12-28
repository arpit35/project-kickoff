// Writes the root's .env for the local stack: every variable of the example files, with a new random value wherever
// they say CHANGE_ME. It never changes a value that is already there and never prints one. Run it again after an update:
// it adds what is new. A stack without a secret can do without this script.
import { spawnSync } from 'node:child_process'
import { existsSync, lstatSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'

import { examplesOf, isMain, merge, ROOT } from './common.mjs'

// They stood here once, and a project's own scripts may still ask here.
export { examplesOf, isMain, merge, PLACEHOLDER, ROOT, valuesOf } from './common.mjs'

const HELP = `
node infra/docker/init-env.mjs

Creates .env in the repository's root, or adds to it what is missing, from .env.example and every env.example under
infra/. A value CHANGE_ME becomes a random secret. Exit 0 when .env is ready, 2 when it cannot be written safely.
`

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

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2)
  if (args.includes('--help') || args.includes('-h')) console.log(HELP.trim())
  else if (args.length) {
    console.error('init-env: takes no arguments; see --help')
    process.exitCode = 2
  } else process.exitCode = main()
}
