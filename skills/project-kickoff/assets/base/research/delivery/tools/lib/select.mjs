// Which tests a change asks for: its own, the ones the agent names, those of the code that uses what changed, and
// the main flows when the change is in code that most of the product uses.
import { captures, matcher } from './globs.mjs'
import { directUsers, importGraph, usersOfAny } from './imports.mjs'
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
 * A reader of the tree for choosing tests. `paths` is the set of files, `read(path)` a file's text. The import graph is
 * built at the first question only.
 */
export function makeSelector({ config, paths, read }) {
  const { imports, areas, hubLimit, sharedCode, mainFlows } = config.verify
  const isShared = matcher(sharedCode)
  const settingsOf = importSettings(imports, paths)
  const needsNoTest = needsNoStep(config.verify)
  let graph = null
  const theGraph = () => {
    if (graph) return graph
    graph = importGraph([...paths].filter(settingsOf), { read, settingsOf })
    return graph
  }
  const { flows, missing } = mainFlowsOf(mainFlows, paths)

  /**
   * The tests of a step that a set of changed files can break: `{ tests: Map(path → why), hubs, unmapped, untold }`. No
   * test is known for an `unmapped` file. It is `untold` as well when nobody can say that none uses it: imports are read
   * from code only, and not from a lockfile, a migration or a table of settings.
   */
  function related(step, changed) {
    const isTest = matcher(step.tests)
    const all = [...paths].filter(isTest)
    const reads = matcher(step.inputs ?? ['**'])
    const hasFlows = flows.some(isTest)
    const tests = new Map()
    const hubs = []
    const unmapped = []
    const untold = []
    for (const { path, deleted } of changed) {
      if (isTest(path) || !reads(path)) continue
      const found = new Map()
      const files = deleted ? new Set([path]) : new Set([path, ...directUsers(theGraph(), path)])
      const reach = usersOfAny(theGraph(), [path])
      for (const t of all) if (reach.has(t)) found.set(t, `imports ${path}`)
      for (const file of files)
        for (const area of areas) {
          const words = captures(area.code, file)
          if (!words) continue
          const ofArea = matcher(area.tests, words)
          for (const t of all) if (ofArea(t) && !found.has(t)) found.set(t, `tests ${file === path ? path : `${file}, which uses ${path}`}`)
        }
      if (found.size > hubLimit && hasFlows) hubs.push(path)
      else for (const [t, why] of found) if (!tests.has(t)) tests.set(t, why)
      // Shared code without a test of its own is what the main flows are for, when there are any.
      if (found.size || (isShared(path) && hasFlows) || needsNoTest(path)) continue
      unmapped.push(path)
      if (!settingsOf(path)) untold.push(path)
    }
    return { tests, hubs, unmapped, untold }
  }

  /** Why a change counts as shared code, or null. */
  const sharedReason = (changed, flagged) => {
    const file = changed.find((c) => isShared(c.path))
    if (file) return `${file.path} is shared code`
    return flagged ? 'the plan marks this slice as shared code' : null
  }

  /** The main flows that a step runs. A flow that was renamed must not vanish in silence. */
  function flowsOf(step) {
    if (missing.length)
      throw new UsageError(`verify.mainFlows names ${missing.join(', ')}, which is not there: point it at the test's new place`)
    return flows.filter(matcher(step.tests))
  }

  return { related, sharedReason, flowsOf, isShared }
}
