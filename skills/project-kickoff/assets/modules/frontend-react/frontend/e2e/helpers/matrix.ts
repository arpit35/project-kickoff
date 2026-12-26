// Where the browser tests run: each browser at each screen size of `plan.testMatrix` in
// research/delivery/delivery.config.json. That is the only list. playwright.config.ts makes its projects from this file,
// and a test that visits every size asks it for them. It knows nothing of Playwright, so an ordinary test can hold it
// (tests/guards/matrix.test.ts).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ENGINES = ['chromium', 'firefox', 'webkit'] as const
export type Browser = (typeof ENGINES)[number]

export type Size = {
  name: string
  width: number
  height: number
  /** A screen people touch. It takes a phone or a tablet of that browser, not only a narrow window. */
  touch: boolean
  /** `all`: every browser test. `layout`: the ones that a width can break, see `testsAt`. */
  tests: 'all' | 'layout'
}
export type Matrix = { browsers: readonly Browser[]; sizes: readonly Size[] }
export type ProjectName = `${Browser}-${string}`
export type Cell = { name: ProjectName; browser: Browser; size: Size }

/** On a test whose screen changes its layout with the width: it runs at every size. */
export const SIZE_TAG = '@sizes'
/** On a test of accessibility: at every size too, because a phone shows other controls. */
export const A11Y_TAG = '@a11y'
/** On a test that needs a mouse (dragging, hover), or a finger: it runs at no size of the other kind. */
export const MOUSE_TAG = '@mouse'
export const TOUCH_TAG = '@touch'
/** The project that runs when nobody names one. The slices use it: steps/frontend-react.json names it too. */
export const EVERYDAY = 'chromium-desktop'

export const projectName = (browser: Browser, size: string): ProjectName => `${browser}-${size}`

/** One project for each browser at each size. */
export const projectsOf = ({ browsers, sizes }: Matrix): Cell[] =>
  browsers.flatMap((browser) => sizes.map((size) => ({ name: projectName(browser, size.name), browser, size })))

/** An end that keeps `@sizes` from being found in `@sizes-old`. */
const tagged = (...tags: string[]) => `(?:${tags.join('|')})(?![\\w-])`

/**
 * Which tests run at a size, as Playwright's `grep` and `grepInvert`. Both look at one line: project, file, titles, tags.
 * With `tests: "layout"` these are the milestones' scenarios, layout.spec.ts, and what carries SIZE_TAG or A11Y_TAG.
 */
export function testsAt({ tests, touch }: Size): { grep?: RegExp; grepInvert: RegExp } {
  const grepInvert = new RegExp(tagged(touch ? MOUSE_TAG : TOUCH_TAG))
  if (tests === 'all') return { grepInvert }
  // Playwright writes a file as the system does, on Windows with a backslash.
  const files = '(?:^|[ \\\\/])(?:milestones[\\\\/]|layout\\.spec\\.ts)'
  return { grep: new RegExp(`${files}|${tagged(SIZE_TAG, A11Y_TAG)}`), grepInvert }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isBrowser = (value: unknown): value is Browser => ENGINES.some((engine) => engine === value)
const isLength = (value: unknown): value is number => Number.isInteger(value) && Number(value) > 0

/** The matrix in the settings' own words, checked: a size that is misspelt must stop the run, never shorten it. */
export function matrixFrom(testMatrix: unknown): Matrix {
  const { browsers, viewports } = isObject(testMatrix) ? testMatrix : {}
  const problems: string[] = []
  const list = (value: unknown, name: string): unknown[] => {
    if (Array.isArray(value) && value.length > 0) return value
    problems.push(`${name} is empty`)
    return []
  }
  const engines = list(browsers, 'browsers').filter((browser): browser is Browser => {
    if (isBrowser(browser)) return true
    problems.push(`${JSON.stringify(browser)} is none of ${ENGINES.join(', ')}`)
    return false
  })
  const sizes = list(viewports, 'viewports').flatMap((viewport): Size[] => {
    const { name, width, height, touch, tests } = isObject(viewport) ? viewport : {}
    const isNamed = typeof name === 'string' && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)
    const isWhole = isLength(width) && isLength(height) && typeof touch === 'boolean'
    if (isNamed && isWhole && (tests === 'all' || tests === 'layout')) return [{ name, width, height, touch, tests }]
    problems.push(
      `${JSON.stringify(viewport)} needs name, width, height, touch (true or false) and tests (all or layout)`,
    )
    return []
  })
  const names = [...engines, ...sizes.map(({ name }) => name)]
  for (const name of new Set(names.filter((one, i) => names.indexOf(one) !== i)))
    problems.push(`${name} is there twice`)
  if (problems.length > 0) throw new Error(`plan.testMatrix in delivery.config.json: ${problems.join('; ')}`)
  return { browsers: engines, sizes }
}

const SETTINGS = resolve(import.meta.dirname, '../../../research/delivery/delivery.config.json')

/** The project's own matrix. The one function here that reads a file. */
export function readMatrix(file = SETTINGS): Matrix {
  const settings: unknown = JSON.parse(readFileSync(file, 'utf8'))
  const plan = isObject(settings) ? settings.plan : undefined
  return matrixFrom(isObject(plan) ? plan.testMatrix : undefined)
}

export const { browsers: BROWSERS, sizes: SIZES } = readMatrix()
