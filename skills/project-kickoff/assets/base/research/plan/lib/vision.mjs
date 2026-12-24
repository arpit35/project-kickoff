// The vision brief as the plan sees it: its numbered points, and whether each one is taken up somewhere.
const BRIEF = '00-vision-brief.md'

/** Every numbered bullet with all its lines, also the ones nobody has written yet. */
export function allBullets(markdown) {
  const bullets = []
  let section = ''
  let open = null
  for (const line of (markdown ?? '').split('\n')) {
    const heading = /^##\s+(?:\d+\.?\s+)?(.+)$/.exec(line)
    if (heading) section = heading[1].trim()
    const bullet = /^\s*[-*]\s+(~~)?\*\*§?(\d+\.\d+)\*\*\s*(.*)$/.exec(line)
    if (bullet) {
      open = { ref: `§${bullet[2]}`, section, text: bullet[3], struck: Boolean(bullet[1]) }
      bullets.push(open)
    } else if (!line.trim() || /^(#|[-*]\s)/.test(line)) open = null
    else if (open) open.text += ` ${line.trim()}`
  }
  return bullets
}

export const isWritten = ({ text }) => text.trim() !== '' && !text.includes('[[FILL:')

/**
 * The bullets of research/00-vision-brief.md: "- **2.1** text". A struck-through bullet is dropped
 * by the owner, and one that still holds a FILL marker is not written yet; neither has to be traced.
 */
export const visionBullets = (markdown) =>
  allBullets(markdown)
    .filter(isWritten)
    .map(({ ref, section, text, struck }) => ({
      ref,
      section,
      text: text.trim().replace(/^~~|~~$/g, ''),
      dropped: struck || text.trim().startsWith('~~'),
    }))

/** Without the notes at the end, such as "(assumed)" or "(changed 2030-01-31)". */
export const withoutNotes = (text) => text.replace(/(\s*\([^()]*\))+$/, '')

const NOTHING = /^(none( known| yet)?|nothing (known|yet)|not applicable|n\/a|[-–—]|none: the research recommends it)$/
const UNDECIDED = /^(undecided|unknown|open|not (known|decided)( yet)?)$/

/**
 * "nothing" for a bullet of the vision that holds no more than "none known" or a dash, "open" for one that
 * is "undecided", else null. A label before it ("Look and feel: undecided") and a note after it, such as
 * "(assumed)", do not count.
 */
export function emptiness(text) {
  const whole = withoutNotes(text).replace(/["“”*_]/g, '').trim()
  const words = [whole, whole.replace(/^[^:.!?]*:\s+/, '')].map((part) => part.replace(/\.$/, '').toLowerCase())
  if (words.some((part) => NOTHING.test(part))) return 'nothing'
  return words.some((part) => UNDECIDED.test(part)) ? 'open' : null
}

/** A bullet of the vision counts as covered when a feature, decision, slice or milestone names it. */
export function checkVision(ctx) {
  const { plan } = ctx
  const refs = new Map(plan.vision.map((b) => [b.ref, b]))
  if (plan.features.length && plan.unwritten.length)
    ctx.gap(BRIEF, `not written yet: ${plan.unwritten.join(', ')}. "None known" is an answer too; a point that does not apply is deleted`)
  else if (plan.features.length && !refs.size)
    ctx.gap(BRIEF, 'has no numbered bullets ("- **2.1** …"), so nothing can be traced to it')
  if (!refs.size) return
  const text = JSON.stringify([plan.features, plan.decisions, plan.slices, plan.milestones])
  const named = new Set(text.match(/§\d+\.\d+/g))
  const deferred = new Set()
  for (const { ref, why } of plan.visionDeferred) {
    if (!refs.has(ref)) ctx.error('areas.json visionDeferred', `${ref} is not in the vision brief`)
    if (/\[\[FILL:|^\s*$/.test(why ?? '')) ctx.gap('areas.json visionDeferred', `${ref} has no reason`)
    deferred.add(ref)
  }
  for (const f of plan.features)
    for (const ref of f.visionRefs ?? []) {
      if (!refs.has(ref)) ctx.error(`features/${f.area}.json ${f.id}`, `${ref} is not in the vision brief`)
      else if (refs.get(ref).dropped)
        ctx.note(`features/${f.area}.json ${f.id}`, `rests on ${ref}, which the owner has dropped`)
    }
  for (const { ref, text: bullet, dropped } of plan.vision) {
    const empty = emptiness(bullet)
    if (dropped || named.has(ref) || deferred.has(ref) || empty === 'nothing') continue
    ctx.gap(
      'traceability',
      empty === 'open'
        ? `${ref} is still open ("${bullet}"): name it in the decision that settles it, or say in areas.json visionDeferred why nothing depends on it`
        : `${ref} "${bullet.slice(0, 70)}" is named by no feature, decision, slice or milestone, and is not in areas.json visionDeferred`,
    )
  }
}
