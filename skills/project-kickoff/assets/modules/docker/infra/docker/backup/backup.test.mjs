import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'

import { ROOT } from '../init-env.mjs'
import { main } from './backup.mjs'
import { copiesIn, idOf, outdated, readPolicy } from './setup.mjs'
import { shipped } from '../testing.mjs'
import { playDocker, playStore, POLICY, runIn, SECRETS } from './testing.mjs'

const QUESTION = 'select version_num from alembic_version'
const full = () => ({
  app: { tables: { 'public.items': 3, 'public.alembic_version': 1 }, answers: { [QUESTION]: 'hash-1' } },
})
const backup = (argv, { store = playStore(), docker = playDocker({ databases: full() }), ...more } = {}) =>
  runIn(main, argv, { store, docker, ...more }).then((result) => ({ ...result, store, docker }))
const objects = (...ids) =>
  new Map(
    ids.flatMap((id) => [
      [`${id}/app.dump`, Buffer.alloc(9)],
      [`${id}/manifest.json`, Buffer.alloc(9)],
    ]),
  )

describe('a backup', () => {
  it('writes each database and then the manifest, encrypted, under the time it began', async () => {
    const { code, said, store } = await backup([])
    assert.equal(code, 0, said)
    assert.deepEqual([...store.objects.keys()], ['2026-05-20T02-00-00Z/app.dump', '2026-05-20T02-00-00Z/manifest.json'])
    for (const bytes of store.objects.values()) assert.ok(!bytes.includes('PGDMP') && !bytes.includes('items'))
  })

  it('only ever reads the source, as the role that can do no more', async () => {
    const { docker } = await backup([])
    assert.deepEqual(
      [...new Set(docker.calls.map(({ args }) => args.slice(0, 9).join(' ')))].map((line) =>
        line.replace(/ (psql|pg_dump)$/, ''),
      ),
      Array(2).fill('compose --profile tools run --rm -T --no-deps pg-client'),
    )
    for (const { line } of docker.calls) assert.doesNotMatch(line, /pg_restore|--clean|--create|drop|exec|down/)
  })

  it('never shows a secret, in no argument of a program and in no message', async () => {
    const dump = { status: 1, stderr: `the server refused ${SECRETS.BACKUP_DB_PASSWORD}` }
    const { said, docker } = await backup([], { docker: playDocker({ databases: full(), dump }) })
    assert.match(said, /the server refused \*\*\*/)
    for (const secret of Object.values(SECRETS)) {
      assert.ok(!said.includes(secret))
      for (const { line } of docker.calls) assert.ok(!line.includes(secret))
    }
    assert.equal(docker.calls[0].env.BACKUP_DB_PASSWORD, SECRETS.BACKUP_DB_PASSWORD)
  })

  it('refuses half a dump, an empty one and something that is none, and leaves nothing in the bucket', async () => {
    const half = {
      chunks: [Buffer.from('PGDMP and'), Buffer.from(' half of i')],
      status: 1,
      stderr: 'server closed the connection',
    }
    for (const [dump, words] of [
      [half, /pg_dump of app: server closed the connection \(exit 1\)/],
      [{ chunks: [] }, /gave no dump/],
      [{ chunks: [Buffer.from('usage: pg_dump')] }, /gave no dump/],
    ]) {
      const { code, said, store } = await backup([], { docker: playDocker({ databases: full(), dump }) })
      assert.equal(code, 1)
      assert.match(said, words)
      assert.deepEqual([store.objects.size, store.uploads.size], [0, 0])
    }
  })

  it('starts no dump when the bucket may be read and not written, because nobody would read it and it would never end', async () => {
    const store = playStore({ refuse: (method) => (method === 'GET' ? null : { status: 403, code: 'AccessDenied' }) })
    const { code, said, docker } = await backup([], { store })
    assert.equal(code, 1)
    assert.match(said, /writing .*app\.dump: AccessDenied \(HTTP 403\)/)
    assert.ok(!docker.calls.some(({ args }) => args.includes('pg_dump')))
  })

  it('refuses a database without a table, or one that is not there', async () => {
    for (const [databases, words] of [
      [{ app: { tables: {} } }, /app has no table/],
      [{}, /database "app" does not exist/],
    ]) {
      const { code, said, store } = await backup([], { docker: playDocker({ databases }) })
      assert.equal(code, 1)
      assert.match(said, words)
      assert.equal(store.objects.size, 0)
    }
  })

  it('refuses before it asks anybody when a key is missing or wrong, or is the one of the product', async () => {
    const without = (name) => ({ ...SECRETS, [name]: undefined })
    for (const [env, words] of [
      [without('BACKUP_ENCRYPTION_KEY'), /BACKUP_ENCRYPTION_KEY is missing/],
      [{ ...SECRETS, BACKUP_ENCRYPTION_KEY: 'too-short' }, /must be 64 hexadecimal digits/],
      [without('BACKUP_STORAGE_SECRET_ACCESS_KEY'), /BACKUP_STORAGE_SECRET_ACCESS_KEY is missing/],
      [{ ...SECRETS, STORAGE_ACCESS_KEY_ID: SECRETS.BACKUP_STORAGE_ACCESS_KEY_ID }, /a bucket and a key of their own/],
      [{ ...SECRETS, BACKUP_STORAGE_ENDPOINT: 'http://s3.example.com' }, /must begin with https/],
    ]) {
      const { code, said, store, docker } = await backup([], { env, root: join(ROOT, 'nowhere') })
      assert.equal(code, 1)
      assert.match(said, words)
      assert.deepEqual([store.asked, docker.calls], [[], []])
    }
  })

  it('never writes over a copy', async () => {
    const store = playStore({ objects: objects('2026-05-20T02-00-00Z') })
    const { code, said } = await backup([], { store })
    assert.equal(code, 1)
    assert.match(said, /none is ever written over/)
    assert.equal(store.objects.get('2026-05-20T02-00-00Z/app.dump').length, 9)
  })

  it('makes a bucket only on this machine', async () => {
    const { said } = await backup(['--make-bucket'], {
      env: { ...SECRETS, BACKUP_STORAGE_ENDPOINT: 'https://s3.example.com' },
    })
    assert.match(said, /made by hand/)
    assert.match(
      (await backup([], { store: playStore({ bucket: 'another' }) })).said,
      /NoSuchBucket.*--make-bucket makes it/,
    )
  })
})

describe('old copies', () => {
  const days = (count, from = '2026-05-20T02:00:00Z') =>
    Array.from({ length: count }, (_, i) => idOf(new Date(Date.parse(from) - i * 86_400_000)))

  it('go when the policy no longer keeps them, and only after a new one is whole', async () => {
    const ids = days(70, '2026-05-19T02:00:00Z')
    const good = playStore({ objects: new Map([...objects(...ids), ['somebody/else.txt', Buffer.alloc(1)]]) })
    assert.equal((await backup([], { store: good })).code, 0)
    const left = copiesIn([...good.objects].map(([key]) => ({ key, size: 1 }))).map(({ id }) => id.slice(0, 10))
    // Three days, two weeks (this one and the one before it, that ended on a Sunday), two months.
    assert.deepEqual(left, ['2026-05-20', '2026-05-19', '2026-05-18', '2026-05-17', '2026-04-30'])
    assert.ok(good.objects.has('somebody/else.txt'))

    const bad = playStore({ objects: objects(...ids) })
    assert.equal((await backup([], { store: bad, docker: playDocker({ databases: {} }) })).code, 1)
    assert.equal(bad.objects.size, 140)
  })

  it('that were never finished do not count, and go after a day', () => {
    const now = new Date('2026-05-20T02:00:00Z')
    const copies = copiesIn([...days(3)].map((id) => ({ key: `${id}/app.dump`, size: 1 })))
    assert.deepEqual(
      outdated(copies, POLICY.keep, now).map(({ id }) => id.slice(0, 10)),
      ['2026-05-18'],
    )
  })

  it('are too old when the newest whole one is older than the policy allows', async () => {
    const check = (...ids) => backup(['--check'], { store: playStore({ objects: objects(...ids) }) })
    assert.equal((await check('2026-05-19T01-00-00Z')).code, 0)
    const late = await check('2026-05-18T02-00-00Z')
    assert.deepEqual([late.code, /48 hours old, and the policy allows 26/.test(late.said)], [1, true])
    assert.match((await check()).said, /there is no whole copy/)
  })

  it('are looked at without the key that opens them, so whoever watches does not hold it', async () => {
    const store = playStore({ objects: objects('2026-05-19T03-00-00Z') })
    const { code, said } = await backup(['--check'], {
      store,
      env: { ...SECRETS, BACKUP_ENCRYPTION_KEY: undefined },
      root: join(ROOT, 'nowhere'),
    })
    assert.equal(code, 0, said)
  })
})

describe('the policy', () => {
  it('that is shipped is a good one', () => {
    const policy = readPolicy(shipped('infra/docker/backup/policy.json'))
    assert.ok(policy.databases.length)
  })

  it('without its numbers is refused, with every mistake at once', () => {
    const wrong = {
      ...POLICY,
      mayLoseHours: undefined,
      mayTakeMinutes: '60',
      keep: { days: 1, weeks: -1 },
      databases: [{ name: 'app; drop', sameAnswer: ['delete from x'] }],
    }
    assert.throws(
      () => readPolicy(JSON.stringify(wrong)),
      ({ message }) =>
        [
          'mayLoseHours',
          'mayTakeMinutes',
          'keep.days',
          'keep.weeks',
          'keep.months',
          '"app; drop"',
          'single select',
        ].every((words) => message.includes(words)),
    )
    assert.throws(() => readPolicy('{'), /not valid JSON/)
    assert.throws(() => readPolicy('{}'), /at least one database/)
  })
})

describe('the program that dumps', () => {
  const file = ['compose.yaml', 'compose.yaml.tmpl'].map((name) => join(ROOT, name)).find((path) => existsSync(path))
  it('has the version of the server', { skip: !file && 'there is no compose.yaml' }, () => {
    const images = [...readFileSync(file, 'utf8').matchAll(/^ {4}image: (\S*POSTGRES_IMAGE\S*)$/gm)].map(
      ([, image]) => image,
    )
    assert.equal(images.length, 2)
    assert.equal(images[0], images[1])
  })
})
