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
import { isSameProof, saveProofs, waitingProofs } from './lib/proofs.mjs'
import { ROOT, UsageError, slashes, treeMap } from './lib/repo.mjs'
import { endRunning, failingLines, runLogged } from './lib/runner.mjs'
import { namedFiles } from './lib/select.mjs'
import { dropShortWaits } from './lib/short-waits.mjs'
import { withoutPython } from './lib/spawn.mjs'
import { logsOf, openLogs } from './lib/state.mjs'

export const HELP = `usage: node research/delivery/tools/prove.mjs --slice <S-001> --cause "<why it failed>" "<test file>::<title>" [more tests]
       node research/delivery/tools/prove.mjs --slice <M1> [--waiting] ["<test file>::<title>" …] [options]

Runs tests many times under the machine lock: each round once alone first, then the rest. It stops at the first failure,
because one is enough to know that a test is not sound. How often, verify.proofRuns says: "slice" for a slice, "milestone"
for a milestone or a checkpoint, which proves all repaired tests in one call. A slice names the cause, and its test then
waits in research/delivery/proofs-waiting.json for those many runs. Leaves proof.json and the logs in
research/delivery/logs/<slice>/proof-<n>/. The runner has to write a JUnit report ({report} in its command under
"prove"), because an exit code of 0 does not say that the test ran.

  --cause "<why>"        why the test failed: what a slice has repaired, and not only seen green again
  --waiting              all the tests in proofs-waiting.json too. Each that holds leaves the list, which is committed
  --times <n>            other than the settings say; a proof with fewer runs says that it is not enough
  --load <cores>         keeps that many processor cores busy beside it, for a test that fails only on a busy computer
  --beside <step>        runs this step of verify.mjs beside it again and again: a real load, with its disk and memory
  --browsers <a,b>       for a runner with {browser}: the browsers in which the tests failed
Exit: 0 each test ran each time and passed, 1 a run failed, 2 wrong use or no such test.`

/** A title however a runner joins it: "the day > counts" and "the day › counts" are the same. */
const plain = (text) => text.replace(/\s*[>›]\s*|\s+/g, ' ').trim()
/** A test's name with those of its groups; a path is where it lies, not what it is called. */
const fullName = (test) => plain([test.suite, test.classname, test.name].filter((n) => n === test.name || !/[\\/]/.test(n)).join(' '))

export function parseArgs(argv) {
  const args = { load: 0, tests: [] }
  for (let i = 0; i < argv.length; i++) {
    const word = argv[i]
    const number = () => {
      const n = Number(argv[++i])
      if (!Number.isInteger(n) || n < 1) throw new UsageError(`${word} needs a whole number from 1`)
      return n
    }
    const text = () => {
      const value = argv[++i]
      if (!value || value.startsWith('--')) throw new UsageError(`${word} needs a value`)
      return value
    }
    if (word === '--help' || word === '-h') args.help = true
    else if (word === '--waiting') args.waiting = true
    else if (word === '--cause') args.cause = text()
    else if (word === '--slice') args.slice = text()
    else if (word === '--times') args.times = number()
    else if (word === '--load') args.load = number()
    else if (word === '--beside') args.beside = text()
    else if (word === '--browsers') args.browsers = text().split(',').filter(Boolean)
    else if (word.startsWith('--')) throw new UsageError(`unknown argument ${word}`)
    else {
      const cut = word.indexOf('::')
      if (cut < 1 || !word.slice(cut + 2).trim()) throw new UsageError('name each test as "<test file>::<title>"')
      args.tests.push({ file: word.slice(0, cut), title: word.slice(cut + 2) })
    }
  }
  if (args.help) return args
  if (!/^[A-Z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)*$/.test(args.slice ?? '')) throw new UsageError('--slice needs an id such as S-001')
  args.isMilestone = /^M\d/.test(args.slice)
  if (args.waiting && !args.isMilestone) throw new UsageError('--waiting is for a checkpoint or a milestone: --slice M1')
  if (!args.tests.length && !args.waiting) throw new UsageError('name each test as "<test file>::<title>"')
  if (!args.isMilestone && !args.cause?.trim()) throw new UsageError('say why the test failed, with --cause "<why>": a test that is green again without a cause is not repaired')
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

/**
 * The tests that one command can run together, each group with its runner and browsers. A pattern of titles takes several
 * tests; the plain words of a title are for one.
 */
function groupsOf(tests, runners, paths) {
  const groups = []
  for (const { file: named, title, browsers } of tests) {
    const [file] = namedFiles([named], { paths, steps: runners })
    const runner = runners.find((p) => matcher(p.tests)(file))
    if (![runner.command, Object.values(runner.env ?? {})].some((words) => usesPlaceholder(words, 'report')))
      throw new UsageError(`the runner for ${file} writes no report, so nobody sees whether the test ran: put {report} into its command or env under "prove"`)
    const test = { id: `${file}::${title}`, file, title }
    const same = usesPlaceholder(runner.command, 'titlePattern') && groups.find((g) => g.runner === runner && String(g.browsers) === String(browsers))
    if (same) same.tests.push(test)
    else groups.push({ runner, browsers, tests: [test] })
  }
  return groups
}

/** The words of a group's command. A runner with {times} in them repeats the tests by itself, so often. */
function commandOf({ runner, tests }, times, { folder, report, browsers }) {
  const pattern = tests.map((t) => escapeRegExp(t.title)).join('|')
  const words = runner.command.map((a) =>
    a.replaceAll('{times}', () => String(times)).replaceAll('{titlePattern}', () => (tests.length > 1 ? `(?:${pattern})` : pattern)).replaceAll('{title}', () => tests[0].title),
  )
  const files = [...new Set(tests.map((t) => t.file))]
  return expand(words, {
    cwd: runner.cwd, lists: { files, tests: files, browsers: browsers ?? runner.browsers ?? [] },
    values: { report: slashes(report), logs: slashes(folder), root: slashes(ROOT) },
  })
}

/** Runs a step of the project beside the proof, over and over, until the function returned is called. */
function runBeside(step, { config, folder, env, slice }) {
  let isOver = false
  const command = expand(step.command, {
    cwd: step.cwd, lists: { browsers: step.browsers?.slice, rules: config.scan.semgrepRules },
    values: {
      base: 'HEAD', slice, logs: slashes(folder), root: slashes(ROOT), step: 'beside', report: slashes(join(folder, 'beside.xml')),
      coverage: 0, repeats: 1, stopAfter: 0, changedDir: slashes(folder),
    },
  })
  const going = (async () => {
    for (let n = 1; !isOver; n++) {
      const log = createWriteStream(join(folder, `beside-${n}.log`))
      const { code } = await runLogged(command, { cwd: join(ROOT, step.cwd), env: { ...env, ...step.env }, log, slice, step: 'beside' })
      await new Promise((done) => log.end(done))
      if (code === 127) return
    }
  })()
  return () => {
    isOver = true
    endRunning() // the proof's own command has ended, so this one alone is left
    return going
  }
}

/** Runs one group so often and gives what it has seen of each test: `{ ran, failures, wrongUse }`. Ends at a failure. */
async function proveGroup(group, times, { folder, name, env, slice, paths, browsers, startLoad }) {
  const { runner, tests } = group
  const report = join(folder, 'report.xml')
  const atOnce = usesPlaceholder(runner.command, 'times')
  // A browser more is a run more, and must not hide another in which the test ran less often.
  const perRun = (browsers ?? runner.browsers)?.length || 1
  const ran = new Map(tests.map((t) => [t.id, 0]))
  const own = Object.fromEntries(Object.entries(runner.env ?? {}).map(([k, v]) => [k, String(v).replaceAll('{report}', () => report)]))
  let done = 0
  for (let round = 1; done < times; round++) {
    const share = atOnce && round > 1 ? times - done : 1
    rmSync(report, { force: true })
    const log = createWriteStream(join(folder, `${name}-${round}.log`))
    const command = commandOf(group, share, { folder, report, browsers })
    const { code, tail } = await runLogged(command, { cwd: join(ROOT, runner.cwd), env: { ...env, ...own }, log, slice, step: 'prove' })
    await new Promise((end) => log.end(end))
    const cases = existsSync(report) ? readJunit(readFileSync(report, 'utf8')) : []
    const where = { paths, cwd: runner.cwd, isTest: matcher(runner.tests) }
    const { failed } = summarise(cases, where)
    for (const test of tests) {
      const mine = summarise(cases.filter((c) => fullName(c).includes(plain(test.title))), where)
      // Nothing ran and nothing failed: a typing mistake in the title, or a test that skips itself.
      if (!mine.ran && !failed.length && (code === 0 || round === 1))
        return { ran, failures: [], wrongUse: `no test of ${test.file} with "${test.title}" in its title ran${mine.skipped ? ': it was skipped' : `; see ${slashes(log.path)}`}` }
      ran.set(test.id, ran.get(test.id) + (atOnce ? Math.floor(mine.ran / perRun) : 1))
    }
    if (code !== 0 || failed.length) {
      const messages = failed.length ? failed.map((f) => `${f.title}: ${f.message}`) : [failingLines(tail, 5).join(' | ')]
      return { ran, failures: messages.map((message) => ({ run: share > 1 ? null : done + 1, message, log: slashes(log.path) })) }
    }
    done += share
    if (round === 1) startLoad()
  }
  return { ran, failures: [] }
}

export async function main(argv) {
  const args = parseArgs(argv)
  if (args.help) {
    console.log(HELP)
    return 0
  }
  const ignored = dropShortWaits()
  if (ignored) console.log(JSON.stringify({ note: ignored }))
  const config = loadConfig()
  const { verify } = config
  const paths = new Set(Object.keys(treeMap({ records: verify.records })))
  const isMine = (row) => paths.has(row.test.slice(0, row.test.indexOf('::')))
  const rows = args.waiting ? waitingProofs(ROOT) : []
  const lost = rows.filter((row) => !isMine(row))
  const wanted = [
    ...args.tests.map((test) => ({ ...test, browsers: args.browsers })),
    ...rows.filter(isMine).map(({ test, browsers }) => ({ file: test.slice(0, test.indexOf('::')), title: test.slice(test.indexOf('::') + 2), browsers })),
  ]
  if (lost.length) {
    console.log(JSON.stringify({ gone: lost.map((row) => row.test), note: 'their files are gone, so they leave the list' }))
    saveProofs(ROOT, waitingProofs(ROOT).filter(isMine))
  }
  if (!wanted.length) {
    console.log(JSON.stringify({ done: true, ok: true, line: 'no repaired test waits for its proof' }))
    return 0
  }
  const groups = groupsOf(wanted, verify.prove.map((p) => ({ cwd: '.', ...p })), paths)
  const beside = args.beside && verify.steps.find((s) => s.id === args.beside && s.command)
  if (args.beside && !beside) throw new UsageError(`there is no step ${args.beside} with a command for all of it; the steps are ${verify.steps.map((s) => s.id).join(', ')}`)
  const asked = verify.proofRuns[args.isMilestone ? 'milestone' : 'slice']
  const times = args.times ?? asked
  const folder = newFolder(args.slice)
  const say = (value) => console.log(JSON.stringify(value))
  onSignal(() => {
    endRunning()
    process.exit(4)
  })
  const lock = await takeLock({
    label: `prove ${args.slice} ${wanted.map((t) => t.file).join(' ')}`, slice: args.slice, timing: verify.lock,
    onWait: (o) => say({ waiting: 'the machine lock', heldBy: describeOwner(o) }),
  })
  const env = { ...lockEnv(lock.token, withoutPython()), ...verify.env, ...laneEnv(laneOf(ROOT)) }
  const ran = new Map()
  const failures = []
  const proven = []
  let wrongUse = null
  try {
    for (const [i, group] of groups.entries()) {
      // Alone first: a test that is broken says so in one run, and not after minutes beside a load.
      const ends = []
      const startLoad = () => {
        if (args.load) ends.push(makeLoad(args.load))
        if (beside) ends.push(runBeside(beside, { config, folder, env, slice: args.slice }))
      }
      const name = groups.length > 1 ? `run-${i + 1}` : 'run'
      const seen = await proveGroup(group, times, { folder, name, env, slice: args.slice, paths, browsers: group.browsers, startLoad })
      for (const end of ends) await end()
      for (const [id, n] of seen.ran) ran.set(id, Math.min(n, ran.get(id) ?? n))
      failures.push(...seen.failures)
      wrongUse = seen.wrongUse ?? null
      if (wrongUse) break
      // A red group stops its own runs. The others go on, or each mistake would cost a call of its own.
      if (!seen.failures.length) proven.push(...group.tests.filter((test) => seen.ran.get(test.id) >= asked).map((test) => ({ test: test.id, browsers: group.browsers })))
    }
  } finally {
    lock.release()
  }
  if (wrongUse) throw new UsageError(wrongUse)
  if (proven.length) {
    const others = waitingProofs(ROOT).filter((row) => !proven.some((p) => isSameProof(p, row)))
    const own = args.isMilestone ? [] : proven.map((p) => ({ ...p, slice: args.slice, cause: args.cause, at: new Date().toISOString() }))
    if (own.length || others.length < waitingProofs(ROOT).length) saveProofs(ROOT, [...others, ...own])
  }
  const left = waitingProofs(ROOT).length
  const names = [...new Set(groups.flatMap((g) => g.tests.map((t) => t.id)))]
  const least = Math.min(...names.map((id) => ran.get(id) ?? 0)) // the one that ran least often counts for all
  const isShort = !failures.length && least < asked
  const proof = {
    tests: names, times: least, load: args.load, ...(beside ? { beside: beside.id } : {}),
    ...(args.browsers ? { browsers: args.browsers } : {}), failed: failures.length, enough: !failures.length && !isShort, failures,
  }
  writeJson(join(folder, 'proof.json'), { ...proof, asked, at: new Date().toISOString() })
  const { failures: _all, ...short } = proof
  const ok = !failures.length && least >= times
  const what = names.length > 1 ? `each of ${names.length} tests` : names[0]
  const under = [args.load && `${args.load} busy cores`, beside?.id].filter(Boolean).join(' and ')
  const line = failures.length ? `${failures[0].run ? `run ${failures[0].run}` : `one of the repeats after the first run`} failed: ${what}`
    : !ok ? `the report shows only ${least} of the ${times} runs`
      : `${least} runs passed, none failed${under ? `, beside ${under}` : ''}${isShort ? `; not enough, verify.proofRuns asks for ${asked}` : ''}`
  say({
    done: true, ok, ...short,
    ...(failures.length ? { first: failures.slice(0, 5) } : {}),
    line, proof: slashes(join(folder, 'proof.json')), ...(left ? { waiting: left } : {}),
  })
  return ok ? 0 : 1
}

runAsProgram(import.meta.url, 'prove', main, endRunning)
