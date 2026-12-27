// Loads the plan: every JSON file of research/plan, the vision brief's numbered bullets, the
// follow-ups and the delivery settings. The shapes are described in research/plan/README.md.
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { UsageError, readText } from './cli.mjs'
import { withDefaults } from '../../delivery/tools/lib/config.mjs'
import { allBullets, isWritten, visionBullets } from './vision.mjs'

export { visionBullets }

export const ENUMS = {
  origin: ['owner', 'research', 'gap'],
  priority: ['must', 'should', 'could'],
  decisionStatus: ['open', 'default', 'approved', 'overridden'],
  tier: ['full', 'light'],
  sliceStatus: ['planned', 'in_progress', 'implemented', 'validated', 'blocked', 'rejected', 'dropped'],
  milestoneStatus: ['planned', 'in_progress', 'testing', 'done'],
  testTiers: ['unit', 'component', 'integration', 'contract', 'e2e', 'a11y', 'visual', 'other'],
}

/** A slice in one of these states holds nothing up. What a rejected one leaves unproven, check.mjs names. */
export const CLOSED_SLICE = ['validated', 'dropped', 'rejected']

/** False for a slice that builds nothing any more; another one may do its work. */
export const isLive = (slice) => slice.status !== 'dropped' && slice.status !== 'rejected'

/** A criterion that names one of a feature's: "AAA-01 #2", with or without words after it. */
const CRITERION_REF = /^([A-Z]{3}-\d{2,}) #(\d+)\b/

/** What to build of a decision: the owner's answer where it overrides, else what was recommended. */
export const appliedOf = (decision) =>
  decision.status === 'overridden' ? (decision.ownerAnswer ?? decision.recommendation) : decision.recommendation

/** Follow-ups by where they land: the slice or milestone in "Lands in" of followups.md. Id -> items. */
export function followUps(markdown) {
  const byTarget = new Map()
  for (const line of (markdown ?? '').split('\n')) {
    if (!line.startsWith('|')) continue
    const cells = line
      .split(/(?<!\\)\|/)
      .slice(1, -1)
      .map((cell) => cell.trim())
    const target = /\b(S-\d{3,}|M\d+)\b/.exec(cells[2] ?? '')?.[0]
    if (!target) continue
    if (!byTarget.has(target)) byTarget.set(target, [])
    byTarget.get(target).push(cells[0])
  }
  return byTarget
}

/**
 * Reads everything. Problems with a file itself (missing, not JSON) are collected in `problems`,
 * so that one run names them all.
 */
export function loadPlan(root) {
  const dir = join(root, 'research', 'plan')
  const problems = []
  const read = (name, { optional = false } = {}) => {
    const text = readText(join(dir, name))
    if (text === null) {
      if (!optional) problems.push({ where: name, message: 'the file is missing' })
      return {}
    }
    try {
      return JSON.parse(text)
    } catch (error) {
      problems.push({ where: name, message: `is not valid JSON (${error.message})` })
      return {}
    }
  }
  const list = (doc, key, name) => {
    if (Array.isArray(doc[key])) return doc[key]
    if (key in doc || !problems.some((p) => p.where === name))
      problems.push({ where: name, message: `"${key}" must be a list` })
    return []
  }

  const brief = readText(join(root, 'research', '00-vision-brief.md'))
  const areasDoc = read('areas.json')
  const areas = list(areasDoc, 'areas', 'areas.json')
  const featureDocs = featureFiles(dir).map((file) => {
    const name = `features/${file}`
    const doc = read(name)
    return { name, code: file.slice(0, -5), doc, features: list(doc, 'features', name) }
  })
  const slicesDoc = read('slices.json')
  const milestonesDoc = read('milestones.json')
  const flowDoc = read('recommended-flow.json')
  const gapsDoc = read('gaps.json', { optional: true })
  const digest = read('research-digest.json', { optional: true })
  const matrix = read('competitor-matrix.json', { optional: true })

  return {
    root,
    dir,
    problems,
    config: loadConfig(root),
    parts: partsOf(root),
    areas,
    visionDeferred: areasDoc.visionDeferred ?? [],
    featureDocs,
    features: featureDocs.flatMap(({ code, features }) =>
      features.map((feature) => ({ ...feature, area: code })),
    ),
    decisions: list(read('decisions.json'), 'decisions', 'decisions.json'),
    slices: list(slicesDoc, 'slices', 'slices.json'),
    featureSplits: slicesDoc.featureSplits ?? [],
    releases: list(milestonesDoc, 'releases', 'milestones.json'),
    milestones: list(milestonesDoc, 'milestones', 'milestones.json'),
    examples: list(read('examples.json'), 'examples', 'examples.json'),
    flow: list(flowDoc, 'flow', 'recommended-flow.json'),
    first5Minutes: flowDoc.first5Minutes ?? [],
    gaps: Array.isArray(gapsDoc.gaps) ? gapsDoc.gaps : [],
    digest: Object.keys(digest).length ? digest : null,
    matrix: Object.keys(matrix).length ? matrix : null,
    vision: visionBullets(brief),
    unwritten: allBullets(brief).filter((bullet) => !isWritten(bullet)).map((bullet) => bullet.ref),
    followUps: followUps(readText(join(root, 'research', 'delivery', 'followups.md'))),
  }
}

function featureFiles(dir) {
  try {
    return readdirSync(join(dir, 'features'))
      .filter((file) => file.endsWith('.json'))
      .sort()
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
}

/**
 * What the plan's scripts take when `plan` in delivery.config.json does not say otherwise. README.md
 * explains each one. The sizes under `sizing` stand in context-budget.mjs, beside their reasons.
 */
const PLAN_DEFAULTS = {
  folders: { app: 'frontend', site: 'site' }, // the parts with a user interface, each with its own rules; '.' is the root
  appendOnly: ['CHANGELOG.md', 'docs/whats-new.md', 'docs/data-map.md'], // every slice adds a line; a merge keeps both sides
  migrationFolders: ['migrations', 'migration', 'migrate', 'alembic'], // two new migrations at once would follow the same last one
  testMatrix: { systems: [], browsers: [], viewports: [] }, // where every milestone is tested; empty lists ask for nothing
  kinds: ['infra', 'frontend', 'backend', 'fullstack', 'product', 'docs', 'tooling'], // what a slice mostly is; "fix" is always one
  language: 'en', // of the plan's texts; the checks of their wording know English only
}

/** research/delivery/delivery.config.json, with defaults for what the plan's scripts read. */
export function loadConfig(root) {
  const text = readText(join(root, 'research', 'delivery', 'delivery.config.json'))
  let given = {}
  try {
    given = text ? JSON.parse(text) : {}
  } catch (error) {
    throw new UsageError(`research/delivery/delivery.config.json is not valid JSON (${error.message})`)
  }
  // A project may do without one of the usual records, and a brief that names it would send its agent to write it.
  const appendOnly = PLAN_DEFAULTS.appendOnly.filter((file) => existsSync(join(root, file)))
  const plan = { ...PLAN_DEFAULTS, appendOnly, ...given.plan }
  const folders = Object.entries(plan.folders).filter(([, folder]) => folder)
  // How much a slice tests is a setting of verify.mjs, and its default stands there.
  const { sliceTests, checkpointEvery, proofRuns } = given.verify ?? {}
  const asked = Object.fromEntries(Object.entries({ sliceTests, checkpointEvery, proofRuns }).filter(([, value]) => value !== undefined))
  const verify = withDefaults({ verify: asked }).verify
  return {
    ...given,
    verify: { ...given.verify, sliceTests: verify.sliceTests, checkpointEvery: verify.checkpointEvery, proofRuns: verify.proofRuns },
    project: { name: 'Project', slug: 'project', tagline: '', ...given.project },
    maxAgents: given.maxAgents ?? 3,
    lanes: given.lanes ?? 'single',
    defaultBranch: given.defaultBranch ?? 'main',
    plan: {
      ...plan,
      testMatrix: { ...PLAN_DEFAULTS.testMatrix, ...plan.testMatrix },
      kinds: [...new Set([...plan.kinds, 'fix'])],
      folders: Object.fromEntries(folders.map(([key, folder]) => [key, folder.replace(/\/+$/, '')])),
    },
  }
}

/** What the product consists of, "screens" and "server", from research/kickoff.json; without an answer it may be both. */
function partsOf(root) {
  try {
    return JSON.parse(readText(join(root, 'research', 'kickoff.json'))).parts ?? ['screens', 'server']
  } catch {
    return ['screens', 'server']
  }
}

/** The rows of research/delivery/actuals.csv, one for each run of an agent, as `{ slice, role, finishedAt, … }`. */
export function actualRuns(root) {
  const [head, ...lines] = (readText(join(root, 'research', 'delivery', 'actuals.csv')) ?? '').trim().split(/\r?\n/)
  const names = head.split(',')
  return lines.map((line) => Object.fromEntries(line.split(',').map((value, i) => [names[i], value.trim()])))
}

/** Loads the plan for a script that cannot work with broken files. */
export function loadSoundPlan(root) {
  const plan = loadPlan(root)
  if (plan.problems.length)
    throw new UsageError(
      `the plan cannot be read:\n${plan.problems.map((p) => `  ${p.where}: ${p.message}`).join('\n')}`,
    )
  return plan
}

export const byId = (items) => new Map(items.map((item) => [item.id, item]))

/** Looks an id up, or stops with a message that lists what exists. */
export function pick(items, id, what) {
  const found = items.find((item) => item.id === id)
  if (!found)
    throw new UsageError(
      `there is no ${what} ${id}${items.length ? ` (the plan has ${items[0].id} to ${items.at(-1).id})` : ''}`,
    )
  return found
}

/** The slices that build a feature. A fix slice repairs a feature that others built. */
export const buildersOf = (slices, featureId) =>
  slices.filter(
    (slice) => slice.kind !== 'fix' && isLive(slice) && slice.featureIds?.includes(featureId),
  )

/**
 * What a slice has to prove. It owns every criterion of its features, except where its own `acceptance`
 * names a share of one, as "AAA-01 #2". A slice that builds a feature with others, or repairs it, has to
 * name its share. Everything else in `acceptance` is a slice-wide criterion.
 */
export function criteriaOf(slice, plan) {
  const features = byId(plan.features)
  const named = []
  const sliceWide = []
  for (const text of slice.acceptance ?? []) {
    const ref = CRITERION_REF.exec(text)
    if (ref) named.push({ feature: ref[1], n: Number(ref[2]) })
    else sliceWide.push({ id: `${slice.id} #${sliceWide.length + 1}`, text })
  }
  const owned = []
  const elsewhere = []
  for (const featureId of slice.featureIds ?? []) {
    const shared =
      slice.kind === 'fix' ||
      named.some((c) => c.feature === featureId) ||
      (isLive(slice) && buildersOf(plan.slices, featureId).length > 1)
    const criteria = features.get(featureId)?.acceptance ?? []
    criteria.forEach((text, i) => {
      const n = i + 1
      const mine = !shared || named.some((c) => c.feature === featureId && c.n === n)
      const target = mine ? owned : elsewhere
      target.push({ id: `${featureId} #${n}`, feature: featureId, n, text })
    })
  }
  return { owned, elsewhere, named, sliceWide }
}

/** The slices in plan order: milestone by milestone, in the order of each milestone's list. */
export function inPlanOrder(plan) {
  const slices = byId(plan.slices)
  const listed = plan.milestones.flatMap((m) => m.sliceIds ?? []).filter((id) => slices.has(id))
  const rest = plan.slices.map((s) => s.id).filter((id) => !listed.includes(id))
  return [...new Set([...listed, ...rest])].map((id) => slices.get(id))
}
