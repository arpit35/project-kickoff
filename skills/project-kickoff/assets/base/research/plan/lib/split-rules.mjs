// Which half of a cut feature carries which of its rules. A feature is cut in one of two ways: several slices build it
// (`rules` in its entry of featureSplits), or a feature of a later release takes lines over (`restOf`). Whoever builds a
// half reads the brief of that half only. So a line of "behaviour" or "states" that no half names is built by nobody, and
// no criterion misses it.
import { buildersOf, byId, inPlanOrder } from './plan.mjs'

const KINDS = ['behaviour', 'states']
/** Texts that send the reader to another feature instead of naming the rule; no brief can follow them. English plans only. */
const POINTER =
  /\b(no criterion asks for|rules? (hold|holds|apply|applies) here|as they stand there|the rest (is|are|comes?|follows) (built )?(with|in|by) [A-Z]{3}-\d{2,})\b/i

const list = (value) => (Array.isArray(value) ? value : [])
const numbers = (share, kind) => list(share?.[kind])
const lineOf = (feature, kind, n) => ({ kind, n, text: list(feature?.[kind])[n - 1] })
const linesOf = (feature) => KINDS.flatMap((kind) => list(feature[kind]).map((_, i) => lineOf(feature, kind, i + 1)))
const same = (a) => (b) => a.kind === b.kind && a.n === b.n

/** `{ behaviour: [1, 2], states: [1] }` in words: "behaviour 1, 2 and states 1". */
const inWords = (lines) =>
  KINDS.map((kind) => [kind, lines.filter((l) => l.kind === kind).map((l) => l.n)])
    .filter(([, found]) => found.length)
    .map(([kind, found]) => `${kind} ${found.join(', ')}`)
    .join(' and ')

/** What a feature takes over from others: `[{ feature, lines }]`, `feature` being the one that left them to it. */
export function takenOver(feature, plan) {
  const features = byId(plan.features)
  return list(feature.restOf)
    .filter((rest) => features.has(rest?.featureId))
    .map((rest) => {
      const from = features.get(rest.featureId)
      const lines = KINDS.flatMap((kind) => numbers(rest, kind).map((n) => lineOf(from, kind, n)))
      return { feature: from, lines: lines.filter((l) => l.text) }
    })
}

/** The lines of a feature that wait for another one: `[{ kind, n, text, by: [feature ids] }]`. */
export function waiting(feature, plan) {
  const taken = plan.features.flatMap((other) =>
    takenOver(other, plan)
      .filter((rest) => rest.feature.id === feature.id)
      .flatMap((rest) => rest.lines.map((line) => ({ ...line, by: other.id }))),
  )
  return linesOf(feature).flatMap((line) => {
    const by = taken.filter(same(line)).map((t) => t.by)
    return by.length ? [{ ...line, by }] : []
  })
}

const splitOf = (feature, plan) => plan.featureSplits.find((x) => x.featureId === feature.id)
const isIn = (share, line) => numbers(share, line.kind).includes(line.n)

/** The lines of a split feature that neither one of its slices nor a later feature carries. */
function homeless(feature, plan) {
  const left = waiting(feature, plan)
  const shares = Object.values(splitOf(feature, plan)?.rules ?? {})
  return linesOf(feature).filter((line) => !left.some(same(line)) && !shares.some((share) => isIn(share, line)))
}

/**
 * The lines of a feature as one of its slices sees them: `own` to build, `before` built already by an earlier slice and
 * still true, `later` not to build here. A fix repairs what is there, so it sees every line as its own.
 */
export function shareOf(slice, feature, plan) {
  const lines = linesOf(feature)
  if (slice.kind === 'fix') return { own: lines, before: [], later: [] }
  const later = waiting(feature, plan)
  const rules = buildersOf(plan.slices, feature.id).length > 1 ? splitOf(feature, plan)?.rules : null
  const share = { own: [], before: [], later }
  const order = inPlanOrder(plan).map((s) => s.id)
  for (const line of lines.filter((l) => !later.some(same(l)))) {
    const by = Object.keys(rules ?? {}).filter((id) => isIn(rules[id], line))
    if (!by.length || by.includes(slice.id)) share.own.push(line)
    else if (order.indexOf(by[0]) < order.indexOf(slice.id)) share.before.push({ ...line, by })
    else share.later.push({ ...line, by })
  }
  return share
}

const textsOf = (feature) => [feature.what, ...list(feature.behaviour), ...list(feature.states)].filter((text) => typeof text === 'string')

/** The words by which a feature points at rules it does not name, or null. */
const pointerOf = (feature, plan) =>
  (!list(feature.restOf).length && !waiting(feature, plan).length && textsOf(feature).map((text) => POINTER.exec(text)?.[0]).find(Boolean)) || null

const pointerProblem = (words) =>
  `says "${words}", and no brief can hold a rule that is not named: the feature that builds it names each line in "restOf", or the text says the rule itself`

/** Why a brief cannot say which rules are the slice's: one line for each feature. */
export function unnamedRules(slice, plan) {
  if (slice.kind === 'fix') return []
  return plan.features
    .filter((f) => list(slice.featureIds).includes(f.id))
    .flatMap((f) => {
      const pointer = pointerOf(f, plan)
      const isShared = buildersOf(plan.slices, f.id).length > 1
      return [
        ...(isShared && homeless(f, plan).length ? [`featureSplits ${f.id}: ${howToName(f, plan)}`] : []),
        ...(pointer ? [`${f.id} ${pointerProblem(pointer)}`] : []),
      ]
    })
}

/** The planned slices whose brief make-brief.mjs will refuse, in the plan's order: `[{ id, lines }]`. */
export const refusedBriefs = (plan) =>
  inPlanOrder(plan)
    .filter((s) => s.status === 'planned')
    .map((s) => ({ id: s.id, lines: unnamedRules(s, plan) }))
    .filter(({ lines }) => lines.length)

/** One line that names them all, long before their turn comes; an answer given early costs no agent its wait. */
export function refusedInWords(refused) {
  const all = (names) => (names.length > 10 ? [...names.slice(0, 9), `${names.length - 9} more`] : names).join(', ').replace(/, ([^,]+)$/, ' and $1')
  const features = [...new Set(refused.flatMap((s) => s.lines).map((line) => /^(featureSplits )?[^\s:]+/.exec(line)[0]))]
  return `to do: make-brief.mjs will refuse ${all(refused.map((s) => s.id))}, whose rules nobody has named: see ${all(features)}. For the lines: node research/plan/build-roadmap.mjs`
}

function howToName(feature, plan) {
  const missing = `"rules" gives no slice ${inWords(homeless(feature, plan))}`
  if (splitOf(feature, plan)?.rules) return missing
  const shares = buildersOf(plan.slices, feature.id).map((s) => `"${s.id}": { "behaviour": […], "states": […] }`)
  return `${missing}. Say which half builds which line, by its number from 1: "rules": { ${shares.join(', ')} }`
}

/** The shares of a split as a cell of the slices' page. */
export const rulesInWords = (split) =>
  Object.entries(split.rules ?? {})
    .map(([id, share]) => `${id}: ${inWords(KINDS.flatMap((kind) => numbers(share, kind).map((n) => ({ kind, n })))) || 'none'}`)
    .join('; ')

/**
 * Every line of a cut feature has a half that builds it. While nothing is built yet a missing one is a gap. Later it is a
 * note, because a plan that was sound when the work began stays sound; the brief of the slice is refused instead.
 */
export function checkSplitRules(ctx) {
  const { plan } = ctx
  const isPlanning = plan.slices.every((s) => ['planned', 'dropped'].includes(s.status))
  const demand = isPlanning ? ctx.gap : ctx.note
  const english = /^en\b/i.test(plan.config.plan.language)
  const releases = plan.releases.map((r) => r.id)
  for (const f of plan.features) {
    const where = `features/${f.area}.json ${f.id}`
    checkRest(ctx, demand, where, f, releases)
    const builders = buildersOf(plan.slices, f.id)
    checkShares(ctx, f, builders)
    if (builders.length && !builders.some((s) => s.status === 'planned')) continue
    if (builders.length > 1 && splitOf(f, plan) && homeless(f, plan).length) demand(`slices.json featureSplits ${f.id}`, howToName(f, plan))
    const pointer = pointerOf(f, plan)
    if (pointer) demand(where, pointerProblem(pointer))
    if (english || list(f.restOf).length) continue
    const isEarlier = (id) => releases.indexOf(ctx.features.get(id)?.release) < releases.indexOf(f.release)
    const named = list(f.dependsOn).filter((id) => isEarlier(id) && textsOf(f).some((text) => text.includes(id)))
    if (named.length) ctx.note(where, `names ${named.join(', ')} of an earlier release: if rules of it wait for this feature, name each line in "restOf"`)
  }
}

/** The shape of `rules`: the feature's own slices, and numbers its lists have. */
function checkShares(ctx, feature, builders) {
  const split = splitOf(feature, ctx.plan)
  if (split?.rules === undefined) return
  const where = `slices.json featureSplits ${feature.id}`
  const isShares = split.rules && typeof split.rules === 'object' && !Array.isArray(split.rules)
  if (!isShares) return ctx.error(where, '"rules" must give each slice its lines: { "S-001": { "behaviour": [1], "states": [1] } }')
  const later = waiting(feature, ctx.plan)
  for (const [id, share] of Object.entries(split.rules)) {
    if (!builders.some((s) => s.id === id)) ctx.error(where, `"rules" names ${id}, which does not build it`)
    checkNumbers(ctx, `${where} ${id}`, feature, share)
    for (const line of later.filter((l) => isIn(share, l)))
      ctx.gap(where, `${line.kind} ${line.n} waits for ${line.by.join(' and ')}, and ${id} builds it: keep one of the two`)
  }
}

function checkNumbers(ctx, where, feature, share) {
  for (const key of Object.keys(share ?? {}))
    if (!KINDS.includes(key) && key !== 'featureId') ctx.error(where, `"${key}" is no list of rules; there are ${KINDS.join(' and ')}`)
  for (const kind of KINDS) {
    if (share?.[kind] !== undefined && !Array.isArray(share[kind])) ctx.error(where, `"${kind}" must be a list of numbers`)
    for (const n of numbers(share, kind))
      if (!Number.isInteger(n) || !lineOf(feature, kind, n).text) ctx.error(where, `${feature.id} has no ${kind} ${JSON.stringify(n)}`)
  }
}

function checkRest(ctx, demand, where, f, releases) {
  if (f.restOf === undefined) return
  if (!Array.isArray(f.restOf)) return ctx.error(where, '"restOf" must be a list: [{ "featureId": "AAA-01", "behaviour": [2] }]')
  for (const rest of f.restOf) {
    const from = ctx.features.get(rest?.featureId)
    if (!from || from.id === f.id) {
      ctx.error(where, `"restOf" names feature ${rest?.featureId}, which ${from ? 'is this one' : 'does not exist'}`)
      continue
    }
    checkNumbers(ctx, `${where} restOf ${from.id}`, from, rest)
    if (!KINDS.some((kind) => numbers(rest, kind).length)) demand(where, `"restOf" ${from.id} names no line of it`)
    if (!list(f.dependsOn).includes(from.id)) demand(where, `takes over rules of ${from.id}: add it to "dependsOn"`)
    if (releases.indexOf(from.release) > releases.indexOf(f.release)) ctx.gap(where, `takes over rules of ${from.id}, which comes in a later release`)
  }
}
