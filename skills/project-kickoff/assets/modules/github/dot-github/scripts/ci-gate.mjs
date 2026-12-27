// The one check that branch protection requires. `ci-gate` needs every other job of ci.yml and is green only when each
// of them did what it had to: a job may be skipped only when ci-changes.mjs said that it has nothing to do, so a wrong
// `if:` can never hide a check. It is red as well when a changed file is read by no check at all (`unread`, a sentence from
// ci-changes.mjs). JOBS is the whole policy for jobs, and the test beside this file fails when it and ci.yml differ. A
// project without images or a local stack has no job for them; the gate is red as soon as one that is not there had to run.
import { run, UsageError, writeSummary } from './shared.mjs'

const HELP = `
node .github/scripts/ci-gate.mjs

Reads NEEDS (the workflow's 'toJSON(needs)') from the environment, writes the decision to the job's summary, and exits
0 when it is green, 1 when it is red, 2 for wrong use.
`

/** Every job that ci.yml can have: `always`, or the output of `changes` that turns it on (`on`), and the one that must be off. */
export const JOBS = {
  changes: { always: true },
  security: { always: true },
  checks: { on: ['checks'] },
  'compose-smoke': { on: ['stack'] },
  // The images are built either to be checked or to be published as well, never twice.
  images: { on: ['images'], off: ['publish'] },
  'images-publish': { on: ['images', 'publish'] },
}

/** Whether a job has to run, given the outputs of `changes`. */
export const expected = ({ always, on = [], off = [] }, outputs) =>
  always === true || (on.every((name) => outputs[name] === 'true') && off.every((name) => outputs[name] !== 'true'))

/** The decision over the `needs` context: `{ rows: [{ name, result, runs, verdict }], problems: [string] }`. */
export function decide(needs, jobs = JOBS) {
  const problems = Object.keys(needs)
    .filter((name) => !jobs[name])
    .map((name) => `${name}: is not in ci-gate.mjs (JOBS)`)
  const known = needs.changes?.result === 'success'
  if (!known) problems.push('changes: did not succeed, so nobody knows which jobs had to run')
  const unread = JSON.parse(needs.changes?.outputs?.unread || '""')
  if (unread) problems.push(unread)
  // GitHub leaves out an output in which it sees a secret. An empty one would read as "nothing to do".
  const outputs = needs.changes?.outputs ?? {}
  const asked = [...new Set(Object.values(jobs).flatMap(({ on = [], off = [] }) => [...on, ...off]))]
  const unsaid = [
    ...asked.filter((name) => !['true', 'false'].includes(outputs[name])),
    ...(outputs.unread ? [] : ['unread']),
  ]
  if (known && unsaid.length)
    problems.push(`changes: did not say ${unsaid.join(', ')}, so nobody knows whether something was left out`)
  const rows = []
  for (const [name, job] of Object.entries(jobs)) {
    const result = needs[name]?.result
    const runs = known ? expected(job, outputs) : true
    let verdict = 'ok'
    if (result === undefined) verdict = runs ? 'had to run, but ci-gate does not need it in ci.yml' : 'ok'
    else if (result === 'skipped' && runs) verdict = 'was skipped, but it had to run'
    else if (result !== 'success' && result !== 'skipped') verdict = result
    if (verdict !== 'ok') problems.push(`${name}: ${verdict}`)
    rows.push({ name, result: result ?? 'not in ci.yml', runs, verdict })
  }
  return { rows, problems }
}

export function main(_argv, { env = process.env } = {}) {
  let needs
  try {
    needs = JSON.parse(env.NEEDS)
  } catch {
    throw new UsageError('ci-gate: NEEDS is not the JSON of the needs context')
  }
  const { rows, problems } = decide(needs)
  const table = rows.map((r) => `| ${r.name} | ${r.runs ? 'yes' : 'no'} | ${r.result} | ${r.verdict} |`)
  const head = [`### ci-gate: ${problems.length ? 'red' : 'green'}`, '', '| Job | Had to run | Result | Verdict |']
  const why = problems.length ? ['', ...problems.map((problem) => `- ${problem}`)] : []
  writeSummary([...head, '| --- | --- | --- | --- |', ...table, ...why, ''].join('\n'), env)
  for (const problem of problems) console.error(`::error title=ci-gate::${problem}`)
  return problems.length ? 1 : 0
}

run(import.meta.url, HELP, main)
