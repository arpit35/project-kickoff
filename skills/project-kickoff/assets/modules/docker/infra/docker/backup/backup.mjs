// Makes a copy of every database in policy.json: dumped by the database's own program, encrypted here, and written to
// a bucket that the product cannot reach. The source is only ever read: the role `backup` has no right to change it.
//
// A copy is a folder with its time as its name: one <database>.dump for each, and at the end manifest.json, which holds
// what restore.mjs compares. A folder without a manifest was never finished, and nobody restores from it.
import { complaint, optionsOf, Refusal, runMain } from '../common.mjs'
import { encrypt } from './cipher.mjs'
import { contentsOf, openSession } from './database.mjs'
import { ageProblem, copiesIn, idOf, manifestOf, outdated, pgClient, setUp } from './setup.mjs'

const HELP = `
node infra/docker/backup/backup.mjs                  makes a copy, then deletes those that the policy no longer keeps
node infra/docker/backup/backup.mjs --check          lists the copies; exit 1 when the newest one is too old
node infra/docker/backup/backup.mjs --make-bucket    makes the bucket first, only in the local stand-in

The numbers are in policy.json, the settings in .env.example under "Backups", and the way back in
docs/runbooks/backup-and-restore.md. Exit 0 when all is well, 1 when something is not, 2 for wrong use.
`

const megabytes = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`

async function copyOf(database, { client, bucket, key, id }) {
  const session = openSession(client, database.name)
  try {
    await session.ask('set idle_in_transaction_session_timeout = 0; begin isolation level repeatable read read only')
    const [snapshot] = await session.ask('select pg_export_snapshot()')
    const contents = await contentsOf(session, database)
    if (!Object.keys(contents.tables).length) {
      throw new Refusal(
        `the database ${database.name} has no table, so its copy would be worth nothing. Run its migrations first, or take it out of policy.json`,
      )
    }
    let dump
    let begin = ''
    /** Runs from the first read on, when the store has said yes. A dump that nobody reads would never end, nor this script. */
    async function* dumped() {
      dump = client('pg_dump', [
        '--format=custom',
        `--snapshot=${snapshot}`,
        '--lock-wait-timeout=60s',
        '--no-password',
        `--dbname=${database.name}`,
      ])
      dump.stdin.end()
      for await (const chunk of dump.stdout) {
        if (begin.length < 5) begin += chunk.subarray(0, 5).toString('latin1')
        yield chunk
      }
    }
    const name = `${id}/${database.name}.dump`
    const size = await bucket.put(name, encrypt(dumped(), key, name), async () => {
      const end = await dump.ended
      // A dump that broke off looks like a whole one until its program says how it ended.
      if (end.status !== 0) throw new Refusal(`pg_dump of ${database.name}: ${complaint(end)}`)
      if (!begin.startsWith('PGDMP')) throw new Refusal(`pg_dump of ${database.name} gave no dump`)
    })
    return { name: database.name, size, ...contents }
  } finally {
    await session.close()
  }
}

export async function main(argv, options = {}) {
  const wanted = optionsOf(argv, { check: { type: 'boolean' }, 'make-bucket': { type: 'boolean' } })
  const all = setUp(options)
  const { policy, bucket, now, log, settings } = all
  // The list needs no key, so the machine that only looks at it is not given one.
  const key = wanted.check ? null : all.key
  try {
    if (wanted['make-bucket']) {
      if (!all.isLocal) throw new Refusal('a real bucket is made by hand, with the protection that the runbook lists')
      await bucket.make()
    }
    const before = copiesIn(await bucket.list())
    if (wanted.check) {
      for (const { id, whole, size } of before) log(`${id}  ${megabytes(size)}${whole ? '' : '  not finished'}`)
      const problem = ageProblem(before, policy, now())
      log(`backup: ${problem ?? `good, ${before.filter(({ whole }) => whole).length} whole copies`}`)
      return problem ? 1 : 0
    }

    const started = now()
    const id = idOf(started)
    if (before.some((copy) => copy.id === id))
      throw new Refusal(`there is a copy ${id} already, and none is ever written over`)
    const client = pgClient(all)
    const databases = []
    for (const database of policy.databases) {
      const made = await copyOf(database, { client, bucket, key, id })
      databases.push(made)
      log(`${made.name}: ${Object.keys(made.tables).length} tables, ${megabytes(made.size)} encrypted`)
    }
    const manifest = Buffer.from(JSON.stringify({ made: started.toISOString(), databases }))
    await bucket.put(manifestOf(id), encrypt([manifest], key, manifestOf(id)))
    log(`backup: ${id} is whole, after ${Math.round((now() - started) / 1000)} s`)

    // Only now, with a new one in place, and only what this script wrote.
    const old = outdated(copiesIn(await bucket.list()), policy.keep, now())
    for (const copy of old) {
      // The manifest first: a copy that is half deleted must not look whole.
      for (const name of copy.keys.sort((a, b) => (b === manifestOf(copy.id)) - (a === manifestOf(copy.id))))
        await bucket.remove(name)
    }
    if (old.length) log(`backup: ${old.length} copies had their time and are deleted`)
    return 0
  } catch (error) {
    if (error.reason === 'NoSuchBucket') error.message += '. On this machine --make-bucket makes it'
    error.message = `backup: ${settings.hide(error.message)}`
    throw error
  }
}

await runMain(import.meta.url, HELP, main)
