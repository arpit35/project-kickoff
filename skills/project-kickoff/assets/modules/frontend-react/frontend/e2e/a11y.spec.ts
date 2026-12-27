import { expectAccessible } from './helpers/axe'
import { movingOn, walkFaults, walkWithTab } from './helpers/keyboard'
import { eachScreen, openScreen } from './helpers/screens'
import { expect, test } from './helpers/test'
import { SCREENS } from './screens'

// The app's frame, and every screen as it opens. This file does not grow with the app: what a screen opens later belongs
// into the spec of its area, which calls `expectAccessible` for it (helpers/axe.ts says why).

test.describe('axe', { tag: '@a11y' }, () => {
  eachScreen(
    (screen) =>
      test(`${screen.name} has no fault that axe finds`, async ({ page }) => {
        await openScreen(page, screen)
        await expectAccessible(page)
      }),
    SCREENS.filter(({ reach }) => reach === undefined),
  )
})

// One screen is enough for a frame that several share: the header, the menu, the skip link. screens.ts names it.
test.describe('the frame of the app', () => {
  eachScreen(
    (screen) => {
      test('Tab goes through it, and the focus can always be seen', async ({ page }) => {
        test.slow() // two pictures at each stop
        await openScreen(page, screen)
        expect(walkFaults(await walkWithTab(page))).toEqual([])
      })

      // Windows has a mode in which a person chooses all colours. Shadows are not drawn there, and a ring made of one is gone.
      test('the focus can also be seen in forced colours', async ({ page }) => {
        test.slow()
        await page.emulateMedia({ forcedColors: 'active' })
        await openScreen(page, screen)
        const isForced = await page.evaluate(() => matchMedia('(forced-colors: active)').matches)
        test.skip(!isForced, 'this browser cannot imitate forced colours')
        expect(walkFaults(await walkWithTab(page))).toEqual([])
      })

      test('nothing moves for somebody who asked for less motion', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' })
        await openScreen(page, screen)
        expect(await movingOn(page)).toEqual([])
      })
    },
    SCREENS.filter(({ frame }) => frame !== undefined),
  )
})
