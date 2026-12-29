import { describe, expect, it } from 'vitest'

import { entriesOf, ownScreens, type Reached } from '../../e2e/helpers/own-screens'

const entry = (name: string, page: string, more = '') =>
  `  {\n    name: '${name}',\n    path: '/x',\n    page: '${page}',\n${more}    ready: (page) => page.getByRole('main'),\n  },\n`
const list = (...entries: string[]) => `export const SCREENS: readonly Screen[] = [\n${entries.join('')}]\n`
const team = entry('Team', 'src/pages/TeamPage.tsx')
const people = entry('Team, its people', 'src/pages/TeamPage.tsx')
const home = entry('Home', 'src/pages/HomePage.tsx')
const source = list(home, team, people)

const screens = [
  { name: 'Home', page: 'src/pages/HomePage.tsx' },
  { name: 'Team', page: 'src/pages/TeamPage.tsx' },
  { name: 'Team, its people', page: 'src/pages/TeamPage.tsx' },
]
const usesList = (spec: string) => spec.endsWith('layout.spec.ts')
/** The names of the screens that a slice with these changes looks at. */
const own = (
  changes: Reached['changes'],
  { whole = [], text = source, all = screens }: Partial<{ whole: string[]; text: string; all: typeof screens }> = {},
) => ownScreens(all, { whole, changes }, { source: text, usesList }).map(({ name }) => name)
const every = ['Home', 'Team', 'Team, its people']
const LIST = 'frontend/e2e/screens.ts'
const reachesHome = {
  path: 'frontend/src/lib/day.ts',
  reaches: ['frontend/src/lib/day.ts', 'frontend/src/pages/HomePage.tsx'],
}

describe('the screens of a slice', () => {
  it('are those whose page uses what changed', () => {
    expect(own([reachesHome])).toEqual(['Home'])
    expect(own([{ path: 'frontend/src/pages/TeamPage.tsx', reaches: ['frontend/src/pages/TeamPage.tsx'] }])).toEqual([
      'Team',
      'Team, its people',
    ])
  })

  it('are also those whose entry in the list is new or another', () => {
    const more = "    frame: 'signed in',\n"
    expect(own([{ path: LIST, was: list(home, team), reaches: ['frontend/e2e/layout.spec.ts'] }])).toEqual([
      'Team, its people',
    ])
    expect(
      own([{ path: LIST, was: list(home, entry('Team', 'src/pages/TeamPage.tsx', more), people), reaches: [] }]),
    ).toEqual(['Team'])
    expect(own([{ path: LIST, was: source.replaceAll('\n', '\r\n').replace('Home', 'Start'), reaches: [] }])).toEqual([
      'Home',
    ])
  })

  it('are all of them in doubt', () => {
    expect(own([{ path: 'frontend/src/index.css', reaches: null }])).toEqual(every)
    expect(
      own([
        reachesHome,
        {
          path: 'frontend/e2e/helpers/layout.ts',
          reaches: ['frontend/e2e/helpers/layout.ts', 'frontend/e2e/layout.spec.ts'],
        },
      ]),
    ).toEqual(every)
    expect(
      own([
        {
          path: 'frontend/src/lib/words.ts',
          reaches: ['frontend/e2e/layout.spec.ts', 'frontend/src/pages/HomePage.tsx'],
        },
      ]),
    ).toEqual(every)
    expect(own([{ path: LIST, was: `${source}\nconst one = 1\n`, reaches: [] }])).toEqual(every)
    expect(own([{ path: LIST, was: null, reaches: ['frontend/e2e/layout.spec.ts'] }]), 'a list that is new').toEqual(
      every,
    )
    expect(
      own([{ path: 'frontend/src/lib/unused.ts', reaches: ['frontend/src/lib/unused.ts'] }]),
      'it reaches no page',
    ).toEqual(every)
    expect(own([reachesHome], { whole: ['frontend/e2e/layout.spec.ts'] }), 'the spec was named, or was red').toEqual(
      every,
    )
    expect(ownScreens(screens, null, { source, usesList })).toBe(screens)
  })

  it('leave a feature’s own spec out of the question', () => {
    const change = { ...reachesHome, reaches: [...reachesHome.reaches, 'frontend/e2e/home.spec.ts'] }
    expect(own([change], { whole: ['frontend/e2e/home.spec.ts'] })).toEqual(['Home'])
  })

  it('have a page each, or are always looked at', () => {
    const all = [...screens, { name: 'No page' }] as typeof screens
    expect(own([reachesHome], { all })).toEqual(['Home', 'No page'])
  })
})

it('an entry that is built by a function stays among the text around', () => {
  const built = "  signedIn('Bills', '/bills'),\n"
  expect([...entriesOf(list(home, built)).entries.keys()]).toEqual(['Home'])
  expect(entriesOf(list(home, built)).around).toContain(built)
})
