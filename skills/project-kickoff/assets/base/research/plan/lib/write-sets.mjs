// Write sets: do two of them touch the same files? Used to decide which slices may run together.
// A path is a folder, a file or a pattern with * and **: `src/features/team/**`. `settings` is the
// `plan` part of delivery.config.json with its defaults (loadConfig in plan.mjs).

const segments = (path) =>
  path
    .replace(/^\.\//, '')
    .split('/')
    .filter(Boolean)

const hasWildcard = (segment) => segment.includes('*')

const matches = (pattern, name) =>
  new RegExp(
    `^${pattern
      .split('*')
      .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*')}$`,
    'i', // two of the three systems people work on do not tell case apart in file names
  ).test(name)

function sameSegment(a, b) {
  if (hasWildcard(a) && hasWildcard(b)) return true // cannot be ruled out, so it counts as the same
  if (hasWildcard(a)) return matches(a, b)
  if (hasWildcard(b)) return matches(b, a)
  return a.toLowerCase() === b.toLowerCase()
}

function meet(a, b) {
  if (!a.length && !b.length) return true
  if (a[0] === '**') return meet(a.slice(1), b) || (b.length > 0 && meet(a, b.slice(1)))
  if (b[0] === '**') return meet(b, a)
  if (!a.length || !b.length) return false
  return sameSegment(a[0], b[0]) && meet(a.slice(1), b.slice(1))
}

/** True when a file could match both paths. A path without a wildcard also stands for its contents. */
export function pathsMeet(a, b) {
  const whole = (path) => {
    const parts = segments(path)
    return parts.at(-1) === '**' ? parts : [...parts, '**']
  }
  return meet(whole(a), whole(b))
}

const has = (list, name) => list.some((item) => item.toLowerCase() === name.toLowerCase())

const addsMigration = (writeSet, { migrationFolders }) =>
  writeSet.some((path) => segments(path).some((segment) => has(migrationFolders, segment)))

/** The first pair of paths two write sets share, or null. Records that only grow do not count. */
export function sharedPath(first, second, { appendOnly }) {
  for (const a of first) {
    if (has(appendOnly, a)) continue
    for (const b of second) if (!has(appendOnly, b) && pathsMeet(a, b)) return { a, b }
  }
  return null
}

/** The paths of the first write set that the second one can touch too. Records that only grow do not count. */
export const overlaps = (first, second, settings) => first.filter((path) => sharedPath([path], second, settings))

/** Why a slice cannot run beside another one, or null when it can. */
export function conflict(slice, other, settings) {
  if (slice.sharedCode) return `changes code most of the product uses, so it runs alone (not beside ${other.id})`
  if (other.sharedCode) return `${other.id} changes code most of the product uses and runs alone`
  if (!slice.writeSet?.length || !other.writeSet?.length)
    return `the write set of ${slice.writeSet?.length ? other.id : slice.id} is empty, so nobody can say what they share`
  if (addsMigration(slice.writeSet, settings) && addsMigration(other.writeSet, settings))
    return `adds a database migration, and so does ${other.id}`
  const shared = sharedPath(slice.writeSet, other.writeSet, settings)
  return shared ? `writes ${shared.a}, which ${other.id} writes too` : null
}

/** The paths without the ones another path covers: `src/**` covers `src/one/a.ts`. */
export function withoutCovered(paths) {
  const all = [...new Set(paths)].map((path) => ({ path, stem: segments(path.replace(/\/\*\*$/, '')) }))
  const covers = (a, b) => !a.stem.some(hasWildcard) && a.stem.every((segment, i) => segment === b.stem[i])
  return all
    .filter((b, i) => !all.some((a, j) => i !== j && covers(a, b) && (!covers(b, a) || j < i)))
    .map(({ path }) => path)
}

/** What is wrong with a write set's path, or null. */
export function pathProblem(path) {
  if (typeof path !== 'string' || !path.trim()) return 'an empty path'
  if (path.includes('\\')) return `${path}: use forward slashes`
  if (/^([a-z]:|\/|~)/i.test(path)) return `${path}: paths start at the repository's root`
  if (/^!|[{}?]/.test(path)) return `${path}: only * and ** are patterns here; write one path for each case`
  if (/\s/.test(path)) return `${path}: a path has no spaces`
  if (segments(path).includes('..')) return `${path}: leaves the repository`
  if (segments(path)[0] === '**' || path === '*' || path === '.') return `${path}: names the whole repository`
  return null
}
