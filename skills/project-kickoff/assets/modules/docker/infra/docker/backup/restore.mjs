// Brings a copy back, and never over something that is there. With --test it does so on its own: a new Postgres of
// the same version in a Compose project of its own, made by the same files as a new stack, compared with what was
// copied, and thrown away. A copy that was never restored is a hope and not a backup.
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:net'
import { pipeline } from 'node:stream/promises'
import { readFileSync } from 'node:fs'

import { complaint, finish, optionsOf, Refusal, runMain } from '../common.mjs'
import { examplesOf, merge, ROOT, valuesOf } from '../init-env.mjs'
import { decrypt } from './cipher.mjs'
import { contentsOf, differences, firstTable, openSession } from './database.mjs'
import { ageProblem, copiesIn, manifestOf, pgClient, setUp } from './setup.mjs'

const HELP = `
node infra/docker/backup/restore.mjs --test                into a throwaway database; compares, measures, cleans up
node infra/docker/backup/restore.mjs --into-new-server     into the databases of a new, empty Postgres
     --copy <time>    another copy than the newest, by its name in backup.mjs --check

--into-new-server writes to the service \`postgres\` of this stack, or to the server that BACKUP_DB_HOST names. It stops
before the first byte when one of the databases holds a table. The whole way is in docs/runbooks/backup-and-restore.md.
Exit 0 when everything came back, 1 when not, 2 for wrong use.
`

/** The program inside a running Postgres container, as its administrator. */
const inside =
  (start, env, project = []) =>
  (program, args) =>
    start('docker', ['compose', ...project, 'exec', '-T', '--env', 'PGUSER=postgres', 'postgres', program, ...args], {
      env,
    })

async function manifestFor(copy, { bucket, key }) {
  const name = manifestOf(copy.id)
  const parts = []
  for await (const part of decrypt(await bucket.read(name), key, name)) parts.push(part)
  return JSON.parse(Buffer.concat(parts).toString('utf8'))
}

/** Restores every database of a copy and gives what differs from the manifest. */
export async function bringBack(copy, manifest, { client, bucket, key, log }) {
  // All of them before the first one, so that nothing is half done when the last is not empty.
  for (const { name } of manifest.databases) {
    const table = await firstTable(client, name)
    if (table)
      throw new Refusal(
        `the database ${name} is not empty (it has ${table}), and nothing is ever restored over data. Start with a new volume`,
      )
  }
  const problems = []
  for (const was of manifest.databases) {
    const name = `${copy.id}/${was.name}.dump`
    // In one transaction: a copy that breaks off leaves nothing behind.
    const restore = client('pg_restore', [
      '--exit-on-error',
      '--single-transaction',
      '--no-password',
      `--dbname=${was.name}`,
    ])
    restore.stdout.resume()
    const broken = await pipeline(decrypt(await bucket.read(name), key, name), restore.stdin).then(
      () => null,
      (error) => error,
    )
    const end = await restore.ended
    if (broken instanceof Refusal) throw broken
    if (end.status !== 0) throw new Refusal(`pg_restore of ${was.name}: ${complaint(end)}`)
    if (broken) throw new Refusal(`${name} could not be read to its end: ${broken.message}`)
    const session = openSession(client, was.name)
    try {
      await session.ask('analyze')
      const wrong = differences(was, await contentsOf(session, { sameAnswer: Object.keys(was.answers) }))
      problems.push(...wrong.map((text) => `${was.name}: ${text}`))
      const rows = Object.values(was.tables).reduce((sum, count) => sum + count, 0)
      log(
        `${was.name}: ${Object.keys(was.tables).length} tables with ${rows} rows ${wrong.length ? 'DIFFER' : 'are back'}`,
      )
    } finally {
      await session.close()
    }
  }
  return problems
}

/** A port that is free now. The throwaway database needs none, but the stack publishes one. */
const freePort = () =>
  new Promise((resolve, reject) => {
    const server = createServer().on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(String(port)))
    })
  })

/** Runs `work(client)` with a new, empty Postgres, and removes it with its volume whatever happened. */
async function withThrowaway({ start, settings, root = ROOT }, work) {
  const name = `restore-test-${randomBytes(4).toString('hex')}`
  const project = ['--project-name', name]
  // Secrets of its own, made for this run and written nowhere. The .env of the stack is not read.
  const examples = examplesOf(root).map((file) => readFileSync(file, 'utf8'))
  const env = {
    ...valuesOf(merge('', examples).text),
    COMPOSE_DISABLE_ENV_FILE: '1',
    COMPOSE_PROJECT_NAME: name,
    COMPOSE_PROFILES: '',
    POSTGRES_VOLUME: 'postgres-data',
    POSTGRES_HOST_PORT: await freePort(),
  }
  for (const same of ['POSTGRES_IMAGE', 'POSTGRES_MEMORY']) if (settings.get(same)) env[same] = settings.get(same)
  // Ctrl-C reaches the program that is running, whose end then leads to the cleaning up below. The other signals reach
  // only this process (a timer that is stopped, a terminal that is closed), so they are passed on.
  const running = new Set()
  let isStopped = false
  const watched = (...args) => {
    if (isStopped) throw new Refusal('stopped before the end')
    const program = start(...args)
    running.add(program)
    program.ended.then(() => running.delete(program))
    return program
  }
  const stay = () => console.error('restore: stopping, and cleaning up first')
  const end = () => {
    stay()
    isStopped = true
    for (const program of running) program.stop()
  }
  process.on('SIGINT', stay)
  for (const signal of ['SIGTERM', 'SIGHUP']) process.on(signal, end)
  try {
    const up = await finish(
      watched('docker', ['compose', ...project, 'up', '--detach', '--wait', '--wait-timeout', '600', 'postgres'], {
        env,
      }),
    )
    if (up.status !== 0) throw new Refusal(`the throwaway database does not start: ${complaint(up)}`)
    return await work(inside(watched, env, project))
  } finally {
    const down = await finish(start('docker', ['compose', ...project, 'down', '--volumes', '--timeout', '10'], { env }))
    process.off('SIGINT', stay)
    for (const signal of ['SIGTERM', 'SIGHUP']) process.off(signal, end)
    if (down.status !== 0)
      console.error(
        `restore: ${name} is still there, with real data in it. Remove it: docker compose --project-name ${name} down --volumes`,
      )
  }
}

export async function main(argv, options = {}) {
  const wanted = optionsOf(argv, {
    test: { type: 'boolean' },
    'into-new-server': { type: 'boolean' },
    copy: { type: 'string' },
  })
  if (Boolean(wanted.test) === Boolean(wanted['into-new-server']))
    throw new Refusal('restore: say where to: --test or --into-new-server; see --help', 2)
  const all = setUp(options)
  const { policy, bucket, start, now, log, settings } = all
  try {
    const started = now()
    const copies = copiesIn(await bucket.list())
    const whole = copies.filter((copy) => copy.whole)
    const copy = wanted.copy ? whole.find(({ id }) => id === wanted.copy) : whole[0]
    if (!copy) throw new Refusal(wanted.copy ? `there is no whole copy ${wanted.copy}` : 'there is no whole copy')
    const manifest = await manifestFor(copy, all)
    log(`restore: ${copy.id}, with ${manifest.databases.map(({ name }) => name).join(' and ')}`)

    let problems
    if (wanted.test) {
      problems = await withThrowaway({ ...all, root: options.root }, (client) =>
        bringBack(copy, manifest, { ...all, client }),
      )
      const missing = policy.databases.filter(({ name }) => !manifest.databases.some((made) => made.name === name))
      problems.push(...missing.map(({ name }) => `${name} is in the policy and not in this copy`))
    } else {
      const client = settings.get('BACKUP_DB_HOST') ? pgClient(all) : inside(start, {})
      problems = await bringBack(copy, manifest, { ...all, client })
    }
    const minutes = (now() - started) / 60_000
    if (wanted.test) {
      if (minutes > policy.mayTakeMinutes)
        problems.push(`it took ${minutes.toFixed(1)} minutes, and the policy allows ${policy.mayTakeMinutes}`)
      const age = wanted.copy ? null : ageProblem(copies, policy, started)
      if (age) problems.push(age)
      // A line for the table of drills in the runbook.
      log(
        `| ${started.toISOString().slice(0, 16)}Z | ${copy.id} | ${minutes.toFixed(1)} min | ${problems.length ? 'failed' : 'good'} |`,
      )
    }
    if (problems.length) throw new Refusal(problems.join('\n  '))
    log(`restore: everything came back, after ${minutes.toFixed(1)} minutes`)
    return 0
  } catch (error) {
    error.message = `restore: ${settings.hide(error.message)}`
    throw error
  }
}

await runMain(import.meta.url, HELP, main)
