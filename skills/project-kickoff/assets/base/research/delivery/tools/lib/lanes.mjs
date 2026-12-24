// Lanes: the git worktrees in which several slices are built side by side. Each open lane has a number, and from it
// its own ports and Compose project name, so that two lanes never share a server or a database. The coordinator opens
// and closes them with worktree.mjs; verify.mjs and machine-lock.mjs give a lane's settings to what they start there.
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { readJson, stateDir } from './processes.mjs'
import { ROOT, trueCase } from './repo.mjs'

export const lanesDir = (cwd = ROOT) => join(stateDir(cwd), 'lanes')
export const laneFile = (id, cwd = ROOT) => join(lanesDir(cwd), `${id}.json`)
export const branchOf = (id) => `slice/${id.toLowerCase()}`

/** The lanes that are open, by number: `[{ id, lane, branch, path, base, baseCommit, ports, composeProject }]`. */
export function openLanes(cwd = ROOT) {
  const dir = lanesDir(cwd)
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .map((name) => readJson(join(dir, name)))
    .filter(Boolean)
    .sort((a, b) => a.lane - b.lane)
}

/** The ports of lane `lane` (1, 2, …), `{ NAME: port }`; the main tree is lane 0 and keeps the project's own ports. */
export const lanePorts = ({ portBase, portStep, ports }, lane) =>
  Object.fromEntries(ports.map((name, i) => [name, portBase + lane * portStep + i]))

/** The lane a working tree is, or null for the main tree. */
export const laneOf = (tree = ROOT, cwd = tree) =>
  openLanes(cwd).find((l) => trueCase(l.path) === trueCase(tree)) ?? null

/** What a command in a lane gets in its environment, so that it takes the lane's ports by itself. */
export function laneEnv(lane) {
  if (!lane) return {}
  const ports = Object.fromEntries(Object.entries(lane.ports).map(([name, port]) => [name, String(port)]))
  return { ...ports, COMPOSE_PROJECT_NAME: lane.composeProject, DELIVERY_LANE: String(lane.lane) }
}
