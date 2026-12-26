// What the layout check calls a fault, on plain numbers. e2e/planted.spec.ts proves the same rules on real pages.
import { describe, expect, it } from 'vitest'

import {
  type Box,
  type Control,
  controlFault,
  cutOf,
  exceptionProblems,
  faultsOf,
  type Frame,
  type Hit,
  ringFault,
  type Snapshot,
  type Words,
  wordsFault,
} from '../../e2e/helpers/layout-rules'

const box = (left: number, top: number, right: number, bottom: number): Box => ({ left, top, right, bottom })
const frame = (x: Frame['x'], y: Frame['y'], edge: Box, rest: Partial<Frame> = {}): Frame => ({
  name: 'div',
  x,
  y,
  box: edge,
  isShort: false,
  ...rest,
})
const panel = frame('cut', 'cut', box(0, 0, 100, 50))
const text = box(10, 10, 90, 30)

describe('what a frame cuts off', () => {
  it.each([
    ['nothing of what is inside', text, [panel], null],
    ['nothing for a pixel of rounding', box(-1, 0, 101, 51), [panel], null],
    ['the side', box(10, 10, 104, 30), [panel], { across: 4 }],
    ['the bottom', box(10, 40, 90, 60), [panel], { down: 10 }],
    ['all of it', box(100, 10, 180, 30), [panel], { isGone: true }],
    ['nothing where it is open', box(-50, 10, 104, 30), [frame('open', 'cut', box(-Infinity, 0, Infinity, 50))], null],
  ])('%s', (_, inner, frames, cut) => {
    if (cut === null) expect(cutOf(inner, frames)).toBeNull()
    else expect(cutOf(inner, frames)).toMatchObject(cut)
  })

  it('and nothing beyond what scrolls in the same direction', () => {
    const list = frame('scroll', 'open', box(0, -Infinity, 900, Infinity))
    expect(cutOf(box(500, 10, 580, 30), [list, panel])).toBeNull()
    expect(cutOf(box(500, 40, 580, 60), [list, panel])).toMatchObject({ down: 10 })
  })
})

describe('a text', () => {
  const words = (rest: Partial<Words>): Words => ({
    name: 'p "Text"',
    excused: [],
    box: text,
    frames: [],
    isWhole: false,
    ground: null,
    ...rest,
  })
  const short = { box: box(10, 10, 160, 30), frames: [{ ...panel, isShort: true }] }

  it.each([
    ['is whole', { frames: [panel] }, null],
    ['is cut', { box: box(10, 10, 112.34, 30), frames: [panel] }, 'is cut off, 12.3 px at the side, by div'],
    ['waits outside, like the next slide', { box: box(120, 10, 200, 30), frames: [panel] }, null],
    ['ends in dots', short, 'ends in "…", and nothing gives the whole text (a title, a name or a tooltip)'],
    ['ends in dots, and a title gives all of it', { ...short, isWhole: true }, null],
    [
      'leaves its button',
      { ground: { name: 'button', box: box(20, 10, 90, 30) } },
      'runs out of button, 10 px at the side',
    ],
    ['stays in its button', { ground: { name: 'button', box: text } }, null],
  ])('%s', (_, rest, fault) => {
    expect(wordsFault(words(rest))).toBe(fault)
  })
})

describe('a control', () => {
  const own: Hit = { is: 'own', name: '' }
  const control = (rest: Partial<Control>): Control => ({
    ...{ name: 'button "Save"', excused: [], box: text, frames: [], hits: [own], isInSentence: false },
    reach: { across: 80, down: 24 },
    ...rest,
  })
  const over = (is: Hit['is'], ...others: Hit[]) => ({ hits: [...others, { is, name: 'div' }] })

  it.each([
    ['takes a press', {}, null],
    [
      'is hidden by a panel, and still takes the focus',
      { box: box(120, 10, 200, 30), frames: [panel] },
      ['covered', 'can take the focus, but div hides all of it'],
    ],
    ['lies under another one', over('control', own), ['overlap', 'lies under div']],
    ['lies under something painted', over('painted', own), ['covered', 'lies under div']],
    ['lies whole under something clear', over('clear'), ['covered', 'lies under div']],
    ['has something clear over a corner', over('clear', own), null],
    ['is too low', { reach: { across: 80, down: 20 } }, ['target-size', 'takes a press on 80 × 20 px, it needs 24']],
    ['is a pixel too low, which is rounding', { reach: { across: 80, down: 23 } }, null],
    ['is a link in a sentence', { reach: { across: 80, down: 18 }, isInSentence: true }, null],
    ['is switched off', { hits: [], reach: null }, null],
  ] satisfies [string, Partial<Control>, [string, string] | null][])('%s', (_, rest, fault) => {
    expect(controlFault(control(rest), 24)).toEqual(fault)
  })
})

it('a focus ring is cut when a part of it is missing, not when its control is out of sight', () => {
  const ring = (edge: Box) => ringFault({ index: 0, name: 'button', excused: [], box: edge, frames: [panel] })
  expect(ring(box(-4, 6, 94, 34))).toBe('its focus ring is cut off, 4 px at the side, by div')
  expect(ring(box(4, 6, 94, 34))).toBeNull()
  expect(ring(box(200, 6, 294, 34))).toBeNull()
})

describe('the faults of a page', () => {
  const cut: Words = {
    name: 'p "Text"',
    excused: ['notes'],
    box: box(10, 10, 112, 30),
    frames: [panel],
    isWhole: false,
    ground: null,
  }
  const snapshot: Snapshot = {
    words: [cut, cut],
    controls: [],
    rings: [],
    sideways: { over: 1, name: 'table', excused: [] },
  }
  const exception = {
    id: 'notes',
    rules: ['text-cut' as const],
    selector: 'p',
    reason: 'The page beside it shows them whole.',
  }

  it('are one line each, and a line that comes twice is said once', () => {
    expect(faultsOf(snapshot, { size: 24, exceptions: [] })).toEqual([
      'sideways-scroll: table makes the page scroll 1 px sideways',
      'text-cut: p "Text" is cut off, 12 px at the side, by div (2 times)',
    ])
  })

  it('are let be by an exception for their own rule alone', () => {
    expect(faultsOf(snapshot, { size: 24, exceptions: [exception] })).toHaveLength(1)
    expect(faultsOf(snapshot, { size: 24, exceptions: [{ ...exception, rules: ['covered'] }] })).toHaveLength(2)
  })

  it.each([
    ['no id', { id: ' ' }, /has no id/],
    ['no rule', { rules: [] }, /needs its rules/],
    ['no selector', { selector: '' }, /needs its rules and a selector/],
    ['a reason that says nothing', { reason: 'known issue' }, /needs a reason/],
  ])('an exception with %s is refused', (_, rest, says) => {
    expect(exceptionProblems([{ ...exception, ...rest }]).join()).toMatch(says)
  })

  it('and so is one id for two, while a good one passes', () => {
    expect(exceptionProblems([exception, exception])).toEqual(['two exceptions are called "notes"'])
    expect(exceptionProblems([exception])).toEqual([])
  })
})
