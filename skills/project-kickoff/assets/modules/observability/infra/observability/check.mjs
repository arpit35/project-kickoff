// Holds the alerts and dashboards to what they promise, before somebody needs them at night:
//
//   alerts       each says what people notice and names a runbook whose file and section exist, asks a store that is
//                there, and decides on purpose what silence means (noDataState) and what an error of the store means
//   dashboards   valid, read-only, every panel asks a store that is there
//   settings     no dollar sign that Grafana would replace with a variable of its environment
//
// With --images also what only the programs themselves can say, in the images that compose.yaml names: Alloy reads its
// files, Prometheus its settings and every query of the alerts and dashboards.
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HELP = `
node infra/observability/check.mjs             the files alone; needs nothing but Node
node infra/observability/check.mjs --images    also with Alloy and Prometheus, in Docker

Exit 0 when all is well, 1 when something is not, 2 for wrong use or when Docker does not answer.
`

const HERE = dirname(fileURLToPath(import.meta.url))
export const ROOT = resolve(HERE, '..', '..')
const SEVERITIES = ['page', 'ticket']
const NO_DOCKER = 'Docker does not answer'

const read = (...path) => readFileSync(join(...path), 'utf8')
const filesIn = (dir, end) =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((name) => end.test(name))
        .map((name) => join(dir, name))
    : []
const nameOf = (file) => file.split(/[\\/]/).at(-1)

// ------------------------------------------------------------------ alerts

/** The value of a key in a rule's lines, also when it is folded over several (`>-`). */
function valueIn(lines, key) {
  const at = lines.findIndex((line) => new RegExp(`^\\s*(- )?${key}:`).test(line))
  if (at < 0) return undefined
  const value = lines[at].slice(lines[at].indexOf(`${key}:`) + key.length + 1).trim()
  if (!/^[>|]-?$/.test(value)) return value.replace(/^(['"])(.*)\1$/, '$2')
  const depth = lines[at].search(/\S/)
  const more = lines.slice(at + 1)
  const end = more.findIndex((line) => line.trim() && line.search(/\S/) <= depth)
  return more
    .slice(0, end < 0 ? undefined : end)
    .map((line) => line.trim())
    .join(' ')
    .trim()
}

/**
 * The rules of a provisioning file. It reads the form that Grafana exports and this folder uses, where each rule begins
 * with its uid, and it stops at a file whose rules it cannot count: a rule that is not read would look like a good one.
 */
export function rulesOf(text, file) {
  const lines = text.split(/\r?\n/).filter((line) => !/^\s*#/.test(line))
  const first = lines.findIndex((line) => /^\s*rules:\s*$/.test(line))
  if (first < 0) return []
  const depth =
    lines
      .slice(first + 1)
      .find((line) => /^\s*- /.test(line))
      ?.search(/\S/) ?? 0
  const starts = lines.flatMap((line, i) => (i > first && new RegExp(`^ {${depth}}- `).test(line) ? [i] : []))
  const rules = starts.map((start, i) => lines.slice(start, starts[i + 1]))
  const titles = lines.filter((line) => new RegExp(`^ {${depth + 2}}title:`).test(line)).length
  if (!rules.length || titles !== rules.length || rules.some((rule) => !/^\s*- uid: \S/.test(rule[0]))) {
    throw new Error(`${file}: its rules cannot be read. Write each as the others: "- uid:" first, then "title:"`)
  }
  return rules.map((rule) => ({
    ...Object.fromEntries(
      ['uid', 'title', 'expr', 'noDataState', 'execErrState', 'summary', 'description', 'runbook_url'].map((key) => [
        key,
        valueIn(rule, key),
      ]),
    ),
    severity: /severity: *["']?(\w+)/.exec(rule.join('\n'))?.[1],
    stores: rule.flatMap((line) => /datasourceUid: *["']?([\w-]+)/.exec(line)?.[1] ?? []),
  }))
}

/** The names that a heading gets as an address, as GitHub makes them. */
const sectionsOf = (markdown) =>
  [...markdown.replace(/^```[\s\S]*?^```/gm, '').matchAll(/^#+ +(.+?) *$/gm)].map(([, title]) =>
    title
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, '')
      .replace(/\s/g, '-'),
  )

/** What is wrong with a link to a runbook, or nothing. `find(path)` gives the text of a file of the repository. */
export function runbookProblem(link, find) {
  const [, path, section] = /^(?:https:\/\/\S+\/)?(docs\/runbooks\/[\w-]+\.md)(?:#([\w-]+))?$/.exec(link) ?? []
  if (!path) return `runbook_url has to end in docs/runbooks/<file>.md#<section>, not in "${link}"`
  const text = find(path)
  if (text === undefined) return `${path} does not exist`
  return section && !sectionsOf(text).includes(section) ? `${path} has no section #${section}` : undefined
}

export function alertProblems(rules, stores, find) {
  const seen = new Set()
  return rules.flatMap((rule) => {
    const wrong = []
    for (const key of ['uid', 'title']) {
      if (seen.has(`${key} ${rule[key]}`)) wrong.push(`another alert has the ${key} ${rule[key]} too`)
      seen.add(`${key} ${rule[key]}`)
    }
    for (const key of ['summary', 'description'])
      if (!rule[key]) wrong.push(`${key} is missing: what do people notice?`)
    if (!SEVERITIES.includes(rule.severity)) wrong.push(`severity is one of ${SEVERITIES.join(', ')}`)
    if (!rule.noDataState) wrong.push('noDataState is missing: is silence fine here, or the fault itself?')
    if (!rule.execErrState) wrong.push('execErrState is missing: what when the store does not answer?')
    wrong.push(
      ...rule.stores
        .filter((uid) => uid !== '__expr__' && !stores.includes(uid))
        .map((uid) => `there is no data source ${uid}`),
    )
    if (!rule.stores.some((uid) => uid !== '__expr__')) wrong.push('it asks no data source')
    const link = rule.runbook_url
      ? runbookProblem(rule.runbook_url, find)
      : 'runbook_url is missing: what does the person do who gets it?'
    return [...wrong, ...(link ? [link] : [])].map((problem) => `${rule.title}: ${problem}`)
  })
}

// ------------------------------------------------------------------ dashboards and settings

export function dashboardProblems(dashboards, stores) {
  const seen = new Set()
  return dashboards.flatMap(({ file, dashboard }) => {
    const wrong = []
    if (!dashboard.uid || seen.has(dashboard.uid)) wrong.push('its uid is missing, or another dashboard has it')
    seen.add(dashboard.uid)
    if (dashboard.editable !== false) wrong.push('"editable": false is missing: what somebody changes by hand is lost')
    const panels = (dashboard.panels ?? []).flatMap((panel) => [panel, ...(panel.panels ?? [])])
    if (!panels.length) wrong.push('it has no panel')
    if (new Set(panels.map(({ id }) => id)).size !== panels.length) wrong.push('two panels have the same id')
    for (const panel of panels.filter(({ type }) => type !== 'row' && type !== 'text')) {
      const at = `panel "${panel.title || panel.id}"`
      if (!panel.title) wrong.push(`${at} has no title`)
      if (!panel.targets?.some(({ expr, query }) => expr || query)) wrong.push(`${at} asks nothing`)
      const asked = [panel.datasource, ...(panel.targets ?? []).map(({ datasource }) => datasource)].map(
        (each) => each?.uid,
      )
      for (const uid of new Set(asked)) if (!stores.includes(uid)) wrong.push(`${at}: there is no data source ${uid}`)
    }
    return wrong.map((problem) => `${file}: ${problem}`)
  })
}

/** Lines with a single dollar sign. Grafana puts a variable of its environment there, mostly an empty one. */
export const dollarProblems = (text, file) =>
  text
    .split(/\r?\n/)
    .flatMap((line, i) =>
      /^\s*#/.test(line) || !line.replaceAll('$$', '').includes('$')
        ? []
        : [`${file}:${i + 1}: write $$ for one dollar sign`],
    )

/** Everything the folder holds. `roots` are the folders in which a runbook may be. */
export function gather(here = HERE, roots = [ROOT]) {
  const provisioning = join(here, 'grafana', 'provisioning')
  const problems = []
  const settings = ['alerting', 'dashboards', 'datasources'].flatMap((name) =>
    filesIn(join(provisioning, name), /\.ya?ml$/),
  )
  for (const file of settings) problems.push(...dollarProblems(read(file), nameOf(file)))
  const sources = filesIn(join(provisioning, 'datasources'), /\.ya?ml$/)
    .map((file) => read(file))
    .join('\n')
  const stores = [...sources.matchAll(/^ {2,4}uid: *["']?([\w-]+)/gm)].map(([, uid]) => uid)
  const rules = []
  for (const file of filesIn(join(provisioning, 'alerting'), /\.ya?ml$/)) {
    try {
      rules.push(...rulesOf(read(file), nameOf(file)))
    } catch (error) {
      problems.push(error.message)
    }
  }
  const dashboards = []
  for (const file of filesIn(join(here, 'grafana', 'dashboards'), /\.json$/)) {
    try {
      dashboards.push({ file: nameOf(file), dashboard: JSON.parse(read(file)) })
    } catch (error) {
      problems.push(`${nameOf(file)} is not valid JSON: ${error.message}`)
    }
  }
  if (!rules.length) problems.push('there is no alert, so nobody would hear of a fault')
  if (!dashboards.length) problems.push('there is no dashboard')
  const find = (path) =>
    roots
      .map((root) => join(root, path))
      .filter(existsSync)
      .map((file) => read(file))[0]
  problems.push(...alertProblems(rules, stores, find), ...dashboardProblems(dashboards, stores))
  return { rules, dashboards, problems }
}

// ------------------------------------------------------------------ with the programs

/** The queries for Prometheus as a file of rules, which its own tool reads. JSON is YAML too. */
export function queriesOf({ rules, dashboards }) {
  const filled = (expr) => expr.replace(/\$__(rate_interval|interval)/g, '5m').replace(/\$\{?\w+\}?/g, '.+')
  const panels = dashboards.flatMap(({ file, dashboard }) =>
    (dashboard.panels ?? []).flatMap((panel) =>
      (panel.targets ?? [])
        .filter(({ datasource }) => datasource?.uid === 'prometheus')
        .map(({ expr }) => [`${file}: ${panel.title}`, filled(expr)]),
    ),
  )
  const named = [
    ...rules.filter(({ stores }) => stores.includes('prometheus')).map(({ title, expr }) => [title, expr]),
    ...panels,
  ]
  return JSON.stringify({
    groups: [{ name: 'queries', rules: named.map(([alert, expr], i) => ({ alert, expr, labels: { n: `${i}` } })) }],
  })
}

/** The image a service of compose.yaml runs with, unless .env names another. */
export function imageOf(compose, service) {
  const [, block] = new RegExp(`^  ${service}:\\n((?:    .*\\n|\\s*\\n)+)`, 'm').exec(compose.replace(/\r/g, '')) ?? []
  const image = /image: *(?:\$\{\w+:-)?([^\s}]+)/.exec(block ?? '')?.[1]
  if (!image) throw new Error(`compose.yaml names no image for ${service}`)
  return image
}

function askPrograms(found, run) {
  const compose = read(HERE, 'compose.yaml')
  const [alloy, prometheus] = ['alloy', 'prometheus'].map((service) => imageOf(compose, service))
  const once = ['run', '--rm', '--interactive', '--network', 'none']
  const tool = [...once, '--entrypoint', 'promtool']
  const settings = `${join(HERE, 'prometheus.yml')}:/etc/prometheus/prometheus.yml:ro`
  return [
    [
      'Alloy, its files',
      [...once, '--volume', `${join(HERE, 'alloy')}:/etc/alloy:ro`, alloy, 'validate', '/etc/alloy'],
    ],
    [
      'Prometheus, its settings',
      [...tool, '--volume', settings, prometheus, 'check', 'config', '/etc/prometheus/prometheus.yml'],
    ],
    ['Prometheus, every query', [...tool, prometheus, 'check', 'rules', '--lint=none'], queriesOf(found)],
  ].flatMap(([what, args, input = '']) => {
    const { status, stdout, stderr, error } = run('docker', args, { input, encoding: 'utf8', windowsHide: true })
    if (error || status === 125) return [`${NO_DOCKER}: ${error?.message ?? stderr.trim()}`]
    return status === 0 ? [] : [`${what}: ${`${stdout}\n${stderr}`.trim()}`]
  })
}

export function main(argv, { roots, run = spawnSync } = {}) {
  if (argv.includes('--help')) return (console.log(HELP), 0)
  if (argv.some((word) => word !== '--images')) return (console.error(HELP), 2)
  const found = gather(HERE, roots)
  const problems = [...found.problems, ...(argv.includes('--images') ? askPrograms(found, run) : [])]
  for (const problem of problems) console.error(problem)
  if (problems.some((problem) => problem.startsWith(NO_DOCKER))) return 2
  if (problems.length) return 1
  console.log(
    `${found.rules.length} alerts with their runbooks and ${found.dashboards.length} dashboards are in order.`,
  )
  return 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2))
