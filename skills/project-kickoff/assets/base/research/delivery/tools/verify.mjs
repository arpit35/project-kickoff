#!/usr/bin/env node
// The checks of a slice or a milestone, from delivery.config.json and steps/*.json. Which tests run where, and why, is
// in research/plan/delivery-process.md, section 15; every flag and setting is in README.md beside this file.
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'

import { onSignal, runAsProgram, short } from './lib/cli.mjs'
import { SYSTEMS, inOrder, isWhole, loadConfig } from './lib/config.mjs'
import { execute } from './lib/execute.mjs'
import { ASK, notesOf, openFiles, ownLeftOut, readersOf, runByNone, testsOf, unscanned, whyNotFinal } from './lib/final.mjs'
import { laneEnv, laneOf } from './lib/lanes.mjs'
import { matcher } from './lib/globs.mjs'
import { describeLoad } from './lib/load.mjs'
import { measuredFile, measuredIn } from './lib/measured.mjs'
import { olderTexts } from './lib/older.mjs'
import { carried, wholeRun, wideSteps } from './lib/pass.mjs'
import { cellsSince, notAgain, ownOf, planFix, planStep, stillOf, untoldOf } from './lib/plan.mjs'
import { readJson } from './lib/processes.mjs'
import { isHere, missingPrograms, waysOut } from './lib/programs.mjs'
import { keepReached } from './lib/reached.mjs'
import {
  ROOT, UsageError, changedSince, commitOf, emptyTree, findBase, fingerprint, mapChanges, marked, slashes, treeMap,
} from './lib/repo.mjs'
import { endRunning } from './lib/runner.mjs'
import { importSettings, makeSelector, namedFiles } from './lib/select.mjs'
import { dropShortWaits } from './lib/short-waits.mjs'
import { shownCommand, withoutPython } from './lib/spawn.mjs'
import { checkVersions } from './lib/versions.mjs'
import {
  ALONE, factsOf, freshState, isInstalled, keepTrees, loadState, loadTree, logsOf, newRun, newestState, relativeLogs,
  saveState, statusOf, union,
} from './lib/state.mjs'

const ME = 'node research/delivery/tools/verify.mjs'
/** What --help says about checkpoints, in a project that has them. */
const CHECKPOINT = `
  --checkpoint              every test of every kind in the slices' browser, and every scan: between two slices, for the
                            milestone in work (--slice names another)`
const helpFor = (hasCheckpoints) => `usage: ${ME} --slice <S-001 | M0 | T1> <what> [options]

what:
  --own                     the builder's check: the test files the slice added or changed, the quick checks, the build
  --check                   the validator's check: the same tests once more with the validator's own, the older ones of
                            the code that uses what changed (verify.sliceTests), and what else the slice answers for
  --full                    everything, for a milestone${hasCheckpoints ? CHECKPOINT : ''}
  --after-fix [--specs …]   after a fix: what failed and what the fix reaches, merged into the newest run
  --resume                  finish a run that stopped, on the same tree
  --steps <a,b>             these steps alone; on the tree of the newest run, merged into it with the ones that waited
  --list-steps              with any of the above: print the plan, run nothing
  --load-table              how long each step of the newest run took, and how busy the computer was
options:
  --tests, --specs <files>  older test files to add, from the repository's root; "none" when a search has found none
  --leave-out <files> --why "<reason>"
                            with --check and its --after-fix: older tests that the tool chose and that prove nothing here
  --base <commit>           the commit before the slice's work (default: from the brief, the branch, or HEAD)
  --again "<why>"           a second whole run${hasCheckpoints ? ' of a milestone or a checkpoint' : ' of a milestone'}, which is refused without a reason
With ${hasCheckpoints ? '--own, --check, --checkpoint' : '--own, --check'} or --full, --after-fix, --resume and --steps take that run instead of the newest one.
exit: 0 it counts (final; for --steps alone: green), 1 it does not, 2 wrong use, 4 stopped early
The last line says what keeps it from being final and how to go on.`

/** The help, also when the settings have a mistake in them: then it names every run. */
function helpHere() {
  try {
    return helpFor(loadConfig().verify.checkpointEvery > 0)
  } catch {
    return helpFor(true)
  }
}

/** The milestone whose slices are being built: the first in the plan's order that is not done. */
const milestoneInWork = () => {
  const open = readJson(join(ROOT, 'research/plan/milestones.json'))?.milestones?.find((m) => m.status !== 'done')
  if (!open) throw new UsageError('no milestone in research/plan/milestones.json is open: name one with --slice, such as --slice M1')
  return open.id
}

export function parseArgs(argv) {
  const args = { tests: [], specs: [], steps: [], leaveOut: [] }
  const lists = { '--tests': 'tests', '--specs': 'specs', '--steps': 'steps', '--leave-out': 'leaveOut' }
  const flags = { '--own': 'own', '--check': 'check', '--checkpoint': 'checkpoint', '--full': 'full' }
  for (let i = 0; i < argv.length; i++) {
    const word = argv[i]
    if (word === '--help' || word === '-h') args.help = true
    else if (flags[word]) {
      if (args.mode) throw new UsageError(`${word} and --${args.mode} do not go together`)
      args.mode = flags[word]
    } else if (['--after-fix', '--resume', '--list-steps', '--load-table'].includes(word))
      args[word.slice(2).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = true
    else if (['--slice', '--base', '--again', '--why'].includes(word)) {
      args[word.slice(2)] = argv[++i]
      if (!argv[i] || argv[i].startsWith('--')) throw new UsageError(`${word} needs a value`)
    } else if (lists[word]) {
      const from = i
      while (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) args[lists[word]].push(argv[++i])
      if (i === from) throw new UsageError(`${word} needs a list (or "none")`)
    } else throw new UsageError(`unknown argument ${word}; --help lists them all`)
  }
  if (args.help) return args
  args.steps = args.steps.flatMap((s) => s.split(',')).filter(Boolean)
  if (args.mode === 'checkpoint') {
    if (!loadConfig().verify.checkpointEvery)
      throw new UsageError('this project has no checkpoints: verify.checkpointEvery is 0. The milestone\'s pass is the first run of everything')
    args.slice ??= milestoneInWork()
  }
  if (!/^[A-Z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)*$/.test(args.slice ?? '')) throw new UsageError('--slice needs an id such as S-001, M0 or T1')
  const kinds = [args.afterFix && '--after-fix', args.resume && '--resume', args.steps.length && '--steps'].filter(Boolean)
  if (kinds.length > 1) throw new UsageError(`${kinds.join(' and ')} do not go together`)
  if (args.loadTable) return args
  if (!kinds.length && !args.mode) {
    if (!args.listSteps) throw new UsageError('say what to run: --own, --check, --full, --after-fix, --resume or --steps')
    args.mode = 'check'
  }
  if (args.again && (args.afterFix || args.resume)) throw new UsageError('--again is for a whole run, or for --steps')
  if (Boolean(args.leaveOut.length) !== Boolean(args.why)) throw new UsageError('--leave-out <files> and --why "<reason>" go together')
  if (args.leaveOut.length && (args.resume || args.steps.length || (args.mode ?? 'check') !== 'check'))
    throw new UsageError('--leave-out is for --check and its --after-fix')
  args.kind = args.afterFix ? 'after-fix' : args.resume ? 'resume' : args.steps.length ? 'steps' : 'run'
  return args
}

const say = (value) => console.log(JSON.stringify(value))

/** What the planning needs to know about the tree, the slice and this machine. */
function contextOf({ args, config, mode, folder, map, base, named, fresh, leftOut, goneCells }) {
  const paths = new Set(Object.keys(map))
  const read = (p) => {
    try {
      return readFileSync(join(ROOT, p), 'utf8')
    } catch {
      return null // deleted, or a submodule
    }
  }
  const planned = readJson(join(ROOT, 'research/plan/slices.json'))?.slices?.find((s) => s.id === args.slice)
  const changed = changedSince(base)
  const before = config.verify.chooseBy === 'name' ? olderTexts({ slice: args.slice, base, changed, isCode: importSettings(config.verify.imports, paths) }) : undefined
  return {
    config, mode, folder, base, paths, slice: args.slice, root: slashes(ROOT), logs: slashes(logsOf(args.slice)),
    changed, named, fresh, leftOut: new Set(leftOut.map((l) => l.test)), dropped: new Set(),
    sharedSlice: planned?.sharedCode === true, system: SYSTEMS[process.platform] ?? process.platform, goneCells: new Set(goneCells),
    selector: makeSelector({ config, paths, read, before }),
    exists: (p) => existsSync(join(ROOT, p)),
    hasProgram: isHere,
    isInstalled: (step) => isInstalled(step, map),
    measured: (step) => measuredIn(measuredFile(join(logsOf(args.slice), folder), step.id), map),
  }
}

const wayOn = (args, state) => ({
  anew: `${ME} --slice ${args.slice} --${state.mode}`,
  resume: `${ME} --slice ${args.slice} --${state.mode} --resume`,
  afterFix: `${ME} --slice ${args.slice} --${state.mode} --after-fix`,
})
const goingOn = (args, state) => {
  if (state && statusOf(state) === 'running')
    throw new UsageError(`a run of ${args.slice} --${state.mode} is going on (process ${state.run.pid})`)
}

/** The base, the mode and the run to go on with; for a run that starts anew there is none. */
function startingPoint(args, config, treeId) {
  const { steps } = config.verify
  const found = args.kind === 'run' && (args.listSteps || !isWhole(args.mode)) ? null : args.mode ? loadState(args.slice, args.mode) : newestState(args.slice)
  goingOn(args, found)
  if (args.kind === 'run' && !args.listSteps) goingOn(args, loadState(args.slice, args.mode))
  const ways = found && wayOn(args, found)
  const last = args.kind === 'run' ? wholeRun(found, { steps, treeId, again: args.again, ways }) : found
  if (args.kind === 'steps') wideSteps(found, { ids: args.steps, steps, treeId, again: args.again, ways })
  // Steps by themselves belong to the run of this very tree, or to none.
  const joined = args.kind === 'steps' && !(last?.run.treeId === treeId && last.run.status === 'ended') ? null : last
  if (!joined && (args.afterFix || args.resume))
    throw new UsageError(`${args.slice} has no run to go on with: start one with --own, --check or --full`)
  if (joined && args.base && commitOf(args.base) !== joined.base)
    throw new UsageError(`that run began at ${joined.base.slice(0, 12)}; for another --base start a new one`)
  const mode = last?.mode ?? args.mode ?? 'check'
  if (last && !args.base) return { joined, mode, base: last.base, baseFrom: last.baseFrom }
  const { base, from } = isWhole(mode)
    ? { base: emptyTree(), from: 'the empty tree: everything counts as changed' }
    : findBase({ given: args.base, slice: args.slice, defaultBranch: config.defaultBranch })
  return { joined, mode, base, baseFrom: from }
}

/** The older tests that the validator leaves out, `[{ test, why }]`: those of this run so far, and the ones of `args`. */
function leftOutOf(args, { config, paths, joined, mode }) {
  const { steps } = config.verify
  const before = joined?.leftOut ?? []
  if (!args.leaveOut.length) return before
  if (mode !== 'check') throw new UsageError('--leave-out is for --check and its --after-fix')
  const wanted = namedFiles(args.leaveOut, { paths, steps: steps.filter((s) => s.modes.includes(mode)), where: `--${mode}` })
  return [...before.filter((l) => !wanted.includes(l.test)), ...wanted.map((test) => ({ test, why: args.why }))]
}

/** Refuses to leave out what a slice has to prove, and what the tool did not choose. */
function checkLeftOut(args, { config, ctx, joined, leftOut }) {
  if (!args.leaveOut.length) return
  const own = ownOf(ctx)
  const guards = config.verify.steps.filter((s) => s.kind === 'guards').map(testsOf)
  const red = new Set(Object.values(joined?.steps ?? {}).filter((r) => r.ok === false).flatMap((r) => r.failedFiles ?? []))
  for (const { test } of leftOut) {
    const why = own.has(test) ? 'it is one of the slice\'s own tests, or was named' : guards.some((runs) => runs(test)) ? 'it is a guard'
      : red.has(test) ? 'it is red in this run: repair what it found, or say in the report whose defect it is' : null
    if (why) throw new UsageError(`${test} cannot be left out: ${why}`)
    if (!ctx.dropped.has(test) && !joined?.leftOut?.some((l) => l.test === test))
      throw new UsageError(`${test} is not among the older tests that this run chose; --list-steps shows them. A runner that finds its tests itself leaves none out`)
  }
}

/**
 * The changed files whose tests nobody can tell, and those that have an answer: a test was named of a step that reads the
 * file, or "none". An answer holds for the files that are open when it is given.
 */
function answersOf(args, { config, ctx, joined, fresh }) {
  const untold = untoldOf(ctx)
  const saysNone = [...args.tests, ...args.specs].flatMap((w) => w.split(',')).includes('none')
  const isNamed = ({ steps }) => fresh.some((t) => config.verify.steps.some((s) => steps.includes(s.id) && matcher(s.tests)(t)))
  const paths = untold.map((u) => u.path)
  const told = union((joined?.told ?? []).filter((p) => paths.includes(p)), untold.filter((u) => saysNone || isNamed(u)).map((u) => u.path))
  return { untold: paths, told, still: stillOf(ctx) }
}

/** Decides the run: its state and the plan of each step, by id. Writes nothing. */
function decide(args, config) {
  const { steps, records } = config.verify
  const map = treeMap({ records })
  const treeId = fingerprint(map)
  const paths = new Set(Object.keys(map))
  const { joined, mode, base, baseFrom } = startingPoint(args, config, treeId)
  const fresh = namedFiles([...args.tests, ...args.specs], { paths, steps: steps.filter((s) => s.modes.includes(mode)), where: `--${mode}` })
  // A test that was named once stays named, or the run would forget it when its step had to wait.
  const before = joined?.named ?? []
  const named = union(before.filter((p) => paths.has(p)), fresh)
  const leftOut = leftOutOf(args, { config, paths, joined, mode })
  // Steps of a milestone that are named before its whole run are the first part of it, and not a run of their own.
  const isPart = isWhole(mode) && args.mode && !loadState(args.slice, mode)
  const folder = args.kind === 'steps' && !joined && !isPart ? ALONE : mode
  const { cells, gone: goneCells, added: newCells } = cellsSince(config, joined)
  const ctx = contextOf({ args, config, mode, folder, map, base, named, fresh, leftOut, goneCells })
  const planned = plansFor(args, { config, ctx, joined, map, treeId, paths, mode, fresh })
  checkLeftOut(args, { config, ctx, joined, leftOut })
  const own = ownOf(ctx)
  return {
    mode, folder, map, treeId, base, baseFrom, joined, named, gone: before.filter((p) => !paths.has(p)), changed: ctx.changed,
    leftOut: leftOut.filter((l) => paths.has(l.test) && !own.has(l.test)), ofCells: { cells, goneCells, newCells }, ...answersOf(args, { config, ctx, joined, fresh }), ...planned,
  }
}

/** The plan of each step for the kind of run: `{ plans }`, and after a repair the files it changed and what does not run again. */
function plansFor(args, { config, ctx, joined, map, treeId, paths, mode, fresh }) {
  const { steps } = config.verify
  if (args.kind === 'run') return { plans: steps.map((s) => carried(s, joined?.steps[s.id], planStep(s, ctx))) }
  if (args.kind === 'steps') return { plans: plansOfNamed(args, config, ctx, joined) }

  const changedIn = new Map()
  const fixedSince = (id) => {
    if (!changedIn.has(id)) changedIn.set(id, marked(mapChanges(loadTree(args.slice, id), map)))
    return changedIn.get(id)
  }
  const fixed = fixedSince(joined.run.treeId)
  if (args.kind === 'resume') {
    if (statusOf(joined) === 'ended') throw new UsageError(`the run of ${args.slice} --${mode} has ended; there is nothing to finish`)
    if (fixed.length)
      throw new UsageError(`the tree is not the one the run began on (${short(fixed.map((c) => c.path)).join(', ')}): put it back, or go on with ${wayOn(args, joined).afterFix}`)
    return { plans: joined.run.todo.map((id) => joined.run.plans[id]) }
  }
  const isAnswer = args.tests.length + args.specs.length > 0 && openFiles(joined).length > 0
  if (!fixed.length && !fresh.length && !isAnswer)
    throw new UsageError(
      `nothing changed since that run${joined.run.status !== 'ended' ? `; finish it with ${wayOn(args, joined).resume}`
        : Object.values(joined.steps).some((r) => r.ok === false) ? ', so there is no fix to check; to run a red step once more use --steps'
          : ' and nothing in it is red'}`,
    )
  // Each step is seen from the tree its own result holds for: one that had to wait still owes the fix before this one.
  const plans = steps.map((s) => {
    const last = joined.steps[s.id]
    return planFix(s, ctx, last, fixedSince(last?.treeId ?? treeId), last?.greenTree && fixedSince(last.greenTree))
  })
  return { fixed, plans, notAgain: notAgain(plans, steps, paths, mode) }
}

/** The plans for --steps. In a run of the same tree a red one runs only what failed, and what waits goes on too. */
function plansOfNamed(args, config, ctx, joined) {
  const { steps, maxReruns } = config.verify
  const wrong = args.steps.find((id) => !steps.some((s) => s.id === id))
  if (wrong) throw new UsageError(`there is no step ${wrong}; the steps are ${steps.map((s) => s.id).join(', ')}`)
  const waiting = joined?.run.todo ?? []
  return steps.filter((s) => args.steps.includes(s.id) || waiting.includes(s.id)).map((s) => {
    if (waiting.includes(s.id)) return joined.run.plans[s.id]
    const before = joined?.steps[s.id]
    if (before?.ok !== false) return planStep(s, ctx)
    if ((before.sameTree ?? 0) >= maxReruns)
      throw new UsageError(`${s.id} ran ${maxReruns} times more on this tree already: running it again proves nothing, fix the cause`)
    return planFix(s, ctx, before, [])
  })
}

/** The state a decided run works on, ready to be executed. */
function openState(args, plan) {
  const { mode, folder, treeId, base, baseFrom, plans, joined, named, gone, untold, told, still, leftOut, ofCells } = plan
  if (args.kind === 'resume') {
    // Whoever resumes after red checks has decided to collect the other failures too, and the same for what the run was
    // stopped by before its first step.
    // Whoever goes on beside other tests knows that the computer is busy.
    const past = { programs: ['pastPrograms'], others: ['pastOthers'], beside: ['pastBeside', 'pastLoad'], load: ['pastLoad'] }[joined.run.stop?.by] ?? ['pastChecks']
    const pastContainers = union(joined.run.pastContainers, joined.run.stop?.by === 'containers' ? joined.run.stop.steps : [])
    joined.run = { ...joined.run, ...newRun({ pastContainers, ...Object.fromEntries(past.map((key) => [key, true])), stop: undefined }) }
    return joined
  }
  const past = args.again ? loadState(args.slice, folder)?.again ?? [] : []
  const state = joined ?? freshState({ slice: args.slice, name: folder, mode, base, baseFrom })
  if (args.again) state.again = [...past, args.again]
  if (folder === 'full' && (args.kind === 'run' || !joined)) state.complete = args.kind === 'run' // some steps alone are a part of it
  const todo = plans.filter((p) => p.run)
  state.run = newRun({
    kind: args.kind, treeId, pastChecks: args.kind === 'steps', pastPrograms: args.kind === 'steps',
    plans: Object.fromEntries(todo.map((p) => [p.id, p])), todo: todo.map((p) => p.id),
  })
  Object.assign(state, { named, untold, told, still, leftOut }, ofCells)
  state.removed = union(state.removed, [...gone, ...plans.flatMap((p) => p.removedTests ?? [])])
  for (const p of plans) {
    const old = state.steps[p.id]
    if (p.run && old?.skipped) delete state.steps[p.id]
    if (p.kept) Object.assign(old, { unmapped: p.unmapped }, p.gate ? { gate: p.gate } : {})
    if (p.measuresAnew) rmSync(measuredFile(join(logsOf(args.slice), folder), p.id), { force: true })
    if (p.run || p.kept || args.kind === 'steps') continue
    // A check that was red is not made good by taking its program, its folder or the check itself away.
    if (old?.ok === false && (p.notSetUp || p.notInstalled || p.later || p.off)) continue
    state.steps[p.id] = { step: p.id, skipped: p.why, ...factsOf(p) }
  }
  if (args.kind === 'after-fix') state.complete = false
  return state
}

const reasonsOf = (plans, wanted) => Object.fromEntries(plans.filter(wanted).map((p) => [p.id, p.why]))

function list(plan, verify) {
  const { steps } = verify
  const byId = new Map(plan.plans.map((p) => [p.id, p]))
  for (const step of inOrder(steps)) {
    const p = byId.get(step.id)
    if (!p) continue
    const commands = p.commands?.map((c) => shownCommand(c.join(' '), 600))
    const { id, commands: _words, once: _once, repeats, kept, reasons, copies: _copies, tests: _tests, handed: _handed, mustRun: _must, because: _file, joins: _joins, reached: _reached, ...rest } = p
    say({ step: id, ...rest, ...(kept ? { kept } : {}), ...(repeats?.most > 1 ? { repeats } : {}), ...(reasons ? { tests: reasons } : {}), ...(commands ? { commands } : {}) })
  }
  const idsWhere = (isOne) => plan.plans.filter(isOne).map((p) => p.id)
  const planned = (s) => byId.get(s.id) ?? {}
  const runs = (s) => Boolean(planned(s).run || planned(s).kept)
  const ran = (s) => runs(s) || (plan.mode === 'own' && planned(s).later === 'validator')
  const { none, later } = readersOf(plan.changed, verify, { ran, later: (s) => planned(s).later, untold: plan.untold, still: plan.still })
  const open = openFiles(plan)
  say({
    listed: true, mode: plan.mode, sliceTests: verify.sliceTests, base: plan.base, baseFrom: plan.baseFrom, changed: plan.changed.length,
    runs: steps.filter(runs).map((s) => s.id),
    // The suites that run whole although this is one slice, each with the file that brought it.
    ...(isWhole(plan.mode) ? {} : { runsWhole: Object.fromEntries(steps.filter((s) => planned(s).whole && (s.tests || s.kind === 'unit')).map((s) => [s.id, planned(s).because])) }),
    leftToValidator: idsWhere((p) => p.later === 'validator'),
    ...(verify.checkpointEvery ? { leftToCheckpoint: idsWhere((p) => p.later === 'checkpoint') } : {}),
    leftToMilestone: idsWhere((p) => p.later === 'milestone'),
    notSetUp: idsWhere((p) => p.notSetUp), notInstalled: idsWhere((p) => p.notInstalled),
    ...(plan.notAgain ? { notRunAgain: plan.notAgain } : {}),
    ...(open.length ? { testsToName: open, ask: `nobody can tell which older tests use these: ${ASK}` } : {}),
    ...(plan.leftOut.length ? { testsLeftOut: plan.leftOut } : {}),
    readByNoStep: none, readLater: later,
    testsOfNoStep: runByNone(plan.changed, verify),
    ownTestsLeftOut: isWhole(plan.mode) ? [] : ownLeftOut(plan.changed, verify, (s) => ran(s) || planned(s).notSetUp || planned(s).notInstalled),
    readByNoScan: unscanned(Object.keys(plan.map), verify),
  })
}

/** What to do after a run that does not count, in words or as commands. */
function nextOf(args, state, { config, red, brokenFlows }) {
  const ways = wayOn(args, state)
  const missing = missingPrograms(config.verify.steps.filter((s) => state.run.todo.includes(s.id)))
  const { status, stop } = state.run
  const before = {
    programs: waysOut(missing),
    others: 'end these when they are yours; ask when they are somebody else\'s',
    beside: `tests of another project are on this computer: ${short(stop?.runs ?? []).join('; ')}. Wait for their end, or ask the owner which of the two goes first. A milestone has the computer for itself`,
    containers: `${stop?.steps?.join(', ')} ${stop?.said}. End the ones that are yours (${stop?.end?.join('; ') || 'none is of this project: give the machine more, or the step a smaller dockerMemoryGB'}), then ${ways.resume}`,
    load: `wait, or end what is not needed: ${describeLoad(stop ?? {})}. A milestone has the computer for itself`,
  }[stop?.by]
  if (status === 'stopped' && before && !Object.values(state.steps).some((r) => r.ok !== undefined))
    return { first: before, thenAnew: ways.anew, goOnAnyway: ways.resume }
  if (status === 'stopped') return { ...(before ? { first: before } : {}), ...(stop?.by === 'files' ? {} : { goOnAnyway: ways.resume }), afterAFix: ways.afterFix }
  const open = openFiles(state)
  const afterFix = `${ways.afterFix}${open.length ? ' --specs <files, or none>' : ''}`
  if (state.mode === 'check' && brokenFlows.length >= config.verify.wideFailure) {
    const together = `${brokenFlows.length} main flows failed, so something they share is broken`
    return config.verify.checkpointEvery
      ? `${together}: fix that first, then run ${ME} --slice ${args.slice} --checkpoint once`
      : `${together}: read them together, repair the common cause in this slice, then ${afterFix}, and tell the coordinator`
  }
  // On a busy computer a test runs out of time without a fault in the change: twice at most, then it is read like any other.
  const late = red.filter((r) => r.beside && !(r.sameTree > 1))
  const bad = red.filter((r) => !late.includes(r))
  const ids = late.map((r) => r.step).join(',')
  const again = bad.length ? 'the next run has its tests too' : `${ways.anew} --steps ${ids} runs its failed tests once more on this tree, under the lock`
  const install = `${waysOut(missing)}. After an installation: ${ways.anew} --steps ${missing.flatMap((m) => m.steps).join(',')}`
  return [
    ...(ids ? [`${ids} ran out of time on a busy computer (${union(...late.map((r) => r.beside)).join('; ')}): ${again}. Name in the report what else ran, record the test as a defect, and go on`] : []),
    ...(bad.length ? [`read every failure, fix them together, then ${afterFix}`] : []),
    ...(open.length && !red.length ? [`search the older tests for what uses these files, then ${afterFix}`] : []),
    ...(missing.length ? [install] : []),
  ].join('. ')
}

/** The last line: whether the run counts, and if not, why and what to do. */
function finish(args, state, config) {
  const treeNow = fingerprint(treeMap({ records: config.verify.records }))
  const records = Object.values(state.steps)
  const red = records.filter((r) => r.ok === false)
  const changed = changedSince(state.base)
  const why = whyNotFinal(state, { config, treeNow, changed })
  const isFlow = matcher(config.verify.mainFlows)
  const brokenFlows = red.flatMap((r) => r.failedTests ?? []).filter((t) => t.file && isFlow(t.file))
  const advisories = join(logsOf(args.slice), 'advisories.md')
  state.final = why.length === 0
  state.ok = red.length === 0 && state.run.status === 'ended' && !state.run.todo.length && records.some((r) => r.ok)
  state.endedAt = new Date().toISOString()
  saveState(state)
  const next = nextOf(args, state, { config, red, brokenFlows })
  say({
    done: true, ok: state.ok, final: state.final, slice: args.slice, mode: state.mode,
    ...(state.mode === 'full' ? { complete: state.complete } : {}),
    ...(state.again ? { again: state.again } : {}),
    green: records.filter((r) => r.ok).length, red: red.map((r) => r.step),
    ...(why.length ? { notFinal: why } : {}),
    ...(state.run.stop ? { stopped: state.run.stop } : {}),
    ...notesOf(state, { config, changed }),
    ...(existsSync(advisories) ? { advisories: `${relativeLogs(args.slice)}/advisories.md` } : {}),
    ...(next ? { next } : {}),
    logs: relativeLogs(args.slice),
  })
  if (state.run.status === 'stopped') return 4
  return (state.name === ALONE ? state.ok : state.final) ? 0 : 1
}

/** The steps of a run as lines for a person: minutes, the mean of the processor, the most of the memory. */
function loadTable(args, steps) {
  const state = args.mode ? loadState(args.slice, args.mode) : newestState(args.slice)
  if (!state) throw new UsageError(`${args.slice} has no run yet`)
  const line = (cells) => cells.map((c, i) => (i ? String(c).padStart(11) : String(c).padEnd(28))).join('')
  console.log(`${args.slice} --${state.mode}, ${state.startedAt}`)
  console.log(line(['step', 'minutes', 'processor', 'memory', 'result']))
  for (const { id } of inOrder(steps)) {
    const { ok, durationS, load } = state.steps[id] ?? {}
    if (ok === undefined) continue
    console.log(line([id, (durationS / 60).toFixed(1), load ? `${load.processor}%` : '–', load ? `${load.memory}%` : '–', ok ? 'green' : 'red']))
  }
  return 0
}

export async function main(argv) {
  const args = parseArgs(argv)
  if (args.help) {
    console.log(helpHere())
    return 0
  }
  const ignored = dropShortWaits()
  if (ignored) say({ note: ignored })
  const config = loadConfig()
  if (args.loadTable) return loadTable(args, config.verify.steps)
  if (!config.verify.steps.length) throw new UsageError('there are no steps yet: they belong in research/delivery/steps/<part>.json')
  const plan = decide(args, config)
  if (args.listSteps) {
    list(plan, config.verify)
    return 0
  }
  const running = new Set(plan.plans.filter((p) => p.run).map((p) => p.id))
  checkVersions({ versions: config.verify.versions, steps: config.verify.steps.filter((s) => running.has(s.id)) })
  const state = openState(args, plan)
  keepReached(plan, join(logsOf(args.slice), plan.folder))
  saveState(state)
  keepTrees(state, plan.map, importSettings(config.verify.imports, new Set(Object.keys(plan.map))))
  const lane = laneOf(ROOT)
  say({
    run: args.kind === 'run' ? plan.mode : `${args.kind} (${plan.mode})`, slice: args.slice, base: plan.base.slice(0, 12),
    baseFrom: plan.baseFrom, changedFiles: plan.changed.length, ...(plan.fixed ? { fixedFiles: plan.fixed.length } : {}),
    ...(plan.notAgain?.length ? { notRunAgain: plan.notAgain } : {}),
    ...(lane ? { lane: lane.id } : {}), steps: inOrder(config.verify.steps).map((s) => s.id).filter((id) => state.run.todo.includes(id)),
  })
  const kept = plan.plans.filter((p) => p.kept).map((p) => p.id)
  const skipped = reasonsOf(plan.plans, (p) => !p.run && !p.kept)
  if (kept.length) say({ kept })
  if (Object.keys(skipped).length) say({ skipped })

  const told = (signal) => {
    endRunning()
    state.run.status = 'stopped'
    state.run.stop = { by: 'signal', signal }
    process.exit(finish(args, state, config))
  }
  onSignal(told)
  await execute({
    state, config, map: plan.map, folder: join(logsOf(args.slice), plan.folder), say,
    env: { ...withoutPython(), ...config.verify.env, ...laneEnv(lane) },
  })
  return finish(args, state, config)
}

runAsProgram(import.meta.url, 'verify', main, endRunning)
