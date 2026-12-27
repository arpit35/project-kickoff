import { eachScreen, openScreen } from './helpers/screens'
import { test } from './helpers/test'
import { SCREENS } from './screens'

// The built app opens and shows its first screen. An app that does not, turns every browser test red, one after the other,
// and a run of all of them has no limit at a milestone. So the step frontend-opens runs this file alone, before that run.
eachScreen(
  (screen) => test(`the app opens with ${screen.name}`, ({ page }) => openScreen(page, screen)),
  SCREENS.slice(0, 1),
)
