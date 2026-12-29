// The one rule that says whether a run counts, and what else its last line has to tell. A run is final when everything
// it owed has been checked on the files as they are: each step has a result or a stated reason, each named test ran,
// a limit for coverage was judged, every changed file was read by a step or is left to a later run, every changed test ran,
// and each of them has a step that runs it at the milestone.
import { posix } from 'node:path'

import { short } from './cli.mjs'
import { isWhole } from './config.mjs'
import { globToRegExp, matcher } from './globs.mjs'
import { isHere, missingPrograms, named, programOf, waysOut } from './programs.mjs'
import { needsNoStep } from './select.mjs'
import { ALONE, union } from './state.mjs'

const some = (list) => short(list).join(', ')

/** The files that a step's green result says something about. A step without patterns does not say what it reads. */
export function readsOf(step) {
  if (!step.proves) return () => false
  return matcher([...(step.files.length ? [...step.files, ...(step.wholeWhen ?? [])] : (step.inputs ?? [])), ...(step.tests ?? []), ...(step.golden ?? [])])
}

/** The changed files that none of these steps reads and that the settings do not excuse. */
export function readByNone(changed, steps, verify) {
  const readers = steps.map(readsOf)
  const isExcused = needsNoStep(verify)
  return changed.filter((c) => !c.deleted && !isExcused(c.path) && !readers.some((reads) => reads(c.path))).map((c) => c.path)
}

const TEST_FILE = /(?:^|\/)(?:test_[^/]*\.py|[^/]*(?:[._-](?:test|spec)\.[cm]?[jt]sx?|_test\.(?:py|go|dart|rb)|_spec\.rb|Tests?\.(?:java|kt|cs|swift)))$/
/** Kinds whose steps may run tests without naming any. Only a unit step surely does; the others can be any check. */
const MAY_RUN_TESTS = ['unit', 'custom', 'docker', 'parity']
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
 * A step that can be any check and has no "inputs" either stands for no test. One script of our own, such as a check of
 * the records, would otherwise stand for the tests of everybody, and nobody would see that a new package has none run.
 */
export function testsOf(step) {
  const at = step.cwd === '.' ? '' : `${step.cwd}/`
  const words = [step.command, step.scoped, step.rerun].flatMap((c) => c ?? []).map((w) => w.replace(/^\.\//, '').replace(/\/(?:\.\.\.)?$/, ''))
  const named = words.some((w) => /test|spec/i.test(w)) ? words.filter((w) => w && !w.startsWith('-') && !/^\.*$/.test(w)) : []
  const patterns = named.filter(isPattern)
  const says = [...(step.tests ?? []), ...patterns.map((w) => at + w)]
  const reads = MAY_RUN_TESTS.includes(step.kind) ? (step.inputs ?? (step.kind === 'unit' ? [`${at}**`] : [])) : []
  const isOne = matcher(says.length ? says : reads)
  return (path) => isOne(path) || named.some((w) => path === at + w || path.startsWith(`${at}${w}/`))
}

const testsAmong = (changed, verify) => {
  const isExcused = needsNoStep(verify)
  return changed.filter((c) => !c.deleted && !c.noFile && TEST_FILE.test(c.path) && !isExcused(c.path)).map((c) => c.path)
}

/**
 * The changed test files that no milestone runs. Nobody would see them red once their slice is done. A step that the owner
 * took out counts, because that was decided.
 */
export function runByNone(changed, verify) {
  const runners = verify.steps.filter((s) => s.off || s.modes.includes('full')).map(testsOf)
  return testsAmong(changed, verify).filter((path) => !runners.some((runs) => runs(path)))
}

/**
 * The slice's own tests that this run leaves out: a step runs them later, and none did now. `seen(step)` says whether a
 * step ran, is left to the validator, or could not run here, which the last line tells anyway.
 */
export function ownLeftOut(changed, verify, seen) {
  const now = verify.steps.filter(seen).map(testsOf)
  const lost = new Set(runByNone(changed, verify))
  return testsAmong(changed, verify).filter((path) => !lost.has(path) && !now.some((runs) => runs(path)))
}

/**
 * How the changed files stand to the steps. `none`: no step reads them. `later`: only one that is left to the checkpoint or
 * to the milestone does. `ran(step)` says whether a step ran, or will at the validator's; `later(step)` who runs it.
 * A file of `untold` has a step whose tests nobody could name: they run at the milestone, and `openFiles` asks for them.
 * In a file of `still` nothing changed that runs, so no test had to.
 */
export function readersOf(changed, verify, { ran, later, untold = [], still = [] }) {
  const now = verify.steps.filter(ran)
  const waits = verify.steps.filter((s) => !now.includes(s) && later(s))
  const open = new Set(readByNone(changed, now, verify))
  const none = readByNone(changed, [...now, ...waits], verify).filter((path) => !untold.includes(path) && !still.includes(path))
  return { none, later: [...open].filter((path) => !none.includes(path) && !still.includes(path)) }
}

/** The changed files whose tests nobody could tell, and for which the validator has not named any or said "none". */
export const openFiles = ({ untold = [], told = [] }) => untold.filter((path) => !told.includes(path))
/** What the validator is asked about them. */
export const ASK = 'name them with --specs <files>, or say --specs none when a search has found none'

/** For readersOf and ownLeftOut: what the steps of a run have done, and what is left to whom. */
export function standsIn({ mode, run, steps: records, untold, still }) {
  const laterOf = (s) => records[s.id]?.later
  const hasRun = (s) => records[s.id]?.ok !== undefined && !run.todo.includes(s.id)
  return { ran: (s) => hasRun(s) || (mode === 'own' && laterOf(s) === 'validator'), later: laterOf, untold, still }
}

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
  if (!isWhole(state.mode) && changed.every((c) => isRecord(c.path)))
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
  const open = openFiles(state)
  if (open.length) why.push(`nobody can tell which older tests use ${some(open)}: ${ASK}`)

  const unjudged = all.filter((r) => r.ok !== false && (r.gate === 'missing' || r.gate === 'part')).map((r) => r.step)
  if (unjudged.length && isWhole(state.mode)) why.push(`coverage is still to be measured by all tests: ${unjudged.join(', ')}. Some were red in the whole run, or a fix changed what counts. Once the last fix is in: --steps ${unjudged.join(',')}`)
  else if (unjudged.length) why.push(`coverage was not judged for all that the slice wrote: ${unjudged.join(', ')} (name its tests with --specs, or see "files" and "sources" of the step)`)

  const stands = standsIn(state)
  // A step that has not run yet reads its files all the same: it is named above.
  const { none } = readersOf(changed, verify, { ...stands, ran: (s) => stands.ran(s) || run.todo.includes(s.id) })
  if (none.length) why.push(`no step reads ${some(none)}: add a step that does, or a reason under verify.notChecked`)
  const unrun = runByNone(changed, verify)
  if (unrun.length) why.push(`no step runs the test ${some(unrun)} at the milestone: give one a pattern for it in "tests", or a reason under verify.notChecked`)
  const isTold = (s) => records[s.id]?.notInstalled || records[s.id]?.notSetUp || run.todo.includes(s.id)
  const leftOut = isWhole(state.mode) ? [] : ownLeftOut(changed, verify, (s) => stands.ran(s) || isTold(s))
  if (leftOut.length) why.push(`the slice changed the test ${some(leftOut)}, and no step of --${state.mode} runs it: its part needs a step of the kind own-tests or e2e-own with a pattern for it`)
  return why
}

/** What a reader of the last line has to know besides: what was not there, not counted, or not covered. */
export function notesOf(state, { config, changed }) {
  const { verify } = config
  const all = Object.values(state.steps)
  const idsWhere = (isOne) => all.filter(isOne).map((r) => r.step)
  const every = (key) => [...new Set(all.flatMap((r) => r[key] ?? []))]
  const skipped = all.reduce((sum, r) => sum + (r.tests?.skipped ?? 0), 0)
  const shared = every('shared')
  const missing = missingPrograms(verify.steps.filter((s) => state.steps[s.id]?.notInstalled || state.run.todo.includes(s.id)))
  const hints = []
  const { later } = readersOf(changed, verify, standsIn(state))
  const isExcused = matcher(verify.notChecked.flatMap((n) => n.files))
  const code = isWhole(state.mode) ? [] : changed.filter((c) => !c.deleted && CODE.test(posix.extname(c.path).slice(1)) && !matcher(verify.records)(c.path) && !state.still?.includes(c.path)).map((c) => c.path)
  const unchecked = code.filter(isExcused)
  if (unchecked.length && unchecked.length === code.length)
    hints.push('verify.notChecked excuses all the code of this slice, so nothing here says that it works: give it a check of its own (types and its tests), run that by hand, and name it in the report')
  const handedTests = all.some((r) => r.ok !== undefined && (r.handed === 'all' || r.handed?.length))
  if (code.length > unchecked.length && !handedTests && !isWhole(state.mode))
    hints.push('no test of its own ran for the code that this slice changed: write one, or say in the report why none is needed')
  if (shared.length && !verify.mainFlows.length)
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
    goneCells: state.goneCells ?? [], // of plan.testMatrix, given up since the run began
    newCells: state.newCells ?? [], // and those that came in: no test has run there
    noTestKnownFor: short(union(every('unmapped'), state.untold)),
    testsLeftOut: state.leftOut ?? [], // by the validator, each with the reason
    readLater: short(later), // only by steps that are left to the checkpoint or the milestone
    codeNotChecked: short(unchecked),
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
