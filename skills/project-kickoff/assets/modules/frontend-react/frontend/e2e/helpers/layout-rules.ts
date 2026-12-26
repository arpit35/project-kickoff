// What the layout check calls a fault: plain functions over plain data, without a browser. layout-page.ts measures the
// page, this file decides, so an ordinary test can prove each rule and each false alarm
// (tests/guards/e2e-layout-rules.test.ts). README.md beside this folder says how a page joins the check.

export const RULES = ['text-cut', 'covered', 'overlap', 'sideways-scroll', 'target-size', 'focus-ring'] as const
export type Rule = (typeof RULES)[number]

/** In CSS pixels. Browsers round a box and a line of text by up to one, each in its own way. */
export const TOLERANCE = 1
/** What a mouse needs (WCAG 2.2, 2.5.8), and what a finger needs. */
export const TARGET = { mouse: 24, touch: 44 } as const

export type Box = { left: number; top: number; right: number; bottom: number }

/** An element that cuts off what runs past its edge, or lets it scroll. */
export type Frame = {
  name: string
  x: 'open' | 'cut' | 'scroll'
  y: 'open' | 'cut' | 'scroll'
  /** Its edge where it cuts, the ends of what it holds where it scrolls, and no end where it is open. */
  box: Box
  /** It ends a text that is too long in "…". */
  isShort: boolean
}

/** What all measured things have: a name for a person, and the ids of the exceptions that name them. */
type Thing = { name: string; excused: string[] }

export type Words = Thing & {
  box: Box
  /** Nearest first, like every list of frames here. */
  frames: Frame[]
  /** A title, a name or a tooltip gives the whole text. */
  isWhole: boolean
  /** The button, badge or card that they are written in. */
  ground: { name: string; box: Box } | null
}

/** What answers a press somewhere on a control: itself, another control, or something else that lies over it. */
export type Hit = { is: 'own' | 'control' | 'painted' | 'clear'; name: string }

export type Control = Thing & {
  box: Box
  frames: Frame[]
  hits: Hit[]
  /** How far one can move from its middle and still press it. Null when it takes no press at all. */
  reach: { across: number; down: number } | null
  /** A link among the words of a sentence. Its height is the line's, and WCAG excuses it. */
  isInSentence: boolean
}

/** The outer edge of what focus draws round a control. `index` finds the control again. */
export type Ring = Thing & { index: number; box: Box; frames: Frame[] }

export type Snapshot = {
  words: Words[]
  controls: Control[]
  rings: Ring[]
  /** By how many whole pixels the page scrolls sideways, and the element that reaches furthest. */
  sideways: Thing & { over: number }
}

/** A fault that is let be, for a reason. */
export type LayoutException = { id: string; rules: readonly Rule[]; selector: string; reason: string }

/** What is wrong with the list of exceptions, one line each. */
export function exceptionProblems(list: readonly LayoutException[]): string[] {
  const ids = list.map(({ id }) => id)
  return list.flatMap(({ id, rules, selector, reason }, i) => [
    ...(id.trim() === '' ? [`exception ${i + 1} has no id`] : []),
    ...(ids.indexOf(id) < i ? [`two exceptions are called "${id}"`] : []),
    ...(rules.length === 0 || selector.trim() === '' ? [`"${id}" needs its rules and a selector`] : []),
    ...(reason.trim().split(/\s+/).length < 3 ? [`"${id}" needs a reason that a stranger understands`] : []),
  ])
}

const round = (value: number) => Math.round(value * 10) / 10

type Cut = { by: Frame; across: number; down: number; isGone: boolean }

/** What the nearest frame cuts off of a box. Null when all of it shows, or can be scrolled to. */
export function cutOf(box: Box, frames: readonly Frame[]): Cut | null {
  let [looksAcross, looksDown] = [true, true]
  for (const by of frames) {
    const { left, top, right, bottom } = by.box
    const across = looksAcross ? Math.max(left - box.left, box.right - right) : 0
    const down = looksDown ? Math.max(top - box.top, box.bottom - bottom) : 0
    if (across > TOLERANCE || down > TOLERANCE) {
      const isBeside = looksAcross && (box.right <= left || box.left >= right)
      const isBelow = looksDown && (box.bottom <= top || box.top >= bottom)
      return { by, across, down, isGone: isBeside || isBelow }
    }
    // Beyond something that scrolls, nothing is lost: people bring it into view.
    looksAcross &&= by.x !== 'scroll'
    looksDown &&= by.y !== 'scroll'
  }
  return null
}

const far = ({ across, down }: { across: number; down: number }) =>
  across > TOLERANCE ? `${round(across)} px at the side` : `${round(down)} px above or below`

/** What is wrong with a text, or null. */
export function wordsFault({ box, frames, isWhole, ground }: Words): string | null {
  const cut = cutOf(box, frames)
  // Wholly out of sight is a slide or a panel that waits outside, not a text that was cut.
  if (cut?.isGone) return null
  if (cut && !cut.by.isShort) return `is cut off, ${far(cut)}, by ${cut.by.name}`
  if (cut) return isWhole ? null : 'ends in "…", and nothing gives the whole text (a title, a name or a tooltip)'
  if (!ground) return null
  const { left, top, right, bottom } = ground.box
  const past = {
    across: Math.max(left - box.left, box.right - right),
    down: Math.max(top - box.top, box.bottom - bottom),
  }
  return Math.max(past.across, past.down) > TOLERANCE ? `runs out of ${ground.name}, ${far(past)}` : null
}

/** What is wrong with a control, or null. A covered one is not measured too: that would say the same thing twice. */
export function controlFault({ box, frames, hits, reach, isInSentence }: Control, size: number): [Rule, string] | null {
  const cut = cutOf(box, frames)
  if (cut?.isGone) return ['covered', `can take the focus, but ${cut.by.name} hides all of it`]
  const other = hits.find(({ is }) => is === 'control')
  if (other) return ['overlap', `lies under ${other.name}`]
  // Something unpainted often reaches over a corner and harms nobody. Over the whole control it takes every press.
  const isShut = hits.every(({ is }) => is !== 'own')
  const over = hits.find(({ is }) => is === 'painted' || (isShut && is === 'clear'))
  if (over) return ['covered', `lies under ${over.name}`]
  if (reach === null || isInSentence) return null
  const { across, down } = reach
  if (Math.min(across, down) >= size - TOLERANCE) return null
  return ['target-size', `takes a press on ${round(across)} × ${round(down)} px, it needs ${size}`]
}

/** What is wrong with a focus ring, or null. */
export function ringFault({ box, frames }: Ring): string | null {
  const cut = cutOf(box, frames)
  return cut && !cut.isGone ? `its focus ring is cut off, ${far(cut)}, by ${cut.by.name}` : null
}

/** All faults of a page, one line each. The same line many times, as in a long list, is said once with its number. */
export function faultsOf(
  { words, controls, rings, sideways }: Snapshot,
  { size, exceptions }: { size: number; exceptions: readonly LayoutException[] },
): string[] {
  const counts = new Map<string, number>()
  const tell = (rule: Rule, { name, excused }: Thing, what: string | null) => {
    if (what === null) return
    if (exceptions.some(({ id, rules }) => excused.includes(id) && rules.includes(rule))) return
    const line = `${rule}: ${name} ${what}`
    counts.set(line, (counts.get(line) ?? 0) + 1)
  }
  // Whole pixels, and no tolerance: the browser has rounded already, and one pixel is a scrollbar.
  if (sideways.over > 0) tell('sideways-scroll', sideways, `makes the page scroll ${sideways.over} px sideways`)
  for (const text of words) tell('text-cut', text, wordsFault(text))
  for (const control of controls) {
    const [rule, what] = controlFault(control, size) ?? []
    if (rule && what) tell(rule, control, what)
  }
  for (const ring of rings) tell('focus-ring', ring, ringFault(ring))
  return [...counts].map(([line, times]) => (times === 1 ? line : `${line} (${times} times)`))
}
