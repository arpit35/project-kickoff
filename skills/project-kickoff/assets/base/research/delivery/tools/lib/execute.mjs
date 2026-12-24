// Runs what was planned: the cheap checks first, then the rest, one after another or in small groups, each heavy part
// under the machine lock. Stops early when going on makes no sense, and leaves a state that --resume can finish.
import { batches } from './config.mjs'
import { describeOwner, lockEnv, takeLock } from './lock.mjs'
import { settingsId } from './plan.mjs'
import { isHere, missingPrograms, named, programOf } from './programs.mjs'
import { fingerprint, mapChanges, treeMap } from './repo.mjs'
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
export const stepLine = ({ step, ok, durationS, tests, repeats, attempts, unstable, leftBehind, timedOut, failures, moreFailures, log }) => ({
  step, ok, durationS,
  ...(tests ? { tests } : {}),
  ...(repeats ? { repeats } : {}),
  ...(attempts > 1 ? { attempt: attempts } : {}),
  ...(unstable ? { unstable } : {}),
  ...(leftBehind ? { leftBehind: 'it ended while something it had started was still running; that was ended too' } : {}),
  ...(ok ? {} : { ...(timedOut ? { timedOut } : {}), failures, ...(moreFailures ? { moreFailures } : {}), log }),
})

/**
 * Runs `state.run.plans` (by step id) for the steps still in `state.run.todo`. `map` is the tree the run was given.
 * `folder` takes the logs. Returns when all ran, or with `state.run.stop` set. A program that is missing is told before
 * the first step, not after the long ones; who goes on without it gets the other results, and its steps stay owed.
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
    const lock = ready.some((s) => s.lock)
      ? await takeLock({
          label: `verify ${state.slice} --${state.mode}: ${ready.map((s) => s.id).join(', ')}`,
          slice: state.slice,
          timing: config.verify.lock,
          onWait: (owner) => say({ waiting: 'the machine lock', heldBy: describeOwner(owner) }),
        })
      : null
    if (lock?.ended.length) say({ endedLeftovers: lock.ended })
    try {
      const before = lock?.waitedS ? changedFiles() : []
      if (before.length) return stop({ by: 'files', files: before, during: 'the wait for the machine lock' })
      const records = []
      const stepEnv = lock ? lockEnv(lock.token, env) : env
      const jobs = ready.map((step) => async () => {
        const attempt = (state.steps[step.id]?.attempts ?? 0) + 1
        records.push(await runStep(run.plans[step.id], step, { folder, slice: state.slice, env: stepEnv, paths, attempt }))
      })
      await sideBySide(jobs, config.verify.parallel)
      since.push(...ready.map((s) => s.id))
      const moved = settles ? changedFiles() : []
      if (moved.length) {
        state.steps = kept.steps
        run.todo = kept.todo
        return stop({ by: 'files', files: moved, during: since.join(', ') })
      }
      for (const record of records) {
        const step = steps.find((s) => s.id === record.step)
        const facts = { treeId: run.treeId, settings: settingsId(step), ...factsOf(run.plans[record.step]) }
        const merged = mergeRecord(state, { ...record, ...facts })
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
