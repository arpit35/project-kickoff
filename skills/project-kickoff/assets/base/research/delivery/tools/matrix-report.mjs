#!/usr/bin/env node
// Proof that a milestone was tried everywhere its matrix says: on each system, in each browser, at each screen size.
// It counts what the test runs wrote down themselves, because a cell that nobody ran looks exactly like one that passed.
import { appendFileSync, existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { runAsProgram, short } from './lib/cli.mjs'
import { readJunit } from './lib/junit.mjs'
import { readJson } from './lib/processes.mjs'
import { ROOT, UsageError, slashes } from './lib/repo.mjs'
import { LOGS } from './lib/state.mjs'

export const HELP = `usage: node research/delivery/tools/matrix-report.mjs --milestone M0 [options]

Reads the JUnit reports in ${LOGS}/M0/matrix/ and holds them against the milestone's matrix in
research/plan/milestones.json. Each file or folder there is named after its system: windows.xml, linux.xml, macos/….
Of a test that ran more than once in a cell the newest report counts, so a cell that is repaired runs again alone.

  --on <system>=<path>  a report, or a folder of them, that lies somewhere else; repeatable
  --tests <words>       count only tests whose file or name has these words, when a report holds the whole suite
  --partly <words>      a test that is meant for some cells only, by words of its name; repeatable. Give the reason in the report
  --systems <a,b>       only these systems of the matrix; --browsers <a,b> only these browsers (empty: all)

In the reports a browser test's project is <browser>-<size>, as Playwright writes it; without browsers in the matrix a
cell is a system. With PLAYWRIGHT_JUNIT_INCLUDE_RETRIES=1 the report also says what passed only on a second try.
Prints a table for the milestone's report, and adds it to $GITHUB_STEP_SUMMARY where that is set.
Exit: 0 every cell ran all the tests and they passed at once, 1 not, 2 wrong use.`

const ONE = { '--milestone': 'milestone', '--tests': 'tests', '--systems': 'systems', '--browsers': 'browsers' }
const MANY = { '--on': 'on', '--partly': 'partly' }
export function parseArgs(argv) {
  const args = { on: [], partly: [] }
  for (let i = 0; i < argv.length; i += 2) {
    const [word, value] = [argv[i], argv[i + 1]]
    if (!(ONE[word] ?? MANY[word]) || value === undefined) throw new UsageError(`unknown or empty argument ${word}; --help lists them`)
    if (ONE[word]) args[ONE[word]] = value
    else args[MANY[word]].push(value)
  }
  if (!args.milestone) throw new UsageError('--milestone <id> is needed')
  return args
}

// ------------------------------------------------------------------ the cells

const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const begins = (name, start) => name === start || name.startsWith(`${start}-`)

/** The matrix's system that a name stands for. "windows" is enough for "windows (Python 3.13)" while there is one only. */
export function systemOf(name, systems) {
  const said = slug(name)
  const whole = systems.filter((s) => begins(said, slug(s))).sort((a, b) => b.length - a.length)
  if (whole.length) return whole[0]
  const near = systems.filter((s) => begins(said, slug(s).split('-')[0]))
  if (near.length === 1) return near[0]
  throw new UsageError(near.length ? `"${name}" could be ${near.join(' or ')}: name it after one` : `"${name}" begins with no system of the matrix: ${systems.join(', ')}`)
}

/** The wanted items of a list, or all of them when nothing is asked for. A misspelt one stops, it never shortens the list. */
function choose(all, wanted, what) {
  const names = (wanted ?? '').split(',').map((name) => name.trim()).filter(Boolean)
  const wrong = names.find((name) => !all.some((entry) => begins(slug(entry), slug(name))))
  if (wrong) throw new UsageError(`${wrong} is none of the ${what} of this milestone: ${all.join(', ') || 'it names none'}`)
  return names.length ? all.filter((entry) => names.some((name) => begins(slug(entry), slug(name)))) : all
}

/** What has to run: `{ systems, browsers, sizes }`, without what the matrix leaves out with a reason. */
export function wantedOf(matrix, { systems, browsers } = {}) {
  const leftOut = matrix.leftOut ?? []
  const out = new Set(leftOut.filter(({ on }) => !on).map(({ what }) => what))
  const kept = (list) => (list ?? []).filter((name) => !out.has(name))
  return {
    systems: choose(kept(matrix.os), systems, 'systems'),
    browsers: choose(kept(matrix.browsers), browsers, 'browsers'),
    sizes: kept((matrix.viewports ?? []).map((v) => v.name)),
    pairs: leftOut.filter(({ on }) => on), // one browser on one system
  }
}
const orNone = (list) => (list.length ? list : [''])
export const cellsOf = ({ systems, browsers, sizes, pairs = [] }) =>
  systems.flatMap((system) => {
    const isOut = (browser) => pairs.some(({ what, on }) => what === browser && begins(slug(system), slug(on)))
    return orNone(browsers).filter((browser) => !isOut(browser)).flatMap((browser) =>
      orNone(sizes).map((size) => ({ system, browser, size, project: [browser, size].filter(Boolean).join('-') })),
    )
  })

// ------------------------------------------------------------------ the reports

const isXml = (name) => /\.xml$/i.test(name)
const xmlIn = (path) =>
  statSync(path).isFile() ? [path] : readdirSync(path, { recursive: true }).filter(isXml).map((name) => join(path, name))

/** The reports by system: `[{ system, files }]`. */
function sourcesOf({ milestone, on }, systems) {
  const folder = join(ROOT, LOGS, milestone, 'matrix')
  const here = existsSync(folder) ? readdirSync(folder, { withFileTypes: true }).filter((e) => e.isDirectory() || isXml(e.name)) : []
  const named = on.map((pair) => {
    const [, system, path] = /^([^=]+)=(.+)$/.exec(pair) ?? []
    if (!path) throw new UsageError(`--on takes <system>=<path>, not "${pair}"`)
    if (!existsSync(resolve(path))) throw new UsageError(`${path} does not exist`)
    return { system: systemOf(system, systems), files: xmlIn(resolve(path)) }
  })
  return [...here.map((e) => ({ system: systemOf(e.name.replace(/\.xml$/i, ''), systems), files: xmlIn(join(folder, e.name)) })), ...named]
}

/** Every result of one report: `[{ file, project, id, state, at }]`. A file that is no JUnit report has none. */
function resultsOf(file) {
  const text = readFileSync(file, 'utf8')
  if (!/<testsuites?\b/.test(text.slice(0, 2_000))) return []
  const written = statSync(file).mtimeMs
  return readJunit(text).map((t) => ({
    file,
    project: t.host,
    id: [slashes(t.classname), t.name].filter(Boolean).join(' › '), // the same on every system
    state: t.flaky && t.state === 'passed' ? 'flaky' : t.state,
    at: Date.parse(t.at) || written,
  }))
}

const WORSE = ['skipped', 'passed', 'flaky', 'failed']
const isRed = ({ state }) => state === 'failed' || state === 'flaky'

/** The last word on each test of a cell: the newest report's, and in one report the worst of its repeats. */
function settle(results) {
  const tests = new Map()
  for (const r of results) {
    const old = tests.get(r.id)
    if (!old) tests.set(r.id, { ...r, wasRed: false })
    else if (r.file === old.file) old.state = WORSE[Math.max(WORSE.indexOf(old.state), WORSE.indexOf(r.state))]
    else if (r.at > old.at) tests.set(r.id, { ...r, wasRed: old.wasRed || isRed(old) })
    else old.wasRed ||= isRed(r)
  }
  return tests
}

// ------------------------------------------------------------------ the judgement

/**
 * Each cell with what happened in it. `missing` are tests that ran in another cell and not in this one: a lost part of a
 * run and a skipped test look the same from here. `again` were red in an older report.
 */
export function judge(cells, results, { partly = [] } = {}) {
  const tried = cells.map((cell) => ({
    cell,
    tests: settle(results.filter((r) => r.system === cell.system && (!cell.project || r.project === cell.project))),
  }))
  const everywhere = new Set(tried.flatMap(({ tests }) => [...tests.keys()]).filter((id) => !partly.some((words) => id.includes(words))))
  return tried.map(({ cell, tests }) => {
    const those = (state) => [...tests].filter(([, r]) => r.state === state).map(([id]) => id)
    const [passed, flaky, failed] = ['passed', 'flaky', 'failed'].map(those)
    const ran = passed.length + flaky.length + failed.length
    const missing = ran ? [...everywhere].filter((id) => (tests.get(id)?.state ?? 'skipped') === 'skipped') : []
    const again = passed.filter((id) => tests.get(id).wasRed)
    return { ...cell, ran, passed, flaky, failed, missing, again, ok: ran > 0 && ran === passed.length && !missing.length }
  })
}

const inWords = ({ ran, passed, failed, flaky, missing }) => {
  if (!ran) return '**not run**'
  const more = [[failed, 'failed'], [flaky, 'flaky'], [missing, 'not run']].filter(([list]) => list.length)
  return [passed.length, ...more.map(([list, word]) => `**${list.length} ${word}**`)].join(', ')
}
const placeOf = ({ system, browser, size }) => [system, browser, size].filter(Boolean).join(', ')
const row = (cells) => `| ${cells.join(' | ')} |`

/** The table: one line for each system and browser, one column for each size, and the number of tests that passed. */
export function tableOf(cells, { browsers, sizes }) {
  const head = ['System', ...(browsers.length ? ['Browser'] : []), ...(sizes.length ? sizes : ['Tests passed'])]
  const lines = new Map()
  for (const cell of cells) {
    const key = [cell.system, ...(cell.browser ? [cell.browser] : [])]
    lines.set(key.join('|'), [...(lines.get(key.join('|')) ?? key), inWords(cell)])
  }
  return [row(head), row(head.map(() => '---')), ...[...lines.values()].map(row)].join('\n')
}

/** What is wrong, one line for each test and what happened to it, with all the cells it happened in. */
export function detailsOf(cells) {
  const lines = new Map()
  for (const cell of cells)
    for (const [word, list] of [['failed', cell.failed], ['passed only on a second try', cell.flaky], ['did not run', cell.missing]])
      for (const id of list) lines.set(`${word}: ${id}`, [...(lines.get(`${word}: ${id}`) ?? []), placeOf(cell)])
  return [...lines].map(([what, places]) => `- ${what} (${short(places, 5).join('; ')})`)
}

export function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(HELP)
    return 0
  }
  const args = parseArgs(argv)
  const matrix = readJson(join(ROOT, 'research/plan/milestones.json'))?.milestones?.find((m) => m.id === args.milestone)?.matrix
  if (!matrix?.os?.length) throw new UsageError(`research/plan/milestones.json has no ${args.milestone} with a matrix that names a system`)
  const wanted = wantedOf(matrix, args)
  const results = sourcesOf(args, matrix.os)
    .flatMap(({ system, files }) => files.flatMap((file) => resultsOf(file).map((r) => ({ ...r, system }))))
    .filter((r) => !args.tests || r.id.includes(slashes(args.tests)))
  const idle = args.partly.find((words) => !results.some((r) => r.id.includes(words)))
  if (idle) throw new UsageError(`--partly "${idle}" names no test of these reports`)
  const cells = judge(cellsOf(wanted), results, args)
  if (!cells.length) throw new UsageError(`the matrix of ${args.milestone} leaves out everything that was asked for, so there is nothing to prove`)

  const known = new Set(cellsOf(wantedOf(matrix)).map((c) => c.project))
  const strange = known.has('') ? [] : [...new Set(results.map((r) => r.project || 'no project').filter((name) => !known.has(name)))]
  const again = [...new Set(cells.flatMap((c) => c.again))]
  const count = (is) => cells.filter(is).length
  const text = [
    tableOf(cells, wanted),
    '',
    ...(matrix.leftOut ?? []).map(({ what, on, why }) => `- left out: ${what}${on ? ` on ${on}` : ''}, because ${why}`),
    ...args.partly.map((words) => `- meant for some cells only: ${words}`),
    ...short(detailsOf(cells), 30),
    ...again.map((id) => `- red in an older report and green in the newest: ${id}. Name its fix, or it is a test that fails only sometimes`),
    ...(strange.length ? [`- in the reports and not in the matrix: ${short(strange).join(', ')}`] : []),
    `- ${args.milestone}: ${count((c) => c.ok)} of ${cells.length} cells passed, ${count((c) => !c.ran)} did not run, ${count((c) => c.ran && !c.ok)} not in order`,
  ].join('\n')
  console.log(text)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${args.milestone}: the matrix\n\n${text}\n`)
  return cells.every((c) => c.ok) ? 0 : 1
}

runAsProgram(import.meta.url, 'matrix-report', main)
