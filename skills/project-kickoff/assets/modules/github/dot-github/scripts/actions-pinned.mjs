// Fails when a GitHub Actions `uses:` could change under us. Every action and reusable workflow has to name a full
// 40-character commit SHA, with a `# vX.Y.Z` comment for people and Renovate, and every `docker://` step an image
// digest. A tag or a branch can be moved to other code by whoever takes over the action's repository, and that code
// would then run with this repository's token. A local action (`./…`) is pinned by this repository's own commit, so it is
// read for what it calls in turn.
// A `uses:` in a form this script cannot read (a flow mapping, a quoted key) fails too: what is not read is not trusted.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

import { ROOT, run, slashes, UsageError } from './shared.mjs'

const HELP = `
node .github/scripts/actions-pinned.mjs            checks the workflows, and every local action they call
node .github/scripts/actions-pinned.mjs <file…>    checks these files, and the local actions they call

Exit 0 when every reference is pinned, 1 when one is not, 2 for wrong use.
`

const COMMIT_SHA = /^[0-9a-f]{40}$/
const IMAGE_DIGEST = /@sha256:[0-9a-f]{64}$/
const VERSION_COMMENT = /^#\s*v?\d+(?:\.\d+)*\b/
// `uses:` as a step or job key, its value perhaps quoted, perhaps followed by a comment.
const USES_LINE = /^\s*(?:-\s+)?uses:\s*(['"]?)([^'"\s#]+)\1\s*(#.*)?$/
// Any line that holds a `uses` key, in block or flow style, the key quoted or not.
const USES_KEY = /^\s*(?:-\s+)?(?:(?:[\w-]+\s*:\s*)?\{(?:.*[,{])?\s*)?(?:uses|"uses"|'uses')\s*:/
const UNREADABLE = 'cannot be checked in this form: write `uses: owner/repo@<commit SHA> # vX.Y.Z` on its own line'

/** Why a `uses:` reference is not safely pinned, or null when it is. */
export function checkUses(ref, comment = '') {
  if (ref.startsWith('./')) return null
  if (ref.startsWith('docker://')) {
    return IMAGE_DIGEST.test(ref) ? null : 'docker:// image is not pinned to an @sha256 digest'
  }
  const at = ref.lastIndexOf('@')
  if (at < 0) return 'no @ref: pin it to a full commit SHA'
  const pin = ref.slice(at + 1)
  if (!COMMIT_SHA.test(pin)) return `@${pin} is not a full 40-character commit SHA`
  if (!VERSION_COMMENT.test(comment.trim())) return 'the SHA has no "# vX.Y.Z" comment naming the release'
  return null
}

/**
 * What one workflow or action file refers to: `{ references, findings: [{ line, ref, reason }], local: [{ line, ref }] }`.
 * `local` are the `./…` references, whose files have to be read as well.
 */
export function scanText(text) {
  const result = { references: 0, findings: [], local: [] }
  text.split(/\r?\n/).forEach((raw, i) => {
    // The image of an action that is a container (`runs.image` in action.yml).
    const image = /^\s*image:\s*(['"]?)(docker:\/\/[^'"\s#]+)\1/.exec(raw)
    if (!image && !USES_KEY.test(raw)) return
    result.references += 1
    const m = image ?? USES_LINE.exec(raw)
    const ref = m ? m[2] : raw.trim()
    if (ref.startsWith('./')) result.local.push({ line: i + 1, ref })
    const reason = m ? checkUses(ref, image ? '' : m[3]) : UNREADABLE
    if (reason) result.findings.push({ line: i + 1, ref, reason })
  })
  return result
}

/** The file behind `./…`, seen from the root: a workflow, or the action.yml of a folder. Null when there is none. */
function fileOf(root, ref) {
  const path = join(root, ref)
  const files = /\.ya?ml$/.test(ref) ? [path] : [join(path, 'action.yml'), join(path, 'action.yaml')]
  return files.find((file) => existsSync(file)) ?? null
}

/** The workflows of a repository, and the actions in the folder where GitHub's own guide puts them. */
function defaultFiles(root) {
  const list = (folder, wanted) => {
    const dir = join(root, '.github', folder)
    const names = existsSync(dir) ? readdirSync(dir, { recursive: true }).map(slashes) : []
    return names
      .filter((name) => wanted.test(name))
      .sort()
      .map((name) => join(dir, name))
  }
  return [...list('workflows', /^[^/]+\.ya?ml$/), ...list('actions', /(^|\/)action\.ya?ml$/)]
}

export function main(argv, root = ROOT) {
  for (const file of argv) if (!existsSync(file)) throw new UsageError(`actions-pinned: no such file: ${file}`)
  // Grows while it is read: each local reference adds its file, once.
  const files = new Set(argv.length ? argv.map((file) => resolve(file)) : defaultFiles(root))
  let references = 0
  let unpinned = 0
  for (const file of files) {
    const found = scanText(readFileSync(file, 'utf8'))
    references += found.references
    for (const { line, ref } of found.local) {
      const target = fileOf(root, ref)
      if (target) files.add(target)
      else found.findings.push({ line, ref, reason: 'is not in this repository, so what it runs cannot be checked' })
    }
    for (const { line, ref, reason } of found.findings) {
      unpinned += 1
      console.error(`${slashes(relative(root, file))}:${line}: ${ref}: ${reason}`)
    }
  }
  const verdict = unpinned ? `${unpinned} unpinned` : 'all pinned'
  console.log(`actions-pinned: ${references} references in ${files.size} files, ${verdict}`)
  return unpinned ? 1 : 0
}

run(import.meta.url, HELP, main)
