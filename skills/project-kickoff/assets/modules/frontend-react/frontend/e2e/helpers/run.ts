import { type Page, test } from '@playwright/test'

import { BROWSERS, projectsOf, type Size, SIZES } from './matrix'

// What a helper asks about the run it is in.

/** The size of plan.testMatrix that this test runs at. None in a project that somebody added beside the matrix. */
export function sizeOfRun(): Size | undefined {
  const { name } = test.info().project
  return projectsOf({ browsers: BROWSERS, sizes: SIZES }).find((cell) => cell.name === name)?.size
}

/** Whether people touch this screen. */
export const hasTouch = (): boolean => sizeOfRun()?.touch ?? test.info().project.use.hasTouch === true

/** Safari on a Mac steps over links and buttons with Tab, unless its owner set it otherwise. With Alt it stops at each. */
export const tabKey = (page: Page): string =>
  process.platform === 'darwin' && page.context().browser()?.browserType().name() === 'webkit' ? 'Alt+Tab' : 'Tab'
