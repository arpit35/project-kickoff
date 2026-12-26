// Every browser test takes `test` from e2e/helpers/test.ts. One that takes it from Playwright runs too, and nobody notices
// that it is blind to refused scripts, uncaught errors and calls that the API does not have.
import { globSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const e2e = resolve(import.meta.dirname, '../../e2e')

/** What is wrong with the imports of a spec, or null. */
function problemOf(source: string): string | null {
  const imports = [...source.matchAll(/^import\s+(type\s+)?([^'"]*?)\s*from\s*['"]([^'"]+)['"]/gm)].map(
    ([, type, names = '', from = '']) => ({
      from,
      values: type
        ? []
        : names
            .replace(/[{}]/g, '')
            .split(',')
            .map((name) => name.trim())
            .filter((name) => name !== '' && !name.startsWith('type ')),
    }),
  )
  const past = imports.find(({ from, values }) => /^@?playwright/.test(from) && values.length > 0)
  if (past) return `takes ${past.values.join(', ')} from ${past.from}`
  const hasIt = imports.some(
    ({ from, values }) => /^\.{1,2}\/(.*\/)?helpers\/test$/.test(from) && values.includes('test'),
  )
  return hasIt ? null : 'does not take `test` from helpers/test'
}

// The pictures of a spec lie in a folder with the name of its file.
const specs = globSync('**/*.spec.ts', { cwd: e2e, exclude: ['__screenshots__/**'] })

it('there are browser tests to look at', () => {
  expect(specs).not.toEqual([])
})

it.each(specs)('%s takes `test` from the fixture', (file) => {
  expect(problemOf(readFileSync(resolve(e2e, file), 'utf8'))).toBeNull()
})

describe('the guard itself', () => {
  it.each([
    ['test from Playwright', `import { expect, test } from '@playwright/test'`],
    [
      'test under another name',
      `import { test as base } from '@playwright/test'\nimport { test } from './helpers/test'`,
    ],
    [
      'a value among types',
      `import { type Page, expect } from "@playwright/test"\nimport { test } from './helpers/test'`,
    ],
    ['the same package by its other name', `import { test } from 'playwright/test'`],
    ['no test at all', `import { openScreen } from './helpers/screens'`],
  ])('refuses %s', (_, source) => {
    expect(problemOf(source)).not.toBeNull()
  })

  it.each([
    [
      'types from Playwright',
      `import type { Page } from '@playwright/test'\n\nimport { expect, test } from './helpers/test'`,
    ],
    [
      'one folder further down',
      `import { type Page } from '@playwright/test'\nimport {\n  expect,\n  test,\n} from '../helpers/test'`,
    ],
  ])('lets pass %s', (_, source) => {
    expect(problemOf(source)).toBeNull()
  })
})
