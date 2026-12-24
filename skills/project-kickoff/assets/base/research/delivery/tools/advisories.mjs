#!/usr/bin/env node
// Which security advisories stop a slice: the ones it brought in itself. An advisory that was published yesterday for a
// package the slice never touched is real work, but not this slice's; it is written down for the coordinator, who
// settles it before the milestone's run, where every advisory blocks.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import { FORMATS, holderOf } from './lib/audit-formats.mjs'
import { runAsProgram } from './lib/cli.mjs'
import { matcher } from './lib/globs.mjs'
import { readJson, writeWhole } from './lib/processes.mjs'
import { ROOT, UsageError, changedSince, commitOf, slashes } from './lib/repo.mjs'
import { startPlan } from './lib/spawn.mjs'

export const HELP = `usage: node research/delivery/tools/advisories.mjs --format <format> --base <commit> [options] -- <audit command…>

  --format          whose JSON report it is: ${Object.keys(FORMATS).join(', ')}
  --lockfile <path> a lockfile the packages come from, from the repository's root; give one --lockfile for each
  --image <pattern> what an image itself is made of (its Dockerfile and folder); for its system packages; repeatable
  --base <commit>   the slice's base. Git's empty tree, which verify.mjs --full gives, makes everything block
  --level <name>    the lowest severity that counts: low, moderate, high (default), critical. Unknown severities count
  --notes <file>    where advisories that do not block are written down
  --input <file>    read a report instead of running a command
Exit: 0 nothing blocks, 1 something does, 2 wrong use, or the audit gave no report.`

const LEVELS = { low: 1, moderate: 2, medium: 2, high: 3, critical: 4 }

export function parseArgs(argv) {
  const args = { lockfiles: [], images: [], level: 'high' }
  const one = { '--format': 'format', '--base': 'base', '--level': 'level', '--notes': 'notes', '--input': 'input' }
  const many = { '--lockfile': 'lockfiles', '--image': 'images' }
  for (let i = 0; i < argv.length; i++) {
    const word = argv[i]
    if (word === '--help' || word === '-h') return { help: true }
    if (word === '--') {
      args.command = argv.slice(i + 1)
      break
    }
    const value = argv[++i]
    if (!(one[word] ?? many[word]) || value === undefined)
      throw new UsageError(`unknown or empty argument ${word}; --help lists them`)
    if (one[word]) args[one[word]] = value
    else args[many[word]].push(value)
  }
  if (!FORMATS[args.format]) throw new UsageError(`--format takes ${Object.keys(FORMATS).join(', ')}`)
  if (!LEVELS[args.level]) throw new UsageError(`--level takes ${Object.keys(LEVELS).join(', ')}`)
  if (!args.base) throw new UsageError('--base is missing')
  if (!args.input && !args.command?.length) throw new UsageError('give the audit command after --, or a report with --input')
  return args
}

/** The report of an audit command. Audits end with an error code when they find something, so the text decides. */
function reportOf(args) {
  if (args.input) return readFileSync(resolve(args.input), 'utf8')
  const { file, args: words, options } = startPlan(args.command, { cwd: process.cwd() })
  const r = spawnSync(file, words, { encoding: 'utf8', windowsHide: true, maxBuffer: 256 << 20, ...options })
  if (r.error || !r.stdout?.trim()) {
    const said = String(r.error?.message ?? r.stderr).trim().split('\n')[0]
    throw new UsageError(`${args.command[0]} gave no report: ${said}`)
  }
  return r.stdout
}

const quiet = { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 256 << 20, windowsHide: true }
const atBase = (base, path) => {
  try {
    return execFileSync('git', ['show', `${base}:${path}`], quiet)
  } catch {
    return null
  }
}

/**
 * Splits findings into `{ blocking, notes }`. A finding is the slice's own when its package at that version is in no
 * lockfile of the base (`before`: a question to each), or when it is a system package of an image that the slice
 * changed. A finding without a version blocks.
 */
export function judge(findings, { before, imageChanged, everything }) {
  if (everything) return { blocking: findings, notes: [] }
  const isOurs = (f) => {
    if (f.kind === 'os') return imageChanged
    return !f.version || !before.some((holds) => holds(f.package, f.version))
  }
  return { blocking: findings.filter(isOurs), notes: findings.filter((f) => !isOurs(f)) }
}

const line = (f) => {
  const fix = f.fix ? `fixed in ${f.fix}` : 'no fix yet'
  return `${f.package}@${f.version ?? '?'} ${f.ids[0]} (${f.severity ?? 'severity not given'}), ${fix}: ${f.title}`.replace(/\s+/g, ' ')
}
const cell = (text) => String(text ?? '').replace(/\s+/g, ' ').replaceAll('|', '\\|').trim()

const NOTES_HEAD = `# Advisories this slice did not bring in

They do not block the slice. Name this file in the report: the coordinator settles them before the milestone's run,
where every one blocks.

| Found in | Package | Advisory | Severity | Fixed in | What it is |
|---|---|---|---|---|---|
`
/** Rewrites the notes of one audit in the slice's file and keeps those of the others; no notes at all, no file. */
function keepNotes(file, source, notes) {
  const data = `${file.replace(/\.md$/, '')}.json`
  const all = { ...(readJson(data) ?? {}), [source]: notes }
  if (!existsSync(data) && !notes.length) return
  mkdirSync(dirname(file), { recursive: true })
  writeWhole(data, `${JSON.stringify(all, null, 2)}\n`)
  const row = (from, f) => [from, `${f.package}@${f.version ?? '?'}`, f.ids[0], f.severity ?? 'not given', f.fix ?? 'none', f.title]
  const rows = Object.entries(all).flatMap(([from, list]) => list.map((f) => `| ${row(from, f).map(cell).join(' | ')} |\n`))
  writeWhole(file, NOTES_HEAD + (rows.join('') || '| none | | | | | |\n'))
}

export function main(argv) {
  const args = parseArgs(argv)
  if (args.help) {
    console.log(HELP)
    return 0
  }
  const first = args.lockfiles[0] && join(ROOT, args.lockfiles[0])
  const lockText = first && existsSync(first) ? readFileSync(first, 'utf8') : null
  let json
  try {
    json = JSON.parse(reportOf(args))
  } catch (e) {
    if (e instanceof UsageError) throw e
    throw new UsageError(`the audit's output is not JSON: ${e.message}`)
  }
  const all = FORMATS[args.format](json, { lockText })
  const counted = all.filter((f) => !f.severity || (LEVELS[f.severity] ?? 4) >= LEVELS[args.level])
  const commit = commitOf(args.base)
  const before = !commit ? [] : args.lockfiles.map((path) => holderOf(path, atBase(commit, path) ?? ''))
  const isImage = matcher(args.images)
  const imageChanged = !commit || !args.images.length || changedSince(commit).some((c) => isImage(c.path))
  const { blocking, notes } = judge(counted, { before, imageChanged, everything: !commit || !args.lockfiles.length })
  for (const f of blocking) console.log(`error: ${line(f)}`)
  for (const f of notes) console.log(`note, not from this slice: ${line(f)}`)
  if (args.notes) keepNotes(resolve(args.notes), args.lockfiles.join(', ') || args.format, notes)
  const lesser = all.length - counted.length
  console.log(
    `advisories: ${blocking.length} block, ${notes.length} noted${lesser ? `, ${lesser} below "${args.level}"` : ''}` +
      (args.notes && notes.length ? ` in ${slashes(args.notes)}` : ''),
  )
  return blocking.length ? 1 : 0
}

runAsProgram(import.meta.url, 'advisories', main)
