#!/usr/bin/env node
// Whether an image gets every file that its code imports, read from the Dockerfile without building it. A file outside the
// folders that are copied is there on the developer's computer and missing in the image, and otherwise only the build of
// the image says so: minutes later, or at the milestone. And whether it gets files that it does not need: with the tests
// or a report among them, each run and each changed test makes the image again from that line on.
import { existsSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'

import { runAsProgram, short } from './lib/cli.mjs'
import { loadConfig } from './lib/config.mjs'
import { escapeRegExp, matcher } from './lib/globs.mjs'
import { importGraph } from './lib/imports.mjs'
import { ROOT, UsageError, git, treeMap } from './lib/repo.mjs'
import { importSettings } from './lib/select.mjs'

export const HELP = `usage: node research/delivery/tools/image-imports.mjs --dockerfile <file> --files <pattern> [more patterns]

Names every import of these files that leads to a file of the repository which the Dockerfile does not copy or
.dockerignore keeps out, and each of these files that .dockerignore keeps out itself: name what the build needs. Then
what it copies and has no use for: tests (the patterns under "tests" of the steps) and files that git ignores. The
context is the repository's root. What an import means comes from verify.imports.
Exit: 0 the image has what it needs and no more, 1 it has not, 2 wrong use.`

/** Docker's own patterns: like a shell's, with [ab] for one of these letters. What it names counts with all inside it. */
function dockerPattern(pattern) {
  const plain = posix.normalize(pattern.replace(/^\//, '')).replace(/\/$/, '')
  if (plain === '.' || plain === '') return /^/
  const parts = plain.split(/(\*\*\/|\*\*|\*|\?|\[[^\]]+\])/)
  const words = { '**/': '(?:.*/)?', '**': '.*', '*': '[^/]*', '?': '[^/]' }
  return new RegExp(`^${parts.map((p) => words[p] ?? (/^\[.+\]$/.test(p) ? p : escapeRegExp(p))).join('')}(?:/|$)`)
}

/** What a Dockerfile copies from the repository, as patterns. A stage's own files (--from) are none of it. */
export function copiedBy(dockerfile) {
  const lines = dockerfile.replace(/^\s*#.*\n/gm, '').replace(/\\\r?\n/g, ' ').split(/\r?\n/)
  const values = {}
  const filled = (text) => text.replace(/\$(?:\{(\w+)\}|(\w+))/g, (all, a, b) => values[a ?? b] ?? all)
  return lines.flatMap((line) => {
    const [, word, rest = ''] = /^\s*(\w+)\s+(.*)$/.exec(line) ?? []
    if (/^ARG$/i.test(word)) for (const [, name, value] of rest.matchAll(/(\w+)=("[^"]*"|\S+)/g)) values[name] ??= filled(value.replace(/^"|"$/g, ''))
    if (!/^(?:COPY|ADD)$/i.test(word ?? '')) return []
    const flags = rest.match(/^(?:--\S+\s+)*/)[0]
    if (/--from=/.test(flags)) return []
    const paths = rest.slice(flags.length).trim()
    const words = paths.startsWith('[') ? JSON.parse(paths) : paths.split(/\s+/)
    return words.slice(0, -1).map(filled).filter((p) => !/^\w+:\/\/|^<</.test(p))
  })
}

/** A test of paths against .dockerignore: the last line that names a path decides. */
export function ignoredBy(text) {
  const rules = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
    .map((l) => ({ isBack: l.startsWith('!'), is: dockerPattern(l.replace(/^!/, '')) }))
  return (path) => rules.reduce((is, rule) => (rule.is.test(path) ? !rule.isBack : is), false)
}

/** What the image gets: `isCopied` by the Dockerfile's word, and `isThere` when .dockerignore lets it in too. */
function contentOf({ dockerfile, ignore }) {
  const copied = copiedBy(dockerfile).map(dockerPattern)
  const isIgnored = ignoredBy(ignore)
  const isCopied = (path) => copied.some((is) => is.test(path))
  return { isCopied, isThere: (path) => isCopied(path) && !isIgnored(path) }
}

/** The imports that the image cannot follow: `[{ file, missing }]`. */
function missingImports({ asked, paths, read, imports, isThere }) {
  // Every file can be the one that is imported, and only those asked for are read.
  const { uses } = importGraph(paths, { read: (file) => (asked.has(file) ? read(file) : null), settingsOf: importSettings(imports, paths) })
  return [...asked].flatMap((file) => [...(uses.get(file) ?? [])].filter((to) => !isThere(to)).map((to) => ({ file, missing: to })))
}

/** What git ignores and has here: reports, caches, installed packages. A folder ends with a slash. */
const madeHere = () => git(['ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z']).split('\0').filter(Boolean)

export function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(HELP)
    return 0
  }
  const at = argv.indexOf('--files')
  const [flag, dockerfile] = argv
  const files = argv.slice(at + 1)
  if (flag !== '--dockerfile' || at !== 2 || !files.length) throw new UsageError('say --dockerfile <file> --files <pattern>; --help shows how')
  const text = (path) => (existsSync(join(ROOT, path)) ? readFileSync(join(ROOT, path), 'utf8') : null)
  if (text(dockerfile) === null) throw new UsageError(`there is no ${dockerfile}`)
  const { verify } = loadConfig()
  const paths = Object.keys(treeMap())
  // Docker takes the ignore file beside the Dockerfile, when there is one, in place of the common one.
  const ignore = text(`${dockerfile}.dockerignore`) ?? text('.dockerignore') ?? ''
  const { isCopied, isThere } = contentOf({ dockerfile: text(dockerfile), ignore })
  const needed = paths.filter(matcher(files)).filter(isCopied)
  const asked = new Set(needed.filter(isThere))
  if (!asked.size) throw new UsageError(`${dockerfile} copies no file of ${files.join(', ')}, so nothing was checked`)
  const areTests = verify.steps.filter((s) => s.tests).map((s) => matcher(s.tests))
  const isTest = (path) => areTests.some((is) => is(path))
  const missing = missingImports({ asked, paths, read: text, imports: verify.imports, isThere })
  const leftOut = needed.filter((path) => !asked.has(path) && !isTest(path))
  const tests = paths.filter((path) => isTest(path) && isThere(path))
  const made = madeHere().filter((path) => isThere(path.endsWith('/') ? `${path}x` : path))
  const into = `into the build of ${dockerfile}`
  const wrong = [
    ...short(missing.map((m) => `${m.file} imports ${m.missing}, which ${dockerfile} does not copy`), 20),
    ...short(leftOut.map((path) => `${path} is left out by .dockerignore, and the build needs it`), 20),
    ...(tests.length ? [`${tests.length} test file(s) go ${into}: ${short(tests, 3).join(', ')}. Each one that changes makes the image again: leave them out in .dockerignore`] : []),
    ...short(made.map((path) => `git ignores ${path}, which is on this computer alone, and it goes ${into}: leave it out in .dockerignore`), 20),
  ]
  for (const line of wrong) console.log(`error: ${line}`)
  if (missing.length) console.log(`${missing.length} import(s) are missing in the image: copy these files, let them through .dockerignore, or move the code`)
  if (!wrong.length) console.log(`the image has its ${asked.size} files and what they import, and no test`)
  return wrong.length ? 1 : 0
}

runAsProgram(import.meta.url, 'image-imports', main)
