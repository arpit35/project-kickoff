import { expect, type Page } from '@playwright/test'

import { LAYOUT_EXCEPTIONS } from '../layout-exceptions'
import { lookAtPage, type Look } from './layout-page'
import { exceptionProblems, faultsOf, type LayoutException, ringFault, TARGET } from './layout-rules'
import { hasTouch } from './run'
import { settled } from './settled'

// The layout check: what a person would see is wrong with a page, measured in it, in this browser and at this size. A
// picture shows only that something changed. This says what is wrong, on a page that nobody has ever looked at.
// The rules are in layout-rules.ts, what they are for in ../README.md.

const roles = [
  ...['button', 'link', 'checkbox', 'radio', 'switch', 'slider', 'combobox', 'textbox', 'searchbox', 'spinbutton'],
  ...['tab', 'option', 'treeitem', 'menuitem', 'menuitemcheckbox', 'menuitemradio'],
]
const CONTROLS = [
  'a[href], button, input:not([type="hidden"]), select, textarea, summary, [contenteditable="true"]',
  ...roles.map((role) => `[role="${role}"]`),
].join(', ')
const LAYERS = [
  'dialog, [popover], [data-radix-popper-content-wrapper]',
  ...['dialog', 'alertdialog', 'menu', 'listbox', 'tooltip'].map((role) => `[role="${role}"]`),
].join(', ')

export type LayoutOptions = {
  /** Only this part of the page, as a CSS selector: a dialog, a menu. */
  within?: string
  /** Whether a finger uses it. Without it, what the size of this run says. */
  touch?: boolean
  /** False leaves the focus where it is, for something that closes when it loses it. No focus ring is checked then. */
  focus?: boolean
  exceptions?: readonly LayoutException[]
}

/** The faults of the page as it stands, one line each, and how much was measured. Moves the focus: do it last. */
export async function layoutFaults(page: Page, options: LayoutOptions = {}) {
  const { within = null, touch = hasTouch(), focus = true, exceptions = LAYOUT_EXCEPTIONS } = options
  const problems = exceptionProblems(exceptions)
  if (problems.length > 0) throw new Error(`e2e/layout-exceptions.ts: ${problems.join('; ')}`)
  await settled(page)

  const size = touch ? TARGET.touch : TARGET.mouse
  const named = exceptions.map(({ id, selector }) => ({ id, selector }))
  const look: Look = { within, controls: CONTROLS, layers: LAYERS, size, exceptions: named, rings: 'none' }
  const seen = await page.evaluate(lookAtPage, look)
  if (seen.words.length + seen.controls.length === 0)
    throw new Error('the layout check found nothing to measure: is the page there, and has it been drawn?')

  let { rings } = focus ? await page.evaluate(lookAtPage, { ...look, rings: 'all' as const }) : seen
  const cut = rings.filter((ring) => ringFault(ring) !== null).map(({ index }) => index)
  if (cut.length > 0) {
    // An app may bring a control into view a moment after it takes the focus. So a cut ring is looked at once more, with
    // time for that. A page whose rings are whole waits for nothing.
    const again = await page.evaluate(lookAtPage, { ...look, rings: cut })
    rings = [...rings.filter(({ index }) => !cut.includes(index)), ...again.rings]
  }
  return {
    faults: faultsOf({ ...seen, rings }, { size, exceptions }),
    controls: seen.controls.length,
    rings: rings.length,
  }
}

/** Fails with one line for each fault. */
export async function expectGoodLayout(page: Page, options: LayoutOptions = {}): Promise<void> {
  const { faults } = await layoutFaults(page, options)
  expect(faults, 'The layout check found faults. e2e/README.md says what each rule means.').toEqual([])
}

/**
 * Makes all text twice as large, as a person does who sets it so in the browser. Playwright cannot turn that setting, so
 * the root's size is doubled, which moves everything that is measured in `rem`.
 */
export async function doubleText(page: Page): Promise<void> {
  const grew = await page.evaluate(() => {
    const sizeOf = (el: Element) => Number.parseFloat(getComputedStyle(el).fontSize)
    const before = sizeOf(document.body)
    // Set through the style object: a policy against inline styles does not stop it.
    const root = document.documentElement
    root.style.setProperty('font-size', `${2 * sizeOf(root)}px`, 'important')
    return sizeOf(document.body) / before
  })
  expect(grew, 'The text does not follow the size a reader chooses: set font sizes in rem, not in px').toBeCloseTo(2, 1)
}
