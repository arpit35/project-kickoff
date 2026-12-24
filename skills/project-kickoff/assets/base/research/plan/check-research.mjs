// Checks the three research files: research-digest.json, competitor-matrix.json and gaps.json.
//
//   node research/plan/check-research.mjs                   the whole check, after the critic
//   node research/plan/check-research.mjs --before-critic   the same, while gaps may still wait for a verdict
//
// The rules exist because the plan is built on these files: a claim nobody can look up, a rating without a source or a
// recommendation that points nowhere would be found only after it was built. Exit 0 fine, 1 problems, 2 wrong use.
// Node >= 22, no dependencies, no network: links are checked for their form, not opened.
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const PLAN = 'research/plan'
export const FILES = {
  digest: `${PLAN}/research-digest.json`,
  matrix: `${PLAN}/competitor-matrix.json`,
  gaps: `${PLAN}/gaps.json`,
}
const VERDICTS = ['feasible', 'feasible-with-changes', 'not-now']
const CONFIDENCE = ['verified', 'reported', 'inferred']
const LEVELS = ['full', 'partial', 'none', 'unknown']
const KINDS = ['market', 'product', 'technical', 'trust', 'distribution']
const SIZES = ['large', 'medium', 'small']
const SURENESS = ['high', 'medium', 'low']
const CRITIC = ['upheld', 'narrowed', 'refuted']
const NARROWED = ['title', 'simple', 'whoFeelsIt', 'whoServesItToday', 'evidence', 'size', 'confidence', 'recommendation', 'alternatives', 'costOfIgnoring']

const isText = (v) => typeof v === 'string' && v.trim() !== ''
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const show = (v) => (v === undefined ? 'missing' : JSON.stringify(v).slice(0, 80))

/** True for a complete https link to a real host name. */
export function isHttps(value) {
  if (!isText(value) || /\s/.test(value.trim())) return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(url.hostname)
  } catch {
    return false
  }
}

/** Collects problems for one file, each with the place where it is. */
function reporter(file, errors) {
  const say = (where, message) => errors.push(`${file}: ${where ? `${where}: ` : ''}${message}`)
  const self = {
    say,
    text(where, object, ...keys) {
      for (const key of keys) {
        if (!isText(object[key])) say(where, `"${key}" must be a text that says something, it is ${show(object[key])}`)
      }
    },
    oneOf(where, object, key, allowed) {
      if (!allowed.includes(object[key]))
        say(where, `"${key}" must be one of ${allowed.join(', ')}, it is ${show(object[key])}`)
    },
    /** The list under a key, or an empty one with a problem reported. */
    list(where, object, key, { filled = false } = {}) {
      const value = object[key]
      if (!Array.isArray(value)) {
        say(where, `"${key}" must be a list, it is ${show(value)}`)
        return []
      }
      if (filled && value.length === 0) say(where, `"${key}" is empty`)
      return value
    },
    /** The texts of a list; anything else in it is reported, since readers print these lists as they are. */
    texts(where, object, key, options) {
      return self.list(where, object, key, options).filter((item, i) => {
        if (isText(item)) return true
        say(where, `"${key}" ${i + 1} must be a text, it is ${show(item)}`)
        return false
      })
    },
    /** The objects of a list with their names for messages; anything else in it is reported. */
    objects(where, object, key, options) {
      const label = (item, i) => [where, isText(item.id) ? item.id : `${key} ${i + 1}`].filter(Boolean).join(': ')
      return self.list(where, object, key, options).flatMap((item, i) => {
        if (isObject(item)) return [[item, label(item, i)]]
        say(where, `${key} ${i + 1} must be an object, it is ${show(item)}`)
        return []
      })
    },
    /** The ids of a list of [item, where] pairs, with missing and double ones reported. */
    ids(pairs) {
      const seen = new Set()
      for (const [item, where] of pairs) {
        if (!isText(item.id)) say(where, `"id" is ${show(item.id)}`)
        else if (seen.has(item.id)) say(where, `the id "${item.id}" is used twice`)
        else seen.add(item.id)
      }
      return seen
    },
  }
  return self
}

function checkSource(report, where, source, hasFile) {
  if (isHttps(source)) return
  if (!isText(source)) return report.say(where, `no "source": a claim without one is a guess`)
  if (/^[a-z][a-z0-9+.-]*:/i.test(source)) return report.say(where, `"source" is not an https link: ${show(source)}`)
  const path = source.split(/#| §/)[0].trim()
  if (!hasFile(path)) report.say(where, `"source" is neither an https link nor a file of this repository: ${show(source)}`)
}

function checkDigest(digest, errors, hasFile) {
  const report = reporter(FILES.digest, errors)
  const topics = report.objects('', digest, 'topics')
  report.ids(topics)
  for (const [topic, where] of topics) {
    report.text(where, topic, 'title', 'simple', 'summary', 'recommendation')
    report.oneOf(where, topic, 'verdict', VERDICTS)
    if (!isText(topic.notesFile) || !hasFile(topic.notesFile))
      report.say(where, `"notesFile" must name a note, from the repository's root; not found: ${show(topic.notesFile)}`)
    for (const [finding, at] of report.objects(where, topic, 'keyFindings', { filled: true })) {
      report.text(at, finding, 'finding')
      report.oneOf(at, finding, 'confidence', CONFIDENCE)
      checkSource(report, at, finding.source, hasFile)
    }
    report.texts(where, topic, 'risks')
    report.texts(where, topic, 'openQuestions')
  }

  const headline = isObject(digest.headline) ? digest.headline : {}
  if (!isObject(digest.headline)) report.say('', `"headline" must be an object, it is ${show(digest.headline)}`)
  if (topics.length > 0) report.text('headline', headline, 'whiteSpace', 'positioning', 'simple')
  for (const [change, where] of report.objects('headline', headline, 'topChanges'))
    report.text(where, change, 'area', 'ownerPlan', 'recommended', 'why')

  const competitors = report.objects('', digest, 'competitors')
  for (const [competitor, where] of competitors) {
    report.text(where, competitor, 'name', 'category', 'status', 'whatItDoes', 'pricing', 'lesson')
    report.texts(where, competitor, 'strengths')
    report.texts(where, competitor, 'weaknesses')
    if (!isHttps(competitor.url)) report.say(where, `"url" is not an https link: ${show(competitor.url)}`)
  }
  return { topics: topics.length, competitorIds: report.ids(competitors) }
}

function checkMatrix(matrix, errors, warnings, competitorIds, featureIds) {
  const report = reporter(FILES.matrix, errors)
  const levels = report.ids(report.objects('', matrix, 'levels'))
  for (const level of LEVELS) if (!levels.has(level)) report.say('levels', `the level "${level}" is missing`)
  for (const level of levels)
    if (!LEVELS.includes(level)) report.say('levels', `"${level}" is not a level; there are ${LEVELS.join(', ')}`)

  const groups = report.ids(report.objects('', matrix, 'groups'))
  const capabilities = report.objects('', matrix, 'capabilities')
  const capabilityIds = report.ids(capabilities)
  for (const [capability, where] of capabilities) {
    report.text(where, capability, 'name', 'definition')
    if (!groups.has(capability.group)) report.say(where, `there is no group ${show(capability.group)}`)
  }

  const competitors = report.objects('', matrix, 'competitors')
  report.ids(competitors)
  if (competitors.length > 0) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(matrix.asOf ?? '') || Number.isNaN(Date.parse(matrix.asOf)))
      report.say('', `"asOf" must be the date of the ratings as YYYY-MM-DD, it is ${show(matrix.asOf)}`)
    report.text('', matrix, 'method')
  }
  for (const [competitor, where] of competitors) {
    if (isText(competitor.id) && !competitorIds.has(competitor.id))
      report.say(where, `is not among the competitors of ${FILES.digest}`)
    const ratings = isObject(competitor.ratings) ? competitor.ratings : {}
    const missing = [...capabilityIds].filter((id) => !Object.hasOwn(ratings, id))
    if (missing.length > 0) report.say(where, `not rated on ${missing.join(', ')}; use "unknown" when nobody could tell`)
    for (const [id, rating] of Object.entries(ratings)) {
      const at = `${where}: ${id}`
      if (!capabilityIds.has(id)) report.say(at, 'there is no such capability')
      if (!isObject(rating)) {
        report.say(at, `the rating must be an object, it is ${show(rating)}`)
        continue
      }
      report.oneOf(at, rating, 'level', LEVELS)
      report.text(at, rating, 'note')
      if (rating.level === 'unknown' && !isText(rating.source)) continue
      if (!isHttps(rating.source))
        report.say(at, `a rating needs an https link as its "source", or the level "unknown"; it is ${show(rating.source)}`)
    }
  }

  if (!isObject(matrix.ours)) {
    report.say('', `"ours" must be an object, it is ${show(matrix.ours)}`)
    return { competitors: competitors.length, capabilities: capabilities.length }
  }
  for (const [id, own] of Object.entries(matrix.ours)) {
    const where = `ours: ${id}`
    if (!capabilityIds.has(id)) report.say(where, 'there is no such capability')
    if (!isObject(own)) {
      report.say(where, `must be an object, it is ${show(own)}`)
      continue
    }
    report.text(where, own, 'note')
    checkIds(report, where, own, 'featureIds', featureIds, 'feature')
  }
  const silent = [...capabilityIds].filter((id) => !Object.hasOwn(matrix.ours, id))
  if (silent.length > 0) warnings.push(`${FILES.matrix}: "ours" says nothing about ${silent.join(', ')}`)
  return { competitors: competitors.length, capabilities: capabilities.length }
}

/** Every id in the list exists. `known` is null while that part of the plan is not written yet. */
function checkIds(report, where, object, key, known, what) {
  const ids = report.texts(where, object, key)
  if (known === null) return ids
  for (const id of ids) if (!known.has(id)) report.say(where, `"${key}" names ${show(id)}, and there is no such ${what}`)
  return ids
}

/**
 * A narrowed gap keeps its old text in `critic.was` and no longer says it in its own fields. The plan is built on those
 * fields, so a verdict beside unchanged ones would let the old claim through.
 */
function checkNarrowed(report, where, gap, was) {
  const texts = (value) => [value].flat().map((item) => (isObject(item) ? item.claim : item)).filter(isText).map((text) => text.trim())
  if (!isObject(was) || Object.keys(was).length === 0)
    return report.say(where, 'is narrowed, but "was" in its critic field does not say what it said before: change the gap\'s own fields as well')
  for (const [key, old] of Object.entries(was)) {
    const now = texts(gap[key])
    const left = texts(old).find((text) => now.includes(text))
    if (!NARROWED.includes(key)) report.say(where, `"was" names ${show(key)}, and a gap has no such field`)
    else if (texts(old).length === 0) report.say(where, `"was" holds no old text for "${key}"`)
    else if (left) report.say(where, `was narrowed, but its "${key}" still says ${show(left)}`)
  }
}

function checkGaps(file, errors, warnings, { topics, featureIds, decisionIds, hasFile, beforeCritic }) {
  const report = reporter(FILES.gaps, errors)
  const gaps = report.objects('', file, 'gaps')
  report.ids(gaps)
  if (gaps.length > 0 && topics === 0)
    report.say('', `there are gaps, but ${FILES.digest} has no topics: no recommendation before its research`)
  const verdicts = { upheld: 0, narrowed: 0, refuted: 0, waiting: 0 }

  for (const [gap, where] of gaps) {
    if (isText(gap.id) && !/^G\d{2,}$/.test(gap.id)) report.say(where, 'an id looks like G01')
    report.text(where, gap, 'title', 'whoFeelsIt', 'whoServesItToday', 'recommendation', 'costOfIgnoring')
    report.oneOf(where, gap, 'kind', KINDS)
    report.oneOf(where, gap, 'size', SIZES)
    report.oneOf(where, gap, 'confidence', SURENESS)
    report.texts(where, gap, 'alternatives', { filled: true })

    const pairs = report.objects(where, gap, 'evidence', { filled: true })
    const evidence = pairs.map(([item]) => item)
    for (const [item, at] of pairs) {
      report.text(at, item, 'claim')
      report.oneOf(at, item, 'confidence', CONFIDENCE)
      checkSource(report, at, item.source, hasFile)
    }
    const sources = new Set(evidence.map((item) => item.source))
    const verified = evidence.some((item) => item.confidence === 'verified')
    if (gap.confidence === 'high' && (sources.size < 2 || !verified))
      report.say(where, 'high confidence needs two different sources, at least one of them verified')
    if (gap.confidence !== 'low' && evidence.length > 0 && evidence.every((item) => item.confidence === 'inferred'))
      report.say(where, 'all of its evidence is inferred, so its confidence is "low"')

    const becomes = isObject(gap.becomes) ? gap.becomes : {}
    if (!isObject(gap.becomes)) report.say(where, `"becomes" must be an object, it is ${show(gap.becomes)}`)
    const taken = [
      ...checkIds(report, where, becomes, 'featureIds', featureIds, 'feature'),
      ...checkIds(report, where, becomes, 'decisionIds', decisionIds, 'decision'),
    ]

    if (gap.critic === null || gap.critic === undefined) {
      verdicts.waiting += 1
      if (!beforeCritic) report.say(where, 'has no verdict of the critic yet')
      continue
    }
    const critic = isObject(gap.critic) ? gap.critic : {}
    report.oneOf(`${where}: critic`, critic, 'verdict', CRITIC)
    report.text(`${where}: critic`, critic, 'note')
    if (CRITIC.includes(critic.verdict)) verdicts[critic.verdict] += 1
    if (critic.verdict === 'narrowed') checkNarrowed(report, where, gap, critic.was)
    if (critic.verdict === 'refuted' && taken.length > 0)
      report.say(where, `was refuted, so it may not become ${taken.join(', ')}`)
    if (critic.verdict !== 'refuted' && taken.length === 0 && featureIds?.size > 0)
      warnings.push(`${FILES.gaps}: ${where}: not taken into any feature or decision; was it forgotten?`)
  }
  return { gaps: gaps.length, verdicts }
}

/**
 * Checks parsed files. `featureIds` and `decisionIds` are sets, or null while that part of the plan does not exist;
 * `hasFile` tells whether a path from the repository's root is a file.
 */
export function checkResearch({ digest, matrix, gaps, featureIds = null, decisionIds = null, hasFile, beforeCritic = false }) {
  const errors = []
  const warnings = []
  for (const [key, value] of Object.entries({ digest, matrix, gaps }))
    if (!isObject(value)) errors.push(`${FILES[key]}: must hold one object, it is ${show(value)}`)
  if (errors.length > 0) return { errors, warnings, counts: null }
  const { topics, competitorIds } = checkDigest(digest, errors, hasFile)
  const rated = checkMatrix(matrix, errors, warnings, competitorIds, featureIds)
  const found = checkGaps(gaps, errors, warnings, { topics, featureIds, decisionIds, hasFile, beforeCritic })
  return { errors, warnings, counts: { topics, known: competitorIds.size, ...rated, ...found } }
}

/** Reads the files below a repository root and checks them. */
export function checkRepository(root, { beforeCritic = false } = {}) {
  const errors = []
  const read = (path) => {
    const file = join(root, path)
    if (!existsSync(file)) {
      errors.push(`${path}: the file is missing`)
      return undefined
    }
    try {
      return JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
    } catch (error) {
      errors.push(`${path}: not valid JSON: ${error.message}`)
      return undefined
    }
  }
  const idsOf = (list) => (Array.isArray(list) ? list : []).map((item) => item?.id).filter(isText)

  const [digest, matrix, gaps] = Object.values(FILES).map(read)
  const folder = join(root, PLAN, 'features')
  const names = existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith('.json')) : []
  const features = names.map((name) => read(`${PLAN}/features/${name}`))
  const decisions = existsSync(join(root, PLAN, 'decisions.json')) ? read(`${PLAN}/decisions.json`) : null
  if (errors.length > 0) return { errors, warnings: [], counts: null }

  const hasFile = (path) => {
    const inside = relative(root, resolve(root, path))
    return inside !== '' && !inside.startsWith('..') && !isAbsolute(inside) && existsSync(join(root, inside))
  }
  return checkResearch({
    digest,
    matrix,
    gaps,
    featureIds: names.length > 0 ? new Set(features.flatMap((file) => idsOf(file?.features))) : null,
    decisionIds: decisions === null ? null : new Set(idsOf(decisions?.decisions)),
    hasFile,
    beforeCritic,
  })
}

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

function summary({ topics, known, competitors, capabilities, gaps, verdicts }) {
  if (topics + known + capabilities + gaps === 0) return 'nothing recorded yet'
  const critic = Object.entries(verdicts)
    .filter(([, n]) => n > 0)
    .map(([name, n]) => `${n} ${name}`)
  return [
    count(topics, 'topic'),
    `${count(known, 'competitor')}, ${competitors} rated on ${count(capabilities, 'capability', 'capabilities')}`,
    `${count(gaps, 'gap')}${critic.length > 0 ? ` (${critic.join(', ')})` : ''}`,
  ].join('; ')
}

const HELP = `Checks research-digest.json, competitor-matrix.json and gaps.json in ${PLAN}.

  node research/plan/check-research.mjs [--before-critic] [--root <folder>]

  --before-critic   gaps may still wait for the critic's verdict
  --root <folder>   the repository to check; the default is the one this script is in
  --help            this text

Exit code: 0 fine, 1 problems found, 2 wrong use.`

export function main(argv, { out = console.log, err = console.error } = {}) {
  let root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
  let beforeCritic = false
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--help' || argv[i] === '-h') {
      out(HELP)
      return 0
    }
    if (argv[i] === '--before-critic') beforeCritic = true
    else if (argv[i] === '--root' && argv[i + 1]) root = resolve(argv[++i])
    else {
      err(`check-research: do not know "${argv[i]}"${argv[i] === '--root' ? ' without a folder' : ''}; see --help`)
      return 2
    }
  }
  if (!existsSync(join(root, PLAN))) {
    err(`check-research: there is no ${PLAN} in ${root}`)
    return 2
  }
  const { errors, warnings, counts } = checkRepository(root, { beforeCritic })
  for (const line of errors) err(line)
  for (const line of warnings) out(`note: ${line}`)
  if (errors.length > 0) {
    err(`check-research: ${count(errors.length, 'problem')}`)
    return 1
  }
  out(`check-research: ok, ${summary(counts)}`)
  return 0
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)))
  process.exitCode = main(process.argv.slice(2))
