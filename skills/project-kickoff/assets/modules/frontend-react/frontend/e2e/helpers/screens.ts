import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import type { Page } from '@playwright/test'

import { type Screen, SCREENS } from '../screens'
import { ownScreens, type Reached } from './own-screens'
import { listProblem } from './screen-list'
import { expect, test } from './test'

const source = readFileSync(resolve(import.meta.dirname, '../screens.ts'), 'utf8')
const problem = listProblem(SCREENS, source)

/** What the change of a slice reaches; verify.mjs says where that is written. */
const reached = process.env.E2E_REACHED ? (JSON.parse(readFileSync(process.env.E2E_REACHED, 'utf8')) as Reached) : null
const repository = resolve(import.meta.dirname, '../../..')
const OWN = new Set(
  ownScreens(SCREENS, reached, {
    source,
    usesList: (spec) => readFileSync(resolve(repository, spec), 'utf8').includes('helpers/screens'),
  }),
)

/**
 * Declares tests for every screen of the list; in a slice for its own screens, when some of these are among them. As
 * long as the list is empty or has its marker there is one test instead, which fails and says what to do: a check that
 * looked at no screen must not be green.
 */
export function eachScreen(declare: (screen: Screen) => void, screens = SCREENS): void {
  const own = screens.filter((screen) => OWN.has(screen))
  if (problem === null) (own.length > 0 ? own : screens).forEach(declare)
  else
    test('the list of screens is filled in', () => {
      throw new Error(problem)
    })
}

/** Opens a screen in the state that its entry describes, and waits until it is there. */
export async function openScreen(page: Page, { path, arrange, ready, reach }: Screen): Promise<void> {
  await arrange?.(page)
  await page.goto(path)
  await expect(ready(page)).toBeVisible()
  await reach?.(page)
}
