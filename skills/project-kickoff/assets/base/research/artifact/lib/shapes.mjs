// The form of everything the page shows. A field that holds an object where the page expects a text
// would be drawn as "[object Object]", so it is an error when the page is built.
const T = 'text'
const TEXTS = [T]
const EITHER = 'text or texts' // the page draws one text, or a list of them
const step = { n: T, title: T, what: T, why: T, area: T, screen: T, featureIds: TEXTS }

export const SHAPES = {
  releases: { title: T, goal: T },
  visionDeferred: { ref: T, why: T },
  areas: {
    name: T, purpose: T, whoUsesIt: T, route: T, regions: TEXTS,
    screens: [{ id: T, name: T, route: T, access: T, states: TEXTS, regions: [{ name: T, at: T, featureIds: TEXTS, opens: T }] }],
  },
  system: { name: T, what: T, kind: T, calls: [{ to: T, what: T }] },
  features: {
    title: T, oneLiner: T, origin: T, priority: T, release: T, what: T, why: T, simple: T, example: T,
    behaviour: TEXTS, states: TEXTS, acceptance: TEXTS, risks: TEXTS, openQuestions: TEXTS, dependsOn: TEXTS,
    until: T, observability: EITHER, security: EITHER, visionRefs: TEXTS, researchRefs: TEXTS, gapRefs: TEXTS,
  },
  decisions: {
    title: T, simple: T, question: T, context: EITHER, recommendation: T, why: T, status: T, ownerAnswer: T, date: T,
    options: [{ name: T, pros: EITHER, cons: EITHER }], impact: TEXTS, sources: TEXTS, holdsUp: { milestone: T, what: T },
  },
  gaps: {
    title: T, simple: T, kind: T, whoFeelsIt: T, whoServesItToday: T, size: T, confidence: T, recommendation: T,
    costOfIgnoring: T, alternatives: TEXTS, evidence: [{ claim: T, source: EITHER, confidence: T }],
    critic: { verdict: T, note: T }, becomes: { featureIds: TEXTS, decisionIds: TEXTS },
  },
  slices: {
    title: T, summary: T, kind: T, status: T, milestone: T, validationTier: T, scope: { in: TEXTS, out: TEXTS },
    featureIds: TEXTS, dependsOn: TEXTS, decisionRefs: TEXTS, acceptance: TEXTS, tests: { '*': TEXTS },
    observability: TEXTS, security: TEXTS, risks: TEXTS, drawings: TEXTS,
  },
  milestones: {
    title: T, release: T, goal: T, status: T, sliceIds: TEXTS, releaseGate: TEXTS,
    e2eScenarios: [{ id: T, title: T, steps: TEXTS, expected: TEXTS }],
    matrix: { browsers: TEXTS, os: TEXTS, policy: T }, goNoGo: { verdict: T, record: T },
  },
  examples: { title: T, persona: { who: T, goal: T, experience: T }, steps: [step] },
  flow: step,
  ownerFlow: step,
  changes: { from: T, to: T, why: T, source: EITHER },
  parked: { title: T, simple: T, why: T },
  first5Minutes: { time: T, what: T },
}
const DIGEST = {
  headline: { whiteSpace: T, positioning: T, simple: T, topChanges: [{ area: T, ownerPlan: T, recommended: T, why: EITHER }] },
  topics: {
    title: T, notesFile: T, verdict: T, simple: T, summary: EITHER, recommendation: T, risks: TEXTS,
    openQuestions: TEXTS, keyFindings: [{ finding: T, confidence: T, source: EITHER }],
  },
  competitors: {
    notesFile: T, name: T, category: T, status: T, whatItDoes: T, pricing: T, lesson: T, url: T,
    strengths: TEXTS, weaknesses: TEXTS,
  },
}
const NAMED = [{ id: T, name: T, meaning: T, group: T, definition: T }]
const MATRIX = {
  asOf: T, method: T, levels: NAMED, groups: NAMED, capabilities: NAMED,
  competitors: [{ id: T, ratings: { '*': { level: T, note: T, source: EITHER } } }],
  ours: { '*': { featureIds: TEXTS, note: T } },
}

const formOf = (value) => (Array.isArray(value) ? 'a list' : typeof value === 'object' ? 'an object' : 'a text')

/** Calls `say(place, message)` for each value that has another form than its shape. */
function check(value, shape, at, say) {
  if (value === null || value === undefined) return
  const form = formOf(value)
  const wrong = (right) => say(at, `is ${form}; write it as ${right}`)
  if (shape === T) form === 'a text' || wrong('a text')
  else if (shape === EITHER) check(value, form === 'a list' ? TEXTS : T, at, say)
  else if (Array.isArray(shape)) {
    if (form !== 'a list') wrong(shape === TEXTS ? 'a list of texts' : 'a list')
    else value.forEach((item, i) => check(item, shape[0], `${at}[${i}]`, say))
  } else if (form !== 'an object') wrong('an object')
  else
    for (const key of '*' in shape ? Object.keys(value) : Object.keys(shape))
      check(value[key], shape['*'] ?? shape[key], at ? `${at}.${key}` : key, say)
}

/** Every item of the plan against its shape; `say(list, item, message)` for what does not fit. */
export function checkForms(plan, say) {
  const each = (file, list, items, shape) => {
    if (!Array.isArray(items ?? [])) return say(file, list, 'is not a list')
    items?.forEach((item, i) =>
      check(item, shape, '', (at, text) => say(file, item?.id ?? `${list}[${i}]`, `${at} ${text}`.trim(), item)),
    )
  }
  for (const [list, shape] of Object.entries(SHAPES)) each(list, list, plan[list], shape)
  const one = (list, value, shape) => check(value, shape, '', (at, text) => say(list, at || list, text))
  one('digest', plan.digest?.headline, DIGEST.headline)
  for (const list of ['topics', 'competitors']) each('digest', list, plan.digest?.[list], DIGEST[list])
  one('matrix', plan.matrix, MATRIX)
}
