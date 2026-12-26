// The containers of this project that somebody left behind. No list of processes shows them: Docker keeps them in a
// machine of its own, and one that cannot start is started again for hours, beside whatever else runs on this computer.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { escapeRegExp } from './globs.mjs'
import { ROOT } from './repo.mjs'
import { startPlan } from './spawn.mjs'

const COMPOSE_FILES = ['compose.yaml', 'compose.yml', 'docker-compose.yaml', 'docker-compose.yml']
/** Started again this often, the last time so short ago, and not well yet: it will not come up by itself. */
const TRIES = 2
const RECENT_MS = 2 * 60_000

/** Asks Docker something; `{ out }`, or `{ note }` with the first line of what went wrong. */
function docker(args) {
  const { file, args: words, options } = startPlan(['docker', ...args])
  const r = spawnSync(file, words, { encoding: 'utf8', windowsHide: true, timeout: 60_000, maxBuffer: 64 << 20, ...options })
  if (r.status === 0) return { out: r.stdout }
  const said = r.error?.code === 'ENOENT' ? 'it is not installed here' : String(r.stderr || r.error?.message || 'no answer').trim().split('\n')[0]
  return { note: `nobody looked for containers, because Docker did not answer: ${said.slice(0, 200)}` }
}

const label = (labels, name) => new RegExp(`(?:^|,)com\\.docker\\.compose\\.${escapeRegExp(name)}=([^,]*)`).exec(labels ?? '')?.[1] ?? null

/**
 * The containers whose Compose project is this one's or a lane's, also those that have ended:
 * `{ containers: [{ name, project, service, status, isUp, keepsRestarting }], note }`. A project without a Compose file
 * has none, and Docker is not asked.
 */
export function projectContainers(slug, { root = ROOT, ask = docker, now = Date.now() } = {}) {
  if (!COMPOSE_FILES.some((name) => existsSync(join(root, name)))) return { containers: [] }
  const listed = ask(['ps', '--all', '--format', '{{json .}}'])
  if (listed.note) return { containers: [], note: listed.note }
  const ours = listed.out.split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line)).flatMap((c) => {
    const project = label(c.Labels, 'project')
    return project === slug || project?.startsWith(`${slug}-`) ? [{ name: c.Names, project, service: label(c.Labels, 'service'), state: c.State, status: c.Status }] : []
  })
  if (!ours.length) return { containers: [] }
  // Between two tries a container says "running" like a healthy one; only the count of its starts tells them apart.
  const looked = ask(['inspect', '--format', '{{json .Name}} {{.RestartCount}} {{json .State.StartedAt}}', ...ours.map((c) => c.name)])
  const tries = new Map([...(looked.out ?? '').matchAll(/^"\/?([^"]+)" (\d+) "([^"]+)"/gm)].map(([, name, count, at]) => [name, { count: Number(count), at: Date.parse(at) }]))
  const containers = ours.map(({ state, ...c }) => {
    const { count = 0, at = 0 } = tries.get(c.name) ?? {}
    const isUp = ['running', 'restarting', 'paused'].includes(state)
    return { ...c, isUp, keepsRestarting: state === 'restarting' || (isUp && count >= TRIES && now - at < RECENT_MS && !/\(healthy\)/.test(c.status)) }
  })
  return { containers, ...(looked.note ? { note: looked.note } : {}) }
}

export const howToEndProject = (project) => `docker compose -p ${project} down`

/**
 * What was left behind (`left`): containers of a lane that is closed, and any that keeps restarting. `up` are the other
 * projects that run now: whoever started one takes it down.
 */
export function leftContainers(slug, lanes, options) {
  const { containers, note } = projectContainers(slug, options)
  const open = new Set(lanes.map((l) => l.composeProject))
  const isLane = new RegExp(`^${escapeRegExp(slug)}-[a-z]+-?\\d+[a-z]?$`)
  const why = (c) => (c.keepsRestarting ? 'it keeps restarting' : isLane.test(c.project) && !open.has(c.project) ? 'its lane is closed' : null)
  const left = containers.filter(why).map((c) => ({ container: c.name, project: c.project, service: c.service, status: c.status, why: why(c), end: howToEndProject(c.project) }))
  const named = new Set(left.map((c) => c.project))
  const up = [...new Set(containers.filter((c) => c.isUp && !named.has(c.project)).map((c) => c.project))]
  return { left, up: up.map((project) => ({ upNow: project, services: containers.filter((c) => c.project === project).map((c) => c.service), end: howToEndProject(project) })), note }
}
