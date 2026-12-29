import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, describe, it } from 'node:test'

import { documentedIn, lintModel, main, portNames, unpinnedIn, variablesOf } from './compose-lint.mjs'

const DIGEST = `sha256:${'0123456789abcdef'.repeat(4)}`

const made = []
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })))
/** A temporary git repository with these files. */
function repo(files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'compose-lint-'))
  made.push(root)
  spawnSync('git', ['init', '--quiet', root])
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}
/** Runs main with the console held back: `[exit code, everything it printed]`. */
function quiet(args, root) {
  const { log, error } = console
  const lines = []
  console.log = console.error = (line) => lines.push(line)
  try {
    return [main(args, root), lines.join('\n')]
  } finally {
    Object.assign(console, { log, error })
  }
}

/** A model with one service that breaks no rule, changed by `change`. */
const model = (change = {}, more = {}) => ({
  name: 'app',
  services: {
    db: {
      image: `postgres:18@${DIGEST}`,
      ports: [{ host_ip: '127.0.0.1', published: '5432', target: 5432 }],
      mem_limit: '536870912',
      memswap_limit: '536870912',
      restart: 'unless-stopped',
      healthcheck: { test: ['CMD', 'pg_isready'] },
      environment: { POSTGRES_PASSWORD: 'CHANGE_ME' },
      ...change,
    },
  },
  ...more,
})
const variables = new Map([['POSTGRES_HOST_PORT', '5432']])
const found = (m, options = { variables }) => lintModel(m, options).map((f) => `${f.rule} ${f.where}: ${f.message}`)

describe('a service', () => {
  it('passes with a digest, a memory limit, a health check and a local port that can be moved', () => {
    assert.deepEqual(found(model()), [])
  })

  it('fails when its port is open to the network, or cannot be moved', () => {
    const open = model({ ports: [{ published: '5432', target: 5432 }] })
    assert.deepEqual(found(open), ['ports db: 5432 to 5432 is open on every interface'])
    const fixed = model({ ports: [{ host_ip: '127.0.0.1', published: '6379', target: 6379 }] })
    assert.deepEqual(found(fixed), ['ports db: 6379 to 6379 is not the default of a variable, so nothing can move it'])
  })

  it('fails on the network of the machine itself, where every port is open', () => {
    assert.match(
      found(model({ ports: undefined, network_mode: 'host' }))[0],
      /^ports db: uses the network of the machine/,
    )
  })

  it('fails without a memory limit, or when it may swap', () => {
    assert.deepEqual(found(model({ mem_limit: undefined })), ['memory db: has no memory limit'])
    assert.match(found(model({ memswap_limit: undefined }))[0], /it can swap/)
  })

  it('needs a health check unless it runs once or says why it has none', () => {
    const without = { healthcheck: undefined }
    assert.deepEqual(found(model(without)), ['health db: keeps running and has no health check'])
    assert.deepEqual(found(model({ ...without, restart: 'no' })), [])
    assert.deepEqual(found(model({ ...without, labels: { 'lint.no-healthcheck': 'the image has no shell' } })), [])
  })

  it('fails when a secret is written in the file, by itself or inside an address', () => {
    assert.match(found(model({ environment: { POSTGRES_PASSWORD: 'hunter2' } }))[0], /^secrets db: POSTGRES_PASSWORD/)
    assert.match(found(model({ environment: { DATABASE_URL: 'postgresql://app:hunter2@db/app' } }))[0], /DATABASE_URL/)
    const fine = {
      DATABASE_URL: 'postgresql://app:CHANGE_ME@db/app',
      S3_ACCESS_KEY_ID: 'local',
      TOKEN: '',
      WEB_URL: 'http://web:80',
    }
    assert.deepEqual(found(model({ environment: fine })), [])
  })

  it('fails when a secret is written into the command, the entrypoint or what the build is given', () => {
    const wrong = [
      { command: ['redis-server', '--requirepass', 'hunter2'] },
      { command: ['app', '--db-password=hunter2'] },
      { entrypoint: ['sh', '-c', 'app --url postgres://app:hunter2@db/app'] },
    ]
    for (const change of wrong)
      assert.match(found(model(change))[0], /^secrets db: its (command|entrypoint)/, JSON.stringify(change))
    const build = { context: '/repo', args: { NPM_TOKEN: 'hunter2', APP: 'api' } }
    assert.deepEqual(found(model({ image: undefined, build })), [
      'secrets db: NPM_TOKEN is written in a Compose file; take it from .env',
    ])
    const fine = [
      'redis-server',
      '--requirepass',
      '"$REDISCLI_AUTH"',
      '--password-file',
      '/run/secrets/x',
      '--token=CHANGE_ME',
    ]
    assert.deepEqual(found(model({ command: fine })), [])
  })

  it('fails on a name that only one stack on the machine can have', () => {
    assert.match(found(model({ container_name: 'db' }))[0], /^names db: has a container_name/)
    const volumes = { data: { name: 'app_data' }, shared: { name: 'data' }, theirs: { name: 'x', external: true } }
    assert.deepEqual(found(model({}, { volumes })), [
      'names volumes shared: is always called data, so two stacks would share it',
    ])
  })

  it('fails on an image without a digest, also as the base of a Dockerfile', () => {
    assert.deepEqual(found(model({ image: 'postgres:18' })), ['images db: postgres:18 has no digest'])
    const built = model({ image: undefined, build: { context: '/repo', dockerfile: 'infra/docker/api.Dockerfile' } })
    const paths = []
    const readDockerfile = (path) => {
      paths.push(path)
      return 'FROM python:3.14\n'
    }
    const message = 'images db: is built from python:3.14, which has no digest'
    assert.deepEqual(found(built, { variables, readDockerfile }), [message])
    assert.deepEqual(paths, [join('/repo', 'infra/docker/api.Dockerfile')])
    assert.deepEqual(
      found(model({ image: undefined, build: { context: '/repo', dockerfile_inline: 'FROM python:3.14' } })),
      [message],
    )
  })
})

describe('a Dockerfile', () => {
  it('may start from nothing, from its own stages, and from what has a digest', () => {
    const text = [
      `# syntax=docker/dockerfile:1@${DIGEST}`,
      `ARG BASE=node:26@${DIGEST}`,
      'FROM ${BASE} AS build',
      'FROM --platform=$BUILDPLATFORM build AS second',
      'RUN --mount=type=cache,target=/x true',
      'FROM scratch',
      'COPY --from=second /a /a',
      'COPY --from=0 /b /b',
    ].join('\n')
    assert.deepEqual(unpinnedIn(text), [])
  })

  it('names everything else that it pulls', () => {
    const text = [
      '# syntax=docker/dockerfile:1',
      'ARG TAG=26',
      'FROM \\',
      '  # a comment inside',
      '  node:${TAG} AS build',
      'COPY --from=ghcr.io/astral-sh/uv:0.13 /uv /uv',
      'RUN --mount=type=bind,from=busybox:1,target=/b true',
    ].join('\n')
    assert.deepEqual(unpinnedIn(text), ['docker/dockerfile:1', 'node:26', 'ghcr.io/astral-sh/uv:0.13', 'busybox:1'])
  })
})

describe('the variables', () => {
  it('are read from the files, with their defaults, but not from comments or escaped dollars', () => {
    const text = [
      'name: ${COMPOSE_PROJECT_NAME:-app}',
      '# ${OLD:-1}',
      'port: ${DB_HOST_PORT:-5432}',
      'password: ${DB_PASSWORD:?set it}',
      'test: echo $${INSIDE}',
    ].join('\n')
    assert.deepEqual(
      [...variablesOf([text])],
      [
        ['COMPOSE_PROJECT_NAME', 'app'],
        ['DB_HOST_PORT', '5432'],
        ['DB_PASSWORD', null],
      ],
    )
  })

  it('move a port when they stand for the one of this machine, in every form that Compose knows', () => {
    const text = `services:
  one:
    ports:
      - 127.0.0.1:\${ONE:-80}:80
      # - "\${OLD:-1}:1"

      - "\${ADDRESS:-127.0.0.1}:\${TWO:-81}:\${INSIDE:-81}/tcp" # the second
    environment:
      - LINK=http://localhost:\${THREE:-82}:x
  two:
    ports:
    - target: \${INSIDE}
      published: "\${FOUR:-83}"
      host_ip: \${ADDRESS}
  three: { ports: ["\${FIVE:-84}:84", { target: 85, published: "\${SIX:-85}" }], image: x }
x-ports: ["\${DB_HOST_PORT:-5432}"]
`
    assert.deepEqual([...portNames([text])].sort(), ['DB_HOST_PORT', 'FIVE', 'FOUR', 'ONE', 'SIX', 'TWO'])
    assert.deepEqual([...portNames([text.replaceAll('\n', '\r\n')])].length, 6)
    const web = { published: '80', target: 80, host_ip: '127.0.0.1' }
    const read = { variables: new Map([['ONE', '80']]), moving: new Set(['ONE']) }
    assert.deepEqual(found(model({ ports: [web] }), read), [])
  })

  it('may not give a secret a default, which would then be the password of everybody', () => {
    const read = variablesOf([
      'a: ${DB_PASSWORD:-postgres}',
      'b: ${APP_URL:-redis://:hunter2@cache}',
      'c: ${API_TOKEN:-}',
      'd: ${DB_HOST_PORT:-5432}',
    ])
    assert.deepEqual(found(model({ ports: undefined }), { variables: read }), [
      'secrets DB_PASSWORD: has a default in a Compose file; write ${DB_PASSWORD:?…} and CHANGE_ME in the example file',
      'secrets APP_URL: has a default in a Compose file; write ${APP_URL:?…} and CHANGE_ME in the example file',
    ])
  })

  it('must be documented, and two ports may not share a default', () => {
    const documented = documentedIn('# A comment\nDB_PASSWORD=CHANGE_ME\n# DB_HOST_PORT=5432\n')
    const read = new Map([...variables, ['DB_PASSWORD', null], ['DB_HOST_PORT', '5432'], ['COMPOSE_PROJECT_NAME', 'x']])
    assert.deepEqual(found(model(), { variables: read, documented }), [
      'env POSTGRES_HOST_PORT: is read by a Compose file but is not in .env.example',
      'ports DB_HOST_PORT: has the default 5432, which another variable has too',
    ])
  })
})

describe('the command', () => {
  const COMPOSE = 'services:\n  db:\n    ports: ["127.0.0.1:${DB_HOST_PORT:-5432}:5432"]\n'

  it('passes a repository without a Compose file, and checks a saved model', () => {
    assert.equal(quiet([], repo())[0], 0)
    const root = repo({
      'compose.yaml': COMPOSE,
      'infra/docker/env.example': '# DB_HOST_PORT=5432\n',
      'good.json': JSON.stringify(model()),
      'bad.json': JSON.stringify(model({ mem_limit: undefined })),
    })
    assert.equal(quiet(['--model', join(root, 'good.json')], root)[0], 0)
    const [code, said] = quiet(['--model', join(root, 'bad.json')], root)
    assert.equal(code, 1)
    assert.match(said, /^compose-lint \[memory\] db: has no memory limit\n/)
  })

  it('fails when an image is built on another Node than the one that .nvmrc pins', () => {
    const text = `ARG NODE_IMAGE=node:26.12.0-alpine@sha256:${'0'.repeat(64)}\nARG APP_DIR=web\nFROM \${NODE_IMAGE} AS build\n`
    const root = repo({
      'compose.yaml': COMPOSE,
      'infra/docker/env.example': '# DB_HOST_PORT=5432\n',
      'web.Dockerfile': text,
    })
    const built = model({ image: undefined, build: { context: root, dockerfile: 'web.Dockerfile' } })
    writeFileSync(join(root, 'model.json'), JSON.stringify(built))
    const lint = () => quiet(['--model', join(root, 'model.json')], root)
    assert.equal(lint()[0], 0, 'nothing is pinned yet')
    mkdirSync(join(root, 'web'))
    for (const same of ['26.12.0', 'v26', '26.12\n', 'lts/*']) {
      writeFileSync(join(root, 'web', '.nvmrc'), same)
      assert.equal(lint()[0], 0, same)
    }
    for (const other of ['24', '26.1', '2']) {
      writeFileSync(join(root, '.nvmrc'), other)
      assert.match(lint()[1], new RegExp(`images\\] db: is built on Node 26\\.12\\.0, but \\.nvmrc says ${other}\\n`))
    }
  })

  it('fails when an image has another Python than the project, or when uv does not see what pins it', () => {
    const root = repo({
      'compose.yaml': COMPOSE,
      'infra/docker/env.example': '# DB_HOST_PORT=5432\n',
      'api.Dockerfile': `ARG PYTHON_IMAGE=python:3.14.11-slim@sha256:${'0'.repeat(64)}\nFROM \${PYTHON_IMAGE} AS python\nARG APP_DIR=server\n`,
      'server/pyproject.toml': '',
    })
    const built = model({ image: undefined, build: { context: root, dockerfile: 'api.Dockerfile' } })
    writeFileSync(join(root, 'model.json'), JSON.stringify(built))
    const lint = () => quiet(['--model', join(root, 'model.json')], root)
    assert.equal(lint()[0], 0, 'nothing is pinned yet')
    writeFileSync(join(root, '.python-version'), '3.14.11\n')
    assert.match(
      lint()[1],
      /images\] db: \.python-version is in the root, and uv looks for it in server alone: put it there/,
    )
    writeFileSync(join(root, 'server/.python-version'), '3.14.3\n')
    assert.match(lint()[1], /images\] db: is built on Python 3\.14\.11, but server\/\.python-version says 3\.14\.3\n/)
    writeFileSync(join(root, 'server/.python-version'), '3.14.11\n')
    assert.equal(lint()[0], 0)
  })

  it('refuses a stack that lies somewhere else, instead of finding nothing in it', () => {
    const [code, said] = quiet([], repo({ 'deploy/docker-compose-dev.yml': COMPOSE }))
    assert.equal(code, 2)
    assert.match(said, /deploy\/docker-compose-dev\.yml/)
  })

  it('refuses arguments it does not know and a model it cannot read', () => {
    const root = repo({ 'compose.yaml': '', 'model.json': 'nonsense' })
    assert.equal(quiet(['--all'], root)[0], 2)
    assert.equal(quiet(['--model', join(root, 'model.json')], root)[0], 2)
  })
})
