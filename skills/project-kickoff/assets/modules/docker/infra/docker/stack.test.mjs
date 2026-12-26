// Docker is played by a function here, so these tests need neither Docker nor a free port. What the real one says to
// these commands is tried by `stack.mjs up` itself, in CI and on every developer's machine.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, describe, it } from 'node:test'

import {
  addressLines,
  failedIn,
  holderOf,
  isNewEnough,
  listening,
  main,
  planPorts,
  portTest,
  portVariables,
  SETTINGS,
} from './stack.mjs'

const made = []
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })))

const COMPOSE =
  'services: {}\n# read: ${DB_HOST_PORT:-5432} ${WEB_HOST_PORT:-8080}\nx-ports: ["${DB_HOST_PORT:-5432}", "${WEB_HOST_PORT:-8080}"]\n'
const settings = {
  stack: { profiles: ['core'], waitSeconds: 9, apps: [{ service: 'web', exists: 'frontend/package.json' }] },
}
const MODEL = {
  name: 'shop',
  services: {
    db: { profiles: ['core'], ports: [{ published: '5432', target: 5432 }] },
    web: { profiles: ['app'], ports: [{ published: '8080', target: 8080 }] },
  },
  volumes: { data: { name: 'shop_data' }, lent: { name: 'lent', external: true } },
}

/** A repository in a temporary folder, with these files besides the stack's own. */
function repo(files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'stack-'))
  made.push(root)
  const all = {
    'compose.yaml': COMPOSE,
    '.env.example': 'DB_PASSWORD=CHANGE_ME\n',
    [SETTINGS]: JSON.stringify(settings),
    ...files,
  }
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

/** Docker as `state` describes it: `{ run, calls }`. It remembers each command, and `down` and `volume rm` change it. */
function docker(state = {}) {
  const calls = []
  const now = {
    engine: '29.1.3',
    compose: '5.6.0',
    model: MODEL,
    volumes: [],
    rows: [],
    folders: [],
    starts: true,
    ...state,
  }
  const run = (command, args) => {
    const line = [command, ...args.filter((arg, i) => arg !== '--env-file' && args[i - 1] !== '--env-file')].join(' ')
    calls.push(line)
    const say = (out, ok = true) => ({ ok, missing: false, out, err: ok ? '' : out })
    if (now.missing) return { ok: false, missing: true, out: '', err: 'ENOENT' }
    if (command !== 'docker') return now.other?.(line) ?? say('', false)
    if (line.includes('compose version')) return say(now.compose)
    if (line.startsWith('docker context')) return say(now.context ?? 'unix:///var/run/docker.sock')
    if (line.startsWith('docker version'))
      return now.engine ? say(now.engine) : say('Cannot connect to the Docker daemon', false)
    if (line.includes(' config ')) return say(JSON.stringify(now.model))
    if (line.includes(' ps --all --format json')) return say(now.rows.map((row) => JSON.stringify(row)).join('\n'))
    if (line.startsWith('docker volume ls')) return say(now.volumes.map((row) => row.join('\t')).join('\n'))
    if (line.startsWith('docker volume rm')) return say('')
    if (line.startsWith('docker ps --all')) return say(now.folders.join('\n'))
    if (line.startsWith('docker ps')) return say(now.published ?? '')
    if (line.includes(' up ')) return say('', now.starts)
    return say('')
  }
  return { run, calls, changed: () => calls.filter((line) => / (up|down|rm|start|stop) ?/.test(line)) }
}

/** Runs the command: `{ code, said }`. Every port is free unless `taken` names it. */
async function ask(args, root, { run }, { taken = [], env = {} } = {}) {
  const lines = []
  const isFree = async (port) => !taken.includes(port)
  const code = await main(args, { root, run, env, isFree, platform: 'linux', say: (line) => lines.push(line) })
  return { code, said: lines.join('\n') }
}

describe('what is in the way', () => {
  it('is named for the tools, before anything else is asked', async () => {
    const root = repo()
    const absent = docker({ missing: true })
    assert.deepEqual(await ask(['up'], root, absent), {
      code: 1,
      said: 'stack: Docker is not installed: Docker Desktop, or Docker Engine with the Compose plugin',
    })
    assert.equal(absent.calls.length, 1)
    assert.match((await ask(['up'], root, docker({ engine: null }))).said, /does not answer: start it \(Cannot connect/)
    assert.match(
      (await ask(['up'], root, docker({ compose: 'v2.20.0' }))).said,
      /Compose is v2\.20\.0, and this stack needs 2\.24 or newer/,
    )
    assert.ok(!existsSync(join(root, '.env')))
  })

  it('is a Docker on another machine, where down and reset would meet the product itself', async () => {
    const root = repo({ '.env': 'DB_PASSWORD=x\n' })
    for (const context of ['ssh://deploy@shop.example.test', 'tcp://10.0.0.7:2376']) {
      for (const args of [['up'], ['down'], ['reset', '--confirm', 'shop']]) {
        const there = docker({ context, volumes: [['shop_data', 'data']] })
        const { code, said } = await ask(args, root, there)
        assert.equal(code, 1)
        assert.match(said, /speaks to another machine/)
        assert.deepEqual(there.changed(), [])
      }
    }
    for (const context of ['npipe:////./pipe/docker_engine', 'tcp://localhost:2375'])
      assert.equal((await ask(['check'], root, docker({ context }))).code, 0)
  })

  it('compares versions as numbers', () => {
    assert.ok(
      isNewEnough('v5.6.0', [2, 24]) && isNewEnough('2.24.0-desktop.1', [2, 24]) && !isNewEnough('2.9.1', [2, 24]),
    )
    assert.ok(!isNewEnough('dev', [2, 24]))
  })

  it('is old data without its .env, because new passwords would lock it', async () => {
    const root = repo()
    const it = docker({ volumes: [['shop_data', 'data']] })
    const { code, said } = await ask(['up'], root, it)
    assert.equal(code, 1)
    assert.match(said, /project shop has data \(shop_data\) but no \.env/)
    assert.ok(!existsSync(join(root, '.env')))
    assert.deepEqual(it.changed(), [])
    assert.equal((await ask(['up'], repo({ '.env': 'DB_PASSWORD=x\n' }), it)).code, 0)
  })

  it('is a port that somebody else holds, with their name and the variable, once .env is there', async () => {
    const root = repo({ '.env': 'DB_PASSWORD=x\nDB_HOST_PORT=5432\n' })
    const it = docker({ published: 'other-db-1\t127.0.0.1:5432->5432/tcp' })
    const { code, said } = await ask(['up'], root, it, { taken: [5432] })
    assert.equal(code, 1)
    assert.match(said, /port 5432 for db is held by the container other-db-1: set DB_HOST_PORT in \.env/)
    assert.equal(readFileSync(join(root, '.env'), 'utf8'), 'DB_PASSWORD=x\nDB_HOST_PORT=5432\n')
    assert.deepEqual(it.changed(), [])
  })

  it('is no port that this stack holds itself, and none of a service that will not start', async () => {
    const root = repo({ '.env': 'DB_PASSWORD=x\n' })
    const mine = docker({ rows: [{ Service: 'db', State: 'running', Publishers: [{ PublishedPort: 5432 }] }] })
    assert.equal((await ask(['check'], root, mine, { taken: [5432, 8080] })).code, 0)
  })
})

describe('ports', () => {
  const plan = (more) =>
    planPorts({
      ports: [
        { service: 'db', port: 5432 },
        { service: 'web', port: 5433 },
      ],
      own: new Set(),
      starting: new Set(['db', 'web']),
      variables: new Map([
        [5432, 'DB_HOST_PORT'],
        [5433, 'WEB_HOST_PORT'],
      ]),
      mayMove: true,
      holder: () => 'somebody',
      isFree: async (port) => ![5432, 5434].includes(port),
      ...more,
    })

  it('move to the next one that is free and that no other service wants', async () => {
    const { moved, problems } = await plan()
    assert.deepEqual([[...moved], problems], [[['DB_HOST_PORT', 5435]], []])
  })

  it('stay a problem when nothing can move them', async () => {
    const { moved, problems } = await plan({ variables: new Map() })
    assert.equal(moved.size, 0)
    assert.match(problems[0], /it has no \*_HOST_PORT variable/)
  })

  it('are found under the value that .env gives them now', () => {
    assert.deepEqual(
      [...portVariables([COMPOSE], { DB_HOST_PORT: '6000' })],
      [
        [6000, 'DB_HOST_PORT'],
        [8080, 'WEB_HOST_PORT'],
      ],
    )
  })

  it('are read from the system’s own table on Windows, in any language, and on macOS', async () => {
    const table = (out) => () => ({ ok: true, out })
    const windows = table(
      '  Proto  Lokale Adresse  Remoteadresse  Status  PID\r\n  TCP    127.0.0.1:5432   0.0.0.0:0   ABHÖREN   71\r\n  TCP    [::1]:6379   [::]:0   ABHÖREN   72\r\n  TCP    10.0.0.2:5555   1.2.3.4:443   HERGESTELLT   73\r\n',
    )
    assert.deepEqual(
      [...listening('win32', windows)],
      [
        [5432, '71'],
        [6379, '72'],
      ],
    )
    // A second program may bind there, so the trial alone would say "free".
    const isFree = portTest('win32', windows, async () => true)
    assert.deepEqual([await isFree(5432), await isFree(5555)], [false, true])
    const mac = table('tcp46  0  0  *.3000  *.*  LISTEN\ntcp4  0  0  127.0.0.1.5432  127.0.0.1.50001  ESTABLISHED\n')
    assert.deepEqual([...listening('darwin', mac).keys()], [3000])
    assert.equal(listening('linux', mac), null)
  })

  it('name the program that holds them on each system', () => {
    const answers = (known) => (command, args) => ({ ok: true, out: known[command] ?? '', args })
    assert.equal(
      holderOf(
        5432,
        'win32',
        answers({
          netstat: '  TCP  0.0.0.0:5432  0.0.0.0:0  LISTENING  71\n',
          tasklist: '"postgres.exe","71","Services","0","9 K"',
        }),
      ),
      'postgres.exe',
    )
    assert.match(holderOf(5432, 'win32', answers({})), /Windows itself/)
    assert.equal(holderOf(5432, 'darwin', answers({ lsof: 'p71\ncpostgres\n' })), 'postgres')
    assert.equal(
      holderOf(
        5432,
        'linux',
        answers({ ss: 'LISTEN 0 244 127.0.0.1:5432 0.0.0.0:* users:(("postgres",pid=71,fd=5))' }),
      ),
      'postgres',
    )
    assert.equal(holderOf(5432, 'linux', answers({})), 'a program of another user')
  })
})

describe('up', () => {
  it('writes .env with the ports that are free, starts the services, and shows where they are', async () => {
    const root = repo({ 'infra/docker/keycloak/app-users-0.json': '{"users":[{"username":"dev@example.test"}]}' })
    const rows = [
      { Service: 'db', State: 'running', Health: 'healthy' },
      { Service: 'keycloak', State: 'running' },
    ]
    const it = docker({ rows })
    const { code, said } = await ask([], root, it, { taken: [5432] })
    assert.equal(code, 0)
    const text = readFileSync(join(root, '.env'), 'utf8')
    assert.match(text, /^DB_PASSWORD=[0-9a-f]{64}$/m)
    assert.match(text, /^DB_HOST_PORT=5433$/m)
    assert.ok(!said.includes(/DB_PASSWORD=(.*)/.exec(text)[1]), 'a password is never shown')
    assert.match(said, /^ {2}db {2}127\.0\.0\.1:5432$/m)
    assert.match(said, /Sign in as dev@example\.test; the password is SEED_USER_PASSWORD/)
    assert.deepEqual(it.changed(), ['docker compose --profile core up --detach --wait --wait-timeout 9'])
  })

  it('builds our own apps after the services, once their code is there', async () => {
    const it = docker()
    await ask(['up', '--profile', 'observability'], repo({ 'frontend/package.json': '{}' }), it)
    assert.deepEqual(it.changed(), [
      'docker compose --profile core --profile observability up --detach --wait --wait-timeout 9',
      'docker compose --profile * up --detach --wait --wait-timeout 9 --build web',
    ])
  })

  it('shows the log of the service that failed and of no other', async () => {
    const rows = [
      { Service: 'db', State: 'running', Health: 'unhealthy' },
      { Service: 'migrate', State: 'exited', ExitCode: 0 },
    ]
    const it = docker({ starts: false, rows })
    const { code, said } = await ask(['up'], repo(), it)
    assert.equal(code, 1)
    assert.match(said, /stack: db did not start/)
    assert.deepEqual(
      it.calls.filter((line) => line.includes(' logs ')),
      ['docker compose --profile * logs --tail 50 --no-color db'],
    )
  })

  it('takes a job that ended well for no failure', () => {
    const rows = [
      { Service: 'done', State: 'exited', ExitCode: 0 },
      { Service: 'broken', State: 'exited', ExitCode: 1 },
      { Service: 'again', State: 'restarting' },
      { Service: 'slow', State: 'running', Health: 'starting' },
      { Service: 'plain', State: 'running', Health: '' },
    ]
    assert.deepEqual(failedIn(rows), ['broken', 'again', 'slow'])
  })

  it('gives a browser’s address only where a page answers', () => {
    assert.deepEqual(addressLines(MODEL, new Set(['db', 'web'])), [
      '  db   127.0.0.1:5432',
      '  web  http://localhost:8080',
    ])
  })
})

describe('check, down and wrong use', () => {
  it('check changes nothing, and says what up would write', async () => {
    const root = repo()
    const it = docker()
    const { code, said } = await ask(['check'], root, it, { taken: [5432] })
    assert.equal(code, 0)
    assert.match(said, /up would write DB_HOST_PORT=5433/)
    assert.ok(!existsSync(join(root, '.env')))
    assert.deepEqual(it.changed(), [])
  })

  it('down keeps the data', async () => {
    const it = docker({ volumes: [['shop_data', 'data']] })
    assert.equal((await ask(['down'], repo(), it)).code, 0)
    assert.deepEqual(it.changed(), ['docker compose --profile * down'])
  })

  it('refuses what it does not know, before Docker is asked', async () => {
    for (const args of [
      ['stop'],
      ['down', '--volumes'],
      ['up', '--confirm', 'shop'],
      ['up', '--profile'],
      ['reset', '--confirm', '--yes'],
    ]) {
      const it = docker()
      assert.equal((await ask(args, repo(), it)).code, 2, args.join(' '))
      assert.deepEqual(it.calls, [])
    }
  })
})

describe('reset', () => {
  const OWN = ['shop_data', 'data']

  it('lists what it would delete and deletes nothing, until the project’s name is given', async () => {
    for (const args of [['reset'], ['reset', '--confirm', 'shop2']]) {
      const it = docker({ volumes: [OWN] })
      const { code, said } = await ask(args, repo(), it)
      assert.equal(code, 1)
      assert.match(said, /deletes for ever[^]*\n {2}shop_data\n[^]*nothing was deleted[^]*reset --confirm shop/)
      assert.deepEqual(it.changed(), [])
    }
  })

  it('stops the stack and deletes exactly the listed volumes', async () => {
    const root = repo()
    const it = docker({ volumes: [OWN], folders: [root] })
    assert.equal((await ask(['reset', '--confirm', 'shop'], root, it)).code, 0)
    assert.deepEqual(it.changed(), ['docker compose --profile * down', 'docker volume rm shop_data'])
  })

  it('leaves a volume alone that the Compose file does not know, or knows as somebody else’s', async () => {
    const it = docker({ volumes: [OWN, ['shop_old', 'old'], ['lent', 'lent'], ['elsewhere', 'data']] })
    const { said } = await ask(['reset', '--confirm', 'shop'], repo(), it)
    assert.match(said, /left alone[^\n]*shop_old, lent, elsewhere/)
    assert.equal(it.changed().at(-1), 'docker volume rm shop_data')
  })

  it('deletes nothing when another folder runs under the same project name', async () => {
    const root = repo()
    const it = docker({ volumes: [OWN], folders: [root, join(tmpdir(), 'another-shop')] })
    const { code, said } = await ask(['reset', '--confirm', 'shop'], root, it)
    assert.equal(code, 1)
    assert.match(said, /nothing was deleted\. The project name shop is also used in .*another-shop/)
    assert.deepEqual(it.changed(), [])
  })

  it('asks Docker only for the volumes with this project’s mark', async () => {
    const it = docker({ volumes: [OWN] })
    await ask(['reset'], repo(), it)
    assert.ok(
      it.calls.some((line) => line.startsWith('docker volume ls --filter label=com.docker.compose.project=shop ')),
    )
  })
})
