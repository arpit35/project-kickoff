// What a run leaves behind, so that it can be finished, continued after a fix, or judged later. For each slice and
// mode there is one summary (summary-own.json, summary-check.json, summary-full.json). Every result in it names the
// tree it holds for, and trees/<id>.json has that tree's content ids: what counts as a fix is seen from there, step by
// step. The summary is written after every step, so a crash loses one step at most.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { MODES } from './config.mjs'
import { matcher } from './globs.mjs'
import { myself, readJson, stillRuns, writeJson, writeWhole } from './processes.mjs'
import { ROOT, changedSince, commitOf, emptyTree, fingerprint, slashes } from './repo.mjs'

export const LOGS = 'research/delivery/logs'
export const logsOf = (slice) => join(ROOT, LOGS, slice)
/** The name of the state, and of the folder, of steps that ran by themselves and belong to no run. */
export const ALONE = 'steps'
const VERSION = 2

const summaryFile = (slice, name) => join(logsOf(slice), `summary-${name}.json`)
const treesOf = (slice) => join(logsOf(slice), 'trees')

/** The logs' folder of a slice. It ignores itself, so that no log is ever committed by accident. */
export function openLogs(slice) {
  mkdirSync(logsOf(slice), { recursive: true })
  const ignore = join(ROOT, LOGS, '.gitignore')
  if (!existsSync(ignore)) writeFileSync(ignore, '*\n')
}

export function loadState(slice, name) {
  const state = readJson(summaryFile(slice, name))
  return state?.version === VERSION ? state : null
}

/** The newest run of a slice, in any mode, or null. */
export function newestState(slice) {
  const all = MODES.map((m) => loadState(slice, m)).filter(Boolean)
  return all.sort((a, b) => b.touchedAt - a.touchedAt)[0] ?? null
}

export function saveState(state) {
  state.touchedAt = Date.now()
  writeJson(summaryFile(state.slice, state.name), state)
}

// ------------------------------------------------------------------ trees, and what was installed from them

/** The content ids of a tree that a result holds for; without them everything counts as changed since. */
export const loadTree = (slice, treeId) => readJson(join(treesOf(slice), `${treeId}.json`)) ?? {}

/** The texts of a slice's runs that git does not have, by the id of their content. */
const textsOf = (slice) => join(logsOf(slice), 'texts')
export function keptText(slice, id) {
  const file = join(textsOf(slice), id)
  return existsSync(file) ? readFileSync(file, 'utf8') : null
}

/**
 * Keeps the tree of a run, and drops those that no result of the slice names any more. Of the code that is not committed
 * (`isCode`) it keeps the texts too: after a repair they say which name of a file has changed.
 */
export function keepTrees(state, map, isCode = () => false) {
  mkdirSync(treesOf(state.slice), { recursive: true })
  const file = join(treesOf(state.slice), `${state.run.treeId}.json`)
  if (!existsSync(file)) writeWhole(file, JSON.stringify(map))
  const states = [...MODES, ALONE].map((name) => loadState(state.slice, name)).filter(Boolean)
  const named = new Set([state, ...states].flatMap((s) => [s.run.treeId, ...Object.values(s.steps).flatMap((r) => [r.treeId, r.greenTree])]))
  for (const name of readdirSync(treesOf(state.slice)))
    if (!named.has(name.replace(/\.json$/, ''))) rmSync(join(treesOf(state.slice), name), { force: true })
  mkdirSync(textsOf(state.slice), { recursive: true })
  for (const { path, noFile } of changedSince(commitOf('HEAD') ?? emptyTree()))
    if (map[path] && !noFile && isCode(path) && !existsSync(join(textsOf(state.slice), map[path]))) copyFileSync(join(ROOT, path), join(textsOf(state.slice), map[path]))
  const ids = new Set([...named].flatMap((id) => Object.values(loadTree(state.slice, id))))
  for (const id of readdirSync(textsOf(state.slice))) if (!ids.has(id)) rmSync(join(textsOf(state.slice), id), { force: true })
}

/** What each `runIfMissing` step of this working tree last ran from: a folder that is there may be of another lockfile. */
const installs = () => join(ROOT, LOGS, 'installs.json')
const printOf = (step, map) => {
  const isInput = matcher(step.inputs)
  return fingerprint(Object.fromEntries(Object.entries(map).filter(([path]) => isInput(path))))
}
export const isInstalled = (step, map) => readJson(installs())?.[step.id] === printOf(step, map)
export const noteInstall = (step, map) => writeJson(installs(), { ...readJson(installs()), [step.id]: printOf(step, map) })

// ------------------------------------------------------------------ runs and their results

/** A new run of a mode: what an older one left is forgotten, its logs too. */
export function freshState({ slice, name, mode, base, baseFrom }) {
  openLogs(slice)
  rmSync(join(logsOf(slice), name), { recursive: true, force: true, maxRetries: 5 })
  return {
    version: VERSION, slice, name, mode, base, baseFrom, named: [], removed: [],
    startedAt: new Date().toISOString(), complete: mode === 'full' && name === mode, steps: {},
  }
}

/** The part of a state that says which run is going on, and in which process. */
export const newRun = (more) => ({ status: 'running', ...myself(), ...more })

/** Whether a run is going on now, was cut off, was stopped, or has ended. */
export function statusOf(state) {
  if (state.run.status !== 'running') return state.run.status
  return stillRuns(state.run) ? 'running' : 'cut off'
}

const FACTS = ['unmapped', 'shared', 'mainFlows', 'leftOut', 'gate', 'measuresAnew', 'handed', 'later', 'notSetUp', 'notInstalled', 'elsewhere', 'off']
/** What of a step's plan belongs in its record. */
export const factsOf = (plan) => Object.fromEntries(FACTS.filter((key) => plan[key] !== undefined).map((key) => [key, plan[key]]))

export const union = (a = [], b = []) => [...new Set([...a, ...b])]

/**
 * Puts a step's new record in place of the old one, which is kept in short. A run after a fix covers a part, so what an
 * earlier green run has shown stays true beside it: the tests it had, and that the coverage was judged, unless a fix has
 * changed what the coverage counts.
 */
export function mergeRecord(state, record) {
  const old = state.steps[record.step]
  const again = Boolean(old) && old.ok !== undefined
  const merged = { ...record, attempts: again ? old.attempts + 1 : 1 }
  if (record.gate) merged.gate = !record.ok ? 'missing' : again && old.gate === 'judged' && record.gate !== 'none' && !record.measuresAnew ? 'judged' : record.gate
  const greenTree = !record.ok && (old?.ok ? old.treeId : old?.greenTree)
  if (greenTree) merged.greenTree = greenTree
  if (again) {
    const { ok, durationS, failures = [], log, unstable, beside } = old
    merged.earlier = [...(old.earlier ?? []), { ok, durationS, failures: failures.slice(0, 5), log }]
    if (record.handed !== 'all' && old.handed) {
      merged.handed = old.handed === 'all' ? 'all' : union(old.handed, record.handed)
      const silent = union((old.silent ?? []).filter((t) => !record.handed?.includes(t)), record.silent)
      if (silent.length) merged.silent = silent
    }
    if (old.treeId === record.treeId) {
      merged.sameTree = (old.sameTree ?? 0) + 1
      // Red and then green with nothing changed: the test decides by chance, and the green run proves nothing.
      if (!ok && record.ok) merged.unstable = `it failed and then passed on the same tree: a defect to fix at its root or to record${beside ? `. Beside the red run: ${beside.join('; ')}` : ''}`
      else if (unstable && record.ok) merged.unstable = unstable
    }
  }
  state.steps[record.step] = merged
  return merged
}

export const relativeLogs = (slice) => slashes(join(LOGS, slice))
