#!/usr/bin/env node
// Whether an image gets every file that its code imports, read from the Dockerfile without building it. A file outside the
// folders that are copied is there on the developer's computer and missing in the image, and otherwise only the build of
// the image says so: minutes later, or at the milestone.
import { existsSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'

import { runAsProgram, short } from './lib/cli.mjs'
import { loadConfig } from './lib/config.mjs'
import { escapeRegExp, matcher } from './lib/globs.mjs'
import { importGraph } from './lib/imports.mjs'
import { ROOT, UsageError, treeMap } from './lib/repo.mjs'
import { importSettings } from './lib/select.mjs'

export const HELP = `usage: node research/delivery/tools/image-imports.mjs --dockerfile <file> --files <pattern> [more patterns]

Names every import of these files that leads to a file of the repository which the Dockerfile does not copy or
.dockerignore keeps out. The context is the repository's root. What an import means comes from verify.imports.
Exit: 0 the image has them all, 1 one is missing, 2 wrong use.`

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

/** The imports that the image cannot follow: `[{ file, missing }]`. */
export function missingImports({ files, paths, read, imports, dockerfile, ignore }) {
  const copied = copiedBy(dockerfile).map(dockerPattern)
  const isIgnored = ignoredBy(ignore)
  const isThere = (path) => copied.some((is) => is.test(path)) && !isIgnored(path)
  const asked = new Set(paths.filter(matcher(files)).filter(isThere))
  // Every file can be the one that is imported, and only those asked for are read.
  const { uses } = importGraph(paths, { read: (file) => (asked.has(file) ? read(file) : null), settingsOf: importSettings(imports, paths) })
  const missing = [...asked].flatMap((file) => [...(uses.get(file) ?? [])].filter((to) => !isThere(to)).map((to) => ({ file, missing: to })))
  return { asked: asked.size, missing }
}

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
  const { asked, missing } = missingImports({ files, paths, read: text, imports: verify.imports, dockerfile: text(dockerfile), ignore })
  if (!asked) throw new UsageError(`${dockerfile} copies no file of ${files.join(', ')}, so nothing was checked`)
  for (const m of short(missing, 20)) console.log(m.file ? `error: ${m.file} imports ${m.missing}, which ${dockerfile} does not copy` : m)
  console.log(missing.length ? `${missing.length} import(s) are missing in the image: copy these files, let them through .dockerignore, or move the code` : `the image has what its ${asked} files import`)
  return missing.length ? 1 : 0
}

runAsProgram(import.meta.url, 'image-imports', main)
