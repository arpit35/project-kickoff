// Which tests a change asks for: its own, the ones the agent names, those of the code that uses what changed, by the name
// that changed or by the file, and the main flows when the change is in code that most of the product uses.
import { captures, matcher } from './globs.mjs'
import { directUsers, importGraph, usersOfAny } from './imports.mjs'
import { namesOf } from './named.mjs'
import { UsageError } from './repo.mjs'

/**
 * A list of files from the command line: separated by commas or spaces, from the root or as a step's folder sees them.
 * `where` names the steps in the message when none of them runs a file.
 */
export function namedFiles(words, { paths, steps, where = 'the configuration' }) {
  const folders = ['', ...new Set(steps.map((s) => (s.cwd === '.' ? '' : `${s.cwd}/`)))]
  const wanted = words.flatMap((w) => w.split(',')).map((w) => w.trim().replaceAll('\\', '/').replace(/^\.\//, ''))
  return wanted
    .filter((w) => w && w !== 'none')
    .map((w) => {
      const found = folders.map((f) => f + w).find((p) => paths.has(p))
      if (!found) throw new UsageError(`there is no file ${w} in this tree`)
      const step = steps.find((s) => s.tests && matcher(s.tests)(found))
      if (!step) throw new UsageError(`no step of ${where} runs ${found}: none has a "tests" pattern for it`)
      return found
    })
}

/** A test of paths: records, documents and what else the settings say, with a reason, no step has to read. */
export function needsNoStep({ records, notChecked }) {
  const lists = [records, ...notChecked.map((n) => n.files)].map((globs) => matcher(globs))
  return (path) => lists.some((isOne) => isOne(path))
}

/** Folders that may be given as patterns with a star, as the ones that hold a file; the root when none is named. */
function foldersOf(patterns, paths) {
  if (!patterns?.some((p) => p.includes('*'))) return patterns ?? ['']
  const isOne = matcher(patterns)
  const found = new Set(patterns.filter((p) => !p.includes('*')))
  for (const path of paths)
    for (let at = path.indexOf('/'); at > 0; at = path.indexOf('/', at + 1)) if (isOne(path.slice(0, at))) found.add(path.slice(0, at))
  return [...found]
}

/** What `verify.imports` says of a file's part: `settingsOf(path)` gives its aliases and Python roots, or undefined. */
export function importSettings(imports, paths) {
  const parts = imports.map((i) => ({ isCode: matcher(i.code), aliases: i.aliases ?? {}, pythonRoots: foldersOf(i.pythonRoots, paths) }))
  return (file) => parts.find((part) => part.isCode(file))
}

/** The files that the patterns of `verify.mainFlows` name, and the patterns that name none. */
export function mainFlowsOf(patterns, paths) {
  const all = [...paths]
  return { flows: all.filter(matcher(patterns)), missing: patterns.filter((p) => !p.startsWith('!') && !all.some(matcher([p]))) }
}

/**
 * A reader of the tree for choosing tests. `paths` is the set of files, `read(path)` a file's text and `before(change)` its
 * text before the change, or null; without `before` every file is followed whole. The import graph is built at the first
 * question only.
 */
export function makeSelector({ config, paths, read, before }) {
  const { imports, areas, hubLimit, sharedCode, mainFlows, steps } = config.verify
  const isShared = matcher(sharedCode)
  // Each step for itself: what one leaves out with "!" may be the test of another.
  const anyStep = (key) => {
    const lists = steps.filter((s) => s[key]).map((s) => matcher(s[key]))
    return (path) => lists.some((isOne) => isOne(path))
  }
  const isAnyTest = anyStep('tests')
  const isStored = anyStep('golden') // its own test runs, whichever step that is in
  const settingsOf = importSettings(imports, paths)
  const needsNoTest = needsNoStep(config.verify)
  let graph = null
  const theGraph = () => {
    if (graph) return graph
    graph = importGraph([...paths].filter(settingsOf), { read, settingsOf, paths })
    return graph
  }
  const { flows, missing } = mainFlowsOf(mainFlows, paths)

  let names = null
  /** What a change reaches by the names that changed (named.mjs), or why its file is followed whole. */
  function reachOf(change) {
    if (!before || !settingsOf(change.path)) return { why: null }
    names ??= namesOf({ graph: theGraph(), paths, read, before })
    return names.reachOf(change)
  }
  /** Whether nothing changed that runs: a comment, a type. The type check, which is always whole, holds the types. */
  const isStill = (change) => Boolean(reachOf(change).isStill)

  /** The tests that use a file, by its imports: `{ found: Map(test → why), users }`, the nearest first and `near` those that use it themselves. */
  function byFile(all, path, { deleted, why }) {
    const users = deleted ? new Set() : directUsers(theGraph(), path)
    const reach = usersOfAny(theGraph(), [path])
    const found = new Map(all.filter((t) => reach.has(t)).map((t) => [t, `imports ${path}${why ? ` (${why})` : ''}`]))
    return { found, users, near: [...found.keys()].filter((t) => users.has(t)) }
  }

  /**
   * The same by the names that changed. In a big program the last steps reach nearly everything: once there are more than
   * `limit`, nobody looks further, and `near` has the nearest of them, as many steps as stay within the limit. When the first
   * step has too many, those that import the file itself.
   */
  function byName(all, path, { names: changed, level, loose }, limit) {
    const isTest = new Set(all)
    const found = new Map()
    const said = `${changed.slice(0, 3).join(', ')}${changed.length > 3 ? ', …' : ''} of ${path}`
    let near = []
    for (let n = 0; level(n) && found.size <= limit; n++) {
      for (const file of level(n)) if (isTest.has(file)) found.set(file, `uses ${said}${n ? ', through others' : ''}`)
      if (found.size <= limit) near = [...found.keys()]
    }
    const importers = near.length || found.size <= limit ? null : directUsers(theGraph(), path)
    if (importers) near = [...found.keys()].filter((t) => importers.has(t))
    // What a file does as it is loaded reaches everybody who loads it, and nobody can tell who sees it.
    if (found.size <= limit) for (const file of loose()) if (isTest.has(file)) found.set(file, `loads what uses ${said}`)
    return { found, users: level(0) ?? new Set(), near }
  }

  /**
   * The tests of a step that a set of changed files can break: `{ tests: Map(path → why), hubs, known, unmapped,
   * placeless }`. More tests than `hubLimit` use a `hub`. In a slice only the nearest of them run, and none when those that
   * use it themselves are too many as well: one file never brings a whole suite. `everyUser` is for a repair in a milestone,
   * where nobody comes after it: the main flows stand for them, or all of them run. No test runs for an `unmapped` file. It is
   * `placeless` when nobody can say that none uses it: it is no code, and no code imports it, such as a lockfile or a
   * table of settings.
   */
  function related(step, changed, { everyUser = false } = {}) {
    const isTest = matcher(step.tests)
    const all = [...paths].filter(isTest)
    const reads = matcher(step.inputs ?? ['**'])
    const hasFlows = flows.some(isTest)
    const tests = new Map()
    const hubs = []
    const known = []
    const unmapped = []
    const placeless = []
    for (const change of changed) {
      const { path, deleted } = change
      if (isAnyTest(path) || isStored(path) || !reads(path)) continue
      const reach = reachOf(change)
      if (reach.isStill) {
        known.push(path)
        continue
      }
      const canBeHub = hasFlows || !everyUser
      const { found, users, near } = reach.names ? byName(all, path, reach, canBeHub ? hubLimit : Infinity) : byFile(all, path, { deleted, why: reach.why })
      const ofItsArea = new Set()
      for (const file of [path, ...users])
        for (const area of areas) {
          const words = captures(area.code, file)
          if (!words) continue
          const ofArea = matcher(area.tests, words)
          for (const t of all.filter(ofArea)) {
            if (file === path) ofItsArea.add(t)
            if (!found.has(t)) found.set(t, `tests ${file === path ? path : `${file}, which uses ${path}`}`)
          }
        }
      const isHub = found.size > hubLimit && canBeHub
      let chosen = [...found.keys()]
      if (isHub) {
        hubs.push(path)
        chosen = everyUser ? [] : chosen.filter((t) => near.includes(t) || ofItsArea.has(t))
        if (chosen.length > hubLimit) chosen = []
      }
      for (const t of chosen) if (!tests.has(t)) tests.set(t, found.get(t))
      if (chosen.length) known.push(path)
      if (chosen.length || needsNoTest(path)) continue
      unmapped.push(path)
      if (!isHub && !settingsOf(path) && !users.size) placeless.push(path)
    }
    return { tests, hubs, known, unmapped, placeless }
  }

  /**
   * All files that a change reaches, itself among them; none when nothing changed that runs, and null when nobody can say.
   * For tests that open the whole app and take their own part of it.
   */
  function reaches(change) {
    const { path } = change
    if (isShared(path) || change.deleted || change.noFile) return null
    const reach = reachOf(change)
    if (reach.isStill) return []
    if (!settingsOf(path) && !theGraph().users.has(path)) return needsNoTest(path) ? [] : null
    if (!reach.names) return [...usersOfAny(theGraph(), [path])].sort()
    const found = new Set([path, ...reach.loose()])
    for (let n = 0; reach.level(n); n++) for (const file of reach.level(n)) found.add(file)
    return [...found].sort()
  }

  /** Why a change counts as shared code, or null. */
  const sharedReason = (changed, flagged) => {
    const file = changed.find((c) => isShared(c.path) && !isStill(c))
    if (file) return `${file.path} is shared code`
    return flagged ? 'the plan marks this slice as shared code' : null
  }

  /** The main flows that a step runs. A flow that was renamed must not vanish in silence. */
  function flowsOf(step) {
    if (missing.length)
      throw new UsageError(`verify.mainFlows names ${missing.join(', ')}, which is not there: point it at the test's new place`)
    return flows.filter(matcher(step.tests))
  }

  return { related, reaches, textBefore: before, sharedReason, flowsOf, isShared, isStill, isAnyTest, needsNoTest }
}
