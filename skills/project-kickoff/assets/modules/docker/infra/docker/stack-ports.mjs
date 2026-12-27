// The ports of the stack: which variable moves one, whether it is free, who holds it, and where it could go. Docker's own
// message comes late, and names neither the program that holds a port nor the variable that moves it.
import { createServer } from 'node:net'

import { linesOf } from './common.mjs'
import { variablesOf } from './compose-lint.mjs'

/** Every published port of a resolved model: `[{ service, port, target }]`. */
export const portsOf = (model) =>
  Object.entries(model.services ?? {}).flatMap(([service, { ports = [] }]) =>
    ports
      .filter(({ published }) => published)
      .map(({ published, target }) => ({ service, port: Number(published), target: Number(target) })),
  )

/** The variable that moves each port: Map of port → name, with the values that hold now. */
export function portVariables(texts, values) {
  const found = new Map()
  for (const [name, fallback] of variablesOf(texts)) {
    const port = Number(values[name] || fallback)
    if (name.endsWith('_HOST_PORT') && port) found.set(port, name)
  }
  return found
}

/**
 * How each system lists what listens. On Windows a second program may bind a port that has a listener already, and on
 * macOS a port that was just freed looks taken, so there a trial alone would lie. A listener on Windows is known by its
 * empty other end, `0.0.0.0:0`, because the word for its state is translated.
 */
const TABLES = {
  win32: { args: ['-ano'], row: /^\s*TCP\s+\S+:(\d+)\s+\S+:0\s+\S+\s+(\d+)/ },
  darwin: { args: ['-an', '-p', 'tcp'], row: /^tcp\S*\s+\d+\s+\d+\s+\S+\.(\d+)\s+\S+\s+LISTEN/ },
}

/** The ports with a listener: Map of port → its process ID where the table has one; null where a trial is enough. */
export function listening(platform, run) {
  const table = TABLES[platform]
  const listed = table && run('netstat', table.args)
  if (!listed?.ok) return null
  return new Map(
    linesOf(listed.out).flatMap((line) => {
      const [, port, id] = table.row.exec(line) ?? []
      return port ? [[Number(port), id ?? null]] : []
    }),
  )
}

const canBind = (port, host) =>
  new Promise((done) => {
    const server = createServer()
    server.once('error', () => done(false))
    server.listen({ port, host, exclusive: true }, () => server.close(() => done(true)))
  })

/** A test of one port, for the whole run of the script. */
export function portTest(platform, run, bind = canBind) {
  const taken = listening(platform, run)
  if (taken) return async (port) => !taken.has(port) && bind(port, '127.0.0.1')
  return async (port) => (await bind(port, '127.0.0.1')) && bind(port, '0.0.0.0')
}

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
      const how = variable
        ? `set ${variable} in .env to a free one`
        : 'it has no *_HOST_PORT variable that could move it'
      problems.push(`port ${port} for ${service} is held by ${holder(port)}: ${how}, or end that program yourself`)
    }
  }
  return { moved, problems }
}
