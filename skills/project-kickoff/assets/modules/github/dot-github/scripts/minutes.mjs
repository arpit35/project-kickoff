// Says what this month's GitHub Actions runs have used of the amount the account includes, and whether a push or a
// matrix that is planned still fits. Run it before an expensive run: a run that is stopped halfway because the amount
// is used up costs the same and proves nothing.
//
// It asks GitHub through the `gh` program, with the sign-in that `gh` holds. It never sees or prints a token.
//
// GitHub includes an amount of money each month and prices a minute by the runner's system. `prices` in
// .github/ci.config.json holds both in dollars, with the month in which somebody read them (`asOf`). They change, so look
// again when you set the project up, and correct them there:
//   https://docs.github.com/en/billing/concepts/product-billing/github-actions        what each plan includes
//   https://docs.github.com/en/billing/reference/actions-runner-pricing               the price of a minute
// From the first page: each job is rounded up to a whole minute; standard runners are free in public repositories and
// so are self-hosted runners; the amount belongs to the owner and is shared by all of the owner's private
// repositories; without a payment method, runs are refused once it is used up. Larger runners exist only in the plans
// Team and Enterprise. Their minutes use up the same amount, and they are paid in a public repository too.
//
// A runner has a price when its name is one of GitHub's standard ones, or when `prices.otherRunners` names it: a
// pattern, and the dollars for a minute, 0 for a machine of your own. The first pattern that fits counts. The minutes of
// any other runner are listed under its own name and without a price, and then the sum is only the least.
import { spawnSync } from 'node:child_process'

import { configIfAny, matcher } from './ci-config.mjs'
import { ROOT, run, UsageError } from './shared.mjs'

const HELP = `
node .github/scripts/minutes.mjs [options]

  --repo owner/name    a repository to count; repeat it for each private one, because they share one amount
                       (default: the repository of this folder)
  --plan <plan>        one of prices.included in .github/ci.config.json (default: 'plan' there)
  --since YYYY-MM-DD   the start of the billing cycle (default: the first of this month)
  --like ci.yml        a push like the last ones is planned: adds the dearest of that workflow's last five runs
  --add linux=290,macos=45
                       minutes that are planned, by system: linux, windows, macos
  --json               prints the result as JSON

Exit 0 when what is planned fits (or nothing is planned), 1 when it does not, 2 for wrong use or when gh cannot answer.
`

/** The system that a standard runner's label begins with. Newer Macs are called after their Xcode. */
const SYSTEMS = { ubuntu: 'linux', windows: 'windows', macos: 'macos', xcode: 'macos' }
/** The standard names, such as ubuntu-24.04-arm or windows-2025-vs2026. A larger runner adds its size, and costs more. */
const STANDARD = /^(?:ubuntu|windows|macos|xcode)-(?:latest|slim|\d[\d.]*)(?:-(?:arm|intel|vs\d+))*$/

/** What one job used: `{ system, minutes, dollars, unknown }`. An `unknown` runner has no price here. */
export function costOf(job, prices, now = Date.now()) {
  const labels = (job.labels ?? []).map((label) => label.toLowerCase())
  if (!job.started_at || job.conclusion === 'skipped' || labels.length === 0) {
    return { system: 'none', minutes: 0, dollars: 0 }
  }
  const time = (job.completed_at ? Date.parse(job.completed_at) : now) - Date.parse(job.started_at)
  const minutes = Math.max(1, Math.ceil(time / 60_000))
  if (labels.includes('self-hosted')) return { system: 'self-hosted', minutes, dollars: 0 }
  const systemOf = (label) => SYSTEMS[label.split('-')[0]] ?? label
  for (const [name, rate] of Object.entries(prices.otherRunners ?? {})) {
    const label = labels.find(matcher([name.toLowerCase()]))
    if (label) return { system: systemOf(label), minutes, dollars: minutes * rate, unknown: false }
  }
  const label = labels.find((each) => STANDARD.test(each))
  if (!label) return { system: labels.join(' '), minutes, dollars: 0, unknown: true }
  return { system: systemOf(label), minutes, dollars: minutes * prices.perMinute[systemOf(label)], unknown: false }
}

/** The sum over jobs: `{ dollars, minutes: { system: minutes }, unknown: [runner] }`. */
export function total(jobs, prices, now) {
  const sum = { dollars: 0, minutes: {}, unknown: [] }
  for (const job of jobs) {
    const { system, minutes, dollars, unknown } = costOf(job, prices, now)
    sum.dollars += dollars
    if (minutes) sum.minutes[system] = (sum.minutes[system] ?? 0) + minutes
    if (unknown && !sum.unknown.includes(system)) sum.unknown.push(system)
  }
  return sum
}

/** Runs gh and returns its output. No shell: the arguments reach it as they are. */
function gh(args) {
  const { status, stdout, stderr, error } = spawnSync('gh', args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
  })
  if (error) throw new UsageError('minutes: the GitHub command line, gh, is not installed (https://cli.github.com)')
  if (status !== 0) throw new UsageError(`minutes: gh ${args[0]} failed: ${stderr.trim().split('\n')[0]}`)
  return stdout
}

/** Every item of a list, over all its pages. */
const list = (ask, path, key, fields) =>
  ask(['api', '--paginate', path, '--jq', `.${key}[] | {${fields}} | tojson`])
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))

const jobsOf = (ask, repo, id) =>
  // `all` also returns the jobs of earlier attempts: a re-run is paid again.
  list(
    ask,
    `repos/${repo}/actions/runs/${id}/jobs?filter=all&per_page=100`,
    'jobs',
    'started_at,completed_at,conclusion,labels',
  )

export function parseArgs(argv, { prices, plan = 'free', now = new Date() }) {
  const options = { repos: [], plan, prices, now, add: {}, json: false }
  options.since = `${now.toISOString().slice(0, 7)}-01`
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]
    if (flag === '--json') {
      options.json = true
      continue
    }
    const value = argv[++i]
    if (!['--repo', '--plan', '--since', '--like', '--add'].includes(flag)) {
      throw new UsageError(`minutes: unknown option ${flag}; see --help`)
    }
    if (value === undefined) throw new UsageError(`minutes: ${flag} needs a value`)
    if (flag === '--repo') {
      if (!/^[\w.-]+\/[\w.-]+$/.test(value)) throw new UsageError(`minutes: --repo is owner/name, not ${value}`)
      options.repos.push(value)
    } else if (flag === '--plan') {
      if (!Object.hasOwn(prices.included, value)) {
        throw new UsageError(`minutes: --plan is one of ${Object.keys(prices.included).join(', ')}`)
      }
      options.plan = value
    } else if (flag === '--since') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new UsageError('minutes: --since is a date as YYYY-MM-DD')
      options.since = value
    } else if (flag === '--like') {
      if (!/^[\w.-]+\.ya?ml$/.test(value)) throw new UsageError('minutes: --like is the file name of a workflow')
      options.like = value
    } else {
      for (const part of value.split(',')) {
        const [, system, minutes] = /^(\w+)=(\d+)$/.exec(part.trim()) ?? []
        if (!Object.hasOwn(prices.perMinute, system ?? '')) {
          throw new UsageError(`minutes: --add is linux=<n>,windows=<n>,macos=<n>, not ${part}`)
        }
        options.add[system] = (options.add[system] ?? 0) + Number(minutes)
      }
    }
  }
  return options
}

/**
 * The whole count: `{ repos, included, used, minutes, planned, left, whole, fits, notes }`, in dollars. `whole` is false
 * when something could not be counted, so that the real use is higher.
 */
export function count(options, ask = gh, now) {
  const { prices } = options
  const repos = options.repos.length
    ? options.repos
    : [ask(['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner']).trim()]
  const jobs = []
  const notes = []
  let whole = true
  // After half a year a price is a guess.
  if (options.now - Date.parse(prices.asOf) > 183 * 24 * 60 * 60 * 1000) {
    notes.push(`the prices in .github/ci.config.json were read in ${prices.asOf}: look them up again`)
  }
  for (const repo of repos) {
    if (ask(['api', `repos/${repo}`, '--jq', '.visibility']).trim() === 'public') {
      notes.push(
        `${repo} is public: standard runners are free there, so it is not counted (larger ones are paid there too)`,
      )
      continue
    }
    const path = `repos/${repo}/actions/runs?created=%3E%3D${options.since}&per_page=100`
    const runs = list(ask, path, 'workflow_runs', 'id')
    // GitHub's search returns at most a thousand runs.
    if (runs.length >= 1000) {
      whole = false
      notes.push(`${repo} has more than 1,000 runs, and GitHub lists no more: the real use is higher`)
    }
    for (const { id } of runs) jobs.push(...jobsOf(ask, repo, id))
  }
  const used = total(jobs, prices, now)
  const unknown = new Set(used.unknown)
  let like = []

  let planned = Object.entries(options.add).reduce(
    (sum, [system, minutes]) => sum + minutes * prices.perMinute[system],
    0,
  )
  if (options.like) {
    const path = `repos/${repos[0]}/actions/workflows/${options.like}/runs?status=completed&per_page=5`
    // One page is enough here, so this is not `list`, which would read all of them.
    const ids = JSON.parse(ask(['api', path, '--jq', '[.workflow_runs[].id]']))
    if (!ids.length) notes.push(`${options.like} has no finished run yet, so there is nothing to compare with`)
    like = ids.map((id) => total(jobsOf(ask, repos[0], id), prices))
    planned += Math.max(0, ...like.map(({ dollars }) => dollars))
    for (const runner of like.flatMap((each) => each.unknown)) unknown.add(runner)
  }
  for (const runner of unknown) {
    whole = false
    notes.push(
      `the price of the runner ${runner} is not known here: look it up and add it to prices.otherRunners in .github/ci.config.json, with 0 for a machine of your own`,
    )
  }
  // A push of runners without a price is planned too, although it seems to cost nothing.
  const isGuess = like.some((each) => each.unknown.length > 0)
  const isPlanned = planned > 0 || isGuess
  const included = prices.included[options.plan]
  const left = included - used.dollars
  return {
    repos,
    since: options.since,
    plan: options.plan,
    included,
    used: used.dollars,
    minutes: used.minutes,
    left,
    planned,
    isPlanned,
    isGuess,
    whole,
    // What was not counted may have used the rest. A sum of cents in floating point can miss its limit by a hair.
    fits: !isPlanned || (whole && planned <= Math.max(0, left) + 1e-9),
    linuxMinute: prices.perMinute.linux,
    notes,
  }
}

export function report(result) {
  const money = (dollars) => `$${dollars.toFixed(2)}`
  const linux = (dollars) => `${Math.floor(Math.max(0, dollars) / result.linuxMinute + 1e-6)} Linux minutes`
  const [least, most] = result.whole ? ['', ''] : ['at least ', 'at most ']
  const by = Object.entries(result.minutes).map(([system, minutes]) => `${system} ${minutes} min`)
  const lines = [
    `${result.repos.join(', ')} since ${result.since}: ${by.join(', ') || 'nothing yet'}`,
    `used ${least}${money(result.used)} of the ${money(result.included)} that the ${result.plan} plan includes; left: ${most}${money(Math.max(0, result.left))}, or ${linux(result.left)}`,
  ]
  if (result.isPlanned) {
    const no = result.whole
      ? 'it does not fit: make it smaller, wait for the next cycle, or ask the owner'
      : 'nobody can say whether it fits'
    const verdict = result.fits ? 'it fits' : no
    lines.push(
      `planned: ${result.isGuess ? 'at least ' : ''}${money(result.planned)}, or ${linux(result.planned)}: ${verdict}`,
    )
  }
  return [...lines, ...result.notes.map((note) => `note: ${note}`)].join('\n')
}

export function main(argv, { ask = gh, root = ROOT, now } = {}) {
  const { prices, plan } = configIfAny(root) ?? {}
  if (!prices) throw new UsageError('minutes: .github/ci.config.json has no prices')
  const options = parseArgs(argv, { prices, plan, now })
  const result = count(options, ask)
  console.log(options.json ? JSON.stringify(result, null, 2) : report(result))
  return result.fits ? 0 : 1
}

run(import.meta.url, HELP, main)
