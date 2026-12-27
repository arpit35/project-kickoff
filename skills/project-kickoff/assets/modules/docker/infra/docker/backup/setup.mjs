// What a backup and a restore begin with: the numbers of policy.json, the settings with their checks, the list of
// copies in the bucket, and which of them have had their time.
import { readFileSync } from 'node:fs'

import { Refusal, settingsOf, startProgram } from '../common.mjs'
import { openBucket } from './bucket.mjs'
import { readKey } from './cipher.mjs'

const HOUR = 3_600_000
const isCount = (x, least) => Number.isInteger(x) && x >= least
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/

/** The policy, or every mistake in it at once. Without its numbers nobody could say whether a backup is good. */
export function readPolicy(text) {
  let policy
  try {
    policy = JSON.parse(text)
  } catch (error) {
    throw new Refusal(`policy.json is not valid JSON: ${error.message}`)
  }
  const wrong = []
  const number = (value, name, least) =>
    isCount(value, least) || wrong.push(`${name} must be a whole number from ${least}`)
  for (const name of ['mayLoseHours', 'mayTakeMinutes', 'restoreTestEveryDays']) number(policy[name], name, 1)
  // At least two days, so that a copy of a database that is already broken never replaces the last good one.
  number(policy.keep?.days, 'keep.days', 2)
  for (const name of ['weeks', 'months']) number(policy.keep?.[name], `keep.${name}`, 0)
  const databases = Array.isArray(policy.databases) ? policy.databases : []
  if (!databases.length) wrong.push('databases must name at least one database')
  for (const { name, sameAnswer = [] } of databases) {
    if (!/^[a-z_][a-z0-9_]*$/.test(name ?? ''))
      wrong.push(`"${name}" is no database name this script takes (small letters, digits, _)`)
    if (!Array.isArray(sameAnswer) || !sameAnswer.every((query) => /^select\s[^;]+$/i.test(query)))
      wrong.push(`sameAnswer of ${name} must be a list of single select statements`)
  }
  if (wrong.length) throw new Refusal(`policy.json: ${wrong.join('; ')}`)
  return policy
}

/** Everything a run needs. The places that a test replaces come in as options. */
export function setUp({
  root,
  env,
  start = startProgram,
  now = () => new Date(),
  log = console.log,
  policy,
  ...store
} = {}) {
  const settings = settingsOf({ root, env })
  const need = (name, read = settings.get) => {
    const value = read(name)
    if (!value)
      throw new Refusal(
        `${name} is missing. node infra/docker/init-env.mjs writes it for this machine; elsewhere it comes from the secret store`,
      )
    return value
  }
  const endpoint = settings.get(
    'BACKUP_STORAGE_ENDPOINT',
    `http://localhost:${settings.get('BACKUP_STORAGE_HOST_PORT', '8334')}`,
  )
  const isLocal = LOCAL.test(endpoint)
  if (!isLocal && !endpoint.startsWith('https://'))
    throw new Refusal('BACKUP_STORAGE_ENDPOINT must begin with https:// (http only on this machine)')
  const accessKeyId = need('BACKUP_STORAGE_ACCESS_KEY_ID', settings.secret)
  // Whoever holds the product's key could otherwise delete the product's files and their copies in one go.
  if (accessKeyId === settings.get('STORAGE_ACCESS_KEY_ID'))
    throw new Refusal(
      "the backups have the key of the product's own storage; give them a bucket and a key of their own",
    )
  const bucket = openBucket(
    {
      endpoint,
      name: settings.get('BACKUP_STORAGE_BUCKET', 'backups'),
      region: settings.get('BACKUP_STORAGE_REGION', 'us-east-1'),
      accessKeyId,
      secretAccessKey: need('BACKUP_STORAGE_SECRET_ACCESS_KEY', settings.secret),
    },
    { now, ...store },
  )
  return {
    settings,
    policy: readPolicy(policy ?? readFileSync(new URL('policy.json', import.meta.url), 'utf8')),
    bucket,
    isLocal,
    start,
    now,
    log,
    need,
    /** Asked for only by what writes or reads a copy. */
    get key() {
      return readKey(settings.secret('BACKUP_ENCRYPTION_KEY'))
    },
  }
}

/**
 * A program of the database's own (`pg_dump`, `psql`), in a new container of the service pg-client: the version of the
 * server, reached as the role `backup`, which can read everything and change nothing.
 */
export const pgClient = ({ start, need, settings }) => {
  const env = { BACKUP_DB_PASSWORD: need('BACKUP_DB_PASSWORD', settings.secret) }
  return (program, args) =>
    start(
      'docker',
      ['compose', '--profile', 'tools', 'run', '--rm', '-T', '--no-deps', 'pg-client', program, ...args],
      { env },
    )
}

const NAME = /^(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\dZ)\/[a-z_][a-z0-9_]*\.(dump|json)$/
export const idOf = (date) =>
  date
    .toISOString()
    .replace(/\.\d{3}/, '')
    .replaceAll(':', '-')
const dateOf = (id) => new Date(id.replace(/T(\d\d)-(\d\d)-/, 'T$1:$2:'))
export const manifestOf = (id) => `${id}/manifest.json`

/** The copies among the objects of the bucket, the newest first. One without a manifest was never finished. */
export function copiesIn(objects) {
  const copies = new Map()
  for (const { key, size } of objects) {
    const [, id] = NAME.exec(key) ?? []
    if (!id) continue
    if (!copies.has(id)) copies.set(id, { id, made: dateOf(id), whole: false, keys: [], size: 0 })
    const copy = copies.get(id)
    copy.keys.push(key)
    copy.size += size
    copy.whole ||= key === manifestOf(id)
  }
  return [...copies.values()].sort((a, b) => b.made - a.made)
}

/** What is wrong with the age of the newest whole copy, or null. */
export function ageProblem(copies, { mayLoseHours }, now) {
  const newest = copies.find(({ whole }) => whole)
  if (!newest) return 'there is no whole copy'
  const hours = (now - newest.made) / HOUR
  return hours > mayLoseHours
    ? `the newest whole copy is ${Math.round(hours)} hours old, and the policy allows ${mayLoseHours}`
    : null
}

/** The copies that nobody needs any more: not the newest of one of the last days, weeks or months, or never finished. */
export function outdated(copies, keep, now) {
  const DAY = 24 * HOUR
  const spans = [
    [keep.days, (date) => date.toISOString().slice(0, 10)],
    // Weeks begin on Monday, and 1970-01-01 was a Thursday.
    [keep.weeks, (date) => Math.floor((date.getTime() / DAY + 3) / 7)],
    [keep.months, (date) => date.toISOString().slice(0, 7)],
  ]
  const whole = copies.filter((copy) => copy.whole)
  const stay = new Set(whole.slice(0, 1))
  for (const [count, spanOf] of spans) {
    const seen = new Set()
    for (const copy of whole) {
      const span = spanOf(copy.made)
      if (seen.has(span) || seen.size >= count) continue
      seen.add(span)
      stay.add(copy)
    }
  }
  // One that is being written now has no manifest either, so it gets a day.
  return copies.filter((copy) => (copy.whole ? !stay.has(copy) : now - copy.made > DAY))
}
