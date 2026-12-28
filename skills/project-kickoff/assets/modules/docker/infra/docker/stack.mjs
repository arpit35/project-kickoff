// From a fresh clone to a running local stack with one command, and back again.
//
// `up` looks for what is in the way before it starts anything. Docker's own message comes late, and names neither the
// program that holds a port nor the variable that moves it:
//
//   tools     Docker is there, its engine runs on this machine, and both are new enough for the health checks
//   data      a volume without its .env is a locked door: the databases took their passwords when the volume was new
//   ports     each published port is free or this stack's own. Who holds it is named, and never touched. While there is
//             no .env yet, a taken port is moved and the free one written into it; later the file is yours
//
// Then it writes .env (init-env.mjs), builds, starts, and waits until everything is healthy. When something is not, it
// shows the last lines of that service alone. Services and ports come from Compose, the profiles and our own apps from
// research/delivery/steps/docker.ci.json, so another stack needs no change here.
//
// What Docker says about the stack is asked in stack-docker.mjs, and which ports there are in stack-ports.mjs: stack-try.mjs
// uses both too. A project that does without this file loses nothing else.
import { appendFileSync, existsSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'

import { isMain, linesOf, readSettings, ROOT, runProgram, valuesOf, wrongUse } from './common.mjs'
import { main as writeEnv } from './init-env.mjs'
import { composeTexts, LABEL, stackAt, start, toolProblems } from './stack-docker.mjs'
import { listening, portsOf, portTest, portVariables } from './stack-ports.mjs'

const HELP = `
node infra/docker/stack.mjs [up]     checks, writes .env, builds, starts, waits, and shows the addresses
node infra/docker/stack.mjs check    only the checks; writes and starts nothing
node infra/docker/stack.mjs down     stops every service and keeps the data
node infra/docker/stack.mjs reset    lists the data it would delete, and stops there
node infra/docker/stack.mjs reset --confirm <project name>    deletes that data for ever, with the owner's yes

  --profile <name>   up, check: this profile too, for example observability; may be given again

Whether the stack still starts from nothing, beside yours and without touching it: stack-try.mjs.

Exit 0 when it is done, 1 when something is in the way or a service failed, 2 for wrong use.
`

/** Who holds a port, as well as the system tells it. */
export function holderOf(port, platform, run) {
  // Docker listens for its containers with a program of its own, so the containers are asked first.
  const published = run('docker', ['ps', '--format', '{{.Names}}\t{{.Ports}}']).out
  const containers = linesOf(published)
    .filter((line) => line.includes(`:${port}->`))
    .map((line) => line.split('\t')[0])
  if (containers.length) return `the container ${containers.join(', ')}`
  let name
  if (platform === 'win32') {
    const id = listening(platform, run)?.get(port)
    name = id && /^"([^"]+)"/m.exec(run('tasklist', ['/FI', `PID eq ${id}`, '/FO', 'CSV', '/NH']).out)?.[1]
    // Windows keeps whole ranges for itself, and then nobody listens.
    if (!id) return 'Windows itself, perhaps (netsh interface ipv4 show excludedportrange protocol=tcp)'
  } else if (platform === 'darwin')
    name = /^c(.+)$/m.exec(run('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fc']).out)?.[1]
  else
    name = /\("([^"]+)"/.exec(linesOf(run('ss', ['-Hltnp']).out).find((line) => line.includes(`:${port} `)) ?? '')?.[1]
  return name || 'a program of another user'
}

/**
 * What to do about each taken port: `{ moved: Map of variable → free port, problems }`. Only a port of a service that is
 * about to start can be a problem. The others are moved with it while .env is new, so that a later profile starts too.
 */
export async function planPorts({ ports, own, variables, mayMove, starting, isFree, holder }) {
  const moved = new Map()
  const problems = []
  const claimed = new Set(ports.map(({ port }) => port))
  for (const { service, port } of ports) {
    const variable = variables.get(port)
    if (own.has(port) || moved.has(variable) || (await isFree(port))) continue
    let free = null
    for (let next = port + 1; mayMove && variable && !free && next <= Math.min(port + 100, 65_535); next++) {
      if (!claimed.has(next) && (await isFree(next))) free = next
    }
    if (free) {
      claimed.add(free)
      moved.set(variable, free)
    } else if (starting.has(service)) {
      const how = variable ? `set ${variable} in .env to a free one` : 'it comes from no variable that could move it'
      problems.push(`port ${port} for ${service} is held by ${holder(port)}: ${how}, or end that program yourself`)
    }
  }
  return { moved, problems }
}

/** Ports inside a container where no browser gets an answer. */
const NOT_A_PAGE = new Set([1025, 3306, 4317, 5432, 5672, 6379, 9092, 27017])

/** Where everything is, one line for each published port. */
export function addressLines(model, services) {
  const rows = portsOf(model)
    .filter(({ service }) => services.has(service))
    .map(({ service, port, target }) => [
      service,
      NOT_A_PAGE.has(target) ? `127.0.0.1:${port}` : `http://localhost:${port}`,
    ])
  const width = Math.max(0, ...rows.map(([service]) => service.length))
  return rows.map(([service, address]) => `  ${service.padEnd(width)}  ${address}`)
}

const samePlace = (a, b) => {
  const real = (path) => {
    const there = existsSync(path) ? realpathSync.native(path) : path
    return process.platform === 'win32' ? there.toLowerCase() : there
  }
  return real(a) === real(b)
}

/** Everything that is looked at before a start: `{ problems, moved, model }`. It changes nothing. */
async function look({ root, stack, starts, run, platform, env, isFree }) {
  const tools = toolProblems(run)
  if (tools.length) return { problems: tools, moved: new Map() }
  const model = stack.model()
  const problems = []
  const kept = stack.volumes(model.name)
  if (kept.length && !stack.hasEnv) {
    problems.push(
      `the project ${model.name} has data (${kept.map(({ name }) => name).join(', ')}) but no .env, and new passwords would not open it: ` +
        `put the old .env back, or delete the data (node infra/docker/stack.mjs reset)`,
    )
  }
  const starting = new Set(Object.keys(model.services).filter((name) => starts(name, model.services[name])))
  const values = { ...valuesOf(stack.hasEnv ? readFileSync(join(root, '.env'), 'utf8') : ''), ...env }
  const own = new Set(
    stack
      .containers()
      .flatMap(({ Publishers }) => Publishers ?? [])
      .map(({ PublishedPort }) => PublishedPort),
  )
  const { moved, problems: taken } = await planPorts({
    ports: portsOf(model),
    own,
    starting,
    mayMove: !stack.hasEnv,
    variables: portVariables(composeTexts(root), values),
    isFree: isFree ?? portTest(platform, run),
    holder: (port) => holderOf(port, platform, run),
  })
  return { problems: [...problems, ...taken], moved, model }
}

/** The people who can sign in on a new stack, from the file that sign-in reads on its first start. */
function localPeople(root) {
  const file = join(root, 'infra', 'docker', 'keycloak', 'app-users-0.json')
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).users.map(({ username }) => username) : []
}

async function up(context) {
  const { root, run, say, profiles, apps, waitSeconds } = context
  const { problems, moved } = await look(context)
  for (const problem of problems) say(`stack: ${problem}`)
  if (problems.length) return 1
  const code = writeEnv(root)
  if (code) return code
  for (const [name, port] of moved) say(`stack: ${name}=${port} in the new .env, because the usual port is taken`)
  if (moved.size)
    appendFileSync(
      join(root, '.env'),
      `\n# The usual ports were taken when this file was written.\n${[...moved].map(([name, port]) => `${name}=${port}\n`).join('')}`,
    )
  const stack = stackAt(root, run)
  if (!start({ stack, profiles, apps, waitSeconds, say })) return 1
  const running = new Set(
    stack
      .containers()
      .filter(({ State }) => State === 'running')
      .map(({ Service }) => Service),
  )
  say(['\nstack: it runs. The passwords are in .env.', '', ...addressLines(stack.model(), running)].join('\n'))
  if (running.has('keycloak'))
    for (const name of localPeople(root)) say(`  Sign in as ${name}; the password is SEED_USER_PASSWORD in .env`)
  return 0
}

async function check(context) {
  const { problems, moved } = await look(context)
  for (const problem of problems) context.say(`stack: ${problem}`)
  for (const [name, port] of moved)
    context.say(`stack: the usual port is taken, so up would write ${name}=${port} into the new .env`)
  if (!problems.length) context.say('stack: nothing is in the way')
  return problems.length ? 1 : 0
}

/** Docker has to answer before anything is stopped or deleted. */
function needsDocker(run, say) {
  const [problem] = toolProblems(run)
  if (problem) say(`stack: ${problem}`)
  return Boolean(problem)
}

function down({ stack, run, say }) {
  if (needsDocker(run, say)) return 1
  return stack.compose(['--profile', '*', 'down'], { show: true }).ok ? 0 : 1
}

/**
 * Deletes the data of this stack and of nothing else. `down --volumes` would believe the Compose file alone; here a
 * volume goes by its own name, and only when it carries this project's mark and the file knows it. A name that a second
 * folder uses as well belongs to both, so nothing is deleted then.
 */
function reset({ root, stack, run, say, confirm }) {
  if (needsDocker(run, say)) return 1
  const model = stack.model()
  const marked = stack.volumes(model.name)
  const isOurs = ({ name, key }) => model.volumes?.[key]?.name === name && !model.volumes[key].external
  const ours = marked.filter(isOurs)
  const rest = marked.filter((volume) => !isOurs(volume))
  const where = run('docker', [
    'ps',
    '--all',
    '--filter',
    `label=${LABEL}.project=${model.name}`,
    '--format',
    `{{.Label "${LABEL}.project.working_dir"}}`,
  ])
  const others = [...new Set(linesOf(where.out))].filter((folder) => !samePlace(folder, root))
  if (!where.ok || others.length) {
    say(
      `stack: nothing was deleted. The project name ${model.name} is also used in ${others.join(', ') || 'a place Docker did not name'}: give one of the two another COMPOSE_PROJECT_NAME`,
    )
    return 1
  }
  if (rest.length)
    say(`stack: left alone, because compose.yaml does not know them: ${rest.map(({ name }) => name).join(', ')}`)
  if (!ours.length) {
    say(`stack: the project ${model.name} has no data to delete`)
    return 0
  }
  say(
    [
      'stack: reset stops this stack and deletes for ever, with everything in them, the volumes:',
      ...ours.map(({ name }) => `  ${name}`),
      'The code, .env, the images and every other project stay as they are.',
    ].join('\n'),
  )
  if (confirm !== model.name) {
    if (confirm) say(`stack: this project is called ${model.name}, not ${confirm}`)
    say(`stack: nothing was deleted. With the owner's yes: node infra/docker/stack.mjs reset --confirm ${model.name}`)
    return 1
  }
  if (!stack.compose(['--profile', '*', 'down'], { show: true }).ok) return 1
  const { ok, err } = run('docker', ['volume', 'rm', ...ours.map(({ name }) => name)])
  say(ok ? 'stack: deleted. The next up starts from nothing' : `stack: not everything was deleted: ${err.trim()}`)
  return ok ? 0 : 1
}

const COMMANDS = { up, check, down, reset }

function readArgs(argv) {
  const [first] = argv
  const command = first && !first.startsWith('-') ? first : 'up'
  if (!Object.hasOwn(COMMANDS, command)) throw wrongUse(`there is no command ${command}; see --help`)
  const rest = argv.slice(first === command ? 1 : 0)
  const options = { command, profiles: [], confirm: null }
  for (let i = 0; i < rest.length; i += 2) {
    const [flag, value] = [rest[i], rest[i + 1]]
    const fits =
      (flag === '--confirm' && command === 'reset') || (flag === '--profile' && ['up', 'check'].includes(command))
    if (!fits) throw wrongUse(`${command} does not know ${flag}; see --help`)
    if (!value || value.startsWith('-')) throw wrongUse(`${flag} needs a value`)
    if (flag === '--confirm') options.confirm = value
    else options.profiles.push(value)
  }
  return options
}

export async function main(
  argv,
  { root = ROOT, run = runProgram, env = process.env, platform = process.platform, isFree, say = console.log } = {},
) {
  try {
    const { command, profiles, confirm } = readArgs(argv)
    if (!existsSync(join(root, 'compose.yaml')))
      throw wrongUse('there is no compose.yaml in the root of this repository')
    const { stack: settings = {} } = readSettings(root)
    const wanted = [...new Set([...(settings.profiles ?? []), ...profiles])]
    const apps = (settings.apps ?? []).filter((app) => existsSync(join(root, app.exists))).map(({ service }) => service)
    return await COMMANDS[command]({
      root,
      run,
      env,
      platform,
      isFree,
      say,
      confirm,
      apps,
      profiles: wanted,
      stack: stackAt(root, run),
      waitSeconds: settings.waitSeconds ?? 600,
      starts: (name, service) =>
        apps.includes(name) || !service.profiles?.length || service.profiles.some((one) => wanted.includes(one)),
    })
  } catch (error) {
    say(`stack: ${error.message}`)
    return error.code === 2 ? 2 : 1
  }
}

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2)
  if (args.includes('--help') || args.includes('-h')) console.log(HELP.trim())
  else process.exitCode = await main(args)
}
