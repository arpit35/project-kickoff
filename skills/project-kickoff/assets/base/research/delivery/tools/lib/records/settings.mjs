// The settings of record.mjs, check-records.mjs and agent-time.mjs in delivery.config.json, with their defaults.
import { loadConfig } from '../../../../plan/lib/plan.mjs'
import { withDefaults } from '../config.mjs'
import { UsageError, insideBigger } from '../repo.mjs'

const DEFAULTS = {
  fold: true, // a finished milestone keeps one row, so that the ledger stays short enough to be read every time
  format: null, // the command that formats records, one word an entry, with "{file}" where the files go
}
export const COMMIT = {
  pattern: '^(feat|fix|docs|test|refactor|perf|style|chore|ci|build|revert)(\\([^)]+\\))?!?: \\S',
  maxSubject: 72,
  recordsPrefix: 'chore(delivery): ',
}
export const DEFECT_AREAS = [
  ...['acceptance', 'scope', 'production', 'interface', 'a11y', 'tests'],
  ...['observability', 'security', 'data', 'deps', 'docs', 'process'],
]

const isWords = (x) => Array.isArray(x) && x.length > 0 && x.every((word) => typeof word === 'string' && word)
const isPattern = (text) => {
  try {
    return typeof text === 'string' && Boolean(new RegExp(text))
  } catch {
    return false
  }
}
const RULES = [
  ['records.fold', (s) => typeof s.fold === 'boolean', 'true or false'],
  ['records.format', (s) => s.format === null || (isWords(s.format) && s.format.includes('{file}')), 'a list of words with "{file}" in it'],
  ['commit.pattern', (s) => isPattern(s.commit.pattern), 'a regular expression'],
  ['commit.maxSubject', (s) => s.commit.maxSubject > 0, 'a number'],
  ['commit.recordsPrefix', (s) => new RegExp(s.commit.pattern).test(`${s.commit.recordsPrefix}x`), 'a text that fits commit.pattern'],
  ['defectAreas', (s) => isWords(s.defectAreas), 'a list of words'],
]

/** The settings that a configuration gives, or a UsageError that names the wrong one. */
export function settingsOf(config) {
  const given = config.verify ?? {}
  const own = Object.fromEntries(['records', 'watch'].filter((key) => given[key]).map((key) => [key, given[key]]))
  const { records: runRecords, watch } = withDefaults({ verify: own }).verify
  const settings = {
    ...DEFAULTS,
    ...config.records,
    commit: { ...COMMIT, ...config.commit },
    defectAreas: config.defectAreas ?? DEFECT_AREAS,
    maxAgents: config.maxAgents ?? 3,
    lanes: config.lanes ?? 'single',
    runRecords, // what a run of verify.mjs does not count as a change
    silentMs: watch.silentMinutes * 60_000, // a longer silence is nobody's work
    steps: Array.isArray(given.steps) ? given.steps : [],
  }
  for (const [name, isGood, what] of RULES)
    if (!isGood(settings)) throw new UsageError(`${name} in delivery.config.json has to be ${what}`)
  return settings
}

export const readSettings = (root) => settingsOf(loadConfig(root))

/** Refuses to work on a folder of a bigger repository. */
export function mustBeWhole(root) {
  const why = insideBigger(root)
  if (why) throw new UsageError(why)
}

/** The plan's scripts and these tools each have a class for wrong use; a program reports both as its own. */
export const asOwnError = (Own, work) => {
  try {
    return work()
  } catch (e) {
    throw e?.constructor?.name === 'UsageError' && !(e instanceof Own) ? new Own(e.message) : e
  }
}
