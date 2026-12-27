// What is wrong with the list in ../screens.ts. Plain functions: tests/guards/e2e-screens.test.ts proves them, and holds the
// list to the app's addresses.

type Entry = { name: string; path: string; frame?: string; reach?: unknown }

/** Why nothing can be checked yet, in one sentence, or null. `source` is the text of screens.ts. */
export function listProblem(screens: readonly Entry[], source: string): string | null {
  const todo = 'Put every screen of the app into SCREENS in e2e/screens.ts'
  if (screens.length === 0) return `No screen is checked: the list is empty. ${todo}.`
  if (source.includes('[[' + 'FILL:'))
    return `The list of screens still has its marker. ${todo}, then delete the marker.`
  const names = screens.map(({ name }) => name)
  const twice = names.find((name, i) => name.trim() === '' || names.indexOf(name) !== i)
  if (twice !== undefined) return `Two screens in e2e/screens.ts are called "${twice}". Each needs a name of its own.`
  return screens.some(({ frame }) => frame !== undefined)
    ? null
    : 'No screen in e2e/screens.ts has a "frame", so nobody walks through the app with the keyboard. Give it to one screen of each frame.'
}

/** The addresses that the text of routes.ts holds: every string that begins with a slash. */
export const addressesIn = (source: string): string[] => [
  ...new Set([...source.matchAll(/(["'`])(\/[^"'`\s]*)\1/g)].flatMap(([, , address]) => address ?? [])),
]

/** `/teams/:teamId` as a pattern for `/teams/7`. A star or an optional part takes what is there. */
const patternOf = (address: string) => {
  const parts = address.split('/').filter((part) => part !== '')
  const one = (part: string) => {
    if (part === '*') return '(?:/.*)?'
    const text = part.startsWith(':') ? '[^/]+' : part.replace(/\?$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return part.endsWith('?') ? `(?:/${text})?` : `/${text}`
  }
  return new RegExp(`^${parts.map(one).join('')}/?$`)
}

/** The addresses of the app that no screen of the list opens, and that nobody excused. */
export function uncheckedAddresses(
  addresses: readonly string[],
  screens: readonly Entry[],
  excused: Readonly<Record<string, string>>,
): string[] {
  const opened = screens.map(({ path }) => path.replace(/[?#].*$/, ''))
  return addresses.filter((address) => {
    if ((excused[address] ?? '').trim() !== '') return false
    const pattern = patternOf(address)
    return !opened.some((path) => pattern.test(path))
  })
}
