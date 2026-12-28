#!/usr/bin/env node
// Coverage of what a slice wrote. A test runner judges whole files, so one changed line in an old file without tests
// turns a slice red for code it never touched. Here a new file counts whole and an older one only in its changed lines.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve } from 'node:path'

import { runAsProgram, short } from './lib/cli.mjs'
import { forgetMeasured, goesOn, joinMeasured } from './lib/measured.mjs'
import { ROOT, UsageError, changedSince, git, slashes, treeMap, trueCase } from './lib/repo.mjs'
import { startPlan } from './lib/spawn.mjs'

export const HELP = `usage: node research/delivery/tools/changed-coverage.mjs --base <commit> --lcov <file> --limit <percent> [--spare <n>] -- <tests…>

Runs the tests in the current folder, then reads the lcov report they wrote (Vitest, Jest, coverage.py, Go, Rust and
others can write one) and judges lines, branches and functions, over everything that changed since the base together.

  --base <commit>    the slice's base. Git's empty tree, which verify.mjs --full gives, makes every file new: the whole repository
  --lcov <file>      the report. It is deleted first, so that no old one is read
  --limit <percent>  the least of each measure
  --spare <n>        so many uncovered places in older files are let pass when the new files keep the limit (default 5):
                     in a repair of three lines one of them is a third
A moved file counts as new. In verify.mjs --after-fix the few tests that run again add to what the run before has measured,
also when that one was red: let your runner write its report then too (Vitest: --coverage.reportOnFailure=true). Without "lcov" in the command no coverage is judged, only the tests.
Exit: 0 within the limit, 1 below it or the tests are red, 2 wrong use, or the tests wrote no report.`

const FLAGS = { '--base': 'base', '--lcov': 'lcov', '--limit': 'limit', '--spare': 'spare' }
export function parseArgs(argv) {
  const args = { spare: 5 }
  const end = argv.indexOf('--')
  const words = end < 0 ? argv : argv.slice(0, end)
  for (let i = 0; i < words.length; i += 2) {
    if (!FLAGS[words[i]] || words[i + 1] === undefined) throw new UsageError(`unknown or empty argument ${words[i]}; --help lists them`)
    args[FLAGS[words[i]]] = words[i + 1]
  }
  args.command = end < 0 ? [] : argv.slice(end + 1)
  if (!args.base || !args.lcov || !args.command.length) throw new UsageError('--base, --lcov and, after --, the tests are needed')
  for (const key of ['limit', 'spare']) args[key] = Number(args[key])
  if (!(args.limit >= 0 && args.limit <= 100) || !(args.spare >= 0)) throw new UsageError('--limit takes 0 to 100, --spare a number from 0')
  return args
}

export const MEASURES = ['lines', 'branches', 'functions']

/** A report as text: `[{ file, lines, branches, functions }]`, each a list of `{ line, hit }`. */
export function readLcov(text) {
  const files = new Map() // one file may stand in a report more than once
  let now = null
  let starts = null
  const note = (measure, key, line, hit) => {
    const old = now[measure].get(key)
    now[measure].set(key, { line, hit: hit || Boolean(old?.hit) })
  }
  for (const row of text.split(/\r?\n/)) {
    const [, tag, rest] = /^([A-Z]+):(.*)$/.exec(row) ?? []
    if (tag === 'SF') {
      now = files.get(rest) ?? { lines: new Map(), branches: new Map(), functions: new Map() }
      files.set(rest, now)
      starts = new Map()
    }
    if (!tag || !now) continue
    const parts = rest.split(',')
    if (tag === 'DA') note('lines', parts[0], Number(parts[0]), Number(parts[1]) > 0)
    else if (tag === 'BRDA') note('branches', parts.slice(0, 3).join(), Number(parts[0]), Number(parts[3]) > 0) // "-": never reached
    else if (tag === 'FN') starts.set(parts.at(-1), Number(parts[0])) // some put the last line between the first and the name
    else if (tag === 'FNDA') note('functions', parts.slice(1).join(), starts.get(parts.at(-1)) ?? 0, Number(parts[0]) > 0)
    else if (tag === 'FNL') starts.set(parts[0], Number(parts[1])) // the form of lcov 2.2
    else if (tag === 'FNA') note('functions', parts[0], starts.get(parts[0]) ?? 0, Number(parts[1]) > 0)
  }
  return [...files].map(([file, found]) => ({ file, ...Object.fromEntries(MEASURES.map((m) => [m, [...found[m].values()]])) }))
}

/** The lines that differ from the base, by file, from `git diff -U0`: path -> a set of line numbers. */
export function changedLines(diff) {
  const files = new Map()
  let lines = null
  for (const row of diff.split('\n')) {
    const file = /^\+\+\+ b\/([^\t]*)/.exec(row)?.[1]
    if (file) files.set(file, (lines = new Set()))
    const [, from, count = '1'] = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(row) ?? []
    if (from && lines) for (let i = 0; i < Number(count); i++) lines.add(Number(from) + i)
  }
  return files
}

/** What counts of each file, and whether that is enough: `{ found, hit, isNew }` for each measure of each file. */
export function judge(files, { limit, spare }) {
  const sums = (list, measure) => list.reduce((sum, f) => [sum[0] + f[measure].length, sum[1] + f[measure].filter((x) => x.hit).length], [0, 0])
  const percent = ([found, hit]) => (found ? (100 * hit) / found : 100)
  return MEASURES.map((measure) => {
    const [all, fresh, older] = [files, files.filter((f) => f.isNew), files.filter((f) => !f.isNew)].map((list) => sums(list, measure))
    const isEnough = percent(all) >= limit
    const isSpared = !isEnough && percent(fresh) >= limit && older[0] - older[1] <= spare
    return { measure, found: all[0], hit: all[1], percent: percent(all), ok: isEnough || isSpared, isSpared }
  })
}

/** "3-5, 9": line numbers in short. */
const ranges = (numbers) => {
  const out = []
  for (const n of [...new Set(numbers)].sort((a, b) => a - b)) {
    if (out.at(-1)?.[1] === n - 1) out.at(-1)[1] = n
    else out.push([n, n])
  }
  return short(out.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)), 12).join(', ')
}

/** A path of the report as the repository names it. */
const pathIn = (cwd) => (file) => slashes(relative(ROOT, trueCase(isAbsolute(file) ? file : resolve(cwd, file))))

/** The files of the report that changed since the base, each with only the places that count. */
function changedFiles(report, { base, changed, pathOf }) {
  const atBase = new Set(git(['ls-tree', '-r', '--name-only', '-z', base]).split('\0'))
  const diff = atBase.size > 1 ? git(['-c', 'core.quotePath=false', 'diff', '-U0', '--no-color', '--no-ext-diff', '--no-renames', '--src-prefix=a/', '--dst-prefix=b/', base, '--']) : ''
  const lines = changedLines(diff)
  return report.flatMap(({ file, ...measures }) => {
    const path = pathOf(file)
    if (!changed.has(path)) return []
    const isNew = !atBase.has(path)
    const counts = (place) => isNew || lines.get(path)?.has(place.line)
    return [{ path, isNew, ...Object.fromEntries(MEASURES.map((m) => [m, measures[m].filter(counts)])) }]
  })
}

export function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(HELP)
    return 0
  }
  const args = parseArgs(argv)
  const cwd = trueCase(process.cwd())
  const file = resolve(cwd, args.lcov)
  rmSync(file, { force: true })
  mkdirSync(dirname(file), { recursive: true }) // coverage.py does not make the folder
  forgetMeasured()
  const { file: program, args: words, options } = startPlan(args.command, { cwd })
  const ran = spawnSync(program, words, { cwd, stdio: 'inherit', windowsHide: true, ...options })
  if (ran.error) throw new UsageError(`${args.command[0]} could not start: ${ran.error.code ?? ran.error.message}`)
  const asked = { base: args.base, changed: new Set(changedSince(args.base).filter((c) => !c.deleted).map((c) => c.path)), pathOf: pathIn(cwd) }
  const readReport = () => joinMeasured(readFileSync(file, 'utf8'), { ...asked, map: treeMap() })
  if (ran.status !== 0) {
    if (existsSync(file)) readReport() // kept for the run after the repair
    return 1
  }
  if (!args.command.some((word) => /lcov/i.test(word))) {
    console.log('coverage: not asked for')
    return 0
  }
  if (!existsSync(file)) throw new UsageError(`the tests wrote no ${args.lcov}: is the lcov report set up, and in this folder?`)
  const own = readLcov(readFileSync(file, 'utf8'))
  if (own.length && !own.some((f) => existsSync(resolve(cwd, f.file))))
    throw new UsageError(`${args.lcov} names files that are not there, such as ${own[0].file}: its paths have to start in this folder`)
  const report = readReport()
  if (goesOn()) {
    console.log('coverage: kept, and judged with the last part of these tests')
    return 0
  }
  const files = changedFiles(readLcov(report), asked)
  if (!files.length) {
    console.log('coverage: the report has no file that changed')
    return 0
  }
  const results = judge(files, args)
  const isOk = results.every((r) => r.ok)
  const word = isOk ? 'note' : 'error'
  for (const { path, isNew, ...measures } of files) {
    const open = MEASURES.map((m) => [m, measures[m].filter((x) => !x.hit).map((x) => x.line)]).filter(([, list]) => list.length)
    if (open.length) console.log(`${word}: ${path}${isNew ? '' : ' (changed lines)'} has no test for ${open.map(([m, list]) => `${m} ${ranges(list)}`).join('; ')}`)
  }
  for (const { measure, found, hit, percent, ok, isSpared } of results)
    console.log(`${ok ? '' : 'error: '}coverage of what changed: ${measure} ${percent.toFixed(1)} % (${hit} of ${found})${ok ? '' : `, below ${args.limit} %`}${isSpared ? `, let pass: at most ${args.spare} open places in older files` : ''}`)
  return isOk ? 0 : 1
}

runAsProgram(import.meta.url, 'changed-coverage', main)
