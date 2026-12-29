// Runs what was planned: the cheap checks first, then the rest, one after another or in small groups, each heavy part
// under the machine lock. Stops early when going on makes no sense, and leaves a state that --resume can finish.
import { batches } from './config.mjs'
import { describeRoom, dockerRoom, waitForDockerRoom } from './containers.mjs'
import { namedPrograms, whatIsBusy } from './load.mjs'
import { describeOwner, lockEnv, otherLocks, takeLock, waitForQuiet, waitWhileQuiet } from './lock.mjs'
import { settingsId } from './plan.mjs'
import { endOrphans, findLeftovers } from './processes.mjs'
import { isHere, missingPrograms, named, programOf } from './programs.mjs'
import { ROOT, fingerprint, mapChanges, trueCase, treeMap } from './repo.mjs'
import { runStep } from './runner.mjs'
import { factsOf, mergeRecord, noteInstall, saveState } from './state.mjs'

async function sideBySide(jobs, atOnce) {
  const queue = [...jobs]
  const work = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) await job()
  }
  await Promise.all(Array.from({ length: Math.max(1, atOnce) }, work))
}

/** What a step's line shows: enough to act on, little enough to read. */
export const stepLine = ({ step, ok, durationS, tests, filesRead, skipped, repeats, notMore, attempts, unstable, leftBehind, timedOut, notQuiet, load, beside, failures, moreFailures, log }) => ({
  step, ok, durationS,
  ...(tests ? { tests } : {}),
  ...(filesRead ? { filesRead } : {}),
  ...(skipped ? { skipped } : {}),
  ...(repeats ? { repeats } : {}),
  ...(notMore ? { notMore } : {}),
  ...(attempts > 1 ? { attempt: attempts } : {}),
  ...(unstable ? { unstable } : {}),
  ...(leftBehind ? { leftBehind: `it ended while something it had started was still running; ${leftBehind === 'runs on' ? 'that could not be ended and runs on: look for it in the list of processes, and end it' : 'that was ended too'}` } : {}),
  ...(notQuiet ? { notQuiet } : {}),
  ...(ok ? {} : { ...(timedOut ? { timedOut } : {}), load, ...(beside ? { beside } : {}), failures, ...(moreFailures ? { moreFailures } : {}), log }),
})

/**
 * The tests of other projects on this computer, in words: those that hold the lock of their repository or wait for it, and
 * of the repositories without one the runs that `processes` shows. One that waits begins in the middle of ours.
 */
function testsBeside(processes) {
  const locks = otherLocks()
  const known = new Set(locks.map((l) => l.repository))
  return [
    ...locks.map(({ repository, owner, waits }) => `${owner.label} (process ${owner.pid}, in ${repository}${waits ? ', waits for its turn' : ''})`),
    ...processes.filter((p) => !known.has(p.repository)).map((p) => `${p.command} (process ${p.pid})`),
  ]
}

/** What else keeps the computer busy just after a test ran out of time: tests of other projects, then the programs that work most. */
async function whatElseRuns({ leftovers, quiet }) {
  const busy = await whatIsBusy(quiet)
  return busy ? [...new Set([...testsBeside(findLeftovers({ patterns: leftovers }).beside), ...namedPrograms(busy.most)])] : []
}

/**
 * Runs `state.run.plans` (by step id) for the steps still in `state.run.todo`. `map` is the tree the run was given.
 * `folder` takes the logs. Returns when all ran, or with `state.run.stop` set. What would spoil the results is told
 * before the first step, not after the long ones: a missing program, a test run of this project that nobody looks after,
 * and before a milestone's whole run a busy computer. Who goes on without a program gets the other results, and its steps
 * stay owed.
 */
export async function execute({ state, config, map, folder, env, say }) {
  const { run } = state
  const paths = new Set(Object.keys(map))
  const steps = config.verify.steps.filter((s) => run.todo.includes(s.id))
  const isRed = (id) => state.steps[id]?.ok === false
  const stop = (why) => {
    run.status = 'stopped'
    run.stop = why
    saveState(state)
  }
  const changedFiles = () => {
    const now = treeMap({ records: config.verify.records })
    return fingerprint(now) === run.treeId ? [] : mapChanges(map, now).map((c) => c.path)
  }

  const missing = run.pastPrograms ? [] : missingPrograms(steps)
  if (missing.length) return stop({ by: 'programs', missing: missing.map(named) })
  const { leftovers, lock: timing, quiet: limits } = config.verify
  const startsWhole = state.mode === 'full' && run.kind === 'run'
  let theirs = []
  if (leftovers.length && !(run.pastOthers && (run.pastBeside || !startsWhole))) {
    const ended = endOrphans()
    if (ended.length) say({ endedLeftovers: ended })
    // Beside a milestone nothing runs. A slice shares the computer with the other lanes, and theirs are not its concern.
    const { others: found, beside } = findLeftovers({ patterns: leftovers })
    theirs = beside
    if (!found) say({ note: 'this system did not list its processes, so nobody has looked for test runs that were left behind' })
    const unsure = (found ?? []).filter((o) => o.unsure)
    if (unsure.length) say({ unsure, note: 'these may be of another project, so nothing waits for them: end one only when you started it' })
    const others = (found ?? []).filter((o) => !o.unsure && (state.mode === 'full' || trueCase(o.tree) === ROOT))
    if (others.length && !run.pastOthers) return stop({ by: 'others', processes: others.map((o) => `${o.command} (process ${o.pid})`) })
  }
  const beside = startsWhole && !run.pastBeside ? testsBeside(theirs) : []
  if (beside.length) return stop({ by: 'beside', runs: beside })
  const busy = startsWhole && !run.pastLoad ? await whatIsBusy(limits) : null
  if (busy) return stop({ by: 'load', ...busy })

  // What ran while a file changed proves nothing about either tree, so it is taken back and stays to be done. The tree
  // is read after every long part, and once after the cheap checks, which take seconds together.
  const planned = batches(steps)
  let kept = { steps: structuredClone(state.steps), todo: run.todo }
  let since = []
  for (const [i, batch] of planned.entries()) {
    const cheapRed = config.verify.steps.filter((s) => s.cheap && isRed(s.id)).map((s) => s.id)
    if (!batch[0].cheap && cheapRed.length && !run.pastChecks) return stop({ by: 'checks', steps: cheapRed })

    // A step whose need is red or has not run waits: it would only repeat that failure in other words.
    const ready = batch.filter((s) => isHere(programOf(s)) && !s.needs.some((n) => isRed(n) || run.todo.includes(n)))
    const settles = !batch[0].cheap || !planned[i + 1]?.[0].cheap
    if (!ready.length && !(settles && since.length)) continue
    const quiet = ready.some((s) => s.quiet)
    const needsLock = ready.some((s) => s.lock)
    if (!needsLock) await waitWhileQuiet({ timing, onWait: (owner) => say({ waiting: 'a measurement', heldBy: describeOwner(owner) }) })
    const take = () => takeLock({
      label: `verify ${state.slice} --${state.mode}: ${ready.map((s) => s.id).join(', ')}`,
      slice: state.slice,
      timing,
      quiet,
      comparesTree: true,
      onWait: (owner) => say({ waiting: 'the machine lock', heldBy: describeOwner(owner) }),
    })
    // It waits for another project's containers without the lock, so that the other lanes can work. Whoever had the lock
    // meanwhile may have started some: then it looks again, and gives the lock back when there is no room.
    const heavy = ready.filter((s) => s.dockerMemoryGB && !run.pastContainers?.includes(s.id))
    const needGB = heavy.reduce((sum, s) => sum + s.dockerMemoryGB, 0)
    const who = heavy.map((s) => s.id)
    const onWait = (room) => say({ waiting: 'room in Docker’s machine', for: `${who.join(', ')} ${describeRoom(room)}` })
    const roomless = () => (needGB ? waitForDockerRoom({ slug: config.project.slug, needGB, timing, onWait }) : null)
    let lock = null
    for (;;) {
      const room = await roomless()
      if (room) return stop({ by: 'containers', steps: who, said: describeRoom(room), end: room.holders.filter((h) => h.isOurs).map((h) => h.end) })
      lock = needsLock ? await take() : null
      if (lock?.ended.length) say({ endedLeftovers: lock.ended })
      if (!lock?.waitedS || !needGB || dockerRoom(config.project.slug, needGB).fits) break
      lock.release()
    }
    try {
      const notQuiet = quiet ? await waitForQuiet({ limits, timing, onWait: (b) => say({ waiting: 'a quiet computer', busy: b }) }) : null
      const before = lock?.waitedS || quiet ? changedFiles() : []
      if (before.length) return stop({ by: 'files', files: before, during: 'the wait for the machine lock' })
      const records = []
      const stepEnv = lock ? lockEnv(lock.token, env) : env
      const jobs = ready.map((step) => async () => {
        const attempt = (state.steps[step.id]?.attempts ?? 0) + 1
        records.push(await runStep(run.plans[step.id], step, { folder, slice: state.slice, env: stepEnv, paths, attempt, wasRed: isRed(step.id) }))
      })
      await sideBySide(jobs, config.verify.parallel)
      since.push(...ready.map((s) => s.id))
      const moved = settles ? changedFiles() : []
      if (moved.length) {
        state.steps = kept.steps
        run.todo = kept.todo
        return stop({ by: 'files', files: moved, during: since.join(', ') })
      }
      const beside = records.some((r) => r.ranOut) ? await whatElseRuns(config.verify) : []
      for (const record of records) {
        const step = steps.find((s) => s.id === record.step)
        const facts = { treeId: run.treeId, settings: settingsId(step), ...factsOf(run.plans[record.step]) }
        const merged = mergeRecord(state, { ...record, ...facts, ...(notQuiet ? { notQuiet } : {}), ...(record.ranOut && beside.length ? { beside } : {}) })
        if (record.ok && step.runIfMissing) noteInstall(step, map)
        run.todo = run.todo.filter((id) => id !== record.step)
        say(stepLine(merged))
      }
      if (settles) {
        kept = { steps: structuredClone(state.steps), todo: run.todo }
        since = []
      }
      saveState(state)
    } finally {
      lock?.release()
    }
  }
  run.status = 'ended'
  state.treeId = run.treeId
  saveState(state)
}
