// Runs a checker of CI on this computer, in the very image that security.yml uses: what it finds is known before the push
// and not after it. The image stands in the workflow alone, so the update bot moves one line and both follow.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { ROOT, run, UsageError } from './shared.mjs'
import { parseYaml } from './workflow-yaml.mjs'

const HELP = `
node .github/scripts/ci-image.mjs <name> [--entrypoint <program>] [word …]

  <name>   the last part of the image's name in .github/workflows/security.yml, for example actionlint

The repository is at /repo, to be read only. Needs Docker. Exit: what the program says, 2 for wrong use.
`

const WORKFLOW = '.github/workflows/security.yml'

/** `ghcr.io/a/bot:1.2@sha256:…` is called bot. */
const nameOf = (image) => image.split('@')[0].split('/').at(-1).split(':')[0]

/** The images of a workflow by name: its `…_IMAGE` values, and those that a step uses itself. */
export function imagesOf(text) {
  const { env = {}, jobs = {} } = parseYaml(text)
  const used = Object.values(jobs).flatMap(({ steps = [] }) => steps.map(({ uses }) => String(uses ?? '')))
  const images = [
    ...Object.entries(env).flatMap(([key, value]) => (key.endsWith('_IMAGE') ? [value] : [])),
    ...used.flatMap((uses) => (uses.startsWith('docker://') ? [uses.slice('docker://'.length)] : [])),
  ]
  return Object.fromEntries(images.map((image) => [nameOf(image), image]))
}

/** The words after `docker`. */
export function wordsFor(image, words, root) {
  const entry = words[0] === '--entrypoint' ? words.slice(0, 2) : []
  return ['run', '--rm', '-v', `${root}:/repo:ro`, '-w', '/repo', ...entry, image, ...words.slice(entry.length)]
}

export function main([name, ...words], { root = ROOT, start = spawnSync } = {}) {
  if (!name) throw new UsageError('ci-image: which image? See --help')
  const file = join(root, WORKFLOW)
  if (!existsSync(file)) throw new UsageError(`ci-image: ${WORKFLOW} is missing`)
  const images = imagesOf(readFileSync(file, 'utf8'))
  if (!images[name])
    throw new UsageError(`ci-image: ${WORKFLOW} names no image "${name}", only ${Object.keys(images).join(', ')}`)
  const { status, error } = start('docker', wordsFor(images[name], words, root), { stdio: 'inherit' })
  if (error) throw new UsageError(`ci-image: Docker does not answer: ${error.message}`)
  return status ?? 1
}

run(import.meta.url, HELP, main)
