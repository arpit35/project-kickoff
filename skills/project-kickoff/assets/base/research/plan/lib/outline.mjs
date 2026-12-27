// The plan in short, for an owner who reads it in a chat and builds no software: what they get stage by
// stage, what is not in it, and what only they can answer. No ids: the plan's own titles stand for them.
import { count } from './cli.mjs'
import { page, sentence } from './markdown.mjs'
import { buildersOf, byId, isLive } from './plan.mjs'
import { emptiness, withoutNotes } from './vision.mjs'

// In words, for about two minutes of reading. Stages are told whole up to the first figure, the first one
// always, and the others get a line each. Small things left out, and the features of a release that has no
// stages yet, are named up to the other two, and then counted.
const STAGES = 450
const LEFT_OUT = 80
const LATER = 40
const length = (text) => text.split(/\s+/).length

/** The first entries, as long as they hold no more than `most` words together, and the number of the others. */
function upTo(most, entries) {
  let read = 0
  const named = entries.filter((x) => (read += length(x)) <= most)
  return { named, more: entries.length - named.length }
}

const ID = /§\d+\.\d+|\b(?:(?:S|[A-Z]{3})-\d+|[DGM]\d+)\b(?: #\d+)?/g

/** A text of the plan without its ids: those in brackets go, the others become the title they stand for. */
function plain(text, titles) {
  const titleOf = (id) => titles.get(id.split(' ')[0])
  // "SHA-256" looks like the id of a feature, so such a word is one only when the plan has it.
  const isId = (id) => titleOf(id) || !/^[A-Z]{3}-/.test(id)
  return (text ?? '')
    .replace(/\s*\(([^()]*)\)/g, (all, inside) => {
      const rest = inside.replace(ID, (id) => (isId(id) ? '' : id))
      return rest === inside || /\w/.test(rest.replace(/\b(and|see)\b/g, '')) ? all : ''
    })
    .replace(ID, (id) => {
      if (id.startsWith('§')) return `point ${id.slice(1)} of the vision`
      return titleOf(id) ? `"${titleOf(id).replace(/"/g, "'")}"` : id
    })
}

/** Up to the end of the first sentence that is not a question. */
function opening(text, language) {
  let said = ''
  for (const { segment } of new Intl.Segmenter(language, { granularity: 'sentence' }).segment(text)) {
    said += segment
    if (!segment.trim().endsWith('?')) break
  }
  return sentence(said.trim())
}

export function outline(plan) {
  const language = plan.config.plan?.language ?? 'en'
  const slices = byId(plan.slices)
  const features = byId(plan.features)
  const titles = new Map([plan.features, plan.slices, plan.milestones, plan.decisions, plan.gaps].flat().map((x) => [x.id, x.title]))
  const words = (text) => plain(text, titles)
  const short = (text) => opening(words(text), language)

  const slicesOf = (milestone) => milestone.sliceIds.map((id) => slices.get(id)).filter((s) => s && isLive(s))
  const gives = (slice) => {
    // A feature that several slices build is told where it begins.
    const [first, ...others] = slice.featureIds.filter((id) => buildersOf(plan.slices, id)[0] === slice).map((id) => features.get(id))
    if (!first) return short(slice.summary)
    return `${short(first.simple)}${others.length ? ` Also: ${sentence(others.map((f) => f.title).join('; '))}` : ''}`
  }
  const step = (slice) =>
    `- **${slice.status === 'validated' ? `${slice.title}** (built).` : `${sentence(slice.title)}**`} ${gives(slice)}`

  const built = plan.milestones.filter((m) => m.status === 'done')
  const ahead = plan.milestones.filter((m) => m.status !== 'done')
  const stages = ahead.map((m, i) => ({
    milestone: m,
    text: `## ${i + 1}. ${m.title}\n\n${sentence(words(m.goal))}\n\n${slicesOf(m).map(step).join('\n')}`,
  }))
  let read = 0
  const cut = stages.findIndex(({ text }, i) => (read += length(text)) > STAGES && i > 0)
  const whole = cut < 0 ? stages : stages.slice(0, cut)
  const rest = cut < 0 ? [] : stages.slice(cut)

  const questions = plan.decisions
    .filter((d) => d.status === 'open' && d.needsOwner)
    .map((d) => {
      const answer = d.simple ? `${sentence(words(d.simple))} Until you answer, the plan follows this recommendation.` : `Until you answer, the plan says: ${short(d.recommendation)}`
      return `- ${words(d.question)} ${answer}`
    })
  const steps = ahead.flatMap(slicesOf).length
  return page(
    `# ${plan.config.project.name}: the plan in short`,
    built.length && `Built already: ${built.map((m) => m.title).join(', ')}.`,
    !plan.milestones.length && 'It is not divided into stages yet.',
    ahead.length && `${count(ahead.length, 'stage')} with ${count(steps, 'step')}.${ahead.length > 1 ? ' After each stage there is something new to try.' : ''}`,
    whole.map(({ text }) => text),
    rest.length && ['## After that', rest.map(({ milestone: m }) => `- **${sentence(m.title)}** ${sentence(words(m.goal))}`).join('\n')],
    section('## Not in it, or only later', leftOut(plan, whole.flatMap(({ milestone }) => slicesOf(milestone)), words, short)),
    section('## Questions for you', questions),
  )
}

const section = (title, lines) => lines.length > 0 && [title, lines.join('\n')]

/** Wishes that nothing takes up, what waits for a later release, and what the slices told here leave out for good. */
function leftOut(plan, told, words, short) {
  const why = new Map(plan.visionDeferred.map((x) => [x.ref, x.why]))
  // Sections 1, 3 and 4 of the vision hold people, constraints and limits. Nobody misses those in a product.
  const isWish = ({ ref }) => !/^§[134]\./.test(ref)
  const wishes = plan.vision.filter((b) => why.has(b.ref) && isWish(b) && !b.dropped && !emptiness(b.text) && !/^there since/i.test(why.get(b.ref)))
  const planned = new Set(plan.milestones.map((m) => m.release))
  const waiting = plan.features.filter((f) => !plan.slices.some((s) => isLive(s) && s.featureIds?.includes(f.id)))
  const later = plan.releases.filter((r) => !planned.has(r.id))
  // An entry that names a slice says who builds it instead, so it is in the plan.
  const small = told.flatMap((s) => s.scope?.out ?? []).filter((x) => !/S-\d+/.test(x)).map((x) => short(x.split(/:\s/)[0]).replace(/\.$/, ''))
  const { named, more } = upTo(LEFT_OUT, [...new Set(small)])
  const parked = upTo(
    LEFT_OUT,
    plan.featureDocs.flatMap(({ doc }) => doc.parked ?? []).map((x) => `- ${x.title}: nobody plans it now. ${sentence(words(x.why))}`),
  )
  return [
    ...wishes.map((b) => `- ${short(withoutNotes(b.text))} ${sentence(words(why.get(b.ref)))}`),
    ...waiting.filter((f) => planned.has(f.release)).map((f) => `- ${f.title}`),
    ...later.map((r) => {
      const inPlace = (f) => (f.until ? ` (until then: ${short(f.until).replace(/\.$/, '')})` : '')
      const known = upTo(LATER, waiting.filter((f) => f.release === r.id).map((f) => `${f.title}${inPlace(f)}`))
      const names = [...known.named, ...(known.more ? [`and ${known.more} more`] : [])].join('; ')
      return `- **${sentence(r.title)}** ${sentence(words(r.goal))}${names && ` So far: ${sentence(names)}`}`
    }),
    ...parked.named,
    ...(parked.more ? [`- and ${parked.more} more that nobody plans now, under "Parked" in research/plan/features/`] : []),
    ...named.map((x) => `- ${x}`),
    ...(more ? [`- and ${more} more, under "Out" in research/plan/slices.md`] : []),
  ]
}
