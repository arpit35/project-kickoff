#!/usr/bin/env node
// The marks that an unfinished merge leaves in a file. `git diff --check` finds them only in files git already knows.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { runAsProgram } from './lib/cli.mjs'
import { ROOT, UsageError, changedSince } from './lib/repo.mjs'

export const HELP = `usage: node research/delivery/tools/conflict-markers.mjs --base <commit>

Looks through every file that was changed or added since the commit. Exit: 0 none, 1 some, 2 wrong use.`

// The line of equal signs between the two sides is also how some documents underline a title, so it does not count.
const MARK = /^(?:<{7}|>{7})(?: |$)/

export function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(HELP)
    return 0
  }
  if (argv.length !== 2 || argv[0] !== '--base') throw new UsageError('--base <commit> is needed, and nothing else')
  let found = 0
  for (const { path, deleted, noFile } of changedSince(argv[1])) {
    if (deleted || noFile) continue
    const bytes = readFileSync(join(ROOT, path))
    if (bytes.subarray(0, 8_000).includes(0)) continue // not a text
    const lines = bytes.toString('utf8').split(/\r?\n/).flatMap((line, i) => (MARK.test(line) ? [`${path}:${i + 1}`] : []))
    if (!lines.length) continue
    found += 1
    console.log(`error: ${lines.slice(0, 3).join(' and ')} have the marks of an unfinished merge`)
  }
  return found ? 1 : 0
}

runAsProgram(import.meta.url, 'conflict-markers', main)
