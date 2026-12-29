// Why the first load grew: the modules that are new or larger in it since a committed record, and what imports them.
// The build says which modules each of its files holds and who imports each one: { files: { file: { module: bytes } },
// importers: { module: [modules] } }, with the path of an own module and the name alone of a package.

const NAMED = 3
const kB = (bytes) => Math.round(bytes / 100) / 10
const some = (names) => `${names.slice(0, NAMED).join(', ')}${names.length > NAMED ? ` and ${names.length - NAMED} more` : ''}`

/** The modules in these built files, with their size in kB before packing. */
export function modulesIn(built, files) {
  const sizes = {}
  for (const file of files) for (const [name, bytes] of Object.entries(built.files[file] ?? {})) sizes[name] = (sizes[name] ?? 0) + bytes
  return Object.fromEntries(Object.keys(sizes).sort().map((name) => [name, kB(sizes[name])]))
}

/** What made it grow, a line each, largest first. A new module stands with all that only came along with it. */
export function whyItGrew({ importers }, now, before) {
  const added = new Set(Object.keys(now).filter((name) => !(name in before)))
  const byOf = (name) => (importers[name] ?? []).filter((by) => by !== name)
  const broughtBy = (name, found = new Set([name])) => {
    for (const next of added) if (!found.has(next) && byOf(next).includes(name)) broughtBy(next, found.add(next))
    return found
  }
  const causes = [...added].filter((name) => !byOf(name).length || byOf(name).some((by) => !added.has(by))).map((name) => {
    const all = [...broughtBy(name)]
    const [largest] = all.slice(1).sort((a, b) => now[b] - now[a]) // often a package behind a few lines of our own
    // What stands in the first load itself is why it is there; the others come after it.
    const by = byOf(name).filter((other) => !added.has(other)).sort((a, b) => (b in now) - (a in now))
    return { more: all.reduce((sum, one) => sum + now[one], 0), line: `${name}${largest ? ` with ${all.length - 1} module(s) that it brings, the largest ${largest} with ${now[largest]} kB` : ''}${by.length ? `, imported by ${some(by)}` : ''}` }
  })
  const larger = Object.keys(now).filter((name) => now[name] - before[name] >= 0.5).map((name) => ({ more: now[name] - before[name], line: `${name}, which had ${before[name]} kB` }))
  return [...causes, ...larger].sort((a, b) => b.more - a.more).map(({ more, line }) => `+ ${Math.round(more * 10) / 10} kB ${line}`)
}
