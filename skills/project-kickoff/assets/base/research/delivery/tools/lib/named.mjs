// Who uses the part of a file that changed: from the names whose statements differ (parts.mjs), through the files that
// take them, to the tests. It narrows what the import graph gives and never adds to it.
//
// In doubt a file is followed whole, by its imports, as if nobody had looked at names: when it cannot be split; when the
// change is in something that runs as the file is loaded, or a changed name is used there; when nobody is seen to use a
// changed name. A file between that uses one as it is loaded, or is imported for what loading it does, concerns whoever
// loads that file: those are told apart (`loose`), because in a big program nearly everything loads nearly everything.
import { posix } from 'node:path'

import { PY_TEST, resolveJs, resolvePython, usersOfAny } from './imports.mjs'
import { split, wordsOf } from './parts.mjs'

/** Methods that give something new and leave what they are called on as it is. */
const HARMLESS = new Set(
  ('map filter flatMap flat join slice concat includes some every find findIndex reduce toSorted toReversed split trim replace replaceAll toString keys values entries items get has indexOf at ' +
    'startsWith endsWith startswith endswith padStart padEnd toLowerCase toUpperCase lower upper format strip extend omit pick partial optional nullable nullish default describe union copy').split(' '),
)
const isConftest = (file) => posix.basename(file) === 'conftest.py'
/** Files that hand on what they import, without a word of their own about it. */
const handsOn = (file) => /(?:^|\/)(?:__init__|conftest)\.py$/.test(file)
/** Stand among the changed names of a file for what it does as it is loaded, and for every name it may give. */
const EFFECT = Symbol('effect')
const ALL = Symbol('all')
const union = (set, more) => {
  const { size } = set
  for (const one of more) set.add(one)
  return set.size > size
}

/** Whether a statement uses one of these names of a module that it knows as `as`, or gives the whole module on. */
function usesOfModule(part, { as, path = [] }, names) {
  if (!wordsOf(part).has(as)) return false
  const itself = new RegExp(String.raw`(?<![\p{L}\p{N}_$])(?<!(?<!\.\.)\.)${as.replaceAll('$', String.raw`\$`)}(?![\p{L}\p{N}_$])((?:\s*\??\.\s*[\p{L}\p{N}_$]+)*)`, 'gu')
  for (const [, chain] of part.text.matchAll(itself)) {
    const said = chain.split('.').slice(1).map((w) => w.replace('?', '').trim())
    const at = path.findIndex((word, i) => said[i] !== word)
    if (at !== -1 && said[at] !== undefined) continue // another module of the same package
    if (at !== -1 || said[path.length] === undefined || names.has(said[path.length]) || names.has(ALL)) return true
  }
  return false
}

/** `graph` from importGraph(); `paths` all files of the tree; `read(path)` a file's text; `before(change)` its text before the change, or null. */
export function namesOf({ graph, paths, read, before }) {
  const modules = new Map()

  /** Where the files are that a statement names: `[{ to, name }]`, the name `*` for a whole module. */
  function targets(file, { from, name }) {
    const settings = graph.settingsFor(file)
    if (typeof from === 'string') return resolveJs(file, from, settings).map((to) => ({ to, name }))
    const own = resolvePython(file, { ...from, names: [] }, settings)
    // `from package import module` names a file, and the package may have the name too.
    const inside = name === '*' ? [] : resolvePython(file, { ...from, names: [name] }, settings).filter((to) => !own.includes(to))
    return [...own.map((to) => ({ to, name })), ...inside.map((to) => ({ to, name: '*' }))]
  }

  /** A text's statements with their links to other files, or null when it cannot be split. */
  function readModule(file, text) {
    const parts = split(file, text)?.map((p) => ({ ...p, names: [...p.names] }))
    if (!parts) return null
    const linked = (key) => parts.flatMap((p) => p[key].flatMap((take) => targets(file, take).map((t) => ({ ...take, ...t, part: p }))))
    const takes = linked('takes')
    const declared = new Map(parts.flatMap((p) => p.names.map((n) => [n, p])))
    const ours = new Set([...declared.keys(), ...takes.map((t) => t.as)])
    const isPlain = (base, seen = new Set()) => {
      const p = declared.get(base)
      return Boolean(p) && !p.runs && !seen.has(p) && p.bases.every((b) => isPlain(b, seen.add(p)))
    }
    for (const p of parts) {
      const makesOurs = p.calls.some(([name, method]) => ours.has(name) && !HARMLESS.has(method))
      // What a decorator of this file is given to changes with it; one from elsewhere may keep it in a list.
      const keptElsewhere = p.touches.some((name) => !declared.has(name))
      if (makesOurs || keptElsewhere || !p.bases.every((b) => isPlain(b))) p.runs = true
    }
    const known = new Set(parts.flatMap((p) => [...p.specs, ...p.loads].flatMap((from) => targets(file, { from, name: '*' }).map((t) => t.to))))
    for (const { to } of [...takes, ...linked('inner')]) known.add(to)
    const loads = new Set(parts.flatMap((p) => p.loads.flatMap((from) => targets(file, { from, name: '*' }).map((t) => t.to))))
    // An import that the graph has seen and nobody has understood here may give the file anything.
    const unknown = new Set([...(graph.uses.get(file) ?? [])].filter((to) => !known.has(to) && !(isConftest(to) && PY_TEST.test(file))))
    return { file, parts, declared, takes, inner: linked('inner'), gives: linked('gives'), loads, unknown }
  }
  const moduleOf = (file) => {
    if (!modules.has(file)) modules.set(file, readModule(file, read(file)))
    return modules.get(file)
  }

  /** The files that may take a name of this one: its importers, and for a conftest.py every test and conftest.py below it. */
  function takersOf(file) {
    const importers = [...(graph.users.get(file) ?? [])]
    if (!isConftest(file)) return importers
    const folder = file.slice(0, -'conftest.py'.length)
    return [...new Set([...importers, ...[...paths].filter((p) => p !== file && p.startsWith(folder) && (isConftest(p) || PY_TEST.test(p)))])]
  }

  /**
   * What changed names reach inside a file: `{ hit, exports }`, whether a statement uses one, and the names it gives the rest
   * of the tree that have changed with them, EFFECT when one that uses them runs as the file is loaded. `spaces` are whole
   * modules of which some names changed, `[{ as, path, names }]`, `hits` statements that are known to use one.
   */
  function within(module, locals, { spaces = [], hits = [] } = {}) {
    const reached = new Set()
    const names = new Set(locals)
    let hasEffect = false
    const isHit = (p) => hits.includes(p) || [...names].some((n) => wordsOf(p).has(n)) || spaces.some((s) => usesOfModule(p, s, s.names))
    const code = module.parts.filter((p) => !p.isType && !p.takes.length && !p.gives.length)
    for (let grew = true; grew; ) {
      grew = false
      for (const p of code) {
        // A list of exports uses nothing; it says what the names are called outside.
        if (reached.has(p) || (!p.names.length && !p.runs) || !isHit(p)) continue
        reached.add(p)
        hasEffect ||= p.runs
        // `router.use(x)` and `TABLE[x] = y` change what they begin with.
        const [first] = p.names.length ? [] : (p.text.match(/^[\p{L}_$][\p{L}\p{N}_$]*(?=\s*[.[])/u) ?? [])
        if (union(names, [...p.names, ...p.touches, ...(module.declared.has(first) ? [first] : [])])) grew = true
      }
    }
    for (const { as } of spaces) names.add(as)
    const exports = new Set(module.parts.flatMap((p) => p.exports.filter(([name]) => names.has(name)).map(([, outside]) => outside)))
    return { hit: reached.size > 0, exports: hasEffect ? exports.add(EFFECT) : exports }
  }

  /** What the changed names of `file` do in one that takes them: as within(), or null when it takes none of them. */
  function inTaker(file, names, user) {
    const module = moduleOf(user)
    if (!module || module.unknown.has(file)) return { hit: true, exports: new Set([ALL, EFFECT]) }
    const isLoaded = { hit: true, exports: new Set([EFFECT]) }
    if (module.loads.has(file)) return isLoaded
    const from = (links) => links.filter((l) => l.to === file)
    const of = (links) => from(links).filter((l) => l.name === '*' || names.has(l.name) || names.has(ALL))
    const locals = new Set()
    const spaces = []
    const taken = []
    const given = of(module.gives).flatMap((l) => (l.as === '*' ? [...names].filter((n) => n !== 'default') : [l.as]))
    for (const { name, as, path } of of(module.takes)) {
      if (as === '*') {
        union(locals, names)
        given.push(...names)
        continue
      }
      taken.push(as)
      if (name === '*') spaces.push({ as, path, names })
      else locals.add(as)
    }
    // An import that no statement of the file uses is there for what loading it does, unless somebody takes it from here.
    const isSaid = (as) => module.parts.some((p) => !p.takes.length && !p.isType && wordsOf(p).has(as))
    const loaded = names.has(EFFECT) ? from(module.takes).map((l) => l.as).filter((as) => as !== '*') : taken
    if (!handsOn(user) && loaded.some((as) => !isSaid(as) && !isTaken(user, as))) return isLoaded
    // pytest gives a fixture to whoever below says its name.
    if (isConftest(file) && user.startsWith(posix.dirname(file) === '.' ? '' : `${posix.dirname(file)}/`)) union(locals, names)
    const hits = of(module.inner).map((l) => l.part)
    if (locals.has(ALL)) return { hit: true, exports: new Set([ALL, EFFECT]) }
    locals.delete(EFFECT)
    if (!locals.size && !spaces.length && !hits.length && !given.length) return null
    const got = within(module, locals, { spaces, hits })
    return { ...got, exports: new Set([...got.exports, ...given]) }
  }

  /** Whether a file is seen to take this name of another one. */
  const isTaken = (file, name) =>
    takersOf(file).some((user) => {
      const module = moduleOf(user)
      if (!module) return true
      const isOne = (l) => l.to === file && (l.name === '*' || l.name === name)
      if ([...module.takes, ...module.inner, ...module.gives].some(isOne)) return true
      return isConftest(file) && !module.takes.some((l) => l.to === file) && module.parts.some((p) => wordsOf(p).has(name))
    })

  /**
   * How a file differs from its text before: null for a file that is followed whole, with `why`; or `{ names, exports }`, the
   * names whose statements changed and those that the rest of the tree sees; both empty when nothing that runs has changed.
   */
  function differences(change) {
    const { path } = change
    const text = before(change)
    if (typeof text !== 'string') return { why: 'there is no older text of it' }
    const [was, now] = [readModule(path, text), moduleOf(path)]
    if (!was || !now) return { why: 'it cannot be taken apart' }
    const byName = ({ parts }) => {
      const found = new Map()
      for (const p of parts) if (!p.isType) for (const n of p.names) found.set(n, `${found.get(n) ?? ''}\n${p.text}`)
      return found
    }
    const links = (module, key, name) => new Map(module.parts.flatMap((p) => p[key].map((l) => [name(l), JSON.stringify([l.from, l.name])])))
    const listed = (module) => new Map(module.parts.filter((p) => !p.takes.length).flatMap((p) => p.exports.map(([name, outside]) => [outside, name])))
    const differ = (a, b) => [...new Set([...a.keys(), ...b.keys()])].filter((k) => a.get(k) !== b.get(k))
    // An import whose name nobody says is there for what loading it does, like one without a name.
    const isSaid = ({ parts }, as) => handsOn(path) || parts.some((p) => !p.takes.length && !p.isType && wordsOf(p).has(as)) || isTaken(path, as)
    const effects = (module) => [
      ...module.parts.filter((p) => !p.isType && (p.runs || p.loads.length)).map((p) => p.text),
      ...module.takes.filter((l) => l.as !== '*' && !isSaid(module, l.as)).map((l) => `${l.to} ${l.name}`),
    ].join('\n')
    if (effects(was) !== effects(now)) return { why: 'what it does as it is loaded has changed' }
    const stars = (module) => module.gives.filter((l) => l.as === '*').map((l) => l.to).sort().join()
    if (stars(was) !== stars(now)) return { why: 'it hands on another file as a whole' }
    // A package's own file that imports another module does it for more than the name.
    const reads = (module) => [...new Set(module.takes.map((l) => l.to))].sort().join()
    if (handsOn(path) && reads(was) !== reads(now)) return { why: 'it loads other files than before' }
    const [old, after] = [byName(was), byName(now)]
    const changed = differ(old, after)
    const bound = differ(links(was, 'takes', (l) => l.as), links(now, 'takes', (l) => l.as))
    const given = [...differ(links(was, 'gives', (l) => l.as), links(now, 'gives', (l) => l.as)), ...differ(listed(was), listed(now))]
    const got = within(now, [...changed, ...bound])
    if (got.exports.has(EFFECT)) return { why: `${changed[0] ?? bound[0]} is used as it is loaded` }
    // Somebody may use it whom nobody sees: by a word in a text, or a program that looks for it.
    for (const name of changed.filter((n) => old.has(n) && after.has(n))) {
      const { exports } = within(now, [name])
      if (![...exports].some((n) => isTaken(path, n))) return { why: `nobody is seen to use ${name}` }
    }
    const gone = was.parts.flatMap((p) => p.exports.filter(([name]) => changed.includes(name) && !after.has(name)).map(([, outside]) => outside))
    return { names: [...changed, ...bound], exports: new Set([...got.exports, ...given, ...gone]) }
  }

  const answers = new WeakMap()
  /**
   * What a change of a file reaches. `{ why }` when the file is followed whole, `{ isStill: true }` when nothing changed that
   * runs. Otherwise `{ names, level, loose }`: the changed names; `level(n)`, the files that use one of them, the nearest
   * first, null after the last; and `loose()`, those that only load a file which uses one as it is loaded.
   */
  function reachOf(change) {
    if (!answers.has(change)) answers.set(change, follow(change))
    return answers.get(change)
  }
  function follow(change) {
    if (change.deleted || change.noFile) return { why: 'it is gone' }
    const { why, names, exports } = differences(change)
    if (why) return { why }
    if (!names.length && !exports.size) return { isStill: true }
    const seen = new Map() // the names of each file that have been followed
    const files = new Set()
    const whole = new Set()
    const levels = []
    let open = [[change.path, exports]]
    // One step at a time: in a big program the last ones reach nearly everything, and nobody asks for them.
    const step = () => {
      const now = open
      const near = new Set()
      open = []
      while (now.length) {
        const [file, changed] = now.pop()
        if (!seen.has(file)) seen.set(file, new Set())
        const fresh = new Set([...changed].filter((n) => !seen.get(file).has(n)))
        if (!fresh.size) continue
        union(seen.get(file), fresh)
        if (fresh.has(EFFECT)) whole.add(file)
        for (const user of takersOf(file)) {
          const got = inTaker(file, fresh, user)
          if (got?.hit && !files.has(user)) near.add(user)
          if (got?.hit) files.add(user)
          // A file that only hands a name on is no step on the way.
          if (got?.exports.size) (got.hit ? open : now).push([user, got.exports])
        }
      }
      levels.push(near)
    }
    const level = (n) => {
      while (levels.length <= n && open.length) step()
      return levels[n] ?? null
    }
    const loose = () => {
      while (open.length) step()
      return [...usersOfAny(graph, [...whole])].filter((file) => !files.has(file))
    }
    return { names, level, loose }
  }
  return { reachOf }
}
