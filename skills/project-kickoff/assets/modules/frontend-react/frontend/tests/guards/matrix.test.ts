// The browser tests run at the sizes and in the browsers of the plan, and the checks call the projects by names that
// exist: a project that nobody has would be a check that runs nothing.
import { existsSync, globSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { BROWSERS, EVERYDAY, matrixFrom, projectsOf, type Size, SIZES, testsAt } from '../../e2e/helpers/matrix'
import settings from '../../playwright.config'

const delivery = resolve(import.meta.dirname, '../../../research/delivery')
const names: string[] = projectsOf({ browsers: BROWSERS, sizes: SIZES }).map(({ name }) => name)

describe("the project's own matrix", () => {
  it('has the project that the slices use, at a size where every test runs', () => {
    expect(names).toContain(EVERYDAY)
    expect(SIZES.find(({ name }) => EVERYDAY.endsWith(`-${name}`))?.tests).toBe('all')
  })

  it('has every project that a step names', () => {
    const used = globSync('steps/*.json', { cwd: delivery }).flatMap((file) => {
      const { steps = [] }: { steps?: { browsers?: { slice?: string[]; full?: string[] } }[] } = JSON.parse(
        readFileSync(resolve(delivery, file), 'utf8'),
      )
      return steps.flatMap(({ browsers }) => [...(browsers?.slice ?? []), ...(browsers?.full ?? [])])
    })
    expect(used.filter((name) => !name.includes('*') && !names.includes(name))).toEqual([])
  })
})

// Without it Firefox stands still for seconds on Windows, soon after each start, and any test can run out of time.
it('starts every Firefox so that it cannot write its startup cache, and changes nothing else for it', () => {
  const all = settings.projects ?? []
  expect(all.map(({ name }) => name)).toEqual(names)
  for (const { name, use } of all) {
    const env = use?.launchOptions?.env
    if (!name?.startsWith('firefox-')) {
      expect(env, name).toBeUndefined()
      continue
    }
    const { MOZ_STARTUP_CACHE: file = '', ...rest } = env ?? {}
    expect(isAbsolute(file), name).toBe(true)
    expect(existsSync(dirname(file)), name).toBe(false)
    expect(rest).toEqual({ ...process.env })
  }
})

describe('the tests at a size', () => {
  const size = (tests: Size['tests'], touch = false): Size => ({ name: 'a', width: 800, height: 600, touch, tests })
  const runs = (line: string, at: Size) => {
    const { grep, grepInvert } = testsAt(at)
    return (grep?.test(line) ?? true) && !grepInvert.test(line)
  }

  it('are all of them, or those that a width can break', () => {
    const line = 'webkit-a items.spec.ts the list keeps its order'
    expect(runs(line, size('all'))).toBe(true)
    expect(runs(line, size('layout'))).toBe(false)
    for (const other of [
      `${line} @sizes`,
      `${line} @a11y`,
      'webkit-a layout.spec.ts x',
      'webkit-a milestones\\M1.spec.ts x',
    ])
      expect(runs(other, size('layout')), other).toBe(true)
    expect(runs(`${line} @sizes-old`, size('layout'))).toBe(false)
  })

  it('leave out what needs a mouse where people use fingers, and the other way round', () => {
    expect(runs('a drag @mouse', size('all', true))).toBe(false)
    expect(runs('a drag @mouse', size('all'))).toBe(true)
    expect(runs('a swipe @touch', size('all', true))).toBe(true)
    expect(runs('a swipe @touch', size('all'))).toBe(false)
  })
})

describe('a matrix with a mistake', () => {
  const phone = { name: 'phone', width: 360, height: 740, touch: true, tests: 'all' }
  const good = { browsers: ['chromium'], viewports: [phone] }

  it.each([
    ['nothing at all', undefined, /browsers is empty; viewports is empty/],
    ['a browser nobody has', { ...good, browsers: ['chrome'] }, /"chrome" is none of/],
    ['a size without a height', { ...good, viewports: [{ ...phone, height: undefined }] }, /needs name, width, height/],
    ['a word that is misspelt', { ...good, viewports: [{ ...phone, tests: 'al' }] }, /needs name/],
    ['one size twice', { ...good, viewports: [phone, phone] }, /phone is there twice/],
  ])('stops the run: %s', (_, matrix, message) => {
    expect(() => matrixFrom(matrix)).toThrow(message)
  })

  it('and a good one passes', () => {
    expect(matrixFrom(good)).toEqual({ browsers: ['chromium'], sizes: [phone] })
  })
})
