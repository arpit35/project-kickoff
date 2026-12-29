// The ports of the app's own servers. vite.config.ts and playwright.config.ts take them from here, so none is written
// twice, and a second checkout on this machine (a worktree of another slice) gets others through its environment:
//
//   DEV_PORT      `pnpm dev`, else 5173
//   PREVIEW_PORT  `pnpm preview`, else 4173
//   E2E_PORT      the built app under the browser tests, else any free port
//
// vite.config.ts has to say `server: { port: devPort() }, preview: { port: previewPort() }`.
import { execFileSync } from 'node:child_process'

import { PROGRAM_MS } from './limits.ts'

type Env = Record<string, string | undefined>

/** The port that a variable names, or `otherwise` when it is not set. A mistake stops the start and is not guessed at. */
export function portFrom(env: Env, name: string, otherwise: number): number {
  const text = env[name]?.trim()
  if (!text) return otherwise
  const port = Number(text)
  if (/^\d+$/.test(text) && port >= 1 && port <= 65_535) return port
  throw new Error(`${name}="${text}" is not a port, a whole number from 1 to 65535`)
}

export const devPort = (env: Env = process.env) => portFrom(env, 'DEV_PORT', 5173)
export const previewPort = (env: Env = process.env) => portFrom(env, 'PREVIEW_PORT', 4173)

// Playwright reads its settings in one go and cannot wait for a socket, so a second Node looks for the port.
const LOOK = `
const server = require('node:net').createServer()
server.listen({ port: 0, host: '127.0.0.1', exclusive: true }, () => {
  const { port } = server.address()
  server.close(() => process.stdout.write(String(port)))
})`

/** A port that nobody uses at this moment. */
export const freePort = () =>
  Number(execFileSync(process.execPath, ['-e', LOOK], { encoding: 'utf8', timeout: PROGRAM_MS }))

/** Playwright's workers read the settings again, each in a process of its own. Here they find the port of this run. */
const CHOSEN = 'E2E_PORT_CHOSEN'

/** The port of the built app under the browser tests: the same in the runner and in each of its workers. */
export function e2ePort(env: Env = process.env, find: () => number = freePort): number {
  if (env.E2E_PORT?.trim()) return portFrom(env, 'E2E_PORT', 0)
  const chosen = portFrom(env, CHOSEN, 0) || find()
  env[CHOSEN] = String(chosen)
  return chosen
}
