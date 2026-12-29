// Reads and checks a project's settings: research/delivery/delivery.config.json, and the steps that each part of the
// project brings in research/delivery/steps/<part>.json. The tools know nothing about languages, runners or folders;
// README.md beside them documents every setting.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { globToRegExp } from './globs.mjs'
import { PROOFS } from './proofs.mjs'
import { ROOT, UsageError, WORKTREES } from './repo.mjs'

export const CONFIG_FILE = 'research/delivery/delivery.config.json'
export const STEPS_FOLDER = 'research/delivery/steps'
/** The runs, from the smallest: the builder's, the validator's, the one between slices that a project can turn on, the milestone's. */
export const MODES = ['own', 'check', 'checkpoint', 'full']
export const LANES = ['single', 'paired', 'parallel']
/** Which older tests a slice runs beside its own: none, or those that use the files it changed. Never a whole suite. */
export const SLICE_TESTS = ['own', 'reached']
/** How the older tests of a change are found: by the name that changed, or by its whole file. */
export const CHOOSE_BY = ['name', 'file']
/** A run of everything the settings have, whatever changed. The checkpoint's has one browser and nothing that measures. */
export const isWhole = (mode) => mode === 'checkpoint' || mode === 'full'

/** The systems a step can be for, by Node's names for them. */
export const SYSTEMS = { win32: 'windows', linux: 'linux', darwin: 'macos' }

const CHECKED = ['check', 'checkpoint', 'full']
const LATER = ['checkpoint', 'full']
/**
 * What a kind of step does when its settings do not say: where it runs, when, and whether it is one of the cheap checks.
 * `reached` are its runs when `verify.sliceTests` asks for more than a slice's own tests, as it does when nothing is set.
 * The builder's grow by the guards alone, which take seconds: who adds a thing hears at once which list it is missing in.
 */
export const KINDS = {
  static: { modes: MODES, cheap: true, order: 0 },
  guards: { modes: LATER, reached: MODES, cheap: true, order: 0 },
  build: { modes: MODES, order: 1 },
  'own-tests': { modes: ['own', 'check'], picksTests: true, ownOnly: true, order: 2 },
  'related-unit': { modes: LATER, reached: CHECKED, picksTests: true, order: 2 },
  unit: { modes: LATER, reached: CHECKED, order: 2 },
  custom: { modes: CHECKED, order: 2 },
  'e2e-own': { modes: ['own', 'check'], picksTests: true, ownOnly: true, order: 3 },
  e2e: { modes: LATER, reached: CHECKED, picksTests: true, order: 3 },
  docker: { modes: CHECKED, order: 4 },
  scan: { modes: CHECKED, order: 5 },
  parity: { modes: ['full'], order: 6 },
}

/** The forms a test file can take in a command: its path, a pattern for exactly it, its folder, its name without an ending. */
export const TEST_WORDS = ['test', 'testPattern', 'testDir', 'testName']
/** Placeholders that repeat their argument once for each value, and those that stand for one value. */
export const EACH = ['file', 'source', ...TEST_WORDS, 'browser', 'rule']
export const ONE = ['base', 'slice', 'logs', 'root', 'step', 'report', 'repeats', 'stopAfter', 'coverage', 'changedDir']
const PROVE = ['times', 'title', 'titlePattern']

/** What people and record.mjs write while a check runs. slices.json and milestones.json are not here: tests may read them. */
const RECORDS = [
  ...['research/PROGRESS.md', 'research/delivery/actuals.csv', 'research/delivery/followups.md'],
  ...['research/delivery/decisions-log.md', 'research/delivery/owner-actions.md', 'research/delivery/reports/**'],
  ...['research/delivery/briefs/**', 'research/delivery/milestones/**'],
]
const DEFAULTS = {
  sliceTests: 'reached',
  chooseBy: 'name',
  checkpointEvery: 0,
  repeats: { least: 3, most: 5, minutes: 10 },
  proofRuns: { slice: 5, milestone: 20 },
  maxReruns: 2,
  wideFailure: 3,
  hubLimit: 12,
  coverage: 90,
  parallel: 2,
  lock: { lookSeconds: 1, goneAfterSeconds: 300 },
  watch: { stillMinutes: 20, silentMinutes: 15, everyMinutes: 5 },
  quiet: { processor: 40, memory: 90, lookSeconds: 5, waitMinutes: 10 },
  env: {},
  records: RECORDS,
  notChecked: [{ files: ['**/*.md'], why: 'documents' }],
  notScanned: [],
  sharedCode: [],
  mainFlows: [],
  areas: [],
  imports: {},
  leftovers: [],
  versions: [],
  steps: [],
  prove: [],
}
/** The settings that are a group of numbers, each with a default of its own. */
const GROUPS = ['lock', 'watch', 'quiet']
const STEP_KEYS = new Set([
  ...['id', 'kind', 'cwd', 'command', 'scoped', 'rerun', 'coverageArgs', 'coverageSettings', 'argsIf', 'files', 'sources', 'tests', 'inputs'],
  ...['golden', 'wholeWhen', 'onlyIf', 'runIfMissing', 'modes', 'systems', 'browsers', 'lock', 'cheap', 'order', 'group', 'needs', 'env'],
  ...['stopAfter', 'program', 'ifMissing', 'off', 'timeoutMinutes', 'proves', 'repeats', 'filesRead', 'dockerMemoryGB', 'quiet', 'note'],
])
/** Folders and files that any command makes again, so nobody misses them when a lane is closed. */
const REMADE = [
  ...['node_modules', '.venv', 'venv', '__pycache__', 'dist', 'build', 'out', 'target', 'bin', 'obj', 'coverage', 'htmlcov'],
  ...['.cache', '.*_cache', '.vite', '.next', '.turbo', '.gradle', '.dart_tool', '*.egg-info', '*.tsbuildinfo', '.coverage*'],
  ...['test-results', 'playwright-report', 'blob-report', '.DS_Store'],
]
/** The lists of a file in steps/, each added to the one of the same name under "verify". */
const PART_LISTS = ['steps', 'sharedCode', 'mainFlows', 'notChecked', 'notScanned', 'areas', 'leftovers', 'versions', 'prove']
const PART_KEYS = new Set([...PART_LISTS, 'module', 'about', 'imports', 'ports', 'scan'])

const isObject = (x) => typeof x === 'object' && x !== null && !Array.isArray(x)
const isStrings = (x) => Array.isArray(x) && x.every((s) => typeof s === 'string' && s !== '')
const stepsOf = (part) => (Array.isArray(part?.steps) ? part.steps : [])

// ------------------------------------------------------------------ the order of steps

/**
 * The runs a step takes part in. What its settings say counts, and a step that runs in `check` and in `full` also runs in
 * between: settings from before there was a checkpoint name only those two. A step that names its test files is one of
 * tests, whatever its kind is called. Browser tests that no command can choose are never a slice's: all of them would run.
 */
function modesOf(step, sliceTests) {
  const { modes, reached = modes } = KINDS[step.kind]
  const choosesTests = step.scoped?.some((word) => TEST_WORDS.some((name) => word.includes(`{${name}}`)))
  if (step.modes) return step.modes.includes('check') && step.modes.includes('full') ? MODES.filter((m) => m === 'checkpoint' || step.modes.includes(m)) : step.modes
  if (sliceTests === 'reached') return step.kind === 'e2e' && !choosesTests ? LATER : reached
  return step.kind === 'custom' && step.tests ? LATER : modes
}

/** The order of a run: cheap checks, then by `order`, then as the settings list them. */
export const inOrder = (steps) =>
  [...steps].sort((a, b) => Number(b.cheap) - Number(a.cheap) || a.order - b.order || a.index - b.index)

/** Steps that may run side by side: neighbours with the same group. */
export function batches(steps) {
  const out = []
  for (const step of inOrder(steps)) {
    const last = out.at(-1)
    if (step.group && last?.[0].group === step.group && last[0].cheap === step.cheap) last.push(step)
    else out.push([step])
  }
  return out
}

// ------------------------------------------------------------------ mistakes, in words

/** The placeholders of a command that no tool knows: a typing mistake must not reach a program as text. */
const unknownPlaceholders = (argv, known) =>
  argv.flatMap((a) => [...a.matchAll(/(?<!\{)\{([a-zA-Z]+)\}/g)].map((m) => m[1])).filter((n) => !known.includes(n))

function hasOneGroup(pattern) {
  try {
    return typeof pattern === 'string' && new RegExp(`${pattern}|`).exec('').length === 2
  } catch {
    return false
  }
}

function checkStep(step, at, say) {
  if (!isObject(step)) return say(`${at} is not an object`)
  if (!/^[a-z0-9][a-z0-9-]*$/.test(step.id ?? '')) say(`${at}: id must be lower-case-with-hyphens`)
  if (!KINDS[step.kind]) say(`${at}: kind must be one of ${Object.keys(KINDS).join(', ')}`)
  for (const key of Object.keys(step)) if (!STEP_KEYS.has(key)) say(`${at}: there is no setting "${key}"`)
  if (!step.command && !step.scoped) say(`${at}: needs a command, a scoped command, or both`)
  else if (!step.command && (step.modes ?? KINDS[step.kind]?.modes)?.some(isWhole))
    say(`${at}: --checkpoint and --full need a command for the whole project; give it one, or leave them out of its modes`)
  for (const key of ['command', 'scoped', 'rerun', 'coverageArgs']) {
    if (step[key] === undefined) continue
    if (!isStrings(step[key]) || (!step[key].length && key !== 'coverageArgs'))
      say(`${at}: ${key} must be a list of words, one for each argument, never one line for a shell`)
    else for (const name of unknownPlaceholders(step[key], [...EACH, ...ONE])) say(`${at}: ${key} has an unknown {${name}}`)
  }
  if (step.argsIf && !(isObject(step.argsIf) && Object.values(step.argsIf).every(isStrings)))
    say(`${at}: argsIf needs a list of words for each file, such as { "scan.toml": ["--config", "{root}/scan.toml"] }`)
  for (const key of ['files', 'sources', 'tests', 'golden', 'inputs', 'wholeWhen', 'coverageSettings', 'onlyIf', 'needs'])
    if (step[key] !== undefined && !isStrings(step[key])) say(`${at}: ${key} must be a list of texts`)
  if (step.modes && !(isStrings(step.modes) && step.modes.every((m) => MODES.includes(m))))
    say(`${at}: modes takes ${MODES.join(', ')}`)
  if (step.systems && !(isStrings(step.systems) && step.systems.length && step.systems.every((s) => Object.values(SYSTEMS).includes(s))))
    say(`${at}: systems takes ${Object.values(SYSTEMS).join(', ')}, the computers that the step is for`)
  if (KINDS[step.kind]?.picksTests && !step.tests) say(`${at}: a ${step.kind} step needs tests, the patterns of its test files`)
  if (step.runIfMissing && !step.inputs) say(`${at}: runIfMissing needs inputs, the files that decide what is installed`)
  if (step.browsers && !(isStrings(step.browsers.slice) && isStrings(step.browsers.full)))
    say(`${at}: browsers needs two lists, slice and full`)
  if (step.repeats !== undefined && step.repeats !== true && !(Number.isInteger(step.repeats) && step.repeats >= 1))
    say(`${at}: repeats takes a whole number from 1, or true for what verify.repeats says`)
  if (step.repeats !== undefined && !KINDS[step.kind]?.ownOnly) say(`${at}: only own-tests and e2e-own steps have repeats: other tests run once`)
  if (step.filesRead !== undefined && !hasOneGroup(step.filesRead))
    say(`${at}: filesRead takes a pattern with one group, the number of files that the program says it read, such as "on (\\d+) files"`)
  if (step.dockerMemoryGB !== undefined && !(step.dockerMemoryGB > 0)) say(`${at}: dockerMemoryGB is a number over 0: what its containers take of Docker's memory at the most`)
  if (step.quiet && (step.group || step.lock === false || (step.cheap ?? KINDS[step.kind]?.cheap)))
    say(`${at}: a step that measures holds the machine lock and has nothing beside it, so it cannot be cheap and has no group and no "lock": false`)
  if (step.ifMissing && !['fail', 'note'].includes(step.ifMissing)) say(`${at}: ifMissing takes fail or note`)
  if (step.off !== undefined && !/^D\d{2,}$/.test(step.off)) say(`${at}: off takes the id of the owner's decision, such as D04`)
}

/** Every step has an id of its own, and what it needs runs in a batch before it, or it would wait for ever. */
function checkOrder(verify, say) {
  const from = new Map()
  for (const { id, file } of verify.steps) {
    if (from.has(id)) say(`the step id "${id}" is used twice, in ${from.get(id)} and in ${file}`)
    else from.set(id, file)
  }
  const place = new Map(batches(verify.steps).flatMap((batch, i) => batch.map((s) => [s.id, i])))
  for (const s of verify.steps)
    for (const need of s.needs)
      if (!place.has(need)) say(`${s.file} (${s.id}): needs "${need}", which is no step`)
      else if (place.get(need) >= place.get(s.id)) say(`${s.file} (${s.id}): needs "${need}", which does not run before it: see order and group`)
}

/** Rule sets, and the files they are for: without these a language would count as scanned that no rule knows. */
function checkScan(scan, at, needsFiles, say) {
  if (scan === undefined) return
  if (!isStrings(scan?.semgrepRules)) say(`${at}scan needs semgrepRules, a list of rule sets`)
  if (scan?.files === undefined ? needsFiles : !isStrings(scan.files)) say(`${at}scan needs files, the languages of its rule sets as a list of patterns`)
}

/** Every mistake in a configuration and in the files of steps/, in words. */
export function configProblems(config, parts = []) {
  const problems = []
  const say = (text) => problems.push(text)
  if (!isObject(config)) return ['it is not a JSON object']
  if (!isObject(config.project) || !config.project.slug) say('project.slug is missing')
  if (!Number.isInteger(config.maxAgents) || config.maxAgents < 1) say('maxAgents must be a whole number from 1')
  if (!LANES.includes(config.lanes)) say(`lanes takes ${LANES.join(', ')}`)
  if (config.worktrees !== undefined && !isObject(config.worktrees)) say('worktrees must be an object')
  for (const key of ['ports', 'remade'])
    if (config.worktrees?.[key] !== undefined && !isStrings(config.worktrees[key])) say(`worktrees.${key} must be a list of texts`)
  checkScan(config.scan, '', false, say)
  const { design = {} } = config
  if (!isObject(design) || ![undefined, null].includes(design.record) && typeof design.record !== 'string' || design.pictureLimitMB !== undefined && !(design.pictureLimitMB > 0))
    say('design takes record (a folder, or null) and pictureLimitMB (a number over 0)')
  const v = config.verify ?? {}
  if (!isObject(v)) return [...problems, 'verify must be an object']
  for (const key of Object.keys(v)) if (!(key in DEFAULTS)) say(`verify has no setting "${key}"`)
  for (const group of GROUPS)
    for (const [key, value] of Object.entries(v[group] ?? {}))
      if (!(key in DEFAULTS[group]) || !(value > 0)) say(`verify.${group}.${key} is no setting, or not a number over 0`)
  const isCount = (n, least) => Number.isInteger(n) && n >= least
  for (const [key, least] of Object.entries({ wideFailure: 1, hubLimit: 1, parallel: 1, maxReruns: 0, coverage: 0, checkpointEvery: 0 }))
    if (v[key] !== undefined && !isCount(v[key], least)) say(`verify.${key} must be a whole number from ${least}`)
  if (v.chooseBy !== undefined && !CHOOSE_BY.includes(v.chooseBy)) say(`verify.chooseBy takes ${CHOOSE_BY.join(' or ')}`)
  if (v.sliceTests !== undefined && !SLICE_TESTS.includes(v.sliceTests)) say(`verify.sliceTests takes ${SLICE_TESTS.join(' or ')}`)
  const { least, most, minutes, ...others } = isObject(v.repeats) ? { ...DEFAULTS.repeats, ...v.repeats } : DEFAULTS.repeats
  const isRange = isObject(v.repeats) && isCount(least, 1) && isCount(most, least) && minutes > 0 && !Object.keys(others).length
  if (v.repeats !== undefined && !isRange && !isCount(v.repeats, 1))
    say('verify.repeats takes least, most (whole numbers from 1) and minutes, such as { "least": 3, "most": 5, "minutes": 10 }, or one whole number')
  const proof = v.proofRuns ?? DEFAULTS.proofRuns
  const isProof = isObject(proof) && Object.entries(proof).every(([key, n]) => key in DEFAULTS.proofRuns && isCount(n, 1))
  if (!isCount(proof, 1) && !isProof) say('verify.proofRuns takes a whole number from 1 for slice and for milestone, such as { "slice": 5, "milestone": 20 }')
  if (v.records !== undefined && !isStrings(v.records)) say('verify.records must be a list of texts')

  for (const { file, data } of [{ file: CONFIG_FILE, data: v }, ...parts]) {
    const name = file === CONFIG_FILE ? 'verify.' : `${file}: `
    if (!isObject(data)) {
      say(`${file} is not a JSON object`)
      continue
    }
    if (data !== v) for (const key of Object.keys(data)) if (!PART_KEYS.has(key)) say(`${name}there is no setting "${key}" here`)
    if (data !== v) checkScan(data.scan, name, true, say)
    for (const key of ['sharedCode', 'mainFlows', 'leftovers', 'ports'])
      if (data[key] !== undefined && !isStrings(data[key])) say(`${name}${key} must be a list of texts`)
    for (const key of PART_LISTS) if (data[key] !== undefined && !Array.isArray(data[key])) say(`${name}${key} must be a list`)
    stepsOf(data).forEach((s, i) => checkStep(s, `${name}steps[${i}]${s?.id ? ` (${s.id})` : ''}`, say))
    const list = (key) => (Array.isArray(data[key]) ? data[key].entries() : [])
    for (const [i, a] of list('areas'))
      if (typeof a?.code !== 'string' || !isStrings(a?.tests)) say(`${name}areas[${i}] needs code (a pattern) and tests (patterns)`)
    for (const [i, v] of list('versions'))
      if (!isStrings([v?.program, v?.pinnedIn]) || (v.field !== undefined && !isStrings([v.field])) || (v.args !== undefined && !isStrings(v.args)))
        say(`${name}versions[${i}] needs program and pinnedIn, the file that pins it; field and args only when it needs them`)
    for (const [key, what] of [['notChecked', 'step reads them'], ['notScanned', 'scan has rules for them']])
      for (const [i, n] of list(key))
        if (!isStrings(n?.files) || typeof n?.why !== 'string' || !n.why.trim()) say(`${name}${key}[${i}] needs files (patterns) and why, the reason that no ${what}`)
    for (const [i, p] of list('prove')) {
      if (!isStrings(p?.tests) || !isStrings(p?.command)) say(`${name}prove[${i}] needs tests (patterns) and a command`)
      else for (const n of unknownPlaceholders(p.command, [...EACH, ...ONE, ...PROVE])) say(`${name}prove[${i}] has an unknown {${n}}`)
    }
  }
  if (problems.length) return problems
  const { verify } = withDefaults(config, parts)
  checkOrder(verify, say)
  try {
    const globs = [...verify.records, ...verify.sharedCode, ...verify.areas.map((a) => a.code), ...[...verify.notChecked, ...verify.notScanned].flatMap((n) => n.files)]
    globs.push(...verify.mainFlows)
    for (const s of verify.steps) for (const key of ['files', 'sources', 'tests', 'golden', 'inputs', 'wholeWhen']) globs.push(...(s[key] ?? []))
    for (const g of globs) globToRegExp(g.replace(/^!/, ''))
  } catch (e) {
    say(e.message)
  }
  return problems
}

// ------------------------------------------------------------------ one configuration from its files

/**
 * The files a step can judge. Rule sets judge the languages they are for, and not every file that is handed to them;
 * what the step leaves out stays out. A step that the owner took out needs no rules: it stands for all of its files.
 */
const judgesOf = ({ command, scoped, files = [], inputs = [], off }, scan) =>
  !off && [...(command ?? []), ...(scoped ?? [])].some((word) => word.includes('{rule}'))
    ? [...scan.files, ...files.filter((f) => f.startsWith('!'))]
    : [...files, ...inputs]

/** A configuration with the files of steps/ joined and every default filled in. Each step knows its `file`. */
export function withDefaults(config, parts = []) {
  const verify = { ...DEFAULTS, ...(config.verify ?? {}) }
  for (const group of GROUPS) verify[group] = { ...DEFAULTS[group], ...verify[group] }
  const { proofRuns: proof } = verify // one number counts for both
  verify.proofRuns = isObject(proof) ? { ...DEFAULTS.proofRuns, ...proof } : { slice: proof, milestone: proof }
  const timesOf = (n) => (isObject(n) ? { ...DEFAULTS.repeats, ...n } : { least: n, most: n })
  verify.repeats = timesOf(verify.repeats)
  const all = [{ file: CONFIG_FILE, data: verify }, ...parts]
  const joined = (key) => [...new Set([config, ...parts.map((p) => p.data)].flatMap((d) => d.scan?.[key] ?? []))]
  const scan = { semgrepRules: joined('semgrepRules'), files: joined('files') }
  const steps = all.flatMap(({ file, data }) => stepsOf(data).map((s) => ({ ...s, file })))
  const versions = all.flatMap(({ file, data }) => (data.versions ?? []).map((v) => ({ ...v, file })))
  for (const key of PART_LISTS) verify[key] = all.flatMap(({ data }) => data[key] ?? [])
  verify.versions = versions
  verify.records = [...new Set([...verify.records, PROOFS])] // prove.mjs writes it after the check, whatever a project's list says
  verify.imports = all.map(({ data }) => data.imports).filter((i) => i?.code) // two parts may give "@/" two meanings
  verify.steps = steps.map((step, i) => {
    const kind = KINDS[step.kind]
    const cheap = step.cheap ?? Boolean(kind.cheap)
    return {
      cwd: '.', files: [], sources: [], needs: [], env: {}, argsIf: {}, ifMissing: 'fail', group: null, order: kind.order,
      lock: !cheap, proves: step.kind !== 'scan',
      ...step,
      modes: modesOf(step, verify.sliceTests), repeats: (step.repeats ?? kind.ownOnly) === true ? verify.repeats : timesOf(step.repeats ?? 1),
      judges: judgesOf(step, scan), cheap, index: i, picksTests: Boolean(kind.picksTests), ownOnly: Boolean(kind.ownOnly),
    }
  })
  const lane = { root: WORKTREES, portBase: 20_000, portStep: 100, ports: [], ...config.worktrees }
  return {
    defaultBranch: 'main',
    ...config,
    scan,
    worktrees: { ...lane, remade: [...REMADE, ...(lane.remade ?? [])], ports: [...new Set([...lane.ports, ...parts.flatMap(({ data }) => data.ports ?? [])])] },
    verify,
  }
}

function readSettings(root, name) {
  try {
    return JSON.parse(readFileSync(join(root, name), 'utf8').replace(/^\uFEFF/, ''))
  } catch (e) {
    throw new UsageError(`${name} is not valid JSON: ${e.message}`)
  }
}

/** The files of steps/ in the order of their names: `[{ file, data }]`. Those of CI (*.ci.json) are not ours. */
export function readParts(root = ROOT) {
  const folder = join(root, STEPS_FOLDER)
  if (!existsSync(folder)) return []
  const names = readdirSync(folder).filter((n) => n.endsWith('.json') && !n.endsWith('.ci.json')).sort()
  return names.map((n) => ({ file: `${STEPS_FOLDER}/${n}`, data: readSettings(root, `${STEPS_FOLDER}/${n}`) }))
}

/** A check may be taken out only with the owner's word: without this, "off" would be the quickest way to a green run. */
function checkOff(steps, root) {
  const off = steps.filter((s) => s.off)
  if (!off.length) return []
  const file = 'research/plan/decisions.json'
  const decisions = existsSync(join(root, file)) ? readSettings(root, file).decisions : []
  return off.flatMap((s) => {
    const status = decisions?.find((d) => d.id === s.off)?.status
    if (['approved', 'overridden'].includes(status)) return []
    return `${s.id} is off by ${s.off}, which ${status ? `the owner has not answered: its status is "${status}"` : `is not in ${file}`}`
  })
}

/** The project's configuration, checked, or a UsageError that names every mistake. */
export function loadConfig(root = ROOT) {
  if (!existsSync(join(root, CONFIG_FILE))) throw new UsageError(`${CONFIG_FILE} is missing`)
  const config = readSettings(root, CONFIG_FILE)
  const parts = readParts(root)
  const problems = configProblems(config, parts)
  if (problems.length) throw new UsageError(`${CONFIG_FILE}: ${problems.join('; ')}`)
  const whole = withDefaults(config, parts)
  const off = checkOff(whole.verify.steps, root)
  if (off.length) throw new UsageError(off.join('; '))
  return whole
}
