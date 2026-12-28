// The plan's checks. Three kinds of finding:
//   errors  the plan contradicts itself: a wrong id, a missing reference, a cycle. Always fail.
//   gaps    something is not finished yet: an empty text, a must feature in no slice. Fail with --strict.
//   notes   worth a look; never fail.
import { contextTokens, isFrozen, sizeProblems } from '../context-budget.mjs'
import { checkScreens } from './check-screens.mjs'
import { count } from './cli.mjs'
import { resultOf } from './markdown.mjs'
import { checkMatrix } from './matrix.mjs'
import { CLOSED_SLICE, ENUMS, buildersOf, byId, criteriaOf, isLive } from './plan.mjs'
import { checkSplitRules } from './split-rules.mjs'
import { checkVision } from './vision.mjs'
import { pathProblem } from './write-sets.mjs'

const filled = (value) => typeof value === 'string' && value.trim() !== '' && !value.includes('[[FILL:')
const list = (value) => (Array.isArray(value) ? value : [])
const TIME_FIELD = /hour|minute|duration|deadline|\bdays?\b|\bweeks?\b|eta$/i
const VAGUE = /\b(correctly|properly|as expected|user.friendly|intuitive|seamless(ly)?|and so on|etc)\b/i

export function checkPlan(plan) {
  const found = { errors: [], gaps: [], notes: [] }
  const report = {
    error: (where, message) => found.errors.push(`${where}: ${message}`),
    gap: (where, message) => found.gaps.push(`${where}: ${message}`),
    note: (where, message) => found.notes.push(`${where}: ${message}`),
  }
  for (const { where, message } of plan.problems) report.error(where, message)
  const ctx = {
    plan,
    ...report,
    areas: byId(plan.areas),
    features: byId(plan.features),
    decisions: byId(plan.decisions),
    gapIds: byId(plan.gaps),
    slices: byId(plan.slices),
    releases: plan.releases.map((r) => r.id),
    milestones: byId(plan.milestones),
  }
  checkAreas(ctx)
  checkScreens(ctx)
  checkFeatures(ctx)
  checkVision(ctx)
  checkDecisions(ctx)
  checkGapLinks(ctx)
  checkMilestones(ctx)
  checkSlices(ctx)
  checkCoverage(ctx)
  checkSplitRules(ctx)
  checkStories(ctx)
  return found
}

// --- helpers ---------------------------------------------------------------------------------------

function checkIds(ctx, items, pattern, example, where) {
  const seen = new Set()
  for (const item of items) {
    if (!pattern.test(item.id ?? '')) ctx.error(where, `the id "${item.id}" must look like ${example}`)
    if (seen.has(item.id)) ctx.error(where, `the id ${item.id} is used twice`)
    seen.add(item.id)
  }
}

function needText(ctx, where, item, keys) {
  for (const key of keys) if (!filled(item[key])) ctx.gap(where, `"${key}" is empty`)
}

function needList(ctx, where, item, keys) {
  for (const key of keys) {
    if (!Array.isArray(item[key])) ctx.error(where, `"${key}" must be a list`)
    else if (!item[key].every((entry) => typeof entry === 'string')) ctx.error(where, `"${key}" has an entry that is not a text`)
    else if (!item[key].length) ctx.gap(where, `"${key}" is empty`)
    else if (!item[key].every(filled)) ctx.gap(where, `"${key}" has an empty entry`)
  }
}

function oneOf(ctx, where, item, key, allowed) {
  if (!allowed.includes(item[key]))
    ctx.error(where, `${key} is ${JSON.stringify(item[key])}; it must be one of ${allowed.join(', ')}`)
}

function known(ctx, where, ids, index, what) {
  for (const id of list(ids)) if (!index.has(id)) ctx.error(where, `names ${what} ${id}, which does not exist`)
}

/** Every cycle in a dependency graph, once. */
function checkCycles(ctx, items, where) {
  const index = byId(items)
  const state = new Map()
  const visit = (id, path) => {
    if (state.get(id) === 'done') return
    if (state.get(id) === 'open') {
      ctx.error(where, `the dependencies form a circle: ${[...path.slice(path.indexOf(id)), id].join(' → ')}`)
      return
    }
    state.set(id, 'open')
    for (const next of list(index.get(id)?.dependsOn)) if (index.has(next)) visit(next, [...path, id])
    state.set(id, 'done')
  }
  for (const item of items) visit(item.id, [])
}

// --- areas and features ----------------------------------------------------------------------------

function checkAreas(ctx) {
  const { plan, areas } = ctx
  if (!plan.areas.length) ctx.gap('areas.json', 'the plan has no areas yet')
  checkIds(ctx, plan.areas, /^[A-Z]{3}$/, 'AAA', 'areas.json')
  const orders = new Set()
  for (const area of plan.areas) {
    const where = `areas.json ${area.id}`
    needText(ctx, where, area, ['name', 'purpose', 'whoUsesIt'])
    if (!Number.isInteger(area.order)) ctx.error(where, '"order" must be a whole number')
    else if (orders.has(area.order)) ctx.error(where, `order ${area.order} is used twice`)
    orders.add(area.order)
    const parked = plan.featureDocs.find((file) => file.code === area.id)?.doc.parked
    if (!list(parked).length && !plan.features.some((f) => f.area === area.id)) ctx.gap(where, 'has no features')
  }
  for (const { name, code, doc } of plan.featureDocs) {
    if (!areas.has(code)) ctx.error(name, `there is no area ${code} in areas.json`)
    if (doc.area !== code) ctx.error(name, `"area" is ${JSON.stringify(doc.area)}, but the file is ${code}.json`)
    checkParked(ctx, name, doc.parked ?? [])
  }
}

/** What an area does not build now. It is in no count and no slice; its id stays its own when it comes back. */
function checkParked(ctx, name, parked) {
  if (!Array.isArray(parked)) return ctx.error(name, '"parked" must be a list')
  checkIds(ctx, parked, /^[A-Z]{3}-\d{2,}$/, 'AAA-01', `${name} "parked"`)
  for (const item of parked) {
    if (ctx.features.has(item.id)) ctx.error(`${name} ${item.id}`, 'stands under "features" and under "parked"')
    needText(ctx, `${name} ${item.id}`, item, ['title', 'why'])
    if (item.asPlanned !== undefined && (typeof item.asPlanned !== 'object' || !item.asPlanned || Array.isArray(item.asPlanned)))
      ctx.error(`${name} ${item.id}`, '"asPlanned" must be the feature as it stood under "features"')
  }
}

function checkFeatures(ctx) {
  const { plan, features, releases } = ctx
  checkIds(ctx, plan.features, /^[A-Z]{3}-\d{2,}$/, 'AAA-01', 'features')
  const english = /^en\b/i.test(plan.config.plan.language)
  for (const f of plan.features) {
    const where = `features/${f.area}.json ${f.id}`
    if (!f.id?.startsWith(`${f.area}-`)) ctx.error(where, `belongs in features/${f.id?.slice(0, 3)}.json`)
    needText(ctx, where, f, ['title', 'oneLiner', 'what', 'why', 'simple', 'example', 'observability', 'security'])
    needList(ctx, where, f, ['behaviour', 'states', 'acceptance'])
    for (const key of ['risks', 'openQuestions', 'dependsOn', 'visionRefs', 'researchRefs', 'gapRefs'])
      if (!Array.isArray(f[key])) ctx.error(where, `"${key}" must be a list`)
    oneOf(ctx, where, f, 'origin', ENUMS.origin)
    oneOf(ctx, where, f, 'priority', ENUMS.priority)
    if (!releases.includes(f.release)) ctx.error(where, `release ${f.release} is not in milestones.json`)
    known(ctx, where, f.dependsOn, features, 'feature')
    for (const id of list(f.dependsOn)) {
      if (id === f.id) ctx.error(where, 'depends on itself')
      if (releases.indexOf(features.get(id)?.release) > releases.indexOf(f.release))
        ctx.gap(where, `(${f.release}) depends on ${id}, which comes in a later release`)
    }
    known(ctx, where, f.gapRefs, ctx.gapIds, 'gap')
    const source = { owner: 'visionRefs', research: 'researchRefs', gap: 'gapRefs' }[f.origin]
    if (source && !list(f[source]).length) ctx.gap(where, `comes from "${f.origin}" but "${source}" is empty`)
    list(english && f.acceptance).forEach((text, i) => {
      if (!/\bgiven\b[^]*\bwhen\b[^]*\bthen\b/i.test(text))
        ctx.note(where, `criterion ${i + 1} is not in the form "Given … when … then …"`)
      if (VAGUE.test(text)) ctx.note(where, `criterion ${i + 1} says "${VAGUE.exec(text)[0]}", which no test can prove`)
    })
  }
  checkCycles(ctx, plan.features, 'features')
}

function checkDecisions(ctx) {
  const { plan, features, slices, areas } = ctx
  checkIds(ctx, plan.decisions, /^D\d{2,}$/, 'D01', 'decisions.json')
  for (const d of plan.decisions) {
    const where = `decisions.json ${d.id}`
    needText(ctx, where, d, ['title', 'question', 'context', 'recommendation', 'why'])
    if (list(d.options).length < 2) ctx.gap(where, 'needs at least two options')
    if (!list(d.options).every((o) => filled(o.name) && filled(o.pros) && filled(o.cons)))
      ctx.gap(where, 'every option needs a name, pros and cons')
    oneOf(ctx, where, d, 'status', ENUMS.decisionStatus)
    oneOf(ctx, where, d, 'needsOwner', [true, false])
    for (const id of list(d.impact).map(String)) {
      if (features.has(id) || slices.has(id) || areas.has(id)) continue
      // Decisions come first: until there are slices, or features in that area, a name is only early.
      const area = id.slice(0, 3)
      const early = /^S-/.test(id) ? !slices.size : !areas.size || (areas.has(area) && !plan.features.some((f) => f.area === area))
      if (early) ctx.note(where, `names ${id} in "impact", which is not planned yet`)
      else ctx.error(where, `names ${id} in "impact", which does not exist`)
    }
    if (['approved', 'overridden'].includes(d.status) && !(filled(d.ownerAnswer) && filled(d.date)))
      ctx.gap(where, `is ${d.status}, so it needs the owner's answer and its date`)
    if (d.status === 'open' && d.needsOwner === false)
      ctx.gap(where, 'does not need the owner: take the recommendation and set the status to "default"')
    if (d.status === 'open' && d.needsOwner) {
      ctx.note(where, `waits for the owner: ${d.question}`)
      if (!filled(d.simple)) ctx.note(where, 'the owner has to answer it, and "simple" does not say it in plain words')
    }
  }
}

/** What the research found has to end up somewhere: in a feature, or in a decision that says no. */
function checkGapLinks(ctx) {
  const { plan, features, decisions } = ctx
  for (const gap of plan.gaps) {
    const where = `gaps.json ${gap.id}`
    const featureIds = list(gap.becomes?.featureIds)
    known(ctx, where, featureIds, features, 'feature')
    known(ctx, where, gap.becomes?.decisionIds, decisions, 'decision')
    for (const id of featureIds)
      if (features.has(id) && !list(features.get(id).gapRefs).includes(gap.id))
        ctx.gap(where, `becomes ${id}, but ${id} does not name ${gap.id} in "gapRefs"`)
    if (plan.features.length && gap.critic?.verdict !== 'refuted' && !featureIds.length && !list(gap.becomes?.decisionIds).length)
      ctx.gap(where, 'becomes nothing: name the feature, or the decision that says why not')
  }
  for (const [capability, ours] of Object.entries(plan.matrix?.ours ?? {})) {
    const where = `competitor-matrix.json ours.${capability}`
    known(ctx, where, ours?.featureIds, features, 'feature')
    if (plan.features.length && !list(ours?.featureIds).length && !filled(ours?.note))
      ctx.gap(where, 'names no feature, and no note says why we leave it out')
  }
}

// --- milestones and slices ---------------------------------------------------------------------------

function checkMilestones(ctx) {
  const { plan, slices, releases } = ctx
  if (plan.features.length && !plan.milestones.length) ctx.gap('milestones.json', 'the plan has no milestones yet')
  checkIds(ctx, plan.milestones, /^M\d+$/, 'M0', 'milestones.json')
  const home = new Map()
  const scenarioIds = new Set()
  plan.milestones.forEach((m, position) => {
    const where = `milestones.json ${m.id}`
    needText(ctx, where, m, ['title', 'goal'])
    oneOf(ctx, where, m, 'status', ENUMS.milestoneStatus)
    if (!releases.includes(m.release)) ctx.error(where, `release ${m.release} does not exist`)
    const next = plan.milestones[position + 1]
    if (next && releases.indexOf(next.release) < releases.indexOf(m.release))
      ctx.error(where, `belongs to ${m.release}, but ${next.id} after it belongs to an earlier release`)
    needList(ctx, where, m, ['sliceIds'])
    known(ctx, where, m.sliceIds, slices, 'slice')
    list(m.sliceIds).forEach((id, i) => {
      if (home.has(id)) ctx.error(where, `${id} is already in ${home.get(id)}`)
      home.set(id, m.id)
      const slice = slices.get(id)
      if (slice && slice.milestone !== m.id) ctx.error(where, `lists ${id}, which says milestone ${slice.milestone}`)
      for (const dep of list(slice?.dependsOn))
        if (m.sliceIds.indexOf(dep) > i) ctx.error(where, `lists ${id} before ${dep}, which it depends on`)
    })
    if (!list(m.e2eScenarios).length) ctx.gap(where, 'needs at least one end-to-end scenario')
    for (const s of list(m.e2eScenarios)) {
      if (!s.id?.startsWith(`${m.id}-`)) ctx.error(where, `the scenario id "${s.id}" must look like ${m.id}-1`)
      if (scenarioIds.has(s.id)) ctx.error(where, `the scenario id ${s.id} is used twice`)
      scenarioIds.add(s.id)
      needText(ctx, `${where} ${s.id}`, s, ['title'])
      needList(ctx, `${where} ${s.id}`, s, ['steps', 'expected'])
      const steps = list(s.steps).length
      for (const { step } of list(s.expected).map((x) => resultOf(String(x))))
        if (step > steps || step === 0) ctx.error(`${where} ${s.id}`, `a result names step ${step}, and there is only ${count(steps, 'step')}`)
    }
    checkMatrix(ctx, where, m)
    if (!next || next.release !== m.release) {
      if (!list(m.releaseGate).length) ctx.gap(where, `is the last milestone of ${m.release}, so it needs a releaseGate`)
    }
    if (m.status === 'done') {
      if (!m.goNoGo) ctx.error(where, 'is done without a goNoGo record')
      for (const id of list(m.sliceIds))
        if (!CLOSED_SLICE.includes(slices.get(id)?.status))
          ctx.error(where, `is done, but ${id} is ${slices.get(id)?.status}`)
    }
  })
  for (const s of plan.slices) if (!home.has(s.id)) ctx.error(`slices.json ${s.id}`, 'is in no milestone')
}

function checkSlices(ctx) {
  const { plan, features, slices, decisions, milestones } = ctx
  checkIds(ctx, plan.slices, /^S-\d{3,}$/, 'S-001', 'slices.json')
  const order = plan.milestones.map((m) => m.id)
  const { kinds, folders } = plan.config.plan
  for (const s of plan.slices) {
    const where = `slices.json ${s.id}`
    needText(ctx, where, s, ['title', 'summary'])
    oneOf(ctx, where, s, 'kind', kinds)
    oneOf(ctx, where, s, 'validationTier', ENUMS.tier)
    oneOf(ctx, where, s, 'uiTooling', [false, ...Object.keys(folders)])
    oneOf(ctx, where, s, 'sharedCode', [true, false])
    oneOf(ctx, where, s, 'status', ENUMS.sliceStatus)
    if (!milestones.has(s.milestone)) ctx.error(where, `milestone ${s.milestone} does not exist`)
    known(ctx, where, s.featureIds, features, 'feature')
    known(ctx, where, s.decisionRefs, decisions, 'decision')
    known(ctx, where, s.dependsOn, slices, 'slice')
    for (const id of list(s.dependsOn)) {
      if (id === s.id) ctx.error(where, 'depends on itself')
      if (slices.get(id)?.status === 'dropped') ctx.error(where, `depends on ${id}, which was dropped`)
      if (slices.get(id)?.status === 'rejected' && isLive(s))
        ctx.gap(where, `depends on ${id}, which was rejected: name the slice that replaced it`)
      if (order.indexOf(slices.get(id)?.milestone) > order.indexOf(s.milestone))
        ctx.error(where, `depends on ${id}, which is in a later milestone`)
    }
    if (s.status === 'rejected') checkHeirs(ctx, where, s)
    if (!isLive(s)) continue
    needList(ctx, `${where} scope`, s.scope ?? {}, ['in'])
    checkWriteSet(ctx, where, s)
    checkSliceTests(ctx, where, s)
    checkEstimate(ctx, where, s)
    if (!CLOSED_SLICE.includes(s.status))
      for (const d of plan.decisions)
        if (!list(s.decisionRefs).includes(d.id) && list(d.impact).some((id) => id === s.id || list(s.featureIds).includes(id)))
          ctx.note(where, `${d.id} concerns it ("impact") and is not in its "decisionRefs", so its brief will not hold it`)
    const { owned, named, sliceWide } = criteriaOf(s, plan)
    if (!owned.length && !sliceWide.length) ctx.gap(where, 'has nothing to prove: "acceptance" is empty')
    for (const c of named) {
      if (!list(s.featureIds).includes(c.feature)) ctx.error(where, `owns ${c.feature} #${c.n} without the feature`)
      else if (!features.get(c.feature)?.acceptance?.[c.n - 1])
        ctx.error(where, `owns ${c.feature} #${c.n}, which does not exist`)
    }
  }
  checkCycles(ctx, plan.slices, 'slices.json')
}

/** What a rejected slice had to prove falls to other slices, or the owner has let it go in a decision. */
function checkHeirs(ctx, where, rejected) {
  const { plan } = ctx
  const { owned, sliceWide } = criteriaOf(rejected, plan)
  const heirs = plan.slices.filter((s) => isLive(s) && (rejected.kind !== 'fix' || s.kind === 'fix'))
  const proven = new Set(heirs.flatMap((s) => criteriaOf(s, plan).owned.map((c) => c.id)))
  const texts = heirs.flatMap((s) => list(s.acceptance))
  const decisions = JSON.stringify(plan.decisions)
  const names = (text, id) => new RegExp(`${id}\\b`).test(text)
  const left = [
    ...owned.filter((c) => !proven.has(c.id)),
    ...sliceWide.filter((c) => !texts.some((text) => text === c.text || names(text, c.id))),
  ].filter((c) => !names(decisions, c.id))
  if (left.length)
    ctx.gap(
      where,
      `was rejected, and no slice takes over ${left.map((c) => c.id).join(', ')}: put each in the "acceptance" of another slice, or name it in the decision that lets it go`,
    )
}

function checkWriteSet(ctx, where, slice) {
  if (!list(slice.writeSet).length) ctx.gap(where, '"writeSet" is empty')
  for (const path of list(slice.writeSet)) {
    const problem = pathProblem(path)
    if (problem) ctx.error(where, `write set, ${problem}`)
  }
  // Each part with a user interface has its own design skill and rules, which one agent must not mix.
  const { folders } = ctx.plan.config.plan
  const mine = folders[slice.uiTooling]
  if (!mine) return
  for (const path of list(slice.writeSet)) {
    const other = partOf(path, folders)
    if (!other || other === mine) continue
    ctx.error(where, `has uiTooling "${slice.uiTooling}" but writes ${path}: a slice with UI in ${mine}/ and ${other}/ is split`)
  }
}

/** The folder of the part a path belongs to, null for a path outside all of them. */
const partOf = (path, folders) =>
  Object.values(folders)
    .filter((folder) => folder !== '.' && (path === folder || String(path).startsWith(`${folder}/`)))
    .sort((a, b) => b.length - a.length)[0] ?? null

function checkSliceTests(ctx, where, slice) {
  for (const key of Object.keys(slice.tests ?? {}))
    if (!ENUMS.testTiers.includes(key)) ctx.error(where, `there is no test tier "${key}"`)
  if (slice.kind !== 'docs' && !ENUMS.testTiers.some((tier) => list(slice.tests?.[tier]).length))
    ctx.gap(where, 'names no tests')
  if (slice.kind !== 'docs' && slice.validationTier === 'light')
    ctx.note(where, 'has the light tier, which is for documents and plain configuration only')
  const has = (...tiers) => tiers.some((tier) => list(slice.tests?.[tier]).length)
  if (slice.uiTooling && slice.status === 'planned' && has('e2e', 'a11y', 'visual') && !has('unit', 'component'))
    ctx.note(where, 'proves its screens in a browser only: name what a "component" or "unit" test can hold, which is faster and says where it broke')
}

function checkEstimate(ctx, where, slice) {
  for (const key of Object.keys(slice.estimate ?? {}))
    if (TIME_FIELD.test(key)) ctx.error(where, `estimate.${key}: the plan holds no time estimates`)
  if (isFrozen(slice)) return
  if (!(slice.estimate?.linesWritten > 0)) ctx.gap(where, 'estimate.linesWritten must be the planned lines')
  for (const problem of sizeProblems(slice, ctx.plan)) ctx.gap(where, problem)
  if (slice.estimate?.contextTokens !== contextTokens(slice, ctx.plan))
    ctx.gap(where, 'its context figure is out of date: run context-budget.mjs --write')
}

// --- how it all fits together ------------------------------------------------------------------------

function checkCoverage(ctx) {
  const { plan, slices, releases, milestones } = ctx
  const splits = new Map(plan.featureSplits.map((x) => [x.featureId, x]))
  const uncut = laterReleases(ctx)
  for (const f of plan.features) {
    const where = `features/${f.area}.json ${f.id}`
    const builders = buildersOf(plan.slices, f.id)
    if (!builders.length) {
      if (uncut.has(f.release)) uncut.get(f.release).push(f.id)
      else if (f.priority === 'must') ctx.gap(where, 'is a must, but no slice builds it')
      else ctx.note(where, `(${f.priority}) is in no slice`)
    }
    for (const s of builders) {
      const lands = releases.indexOf(milestones.get(s.milestone)?.release)
      if (f.priority === 'must' && lands > releases.indexOf(f.release))
        ctx.gap(where, `is promised for ${f.release}, but ${s.id} comes later`)
      for (const id of list(f.dependsOn)) checkFeatureOrder(ctx, s, f.id, id)
    }
    const split = splits.get(f.id)
    if (builders.length) checkOwners(ctx, f, builders, where)
    if (builders.length > 1) checkSplit(ctx, f, builders, split)
    else if (split) ctx.error(`slices.json featureSplits ${f.id}`, 'is not split; remove the entry')
  }
  for (const [release, ids] of uncut)
    if (ids.length) ctx.note(`milestones.json ${release}`, `is not cut into milestones yet; waiting for it: ${ids.join(', ')}`)
  for (const id of splits.keys())
    if (!ctx.features.has(id)) ctx.error('slices.json featureSplits', `there is no feature ${id}`)
  if (plan.features.length && !slices.size) ctx.gap('slices.json', 'the plan has no slices yet')
}

/**
 * A later release may stay at the level of features until the one before it has taught something: it
 * has no milestones yet, and an earlier release has. Release id -> its features in no slice, filled later.
 */
function laterReleases({ plan, releases }) {
  const cut = releases.map((id) => plan.milestones.some((m) => m.release === id))
  const first = cut.indexOf(true)
  return new Map(releases.filter((_, i) => !cut[i] && first >= 0 && i > first).map((id) => [id, []]))
}

/** A feature that needs another one: its slice has to come after the slice that builds the other. */
function checkFeatureOrder(ctx, slice, featureId, neededId) {
  const { plan, slices } = ctx
  const providers = buildersOf(plan.slices, neededId).map((s) => s.id)
  if (!providers.length || providers.includes(slice.id)) return
  const before = new Set()
  const collect = (id) => {
    for (const dep of list(slices.get(id)?.dependsOn))
      if (!before.has(dep)) {
        before.add(dep)
        collect(dep)
      }
  }
  collect(slice.id)
  const order = plan.milestones.map((m) => m.id)
  const earlier = (id) => order.indexOf(slices.get(id).milestone) < order.indexOf(slice.milestone)
  if (!providers.some((id) => before.has(id) || earlier(id)))
    ctx.gap(
      `slices.json ${slice.id}`,
      `builds ${featureId}, which needs ${neededId} from ${providers.join(' or ')}: add it to "dependsOn"`,
    )
}

function checkSplit(ctx, feature, builders, split) {
  const where = `slices.json featureSplits ${feature.id}`
  const ids = builders.map((s) => s.id)
  if (!split) ctx.gap(where, `is built by ${ids.join(' and ')}: say why it is split`)
  else {
    if (!filled(split.reason)) ctx.gap(where, '"reason" is empty')
    if ([...list(split.sliceIds)].sort().join() !== [...ids].sort().join())
      ctx.error(where, `lists ${list(split.sliceIds).join(', ')}, but ${ids.join(', ')} build it`)
  }
}

/** Every criterion of a feature that is built is proven by exactly one of its slices. */
function checkOwners(ctx, feature, builders, where) {
  list(feature.acceptance).forEach((_, i) => {
    const owners = builders.filter((s) =>
      criteriaOf(s, ctx.plan).owned.some((c) => c.feature === feature.id && c.n === i + 1),
    )
    if (owners.length !== 1)
      ctx.gap(
        where,
        `criterion ${feature.id} #${i + 1} is owned by ${owners.length ? owners.map((s) => s.id).join(' and ') : 'no slice'}; name it in the "acceptance" of exactly one`,
      )
  })
}

function checkStories(ctx) {
  const { plan, features, areas } = ctx
  checkIds(ctx, plan.examples, /^[A-Z]$/, 'A', 'examples.json')
  if (plan.features.length && !plan.examples.length) ctx.gap('examples.json', 'needs at least one worked example')
  for (const example of plan.examples) {
    const where = `examples.json ${example.id}`
    needText(ctx, where, example, ['title'])
    needText(ctx, `${where} persona`, example.persona ?? {}, ['who', 'goal', 'experience'])
    list(example.steps).forEach((step, i) => {
      if (step.n !== i + 1) ctx.error(where, `step ${i + 1} has the number ${step.n}`)
      needText(ctx, `${where} step ${step.n}`, step, ['title', 'what'])
      known(ctx, `${where} step ${step.n}`, step.featureIds, features, 'feature')
    })
  }
  if (plan.features.length && !plan.flow.length) ctx.gap('recommended-flow.json', 'the flow is empty')
  plan.flow.forEach((step, i) => {
    const where = `recommended-flow.json step ${step.n}`
    if (step.n !== i + 1) ctx.error(where, `should have the number ${i + 1}`)
    if (!areas.has(step.area)) ctx.error(where, `names area ${step.area}, which does not exist`)
    needText(ctx, where, step, ['title', 'what', 'why'])
    known(ctx, where, step.featureIds, features, 'feature')
  })
  const told = new Set(plan.examples.flatMap((x) => list(x.steps).flatMap((step) => list(step.featureIds))))
  for (const f of plan.features)
    if (f.priority === 'must' && plan.examples.length && !told.has(f.id))
      ctx.note(`features/${f.area}.json ${f.id}`, 'is a must, but no example uses it')
}
