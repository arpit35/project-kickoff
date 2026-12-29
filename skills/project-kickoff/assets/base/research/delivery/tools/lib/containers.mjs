// The containers of this project that somebody left behind. No list of processes shows them: Docker keeps them in a
// machine of its own, and one that cannot start is started again for hours, beside whatever else runs on this computer.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'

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

// ------------------------------------------------------------------ memory

const UNITS = { B: 1, KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12, KIB: 1024, MIB: 1024 ** 2, GIB: 1024 ** 3, TIB: 1024 ** 4 }
const inGB = (bytes) => bytes / UNITS.GIB
/** "71.26MiB" in GB, as Docker writes the memory that a container uses. */
const sizeOf = (text) => {
  const [, number, unit] = /^([\d.]+)\s*([KMGT]?i?B)/i.exec(text ?? '') ?? []
  return number ? inGB(Number(number) * UNITS[unit.toUpperCase()]) : 0
}
const round = (gb) => Math.round(gb * 10) / 10

/**
 * Whether Docker's machine has `needGB` left for a step's containers: `{ fits, needGB, totalGB, usedGB, othersHoldIt,
 * holders }`. A container started by hand counts with its whole limit, because it may still take it; the limits of a
 * Compose stack come to far more than it ever uses. `othersHoldIt`: beside our own alone there would be room, so it is
 * worth waiting for the other project. A Docker that does not answer stops nothing: the step itself will say so.
 */
export function dockerRoom(slug, needGB, { ask = docker } = {}) {
  const total = ask(['info', '--format', '{{.MemTotal}}'])
  if (total.note) return { fits: true, note: total.note }
  const lines = (answer) => (answer.out ?? '').split('\n').filter((line) => line.trim())
  const used = new Map(lines(ask(['stats', '--no-stream', '--format', '{{json .}}'])).map((line) => JSON.parse(line)).map((c) => [c.Name, sizeOf(c.MemUsage)]))
  const format = '{{json .Name}} {{.HostConfig.Memory}} {{json .Config.Image}} {{json .Config.Labels}}'
  const known = new Map((used.size ? lines(ask(['inspect', '--format', format, ...used.keys()])) : []).flatMap((line) => {
    const [, name, cap, image, labels] = /^"\/?([^"]+)" (\d+) "([^"]*)" (.*)$/.exec(line) ?? []
    return name ? [[name, { cap: inGB(Number(cap)), image, project: JSON.parse(labels)?.['com.docker.compose.project'] }]] : []
  }))
  const isOurs = (text) => new RegExp(`(?:^|/)${escapeRegExp(slug)}(?:[-:@]|$)`).test(text ?? '')
  const holders = new Map()
  for (const [name, use] of used) {
    const { cap = 0, image, project } = known.get(name) ?? {}
    const key = project ?? name
    const before = holders.get(key) ?? { name: key, gb: 0, isOurs: [project, name, image].some(isOurs), end: project ? howToEndProject(project) : `docker stop ${name}` }
    holders.set(key, { ...before, gb: before.gb + (project ? use : Math.max(use, cap)) })
  }
  const all = [...holders.values()].sort((a, b) => b.gb - a.gb)
  const sum = (list) => list.reduce((gb, h) => gb + h.gb, 0)
  const totalGB = inGB(Number(total.out))
  const fits = sum(all) + needGB <= totalGB
  return {
    fits, needGB, totalGB: round(totalGB), usedGB: round(sum(all)),
    othersHoldIt: !fits && sum(all.filter((h) => h.isOurs)) + needGB <= totalGB,
    holders: all.map((h) => ({ ...h, gb: round(h.gb) })),
  }
}

/** That in words. */
export const describeRoom = ({ needGB, totalGB, usedGB, holders }) =>
  `needs ${needGB} GB of Docker's memory, and its machine has ${totalGB}, of which ${usedGB} are taken: ${holders.slice(0, 5).map((h) => `${h.name} ${h.gb} GB`).join(', ') || 'by nobody'}`

/**
 * Waits while another project's containers hold the memory that a step needs, and gives null once there is room. Our own
 * are nobody's to wait for: then it gives what it saw at once. `onWait` is told at the start and every five minutes.
 */
export async function waitForDockerRoom({ slug, needGB, timing, onWait = () => {}, look = () => dockerRoom(slug, needGB) }) {
  let told = 0
  for (;;) {
    const room = look()
    if (room.fits) return null
    if (!room.othersHoldIt) return room
    if (Date.now() - told >= 300_000) {
      onWait(room)
      told = Date.now()
    }
    await pause(timing.lookSeconds * 15_000)
  }
}
