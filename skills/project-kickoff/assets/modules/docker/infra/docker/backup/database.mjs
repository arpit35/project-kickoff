// What a copy has to have in common with the database it was made from: the rows of each table, and the answers to the
// questions of policy.json. Both are asked inside one snapshot, so a busy database cannot change between the count and
// the dump.
import { createInterface } from 'node:readline'

import { complaint, Refusal } from '../common.mjs'

const PSQL = ['--no-psqlrc', '--quiet', '--tuples-only', '--no-align', '--set=ON_ERROR_STOP=1', '--no-password']
const END = '-- end of the answer --'

// The system's own schemas are the same in every database. A partitioned table has no rows of its own.
const TABLES = `from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind = 'r' and n.nspname <> 'information_schema' and n.nspname !~ '^pg_'`
const COUNTS = `select format('%I.%I', n.nspname, c.relname) || '|' || (xpath('/row/n/text()',
  query_to_xml(format('select count(*) as n from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text ${TABLES}`
const EMPTY = `select format('%I.%I', n.nspname, c.relname) ${TABLES} limit 1`

/** A session that stays open: `ask(sql)` gives the lines of the answer, `close()` ends it. */
export function openSession(client, database) {
  const running = client('psql', [...PSQL, `--dbname=${database}`])
  const lines = createInterface({ input: running.stdout })[Symbol.asyncIterator]()
  return {
    async ask(sql) {
      running.stdin.write(`${sql};\nselect '${END}';\n`)
      const answer = []
      for (let next = await lines.next(); next.value !== END; next = await lines.next()) {
        if (next.done) throw new Refusal(`the database ${database}: ${complaint(await running.ended)}`)
        answer.push(next.value)
      }
      return answer
    },
    async close() {
      running.stdin.end()
      await running.ended
    },
  }
}

/** The first table of a database that holds something already, or undefined. */
export async function firstTable(client, database) {
  const session = openSession(client, database)
  try {
    return (await session.ask(EMPTY))[0]
  } finally {
    await session.close()
  }
}

/** `{ tables: { name: rows }, answers: { question: hash } }`. A hash, because an answer may be about a person. */
export async function contentsOf(session, { sameAnswer = [] }) {
  const rows = (await session.ask(COUNTS)).map((line) => /^(.*)\|(\d+)$/.exec(line).slice(1))
  const tables = Object.fromEntries(rows.map(([name, count]) => [name, Number(count)]))
  const answers = {}
  if (rows.length)
    for (const question of sameAnswer)
      [answers[question]] = await session.ask(
        `select md5(coalesce(string_agg(t::text, E'\\n'), '')) from (${question}) t`,
      )
  return { tables, answers }
}

/** What differs between what was copied and what came back, in words. */
export function differences(was, is) {
  const names = [...new Set([...Object.keys(was.tables), ...Object.keys(is.tables)])].sort()
  const rows = (count) => (count === undefined ? 'no table' : `${count} rows`)
  return [
    ...names
      .filter((name) => was.tables[name] !== is.tables[name])
      .map((name) => `${name} had ${rows(was.tables[name])} and has ${rows(is.tables[name])}`),
    ...Object.keys(was.answers)
      .filter((question) => was.answers[question] !== is.answers[question])
      .map((question) => `another answer to: ${question}`),
  ]
}
