// What a slice changed outside its write set. The lanes (worktree.mjs check) and the validator's brief both ask here,
// so that they say the same.
import { inWriteSet, matcher } from './globs.mjs'
import { PROOFS } from './proofs.mjs'

/** Every slice writes these, whatever its write set says. */
const COMMON = ['research/delivery/reports/', 'research/delivery/briefs/', PROOFS]

/** The paths that the "Write set" of a brief allows: not those it names as another slice's. */
export function writeSetIn(brief) {
  const section = /^#+[^\n]*write set[^\n]*\n([\s\S]*?)(?=^#|(?![\s\S]))/im.exec(brief)?.[1] ?? ''
  const allows = section.split('\n').filter((line) => !/^\W*not yours\b/i.test(line)).join('\n')
  return [...allows.matchAll(/`([^`\s]+)`/g)].map((m) => m[1])
}

/**
 * Whether a report speaks of a path: by its name, or in backticks by a folder (`docs/guide/`) or a pattern
 * (`web/{en,de}.json`). A bare word is no folder, and a pattern without a name at its start would mean everything.
 */
function namedIn(report) {
  const wide = [...report.matchAll(/`([^`\s]+)`/g)].map((m) => m[1]).filter((text) => /^[^*{}/]+\/|^[^*{}/]+[*{]/.test(text) && /\/$|[*{]/.test(text))
  const isWide = wide.flatMap((pattern) => {
    try {
      return [matcher([pattern])]
    } catch {
      return [] // no pattern after all, such as a piece of code
    }
  })
  return (path) => report.includes(path) || isWide.some((matches) => matches(path))
}

/** Of the changed paths: which lie outside, and which of these the report does not name. */
export function outsideWriteSet(changed, { writeSet, appendOnly = [], report = '' }) {
  const isCommon = matcher([...COMMON, ...appendOnly])
  const isNamed = namedIn(report)
  const outside = changed.filter((path) => !isCommon(path) && !inWriteSet(writeSet, path))
  return { outside, unexplained: outside.filter((path) => !isNamed(path)) }
}
