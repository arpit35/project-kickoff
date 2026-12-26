// The host that release.mjs puts versions on: Docker Compose, on this machine or on the one that DOCKER_HOST or a Docker
// context names. A managed host (one that runs a container by its digest and has an API or a command line for it) gets
// a file with these four functions instead:
//
//   serving(services)      what serves now: `{ service: { ref, labels, mixed } }`. `labels` are the four that release.mjs
//                          hands in; the host keeps them beside the version, as labels, tags or annotations. `mixed`: an
//                          older version serves beside this one, because a release was cut off. `begun`: the labels of a
//                          newer release that was cut off before it served here; what it left stands still
//   clear(services)        removes what such a release left
//   migrate({ service, ref })    runs the job that changes the database, from this image, to its end: null, or why not
//   put(next, { withinMs, stopped })    starts these versions beside what serves, waits until they are ready, and gives
//                          them the traffic: `{ failed, look, back, keep }`
//
//     failed   null, or why the new ones do not serve
//     look()   the same question again, while release.mjs watches
//     back()   the traffic to what served before; null, or why that failed. It is called up to three times
//     keep()   ends what served before
//
// A host that does not answer is never "nothing runs there": `serving` throws a Refusal then, and the others say why not.
//
// and `model.services`, whose keys are the names of its services. Where the host keeps the version before at no traffic,
// `back` is one command and `keep` does nothing.
import { Refusal } from './common.mjs'
import { lastLine, linesOf, upperDrive } from './stack.mjs'

/** Whether an image is named by what cannot move: its digest, or its id on this machine. */
export const isFixed = (ref) => /^([^\s@]+@)?sha256:[0-9a-f]{64}$/.test(ref ?? '')
export const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`

/** The Compose text that puts these images in the place of what the file says. JSON is YAML, but for `!reset`. */
export const override = (next, model) =>
  [
    'services:',
    ...Object.entries(next).flatMap(([service, { ref, labels }]) => [
      `  ${JSON.stringify(service)}:`,
      ...(model.services[service].build ? ['    build: !reset null'] : []),
      `    image: ${JSON.stringify(ref)}`,
      '    pull_policy: never',
      `    labels: ${JSON.stringify(labels)}`,
    ]),
  ].join('\n') + '\n'

/** What is wrong with a container, or null while it is well or still starting. */
export function troubleOf({ service, state, restarts, before = 0 }) {
  if (state.Status !== 'running') return `${service} stopped (exit code ${state.ExitCode})`
  if (restarts > before) return `${service} stops and starts again`
  if (!state.Health) return `${service} has no health check, so nobody can say whether it is ready`
  if (state.Health.Status !== 'unhealthy') return null
  return `${service} is not healthy (${lastLine(state.Health.Log?.at(-1)?.Output ?? '').slice(0, 200)})`
}

export function composeHost({ root, file, run, log, now, sleep }) {
  const cwd = upperDrive(root)
  const compose = (args, input) =>
    run('docker', ['compose', '--profile', '*', '-f', file, ...(input ? ['-f', '-'] : []), ...args], { cwd, input })
  const described = compose(['config', '--format', 'json'])
  if (!described.ok) throw new Refusal(`docker compose cannot read ${file}: ${described.err.trim()}`)
  const model = JSON.parse(described.out)

  /** The containers of these services. Without an answer from Docker it throws: "none" would let `back` remove what serves. */
  const containers = (services) => {
    if (!services.length) return []
    const answered = ({ ok, out, err }) => {
      if (!ok) throw new Refusal(`Docker does not say what runs (${lastLine(err)})`)
      return out
    }
    const ids = linesOf(answered(compose(['ps', '--all', '--quiet', ...services])))
    if (!ids.length) return []
    const seen = run('docker', ['inspect', ...ids])
    // One that went away between the two questions is no error; the others are in the answer.
    const out = /no such (object|container)/i.test(seen.err) ? seen.out : answered(seen)
    return JSON.parse(out || '[]').map(({ Id, Image, Config, State, RestartCount }) => ({
      id: Id,
      state: State,
      restarts: RestartCount,
      service: Config.Labels['com.docker.compose.service'],
      ref: isFixed(Config.Image) ? Config.Image : Image,
      labels: Object.fromEntries(Object.entries(Config.Labels).filter(([name]) => name.startsWith('release.'))),
    }))
  }
  const isRunning = ({ state }) => state.Status === 'running'
  const releasedAt = ({ labels }) => labels['release.at'] ?? ''
  const byRelease = (a, b) => releasedAt(a).localeCompare(releasedAt(b))
  /** What runs, the newest release last. After one that was cut off, two versions of a service stand side by side. */
  const running = (services) => containers(services).filter(isRunning).sort(byRelease)
  /** The newest of each service: `{ service: { ref, labels, mixed } }`. The same image from another release is mixed too. */
  const newest = (found) =>
    Object.fromEntries(
      found.map((last) => {
        const isOther = (one) => one.ref !== last.ref || releasedAt(one) !== releasedAt(last)
        const mixed = found.some((one) => one.service === last.service && isOther(one))
        return [last.service, { ref: last.ref, labels: last.labels, mixed }]
      }),
    )
  const serving = (services) => {
    const all = containers(services)
    const serves = newest(all.filter(isRunning).sort(byRelease))
    for (const one of all.filter((each) => !isRunning(each)).sort(byRelease)) {
      const there = serves[one.service]
      if (there && releasedAt(one) > (there.labels['release.at'] ?? '')) there.begun = one.labels
    }
    return serves
  }
  /** A `docker compose start` by hand would wake what stands still beside what serves. */
  const clear = (services) => services.length && compose(['rm', '--force', ...services])

  /** Waits until `find()` shows a healthy container for each service: null, or why that will not happen. */
  async function ready(services, find, { withinMs, stopped = () => null }) {
    const until = now() + withinMs
    for (;;) {
      let found = []
      let lost = null
      try {
        found = find()
      } catch ({ message }) {
        lost = message // One lost answer is the network, so it asks again while there is time.
      }
      const why = stopped() ?? found.map(troubleOf).find(Boolean)
      if (why) return why
      const well = found.filter(({ state }) => state.Health.Status === 'healthy').map(({ service }) => service)
      if (services.every((service) => well.includes(service)) && well.length === found.length) return null
      if (now() >= until)
        return (
          lost ??
          `${services.filter((service) => !well.includes(service)).join(', ')} not ready after ${seconds(withinMs)}`
        )
      await sleep(1000)
    }
  }

  /** Runs the job that changes the database, from the new image: null, or why it failed. */
  function migrate({ service, ref }) {
    const { ok, out, err } = compose(
      ['run', '--rm', '--no-deps', '--no-TTY', '--interactive=false', service],
      override({ [service]: { ref, labels: {} } }, model),
    )
    return ok ? null : lastLine(err) || lastLine(out) || 'it said nothing'
  }

  /**
   * Starts these versions, waits until they are ready, and lets them serve: `{ failed, look, back, keep }`. Whether it
   * failed or not, `back(withinMs)` brings back what served before (null, or why not) and `keep()` clears it away.
   */
  async function put(next, { withinMs, stopped }) {
    const services = Object.keys(next)
    const holdsPort = (service) =>
      model.services[service].ports?.some(({ published }) => published) || model.services[service].container_name
    const beside = services.filter((service) => !holdsPort(service))
    const inPlace = services.filter(holdsPort)
    // What a release that was cut off left standing still. Compose would count it, and start it again.
    clear(services)
    let old
    try {
      old = running(services)
    } catch ({ message }) {
      // Nothing was started or stopped yet, so there is nothing to bring back.
      return { failed: message, look: () => message, back: async () => null, keep: () => null }
    }
    const before = newest(old)
    const leaving = old.filter(({ service }) => beside.includes(service))
    /**
     * What runs of it, and beside that as many as the Compose file says (`replicas`, `scale`). Where it says nothing,
     * as many as run now; where two versions run, one of them is counted.
     */
    const twice = (service) => {
      const its = leaving.filter((one) => one.service === service)
      const versions = Object.values(Object.groupBy(its, releasedAt)).map(({ length }) => length)
      const { deploy, scale = deploy?.replicas } = model.services[service]
      return its.length + (scale || Math.max(1, ...versions))
    }
    const isOld = ({ id }) => old.some((one) => one.id === id)
    const known = (each) => ({ ...each, before: old.find(({ id }) => id === each.id)?.restarts })
    const added = () => containers(beside).filter((one) => !isOld(one))
    const inPlaceNow = () => containers(inPlace)
    const up = (args, input) => {
      const { ok, err } = compose(['up', '--detach', '--no-build', '--no-deps', ...args], input)
      return ok ? null : `Compose could not start it (${lastLine(err)})`
    }
    /** Whether what runs is still what was put here: two releases at once would undo each other in silence. */
    const taken = (found) =>
      found.find(({ service, labels }) => labels['release.at'] !== next[service].labels['release.at'])
    const look = () => {
      const found = [...added(), ...inPlaceNow()]
      const missing = services.find((service) => !found.some((one) => one.service === service))
      if (missing) return `${missing} is gone`
      const other = taken(found)
      return other
        ? `something else put another ${other.service} in its place`
        : (found.map(troubleOf).find(Boolean) ?? null)
    }

    async function start() {
      if (beside.length) {
        const scale = beside.flatMap((service) => ['--scale', `${service}=${twice(service)}`])
        const failed =
          up(['--no-recreate', ...scale, ...beside], override(next, model)) ??
          (await ready(beside, added, { withinMs, stopped }))
        if (failed) return failed
      }
      if (inPlace.length) {
        const failed = up(inPlace, override(next, model)) ?? (await ready(inPlace, inPlaceNow, { withinMs, stopped }))
        if (failed) return failed
      }
      const ended = leaving.length ? run('docker', ['stop', ...leaving.map(({ id }) => id)]) : { ok: true }
      return ended.ok ? look() : `the old containers could not be stopped (${lastLine(ended.err)})`
    }

    async function back(limit) {
      const until = now() + limit
      if (leaving.length) {
        run('docker', ['start', ...leaving.map(({ id }) => id)])
        const failed = await ready(
          [...new Set(leaving.map(({ service }) => service))],
          () => containers(beside).filter(isOld).map(known),
          { withinMs: until - now() },
        )
        if (failed) return failed
      }
      const mine = [...added(), ...inPlaceNow().filter(({ service }) => !before[service])].map(({ id }) => id)
      if (mine.length) run('docker', ['rm', '--force', ...mine])
      const untouched = inPlaceNow()
        .filter((one) => isOld(one) && isRunning(one))
        .map(({ service }) => service)
      const again = inPlace.filter((service) => before[service] && !untouched.includes(service))
      if (!again.length) return null
      const was = Object.fromEntries(again.map((service) => [service, before[service]]))
      return (
        up(again, override(was, model)) ??
        (await ready(again, () => containers(again).map(known), { withinMs: until - now() }))
      )
    }

    /** The way back removes the containers that failed, and their last words with them. */
    const lastWords = () => {
      for (const { id, service } of [...added(), ...inPlaceNow()].filter(
        ({ state }) => state.Health?.Status !== 'healthy',
      )) {
        const { out, err } = run('docker', ['logs', '--tail', '20', id])
        log(`the last lines of ${service}:\n${`${out}${err}`.trimEnd()}`)
      }
    }
    // From here on something has changed, so an error is a reason to go back and never the end of the script.
    const why = ({ message }) => message
    const told = (ask) => {
      try {
        return ask()
      } catch (error) {
        return why(error)
      }
    }
    const failed = await start().catch(why)
    if (failed) told(lastWords)
    return {
      failed,
      look: () => told(look),
      back: (limit) => back(limit).catch(why),
      keep: () => leaving.length && run('docker', ['rm', ...leaving.map(({ id }) => id)]),
    }
  }

  return { model, serving, clear, migrate, put }
}
