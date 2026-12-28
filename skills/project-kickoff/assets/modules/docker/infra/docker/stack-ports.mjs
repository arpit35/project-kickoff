// The ports of the stack: which are published, which variable moves one, and whether it is free. Both scripts that start a
// stack ask here; whose a taken port is, and where it could go, only stack.mjs wants to know.
import { createServer } from 'node:net'

import { linesOf } from './common.mjs'
import { portNames, variablesOf } from './compose-lint.mjs'

/** Every published port of a resolved model: `[{ service, port, target }]`. */
export const portsOf = (model) =>
  Object.entries(model.services ?? {}).flatMap(([service, { ports = [] }]) =>
    ports
      .filter(({ published }) => published)
      .map(({ published, target }) => ({ service, port: Number(published), target: Number(target) })),
  )

/** The variable that moves each port: Map of port → name, with the values that hold now. */
export function portVariables(texts, values) {
  const defaults = variablesOf(texts)
  const ports = [...portNames(texts)].map((name) => [Number(values[name] || defaults.get(name)), name])
  return new Map(ports.filter(([port]) => port))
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
