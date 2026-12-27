// What the tests of a release play against. Docker, cosign, the registry and git are a small model here: containers that
// start, become healthy or do not, stop and go.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after } from 'node:test'

import { SETTINGS } from './common.mjs'
import { main } from './release.mjs'

export const digest = (letter) => `sha256:${letter.repeat(64)}`
export const [OLD, NEW, OLDER] = ['a', 'b', 'c'].map((letter) => letter.repeat(40))
export const ref = (name, letter) => `ghcr.io/anna/shop-${name}@${digest(letter)}`
export const IDENTITY = 'https://github.com/Anna/shop/.github/workflows/images.yml@refs/heads/main'

const made = []
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })))
/** The repository, with the settings of its images; `release` are those of images.release. */
export function repo(release = {}) {
  const root = mkdtempSync(join(tmpdir(), 'release-'))
  made.push(root)
  const image = (name, more) => ({
    name,
    dockerfile: `${name}.Dockerfile`,
    exists: 'here',
    changes: [`${name}/**`],
    ...more,
  })
  const images = {
    registry: 'ghcr.io',
    release: { watchSeconds: 20, ...release },
    list: [image('web'), image('api', { services: ['api', 'worker'], migrate: 'migrate' })],
  }
  for (const [path, text] of [
    [SETTINGS, JSON.stringify({ images })],
    ['here', ''],
  ]) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

/**
 * A host and the programs around it. `web` holds a port of the machine, `api` and `worker` do not. `health(ref)` says how
 * a container of that image does; the default is well. `replicas` is what the Compose file says about `api`.
 * `silent(line)` says which commands get no answer.
 */
export function host(state = {}) {
  const at = {
    calls: [],
    containers: [],
    time: 0,
    serial: 0,
    health: () => 'healthy',
    signed: () => true,
    migrates: true,
    diff: '',
    stops: true,
    ...state,
  }
  const model = {
    services: {
      web: { ports: [{ published: '8080' }], build: {} },
      api: at.replicas ? { deploy: { replicas: at.replicas } } : {},
      worker: {},
      migrate: {},
    },
  }
  const place = (service, image, labels) =>
    at.containers.push({ id: `${service}-${++at.serial}`, service, image, labels, status: 'running', restarts: 0 })
  for (const [service, image, labels] of at.begin ?? []) place(service, image, labels ?? {})
  const say = (out, ok = true) => ({ ok, missing: false, out: ok ? out : '', err: ok ? '' : out })
  const find = (ids) => at.containers.filter(({ id }) => ids.includes(id))

  /** The services of an override text, as Compose would read them. */
  const asked = (text) =>
    Object.fromEntries(
      [...text.matchAll(/^ {2}"(.+)":\n(?: {4}build.*\n)? {4}image: (.+)\n.*\n {4}labels: (.+)$/gm)].map(
        ([, name, image, labels]) => [name, { image: JSON.parse(image), labels: JSON.parse(labels) }],
      ),
    )

  function compose(args, input) {
    const [command, ...rest] = args
    const named = rest.filter((arg) => arg in model.services)
    if (command === 'config') return say(JSON.stringify(model))
    if (command === 'ps')
      return say(
        at.containers
          .filter(({ service }) => named.includes(service))
          .map(({ id }) => id)
          .join('\n'),
      )
    if (command === 'rm')
      at.containers = at.containers.filter(({ service, status }) => !named.includes(service) || status === 'running')
    if (command === 'run') return at.migrates ? say('') : say('column "x" is locked', false)
    if (command === 'up') {
      if (at.composeFails?.(asked(input))) return say('Bind for 0.0.0.0:8080 failed', false)
      const beside = rest.includes('--no-recreate')
      for (const service of named) {
        const { image, labels } = asked(input)[service]
        if (!beside) at.containers = at.containers.filter((one) => one.service !== service)
        const wanted = beside ? Number(rest.find((arg) => arg.startsWith(`${service}=`)).split('=')[1]) : 1
        while (at.containers.filter((one) => one.service === service).length < wanted) place(service, image, labels)
      }
    }
    return say('')
  }

  const run = (program, args, { input } = {}) => {
    at.calls.push(
      [program, ...args.filter((arg) => !['--profile', '*', '-f', '-', 'compose.yaml'].includes(arg))].join(' '),
    )
    if (at.silent?.(at.calls.at(-1))) return say('error during connect: no answer', false)
    if (program === 'git') {
      if (args[0] === 'remote') return say('git@github.com:Anna/shop.git')
      if (args[0] === 'rev-parse') return say(args[2].replace('^{commit}', ''))
      if (args[0] === 'rev-list') return say([args.at(-1), OLDER].join('\n'))
      if (args[0] === 'merge-base') return say('', at.isAncestor ?? true)
      return say(at.diff)
    }
    if (program === 'cosign') {
      if (at.cosign === 'missing') return { ok: false, missing: true, out: '', err: 'ENOENT' }
      const image = args.at(-1)
      if (!at.signed(image)) return say(at.refusal ?? 'Error: no signatures found', false)
      return say(
        JSON.stringify([
          { critical: { image: { 'docker-manifest-digest': image.split('@')[1] } }, optional: { Subject: IDENTITY } },
        ]),
      )
    }
    const [command, ...rest] = args
    if (command === 'compose')
      return compose(
        rest.filter((arg) => !['--profile', '*', '-f', '-', 'compose.yaml', 'live.yaml'].includes(arg)),
        input,
      )
    if (command === 'buildx') {
      const [, name, commit] = /shop-(\w+):sha-(\w+)$/.exec(rest[2])
      const letter = (at.published ?? { web: { [OLD]: 'a', [NEW]: 'b' }, api: { [OLD]: 'a', [NEW]: 'b' } })[name][
        commit
      ]
      return letter ? say(JSON.stringify({ digest: digest(letter) })) : say('ERROR: not found', false)
    }
    if (command === 'inspect') {
      return say(
        JSON.stringify(
          find(rest).map(({ id, service, image, labels, status, restarts }) => ({
            Id: id,
            Image: digest('9'),
            RestartCount: restarts,
            Config: { Image: image, Labels: { 'com.docker.compose.service': service, ...labels } },
            State: {
              Status: status,
              ExitCode: 1,
              Health: { Status: at.health(image, at), Log: [{ Output: 'no database' }] },
            },
          })),
        ),
      )
    }
    if (command === 'stop' && !at.stops) return say('timeout', false)
    if (command === 'stop') for (const one of find(rest)) one.status = 'exited'
    if (command === 'start') for (const one of find(rest)) one.status = 'running'
    if (command === 'rm') at.containers = at.containers.filter(({ id }) => !rest.includes(id))
    return say('')
  }
  /** What people get now: service → images of the running containers. */
  const serves = () =>
    Object.fromEntries(
      Object.keys(model.services)
        .map((name) => [
          name,
          at.containers.filter((one) => one.service === name && one.status === 'running').map(({ image }) => image),
        ])
        .filter(([, images]) => images.length),
    )
  return Object.assign(at, { run, serves, sleep: async (ms) => void (at.time += ms), now: () => at.time })
}

/** Runs the command on that host: `{ code, said }`. */
export async function ask(args, at, { root = repo(), ...more } = {}) {
  const lines = []
  const { error } = console
  console.error = (line) => lines.push(line)
  try {
    const code = await main(args, {
      root,
      run: at.run,
      env: {},
      now: at.now,
      sleep: at.sleep,
      log: (line) => lines.push(line),
      ...more,
    })
    return { code, said: lines.join('\n') }
  } finally {
    console.error = error
  }
}

export const all = (letter) => ({ web: [ref('web', letter)], api: [ref('api', letter)], worker: [ref('api', letter)] })
export const begin = (letter) => [
  ['web', ref('web', letter)],
  ['api', ref('api', letter)],
  ['worker', ref('api', letter)],
]
/** The commands that change something, by their first words. */
export const steps = ({ calls }) =>
  calls
    .filter((line) => /^docker (compose (up|run|rm)|pull|stop|start|rm)/.test(line))
    .map((line) =>
      line
        .split(' ')
        .slice(1, line.startsWith('docker compose') ? 3 : 2)
        .join(' '),
    )
