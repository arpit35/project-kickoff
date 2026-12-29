// The jobs of e2e-matrix.yml: a milestone's scenarios on each system and in each browser that its `matrix` in the plan
// names. A product without browsers names none, and has one job for each system. The commands, shards and limits come
// from `scenarios` (ci-config.mjs). It says how many minutes the run can last at most, because some systems cost many
// times what Linux does (minutes.mjs calculates it).
//
// What a job keeps is named after its system, browser and part, for example `windows-chromium-1-of-2`: so
// matrix-report.mjs knows afterwards which cell a report is from.
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { jobsOf, readConfig } from './ci-config.mjs'
import { ROOT, run, UsageError, writeSummary } from './shared.mjs'

const HELP = `
node .github/scripts/e2e-cells.mjs --milestone M0 [--systems linux,macos] [--browsers webkit]

  --milestone   an id of research/plan/milestones.json; its matrix names the systems and browsers
  --systems     only these of them (default: all)
  --browsers    only these of them (default: all)

Writes 'cells=<JSON>' to $GITHUB_OUTPUT and the list to the job's summary; without GitHub it prints both.
Exit 2 when the milestone, a system or a browser is not known.
`

const PLAN = 'research/plan/milestones.json'

function parseArgs(argv) {
  const options = {}
  for (let i = 0; i < argv.length; i += 2) {
    const name = /^--(milestone|systems|browsers)$/.exec(argv[i])?.[1]
    if (!name || argv[i + 1] === undefined)
      throw new UsageError(`e2e-cells: ${argv[i]} is not known or has no value; see --help`)
    options[name] = argv[i + 1]
  }
  if (!options.milestone) throw new UsageError('e2e-cells: --milestone is missing')
  return options
}

/** "windows (Python 3.13)" begins with windows: the plan may say more about a system than its name. */
const begins = (entry, name) => new RegExp(`^${name.replace(/[^\w ]/g, '\\$&')}(?!\\w)`, 'i').test(entry)

const nameOf = (text) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

/** The wanted items of a list, or all of them for an empty choice; a wrong one is an error, never a smaller run. */
function choose(all, wanted, what) {
  const names = (wanted ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean)
  const wrong = names.find((name) => !all.some((entry) => begins(entry, name)))
  if (wrong) throw new UsageError(`e2e-cells: ${wrong} is not one of the ${what} of this milestone: ${all.join(', ')}`)
  return names.length ? all.filter((entry) => names.some((name) => begins(entry, name))) : all
}

/** The matrix entries for one milestone of the plan. */
export function cellsOf({ milestone: id, systems, browsers }, plan, config, exists) {
  const { scenarios } = config
  if (!scenarios) throw new UsageError('e2e-cells: no file in research/delivery/steps/ has scenarios')
  if (!scenarios.report)
    throw new UsageError('e2e-cells: scenarios.report is missing: the JUnit file that proves which tests ran')
  const milestone = plan.milestones?.find((each) => each.id === id)
  if (!milestone) throw new UsageError(`e2e-cells: ${id} is not a milestone of ${PLAN}`)
  const { os = [], browsers: named = [], leftOut = [] } = milestone.matrix ?? {}
  // Whoever left it out had a reason, often its price, and a matrix that says both would pay for it all the same.
  const both = leftOut.find(({ what, on }) => !on && [...os, ...named].some((entry) => begins(entry, what)))
  if (both) throw new UsageError(`e2e-cells: the matrix of ${id} names ${both.what} and leaves it out as well`)
  if (!os.length) throw new UsageError(`e2e-cells: the matrix of ${id} names no system`)
  if (!named.length && JSON.stringify([scenarios.install, scenarios.run]).includes('{browser}')) {
    throw new UsageError(`e2e-cells: the commands of the scenarios use {browser}, but the matrix of ${id} names none`)
  }
  const chosen = choose(named, browsers, 'browsers')
  // `on` leaves one browser out on one system, for example WebKit on Windows.
  const isOut = (browser, system) => leftOut.some(({ what, on }) => on && begins(browser, what) && begins(system, on))
  const cells = choose(os, systems, 'systems').flatMap((system) => {
    const runner =
      scenarios.runners[system] ?? scenarios.runners[Object.keys(scenarios.runners).find((key) => begins(system, key))]
    if (!runner) throw new UsageError(`e2e-cells: scenarios.runners has no runner for ${system}`)
    const here = chosen.filter((browser) => !isOut(browser, system))
    return (chosen.length ? here : ['']).flatMap((browser) => {
      const name = browser ? `${system}, ${browser}` : system
      const keep = [...new Set([...(scenarios.keep ?? []), scenarios.report])]
      const jobs = jobsOf({ ...scenarios, name, runner, keep, browsers: [browser] }, config, exists, { milestone: id })
      return jobs.map((job) => ({ ...job, system, report: scenarios.report, artifact: nameOf(job.name) }))
    })
  })
  if (!cells.length) throw new UsageError(`e2e-cells: the matrix of ${id} leaves out everything that was asked for`)
  return cells
}

export function main(argv, { env = process.env, root = ROOT, config = readConfig(root) } = {}) {
  const options = parseArgs(argv)
  const file = join(root, PLAN)
  if (!existsSync(file)) throw new UsageError(`e2e-cells: ${PLAN} is missing`)
  const cells = cellsOf(options, JSON.parse(readFileSync(file, 'utf8')), config, (path) => existsSync(join(root, path)))
  const line = `cells=${JSON.stringify(cells)}`
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `${line}\n`)
  else console.log(line)
  const rows = cells.map((cell) => `| ${cell.name} | ${cell.runner} | ${cell.timeoutMinutes} |`)
  const head = [
    `### ${options.milestone}: ${cells.length} jobs`,
    '',
    '| Job | Runner | At most, in minutes |',
    '| --- | --- | --- |',
  ]
  writeSummary([...head, ...rows, ''].join('\n'), env)
  return 0
}

run(import.meta.url, HELP, main)
