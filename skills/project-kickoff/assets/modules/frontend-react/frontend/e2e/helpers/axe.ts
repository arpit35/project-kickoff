import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

import { settled } from './settled'
import { expect } from './test'

// axe on the page as it stands. The spec of each area calls it for the dialogs, menus and full lists of that area. There is
// no single file for all screens: it grows by every slice, runs whole for each change of one line, and in the end takes a
// quarter of the time of all browser tests.

/** WCAG 2.2 at the levels A and AA, with everything that older versions asked for. */
const LEVELS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

/** Fails with one line for each rule that is broken. `within` keeps to a part of the page: a dialog, a menu. */
export async function expectAccessible(page: Page, { within }: { within?: string } = {}): Promise<void> {
  // Half faded in, words have a contrast that they never have again.
  await settled(page)
  const axe = new AxeBuilder({ page })
    // Only the faults: to describe also what is right is the slowest part. This goes first, because it replaces the rest.
    .options({ resultTypes: ['violations'] })
    .withTags(LEVELS)
    // Otherwise axe puts its report together in a second page, which takes twice the time. That page is there for frames of
    // other addresses. A product that shows such frames takes this line out.
    .setLegacyMode()
  if (within !== undefined) axe.include(within)
  const { violations } = await axe.analyze()
  expect(
    violations.map(
      ({ id, help, nodes }) => `${id}: ${help} (${nodes.map(({ target }) => target.join(' ')).join('; ')})`,
    ),
    'axe found faults',
  ).toEqual([])
}
