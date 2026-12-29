// What a run does: for each step of the configuration, whether it runs, why, and with which words. Decides only; it
// starts nothing. `planStep` answers for a whole slice, `planFix` for what a fix after a run has to run again.
import { createHash } from 'node:crypto'
import { posix } from 'node:path'

import { isWhole } from './config.mjs'
import { testsOf } from './final.mjs'
import { matcher } from './globs.mjs'
import { expand, inBatches, lineLength, lineLimit, partName, takesTests as picks, usesPlaceholder } from './commands.mjs'
import { programOf } from './programs.mjs'
import { moving, reachedBy } from './reached.mjs'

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
  if (step.systems && !step.systems.includes(ctx.system)) return skip(step, `only for ${step.systems.join(' and ')}, and this is ${ctx.system}`, { elsewhere: true })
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
/** How often a step's tests run, `{ least, most, minutes }`. Only the builder repeats them: one that fails now and then is found where it is written. */
const repeatsOf = (step, ctx) => (ctx.mode === 'own' ? step.repeats : { least: 1, most: 1 })
/** The browsers of a run: a milestone has all of them, every other run the slices' own. */
const browsersOf = (step, ctx) => (ctx.mode === 'full' ? step.browsers?.full : step.browsers?.slice)
/** A milestone runs everything once, so it has to show every failure the first time. The other runs may give up early. */
const stopAfterOf = (step, ctx) => (ctx.mode === 'full' ? 0 : (step.stopAfter ?? 0))
const valuesOf = (step, ctx) => ({
  base: ctx.base, slice: ctx.slice, logs: ctx.logs, root: ctx.root, coverage: ctx.config.verify.coverage,
  repeats: repeatsOf(step, ctx).least, stopAfter: stopAfterOf(step, ctx), changedDir: `${folderOf(ctx)}/${step.id}-files`,
})
/** The values that differ between the commands of one step. */
const valuesOfPart = (step, ctx, nth) => ({ step: partName(step.id, nth), report: `${folderOf(ctx)}/${partName(step.id, nth)}.xml` })

/**
 * Whether these words judge the coverage that the slice owes: 'judged' for all of it, 'part' for some of its files,
 * 'missing' for none, 'none' when it wrote nothing to measure. Undefined for a step without a limit.
 */
function gateOf(step, ctx, { whole, sources }) {
  if (!step.coverageArgs || ctx.mode === 'own') return undefined
  if (whole) return 'judged'
  const owed = present(moving(ctx, ctx.changed), matcher(step.sources))
  if (!owed.length) return 'none'
  if (!sources.length) return 'missing'
  return owed.every((p) => sources.includes(p)) ? 'judged' : 'part'
}

/** A planned step: its commands in full, and what they were chosen from. */
function job(step, ctx, argv, why, { files = [], tests = [], reasons = {}, whole = false, because, extra = [], split, sources = files.filter(matcher(step.sources)), gate = gateOf(step, ctx, { whole, sources }) } = {}) {
  // Their names may not fit on a command line: then the patterns that the step gives for them. What changed is judged.
  const isLong = !whole && step.coverageArgs && lineLength(sources) > lineLimit() / 3
  const covered = isLong ? step.sources.filter((p) => !p.startsWith('!')) : sources
  const lists = { files, tests, sources: covered, browsers: browsersOf(step, ctx), rules: ctx.config.scan?.semgrepRules ?? [] }
  const more = Object.entries(step.argsIf).flatMap(([file, words]) => (ctx.exists(file) ? words : []))
  const withCoverage = [...argv, ...(!whole && step.coverageArgs && sources.length ? step.coverageArgs : []), ...more]
  const name = picks(argv) ? 'tests' : 'files'
  // A list that is too long for one command goes in parts, and each part adds to what the ones before it have measured:
  // by the form for single tests after another run, or by changed-coverage.mjs, which judges with the last one.
  const later = argv === step.scoped && name === 'tests' && !step.coverageArgs && picks(step.rerun) ? [...step.rerun, ...more] : withCoverage
  // `split`: some of the tests have fewer browsers than others, and one command has one list for all of its tests.
  const commandsWith = (more) => {
    const context = { cwd: step.cwd, lists, values: { ...valuesOf(step, ctx), ...more } }
    const inParts = split?.map((part) => ({ ...context, lists: { ...lists, ...part } })) ?? [context]
    const own = inParts.flatMap((part) => inBatches(withCoverage, part, name, { later }))
    return [...extra, ...own.map((words, i) => expand(words, { values: valuesOfPart(step, ctx, extra.length + i) }))]
  }
  const commands = commandsWith()
  const isInParts = argv === step.scoped && Boolean(step.coverageArgs) && commands.length > 1
  const repeats = repeatsOf(step, ctx)
  // A runner that repeats by itself runs the least of them in one go, and each run more by a command of its own.
  const once = usesPlaceholder(argv, 'repeats') && repeats.most > 1 ? commandsWith({ repeats: 1 }) : null
  const isTest = step.tests ? matcher(step.tests) : () => false
  const handed = sorted([...tests, ...files.filter(isTest)])
  // One test at least has to run in each test file that the slice wrote or the agent named. A run of everything asks that
  // of the named ones only: some files are for a browser or a system that it does not have.
  const must = sorted([...(isWhole(ctx.mode) ? [] : present(ctx.changed, isTest)), ...ctx.named.filter(isTest)])
  const mustRun = whole ? must : must.filter((t) => handed.includes(t))
  return {
    id: step.id, run: true, why, commands, ...(once ? { once } : {}), repeats, stopAfter: stopAfterOf(step, ctx),
    ...(isInParts ? { inParts: true } : {}),
    ...(whole ? { whole: true } : {}),
    ...(because ? { because } : {}),
    ...(tests.length ? { tests, reasons } : {}),
    ...(files.length ? { files } : {}),
    ...(gate ? { gate } : {}),
    ...(step.tests && (whole || handed.length) ? { handed: whole ? 'all' : handed, mustRun } : {}),
    ...(usesPlaceholder(argv, 'changedDir') && !whole ? { copies: files } : {}),
  }
}

/** Whether a picture or another stored result belongs to a test: a part of its path begins with the test file's name. */
const belongsTo = (path, test) => path.split('/').some((part) => part.startsWith(posix.basename(test)))

/**
 * The own tests of a slice in a step: the test files it added or changed, those whose stored results ("golden") it added,
 * changed or deleted, and the ones the agent named.
 */
function ownTests(step, changed, named, ctx) {
  const isTest = matcher(step.tests)
  const reasons = {}
  for (const t of present(changed, isTest)) reasons[t] = 'added or changed'
  for (const { path } of changed.filter((c) => matcher(step.golden)(c.path)))
    for (const t of ctx.paths) if (isTest(t) && belongsTo(path, t)) reasons[t] ??= `its result ${path} changed`
  for (const t of named.filter(isTest)) reasons[t] ??= 'named'
  return reasons
}

/** All test files that a slice added, changed or named, or whose stored result it changed. */
export const ownOf = (ctx) => new Set(ctx.config.verify.steps.filter((s) => s.tests).flatMap((s) => Object.keys(ownTests(s, ctx.changed, ctx.named, ctx))))

/**
 * Which of a slice's own tests another step of the validator's run takes as well: with `sliceTests: "reached"` the tests of
 * the code that uses a file and those of the slice are one list, and no test runs twice. Gives the id of that step, or null.
 */
function takenBy(step, ctx) {
  if (ctx.mode !== 'check' || ctx.config.verify.sliceTests !== 'reached') return () => null
  ctx.others ??= ctx.config.verify.steps
    .filter((s) => !s.ownOnly && !notHere(s, ctx))
    .map((s) => ({ id: s.id, isTest: testsOf(s), plan: planned(s, ctx) }))
    .filter(({ plan }) => plan.run && !plan.notInstalled)
  return (t) => ctx.others.find(({ isTest, plan }) => (plan.handed && plan.handed !== 'all' ? plan.handed.includes(t) : (plan.handed || plan.whole) && isTest(t)))?.id ?? null
}

// ------------------------------------------------------------------ a change that reaches more tests than anybody names

const readerOf = (step) => matcher(step.inputs ?? ['**'])
/** Whether the runner itself finds the tests of the files it is given (vitest related, jest --findRelatedTests). */
const relates = (step) => Boolean(step.scoped) && !picks(step.scoped) && (step.picksTests || (Boolean(step.tests) && usesPlaceholder(step.scoped, 'file')))
/** Whether a step can run some of its tests only. After a repair the form for single tests is enough. */
const canChoose = (step, ctx, fix) =>
  Boolean(step.tests) && (picks(step.scoped) || relates(step) || (fix && (picks(step.rerun) || isWhole(ctx.mode))))
/** The steps of this run that choose among older tests. */
const choosers = (ctx, fix = false) =>
  (ctx[fix ? 'choosersOfFix' : 'choosers'] ??= ctx.config.verify.steps.filter((s) => !s.ownOnly && canChoose(s, ctx, fix) && !notHere(s, ctx)))
/** Whether all tests of a step depend on a file, by its `wholeWhen`. */
const holdsAll = (step, ctx, path) => matcher(step.wholeWhen ?? [])(path) && !ctx.selector.isAnyTest(path) && !ctx.selector.needsNoTest(path)

/** Why the main flows run beside the tests that are known, or null: a change that reaches more than anybody can name. */
function spreadOf(step, ctx, changed, { fix, hubs = [], placeless = [] }) {
  const given = ctx.selector.sharedReason(changed, !fix && ctx.sharedSlice)
  if (given) return given
  const reads = readerOf(step)
  const others = choosers(ctx, fix)
  const file = moving(ctx, changed).find((c) => reads(c.path) && others.some((s) => holdsAll(s, ctx, c.path)))
  if (file) return `every test of a suite depends on ${file.path}`
  if (hubs.length) return `most tests use ${hubs[0]}`
  return placeless.length ? `nobody can tell which tests use ${placeless[0]}` : null
}

/** Whether main flows of this run stand for the tests of a file that too many of them use. */
function flowsStandFor(step, ctx, path, hubs) {
  const { isShared, flowsOf } = ctx.selector
  const others = choosers(ctx)
  if (isShared(path) || others.some((s) => holdsAll(s, ctx, path))) return others.some((s) => (isShared(path) || readerOf(s)(path)) && flowsOf(s).length)
  return hubs.includes(path) && flowsOf(step).length > 0
}

/**
 * The changed files of a slice whose tests nobody can tell: `[{ path, steps }]`, with the steps that would run them. No
 * import and no area leads from such a file to a test, or too many of them depend on it and no main flow stands for them.
 * The validator names its tests, or says that there are none: a run that keeps silent about it does not count.
 */
export function untoldOf(ctx) {
  if (ctx.mode !== 'check') return []
  const { selector } = ctx
  const changed = moving(ctx, ctx.changed)
  const known = new Set()
  const open = new Map()
  // The guards run in every slice, whatever it changed, so they answer for no file.
  for (const step of ctx.config.verify.steps.filter((s) => s.tests && !s.ownOnly && s.kind !== 'guards' && !notHere(s, ctx))) {
    const { handed = [] } = planned(step, ctx)
    if (handed === 'all') for (const { path } of changed.filter((c) => readerOf(step)(c.path))) known.add(path)
    if (handed === 'all' || !canChoose(step, ctx, false)) continue
    const all = changed.filter((c) => holdsAll(step, ctx, c.path)).map((c) => c.path)
    const { known: found, hubs, unmapped, placeless } = relates(step)
      ? { known: handedTo(step, changed), hubs: [], unmapped: all, placeless: [] }
      : selector.related(step, changed)
    for (const path of found) known.add(path)
    if ([...ctx.paths].filter(matcher(step.tests)).every((t) => handed.includes(t))) continue // none is left out
    const nobodyKnows = (path) => placeless.includes(path) && !selector.isShared(path) && !choosers(ctx).some((s) => holdsAll(s, ctx, path))
    const reachesMany = (path) => hubs.includes(path) || all.includes(path)
    for (const path of unmapped)
      if (nobodyKnows(path) || (reachesMany(path) && !flowsStandFor(step, ctx, path, hubs))) open.set(path, [...(open.get(path) ?? []), step.id])
  }
  return [...open].filter(([path]) => !known.has(path)).map(([path, steps]) => ({ path, steps }))
}

/** The changed files in which nothing that runs has changed, and that a step of tests reads: it had nothing to run for them. */
export const stillOf = (ctx) =>
  isWhole(ctx.mode) ? [] : ctx.changed
    .filter((c) => !c.deleted && ctx.selector.isStill(c) && ctx.config.verify.steps.some((s) => s.tests && !notHere(s, ctx) && readerOf(s)(c.path)))
    .map((c) => c.path)

/**
 * The changed files that a runner gets which finds the tests of a file itself. What all of its tests depend on is kept
 * from it: a runner may take its own settings, a lockfile or a set-up file for a change of everything.
 */
function handedTo(step, changed) {
  const isFile = matcher(step.files.length ? step.files : (step.inputs ?? ['**']))
  const [isTest, isForAll] = [matcher(step.tests), matcher(step.wholeWhen ?? [])]
  return present(changed, (p) => isFile(p) && (isTest(p) || !isForAll(p)))
}

/** Takes the older tests out that the validator leaves out with a reason. What is the slice's own stays. */
function leaveOut(ctx, reasons, own) {
  for (const t of Object.keys(reasons)) {
    if (own[t] || !ctx.leftOut?.has(t)) continue
    delete reasons[t]
    ctx.dropped.add(t)
  }
}

/** What a step runs for `changed`, once it is clear that it can run at all. `fix`: the change is a fix after a run. */
function forChange(step, ctx, changed, { fix = false, named = ctx.named } = {}) {
  const word = fix ? 'the fix' : 'the slice'
  const touches = matcher(step.inputs ?? ['**'])
  const touched = changed.some((c) => touches(c.path))
  const wholeFile = step.command && step.wholeWhen ? changed.find((c) => matcher(step.wholeWhen)(c.path)) : null
  const whole = (why, because) => job(step, ctx, step.command, why, { whole: true, because })
  if (step.runIfMissing && !ctx.exists(step.runIfMissing)) return whole(`${step.runIfMissing} is not there`)
  if (step.runIfMissing && !touched && !ctx.isInstalled(step)) return whole(`${step.runIfMissing} was not made from these ${step.inputs[0]}`)

  if (step.picksTests && (step.ownOnly || ctx.mode === 'own')) {
    const reasons = ownTests(step, changed, named, ctx)
    if (fix) {
      const mine = ownTests(step, ctx.changed, ctx.named, ctx)
      for (const [t, why] of ctx.selector.related(step, changed).tests) if (mine[t]) reasons[t] ??= why
    }
    const takes = takenBy(step, ctx)
    const all = Object.keys(reasons).sort()
    const tests = all.filter((t) => !takes(t))
    if (all.length && !tests.length) return skip(step, `${[...new Set(all.map(takes))].join(' and ')} runs the slice's own tests too`)
    if (!tests.length) return skip(step, fix ? 'the fix reaches none of its tests' : 'the slice has no test of its own here')
    return job(step, ctx, step.scoped ?? step.command, `${tests.length} test file(s) of the slice`, { tests, reasons })
  }

  // A slice never runs a whole suite of tests, and after a repair nobody does: where all of them depend on a file, the
  // main flows stand for them. Only a step that cannot run single tests has no other way.
  const single = picks(step.rerun) ? step.rerun : picks(step.scoped) ? step.scoped : null
  if (wholeFile && !canChoose(step, ctx, fix)) return whole(`${word} changed ${wholeFile.path}, which all of it depends on`, wholeFile.path)

  if (relates(step)) {
    const shared = spreadOf(step, ctx, changed, { fix })
    const flows = shared ? ctx.selector.flowsOf(step) : []
    const files = sorted([...handedTo(step, changed), ...named.filter(matcher(step.tests)), ...flows])
    const unmapped = changed.filter((c) => holdsAll(step, ctx, c.path)).map((c) => c.path)
    const more = { ...(unmapped.length ? { unmapped } : {}), ...(shared ? { shared, mainFlows: flows } : {}) }
    if (!files.length) return skip(step, `${word} changed no file it follows`, more)
    const sources = present(changed, matcher(step.sources))
    return { ...job(step, ctx, step.scoped, `the tests related to ${files.length} changed file(s)`, { files, sources }), ...more }
  }

  const chooses = fix ? single : step.scoped
  if (step.tests && picks(chooses)) return chosenTests(step, ctx, changed, chooses, { fix, touched, named })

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
  const input = changed.find((c) => touches(c.path)).path
  const hasTests = step.tests || step.kind === 'unit'
  return whole(`${word} changed ${input}${hasTests ? ', and the step has no "scoped" that takes single test files, so all of it' : ''}`, input)
}

/** A step that gets its test files from us: browser tests, or a runner without a "related" feature. */
function chosenTests(step, ctx, changed, argv, { fix, touched, named }) {
  const own = ownTests(step, changed, named, ctx)
  const reasons = { ...own }
  const { tests: found, hubs, unmapped, placeless } = ctx.selector.related(step, changed, { everyUser: isWhole(ctx.mode) })
  for (const [t, why] of found) reasons[t] ??= why
  const shared = spreadOf(step, ctx, changed, { fix, hubs, placeless })
  const flows = shared ? ctx.selector.flowsOf(step) : []
  for (const t of flows) reasons[t] ??= `main flow: ${shared}`
  const count = Object.keys(reasons).length
  leaveOut(ctx, reasons, own)
  const tests = Object.keys(reasons).sort()
  const more = {
    ...(unmapped.length ? { unmapped } : {}),
    ...(shared ? { shared, mainFlows: flows } : {}),
  }
  if (!tests.length && count) return skip(step, 'its tests were left out, with the reason', more)
  const word = fix ? 'the fix' : 'the slice'
  if (!tests.length && touched && !moving(ctx, changed).some((c) => readerOf(step)(c.path))) return skip(step, `${word} changed nothing that runs in what it reads: comments or types alone`, more)
  if (!tests.length) return skip(step, touched ? 'no test is known for what changed: name them with --specs' : `${word} changed none of its inputs`, more)
  const isSource = matcher(step.sources)
  const files = present(changed, (p) => isSource(p) || matcher(step.files)(p))
  const reached = reachedBy(step, ctx, changed, tests.filter((t) => own[t] || flows.includes(t)))
  return { ...job(step, ctx, argv, `${tests.length} test file(s) for what changed`, { files, tests, reasons }), ...reached, ...more }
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
 * `sinceGreen` are the files that changed since it was green last, when it was once and is red now.
 */
export function planFix(step, ctx, before, fixed, sinceGreen) {
  const now = planStep(step, ctx)
  // What no test is known for is a fact about the whole slice, not about the last fix. A step that ran whole has no such
  // code of its own: there it is what the fixes have changed.
  const { unmapped: ofTheFix, ...plan } = afterFix(step, ctx, now, before, fixed, sinceGreen)
  const unmapped = now.whole ? ofTheFix : now.unmapped
  return unmapped ? { ...plan, unmapped } : plan
}

/**
 * What a step with a coverage limit runs after a red run that was measured: the failed tests, those of the repaired code,
 * and those of what was never measured. It adds to what is kept, so the limit is judged for all that is owed. Null when
 * nothing is kept, or when the red run did not run to its end.
 */
function onTopOfMeasured(step, ctx, { before, again, failed, fixed }) {
  // What a test had shown that is gone counts no longer, and nobody can take it out of the sum.
  const isGone = fixed.some((c) => c.deleted && matcher(step.tests)(c.path))
  if (!step.scoped || isGone || (before.unnamed && !before.onlyLimit)) return null
  const measured = ctx.measured?.(step)
  if (!measured?.size) return null
  const owed = present(moving(ctx, ctx.changed), matcher(step.sources))
  const open = owed.filter((p) => !measured.has(p))
  const more = { sources: owed, gate: 'judged' }
  const why = `${failed.length} test file(s) that failed, and those of what changed since; the rest was measured`
  const reasons = { ...Object.fromEntries(failed.map((t) => [t, 'it failed'])), ...(again.reasons ?? {}) }
  if (picks(step.scoped)) {
    const known = Object.fromEntries(ctx.selector.related(step, open.map((path) => ({ path })), { everyUser: isWhole(ctx.mode) }).tests)
    leaveOut(ctx, known, reasons)
    for (const [t, reason] of Object.entries(known)) reasons[t] ??= reason
    const tests = Object.keys(reasons).sort()
    return tests.length ? { ...job(step, ctx, step.scoped, why, { ...more, tests, reasons }), joins: true } : null
  }
  const files = sorted([...(again.files ?? []), ...failed, ...open])
  return files.length ? { ...job(step, ctx, step.scoped, why, { ...more, files }), joins: true } : null
}

/**
 * The changed file that says what the coverage counts, or undefined. What was measured before it holds no longer: lines
 * that do not count any more would stay in the figure, and new ones would stay out of it.
 */
function countsAnew(step, { gate }, fixed) {
  const counts = step.coverageArgs ? gate && gate !== 'none' : step.coverageSettings
  return counts ? fixed.find((c) => matcher(step.coverageSettings ?? step.wholeWhen ?? [])(c.path)) : undefined
}

function afterFix(step, ctx, now, before, fixed, sinceGreen) {
  const removed = (before?.failedFiles ?? []).filter((f) => !ctx.exists(f))
  const more = removed.length ? { removedTests: removed } : {}
  const anew = (why) => ({ ...now, why: `${why}; ${now.why}`, ...more })
  if (!now.run) return { ...now, ...more }
  if (before?.ok === undefined) return anew('it had not run')
  if (before.settings !== settingsId(step)) return { ...anew('its settings changed'), measuresAnew: true }

  const isTest = step.tests ? matcher(step.tests) : () => false
  // What the whole run of a milestone or a checkpoint has shown is not shown a second time.
  const isOver = isWhole(ctx.mode) && Boolean(step.tests)
  const rules = countsAnew(step, now, fixed)
  // Without words of its own for the coverage every form of the step judges it, and a few tests alone would miss the limit.
  if (rules && (!isOver || step.coverageArgs?.length === 0)) return { ...anew(`${rules.path} says what the coverage counts`), measuresAnew: true }
  // Only all of its tests can measure it then. That comes once, by --steps, when the last fix is in.
  const waits = isOver && Boolean(step.coverageArgs?.length) && (Boolean(rules) || (before.ok && before.gate === 'missing'))
  const open = waits ? { gate: 'missing', measuresAnew: true } : {}
  const unseen = ctx.named.filter((t) => before.handed !== 'all' && !before.handed?.includes(t))
  const again = forChange(waits ? { ...step, coverageArgs: undefined } : step, ctx, fixed, { fix: true, named: [...ctx.fresh, ...unseen] })
  if (before.ok) {
    if (!isOver && now.gate === 'judged' && fixed.some((c) => c.deleted && isTest(c.path))) return anew('a test is gone, and only all of them show the coverage')
    if (!isOver && !again.run && now.gate === 'judged' && present(moving(ctx, fixed), matcher(step.sources)).length) return anew('the fix wrote code that no test is known for')
    const { unmapped } = again
    if (again.run) return { ...again, ...(step.coverageArgs && !waits ? { joins: true } : open) }
    return { id: step.id, run: false, kept: true, why: `green before the fix; ${again.why}`, ...(unmapped ? { unmapped } : {}), ...open }
  }
  // A linter or a scan that is red does not say of each file whether it was green. What was green before stays so.
  const since = !step.tests && sinceGreen?.length ? forChange(step, ctx, sinceGreen, { fix: true }) : null
  if (since?.files) return { ...since, why: `it was red; ${since.files.length} file(s) changed since it was green`, ...more }
  if (before.repeats < now.repeats.least) return anew(`it was red in round ${before.repeats} of ${now.repeats.least}, so the others have not run as often as asked`)
  const failed = (before.failedFiles ?? []).filter((f) => ctx.exists(f))
  if (now.gate && now.gate !== 'none' && !waits) {
    const joined = onTopOfMeasured(step, ctx, { before, again, failed, fixed })
    if (joined) return { ...joined, ...more }
    if (!isOver) return anew('it was red, and nothing of its coverage was kept')
  }
  const argv = picks(step.rerun) ? step.rerun : picks(step.scoped) ? step.scoped : null
  if (again.whole) return { ...again, ...more, ...open }
  if (!argv || !failed.length || before.unnamed) return anew('it was red')
  const reasons = { ...Object.fromEntries(failed.map((t) => [t, 'it failed'])), ...(again.reasons ?? {}) }
  // A runner that finds related tests has the changed test files already, and no test runs twice.
  const byFile = again.run && !again.tests ? again.commands : []
  const tests = Object.keys(reasons).filter((t) => !byFile.length || !again.handed?.includes(t)).sort()
  if (!tests.length) return { ...again, why: `${failed.length} test file(s) that failed, all changed since; ${again.why}`, ...more, ...open }
  const plan = job(step, ctx, argv, `${failed.length} test file(s) that failed, and what the fix reaches`, {
    tests, reasons, extra: byFile, split: whereTheyFailed(tests, again.mainFlows ?? [], before.failedIn?.filter((name) => !ctx.goneCells.has(name)), browsersOf(step, ctx)),
  })
  for (const key of ['handed', 'mustRun']) if (byFile.length) plan[key] = sorted([...(plan[key] ?? []), ...(again[key] ?? [])])
  const { shared, mainFlows, reached } = again
  const inWhole = reached ? { reached: { ...reached, whole: sorted([...reached.whole, ...failed]) } } : {}
  return { ...plan, ...inWhole, ...(shared ? { shared, mainFlows } : {}), ...more, ...open }
}

/**
 * The cells of `plan.testMatrix`, `<browser>-<size>`, as the browser tests name their projects: `{ cells, gone, added }`,
 * with what the project has given up or taken in since the run `joined`. Nothing can fail any more at a size that is gone.
 */
export function cellsSince(config, joined) {
  const { browsers = [], viewports = [] } = config.plan?.testMatrix ?? {}
  const cells = browsers.flatMap((browser) => viewports.map(({ name }) => `${browser}-${name}`))
  const before = joined?.cells ?? cells
  const both = (one, other) => [...new Set([...(one ?? []), ...other])]
  return {
    cells,
    gone: both(joined?.goneCells, before.filter((c) => !cells.includes(c))).filter((c) => !cells.includes(c)),
    added: both(joined?.newCells, cells.filter((c) => !before.includes(c))).filter((c) => cells.includes(c)),
  }
}

/**
 * A failed test runs again in the browsers it failed in; the main flows, which stand for all the others, in every one.
 * So does a test when none of its browsers is left.
 */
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
    if (!tests || off || plan.notSetUp || plan.elsewhere || !modes.includes(mode)) return []
    const all = [...paths].filter(matcher(tests)).length
    const again = !plan.run ? 0 : plan.handed === 'all' ? all : (plan.handed ?? []).length
    return again < all ? [`${plan.id}: ${all - again} of its ${all} test files`] : []
  })
}
