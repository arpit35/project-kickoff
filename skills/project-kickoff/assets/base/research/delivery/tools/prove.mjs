#!/usr/bin/env node
// Proof that a test is sound: many runs of it, under a load when asked, with every failure told. A test that fails only
// sometimes is a defect; one green run says nothing about it.
import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'

import { onSignal, runAsProgram } from './lib/cli.mjs'
import { expand, usesPlaceholder } from './lib/commands.mjs'
import { loadConfig } from './lib/config.mjs'
import { escapeRegExp, matcher } from './lib/globs.mjs'
import { readJunit, summarise } from './lib/junit.mjs'
import { laneEnv, laneOf } from './lib/lanes.mjs'
import { describeOwner, lockEnv, takeLock } from './lib/lock.mjs'
import { writeJson } from './lib/processes.mjs'
import { ROOT, UsageError, slashes, treeMap } from './lib/repo.mjs'
import { endRunning, failingLines, runLogged } from './lib/runner.mjs'
import { namedFiles } from './lib/select.mjs'
import { logsOf, openLogs } from './lib/state.mjs'

export const HELP = `usage: node research/delivery/tools/prove.mjs --slice S-001 "<test file>::<title>" [--times 20] [--load <cores>]

Runs one test many times under the machine lock and names every failure. --load keeps that many processor cores busy
beside it, for a test that fails only on a busy computer. Leaves proof.json and the logs in
research/delivery/logs/<slice>/proof-<n>/. The runner has to write a JUnit report ({report} in its command under
"prove"), because an exit code of 0 does not say that the test ran.
Exit: 0 it ran each time and passed, 1 a run failed, 2 wrong use or no such test.`

/** A title however a runner joins it: "the day > counts" and "the day › counts" are the same. */
const plain = (text) => text.replace(/\s*[>›]\s*|\s+/g, ' ').trim()
/** A test's name with those of its groups; a path is where it lies, not what it is called. */
const fullName = (test) => plain([test.suite, test.classname, test.name].filter((n) => n === test.name || !/[\\/]/.test(n)).join(' '))

export function parseArgs(argv) {
  const args = { load: 0 }
  for (let i = 0; i < argv.length; i++) {
    const word = argv[i]
    const number = () => {
      const n = Number(argv[++i])
      if (!Number.isInteger(n) || n < 1) throw new UsageError(`${word} needs a whole number from 1`)
      return n
    }
    if (word === '--help' || word === '-h') args.help = true
    else if (word === '--slice') args.slice = argv[++i]
    else if (word === '--times') args.times = number()
    else if (word === '--load') args.load = number()
    else if (word.startsWith('--')) throw new UsageError(`unknown argument ${word}`)
    else if (args.file) throw new UsageError('prove one test at a time')
    else {
      const cut = word.indexOf('::')
      if (cut < 1 || !word.slice(cut + 2).trim()) throw new UsageError('name the test as "<test file>::<title>"')
      args.file = word.slice(0, cut)
      args.title = word.slice(cut + 2)
    }
  }
  if (args.help) return args
  if (!/^[A-Z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)*$/.test(args.slice ?? '')) throw new UsageError('--slice needs an id such as S-001')
  if (!args.file) throw new UsageError('name the test as "<test file>::<title>"')
  return args
}

/** Keeps `cores` processor cores busy until the function returned is called. */
function makeLoad(cores) {
  const workers = Array.from({ length: cores }, () => new Worker('for (;;) Math.sqrt(Math.random())', { eval: true }))
  return () => Promise.all(workers.map((w) => w.terminate()))
}

function newFolder(slice) {
  openLogs(slice)
  for (let n = 1; ; n++) {
    const folder = join(logsOf(slice), `proof-${n}`)
    if (existsSync(folder)) continue
    mkdirSync(folder)
    return folder
  }
}

export async function main(argv) {
  const args = parseArgs(argv)
  if (args.help) {
    console.log(HELP)
    return 0
  }
  const { verify } = loadConfig()
  const paths = new Set(Object.keys(treeMap({ records: verify.records })))
  const how = verify.prove.map((p) => ({ cwd: '.', ...p }))
  const [file] = namedFiles([args.file], { paths, steps: how })
  const runner = how.find((p) => matcher(p.tests)(file))
  if (![runner.command, Object.values(runner.env ?? {})].some((words) => usesPlaceholder(words, 'report')))
    throw new UsageError(`the runner for ${file} writes no report, so nobody sees whether the test ran: put {report} into its command or env under "prove"`)
  const times = args.times ?? verify.proofRuns
  const folder = newFolder(args.slice)
  const report = join(folder, 'report.xml')
  const atOnce = usesPlaceholder(runner.command, 'times') // the runner repeats the test by itself
  const words = runner.command.map((a) =>
    a.replaceAll('{times}', () => String(times)).replaceAll('{titlePattern}', () => escapeRegExp(args.title)).replaceAll('{title}', () => args.title),
  )
  const command = expand(words, { cwd: runner.cwd, lists: { files: [file], tests: [file] }, values: { report: slashes(report), logs: slashes(folder), root: slashes(ROOT) } })
  const say = (value) => console.log(JSON.stringify(value))
  onSignal(() => {
    endRunning()
    process.exit(4)
  })
  const lock = await takeLock({
    label: `prove ${args.slice} ${file}`, slice: args.slice, timing: verify.lock,
    onWait: (o) => say({ waiting: 'the machine lock', heldBy: describeOwner(o) }),
  })
  const env = {
    ...lockEnv(lock.token), ...verify.env, ...laneEnv(laneOf(ROOT)),
    ...Object.fromEntries(Object.entries(runner.env ?? {}).map(([k, v]) => [k, String(v).replaceAll('{report}', () => report)])),
  }
  const endLoad = args.load ? makeLoad(args.load) : null
  const failures = []
  let ran = 0
  let wrongUse = null
  try {
    for (let i = 1; i <= (atOnce ? 1 : times); i++) {
      rmSync(report, { force: true })
      const log = createWriteStream(join(folder, `run-${i}.log`))
      const { code, tail } = await runLogged(command, { cwd: join(ROOT, runner.cwd), env, log, slice: args.slice, step: 'prove' })
      await new Promise((done) => log.end(done))
      const cases = existsSync(report) ? readJunit(readFileSync(report, 'utf8')) : []
      const where = { paths, cwd: runner.cwd, isTest: matcher(runner.tests) }
      const { failed } = summarise(cases, where)
      const mine = summarise(cases.filter((c) => fullName(c).includes(plain(args.title))), where)
      // Nothing ran and nothing failed: a typing mistake in the title, or a test that skips itself.
      if (!mine.ran && !failed.length && (code === 0 || i === 1)) {
        wrongUse = `no test of ${file} with "${args.title}" in its title ran${mine.skipped ? ': it was skipped' : `; see ${slashes(log.path)}`}`
        break
      }
      ran += atOnce ? mine.ran : 1
      if (code !== 0 || failed.length) {
        const messages = failed.length ? failed.map((f) => `${f.title}: ${f.message}`) : [failingLines(tail, 5).join(' | ')]
        failures.push(...messages.map((message) => ({ run: atOnce ? null : i, message, log: slashes(join(folder, `run-${i}.log`)) })))
      }
    }
  } finally {
    await endLoad?.()
    lock.release()
  }
  if (wrongUse) throw new UsageError(wrongUse)
  const proof = { test: `${file}::${args.title}`, times: ran, load: args.load, failed: failures.length, failures }
  writeJson(join(folder, 'proof.json'), { ...proof, at: new Date().toISOString(), command })
  const { failures: _all, ...short } = proof
  const ok = !failures.length && ran >= times
  const line = failures.length ? `${failures.length} of ${ran} runs failed`
    : ok ? `${ran} runs passed, none failed${args.load ? `, beside ${args.load} busy cores` : ''}`
      : `the report shows only ${ran} of the ${times} runs`
  say({
    done: true, ok, ...short,
    ...(failures.length ? { first: failures.slice(0, 5) } : {}),
    line, proof: slashes(join(folder, 'proof.json')),
  })
  return ok ? 0 : 1
}

runAsProgram(import.meta.url, 'prove', main, endRunning)
