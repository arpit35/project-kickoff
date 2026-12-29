// Takes a dependency away from the running stack and brings it back. That each service starts once says little: what
// wakes people at night is a database that was gone for ten seconds, and an app that never found it again.
//
// Which apps, and what each of them can live without, is `stack.smoke` in research/delivery/steps/docker.ci.json:
//
//   needs             without it the app cannot answer: `ready` says 503 soon, so nobody is sent there, and after it is
//                     back it says 200 again without a restart. `alive` answers all the time: an app is not started
//                     again because its database is away, which would only make the way back longer
//   degradedWithout   without it the app is slower or can do less, and stays in service: `ready` says 200, and its
//                     "status" is "degraded". An app that calls itself unready here takes the whole product down
//                     because of a cache
//
// At the end the app gets the stop signal and has to be done within its stop_grace_period. The stack is left as it was, also
// after Ctrl+C: from then on nothing is taken away any more, and what is away comes back.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'

import { complaint, finish, optionsOf, Refusal, ROOT, runMain, startProgram } from './common.mjs'

const HELP = `
node infra/docker/stack-smoke.mjs    tries every app of stack.smoke in research/delivery/steps/docker.ci.json

The stack has to run (docker compose --profile app up -d --wait). For some seconds at a time its database, its cache and
the app itself are stopped; no data is lost. Exit 0 when every promise held or there is no app yet, 1 when one did not.
`

const SETTINGS = 'research/delivery/steps/docker.ci.json'
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP']
const EVERY_MS = 250
/** How long the dependency stays away once the app has noticed. */
const AWAY_MS = 3_000
/** A database on a slow disk takes its time; the app's own time counts from when it is healthy. */
const HEALTHY_WITHIN_S = 180

async function answer(ask, url) {
  try {
    const response = await ask(url, { signal: AbortSignal.timeout(3_000) })
    const text = await response.text()
    let word
    try {
      word = JSON.parse(text).status
    } catch {
      // Not every app answers with JSON, and then `degradedWithout` says so.
    }
    return { status: response.status, word }
  } catch {
    return { status: 0 }
  }
}
const words = ({ status, word }) => (status ? `${status}${word ? ` "${word}"` : ''}` : 'nothing')

/** Tries one app and gives what it did in lines. The first promise that does not hold ends it with a Refusal. */
export async function tryApp(app, { docker, ask, now, wait, log }) {
  const {
    service,
    port,
    alive,
    ready,
    needs = [],
    degradedWithout = [],
    noticesSeconds = 10,
    recoversSeconds = 30,
  } = app
  async function say(...args) {
    const end = await docker(args)
    if (end.status !== 0) throw new Refusal(`docker ${args.join(' ')}: ${complaint(end)}`)
    return end.stdout
  }
  const compose = (...args) => say('compose', '--profile', '*', ...args)
  const address = `http://${(await compose('port', service, String(port))).replace('0.0.0.0', '127.0.0.1')}`
  /** `{ ID, Health, ExitCode }` of a service's container. */
  async function containerOf(name) {
    const [line] = (await compose('ps', '--all', '--format', 'json', name)).split('\n')
    if (!line) throw new Refusal(`${name} has no container: start the stack first`)
    return JSON.parse(line)
  }
  const idOf = async (name) => (await containerOf(name)).ID
  const startOf = async (name) => say('inspect', '--format', '{{.Id}} {{.State.StartedAt}}', await idOf(name))

  let silent = 0
  let isStarting = false
  async function look() {
    if (isStarting) return answer(ask, address + ready)
    const [live, state] = [await answer(ask, address + alive), await answer(ask, address + ready)]
    // One lost request is the machine's; two in a row are the app's.
    silent = live.status === 200 ? 0 : silent + 1
    if (live.status >= 500 || silent > 1)
      throw new Refusal(
        `${service}: ${alive} said ${words(live)} while a dependency was away; it has to answer as long as the process runs`,
      )
    return state
  }
  /** The seconds until `good(state)`, or a refusal with what was there instead. */
  async function until(seconds, good, promise) {
    const begin = now()
    for (;;) {
      const state = await look()
      const passed = (now() - begin) / 1000
      if (good(state)) return passed.toFixed(1)
      if (passed > seconds)
        throw new Refusal(`${service}: ${promise} within ${seconds} s; ${ready} says ${words(state)}`)
      await wait(EVERY_MS)
    }
  }
  const isReady = ({ status, word }) => status === 200 && word !== 'degraded'

  await until(recoversSeconds, isReady, 'it has to be ready before anything is tried, and was not')
  const before = await startOf(service)
  for (const [dependency, isNeeded] of [
    ...needs.map((name) => [name, true]),
    ...degradedWithout.map((name) => [name, false]),
  ]) {
    const expected = isNeeded
      ? ({ status }) => status === 503
      : ({ status, word }) => status === 200 && word === 'degraded'
    const promise = isNeeded
      ? `without ${dependency} it has to say 503`
      : `without ${dependency} it has to stay ready and say "degraded"`
    const container = await idOf(dependency)
    try {
      await compose('stop', dependency)
      const noticed = await until(
        noticesSeconds,
        (state) => {
          if (!isNeeded && state.status === 503)
            throw new Refusal(`${service}: ${promise}, and it said 503, so nobody is sent there any more`)
          return expected(state)
        },
        promise,
      )
      for (const end = now() + AWAY_MS; now() < end; await wait(EVERY_MS)) {
        const state = await look()
        if (!expected(state)) throw new Refusal(`${service}: ${promise}, and it changed its mind to ${words(state)}`)
      }
      await say('start', container)
      const begin = now()
      while ((await containerOf(dependency)).Health !== 'healthy') {
        if (now() - begin > HEALTHY_WITHIN_S * 1000)
          throw new Refusal(`${dependency} did not get healthy again within ${HEALTHY_WITHIN_S} s`)
        await wait(EVERY_MS)
      }
      const back = await until(recoversSeconds, isReady, `with ${dependency} back it has to be ready`)
      log(
        `${service} without ${dependency}: ${isNeeded ? 'not ready' : 'degraded'} after ${noticed} s, ready again ${back} s after it was back`,
      )
    } finally {
      // Also after a promise that did not hold. For a container that runs it does nothing.
      await docker(['start', container])
    }
  }
  if ((await startOf(service)) !== before)
    throw new Refusal(`${service} was started again on the way; it has to find its dependencies by itself`)

  const container = await idOf(service)
  try {
    await compose('stop', service)
    const { ExitCode } = await containerOf(service)
    // 143 is a program that ended by the signal itself, which many servers do on purpose once their work is finished.
    if (![0, 143].includes(ExitCode)) {
      throw new Refusal(
        `${service} ended with ${ExitCode} after the stop signal${ExitCode === 137 ? ': Docker had to kill it, so its work was cut off' : ''}`,
      )
    }
  } finally {
    await docker(['start', container])
  }
  isStarting = true
  await until(HEALTHY_WITHIN_S, isReady, 'after a stop and a start it has to be ready')
  log(`${service} ends cleanly after the stop signal`)
}

export async function main(
  argv,
  { root = ROOT, start = startProgram, ask = fetch, now = Date.now, wait = pause, log = console.log } = {},
) {
  optionsOf(argv, {})
  const file = join(root, SETTINGS)
  const apps = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')).stack?.smoke ?? []) : []
  if (!apps.length) throw new Refusal(`stack-smoke: ${SETTINGS} names no app under stack.smoke`)
  let isStopped = false
  const goOn = () => {
    if (isStopped) throw new Refusal('stopped before the end; what was away is back')
  }
  const docker = async (args) => {
    if (args[0] !== 'start') goOn()
    return finish(start('docker', args))
  }
  const waitOn = async (ms) => {
    await wait(ms)
    goOn()
  }
  // It stays until the end, so that a second Ctrl+C does not cut off the way back.
  const end = () => (isStopped = true)
  for (const signal of SIGNALS) process.on(signal, end)
  try {
    for (const app of apps) {
      if (!existsSync(join(root, app.exists))) {
        log(`stack-smoke: ${app.service} is skipped, because ${app.exists} is not there yet`)
        continue
      }
      await tryApp(app, { docker, ask, now, wait: waitOn, log: (line) => log(`stack-smoke: ${line}`) })
    }
  } catch (error) {
    if (error instanceof Refusal) error.message = `stack-smoke: ${error.message}`
    throw error
  } finally {
    for (const signal of SIGNALS) process.off(signal, end)
  }
  return 0
}

await runMain(import.meta.url, HELP, main)
