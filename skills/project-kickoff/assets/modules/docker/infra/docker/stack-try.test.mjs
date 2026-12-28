// Docker and the programs are played by one function here, so these tests need none of them. What the real ones say is tried
// by `node infra/docker/stack-try.mjs` itself.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, describe, it } from 'node:test'

import { SETTINGS } from './common.mjs'
import { main, movedUrl, sharedWith, wordsOf } from './stack-try.mjs'

const made = []
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })))

const COMPOSE = `name: \${COMPOSE_PROJECT_NAME:-shop}
services:
  db: { ports: ["127.0.0.1:\${DB_HOST_PORT:-5432}:5432"] }
  api: { ports: ["127.0.0.1:\${API_HOST_PORT:-8000}:8000"] }
`
const STACK = {
  profiles: ['core'],
  waitSeconds: 9,
  prepare: ['node infra/docker/init-env.mjs', 'node seed.mjs'],
  after: ['node smoke.mjs'],
  apps: [
    { service: 'api', exists: 'backend/pyproject.toml', url: 'http://127.0.0.1:8000/readyz' },
    { service: 'web', exists: 'frontend/package.json', url: 'http://127.0.0.1:8080/healthz' },
  ],
}

function repo(files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'stack-try-'))
  made.push(root)
  const all = {
    'compose.yaml': COMPOSE,
    '.env.example': 'DB_PASSWORD=CHANGE_ME\nREGION=eu\n',
    'backend/pyproject.toml': '',
    // The developer's own values: none of them may get into a try.
    '.env': 'DB_PASSWORD=theirs\nDB_HOST_PORT=5999\n',
    [SETTINGS]: JSON.stringify({ stack: STACK }),
    ...files,
  }
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

/** Docker and the programs: `fails` is a pattern for the command that goes wrong, `model` changes what Compose resolves. */
function machine({ fails = /^$/, model = (one) => one, rows } = {}) {
  const calls = []
  const run = (program, args, { env } = {}) => {
    const command = program === process.execPath ? 'node' : program
    const line = [command, ...args.filter((arg, i) => arg !== '--env-file' && args[i - 1] !== '--env-file')].join(' ')
    calls.push({ line, env, files: args.filter((_, i) => args[i - 1] === '--env-file') })
    const ok = !fails.test(line)
    const say = (out) => ({ ok, missing: false, out, err: ok ? '' : `${line} went wrong` })
    if (line.includes('compose version')) return say('5.6.0')
    if (line.startsWith('docker context')) return say('unix:///var/run/docker.sock')
    if (line.startsWith('docker version')) return say('29.1.3')
    if (line.includes(' config ')) {
      const name = env.COMPOSE_PROJECT_NAME
      return say(
        JSON.stringify(
          model(
            {
              name,
              services: {
                db: { profiles: ['core'], ports: [{ published: env.DB_HOST_PORT, target: 5432 }] },
                api: { profiles: ['app'], ports: [{ published: env.API_HOST_PORT, target: 8000 }] },
              },
              volumes: { data: { name: `${name}_data` } },
            },
            env,
          ),
        ),
      )
    }
    if (line.includes(' ps --all'))
      return say(
        (
          rows ?? [
            { Service: 'db', State: 'running' },
            { Service: 'api', State: 'running' },
          ]
        )
          .map((row) => JSON.stringify(row))
          .join('\n'),
      )
    return say('')
  }
  const lines = () => calls.map(({ line }) => line)
  return { run, calls, did: () => lines().filter((line) => / (up|down|logs) |^node /.test(line)) }
}

const DOWN = 'docker compose --profile * down --volumes --remove-orphans --rmi local'

async function tryIt(root, { run }, { status = 200, taken = [], env = {}, argv = [] } = {}) {
  const said = []
  const asked = []
  const ask = async (url) => (asked.push(url), { ok: status < 400, status })
  const isFree = async (port) => !taken.includes(port)
  const options = { root, run, env, ask, isFree, platform: 'linux', say: (line) => said.push(line) }
  const code = await main(argv, options).catch((error) => (said.push(error.message), error.code ?? error))
  return { code, asked, said: said.join('\n') }
}

describe('a try of the stack', () => {
  it('starts everything from nothing, asks each app that is there, runs what follows, and leaves nothing behind', async () => {
    const it = machine()
    const { code, asked, said } = await tryIt(repo(), it, { taken: [28_000] })
    assert.equal(code, 0, said)
    assert.deepEqual(it.did(), [
      DOWN,
      'node seed.mjs',
      'docker compose --profile core up --detach --wait --wait-timeout 9',
      'docker compose --profile * up --detach --wait --wait-timeout 9 --build api',
      'node smoke.mjs',
      DOWN,
    ])
    assert.deepEqual(asked, ['http://127.0.0.1:28002/readyz'], 'the web app is not built yet, and 28000 was taken')
    assert.match(said, /it starts from nothing: db, api$/)
  })

  it('has its own name, ports and secrets, and never sees the ones of the developer', async () => {
    const root = repo()
    const it = machine()
    const { said } = await tryIt(root, it)
    for (const { line, env, files } of it.calls.filter(({ line }) => /compose --profile|^node /.test(line))) {
      assert.equal(env.COMPOSE_PROJECT_NAME, 'shop-try-0', line)
      assert.deepEqual([env.DB_HOST_PORT, env.API_HOST_PORT, env.REGION], ['28000', '28001', 'eu'])
      assert.match(env.DB_PASSWORD, /^[0-9a-f]{64}$/)
      assert.ok(!files.includes(join(root, '.env')) && env.COMPOSE_DISABLE_ENV_FILE === '1')
      assert.ok(
        !line.includes(env.DB_PASSWORD) && !said.includes(env.DB_PASSWORD),
        'a secret is no argument and is not shown',
      )
    }
  })

  it('moves a port by whatever variable stands in its entry, and needs no secrets', async () => {
    const root = repo({
      'compose.yaml': `services:
  db:
    ports:
      - 127.0.0.1:\${DB_PORT:-5432}:5432
  api:
    ports: # and the port inside stays as it is
      - target: \${INSIDE:-8000}
        published: \${API_PORT:-8000}
`,
    })
    for (const name of ['.env', '.env.example']) rmSync(join(root, name))
    const moved = (one, env) => {
      one.services.db.ports[0].published = env.DB_PORT
      one.services.api.ports[0].published = env.API_PORT
      return one
    }
    const it = machine({ model: moved })
    const { code, asked, said } = await tryIt(root, it)
    assert.equal(code, 0, said)
    assert.deepEqual(asked, ['http://127.0.0.1:28001/readyz'])
    assert.equal(it.calls.at(-1).env.INSIDE, undefined)
  })

  it('needs no .env, and writes none', async () => {
    const root = repo()
    rmSync(join(root, '.env'))
    assert.equal((await tryIt(root, machine())).code, 0)
    assert.ok(!existsSync(join(root, '.env')))
  })

  it('has another name in a lane, so that two lanes can try at once', async () => {
    const it = machine()
    await tryIt(repo(), it, { env: { DELIVERY_LANE: '2' } })
    assert.equal(it.calls.at(-1).env.COMPOSE_PROJECT_NAME, 'shop-try-2')
  })
})

describe('a stack that does not start', () => {
  for (const [what, fails, message] of [
    ['a service that stays unhealthy', / core up /, /it did not start/],
    ['an app that cannot be built', /--build api/, /it did not start/],
    ['a command of the preparation', /^node seed/, /node seed\.mjs failed/],
    ['a command that needs the running stack', /^node smoke/, /node smoke\.mjs failed/],
  ])
    it(`is red, and is taken away: ${what}`, async () => {
      const it = machine({ fails })
      const { code, said } = await tryIt(repo(), it)
      assert.equal(code, 1)
      assert.match(said, message)
      assert.equal(it.did().at(-1), DOWN)
    })

  it('is red when an app says that it is not ready, with the end of its log', async () => {
    const it = machine()
    const { code, said } = await tryIt(repo(), it, { status: 503 })
    assert.equal(code, 1)
    assert.match(said, /api says 503/)
    assert.ok(it.did().includes('docker compose --profile * logs --tail 50 --no-color api'))
  })

  for (const [when, at] of [
    ['while the services start', / core up /],
    ['while a command of the running stack goes on', /^node smoke/],
  ])
    it(`is taken away after Ctrl+C ${when}, and says that it was stopped`, async () => {
      const it = machine({ fails: at })
      // The program that runs ends by the same Ctrl+C, and the script hears of it only when it waits for something.
      const run = (command, args, options) => {
        const answer = it.run(command, args, options)
        if (!answer.ok) setImmediate(() => process.emit('SIGINT'))
        return answer
      }
      const settings = JSON.stringify({ stack: { ...STACK, after: ['node smoke.mjs', 'node more.mjs'] } })
      const { code, said } = await tryIt(repo({ [SETTINGS]: settings }), { run })
      assert.equal(code, 1)
      assert.match(said, /^stack-try: it was stopped$/m)
      assert.equal(it.did().at(-1), DOWN)
      assert.ok(!it.did().includes('node more.mjs'), 'nothing more is started')
      assert.equal(process.listenerCount('SIGINT'), 0)
    })

  it('is red when nothing runs at all, instead of green for ever', async () => {
    const { code, said } = await tryIt(repo(), machine({ rows: [] }))
    assert.equal(code, 1)
    assert.match(said, /nothing runs: name profiles or apps/)
  })

  it('says how to take away what Docker could not', async () => {
    const { code, said } = await tryIt(repo(), machine({ fails: / down / }))
    assert.equal(code, 1)
    assert.match(said, /docker compose -p shop-try-0 down --volumes/)
  })
})

describe('a stack that would not be apart from the developer’s', () => {
  it('is not started, because their data would go with it at the end', async () => {
    const it = machine({
      model: (one) => ({ ...one, volumes: { data: { name: 'shop-data' }, lent: { name: 'x', external: true } } }),
    })
    const { code, said } = await tryIt(repo(), it)
    assert.equal(code, 1)
    assert.match(said, /nothing was started[^]*the volume data is shop-data in every stack[^]*the volume lent is x/)
    assert.deepEqual(it.did(), [])
  })

  it('is one with a fixed name, a fixed container or a port that nothing moves', () => {
    const model = {
      name: 'shop',
      services: { db: { container_name: 'db', ports: [{ published: '5432', target: 5432 }] } },
    }
    assert.deepEqual(
      sharedWith(model, 'shop-try-0', {}).map((line) => line.split(' ').slice(0, 4).join(' ')),
      ['its project is called', 'the container of db', 'port 5432 of db'],
    )
    const apart = {
      name: 'shop-try-0',
      services: { db: { ports: [{ published: '28000', target: 5432 }] } },
      volumes: { data: { name: 'shop-try-0_data' } },
    }
    assert.deepEqual(sharedWith(apart, 'shop-try-0', { DB_HOST_PORT: '28000' }), [])
  })
})

describe('what is in the way', () => {
  it('is said before anything starts: no Compose file, no Docker, a word it does not know', async () => {
    const bare = repo()
    rmSync(join(bare, 'compose.yaml'))
    assert.equal((await tryIt(bare, machine())).code, 2)
    const { code, said } = await tryIt(repo(), machine({ fails: /docker version/ }))
    assert.deepEqual([code, /does not answer: start it/.test(said)], [1, true])
    assert.equal((await tryIt(repo(), machine(), { argv: ['--keep'] })).code, 2)
  })

  it('a command that only a shell could read is one of them, because each system has another shell', async () => {
    const it = machine()
    const settings = JSON.stringify({ stack: { ...STACK, after: ['cd backend && node smoke.mjs'] } })
    const { code, said } = await tryIt(repo({ [SETTINGS]: settings }), it)
    assert.equal(code, 2)
    assert.match(said, /"cd backend && node smoke\.mjs" .*needs a shell/)
    assert.deepEqual(it.did(), [], 'nothing was started')
  })

  it('a command is a program and its words, and quotes hold words together', () => {
    assert.deepEqual(wordsOf('node --test "infra/a b/*.mjs" --name=\'x "y" $z\' --to="a b"'), [
      'node',
      '--test',
      'infra/a b/*.mjs',
      '--name=x "y" $z',
      '--to=a b',
    ])
    for (const line of ['a | b', 'a > b', 'a; b', 'a $HOME', 'a "$HOME"', 'a `b`', 'a *.mjs', 'KEY=1 a', '"a', ''])
      assert.equal(wordsOf(line), null, line)
  })

  it('an address without a variable for its port stays as it is', () => {
    const defaults = new Map([['API_HOST_PORT', '8000']])
    assert.equal(
      movedUrl('http://127.0.0.1:8000/readyz', defaults, { API_HOST_PORT: '28001' }),
      'http://127.0.0.1:28001/readyz',
    )
    assert.equal(movedUrl('http://127.0.0.1:9000/x', defaults, { API_HOST_PORT: '28001' }), 'http://127.0.0.1:9000/x')
  })
})
