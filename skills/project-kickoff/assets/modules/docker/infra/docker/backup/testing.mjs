// What the tests of this folder play against: a store that speaks as much S3 as the scripts ask of one, and a Docker
// that is no Docker. Both remember what they were asked.
import { createHash } from 'node:crypto'
import { PassThrough } from 'node:stream'

import { Refusal } from '../common.mjs'

export const SECRETS = {
  BACKUP_ENCRYPTION_KEY: 'ab'.repeat(32),
  BACKUP_STORAGE_ACCESS_KEY_ID: 'the-backup-user',
  BACKUP_STORAGE_SECRET_ACCESS_KEY: 'the-secret-of-the-bucket',
  BACKUP_DB_PASSWORD: 'the-password-of-the-reader',
}
export const POLICY = {
  mayLoseHours: 26,
  mayTakeMinutes: 60,
  restoreTestEveryDays: 7,
  keep: { days: 3, weeks: 2, months: 2 },
  databases: [{ name: 'app', sameAnswer: ['select version_num from alembic_version'] }],
}

/** A store with one bucket. `objects` maps a key to its bytes; `refuse(method, url)` may give a status and a code. */
export function playStore({ bucket = 'backups', objects = new Map(), refuse = () => null } = {}) {
  const uploads = new Map()
  const asked = []
  async function ask(url, { method, headers, body }) {
    const at = new URL(url)
    asked.push(`${method} ${at.pathname}${at.search}`)
    const sent = Buffer.from(body ?? '')
    const no = refuse(method, at)
    if (no) return new Response(`<Error><Code>${no.code}</Code></Error>`, { status: no.status })
    if (!/^AWS4-HMAC-SHA256 Credential=.+, Signature=[0-9a-f]{64}$/.test(headers.authorization))
      return new Response('', { status: 403 })
    if (headers['x-amz-content-sha256'] !== createHash('sha256').update(sent).digest('hex'))
      return new Response('', { status: 400 })
    const [, name, key] = /^\/([^/]+)\/?(.*)$/.exec(at.pathname)
    if (name !== bucket) return new Response('<Error><Code>NoSuchBucket</Code></Error>', { status: 404 })
    const uploadId = at.searchParams.get('uploadId')
    if (method === 'GET' && !key) {
      // Two for each answer, so that every test also asks for the next page.
      const all = [...objects].sort(([a], [b]) => (a < b ? -1 : 1))
      const from = Number(at.searchParams.get('continuation-token') ?? 0)
      const items = all
        .slice(from, from + 2)
        .map(([one, bytes]) => `<Contents><Key>${one}</Key><Size>${bytes.length}</Size></Contents>`)
      const next = from + 2 < all.length ? `<NextContinuationToken>${from + 2}</NextContinuationToken>` : ''
      return new Response(`<ListBucketResult>${items.join('')}${next}</ListBucketResult>`)
    }
    if (method === 'GET')
      return objects.has(key)
        ? new Response(objects.get(key))
        : new Response('<Error><Code>NoSuchKey</Code></Error>', { status: 404 })
    if (method === 'POST' && at.searchParams.has('uploads')) {
      uploads.set(String(uploads.size + 1), [])
      return new Response(`<R><UploadId>${uploads.size}</UploadId></R>`)
    }
    if (method === 'PUT' && uploadId) {
      uploads.get(uploadId)[Number(at.searchParams.get('partNumber')) - 1] = sent
      return new Response('', { headers: { etag: `"${sent.length}"` } })
    }
    if (method === 'POST') {
      objects.set(key, Buffer.concat(uploads.get(uploadId)))
      uploads.delete(uploadId)
      return new Response('<CompleteMultipartUploadResult/>')
    }
    if (method === 'DELETE' && uploadId) uploads.delete(uploadId)
    else if (method === 'DELETE') objects.delete(key)
    return new Response(null, { status: 204 })
  }
  return { ask, objects, uploads, asked }
}

/** A program that `answer(text, write)` plays: it gets what comes in on stdin and writes to stdout. */
function play({ onData = () => {}, onEnd = () => ({ status: 0, stderr: '' }), output }) {
  const stdin = new PassThrough()
  const stdout = new PassThrough()
  const ended = new Promise((resolve) => {
    const finish = () => {
      const end = onEnd()
      stdout.end()
      resolve(end)
    }
    if (output) {
      stdin.resume()
      for (const chunk of output) stdout.write(chunk)
      finish()
      return
    }
    stdin.on('data', (chunk) => onData(chunk, stdout, finish))
    stdin.on('end', finish)
    stdin.on('close', () => stdin.readableEnded || finish())
  })
  return { stdin, stdout, ended }
}

/**
 * Docker with a database behind it. `databases` maps a name to `{ tables, answers }`; `dump` is what pg_dump gives.
 * What is restored into it ends up in `restored`, and then the database has the contents of `after`.
 */
export function playDocker({ databases = {}, dump = {}, after = {}, up = 0 } = {}) {
  const calls = []
  const restored = {}
  const start = (command, args, { env = {} } = {}) => {
    calls.push({ line: [command, ...args].join(' '), args, env })
    const database = args.find((arg) => arg.startsWith('--dbname='))?.slice(9)
    if (args.includes('up'))
      return play({ output: [], onEnd: () => ({ status: up, stderr: up ? 'no space left' : '' }) })
    if (args.includes('down')) return play({ output: [] })
    if (args.includes('pg_dump')) {
      const { chunks = [Buffer.from('PGDMP and the rest')], status = 0, stderr = '' } = dump
      return play({ output: chunks, onEnd: () => ({ status, stderr }) })
    }
    if (args.includes('pg_restore')) {
      const parts = []
      return play({
        onData: (chunk) => parts.push(chunk),
        onEnd: () => {
          restored[database] = Buffer.concat(parts).toString()
          databases[database] = after[database] ?? databases[database]
          return { status: 0, stderr: '' }
        },
      })
    }
    if (!args.includes('psql')) throw new Error(`the play has no part for: ${args.join(' ')}`)
    let failed = databases[database] ? '' : `FATAL: database "${database}" does not exist`
    return play({
      onData: (chunk, stdout, finish) => {
        if (failed) return finish()
        for (const statement of chunk.toString().split(/;\n/)) {
          const { tables, answers = {} } = databases[database]
          if (statement.startsWith("select '")) stdout.write(`${statement.slice(8, -1)}\n`)
          else if (/pg_export_snapshot/.test(statement)) stdout.write('00000003-1\n')
          else if (/query_to_xml/.test(statement))
            for (const [name, rows] of Object.entries(tables)) stdout.write(`${name}|${rows}\n`)
          else if (/limit 1/.test(statement))
            stdout.write(
              Object.keys(tables)
                .slice(0, 1)
                .map((name) => `${name}\n`)
                .join(''),
            )
          else if (/md5/.test(statement)) {
            const [, question] = /from \((.*)\) t$/s.exec(statement)
            if (answers[question] === undefined) {
              failed = `ERROR: nobody knows "${question}"`
              return finish()
            }
            stdout.write(`${answers[question]}\n`)
          }
        }
      },
      onEnd: () => ({ status: failed ? 3 : 0, stderr: failed }),
    })
  }
  return { start, calls, restored, databases }
}

/** Runs a script's `main` in the play: `{ code, said }`. A refusal counts as its exit code and its message. */
export async function runIn(
  main,
  argv,
  { store, docker, env = SECRETS, policy = POLICY, now = () => new Date('2026-05-20T02:00:00Z'), root },
) {
  const lines = []
  let code
  try {
    code = await main(argv, {
      root,
      env,
      start: docker.start,
      ask: store.ask,
      wait: async () => {},
      now,
      policy: JSON.stringify(policy),
      log: (line) => lines.push(line),
    })
  } catch (error) {
    if (!(error instanceof Refusal)) throw error
    lines.push(error.message)
    code = error.code
  }
  return { code, said: lines.join('\n') }
}
