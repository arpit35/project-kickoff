// Which screens a slice looks at in the specs that open all of them: those whose page uses what changed, and those whose
// entry in screens.ts is new or another. verify.mjs writes what a change reaches into a file and names it in E2E_REACHED.
// In doubt, at a milestone, in CI and by hand it is every screen. Plain functions, held by tests/unit/own-screens.test.ts.

const E2E = 'frontend/e2e/'
const LIST = `${E2E}screens.ts`

export type Reached = {
  /** The test files of which all counts: changed, named by hand, or red before. */
  whole: string[]
  /** `reaches`: the files that a changed file concerns, or null when nobody can say. `was`: its text before. */
  changes: { path: string; was?: string | null; reaches: string[] | null }[]
}

/** The entries of screens.ts by their names, as Prettier lays them out, and all that stands around them. */
export function entriesOf(source: string): { entries: Map<string, string>; around: string } {
  const entries = new Map<string, string>()
  const entry = /^ {2}\{\n {4}name: (['"`])(.+)\1,\n[\s\S]*?^ {2}\},\n/gm
  const around = source.replaceAll('\r', '').replace(entry, (text, _quote, name: string) => {
    entries.set(name, text)
    return ''
  })
  return { entries, around }
}

type Asked = {
  /** The text of screens.ts. */
  source: string
  /** Whether a spec goes through the list of screens. */
  usesList: (spec: string) => boolean
}

/** The screens of a slice, or all of them. `page` is a path from frontend/; a screen without one counts always. */
export function ownScreens<S extends { name: string; page?: string }>(
  screens: readonly S[],
  reached: Reached | null,
  { source, usesList }: Asked,
): readonly S[] {
  if (reached === null || reached.whole.some(usesList)) return screens
  const names = new Set<string>()
  const files = new Set<string>()
  // A helper of these specs concerns every screen, and so does a file that one of them imports.
  const isOurs = (file: string) => file.startsWith(E2E) && (!file.endsWith('.spec.ts') || usesList(file))
  for (const { path, was, reaches } of reached.changes) {
    if (path === LIST && typeof was === 'string') {
      const [old, now] = [entriesOf(was), entriesOf(source)]
      if (old.around !== now.around) return screens
      for (const [name, text] of now.entries) if (old.entries.get(name) !== text) names.add(name)
    } else if (reaches === null || reaches.some(isOurs)) return screens
    else for (const file of reaches) files.add(file)
  }
  const own = screens.filter(({ name, page }) => names.has(name) || page === undefined || files.has(`frontend/${page}`))
  return own.length > 0 ? own : screens
}
