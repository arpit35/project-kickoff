// Which file uses which, read from the import lines of JavaScript, TypeScript and Python. Good enough to choose
// tests by; the type check and the milestone's full run catch what it misses. Another language: use `areas`.
import { posix } from 'node:path'

const CODE = /\.(?:[cm]?[jt]sx?|vue|svelte|py)$/
const JS_IMPORT = [
  /(?:^|[\s;}])(?:import|export)\s+(?!type\s)(?:[^'"`;]*?\sfrom\s*)?(['"])([^'"\n]+)\1/g,
  /\b(?:import|require)\(\s*(['"`])([^'"`\n]+)\1/g,
]
const JS_ENDINGS = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte', '/index.ts', '/index.tsx', '/index.js']

const jsImports = (text) => {
  const code = text.replace(/^\s*(?:\/\/|\/?\*).*$/gm, '')
  return JS_IMPORT.flatMap((r) => [...code.matchAll(r)].map((m) => m[2].replace(/\?.*$/, '')))
}

/** The file that a script names in an import, `[]` for a package. */
export function resolveJs(from, wanted, { has, aliases }) {
  const [alias] = Object.keys(aliases).filter((a) => wanted.startsWith(a)).sort((a, b) => b.length - a.length)
  let base = null
  if (alias) base = posix.normalize(aliases[alias] + wanted.slice(alias.length))
  else if (/^\.\.?(?:\/|$)/.test(wanted)) base = posix.join(posix.dirname(from), wanted)
  if (!base) return []
  // TypeScript may name the .js file that a .ts file becomes.
  const bare = base.replace(/\.(m|c)?js$/, '')
  const tries = [...JS_ENDINGS.map((e) => base + e), ...['.ts', '.tsx', '.mts', '.cts'].map((e) => bare + e)]
  return tries.filter(has).slice(0, 1)
}

/** The modules a Python text imports: `[{ dots, module, names }]`. */
export function pythonImports(text) {
  const found = []
  for (const m of text.matchAll(/^[ \t]*from[ \t]+(\.*)([\w.]*)[ \t]+import[ \t]+(\([^)]*\)|[^\n#]+)/gm)) {
    const names = m[3].replace(/[()\\]/g, ' ').replace(/#.*$/gm, '').split(',').map((n) => n.trim().split(/\s+/)[0])
    found.push({ dots: m[1].length, module: m[2], names: names.filter(Boolean) })
  }
  for (const m of text.matchAll(/^[ \t]*import[ \t]+([^\n#]+)/gm))
    for (const part of m[1].split(',')) found.push({ dots: 0, module: part.trim().split(/\s+/)[0], names: [] })
  return found
}

/**
 * The files behind a Python import; without `names` those of the module itself. Python looks in the folder of the script
 * that was started, and pytest in that of the test, before it looks anywhere else. So a test gets its neighbour. For another
 * file nobody knows here which of two modules of one name it gets: then both count.
 */
export function resolvePython(from, { dots, module, names }, { has, pythonRoots }) {
  const inner = module.split('.').filter(Boolean).join('/')
  const own = posix.dirname(from)
  const isPackage = has(posix.join(own, '__init__.py'))
  const isFirst = dots || (!isPackage && (PY_TEST.test(from) || posix.basename(from) === 'conftest.py'))
  const roots = dots ? [posix.join(own, '../'.repeat(dots - 1))] : [...(isPackage ? [] : [own]), ...pythonRoots]
  const files = (base) => [`${base}.py`, `${base}/__init__.py`].map((p) => posix.normalize(p)).filter(has)
  const all = roots.map((root) => {
    const base = posix.normalize(posix.join(root || '.', inner))
    // `from package import module` names a file of its own; the package's __init__ is used too.
    return [...files(base), ...names.flatMap((n) => (n === '*' ? [] : files(posix.join(base, n))))].filter((path) => path !== from)
  })
  if (isFirst && all[0]?.length) return all[0]
  return [...new Set(all.flat())]
}

/** A test file by pytest's own names. */
export const PY_TEST = /(?:^|\/)(?:test_[^/]*|[^/]*_test)\.py$/
/** pytest gives each test the `conftest.py` of its folder and of those above it, without an import that could be read. */
const conftestsOf = (file, has) =>
  PY_TEST.test(file) ? file.split('/').slice(0, -1).reduce((list, part) => [...list, `${list.at(-1)}${part}/`], ['']).map((f) => `${f}conftest.py`).filter(has) : []

/**
 * `{ uses, users }`: for each code file the files it imports, and the files that import it. `settingsOf(file)` gives
 * the aliases and Python roots of the part a file belongs to, when they differ from part to part. `paths` are all files
 * that code can import: a table in JSON or a picture is no code, and still somebody uses it.
 */
export function importGraph(files, { read, aliases = {}, pythonRoots = [''], settingsOf = () => ({}), paths = new Set(files) }) {
  const has = (p) => paths.has(p)
  const settingsFor = (file) => ({ has, aliases, pythonRoots, ...settingsOf(file) })
  const uses = new Map()
  const users = new Map()
  for (const file of files) {
    if (!CODE.test(file)) continue
    const text = read(file)
    if (text === null) continue
    const own = settingsFor(file)
    const found = file.endsWith('.py')
      ? [...pythonImports(text).flatMap((i) => resolvePython(file, i, own)), ...conftestsOf(file, has)]
      : jsImports(text).flatMap((i) => resolveJs(file, i, own))
    for (const to of new Set(found)) {
      if (to === file) continue
      uses.set(file, (uses.get(file) ?? new Set()).add(to))
      users.set(to, (users.get(to) ?? new Set()).add(file))
    }
  }
  return { uses, users, settingsFor }
}

/** An index file: it hands on what it imports. */
const PASSES_ON = /(?:^|\/)(?:index\.[jt]sx?|__init__\.py)$/

/** The files that import a file themselves, or through an index file that passes it on. */
export function directUsers({ users }, file) {
  const found = new Set()
  const seen = new Set()
  const walk = (of) => {
    if (seen.has(of)) return
    seen.add(of)
    for (const user of users.get(of) ?? []) {
      if (PASSES_ON.test(user)) walk(user)
      else found.add(user)
    }
  }
  walk(file)
  return found
}

/** Everything that reaches one of `targets` through imports, the targets themselves included. */
export function usersOfAny({ users }, targets) {
  const seen = new Set(targets)
  const queue = [...targets]
  while (queue.length)
    for (const user of users.get(queue.pop()) ?? []) {
      if (seen.has(user)) continue
      seen.add(user)
      queue.push(user)
    }
  return seen
}
