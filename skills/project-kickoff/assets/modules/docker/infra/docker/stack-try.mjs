// Starts the whole stack once from nothing, as a new developer and CI would, asks each app whether it is ready, runs
// what only a running stack can show, and takes everything away again. A stack that no longer starts shows here and not
// on somebody's first morning.
//
// It is a stack of its own beside the developer's: another project name, other ports, other secrets and empty volumes.
// The secrets are made up for the run and handed over as environment variables, never written; .env is not read. So it
// also proves that the example files are enough, and that no key of anybody else's service is needed for a start.
//
// Services, apps and what follows are the ones of CI: `stack` in research/delivery/steps/docker.ci.json. What lasts is
// Docker's build cache, so that the next try is a short one.
import { existsSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'

import { linesOf, optionsOf, readSettings, Refusal, runMain, runProgram } from './common.mjs'
import { variablesOf } from './compose-lint.mjs'
import { examplesOf, merge, ROOT, valuesOf } from './init-env.mjs'
import { composeTexts, showLogs, stackAt, start, toolProblems } from './stack-docker.mjs'
import { portsOf, portTest } from './stack-ports.mjs'

const HELP = `
node infra/docker/stack-try.mjs    starts a stack from nothing beside yours, tries it, and takes it away again

It needs Docker, the memory of a second stack and, the first time, minutes for the images. Your own stack, its data and
.env stay as they are. Exit 0 when everything started and answered, 1 when not, 2 for wrong use.
`

/** Above the ports of the usual services and of the lanes, below those that a system gives out by itself (32768 on Linux). */
const PORTS = { first: 28_000, last: 32_767 }
const ANSWERS_WITHIN_MS = 10_000

/** The project's own name: the default of COMPOSE_PROJECT_NAME, else the name in compose.yaml, else the folder's. */
function nameOf(root, defaults) {
  const written = /^name:\s*["']?([a-z0-9][\w-]*)/m.exec(readFileSync(join(root, 'compose.yaml'), 'utf8'))?.[1]
  return (
    defaults.get('COMPOSE_PROJECT_NAME') ||
    written ||
    basename(root)
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '')
  )
}

/** A free port for every variable that moves one: `{ NAME: port }`. */
async function freePorts(names, isFree) {
  const found = {}
  let port = PORTS.first
  for (const name of names) {
    while (port <= PORTS.last && !(await isFree(port))) port++
    if (port > PORTS.last) throw new Refusal(`no port is free between ${PORTS.first} and ${PORTS.last}`)
    found[name] = String(port++)
  }
  return found
}

/**
 * What this stack would share with the developer's, in words that say what to do. A volume that carries another name
 * holds their data, and it would be deleted with the rest at the end, so nothing starts then.
 */
export function sharedWith(model, project, ports) {
  const own = new Set(Object.values(ports).map(Number))
  return [
    ...(model.name === project ? [] : [`its project is called ${model.name} whatever COMPOSE_PROJECT_NAME says`]),
    ...Object.entries(model.volumes ?? {})
      .filter(([, volume]) => volume?.external || !volume?.name?.startsWith(`${project}_`))
      .map(
        ([key, volume]) =>
          `the volume ${key} is ${volume?.name ?? key} in every stack: put \${COMPOSE_PROJECT_NAME} in front of its name, or leave the name out`,
      ),
    ...Object.entries(model.services ?? {})
      .filter(([, service]) => service.container_name)
      .map(([name]) => `the container of ${name} has a name of its own (container_name): leave it out`),
    ...portsOf(model)
      .filter(({ port }) => !own.has(port))
      .map(({ service, port }) => `port ${port} of ${service} has no *_HOST_PORT variable that could move it`),
  ]
}

/** The address of an app with the port it has in this stack. */
export function movedUrl(url, defaults, ports) {
  const address = new URL(url)
  const variable = Object.keys(ports).find((name) => defaults.get(name) === address.port)
  if (variable) address.port = ports[variable]
  return address.href
}

/** Asks an app for its address: null when it answers, else what it said. */
async function complaintOf(ask, url) {
  try {
    const { ok, status } = await ask(url, { signal: AbortSignal.timeout(ANSWERS_WITHIN_MS) })
    return ok ? null : `says ${status}`
  } catch (error) {
    return `does not answer (${error.cause?.code ?? error.message})`
  }
}

export async function main(
  argv,
  {
    root = ROOT,
    run = runProgram,
    env = process.env,
    platform = process.platform,
    isFree,
    ask = fetch,
    say = console.log,
  } = {},
) {
  optionsOf(argv, {})
  if (!existsSync(join(root, 'compose.yaml')))
    throw new Refusal('stack-try: there is no compose.yaml in the root of this repository', 2)
  const [problem] = toolProblems(run)
  if (problem) throw new Refusal(`stack-try: ${problem}`)

  const defaults = variablesOf(composeTexts(root))
  // A lane tries its own code, so two lanes do not take each other's stack away.
  const project = `${nameOf(root, defaults)}-try-${env.DELIVERY_LANE || 0}`
  const names = [...defaults.keys()].filter((name) => name.endsWith('_HOST_PORT'))
  const ports = await freePorts(names, isFree ?? portTest(platform, run))
  const own = {
    ...valuesOf(
      merge(
        '',
        examplesOf(root).map((file) => readFileSync(file, 'utf8')),
      ).text,
    ),
    ...ports,
    COMPOSE_PROJECT_NAME: project,
    COMPOSE_DISABLE_ENV_FILE: '1',
    // A container that cannot start gives up after three tries, instead of being waited for.
    STACK_RESTART: 'on-failure:3',
  }
  const stack = stackAt(root, run, own)
  const shared = sharedWith(stack.model(), project, ports)
  if (shared.length)
    throw new Refusal(
      `stack-try: nothing was started, because this stack would not be apart from yours:\n${shared.map((line) => `  ${line}`).join('\n')}`,
    )

  const { stack: { profiles = [], apps = [], prepare = [], after = [], waitSeconds = 600 } = {} } = readSettings(root)
  const ready = apps.filter((app) => existsSync(join(root, app.exists)))
  // The images go too, and Docker keeps the layers they were built from.
  const takeAway = (options) =>
    stack.compose(['--profile', '*', 'down', '--volumes', '--remove-orphans', '--rmi', 'local'], options)
  const command = (line) => {
    say(`stack-try: ${line}`)
    return run(line, [], { cwd: root, env: own, shell: true, show: true }).ok
  }
  /** Asks every app, then runs what follows: what went wrong, one sentence each. */
  async function lookAt(running) {
    // A stack without anything in it would be green for ever.
    if (!running.length)
      return ['nothing runs: name profiles or apps under "stack" in research/delivery/steps/docker.ci.json']
    const wrong = []
    for (const { service, url } of ready.filter((app) => app.url)) {
      const address = movedUrl(url, defaults, ports)
      const complaint = await complaintOf(ask, address)
      say(`stack-try: ${service} ${complaint ?? 'is ready'} at ${address}`)
      if (complaint) wrong.push(`${service} ${complaint}`)
    }
    wrong.push(...after.filter((line) => !command(line)).map((line) => `${line} failed`))
    if (wrong.length)
      showLogs(
        stack,
        ready.map(({ service }) => service),
        say,
      )
    else say(`stack-try: it starts from nothing: ${running.join(', ')}`)
    return wrong
  }
  const failed = []
  /** Ctrl+C reaches the program that runs now; this script goes on to the end and takes the stack away. */
  const goOn = () => failed.push('it was stopped')
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, goOn)
  try {
    takeAway() // what a try that was ended half-way left behind
    // The .env that CI writes first is what `own` holds here.
    const unprepared = prepare.filter((line) => !line.includes('init-env.mjs')).find((line) => !command(line))
    if (unprepared) failed.push(`${unprepared} failed`)
    else if (!start({ stack, profiles, apps: ready.map(({ service }) => service), waitSeconds, say }))
      failed.push('it did not start')
    else
      failed.push(
        ...(await lookAt(
          stack
            .containers()
            .filter(({ State }) => State === 'running')
            .map(({ Service }) => Service),
        )),
      )
  } finally {
    const { ok, err } = takeAway()
    if (!ok)
      failed.push(
        `its containers may still be there (${linesOf(err).at(-1) ?? 'Docker did not say why'}): docker compose -p ${project} down --volumes`,
      )
    for (const signal of ['SIGINT', 'SIGTERM']) process.removeListener(signal, goOn)
  }
  if (failed.length) throw new Refusal(`stack-try: ${failed.join('; ')}`)
  return 0
}

await runMain(import.meta.url, HELP, main)
