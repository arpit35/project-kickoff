// The one rule that says whether a run counts, and what else its last line has to tell. A run is final when everything
// it owed has been checked on the files as they are: each step has a result or a stated reason, each named test ran,
// a limit for coverage was judged, every changed file was read by a step that ran, and every changed test has a step
// that runs it.
import { posix } from 'node:path'

import { short } from './cli.mjs'
import { globToRegExp, matcher } from './globs.mjs'
import { isHere, missingPrograms, named, programOf, waysOut } from './programs.mjs'
import { needsNoStep } from './select.mjs'
import { ALONE } from './state.mjs'

const some = (list) => short(list).join(', ')

/** The files that a step's green result says something about. A step without patterns does not say what it reads. */
export function readsOf(step) {
  if (!step.proves) return () => false
  return matcher([...(step.files.length ? [...step.files, ...(step.wholeWhen ?? [])] : (step.inputs ?? [])), ...(step.tests ?? [])])
}

/** The changed files that none of these steps reads and that the settings do not excuse. */
export function readByNone(changed, steps, verify) {
  const readers = steps.map(readsOf)
  const isExcused = needsNoStep(verify)
  return changed.filter((c) => !c.deleted && !isExcused(c.path) && !readers.some((reads) => reads(c.path))).map((c) => c.path)
}

const TEST_FILE = /(?:^|\/)(?:test_[^/]*\.py|[^/]*(?:[._-](?:test|spec)\.[cm]?[jt]sx?|_test\.(?:py|go|dart|rb)|_spec\.rb|Tests?\.(?:java|kt|cs|swift)))$/
const RUNS_TESTS = ['unit', 'custom', 'docker', 'parity']
/** A word of a command that is a pattern of files, and not a text with a star in it. */
const isPattern = (word) => {
  try {
    return word.includes('*') && Boolean(globToRegExp(word))
  } catch {
    return false
  }
}

/**
 * The tests a step can run: its "tests", the patterns and folders that a test command names, and for a step of tests
 * that names neither, all it reads. Its "inputs" alone say when it runs, not which tests: a type check reads a test too.
 */
export function testsOf(step) {
  const at = step.cwd === '.' ? '' : `${step.cwd}/`
  const words = [step.command, step.scoped, step.rerun].flatMap((c) => c ?? []).map((w) => w.replace(/^\.\//, '').replace(/\/(?:\.\.\.)?$/, ''))
  const named = words.some((w) => /test|spec/i.test(w)) ? words.filter((w) => w && !w.startsWith('-') && !/^\.*$/.test(w)) : []
  const patterns = named.filter(isPattern)
  const isOne = matcher([...(step.tests ?? []), ...patterns.map((w) => at + w), ...(!step.tests && RUNS_TESTS.includes(step.kind) ? (step.inputs ?? ['**']) : [])])
  return (path) => isOne(path) || named.some((w) => path === at + w || path.startsWith(`${at}${w}/`))
}

/** The changed test files that no step of the configuration runs. Nobody would see them red. */
export function runByNone(changed, verify) {
  const runners = verify.steps.map(testsOf)
  const isExcused = needsNoStep(verify)
  return changed.filter((c) => !c.deleted && TEST_FILE.test(c.path) && !isExcused(c.path) && !runners.some((runs) => runs(c.path))).map((c) => c.path)
}

/** The steps that answer for a file: those that ran, and in the builder's own check those left to the validator. */
export const answering = (steps, mode, { ran, later }) =>
  steps.filter((s) => ran(s.id) || (mode === 'own' && later(s.id) === 'validator'))

/** Why a run does not count yet: an empty list means that it is final. */
export function whyNotFinal(state, { config, changed, treeNow }) {
  const { verify } = config
  const { run, steps: records } = state
  const ran = (id) => records[id]?.ok !== undefined && !run.todo.includes(id)
  const all = Object.values(records)
  const red = all.filter((r) => r.ok === false).map((r) => r.step)
  const why = []
  if (run.status !== 'ended') why.push(`the run ${run.status === 'stopped' ? 'was stopped' : 'did not end'}`)
  if (red.length) why.push(`red: ${red.join(', ')}`)
  const nothing = verify.steps.some((s) => ran(s.id)) ? [] : ['no step ran, so nothing is proven: see research/delivery/steps/']
  if (state.name === ALONE) return ['only the steps you named ran, and no check of the slice', ...nothing, ...why]

  const waiting = verify.steps.filter((s) => run.todo.includes(s.id) || !records[s.id])
  const label = (s) => {
    const needs = s.needs.filter((n) => !records[n]?.ok)
    if (!isHere(programOf(s))) return `${s.id} (${programOf(s)} is not installed)`
    return needs.length ? `${s.id} (waits for ${needs.join(', ')})` : s.id
  }
  if (waiting.length) why.push(`not run yet: ${waiting.map(label).join(', ')}`)
  if (run.treeId !== treeNow) why.push('files changed since the run')
  const isRecord = matcher(verify.records)
  if (state.mode !== 'full' && changed.every((c) => isRecord(c.path)))
    why.push(`nothing has changed since ${state.base.slice(0, 12)} (${state.baseFrom}): name the commit before the slice's work with --base`)
  why.push(...nothing)

  const isExcused = needsNoStep(verify)
  const silent = [...new Set(all.flatMap((r) => r.silent ?? []))].filter((t) => !isExcused(t))
  if (silent.length) why.push(`no test ran in ${some(silent)}`)
  const isHanded = (test) => verify.steps.some((s) => {
    const { handed } = records[s.id] ?? {}
    return ran(s.id) && (handed === 'all' ? matcher(s.tests ?? [])(test) : handed?.includes(test))
  })
  const unasked = state.named.filter((t) => !isHanded(t))
  if (unasked.length) why.push(`named, but no step ran it: ${some(unasked)}`)

  const unjudged = all.filter((r) => r.ok !== false && (r.gate === 'missing' || r.gate === 'part')).map((r) => r.step)
  if (unjudged.length) why.push(`coverage was not judged for all that the slice wrote: ${unjudged.join(', ')} (name its tests with --specs, or see "files" and "sources" of the step)`)

  const unread = readByNone(changed, answering(verify.steps, state.mode, { ran, later: (id) => records[id]?.later }), verify)
  if (unread.length) why.push(`no step that ran reads ${some(unread)}: add a step that does, or a reason under verify.notChecked`)
  const unrun = runByNone(changed, verify)
  if (unrun.length) why.push(`no step runs the test ${some(unrun)}: give one a pattern for it in "tests", or a reason under verify.notChecked`)
  return why
}

/** What a reader of the last line has to know besides: what was not there, not counted, or not covered. */
export function notesOf(state, { config }) {
  const all = Object.values(state.steps)
  const idsWhere = (isOne) => all.filter(isOne).map((r) => r.step)
  const every = (key) => [...new Set(all.flatMap((r) => r[key] ?? []))]
  const skipped = all.reduce((sum, r) => sum + (r.tests?.skipped ?? 0), 0)
  const shared = every('shared')
  const missing = missingPrograms(config.verify.steps.filter((s) => state.steps[s.id]?.notInstalled || state.run.todo.includes(s.id)))
  const hints = []
  if (shared.length && !config.verify.mainFlows.length)
    hints.push(`${shared[0]}, and verify.mainFlows is empty: name the few tests that show that the product still works`)
  if (missing.length && state.mode !== 'full')
    hints.push(`${missing.map(named).join(', ')}: a milestone's run does not start without ${missing.length > 1 ? 'them' : 'it'}. ${waysOut(missing)}`)
  const notes = {
    unstable: idsWhere((r) => r.unstable),
    notInstalled: missing.map((m) => m.program),
    takenOut: all.filter((r) => r.off).map((r) => `${r.step} (${r.off})`),
    notSetUp: idsWhere((r) => r.notSetUp),
    uncounted: idsWhere((r) => r.counted === false), // no report, so nobody sees how many tests ran
    skippedTests: skipped,
    removedTests: state.removed,
    noTestKnownFor: short(every('unmapped')),
    hints,
  }
  return Object.fromEntries(Object.entries(notes).filter(([, value]) => (Array.isArray(value) ? value.length : value)))
}

const CODE = /^(?:[cm]?[jt]sx?|vue|svelte|astro|py|rs|go|kts?|java|scala|swift|dart|cs|fs|rb|php|exs?|c|cc|cpp|h|hpp|m|mm|zig|lua|sql|sh|ps1|tf|gd|sol)$/
const LOCKFILE = /(?:^|\/)(?:package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|deno\.lock|uv\.lock|poetry\.lock|pdm\.lock|Pipfile\.lock|requirements[^/]*\.txt|Cargo\.lock|go\.sum|Gemfile\.lock|composer\.lock|mix\.lock|pubspec\.lock|Podfile\.lock|Package\.resolved|packages\.lock\.json|gradle\.lockfile)$/

/**
 * How the scans stand to a file. `reads(path)`: one that knows its language reads it; a scan of every file looks for
 * secrets and knows none. `whyNot(path)`: why none has to: `''` when a scan leaves it out or it needs no check at all, the
 * reason in words when that was decided, null when nobody has said anything.
 */
export function scansOf({ steps, notChecked, notScanned, records }) {
  const scans = steps
    .filter((s) => s.kind === 'scan')
    .map((s) => ({ ...s, reads: matcher(s.judges.filter((p) => !/^\*\*(?:\/\*)?$/.test(p))) }))
  const isLeftOut = matcher(scans.flatMap((s) => s.files.filter((f) => f.startsWith('!')).map((f) => f.slice(1))))
  const isExcused = needsNoStep({ records, notChecked })
  const decided = [
    ...notScanned.map(({ files, why }) => ({ reads: matcher(files), why })),
    ...scans.filter((s) => s.off).map((s) => ({ reads: s.reads, why: `${s.id} is taken out, ${s.off}` })),
  ]
  return {
    reads: (path) => scans.some((s) => !s.off && s.reads(path)),
    whyNot: (path) => decided.find((d) => d.reads(path))?.why ?? (isExcused(path) || isLeftOut(path) ? '' : null),
  }
}

/** The languages and lockfiles that no scan can judge: a language added later gets no rules by itself. */
export function unscanned(paths, verify) {
  const { reads, whyNot } = scansOf(verify)
  const missed = paths.filter((p) => !reads(p) && whyNot(p) === null)
  const languages = missed.map((p) => posix.extname(p).slice(1)).filter((e) => CODE.test(e))
  return [...new Set(languages.map((e) => `*.${e}`)), ...missed.filter((p) => LOCKFILE.test(p))].sort()
}
