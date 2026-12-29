// Runs a planned step: its commands one after another, each with its whole output in a log, and says in short what came
// of it. Everything it starts ends with it, also when the tool itself is told to stop.
import { copyFileSync, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { hostname } from 'node:os'
import { dirname, join } from 'node:path'

import { partName } from './commands.mjs'
import { matcher } from './globs.mjs'
import { readJunit, summarise } from './junit.mjs'
import { watchLoad } from './load.mjs'
import { measuredEnv } from './measured.mjs'
import { endRest, noteRun } from './processes.mjs'
import { reachedFile } from './reached.mjs'
import { ROOT, slashes } from './repo.mjs'
import { endTree, shownCommand, start } from './spawn.mjs'

const running = new Set()
/** Ends every program that is still running, with all it started. */
export function endRunning() {
  for (const pid of running) endTree(pid)
  running.clear()
}

const COLOUR = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[ -/]*[@-~]`, 'g')
const TAIL = 400
const MAX_LINES = 20
/** How long what a command started may go on writing after the command itself has ended. */
const GRACE_MS = 5_000

/**
 * Runs one command into a log. Gives `{ code, tail, timedOut, leftBehind }`; a program that cannot start has code 127.
 * `leftBehind`: it ended, but something it had started (a server) still held its output, and was `ended` too or `runs on`.
 */
export function runLogged(argv, { cwd, env, log, slice, step, timeoutMinutes }) {
  return new Promise((done) => {
    log.write(`$ ${shownCommand(argv.join(' '), 2_000)}\n`)
    const child = start(argv, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] })
    const tail = []
    let rest = ''
    let timedOut = false
    let leftBehind = null
    let grace = null
    const began = Date.now()
    const take = (chunk) => {
      const lines = (rest + chunk).replace(COLOUR, '').replace(/\r\n/g, '\n').split('\n')
      rest = lines.pop()
      if (!lines.length) return
      log.write(`${lines.join('\n')}\n`)
      tail.push(...lines)
      if (tail.length > TAIL) tail.splice(0, tail.length - TAIL)
    }
    child.stdout?.setEncoding('utf8').on('data', take)
    child.stderr?.setEncoding('utf8').on('data', take)
    if (child.pid) running.add(child.pid)
    const forget = child.pid
      ? noteRun({ pid: child.pid, command: argv.join(' '), slice, step, log: log.path })
      : () => {}
    const limit = timeoutMinutes
      ? setTimeout(() => {
          timedOut = true
          endTree(child.pid)
        }, timeoutMinutes * 60_000)
      : null
    let ended = false
    const end = (code) => {
      if (ended) return
      ended = true
      clearTimeout(limit)
      clearTimeout(grace)
      running.delete(child.pid)
      forget()
      if (rest) take('\n')
      log.write(`# exit ${code}\n`)
      done({ code, tail, timedOut, ...(leftBehind ? { leftBehind } : {}) })
    }
    child.on('error', (e) => {
      const missing = existsSync(cwd) ? 'it is not installed: see research/delivery/tools/README.md, "Scanners"' : `there is no folder ${cwd}`
      take(`${argv[0]} could not start: ${e.code === 'ENOENT' ? missing : e.message}\n`)
      end(127)
    })
    // "close" comes when nobody holds the output any more, and a server that a test forgot holds it for ever.
    child.on('exit', (code) => {
      grace = setTimeout(() => {
        leftBehind = 'ended'
        endRest(child.pid, began)
        // On Linux and macOS one that made itself a group of its own is out of reach. Then the output stays open.
        grace = setTimeout(() => {
          leftBehind = 'runs on'
          child.stdout?.destroy()
          child.stderr?.destroy()
          end(code ?? 1)
        }, GRACE_MS)
      }, GRACE_MS)
    })
    child.on('close', (code) => end(code ?? 1))
  })
}

const BAD = /\b(?:error|fail|failed|failure|fatal|exception|cannot|could not|not found)\b|✖|✘|✗|×|^\s*not ok\b/i
/** The lines of an output that say what went wrong, or its last lines when none does. */
export function failingLines(tail, max = MAX_LINES) {
  const lines = tail.map((l) => l.trim()).filter(Boolean)
  const bad = lines.filter((l) => BAD.test(l) && !l.startsWith('$ '))
  return (bad.length ? bad.slice(0, max) : lines.slice(-10)).map((l) => l.slice(0, 300))
}

/** What a runner says beside its tests: a coverage limit that is missed, an error outside of any test. */
const LIMIT = /coverage\b.*\b(?:thresholds?|below|less than|not reached|not met|not meet)\b/i
const BESIDE = new RegExp(`${LIMIT.source}|\\bunhandled (?:errors?|rejections?|exceptions?)\\b`, 'i')

/** Copies the changed files into a folder of their own, for a scanner that reads folders only. */
function copyChanged(files, folder) {
  rmSync(folder, { recursive: true, force: true })
  for (const f of files) {
    mkdirSync(dirname(join(folder, f)), { recursive: true })
    copyFileSync(join(ROOT, f), join(folder, f))
  }
}

/** Removes what a second and a third command of an older run have left: this one may have fewer of them. */
function forgetParts(id, folder) {
  for (const at of [folder, dirname(folder)])
    for (const name of readdirSync(at).filter((n) => n.startsWith(partName(id, 1).slice(0, -1))))
      rmSync(join(at, name), { recursive: true, force: true, maxRetries: 5 })
}

/**
 * A step's own environment. Some runners take their report's path there: `"env": { "NAME": "{report}" }`. `{reached}` is
 * nothing where all of a test file counts.
 */
const stepEnv = (step, values) =>
  Object.fromEntries(Object.entries(step.env).map(([k, v]) => [k, Object.entries(values).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, () => value), String(v))]))

/**
 * The browsers of the step that the failed tests ran in, or nothing when the report does not say it for each of them. A
 * runner that has no browsers writes the computer's name there.
 */
function browsersOfFailures(step, failed) {
  const isOne = matcher([...(step.browsers?.slice ?? []), ...(step.browsers?.full ?? [])])
  const known = step.browsers && failed.length && failed.every((f) => f.host && f.host !== hostname() && isOne(f.host))
  return known ? { failedIn: [...new Set(failed.map((f) => f.host))].sort() } : {}
}

/** The number of files that a program says it read, or null when it does not say. */
function filesReadIn(tail, pattern) {
  const said = tail.map((line) => new RegExp(pattern).exec(line)?.[1]).filter(Boolean).at(-1)
  return said === undefined ? null : Number(said)
}

/**
 * What becomes of a check that ended well by its own word: a scanner that read no file found nothing in it. The whole
 * project without a file is red. A slice's few files may be of a kind that it has no rules for, or in a folder that it
 * leaves out: then the step has no result, and says so. One that was red stays red.
 */
function whatWasRead(step, plan, { read, wasRed }) {
  if (!step.filesRead) return {}
  if (read !== 0) return { filesRead: read ?? 'it did not say how many files it read; see filesRead in its settings' }
  const why = `it read none of the ${plan.files?.length} file(s) it was given: no rule for their kind, too large, or in a folder that it leaves out by itself`
  if (plan.whole || !plan.files) return { ok: false, failures: ['it read no file at all, so it says nothing about this project'] }
  return wasRed ? { ok: false, failures: [why] } : { ok: undefined, skipped: why }
}

/** How a test runner says that a test did not end in its time. */
const RAN_OUT = /\btime(?:d\s+|[\s-]?)out/i

/** What a red step says about its failures. */
function failureRecord(step, plan, { code, tail, timedOut, failed, unnamed, passed, count, hasReport }) {
  const lines = failed.map((f) => `${f.file ?? '?'} › ${f.title}: ${f.message}`.slice(0, 300))
  const files = [...new Set(failed.map((f) => f.file))]
  const limit = plan.stopAfter ?? step.stopAfter
  const stopped = limit > 0 && failed.length >= limit
  const beside = tail.filter((l) => BESIDE.test(l)).map((l) => l.trim().slice(0, 300))
  const all = [...lines, ...beside]
  if (!all.length && code !== 0) {
    const measures = plan.commands.some((words) => words.some((w) => /cover|--cov/i.test(w)))
    if (hasReport && count.ran) all.push(`exit ${code} although no test failed${measures ? '; probably the coverage limit' : ''}`)
    all.push(...failingLines(tail))
  }
  if (hasReport && !count.ran) all.unshift(`no test ran${count.skipped ? `: ${count.skipped} skipped` : ''}`)
  return {
    exit: code,
    ...(timedOut ? { timedOut: `ended after ${step.timeoutMinutes} minute(s)` } : {}),
    ...(passed ? { unstable: `it passed ${passed} time(s) and then failed: a defect to fix at its root` } : {}),
    failures: all.slice(0, MAX_LINES),
    ...(all.length > MAX_LINES ? { moreFailures: all.length - MAX_LINES } : {}),
    failedFiles: files.filter(Boolean),
    failedTests: failed.map(({ file, title, host }) => ({ file, title, ...(step.browsers && host ? { browser: host } : {}) })).slice(0, 200),
    ...browsersOfFailures(step, failed),
    ...(failed.length && failed.every((f) => RAN_OUT.test(f.message)) ? { ranOut: true } : {}),
    // Without a file for every failure, or when the runner stopped early, only the whole step tells the truth.
    unnamed: unnamed || !files.length || files.includes(null) || stopped,
    // Every test passed and only the limit was missed: a new test is enough, and none of the others has to run again.
    ...(!failed.length && count.ran && !timedOut && beside.length && beside.every((l) => LIMIT.test(l)) ? { onlyLimit: true } : {}),
  }
}

/**
 * Runs a planned step in `folder` and returns its record. `paths` is the set of the tree's files, `env` what every
 * command gets. A repeated test stops at its first failure: one is enough to know that it is not sound. Green needs an
 * exit code of 0 from every command, no failure in a report, and at least one test that ran where there is a report.
 * `wasRed`: its result before this one.
 */
export async function runStep(plan, step, { folder, slice, env, paths, attempt, wasRed = false }) {
  mkdirSync(folder, { recursive: true })
  const logFile = join(folder, `${step.id}${attempt > 1 ? `.${attempt}` : ''}.log`)
  const copies = join(folder, `${step.id}-files`)
  const log = createWriteStream(logFile)
  const began = Date.now()
  const endWatch = watchLoad()
  const where = { paths, cwd: step.cwd, isTest: matcher(step.tests ?? ['**']) }
  const count = { ran: 0, skipped: 0 }
  const failed = []
  const ranFiles = new Set()
  const idleFiles = new Set()
  const bad = { code: 0, tail: [], timedOut: false, unnamed: false }
  let hasReport = false
  let unplaced = 0
  let leftBehind = null
  let read = 0
  let [round, passed, notMore] = [0, 0, null]
  if (plan.copies) copyChanged(plan.copies, copies)
  forgetParts(step.id, folder)
  const options = {
    cwd: join(ROOT, step.cwd), log, slice, step: step.id,
    timeoutMinutes: step.timeoutMinutes,
  }
  const isRed = () => bad.code !== 0 || failed.length > 0 || (hasReport && !count.ran)
  const { least, most, minutes } = plan.repeats
  while (round < most && !isRed()) {
    if (round >= least) {
      const seconds = (Date.now() - began) / 1000
      if (seconds + seconds / round > minutes * 60) {
        notMore = `run ${round + 1} would not have ended within the ${minutes} minutes of verify.repeats`
        break
      }
    }
    passed = round
    round += plan.once && !round ? least : 1
    if (most > 1) log.write(`# run ${round} of ${most}\n`)
    for (const [part, argv] of (passed ? (plan.once ?? plan.commands) : plan.commands).entries()) {
      const report = join(folder, `${partName(step.id, part)}.xml`)
      rmSync(report, { force: true })
      const result = await runLogged(argv, { ...options, env: { ...env, ...measuredEnv(folder, plan, part), ...stepEnv(step, { report, reached: plan.reached ? reachedFile(folder, step.id) : '' }) } })
      if (leftBehind !== 'runs on') leftBehind = result.leftBehind ?? leftBehind
      const said = step.filesRead ? filesReadIn(result.tail, step.filesRead) : null
      read = said === null || read === null ? null : read + said
      const found = existsSync(report) ? summarise(readJunit(readFileSync(report, 'utf8')), where) : null
      if (found) {
        hasReport = true
        count.ran += found.ran
        count.skipped += found.skipped
        unplaced += found.unplaced
        for (const file of found.files) ranFiles.add(file)
        for (const file of found.idle) idleFiles.add(file)
        failed.push(...found.failed)
      }
      if (result.code === 0) continue
      // Each command answers for itself: one that died without a name must not hide behind the failure of the next.
      bad.unnamed ||= !found?.failed.length || result.tail.some((l) => BESIDE.test(l))
      bad.code = result.code
      bad.timedOut ||= result.timedOut
      bad.tail.push(...result.tail)
    }
  }
  if (plan.copies) rmSync(copies, { recursive: true, force: true })
  await new Promise((done) => log.end(done))
  const ok = round > 0 && !isRed()
  // A test without a file may be of any of them, so then only a file whose tests were all skipped is known to be silent.
  const unseen = hasReport ? (plan.mustRun ?? []).filter((t) => !ranFiles.has(t)) : []
  const silent = unseen.filter((t) => !unplaced || idleFiles.has(t))
  return {
    step: step.id, ok, durationS: Math.round((Date.now() - began) / 100) / 10,
    ...(hasReport ? { tests: { ...count, failed: failed.length } } : {}),
    ...(plan.handed ? { counted: hasReport && silent.length === unseen.length } : {}),
    ...(silent.length ? { silent } : {}),
    ...(most > 1 ? { repeats: round } : {}),
    ...(notMore ? { notMore } : {}),
    ...(leftBehind ? { leftBehind } : {}),
    ...(ok ? whatWasRead(step, plan, { read, wasRed }) : failureRecord(step, plan, { ...bad, failed, passed, count, hasReport })),
    load: endWatch(), // of the whole computer while it ran: a red step at 100% is read differently
    log: slashes(logFile),
  }
}
