import type { Locator, Page } from '@playwright/test'

// The app's screens, for the checks that every one of them has to pass: layout.spec.ts, a11y.spec.ts and
// security-headers.spec.ts. This is their only list. A screen that is not here is not checked, so
// tests/guards/e2e-screens.test.ts holds it to the addresses in src/lib/routes.ts.
//
// [[FILL: one entry in SCREENS for each screen of the app, in the state in which it opens; then delete this marker]]
//
// Until then the three specs fail and say so. What a screen opens later, a dialog or a full list, is checked in the spec
// of its area with the same helpers: `expectGoodLayout(page, { within: '[role="dialog"]' })` and `expectAccessible(page)`.

export type Screen = {
  /** What a person calls it. */
  name: string
  /** Its address, with real values where the route has parameters. */
  path: string
  /**
   * On one screen for each frame of the app, what the frame is: the header, the menu and the skip link that its screens
   * share. a11y.spec.ts walks through these screens with the keyboard. An app with a sign-in has at least two frames, and
   * the one that a stranger sees says nothing about the one behind it.
   */
  frame?: string
  /**
   * The file that draws it, from frontend/: `src/pages/TeamPage.tsx`. A slice opens only the screens whose page uses what it
   * changed. A screen without a page is opened in every slice.
   */
  page?: string
  /** What has to be there before it opens: a person who is signed in, answers of the API, saved data. */
  arrange?: (page: Page) => Promise<void>
  /** What shows once it is there. Not its frame alone: a skeleton passes every check. */
  ready: (page: Page) => Locator
  /** Brings it into another state, when that state has another layout. Such an entry is a second one for its screen. */
  reach?: (page: Page) => Promise<void>
}

export const SCREENS: readonly Screen[] = [
  // {
  //   name: 'Sign in',
  //   path: '/sign-in',
  //   page: 'src/pages/SignInPage.tsx',
  //   frame: 'before the sign-in',
  //   ready: (page) => page.getByRole('heading', { name: 'Sign in' }),
  // },
]

/** Addresses in src/lib/routes.ts that show nothing of their own, each with the reason. */
export const NOT_SCREENS: Readonly<Record<string, string>> = {
  // '/auth/callback': 'Sign-in comes back here and is sent on at once.',
}
