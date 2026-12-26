import { doubleText, expectGoodLayout } from './helpers/layout'
import { sizeOfRun } from './helpers/run'
import { eachScreen, openScreen } from './helpers/screens'
import { test } from './helpers/test'

// Every screen in every size and browser: no text is cut off, nothing lies over a control, no page scrolls sideways,
// every target is large enough, and every focus ring is whole. This file runs at each size of plan.testMatrix.

const NARROWEST = 320

/** The two harder states add nothing at the sizes in between. */
const onlyWhereAllRuns = () =>
  test.skip(sizeOfRun()?.tests === 'layout', 'runs at the sizes with "tests": "all" in plan.testMatrix')

test.describe('as it opens', () => {
  eachScreen((screen) =>
    test(`${screen.name} has a good layout`, async ({ page }) => {
      await openScreen(page, screen)
      await expectGoodLayout(page)
    }),
  )
})

// A window of 1280 pixels at a zoom of 400%, and the narrowest screen that WCAG 2.2 asks for (1.4.10). The size is given to
// the page before it opens, because Firefox with touch does not always finish a change of a page that is open.
test.describe('at 320 pixels', () => {
  test.use({ viewport: { width: NARROWEST, height: 640 } })
  eachScreen((screen) =>
    test(`${screen.name} loses nothing at 320 pixels`, async ({ page }) => {
      onlyWhereAllRuns()
      await openScreen(page, screen)
      await expectGoodLayout(page)
    }),
  )
})

// 1.4.4. Not on a phone: twice the text there is as if the screen had half its width, less than anybody asks for.
test.describe('with text at 200%', () => {
  eachScreen((screen) =>
    test(`${screen.name} loses nothing with text at 200%`, async ({ page }) => {
      onlyWhereAllRuns()
      test.skip((page.viewportSize()?.width ?? 0) < 2 * NARROWEST, 'half this width is under 320 pixels')
      await openScreen(page, screen)
      await doubleText(page)
      await expectGoodLayout(page)
    }),
  )
})
