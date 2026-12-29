// The list of screens (e2e/screens.ts) is all that the layout, accessibility and header checks look at. So a new address
// that nobody added to it has to fail here.
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { addressesIn, listProblem, uncheckedAddresses } from '../../e2e/helpers/screen-list'
import { NOT_SCREENS, SCREENS } from '../../e2e/screens'

const routes = resolve(import.meta.dirname, '../../src/lib/routes.ts')

it('the list opens every address of the app', ({ skip }) => {
  if (!existsSync(routes)) skip('there is no src/lib/routes.ts yet')
  const addresses = addressesIn(readFileSync(routes, 'utf8'))
  expect(addresses, 'src/lib/routes.ts holds no address that could be read').not.toEqual([])
  expect(uncheckedAddresses(addresses, SCREENS, NOT_SCREENS), 'add them to e2e/screens.ts').toEqual([])
})

it('every page of the list is a file', () => {
  const pages = SCREENS.flatMap(({ page }) => page ?? [])
  const gone = pages.filter((page) => !existsSync(resolve(import.meta.dirname, '../..', page)))
  expect(gone, 'a slice would never open these screens: correct "page" in e2e/screens.ts').toEqual([])
})

describe('a list that is not filled in', () => {
  const one = { name: 'Sign in', path: '/sign-in', frame: 'before the sign-in' }

  it.each([
    ['nothing in it', [], '', /the list is empty/],
    ['the marker', [one], `// [[${'FILL'}: the screens]]`, /still has its marker/],
    ['no frame', [{ name: 'Sign in', path: '/sign-in' }], '', /No screen .* has a "frame"/],
    ['one name twice', [one, { ...one, path: '/' }], '', /Two screens .* are called "Sign in"/],
  ])('says so: %s', (_, screens, source, says) => {
    expect(listProblem(screens, source)).toMatch(says)
  })

  it('and a good one says nothing', () => {
    expect(listProblem([one, { name: 'Sign in, wrong password', path: '/sign-in' }], '// the screens')).toBeNull()
  })
})

describe('the addresses of the app', () => {
  it('are read from routes.ts, each once', () => {
    const source = `export const routes = { home: '/', team: "/teams/:teamId", again: \`/\`, label: 'and/or' }`
    expect(addressesIn(source)).toEqual(['/', '/teams/:teamId'])
  })

  it.each([
    ['/', '/', true],
    ['/', '/teams', false],
    ['/teams/:teamId', '/teams/7?tab=people', true],
    ['/teams/:teamId', '/teams', false],
    ['/teams/:teamId', '/teams/7/people', false],
    ['/files/*', '/files/a/b', true],
    ['/teams/:teamId?', '/teams', true],
    ['/a.b', '/axb', false],
  ])('%s is opened by %s: %s', (address, path, isOpened) => {
    expect(uncheckedAddresses([address], [{ name: 'One', path }], {})).toEqual(isOpened ? [] : [address])
  })

  it('may be excused with a reason, not without one', () => {
    expect(uncheckedAddresses(['/callback'], [], { '/callback': 'It is left at once.' })).toEqual([])
    expect(uncheckedAddresses(['/callback'], [], { '/callback': ' ' })).toEqual(['/callback'])
  })
})
