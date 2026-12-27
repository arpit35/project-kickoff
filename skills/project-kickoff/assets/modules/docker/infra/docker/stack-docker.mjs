// The stack as Docker sees it, for the scripts that start one: whether Docker is ready here, what the Compose files say
// together, what runs and what is stored, and the start with its waiting. Which profiles and apps there are comes from
// whoever calls. Nothing here writes a file or deletes anything.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'

import { lastLine, linesOf, Refusal, upperDrive } from './common.mjs'
import { examplesOf } from './init-env.mjs'

/** The first that know `start_interval` in a health check. */
const OLDEST = { engine: [25, 0], compose: [2, 24] }
/** What Compose writes on everything it makes. */
export const LABEL = 'com.docker.compose'

/** Whether a version such as `v5.6.0` or `29.1.3` is at least this old one. */
export function isNewEnough(version, [major, minor]) {
  const [, first, second] = /(\d+)\.(\d+)/.exec(version) ?? []
  return Number(first) > major || (Number(first) === major && Number(second) >= minor)
}

/** What is wrong with Docker on this machine, in words that say what to do. */
export function toolProblems(run) {
  const compose = run('docker', ['compose', 'version', '--short'])
  if (compose.missing) return ['Docker is not installed: Docker Desktop, or Docker Engine with the Compose plugin']
  if (!compose.ok) return ['Docker has no Compose: install its plugin, or a newer Docker Desktop']
  // Whoever released with `docker context use <server>` still speaks to it. `down` and `reset` would meet the product there.
  const host = run('docker', ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}']).out.trim()
  if (/^(ssh|tcp|https?):\/\/(?!(localhost|127\.0\.0\.1|\[::1\])([:/]|$))/.test(host)) {
    return [
      `Docker speaks to another machine (${host}), and this stack is for this one: choose yours with docker context use (docker context ls names it), and take DOCKER_HOST and DOCKER_CONTEXT out of this terminal`,
    ]
  }
  const engine = run('docker', ['version', '--format', '{{.Server.Version}}'])
  if (!engine.ok) return [`Docker is installed but does not answer: start it (${lastLine(engine.err)})`]
  return [
    ['Compose', compose.out, OLDEST.compose],
    ['Docker Engine', engine.out, OLDEST.engine],
  ]
    .filter(([, found, oldest]) => !isNewEnough(found, oldest))
    .map(([name, found, oldest]) => `${name} is ${found.trim()}, and this stack needs ${oldest.join('.')} or newer`)
}

/** Compose prints one JSON object on each line; older ones printed a list. */
const rowsOf = (text) =>
  text.trim().startsWith('[') ? JSON.parse(text) : linesOf(text).map((line) => JSON.parse(line))

/**
 * `docker compose` in this repository, and what it says about the stack. With `env` it is another stack than the
 * developer's: Docker gets those values, and .env is not read.
 */
export function stackAt(root, run, env) {
  const hasEnv = !env && existsSync(join(root, '.env'))
  // The example files stand below .env, so the model also resolves before .env exists, or while it lacks a new variable.
  const files = [...examplesOf(root), ...(hasEnv ? [join(root, '.env')] : [])].flatMap((file) => ['--env-file', file])
  const compose = (args, options) =>
    run('docker', ['compose', ...files, ...args], { cwd: upperDrive(root), env, ...options })
  const model = () => {
    const { ok, out, err } = compose(['--profile', '*', 'config', '--format', 'json'])
    if (!ok) throw new Refusal(`docker compose config failed: ${err.trim()}`)
    return JSON.parse(out)
  }
  const containers = () => {
    const { ok, out } = compose(['--profile', '*', 'ps', '--all', '--format', 'json'])
    return ok ? rowsOf(out) : []
  }
  /** The volumes with this project's mark: `[{ name, key }]`, `key` as the Compose file calls it. */
  const volumes = (project) => {
    const filter = ['--filter', `label=${LABEL}.project=${project}`]
    const { ok, out, err } = run('docker', [
      'volume',
      'ls',
      ...filter,
      '--format',
      `{{.Name}}\t{{.Label "${LABEL}.volume"}}`,
    ])
    if (!ok) throw new Refusal(`docker volume ls failed: ${err.trim()}`)
    return linesOf(out)
      .map((line) => line.split('\t'))
      .map(([name, key]) => ({ name, key }))
  }
  return { hasEnv, compose, model, containers, volumes }
}

/** The Compose files whose variables count, the root's and those below infra/. */
export function composeTexts(root) {
  const below = existsSync(join(root, 'infra'))
    ? readdirSync(join(root, 'infra'), { recursive: true }).map((name) => join('infra', name))
    : []
  return ['compose.yaml', ...below]
    .filter((name) => /^compose[\w.-]*\.ya?ml$/.test(basename(name)) && existsSync(join(root, name)))
    .map((name) => readFileSync(join(root, name), 'utf8'))
}

/** The services that did not come up: unhealthy, still starting, or ended with an error. A job that ended well is fine. */
export const failedIn = (rows) => [
  ...new Set(
    rows
      .filter(({ State, Health, ExitCode }) =>
        ['exited', 'dead'].includes(State)
          ? Number(ExitCode) !== 0
          : State === 'restarting' || ['unhealthy', 'starting'].includes(Health),
      )
      .map(({ Service }) => Service),
  ),
]

/** The end of the log of each of these services. */
export function showLogs(stack, services, say) {
  for (const service of services) {
    say(`\n---- ${service}, its last 50 lines`)
    stack.compose(['--profile', '*', 'logs', '--tail', '50', '--no-color', service], { show: true })
  }
}

/** Whether anything starts without our own apps: Compose takes it for a mistake when there is nothing. */
const hasServices = ({ services = {} }, wanted) =>
  Object.values(services).some(({ profiles = [] }) => !profiles.length || profiles.some((one) => wanted.includes(one)))

/** Starts what is asked for and waits for it. On a failure it shows the end of the log of each service that failed. */
export function start({ stack, profiles, apps, waitSeconds, say }) {
  const wait = ['up', '--detach', '--wait', '--wait-timeout', String(waitSeconds)]
  // Our own apps second: when the first line fails it is the machine or the services, never the code.
  const steps = [
    hasServices(stack.model(), profiles) && [...profiles.flatMap((name) => ['--profile', name]), ...wait],
    apps.length && ['--profile', '*', ...wait, '--build', ...apps],
  ]
  for (const args of steps.filter(Boolean)) {
    say(`stack: docker compose ${args.join(' ')}`)
    if (stack.compose(args, { show: true }).ok) continue
    const failed = failedIn(stack.containers())
    showLogs(stack, failed, say)
    say(
      `\nstack: ${failed.join(', ') || 'Docker'} did not start. infra/docker/README.md, "When something does not work", has the usual reasons`,
    )
    return false
  }
  return true
}
