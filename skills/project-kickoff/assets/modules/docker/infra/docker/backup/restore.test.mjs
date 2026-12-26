import assert from 'node:assert/strict'
import { join } from 'node:path'
import { describe, it } from 'node:test'

import { ROOT } from '../init-env.mjs'
import { main as backup } from './backup.mjs'
import { main } from './restore.mjs'
import { playDocker, playStore, runIn, SECRETS } from './testing.mjs'

const QUESTION = 'select version_num from alembic_version'
const contents = (change = {}) => ({
  tables: { 'public.items': 3, 'public.alembic_version': 1, ...change.tables },
  answers: { [QUESTION]: 'hash-1', ...change.answers },
})
const empty = () => ({ app: { tables: {} } })
/** A store with one copy in it, made by the real script. */
async function withCopy() {
  const store = playStore()
  const { code, said } = await runIn(backup, [], { store, docker: playDocker({ databases: { app: contents() } }) })
  assert.equal(code, 0, said)
  return store
}
const run = async (
  argv,
  { store, docker = playDocker({ databases: empty(), after: { app: contents() } }), ...more } = {},
) => ({
  docker,
  ...(await runIn(main, argv, {
    store: store ?? (await withCopy()),
    docker,
    root: join(ROOT, 'nowhere'),
    now: () => new Date('2026-05-20T09:00:00Z'),
    ...more,
  })),
})
const DUMP = '2026-05-20T02-00-00Z/app.dump'

describe('the restore test', () => {
  it('brings the newest copy back into a stack of its own, and removes that stack', async () => {
    const { code, said, docker } = await run(['--test'])
    assert.equal(code, 0, said)
    assert.equal(docker.restored.app, 'PGDMP and the rest')
    assert.match(said, /2 tables with 4 rows are back/)
    const names = new Set(docker.calls.map(({ args }) => args[args.indexOf('--project-name') + 1]))
    assert.equal(names.size, 1, 'one project for every call')
    assert.match([...names][0], /^restore-test-[0-9a-f]{8}$/)
    assert.match(docker.calls.at(-1).line, / down --volumes /)
    for (const { env } of docker.calls) assert.equal(env.COMPOSE_PROJECT_NAME, [...names][0])
  })

  it('fails when a row, a table or an answer did not come back, and still cleans up', async () => {
    for (const [after, words] of [
      [contents({ tables: { 'public.items': 2 } }), /app: public\.items had 3 rows and has 2 rows/],
      [{ ...contents(), tables: { 'public.alembic_version': 1 } }, /public\.items had 3 rows and has no table/],
      [contents({ answers: { [QUESTION]: 'hash-2' } }), /another answer to: select version_num/],
    ]) {
      const { code, said, docker } = await run(['--test'], {
        docker: playDocker({ databases: empty(), after: { app: after } }),
      })
      assert.equal(code, 1)
      assert.match(said, words)
      assert.match(said, /\| failed \|/)
      assert.match(docker.calls.at(-1).line, / down --volumes /)
    }
  })

  it('fails when the newest copy is too old or the way back takes too long', async () => {
    let calls = 0
    const slow = () => new Date(Date.parse('2026-05-22T02:00:00Z') + (calls++ ? 61 * 60_000 : 0))
    const { code, said } = await run(['--test'], { now: slow })
    assert.equal(code, 1)
    assert.match(said, /it took 61\.0 minutes, and the policy allows 60/)
    assert.match(said, /48 hours old, and the policy allows 26/)
  })

  it('cleans up when the throwaway database does not start', async () => {
    const { code, said, docker } = await run(['--test'], { docker: playDocker({ up: 1 }) })
    assert.equal(code, 1)
    assert.match(said, /does not start: no space left/)
    assert.match(docker.calls.at(-1).line, / down --volumes /)
  })

  // A real Docker on Windows did not notice Ctrl+C: it reached this process alone, and the test ran on to its end.
  // SIGTERM is not played, because it goes the same way as SIGHUP.
  for (const signal of ['SIGINT', 'SIGHUP'])
    it(`cleans up when it is stopped with ${signal}, and starts nothing more`, async (t) => {
      // The test runner listens to SIGINT itself, and would end this file.
      const others = process.listeners(signal)
      process.removeAllListeners(signal)
      t.after(() => others.forEach((listener) => process.on(signal, listener)))
      const docker = playDocker({ databases: empty(), after: { app: contents() } })
      const stopped = []
      const start = (command, args, options) => {
        const program = { ...docker.start(command, args, options), stop: () => stopped.push(args) }
        if (args.includes('up')) queueMicrotask(() => process.emit(signal))
        return program
      }
      const { code, said } = await run(['--test'], { docker: { ...docker, start } })
      assert.equal(code, 1)
      assert.match(said, /stopped before the end/)
      assert.ok(stopped[0].includes('up'), 'the running program was told')
      assert.deepEqual(docker.restored, {})
      assert.match(docker.calls.at(-1).line, / down --volumes /)
      assert.equal(process.listenerCount(signal), 0)
    })
})

describe('a restore into a new server', () => {
  it('writes to the service of the stack, or to the server that is named', async () => {
    const here = await run(['--into-new-server'])
    assert.equal(here.code, 0, here.said)
    for (const { line } of here.docker.calls)
      assert.match(line, /^docker compose exec -T --env PGUSER=postgres postgres /)
    const there = await run(['--into-new-server'], { env: { ...SECRETS, BACKUP_DB_HOST: 'new.example.com' } })
    assert.equal(there.code, 0, there.said)
    for (const { line } of there.docker.calls) assert.match(line, / run --rm -T --no-deps pg-client /)
  })

  it('refuses a database that holds something, before it writes to any', async () => {
    const { code, said, docker } = await run(['--into-new-server'], {
      docker: playDocker({ databases: { app: contents() } }),
    })
    assert.equal(code, 1)
    assert.match(said, /the database app is not empty \(it has public\.items\), and nothing is ever restored over data/)
    assert.deepEqual(docker.restored, {})
    for (const { line } of docker.calls) assert.doesNotMatch(line, /pg_restore| down /)
  })
})

describe('a copy', () => {
  const broken = async (change) => {
    const store = await withCopy()
    change(store.objects)
    return run(['--test'], { store })
  }

  it('that was made with another key is refused before anything starts', async () => {
    const { code, said, docker } = await run(['--test'], {
      env: { ...SECRETS, BACKUP_ENCRYPTION_KEY: 'cd'.repeat(32) },
    })
    assert.equal(code, 1)
    assert.match(said, /was made with another key/)
    assert.deepEqual(docker.calls, [])
  })

  it('that was cut off or changed is refused', async () => {
    const cut = await broken((objects) => objects.set(DUMP, objects.get(DUMP).subarray(0, -4)))
    const changed = await broken((objects) => (objects.get(DUMP)[60] ^= 1))
    const gone = await broken((objects) => objects.delete(DUMP))
    for (const { code, said } of [cut, changed])
      assert.deepEqual([code, /is damaged, cut off/.test(said)], [1, true], said)
    assert.deepEqual([gone.code, /NoSuchKey/.test(gone.said)], [1, true], gone.said)
  })

  it('that was never finished is not used', async () => {
    const { code, said } = await broken((objects) => objects.delete('2026-05-20T02-00-00Z/manifest.json'))
    assert.deepEqual([code, said], [1, 'restore: there is no whole copy'])
    assert.match((await run(['--test', '--copy', '2020-01-01T00-00-00Z'])).said, /there is no whole copy 2020/)
  })
})

it('a restore has to say where to', async () => {
  for (const argv of [[], ['--test', '--into-new-server'], ['--clean']])
    assert.equal((await run(argv)).code, 2, argv.join(' '))
})
