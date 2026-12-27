// What a run does: for each step of the configuration, whether it runs, why, and with which words. Decides only; it
// starts nothing. `planStep` answers for a whole slice, `planFix` for what a fix after a run has to run again.
import { createHash } from 'node:crypto'

import { isWhole } from './config.mjs'
import { matcher } from './globs.mjs'
import { expand, inBatches, lineLength, lineLimit, takesTests as picks, usesPlaceholder } from './commands.mjs'
import { programOf } from './programs.mjs'

const skip = (step, why, more = {}) => ({ id: step.id, run: false, why, ...more })
const present = (changed, isOne) => changed.filter((c) => !c.deleted && !c.noFile && isOne(c.path)).map((c) => c.path)
const sorted = (paths) => [...new Set(paths)].sort()

/** Who runs a step that is not part of this run: the next one after it, or null when a later run has no part in it. */
function laterRunOf(step, { mode, config }) {
  if (mode === 'own' && step.modes.includes('check')) return 'validator'
  if (!isWhole(mode) && step.modes.includes('checkpoint') && config.verify.checkpointEvery > 0) return 'checkpoint'
  return mode !== 'full' && step.modes.includes('full') ? 'milestone' : null
}

/** What keeps a step from running at all: a decision, another mode, a folder that is not there yet, a missing program. */
function notHere(step, ctx) {
  if (step.off) return skip(step, `taken out by the owner: ${step.off}`, { off: step.off })
  if (!step.modes.includes(ctx.mode)) {
    const later = laterRunOf(step, ctx)
    return skip(step, later ? `left to the ${later}` : `not part of --${ctx.mode}`, later ? { later } : {})
  }
  const needed = step.onlyIf ?? (step.cwd === '.' ? [] : [step.cwd])
  const missing = needed.find((p) => !ctx.exists(p))
  if (missing) return skip(step, `not set up yet: there is no ${missing}`, { notSetUp: true })
  const program = programOf(step)
  if (step.ifMissing === 'note' && ctx.mode !== 'full' && !ctx.hasProgram(program))
    return skip(step, `${program} is not installed here, and a milestone's run does not start without it`, { notInstalled: program })
  return null
}

/** Where a planned run writes its logs and reports: a mode's own folder, or "steps" for steps that ran by themselves. */
const folderOf = (ctx) => `${ctx.logs}/${ctx.folder ?? ctx.mode}`
/** Only the builder repeats its tests: one that fails now and then is found where it is written. */
const repeatsOf = (step, ctx) => (ctx.mode === 'own' ? step.repeats : 1)
/** The browsers of a run: a milestone has all of them, every other run the slices' own. */
const browsersOf = (step, ctx) => (ctx.mode === 'full' ? step.browsers?.full : step.browsers?.slice)
/** A milestone runs everything once, so it has to show every failure the first time. The other runs may give up early. */
const stopAfterOf = (step, ctx) => (ctx.mode === 'full' ? 0 : (step.stopAfter ?? 0))
const valuesOf = (step, ctx) => ({
  base: ctx.base, slice: ctx.slice, logs: ctx.logs, root: ctx.root, step: step.id, coverage: ctx.config.verify.coverage,
  repeats: repeatsOf(step, ctx), stopAfter: stopAfterOf(step, ctx), report: `${folderOf(ctx)}/${step.id}.xml`,
  changedDir: `${folderOf(ctx)}/${step.id}-files`,
})

/**
 * Whether these words judge the coverage that the slice owes: 'judged' for all of it, 'part' for some of its files,
 * 'missing' for none, 'none' when it wrote nothing to measure. Undefined for a step without a limit.
 */
function gateOf(step, ctx, { whole, sources }) {
  if (!step.coverageArgs || ctx.mode === 'own') return undefined
  if (whole) return 'judged'
  const owed = present(ctx.changed, matcher(step.sources))
  if (!owed.length) return 'none'
  if (!sources.length) return 'missing'
  return owed.every((p) => sources.includes(p)) ? 'judged' : 'part'
}

/** A planned step: its commands in full, and what they were chosen from. */
function job(step, ctx, argv, why, { files = [], tests = [], reasons = {}, whole = false, extra = [], split } = {}) {
  const sources = files.filter(matcher(step.sources))
  const lists = { files, tests, sources, browsers: browsersOf(step, ctx), rules: ctx.config.scan?.semgrepRules ?? [] }
  const context = { cwd: step.cwd, lists, values: valuesOf(step, ctx) }
  const more = Object.entries(step.argsIf).flatMap(([file, words]) => (ctx.exists(file) ? words : []))
  const withCoverage = [...argv, ...(!whole && step.coverageArgs && sources.length ? step.coverageArgs : []), ...more]
  const name = picks(argv) ? 'tests' : 'files'
  const words = expand(withCoverage, context)
  // Lint and scans can read a long list in parts. Tests with a coverage gate cannot: they run whole instead.
  if (lineLength(words) > lineLimit() && step.picksTests && step.command && !whole)
    return job(step, ctx, step.command, `${why}; too many files for one command line, so all of it`, { whole: true })
  // `split`: some of the tests have fewer browsers than others, and one command has one list for all of its tests.
  const inParts = split?.map((part) => ({ ...context, lists: { ...lists, ...part } })) ?? [context]
  const commands = [...extra, ...inParts.flatMap((part) => inBatches(withCoverage, part, name))]
  const repeats = usesPlaceholder(argv, 'repeats') ? 1 : repeatsOf(step, ctx)
  const gate = gateOf(step, ctx, { whole, sources })
  const isTest = step.tests ? matcher(step.tests) : () => false
  const handed = sorted([...tests, ...files.filter(isTest)])
  // One test at least has to run in each test file that the slice wrote or the agent named. A run of everything asks that
  // of the named ones only: some files are for a browser or a system that it does not have.
  const must = sorted([...(isWhole(ctx.mode) ? [] : present(ctx.changed, isTest)), ...ctx.named.filter(isTest)])
  const mustRun = whole ? must : must.filter((t) => handed.includes(t))
  return {
    id: step.id, run: true, why, commands, repeats, stopAfter: stopAfterOf(step, ctx),
    ...(whole ? { whole: true } : {}),
    ...(tests.length ? { tests, reasons } : {}),
    ...(files.length ? { files } : {}),
    ...(gate ? { gate } : {}),
    ...(step.tests && (whole || handed.length) ? { handed: whole ? 'all' : handed, mustRun } : {}),
    ...(usesPlaceholder(argv, 'changedDir') && !whole ? { copies: files } : {}),
  }
}

/** The own tests of a slice in a step: the test files it added or changed, and the ones the agent named. */
function ownTests(step, changed, named) {
  const isTest = matcher(step.tests)
  const reasons = {}
  for (const t of present(changed, isTest)) reasons[t] = 'added or changed'
  for (const t of named.filter(isTest)) reasons[t] ??= 'named'
  return reasons
}

/** What a step runs for `changed`, once it is clear that it can run at all. `fix`: the change is a fix after a run. */
function forChange(step, ctx, changed, { fix = false, named = ctx.named } = {}) {
  const word = fix ? 'the fix' : 'the slice'
  const touches = matcher(step.inputs ?? ['**'])
  const touched = changed.some((c) => touches(c.path))
  const wholeFile = step.command && step.wholeWhen ? changed.find((c) => matcher(step.wholeWhen)(c.path)) : null
  const whole = (why) => job(step, ctx, step.command, why, { whole: true })
  const dependsOnIt = wholeFile && `all of it depends on ${wholeFile.path}`
  if (step.runIfMissing && !ctx.exists(step.runIfMissing)) return whole(`${step.runIfMissing} is not there`)
  if (step.runIfMissing && !touched && !ctx.isInstalled(step)) return whole(`${step.runIfMissing} was not made from these ${step.inputs[0]}`)

  if (step.picksTests && (step.ownOnly || ctx.mode === 'own')) {
    const reasons = ownTests(step, changed, named)
    if (fix) {
      const mine = ownTests(step, ctx.changed, ctx.named)
      for (const [t, why] of ctx.selector.related(step, changed).tests) if (mine[t]) reasons[t] ??= why
    }
    const tests = Object.keys(reasons).sort()
    if (!tests.length) return skip(step, fix ? 'the fix reaches none of its tests' : 'the slice has no test of its own here')
    return job(step, ctx, step.scoped ?? step.command, `${tests.length} test file(s) of the slice`, { tests, reasons })
  }

  // A milestone runs every test once. After a fix the main flows answer for what all of them depend on.
  const isOver = fix && isWhole(ctx.mode) && Boolean(step.tests)
  if (wholeFile && !isOver) return whole(`${word} changed ${wholeFile.path}, which all of it depends on`)

  if (step.picksTests && step.scoped && !picks(step.scoped)) {
    // The runner finds the related tests itself (vitest related, jest --findRelatedTests).
    const files = sorted([...present(changed, matcher(step.files)), ...named.filter(matcher(step.tests))])
    if (!files.length) return skip(step, `${word} changed no file it follows`)
    return job(step, ctx, step.scoped, `the tests related to ${files.length} changed file(s)`, { files })
  }

  const single = picks(step.rerun) ? step.rerun : picks(step.scoped) ? step.scoped : null
  const chooses = fix ? single : step.scoped
  if (step.tests && picks(chooses) && (step.picksTests || fix)) return chosenTests(step, ctx, changed, chooses, { fix, touched, whole: isOver ? null : whole, named, dependsOnIt })

  if (!touched) {
    const asked = step.tests ? sorted(named.filter(matcher(step.tests))) : []
    if (!asked.length) return skip(step, `${word} changed none of its inputs`)
    const reasons = Object.fromEntries(asked.map((t) => [t, 'named']))
    return single ? job(step, ctx, single, `${asked.length} named test file(s)`, { tests: asked, reasons }) : whole(`${asked[0]} was named`)
  }
  if (step.scoped) {
    const takesFiles = ['file', 'source', 'changedDir'].some((n) => usesPlaceholder(step.scoped, n))
    if (!takesFiles) return job(step, ctx, step.scoped, `${word} changed its inputs`)
    const isFile = matcher(step.files.length ? step.files : (step.inputs ?? ['**']))
    const files = present(changed, isFile)
    const leftOut = changed.filter((c) => c.noFile && isFile(c.path)).map((c) => c.path)
    const more = leftOut.length ? { leftOut } : {}
    const needsSource = usesPlaceholder(step.scoped, 'source') && !files.some(matcher(step.sources))
    if (!files.length || needsSource) return skip(step, `${word} changed no file it reads`, more)
    return { ...job(step, ctx, step.scoped, `${files.length} changed file(s)`, { files }), ...more }
  }
  return whole(`${word} changed its inputs`)
}

/**
 * A step that gets its test files from us: browser tests, or a runner without a "related" feature. `whole` runs all of
 * it, and is null where that is not to happen again.
 */
function chosenTests(step, ctx, changed, argv, { fix, touched, whole, named, dependsOnIt }) {
  const reasons = ownTests(step, changed, named)
  const { tests: found, hubs, unmapped } = ctx.selector.related(step, changed)
  for (const [t, why] of found) reasons[t] ??= why
  const shared = ctx.selector.sharedReason(changed, !fix && ctx.sharedSlice) ?? (hubs.length ? `most tests use ${hubs[0]}` : dependsOnIt || null)
  if (whole && shared && step.command && !step.picksTests) return whole(`${shared}, so all of it`)
  // A runner whose tests cannot be told from the file: all of them, rather than none.
  if (whole && !step.picksTests && touched && unmapped.length) return whole(`no test names ${unmapped[0]}, so all of it`)
  const flows = shared ? ctx.selector.flowsOf(step) : []
  for (const t of flows) reasons[t] ??= `main flow: ${shared}`
  const tests = Object.keys(reasons).sort()
  const more = {
    ...(unmapped.length ? { unmapped } : {}),
    ...(shared ? { shared, mainFlows: flows } : {}),
  }
  if (!tests.length) return skip(step, touched ? 'no test is known for what changed: name them with --specs' : `${fix ? 'the fix' : 'the slice'} changed none of its inputs`, more)
  const isSource = matcher(step.sources)
  const files = present(changed, (p) => isSource(p) || matcher(step.files)(p))
  return { ...job(step, ctx, argv, `${tests.length} test file(s) for what changed`, { files, tests, reasons }), ...more }
}

/** What a step does in a run of its mode, for everything the slice changed. */
export function planStep(step, ctx) {
  const no = notHere(step, ctx)
  if (no) return no
  const plan = planned(step, ctx)
  // It stays in the plan: the run stops before its first step, and says so.
  return plan.run && !ctx.hasProgram(programOf(step)) ? { ...plan, notInstalled: programOf(step) } : plan
}

function planned(step, ctx) {
  if (isWhole(ctx.mode)) return job(step, ctx, step.command, `the ${ctx.mode === 'full' ? 'milestone' : 'checkpoint'} runs everything`, { whole: true })
  const plan = forChange(step, ctx, ctx.changed)
  // Code that no test is known for is owed to the coverage limit all the same.
  const isOwed = !plan.run && gateOf(step, ctx, { sources: [] }) === 'missing'
  return isOwed ? { ...plan, gate: 'missing' } : plan
}

/** A step's own settings in short: a result does not hold for a step that has been given other words since. */
export const settingsId = ({ index: _index, file: _file, note: _note, ...step }) =>
  createHash('sha256').update(JSON.stringify(step)).digest('hex').slice(0, 12)

/**
 * What a step does after a fix. `before` is its record in the run the fix joins; `fixed` are the files that changed
 * since the tree that record is from. A step that was green and that the fix does not reach keeps its result (`kept`).
 */
export function planFix(step, ctx, before, fixed) {
  const now = planStep(step, ctx)
  // What no test is known for is a fact about the whole slice, not about the last fix. A run of everything has no such
  // code of its own: there it is what the fixes have changed.
  const { unmapped: ofTheFix, ...plan } = afterFix(step, ctx, now, before, fixed)
  const unmapped = isWhole(ctx.mode) ? ofTheFix : now.unmapped
  return unmapped ? { ...plan, unmapped } : plan
}

function afterFix(step, ctx, now, before, fixed) {
  const removed = (before?.failedFiles ?? []).filter((f) => !ctx.exists(f))
  const more = removed.length ? { removedTests: removed } : {}
  const anew = (why) => ({ ...now, why: `${why}; ${now.why}`, ...more })
  if (!now.run) return { ...now, ...more }
  if (before?.ok === undefined) return anew('it had not run')
  if (before.settings !== settingsId(step)) return anew('its settings changed')

  const isTest = step.tests ? matcher(step.tests) : () => false
  const unseen = ctx.named.filter((t) => before.handed !== 'all' && !before.handed?.includes(t))
  const again = forChange(step, ctx, fixed, { fix: true, named: [...ctx.fresh, ...unseen] })
  // What the whole run of a milestone or a checkpoint has shown is not shown a second time.
  const isOver = isWhole(ctx.mode) && Boolean(step.tests)
  if (before.ok) {
    if (!isOver && now.gate === 'judged' && fixed.some((c) => c.deleted && isTest(c.path))) return anew('a test is gone, and only all of them show the coverage')
    if (!isOver && !again.run && now.gate === 'judged' && present(fixed, matcher(step.sources)).length) return anew('the fix wrote code that no test is known for')
    const { unmapped } = again
    return again.run ? again : { id: step.id, run: false, kept: true, why: `green before the fix; ${again.why}`, ...(unmapped ? { unmapped } : {}) }
  }
  if (before.repeats < now.repeats) return anew(`it was red in round ${before.repeats} of ${now.repeats}, so the others have not run as often as asked`)
  if (!isOver && now.gate && now.gate !== 'none') return anew('it was red, and a red run measures no coverage')
  const failed = (before.failedFiles ?? []).filter((f) => ctx.exists(f))
  const argv = picks(step.rerun) ? step.rerun : picks(step.scoped) ? step.scoped : null
  if (again.whole) return { ...again, ...more }
  if (!argv || !failed.length || before.unnamed) return anew('it was red')
  const reasons = { ...Object.fromEntries(failed.map((t) => [t, 'it failed'])), ...(again.reasons ?? {}) }
  const byFile = again.run && !again.tests ? again.commands : []
  const tests = Object.keys(reasons).sort()
  const plan = job(step, ctx, argv, `${failed.length} test file(s) that failed, and what the fix reaches`, {
    tests, reasons, extra: byFile, split: whereTheyFailed(tests, again.mainFlows ?? [], before.failedIn, browsersOf(step, ctx)),
  })
  const { shared, mainFlows } = again
  return { ...plan, ...(shared ? { shared, mainFlows } : {}), ...more }
}

/** A failed test runs again in the browsers it failed in; the main flows, which stand for all the others, in every one. */
function whereTheyFailed(tests, flows, failedIn, browsers) {
  if (!failedIn?.length || !browsers || String(failedIn) === String(browsers)) return undefined
  const others = tests.filter((t) => !flows.includes(t))
  const parts = [{ tests: others, browsers: failedIn }, { tests: tests.filter((t) => flows.includes(t)), browsers }]
  return parts.filter((part) => part.tests.length)
}

/** What a run after a fix does not run again, `["e2e: 41 of its 44 test files"]`: the next checkpoint or milestone does. */
export function notAgain(plans, steps, paths, mode) {
  return plans.flatMap((plan) => {
    const { tests, off, modes } = steps.find((s) => s.id === plan.id)
    if (!tests || off || plan.notSetUp || !modes.includes(mode)) return []
    const all = [...paths].filter(matcher(tests)).length
    const again = !plan.run ? 0 : plan.handed === 'all' ? all : (plan.handed ?? []).length
    return again < all ? [`${plan.id}: ${all - again} of its ${all} test files`] : []
  })
}
