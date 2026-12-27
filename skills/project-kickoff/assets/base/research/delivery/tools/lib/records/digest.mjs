// The short rules that go into every brief are written by hand from sections of the delivery process. A copy that nobody
// compares goes stale without a sign, so its comment says from which text it was made, and a check compares the two.
import { createHash } from 'node:crypto'

import { read } from '../slice-reports.mjs'

export const DIGEST = 'research/delivery/templates/standing-rules-digest.md'
const STAMP = /<!-- made from: (\S+) sections? ([\d, and]+?) @ (\w+) -->/
const COMMAND = 'node research/delivery/tools/check-records.mjs --digest'

/** Where a text says it comes from: `{ text, file, sections, stamp }`, or null without the line. */
function source(root) {
  const text = read(root, DIGEST)
  const [, file, sections, stamp] = STAMP.exec(text ?? '') ?? []
  return file ? { text, file, sections: sections.trim(), stamp } : null
}

/** The hash of the named sections, without what a formatter changes; `missing` are those the file does not have. */
function hashOf(root, { file, sections }) {
  const parts = (read(root, file) ?? '').split(/^(?=## )/m)
  const missing = []
  const words = (sections.match(/\d+/g) ?? []).map((n) => {
    const part = parts.find((p) => p.startsWith(`## ${n}. `))
    if (!part) missing.push(n)
    return (part ?? '').replace(/\s+/g, ' ').replace(/-{3,}/g, '---').trim()
  })
  return { hash: createHash('sha256').update(words.join('\n')).digest('hex').slice(0, 12), missing }
}

/** What to say about the short rules; nothing in a project whose rules carry no such line. */
export function digestNotes(root) {
  const made = source(root)
  if (!made) return []
  const { hash } = hashOf(root, made)
  if (made.stamp === hash) return []
  const from = `sections ${made.sections} of ${made.file}`
  return [
    made.stamp === 'new'
      ? `to do: ${DIGEST}: nobody has compared it with ${from} yet. Compare both, then ${COMMAND}`
      : `to do: ${DIGEST}: ${from} have changed since it was made, and every brief carries it: compare both, then ${COMMAND}`,
  ]
}

/** The short rules with the stamp of the process as it is now: `{ text, problems }`. */
export function renewDigest(root) {
  const made = source(root)
  if (!made) return { problems: [`${DIGEST}: has no line "<!-- made from: research/plan/delivery-process.md sections 1, 3 @ new -->"`] }
  const { hash, missing } = hashOf(root, made)
  if (missing.length) return { problems: [`${DIGEST}: ${made.file} has no section ${missing.join(', ')}`] }
  return { problems: [], text: made.text.replace(STAMP, (line) => line.replace(/@ \w+ -->$/, `@ ${hash} -->`)) }
}
