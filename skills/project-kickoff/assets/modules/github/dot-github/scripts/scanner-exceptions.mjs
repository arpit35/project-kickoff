// Holds the accepted findings of the image and dependency scanner to the rule in .github/scanners/trivyignore.yaml: each
// one says what it is, why it is accepted, and until when. An exception without an end is forgotten, and then it hides
// the day a fix is out or the risk has changed. Trivy itself stops honouring an entry after `expired_at`.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { configIfAny } from './ci-config.mjs'
import { ROOT, run } from './shared.mjs'
import { isMapping, parseYaml } from './workflow-yaml.mjs'

const HELP = `
node .github/scripts/scanner-exceptions.mjs

Checks .github/scanners/trivyignore.yaml. Exit 0 when every exception has its reason and an end that is near enough
(security.exceptionDays in .github/ci.config.json, 90 by default), 1 when one does not.
`

const FILE = '.github/scanners/trivyignore.yaml'
const KINDS = ['vulnerabilities', 'misconfigurations', 'secrets', 'licenses']
const DAY = 24 * 60 * 60 * 1000

/** What is wrong with the exceptions in a parsed trivyignore.yaml, as sentences. */
export function problemsOf(doc, now = new Date(), maxDays = 90) {
  if (doc === null) return []
  if (!isMapping(doc)) return ['is not a mapping of kinds to lists']
  const problems = []
  for (const [kind, entries] of Object.entries(doc)) {
    if (!KINDS.includes(kind)) problems.push(`${kind}: is not one of ${KINDS.join(', ')}`)
    if (entries === null) continue
    if (!Array.isArray(entries)) {
      problems.push(`${kind}: is not a list of entries`)
      continue
    }
    for (const [i, entry] of entries.entries()) {
      const id = isMapping(entry) && entry.id ? entry.id : `${kind}[${i}]`
      if (!isMapping(entry) || !entry.id) problems.push(`${id}: has no id`)
      if (!entry?.statement || String(entry.statement).trim().length < 20) {
        problems.push(`${id}: needs a statement: why it is accepted, and who agreed`)
      }
      const until = Date.parse(entry?.expired_at ?? '')
      if (Number.isNaN(until)) problems.push(`${id}: needs expired_at, a date as YYYY-MM-DD`)
      else if (until < now.getTime())
        problems.push(`${id}: expired on ${entry.expired_at}: fix it, or ask the owner again`)
      else if (until - now.getTime() > maxDays * DAY) problems.push(`${id}: expires more than ${maxDays} days from now`)
    }
  }
  return problems
}

export function main(_argv, { root = ROOT, now } = {}) {
  const path = join(root, FILE)
  if (!existsSync(path)) {
    console.log('scanner-exceptions: no exceptions file')
    return 0
  }
  const maxDays = configIfAny(root)?.security?.exceptionDays
  let problems
  try {
    problems = problemsOf(parseYaml(readFileSync(path, 'utf8')), now, maxDays)
  } catch (error) {
    problems = [`cannot be read: ${error.message}`]
  }
  for (const problem of problems) console.error(`${FILE}: ${problem}`)
  console.log(
    `scanner-exceptions: ${problems.length ? `${problems.length} problems` : 'every exception has a reason and an end'}`,
  )
  return problems.length ? 1 : 0
}

run(import.meta.url, HELP, main)
