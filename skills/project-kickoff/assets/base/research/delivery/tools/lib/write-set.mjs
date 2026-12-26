// What a slice changed outside its write set. The lanes (worktree.mjs check) and the validator's brief both ask here,
// so that they say the same.
import { inWriteSet, matcher } from './globs.mjs'

/** Every slice writes these, whatever its write set says. */
const COMMON = ['research/delivery/reports/', 'research/delivery/briefs/']

/** The paths that the "Write set" of a brief allows: not those it names as another slice's. */
export function writeSetIn(brief) {
  const section = /^#+[^\n]*write set[^\n]*\n([\s\S]*?)(?=^#|(?![\s\S]))/im.exec(brief)?.[1] ?? ''
  const allows = section.split('\n').filter((line) => !/^\W*not yours\b/i.test(line)).join('\n')
  return [...allows.matchAll(/`([^`\s]+)`/g)].map((m) => m[1])
}

/** Of the changed paths: which lie outside, and which of these the report does not name. */
export function outsideWriteSet(changed, { writeSet, appendOnly = [], report = '' }) {
  const isCommon = matcher([...COMMON, ...appendOnly])
  const outside = changed.filter((path) => !isCommon(path) && !inWriteSet(writeSet, path))
  return { outside, unexplained: outside.filter((path) => !report.includes(path)) }
}
