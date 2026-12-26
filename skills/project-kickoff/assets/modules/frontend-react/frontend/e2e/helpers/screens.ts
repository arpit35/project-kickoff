import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import type { Page } from '@playwright/test'

import { type Screen, SCREENS } from '../screens'
import { listProblem } from './screen-list'
import { expect, test } from './test'

const problem = listProblem(SCREENS, readFileSync(resolve(import.meta.dirname, '../screens.ts'), 'utf8'))

/**
 * Declares tests for every screen of the list. As long as the list is empty or has its marker there is one test instead,
 * which fails and says what to do: a check that looked at no screen must not be green.
 */
export function eachScreen(declare: (screen: Screen) => void, screens = SCREENS): void {
  if (problem === null) screens.forEach(declare)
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
