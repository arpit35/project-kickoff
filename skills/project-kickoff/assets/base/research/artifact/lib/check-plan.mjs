// What the page needs from the plan to draw without holes: the lists, one id for one thing, links that
// lead somewhere, and texts where it shows text. The plan's own rules are checked by build-roadmap.mjs.
import { PLACES, refOf, screensOf } from '../../plan/lib/check-screens.mjs'
import { checkForms } from './shapes.mjs'

// roadmap.json is made from these; a mistake is corrected there.
const FILES = {
  releases: 'milestones.json', milestones: 'milestones.json', areas: 'areas.json', visionDeferred: 'areas.json',
  decisions: 'decisions.json', gaps: 'gaps.json', slices: 'slices.json', examples: 'examples.json', flow: 'recommended-flow.json',
  first5Minutes: 'recommended-flow.json', ownerFlow: 'recommended-flow.json', changes: 'recommended-flow.json', system: 'areas.json', digest: 'research-digest.json', matrix: 'competitor-matrix.json',
}
const WITH_ID = ['releases', 'areas', 'features', 'decisions', 'gaps', 'slices', 'milestones', 'examples']

export function checkPlan(plan) {
  const problems = []
  const say = (list, where, text, item) => {
    const file = list === 'features' || list === 'parked' ? `features/${item?.area ?? '<area>'}.json` : FILES[list]
    problems.push(`research/plan/${file}: ${where}: ${text}`)
  }
  if (!plan?.project?.name) problems.push('research/delivery/delivery.config.json: project.name is missing')
  for (const list of [...WITH_ID, 'flow', 'first5Minutes']) if (!Array.isArray(plan[list])) say(list, list, 'is not a list')
  if (problems.length) return problems

  const ids = {}
  for (const list of WITH_ID) {
    ids[list] = new Set()
    plan[list].forEach((item, i) => {
      if (!item?.id) say(list, `${list}[${i}]`, 'has no id', item)
      else if (ids[list].has(item.id)) say(list, item.id, 'stands there twice', item)
      else ids[list].add(item.id)
    })
  }
  checkForms(plan, say)
  if (problems.length) return problems

  const link = (from, item, names, into, what) => {
    for (const id of names ?? [])
      if (id && !ids[into].has(id)) say(from, item.id, `names the ${what} ${id}, which the plan does not have`, item)
  }
  for (const f of plan.features) {
    link('features', f, [f.area], 'areas', 'area')
    link('features', f, [f.release], 'releases', 'release')
    link('features', f, f.dependsOn, 'features', 'feature')
  }
  for (const s of plan.slices) {
    link('slices', s, [s.milestone], 'milestones', 'milestone')
    link('slices', s, s.featureIds, 'features', 'feature')
    link('slices', s, s.dependsOn, 'slices', 'slice')
    link('slices', s, s.decisionRefs, 'decisions', 'decision')
  }
  for (const m of plan.milestones) {
    link('milestones', m, [m.release], 'releases', 'release')
    link('milestones', m, m.sliceIds, 'slices', 'slice')
  }
  for (const g of plan.gaps) {
    link('gaps', g, g.becomes?.featureIds, 'features', 'feature')
    link('gaps', g, g.becomes?.decisionIds, 'decisions', 'decision')
  }
  for (const d of plan.decisions) link('decisions', d, [d.holdsUp?.milestone], 'milestones', 'milestone')
  for (const part of plan.system ?? [])
    for (const { to } of part.calls ?? []) if (!plan.system.some((other) => other.id === to)) say('system', part.id, `calls ${to}, which is no part of the system`)
  checkScreens(plan, say, link)
  checkMatrix(plan, say, link)
  return problems
}

function checkScreens(plan, say, link) {
  const screens = screensOf(plan.areas)
  const lead = (from, id, name, area) => {
    if (name && !screens.some((screen) => screen.ref === refOf(name, area))) say(from, id, `names the screen ${name}, which the plan does not have`)
  }
  for (const { ref, area, regions } of screens)
    for (const region of regions ?? []) {
      if (!PLACES.includes(region.at)) say('areas', ref, `"${region.name}" stands at "${region.at}", which is none of ${PLACES.join(', ')}`)
      link('areas', { id: ref }, region.featureIds, 'features', 'feature')
      lead('areas', ref, region.opens, area)
    }
  for (const slice of plan.slices) for (const name of slice.drawings ?? []) lead('slices', slice.id, name)
  for (const example of plan.examples) for (const step of example.steps ?? []) lead('examples', example.id, step.screen)
  for (const step of [...plan.flow, ...(plan.ownerFlow ?? [])]) lead('flow', `step ${step.n}`, step.screen, step.area)
}

function checkMatrix({ matrix, digest }, say, link) {
  if (!matrix?.capabilities?.length) return
  const levels = new Set((matrix.levels ?? []).map((l) => l.id))
  const capabilities = new Set(matrix.capabilities.map((c) => c.id))
  const cards = new Set((digest?.competitors ?? []).map((c) => c.id))
  for (const c of matrix.competitors ?? []) {
    if (!cards.has(c.id)) say('matrix', c.id, 'has no card of that id in research-digest.json')
    for (const [id, rating] of Object.entries(c.ratings ?? {})) {
      if (!capabilities.has(id)) say('matrix', c.id, `rates ${id}, which is no capability of the matrix`)
      else if (!levels.has(rating?.level)) say('matrix', c.id, `has the level "${rating?.level}" for ${id}, which is none of the levels`)
    }
  }
  for (const [id, ours] of Object.entries(matrix.ours ?? {})) {
    if (!capabilities.has(id)) say('matrix', 'ours', `names ${id}, which is no capability of the matrix`)
    link('matrix', { id: `ours.${id}` }, ours?.featureIds, 'features', 'feature')
  }
}
